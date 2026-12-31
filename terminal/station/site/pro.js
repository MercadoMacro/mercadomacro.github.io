/* =========================================================
   FERRAMENTAS PRO (pedido do Dante, 31/12/2026), do plano Completo
   1) Placar Fed x Copom: a chance de cada decisão nas próximas reuniões dos dois bancos centrais, lado a lado,
      e quanto mudou em uma semana. Mesma conta das telas do Fed (fed.js) e do Copom (copom.js).
   2) Quem compra o Brasil (seção nova de Macro e Fluxo): estrangeiro na B3, insiders (CVM 44) e
      especuladores no real (CFTC) numa tela só, com os alertas de insider.
   3) Alerta de insider: aviso, uma vez por operação, quando controlador ou administrador compra muito.
   4) Quem é dono (Fundamentos): principais acionistas do Formulário de Referência da CVM.
   Regra do painel: nada inventado; o que a fonte não traz aparece como "—". Nada aqui é recomendação.
   ========================================================= */
(() => {
  // aprovado pelo Dante e ligado para todos no mesmo dia (a chave ?pro= saiu); as abas já são do Completo
  try { localStorage.removeItem('mm_pro'); } catch (e) { /* sem armazenamento */ }
  window.MM_PRO = true;
  // plano limitado (grátis ou Básico): o aviso de insider não aparece (a seção fica atrás do cadeado)
  const limitado = () => { try { return localStorage.getItem('mm_plano') === 'gratis' || localStorage.getItem('mm_plano_b') === '1'; } catch (e) { return false; } };

  const RAW = 'https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ok = (v) => v != null && isFinite(v);
  const nf = (v, d = 1) => (ok(v) ? v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
  const pc = (v, d = 1) => (ok(v) ? `${nf(v, d)}%` : '—');
  const pp = (v, d = 1) => (ok(v) ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${nf(Math.abs(v), d)} p.p.` : '—');
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MESL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const curta = (iso) => `${+iso.slice(8, 10)} ${MES[+iso.slice(5, 7) - 1]}`;
  const dmy = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—');
  const nomeMes = (m) => `${MESL[+m.slice(5, 7) - 1]} de ${m.slice(0, 4)}`;
  // R$ mil (unidade dos arquivos da B3 e da CVM) para texto curto
  const rmil = (v, sinal = false) => {
    if (!ok(v)) return '—';
    const a = Math.abs(v) * 1000, s = v < 0 ? '−' : sinal && v > 0 ? '+' : '';
    if (a >= 1e9) return `${s}R$ ${nf(a / 1e9, 1)} bi`;
    if (a >= 1e6) return `${s}R$ ${nf(a / 1e6, a >= 1e8 ? 0 : 1)} mi`;
    return `${s}R$ ${nf(a / 1e3, 0)} mil`;
  };
  const cache = {};
  async function json(nome) {
    if (cache[nome]) return cache[nome];
    cache[nome] = (async () => {
      for (const u of [RAW + nome, nome]) {
        try {
          const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
          const r = await fetch(u, { signal: ctl.signal, cache: 'no-cache' });
          clearTimeout(t);
          if (r.ok) return await r.json();
        } catch (e) { /* tenta a próxima */ }
      }
      return null;
    })();
    const v = await cache[nome];
    if (!v) delete cache[nome];
    return v;
  }

  /* ---------- 1) Placar Fed x Copom ---------- */
  // Fed: passos de 0,25 a partir da faixa atual; Copom: pontos-base. Os dois viram {corte, manter, alta, top}
  function resumoDist(dist, ehFed) {
    if (!dist) return null;
    let corte = 0, manter = 0, alta = 0, tot = 0, top = null;
    for (const [k, v] of Object.entries(dist)) {
      if (!ok(v)) continue;
      const s = +k;
      tot += v;
      if (s < 0) corte += v; else if (s > 0) alta += v; else manter += v;
      if (!top || v > top.p) top = { s, p: v };
    }
    if (!tot) return null;
    const f = 100 / tot;
    const nome = (s) => (s === 0 ? 'Manter' : ehFed ? `${s > 0 ? 'Alta' : 'Corte'} de ${Math.abs(s) * 25} bp` : `${s > 0 ? 'Alta' : 'Corte'} de ${nf(Math.abs(s) / 100, 2)} p.p.`);
    return { corte: corte * f, manter: manter * f, alta: alta * f, top: { nome: nome(top.s), p: top.p * f, s: top.s } };
  }
  const tomDe = (s) => (s === 0 ? 'pl-man' : s < 0 ? 'pl-cor' : 'pl-alt');
  function linhaPlacar(r, ehFed) {
    const a = resumoDist(r.dist, ehFed), w = resumoDist(r.semana, ehFed);
    if (!a) return '';
    const dc = w ? a.corte - w.corte : null, da = w ? a.alta - w.alta : null;
    const mud = !w ? '<span class="pl-mut">sem a semana anterior</span>'
      : Math.abs(dc) < 0.5 && Math.abs(da) < 0.5 ? '<span class="pl-mut">igual há uma semana</span>'
        : `${Math.abs(dc) >= 0.5 ? `<span class="${dc > 0 ? 'pl-cor' : 'pl-mut'}">corte ${pp(dc, 0)}</span>` : ''}${Math.abs(da) >= 0.5 ? `<span class="${da > 0 ? 'pl-alt' : 'pl-mut'}">alta ${pp(da, 0)}</span>` : ''}`;
    return `<div class="pl-l">
      <span class="pl-d">${esc(curta(r.data))}</span>
      <span class="pl-top ${tomDe(a.top.s)}"><b>${esc(a.top.nome)}</b> ${pc(a.top.p, 0)}</span>
      <span class="pl-bar" title="Corte ${pc(a.corte, 0)} · Manter ${pc(a.manter, 0)} · Alta ${pc(a.alta, 0)}"><i class="pl-cor" style="width:${a.corte.toFixed(1)}%"></i><i class="pl-man" style="width:${a.manter.toFixed(1)}%"></i><i class="pl-alt" style="width:${a.alta.toFixed(1)}%"></i></span>
      <span class="pl-w">${mud}</span>
    </div>`;
  }
  async function placar() {
    const sec = document.getElementById('ana-sec-fed'), split = document.getElementById('pj-split');
    if (!sec || !split || document.getElementById('pj-placar')) return;
    const box = document.createElement('section');
    box.id = 'pj-placar';
    box.className = 'pl-box';
    box.innerHTML = '<div class="pl-msg">Carregando o placar Fed x Copom…</div>';
    split.before(box);
    // fed.js e copom.js chegam quando a seção aparece; espera até 25 s
    for (let i = 0; i < 50 && !(window.__fedResumo && window.__copomResumo); i++) await new Promise((r) => setTimeout(r, 500));
    const [fed, cop] = await Promise.all([window.__fedResumo?.().catch(() => null), window.__copomResumo?.().catch(() => null)]);
    const col = (titulo, sub, linhas) => `<div class="pl-col"><div class="pl-h"><b>${titulo}</b><span>${sub}</span></div>${linhas || '<div class="pl-msg">Sem preços agora.</div>'}</div>`;
    box.innerHTML = `<div class="pl-cab"><h3>Placar Fed x Copom</h3><span>chance de cada decisão nas próximas reuniões, e a mudança em uma semana</span></div>
      <div class="pl-grid">
        ${col('Fed (EUA)', fed?.alvo ? `faixa atual ${nf(fed.alvo.min, 2)}–${nf(fed.alvo.max, 2)}%` : '', (fed?.reunioes || []).slice(0, 4).map((r) => linhaPlacar(r, true)).join(''))}
        ${col('Copom (Brasil)', ok(cop?.selic) ? `Selic atual ${nf(cop.selic, 2)}%` : '', (cop?.reunioes || []).slice(0, 4).map((r) => linhaPlacar(r, false)).join(''))}
      </div>
      <p class="pl-foot"><i class="pl-cor"></i>corte <i class="pl-man"></i>manter <i class="pl-alt"></i>alta · Tirado dos preços de mercado: futuros de Fed Funds (CBOT) e opções de Copom (B3). Mostra o que o mercado precifica, não é previsão nossa.</p>`;
  }

  /* ---------- 2) e 3) Quem compra o Brasil + alerta de insider ---------- */
  const extra = document.querySelector('#analysis-panel .ana-extra');
  if (extra && !document.getElementById('ana-sec-radar')) {
    const s = document.createElement('div');
    s.className = 'market-section';
    s.id = 'ana-sec-radar';
    s.innerHTML = '<div class="market-section-head"><span class="sec-icon"><i class="fas fa-satellite-dish"></i></span><h2>Quem compra o Brasil</h2><span class="sec-count">estrangeiro, insiders e especuladores</span></div><div id="radar-root"><div class="pl-msg">Os três fluxos carregam quando você chega aqui.</div></div>';
    extra.prepend(s);
  }

  function ultimoMesInsider(ins) {
    const parc = new Set(ins.parciais || []);
    for (let i = ins.meses.length - 1; i >= 0; i--) if (!parc.has(ins.meses[i])) return i;
    return ins.meses.length - 1;
  }
  function alertasInsider(ins) {
    const i = ultimoMesInsider(ins), m = ins.meses[i];
    return (ins.ops || []).filter((o) => o[2] === 'C' && o[6] >= 5000 && String(o[3]).slice(0, 7) >= m)
      .sort((a, b) => b[6] - a[6]).slice(0, 8)
      .map(([ei, cargo, , dia, q, p, vol]) => ({ e: ins.emp[ei], cargo, dia, q, p, vol }));
  }
  function avisoInsider(ins) {
    const al = alertasInsider(ins);
    if (!al.length || typeof window.toast !== 'function' || limitado()) return;
    const chave = al.map((a) => `${a.e?.cvm}:${a.dia}:${a.vol}`).sort().join('|');
    let visto = '';
    try { visto = localStorage.getItem('mm_pro_ins_visto') || ''; } catch (e) { /* sem armazenamento */ }
    if (visto === chave) return;
    try { localStorage.setItem('mm_pro_ins_visto', chave); } catch (e) { /* cheio */ }
    const a = al[0];
    window.toast(`Alerta de insider: ${a.cargo.toLowerCase()} da ${(a.e?.t || [])[0] || a.e?.n} comprou ${rmil(a.vol)} em ações (${dmy(a.dia).slice(0, 5)}). Veja em Macro e Fluxo › Quem compra o Brasil.`, 'info');
  }

  async function radar() {
    const root = document.getElementById('radar-root');
    if (!root || root.dataset.ok) return;
    root.dataset.ok = '1';
    root.innerHTML = '<div class="pl-msg">Carregando estrangeiro, insiders e especuladores…</div>';
    const [fx, ins, cot] = await Promise.all([json('fluxo/fluxo.json'), json('insiders/insiders.json'), json('posicoes/cot.json')]);

    // estrangeiro: últimos 5 pregões, mês corrente e ano
    let est = null;
    if (fx?.dias?.length) {
      const d = fx.dias.slice().sort((a, b) => (a.data < b.data ? -1 : 1));
      const ult = d[d.length - 1], m = ult.data.slice(0, 7), y = ult.data.slice(0, 4);
      const sal = (x) => x?.tipos?.estrangeiro?.saldo;
      const cinco = d.slice(-5).reduce((s, x) => s + (sal(x) || 0), 0);
      const mes = d.filter((x) => x.data.startsWith(m)).reduce((s, x) => s + (sal(x) || 0), 0);
      const ano = Object.entries(fx.meses || {}).filter(([k]) => k.startsWith(y) && k !== m).reduce((s, [, v]) => s + (v.tipos?.estrangeiro?.saldo || 0), 0) + mes;
      est = { ult: ult.data, cinco, mes, ano, ultimo: sal(ult), pregoes: d.slice(-10).map((x) => [x.data, sal(x)]) };
    }
    // insiders: último mês completo
    let insd = null;
    if (ins?.meses?.length) {
      const i = ultimoMesInsider(ins), c = ins.tot.ctl[i] || [0, 0], a = ins.tot.adm[i] || [0, 0];
      const top = ins.emp.map((e) => { const x = e.m[String(i)] || [0, 0, 0, 0]; return { e, liq: x[0] - x[1] + x[2] - x[3], c: x[0] + x[2] }; })
        .filter((x) => x.liq > 0).sort((p, q) => q.liq - p.liq).slice(0, 5);
      insd = { mes: ins.meses[i], ctl: c[0] - c[1], adm: a[0] - a[1], compra: c[0] + a[0], venda: c[1] + a[1], top, alertas: alertasInsider(ins) };
    }
    // especuladores no real: não comerciais comprados menos vendidos
    let esp = null;
    const brl = (cot?.mercados || []).find((x) => x.k === 'brl');
    if (brl?.semanas?.length) {
      const sm = brl.semanas, u = sm[sm.length - 1], o = sm[sm.length - 2];
      const liq = (x) => x.el - x.es;
      const tres = sm.slice(-156).map(liq), atual = liq(u);
      const pos = tres.filter((v) => v <= atual).length / tres.length * 100;
      esp = { d: u.d, liq: atual, sem: o ? atual - liq(o) : null, pct: pos, oi: u.oi };
    }

    const sinal = (v) => (!ok(v) || v === 0 ? 0 : v > 0 ? 1 : -1);
    const votos = [est && sinal(est.mes), insd && sinal(insd.ctl + insd.adm), esp && sinal(esp.liq)].filter((v) => v != null);
    const comp = votos.filter((v) => v > 0).length, vend = votos.filter((v) => v < 0).length;
    const leitura = votos.length < 3 ? 'Falta um dos três fluxos para a leitura completa.'
      : comp === 3 ? 'Os três estão do lado comprador: o estrangeiro coloca dinheiro na B3 no mês, os insiders compram mais do que vendem e os especuladores estão comprados em real.'
        : vend === 3 ? 'Os três estão do lado vendedor: o estrangeiro tira dinheiro da B3 no mês, os insiders vendem mais do que compram e os especuladores estão vendidos em real.'
          : `Sinais divididos: ${comp} do lado comprador e ${vend} do lado vendedor.`;
    const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'dn' : '');
    const spark = (pts) => {
      if (!pts?.length) return '';
      const mx = Math.max(...pts.map((p) => Math.abs(p[1] || 0)), 1), W = 100 / pts.length;
      return `<svg class="rd-spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="100" y1="20" y2="20"/>${pts.map((p, i) => { const h = Math.abs(p[1] || 0) / mx * 18; return `<rect class="${(p[1] || 0) >= 0 ? 'up' : 'dn'}" x="${(i * W + W * 0.15).toFixed(2)}" width="${(W * 0.7).toFixed(2)}" y="${((p[1] || 0) >= 0 ? 20 - h : 20).toFixed(2)}" height="${Math.max(0.6, h).toFixed(2)}"><title>${dmy(p[0])}: ${rmil(p[1], true)}</title></rect>`; }).join('')}</svg>`;
    };
    root.innerHTML = `
      <p class="rd-lei"><b>Leitura:</b> ${esc(leitura)} <span>Descreve o que cada grupo fez; não é recomendação de compra ou venda.</span></p>
      <div class="rd-grid">
        <section class="rd-card">
          <h3>Estrangeiro na B3</h3>
          ${est ? `<div class="rd-big ${cls(est.mes)}">${rmil(est.mes, true)}</div><div class="rd-sub">saldo no mês até ${dmy(est.ult).slice(0, 5)}</div>
          ${spark(est.pregoes)}
          <dl class="rd-dl"><dt>Último pregão</dt><dd class="${cls(est.ultimo)}">${rmil(est.ultimo, true)}</dd><dt>5 pregões</dt><dd class="${cls(est.cinco)}">${rmil(est.cinco, true)}</dd><dt>No ano</dt><dd class="${cls(est.ano)}">${rmil(est.ano, true)}</dd></dl>
          <p class="rd-fonte">B3, Boletim Diário (participação dos investidores no mercado à vista)</p>` : '<div class="pl-msg">Sem o fluxo da B3 agora.</div>'}
        </section>
        <section class="rd-card">
          <h3>Insiders (controladores e diretores)</h3>
          ${insd ? `<div class="rd-big ${cls(insd.ctl + insd.adm)}">${rmil(insd.ctl + insd.adm, true)}</div><div class="rd-sub">compras menos vendas em ${esc(nomeMes(insd.mes))}</div>
          <dl class="rd-dl"><dt>Controladores</dt><dd class="${cls(insd.ctl)}">${rmil(insd.ctl, true)}</dd><dt>Conselho e diretoria</dt><dd class="${cls(insd.adm)}">${rmil(insd.adm, true)}</dd><dt>Compraram / venderam</dt><dd>${rmil(insd.compra)} / ${rmil(insd.venda)}</dd></dl>
          ${insd.top.length ? `<div class="rd-tit">Quem mais comprou da própria ação</div><ol class="rd-top">${insd.top.map((x) => `<li><b>${esc((x.e.t || [])[0] || '')}</b><span>${esc(x.e.n)}</span><em class="up">${rmil(x.liq, true)}</em></li>`).join('')}</ol>` : ''}
          <p class="rd-fonte">CVM, Resolução 44 (entregue até o dia 10 do mês seguinte)</p>` : '<div class="pl-msg">Sem os dados de insiders agora.</div>'}
        </section>
        <section class="rd-card">
          <h3>Especuladores no real (CFTC)</h3>
          ${esp ? `<div class="rd-big ${cls(esp.liq)}">${esp.liq > 0 ? 'Comprados' : esp.liq < 0 ? 'Vendidos' : 'Neutros'} ${Math.abs(esp.liq).toLocaleString('pt-BR')}</div><div class="rd-sub">contratos líquidos de fundos e gestores em ${dmy(esp.d)}</div>
          <dl class="rd-dl"><dt>Na semana</dt><dd class="${cls(esp.sem)}">${ok(esp.sem) ? `${esp.sem > 0 ? '+' : esp.sem < 0 ? '−' : ''}${Math.abs(esp.sem).toLocaleString('pt-BR')} contratos` : '—'}</dd><dt>Contra os últimos 3 anos</dt><dd>${ok(esp.pct) ? `acima de ${nf(esp.pct, 0)}% das semanas` : '—'}</dd><dt>Contratos em aberto</dt><dd>${ok(esp.oi) ? esp.oi.toLocaleString('pt-BR') : '—'}</dd></dl>
          <p class="rd-fonte">CFTC, Commitments of Traders (sai na sexta com dados de terça)</p>` : '<div class="pl-msg">Sem a posição da CFTC agora.</div>'}
        </section>
      </div>
      <section class="rd-card rd-al">
        <h3><i class="fas fa-bell" aria-hidden="true"></i> Alertas de insider</h3>
        ${insd?.alertas?.length ? `<p class="rd-sub">Compras de pelo menos R$ 5 milhões por controladores ou administradores na própria empresa, a partir de ${esc(nomeMes(insd.mes))}.</p>
        <div class="rd-tw"><table class="rd-tb"><thead><tr><th>Data</th><th>Empresa</th><th>Quem</th><th class="n">Quantidade</th><th class="n">Preço</th><th class="n">Volume</th></tr></thead><tbody>${insd.alertas.map((a) => `<tr><td>${dmy(a.dia).slice(0, 5)}</td><td><b>${esc((a.e?.t || [])[0] || '')}</b> <span>${esc(a.e?.n || '')}</span></td><td>${esc(a.cargo)}</td><td class="n">${ok(a.q) ? a.q.toLocaleString('pt-BR') : '—'}</td><td class="n">${ok(a.p) ? 'R$ ' + nf(a.p, 2) : '—'}</td><td class="n up">${rmil(a.vol)}</td></tr>`).join('')}</tbody></table></div>`
          : '<p class="rd-sub">Nenhuma compra de R$ 5 milhões ou mais no último mês entregue à CVM.</p>'}
      </section>`;
    if (ins) avisoInsider(ins);
  }

  /* ---------- 4) Quem é dono (Fundamentos) ---------- */
  async function quemEDono(d, body) {
    if (!d || !body) return;
    const alvo = document.createElement('section');
    alvo.className = 'fd-box qd-box';
    alvo.innerHTML = '<div class="fd-bh"><h3>Quem é dono</h3></div><div class="pl-msg">Carregando os acionistas…</div>';
    body.appendChild(alvo);
    const [don, ins] = await Promise.all([json('donos/donos.json'), json('insiders/insiders.json')]);
    if (!alvo.isConnected) return;
    const x = don?.empresas?.[String(d.cvm)];
    // insiders desta empresa nos últimos 3 meses entregues
    let insTxt = '';
    const e = ins?.emp?.find((q) => String(q.cvm) === String(d.cvm));
    if (ins && e) {
      const i = ultimoMesInsider(ins);
      let c = 0, v = 0;
      for (let k = Math.max(0, i - 2); k <= i; k++) { const m = e.m[String(k)]; if (m) { c += m[0] + m[2]; v += m[1] + m[3]; } }
      if (c || v) insTxt = `<p class="qd-ins"><i class="fas fa-user-tie" aria-hidden="true"></i> Insiders de ${esc(MES[+ins.meses[Math.max(0, i - 2)].slice(5, 7) - 1])} a ${esc(MES[+ins.meses[i].slice(5, 7) - 1])}/${ins.meses[i].slice(2, 4)}: compraram ${rmil(c)} e venderam ${rmil(v)} <b class="${c - v > 0 ? 'up' : c - v < 0 ? 'dn' : ''}">(saldo ${rmil(c - v, true)})</b></p>`;
    }
    if (!x || !x.a?.length) {
      alvo.innerHTML = `<div class="fd-bh"><h3>Quem é dono</h3></div><div class="pl-msg">A CVM não tem a posição acionária desta empresa no Formulário de Referência.</div>${insTxt}`;
      return;
    }
    const cores = ['#f5a623', '#38bdf8', '#a78bfa', '#34d399', '#f87171', '#facc15', '#22d3ee', '#fb923c', '#e879f9', '#a3e635'];
    const fora = Math.max(0, 100 - x.a.reduce((s, a) => s + a.t, 0) - (x.tes || 0));
    const barra = x.a.map((a, i) => `<i style="width:${a.t}%;background:${cores[i % cores.length]}" title="${esc(a.n)}: ${pc(a.t, 2)}"></i>`).join('')
      + (x.tes ? `<i class="qd-tes" style="width:${x.tes}%" title="Ações em tesouraria: ${pc(x.tes, 2)}"></i>` : '')
      + `<i class="qd-out" style="width:${fora}%" title="Demais acionistas: ${pc(fora, 1)}"></i>`;
    const tags = (a) => [a.c ? '<em class="qd-t c">Controlador</em>' : '', a.a ? '<em class="qd-t">Acordo</em>' : '', a.x ? '<em class="qd-t">Exterior</em>' : '', a.novo ? '<em class="qd-t n">Novo</em>' : ''].join('');
    const delta = (a) => (a.novo ? '<span class="up">novo</span>' : !ok(a.d) ? '—' : a.d === 0 ? '<span class="qd-mut">=</span>' : `<span class="${a.d > 0 ? 'up' : 'dn'}">${pp(a.d, 2)}</span>`);
    const ano = (x.ref || '').slice(0, 4), anoAnt = (x.ref_ant || '').slice(0, 4);
    alvo.innerHTML = `
      <div class="fd-bh"><h3>Quem é dono</h3><span class="qd-ref">Formulário de Referência ${esc(ano)}${anoAnt ? ` · mudança contra ${esc(anoAnt)}` : ''}</span></div>
      <div class="qd-bar" role="img" aria-label="Composição das ações">${barra}</div>
      <div class="qd-kp">
        <div><span>Free float</span><b>${pc(x.ff, 1)}</b><small>ON ${pc(x.ff_on, 1)} · PN ${pc(x.ff_pn, 1)}</small></div>
        <div><span>Acionistas pessoa física</span><b>${ok(x.qpf) ? x.qpf.toLocaleString('pt-BR') : '—'}</b><small>${ok(x.qin) ? `${x.qin.toLocaleString('pt-BR')} institucionais` : ''}</small></div>
        <div><span>Em tesouraria</span><b>${pc(x.tes || 0, 2)}</b><small>ações recompradas pela empresa</small></div>
      </div>
      <div class="fd-tbl"><table class="qd-tb"><thead><tr><th>Acionista</th><th class="n">ON</th><th class="n">PN</th><th class="n">Total</th><th class="n">Mudança</th></tr></thead>
        <tbody>${x.a.map((a, i) => `<tr><th><i class="qd-cor" style="background:${cores[i % cores.length]}"></i>${esc(a.n)} ${tags(a)}</th><td class="n">${pc(a.on, 2)}</td><td class="n">${pc(a.pn, 2)}</td><td class="n"><b>${pc(a.t, 2)}</b></td><td class="n">${delta(a)}</td></tr>`).join('')}</tbody></table></div>
      ${x.saiu?.length ? `<p class="qd-saiu">Saíram da lista desde ${esc(anoAnt)}: ${x.saiu.map((s) => `${esc(s.n)} (${pc(s.t, 2)})`).join(' · ')}</p>` : ''}
      ${insTxt}
      <p class="rd-fonte">CVM, Formulário de Referência (posição acionária e distribuição de capital), licença ODbL. Participação sobre o total de ações; só acionistas diretos com 5% ou mais de alguma classe, ou que a empresa escolheu informar.</p>`;
  }
  window.__proEmpresa = (d, body) => { quemEDono(d, body).catch(() => { /* sem dados */ }); };

  /* ---------- quando cada parte aparece ---------- */
  const ver = (el, fn) => {
    if (!el) return;
    if ('IntersectionObserver' in window) new IntersectionObserver((es, io) => { if (es.some((q) => q.isIntersecting)) { io.disconnect(); fn(); } }, { rootMargin: '400px 0px' }).observe(el);
    else fn();
  };
  const inicia = () => {
    ver(document.getElementById('ana-sec-fed'), placar);
    ver(document.getElementById('ana-sec-radar'), radar);
    // o alerta de insider aparece mesmo sem abrir a seção (uma vez por conjunto de operações)
    setTimeout(() => json('insiders/insiders.json').then((ins) => ins && avisoInsider(ins)).catch(() => {}), 8000);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inicia); else inicia();

  const css = document.createElement('style');
  css.textContent = `
  .pl-msg { padding:18px; text-align:center; color:var(--text-3); font-size:13px; }
  .pl-box { border:1px solid var(--line); border-radius:12px; background:var(--surface); margin:0 0 12px; overflow:hidden; }
  .pl-cab { display:flex; align-items:baseline; gap:10px; flex-wrap:wrap; padding:10px 14px; border-bottom:1px solid var(--line); background:color-mix(in srgb, var(--surface-2) 70%, transparent); }
  .pl-cab h3 { margin:0; font-size:12px; font-weight:800; letter-spacing:.08em; text-transform:uppercase; color:var(--text); }
  .pl-cab span { font-size:12px; color:var(--text-3); }
  .pl-grid { display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); }
  .pl-col + .pl-col { border-left:1px solid var(--line); }
  .pl-h { display:flex; align-items:baseline; justify-content:space-between; gap:8px; padding:9px 14px 4px; }
  .pl-h b { font-size:13px; } .pl-h span { font-size:11.5px; color:var(--text-3); font-family:'JetBrains Mono', monospace; }
  .pl-l { display:grid; grid-template-columns:52px minmax(0,1.3fr) minmax(70px,1fr) minmax(0,1.2fr); gap:10px; align-items:center; padding:7px 14px; font-size:12.5px; }
  .pl-l:nth-child(odd) { background:color-mix(in srgb, var(--text) 4%, transparent); }
  .pl-d { font-family:'JetBrains Mono', monospace; color:var(--text-2); font-weight:700; }
  .pl-top b { font-weight:700; } .pl-top { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .pl-bar { display:flex; height:8px; border-radius:4px; overflow:hidden; background:var(--surface-2); }
  .pl-bar i { display:block; height:100%; }
  .pl-w { display:flex; gap:8px; flex-wrap:wrap; font-size:11.5px; font-family:'JetBrains Mono', monospace; }
  .pl-mut { color:var(--text-3); }
  i.pl-cor, .pl-bar .pl-cor { background:#34d399; } i.pl-man, .pl-bar .pl-man { background:#60a5fa; } i.pl-alt, .pl-bar .pl-alt { background:#f87171; }
  span.pl-cor, .pl-top.pl-cor b { color:#34d399; } span.pl-alt, .pl-top.pl-alt b { color:#f87171; } .pl-top.pl-man b { color:#60a5fa; }
  body.light span.pl-cor, body.light .pl-top.pl-cor b { color:#047857; } body.light span.pl-alt, body.light .pl-top.pl-alt b { color:#b91c1c; } body.light .pl-top.pl-man b { color:#1d4ed8; }
  .pl-foot { margin:0; padding:8px 14px 10px; font-size:11.5px; color:var(--text-3); border-top:1px solid var(--line); }
  .pl-foot i { display:inline-block; width:9px; height:9px; border-radius:2px; margin:0 3px 0 6px; vertical-align:-1px; }
  @media (max-width: 900px) { .pl-grid { grid-template-columns:minmax(0,1fr); } .pl-col + .pl-col { border-left:0; border-top:1px solid var(--line); } .pl-l { grid-template-columns:46px minmax(0,1fr) 70px; } .pl-w { grid-column:2 / -1; } }

  #radar-root { display:flex; flex-direction:column; gap:12px; }
  .rd-lei { margin:0; padding:11px 14px; border:1px solid var(--line); border-left:3px solid var(--accent, #f5a623); border-radius:10px; background:var(--surface); font-size:13.5px; line-height:1.5; }
  .rd-lei span { display:block; color:var(--text-3); font-size:11.5px; margin-top:3px; }
  .rd-grid { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:12px; }
  .rd-card { border:1px solid var(--line); border-radius:12px; background:var(--surface); padding:12px 14px; min-width:0; }
  .rd-card h3 { margin:0 0 8px; font-size:11px; font-weight:800; letter-spacing:.08em; text-transform:uppercase; color:var(--text-2); }
  .rd-big { font-size:24px; font-weight:800; font-family:'JetBrains Mono', monospace; letter-spacing:-.02em; }
  .rd-sub { font-size:12px; color:var(--text-3); margin:2px 0 8px; }
  .rd-dl { display:grid; grid-template-columns:auto auto; justify-content:space-between; gap:5px 12px; margin:8px 0 0; font-size:12.5px; }
  .rd-dl dt { color:var(--text-2); } .rd-dl dd { margin:0; text-align:right; font-family:'JetBrains Mono', monospace; font-weight:700; }
  .rd-tit { margin:12px 0 4px; font-size:11px; color:var(--text-3); text-transform:uppercase; letter-spacing:.06em; }
  .rd-top { margin:0; padding:0; list-style:none; font-size:12.5px; }
  .rd-top li { display:grid; grid-template-columns:54px minmax(0,1fr) auto; gap:8px; padding:4px 0; border-top:1px solid color-mix(in srgb, var(--line) 50%, transparent); }
  .rd-top span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-2); }
  .rd-top em { font-style:normal; font-family:'JetBrains Mono', monospace; font-weight:700; }
  .rd-spark { width:100%; height:40px; margin:2px 0 4px; }
  .rd-spark line { stroke:var(--line); stroke-width:.5; }
  .rd-spark rect.up { fill:#34d399; } .rd-spark rect.dn { fill:#f87171; }
  .rd-fonte { margin:10px 0 0; font-size:11px; color:var(--text-3); }
  #radar-root .up, .qd-box .up { color:#34d399; } #radar-root .dn, .qd-box .dn { color:#f87171; }
  body.light #radar-root .up, body.light .qd-box .up { color:#047857; } body.light #radar-root .dn, body.light .qd-box .dn { color:#b91c1c; }
  .rd-al h3 i { color:var(--accent, #f5a623); }
  .rd-tw { overflow-x:auto; }
  .rd-tb { width:100%; border-collapse:collapse; font-size:12.5px; }
  .rd-tb th { text-align:left; font-size:11px; color:var(--text-3); font-weight:600; padding:6px 8px; border-bottom:1px solid var(--line); }
  .rd-tb td { padding:6px 8px; border-bottom:1px solid color-mix(in srgb, var(--line) 50%, transparent); white-space:nowrap; }
  .rd-tb td span { color:var(--text-3); }
  .rd-tb tbody tr:nth-child(even) { background:color-mix(in srgb, var(--text) 4%, transparent); }
  .rd-tb .n { text-align:right; font-family:'JetBrains Mono', monospace; }
  @media (max-width: 1100px) { .rd-grid { grid-template-columns:minmax(0,1fr); } }

  .qd-box { margin-top:12px; }
  .qd-ref { font-size:11.5px; color:var(--text-3); }
  .qd-bar { display:flex; height:14px; margin:12px 14px 4px; border-radius:7px; overflow:hidden; background:var(--surface-2); }
  .qd-bar i { display:block; height:100%; }
  .qd-bar .qd-tes { background:repeating-linear-gradient(45deg, var(--text-3) 0 3px, transparent 3px 6px); }
  .qd-bar .qd-out { background:color-mix(in srgb, var(--text) 14%, transparent); }
  .qd-kp { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:10px; padding:10px 14px; }
  .qd-kp div { display:flex; flex-direction:column; gap:2px; }
  .qd-kp span { font-size:11px; color:var(--text-3); text-transform:uppercase; letter-spacing:.05em; }
  .qd-kp b { font-size:18px; font-family:'JetBrains Mono', monospace; }
  .qd-kp small { font-size:11.5px; color:var(--text-3); }
  .qd-tb th { text-align:left; font-weight:600; } .qd-tb tbody th { font-weight:500; white-space:normal; }
  .qd-tb .n { text-align:right; font-family:'JetBrains Mono', monospace; white-space:nowrap; }
  .qd-tb thead th:first-child, .qd-tb tbody th { text-align:left; }
  .qd-tb tbody tr > * { background:transparent; }
  .qd-tb tbody tr:nth-child(even) > * { background:color-mix(in srgb, var(--text) 4%, transparent); }
  .qd-cor { display:inline-block; width:9px; height:9px; border-radius:2px; margin-right:7px; vertical-align:0; }
  .qd-t { display:inline-block; font-style:normal; font-size:10px; font-weight:700; padding:1px 6px; margin-left:4px; border-radius:6px; border:1px solid var(--line); color:var(--text-2); vertical-align:1px; }
  .qd-t.c { color:#f5a623; border-color:color-mix(in srgb, #f5a623 45%, transparent); } .qd-t.n { color:#34d399; border-color:color-mix(in srgb, #34d399 45%, transparent); }
  .qd-mut { color:var(--text-3); }
  .qd-saiu, .qd-ins { margin:8px 14px 0; font-size:12.5px; color:var(--text-2); }
  .qd-ins i { color:var(--accent, #f5a623); margin-right:4px; }
  .qd-box .rd-fonte { margin:10px 14px 12px; }
  @media (max-width: 700px) { .qd-kp { grid-template-columns:minmax(0,1fr) minmax(0,1fr); } }`;
  document.head.appendChild(css);
})();
