/* =========================================================
   MESA 3 (01/12/2026): a Mesa no estilo dos terminais profissionais, a partir do protótipo "estilo Bloomberg" do Dante.
   Mesmos dados da Mesa 1 (o mesa.js passa tudo em "api"); a Mesa 1 e a Mesa 2 continuam como estão.
   - Barra de comando: digite um ativo ou uma função (WEI, FXC, CMDT, CRVF, TOP, AI) e Enter.
   - 7 cartões no topo e 4 colunas encostadas por 1px: índices; moedas e futuros B3; commodities, juros e cripto;
     curva de juros, contratos e notícias.
   - Tabelas com cabeçalho ATIVO | ÚLT | VAR% | HORA, linha numerada, sigla do país e código curto do ativo.
   - Curva de juros com eixo à direita, grade pontilhada, mira e caixinha com ATUAL, comparação e diferença em bps.
   - Notícias no formato do feed TOP: hora, fonte e manchete.
   As linhas e cartões usam as mesmas marcas da Mesa 1 (.ms-tb[data-tb], tr[data-sym], .px/.ch/.tm, .ms-card), então o
   preço ao vivo (câmbio, cripto) e o clique que abre o gráfico funcionam como lá. Nada aqui chama a Jade sozinho:
   a tecla AI só abre o Assistente. Sem dado, mostra "—". Estilo em mesa3.css (vale em qualquer tema).
   ========================================================= */
globalThis.MMMesa3 = (() => {
  let api = null, root = null, ultimo = {}, timerCurva = null;

  /* ---------- nomes curtos (estilo terminal) ---------- */
  const CURTO = {
    '^BVSP': 'IBOV', '^GSPC': 'SPX', '^DJI': 'DOW', '^IXIC': 'NASDAQ', '^RUT': 'RUT', '^VIX': 'VIX', '^GSPTSE': 'TSX', '^MXX': 'IPC', '^MERV': 'MERVAL',
    '^STOXX50E': 'SX5E', '^GDAXI': 'DAX', '^FCHI': 'CAC', '^FTSE': 'FTSE', 'FTSEMIB.MI': 'MIB', '^IBEX': 'IBEX', '^SSMI': 'SMI', '^AEX': 'AEX',
    '^N225': 'NKY', '^HSI': 'HSI', '000001.SS': 'SHCOMP', '399001.SZ': 'SZCOMP', '^KS11': 'KOSPI', '^TWII': 'TWSE', '^AXJO': 'AS51', '^BSESN': 'SENSEX',
    __dce: 'MIN. DALIAN', 'TIO=F': 'MIN. SINGAP', 'BZ=F': 'BRENT', 'CL=F': 'WTI', 'GC=F': 'OURO FUT', 'NG=F': 'GÁS NAT', 'HG=F': 'COBRE', 'SI=F': 'PRATA FUT',
    __xau: 'OURO', __xag: 'PRATA', __xpt: 'PLATINA', __xpd: 'PALÁDIO', 'ZS=F': 'SOJA', 'ZC=F': 'MILHO', 'KC=F': 'CAFÉ', 'SB=F': 'AÇÚCAR',
    'ES=F': 'ES1 S&P FUT', 'NQ=F': 'NQ1 NDX FUT', 'YM=F': 'YM1 DOW FUT', 'RTY=F': 'RTY RUT FUT', '^IRX': 'US 3M', '^FVX': 'US 5Y', '^TNX': 'US 10Y', '^TYX': 'US 30Y',
    EWZ: 'EWZ NY', __cds: 'CDS BR 5Y',
    'BTC-USD': 'BTC/USD', 'ETH-USD': 'ETH/USD', 'SOL-USD': 'SOL/USD', 'XRP-USD': 'XRP/USD', 'BNB-USD': 'BNB/USD', 'DOGE-USD': 'DOGE/USD', 'ADA-USD': 'ADA/USD', 'BTC-BRL': 'BTC/BRL',
  };
  // etiqueta da função de cada bloco, como nas telas WEI/FXC/CMDT
  const META = { am: 'WEI // AMER', eu: 'WEI // EMEA', as: 'WEI // APAC', dx: 'FXC // G7', em: 'FXC // EM', co: 'CMDT // SPOT & FUT', ou: 'GLOBAL RATES', cr: 'USD · 24H' };
  const FUNCOES = { WEI: 'm3c-wei', FXC: 'm3c-fxc', CMDT: 'm3c-cmdt', CRVF: 'm3b-crvf', TOP: 'm3b-top' };
  // sigla da fonte da notícia (curta, em ciano); sem sigla conhecida, as primeiras letras
  const SIGLA = { Reuters: 'RTRS', Bloomberg: 'BBG', 'Bloomberg Línea': 'BBG', CNBC: 'CNBC', 'Financial Juice': 'FJ', ForexLive: 'FXL', ZeroHedge: 'ZH', 'Zero Hedge': 'ZH',
    InfoMoney: 'INFO', Valor: 'VALOR', 'Valor Econômico': 'VALOR', 'Investing.com': 'INV', 'Investing.com BR': 'INV', 'Money Times': 'MT', Estadão: 'ESTD', Folha: 'FOLHA',
    'Folha de S.Paulo': 'FOLHA', G1: 'G1', Exame: 'EXAME', BitNotícias: 'BITN', Suno: 'SUNO', 'Wall Street Journal': 'WSJ', 'Financial Times': 'FT', 'The Economist': 'ECON',
    MarketWatch: 'MKTW', 'Yahoo Finance': 'YHOO', 'Agência Brasil': 'ABR', 'Banco Central': 'BCB', B3: 'B3', CVM: 'CVM' };
  const sigla = (f) => SIGLA[f] || String(f || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]/g, '').slice(0, 5).toUpperCase() || '—';
  const pais = (cc, tid) => (tid === 'cr' ? 'CR' : /^X[A-Z]{2}$/.test(cc || '') ? 'GL' : cc || '—');

  /* ---------- pedaços ---------- */
  const e = (s) => api.esc(s);
  const ok = (v) => v != null && isFinite(v);
  // marca a variação do preço desde o último desenho (pisca verde/vermelho quando muda)
  function pisca(id, v) {
    if (!ok(v)) return '';
    const antes = ultimo[id]; ultimo[id] = v;
    return antes == null || antes === v ? '' : v > antes ? ' m3-fu' : ' m3-fd';
  }
  const linhaVazia = (txt) => `<div class="m3-vazio">${e(txt)}</div>`;
  const cab = (cols) => `<thead><tr>${cols.map(([t, c, w]) => `<th${c ? ` class="${c}"` : ''}${w ? ` style="width:${w}"` : ''}>${t}</th>`).join('')}</tr></thead>`;
  const CAB_ATIVO = cab([['Ativo', '', '38%'], ['Últ', 'num', '27%'], ['Var%', 'num', '20%'], ['Hora', 'num', '15%']]);

  function linha(r, i, tid) {
    const [s, n, cc, d] = r;
    const q = api.q(s), has = q && ok(q.v), velho = has && !q.live;
    const curto = CURTO[s] || n.toUpperCase();
    const marca = s.startsWith('__x') ? ` data-x="${s}"` : s === '__cds' || s === '__dce' ? '' : ` data-sym="${e(s)}" data-tb="${tid}" role="button" tabindex="0"`;
    return `<tr class="${velho ? 'old' : ''}"${marca} title="${e(n)}${velho ? ' · valor salvo; a fonte não respondeu agora' : ''}">
      <td class="nm"><span class="m3-n">${i + 1})</span><span class="m3-cc">${e(pais(cc, tid))}</span><span class="m3-s">${e(curto)}</span><span class="m3-full">${e(n)}</span></td>
      <td class="px num${pisca(s, has ? q.v : null)}">${has ? api.nf(q.v, api.dec(q.v, d)) : '—'}</td>
      <td class="ch num ${api.cls(has ? q.c : null)}">${has ? api.pct(q.c) : '—'}</td>
      <td class="tm num">${has ? (velho ? 'salvo' : api.hhmm(q.ts)) : ''}</td>
    </tr>`;
  }
  const bloco = (id, titulo, meta, corpo, extra = '') => `<section class="m3-p ms-tb" data-tb="${id}" id="m3b-${id}"${extra}>
      <div class="m3-ph"><h3>${e(titulo)}</h3><span class="m3-meta">${meta}</span></div>${corpo}</section>`;
  const tabela = (t) => bloco(t.id, t.t, META[t.id] || '', `<table class="m3-t">${CAB_ATIVO}<tbody>${t.rows.map((r, i) => linha(r, i, t.id)).join('')}</tbody></table>`);

  function futB3() {
    const F = api.futB3(), L = F ? F.f : [];
    const meta = F && F.b3 ? `FECH. ${F.b3.slice(8, 10)}/${F.b3.slice(5, 7)}` : 'B3';
    const corpo = L.length ? `<table class="m3-t">${CAB_ATIVO}<tbody>${L.map((x, i) => {
      const base = x.ref || x.aj, v = x.t != null ? x.t : x.aj, c = x.t != null && base ? (x.t / base - 1) * 100 : null;
      return `<tr class="${x.t == null ? 'old' : ''}" title="${e(x.nome)} · contrato ${e(x.s)}${x.t == null ? ' · sem negócio hoje, valor do ajuste anterior' : ''} · fonte: B3, atraso de cerca de 15 min">
        <td class="nm"><span class="m3-n">${i + 1})</span><span class="m3-cc">BR</span><span class="m3-s">${e(x.s)}</span><span class="m3-full">${e(x.nome)}</span></td>
        <td class="px num${pisca('b3:' + x.s, v)}">${v != null ? api.nf(v, x.d) : '—'}</td>
        <td class="ch num ${api.cls(c)}">${c != null ? api.pct(c) : x.t == null ? 'AJ' : '—'}</td>
        <td class="tm num">${F.b3 ? F.b3.slice(11, 16) : ''}</td></tr>`;
    }).join('')}</tbody></table>` : linhaVazia(F === null ? 'Carregando futuros da B3…' : 'Futuros da B3 indisponíveis agora.');
    return `<section class="m3-p" id="m3b-b3"><div class="m3-ph"><h3>Futuros B3</h3><span class="m3-meta">${meta}</span></div>${corpo}</section>`;
  }

  function cripto() {
    const corpo = `<table class="m3-t">${CAB_ATIVO}<tbody>${api.CRIPTO_TB.map(([s, n], i) => {
      const q = api.q(s), has = q && ok(q.v);
      return `<tr data-sym="${e(s)}" data-name="${e(n)}" data-cr="${e(s)}" data-tb="cr" class="${has && !q.live ? 'old' : ''}" title="${e(n)}">
        <td class="nm"><span class="m3-n">${i + 1})</span><span class="m3-cc">CR</span><span class="m3-s">${e(CURTO[s] || n)}</span><span class="m3-full">${e(n)}</span></td>
        <td class="px num${pisca(s, has ? q.v : null)}">${has ? (s === 'BTC-BRL' ? 'R$ ' : '') + api.nf(q.v, q.v < 2 ? 4 : 2) : '—'}</td>
        <td class="ch num ${api.cls(has ? q.c : null)}">${has ? api.pct(q.c) : '—'}</td>
        <td class="tm num">${has ? api.hhmm(q.ts) : ''}</td></tr>`;
    }).join('')}</tbody></table>`;
    return bloco('cr', 'Cripto', META.cr, corpo);
  }

  /* ---------- cartões do topo ---------- */
  const faisca = (vals, up) => {
    if (!vals || vals.length < 2) return '<div class="m3-sp"></div>';
    const w = 120, h = 24, mn = Math.min(...vals), mx = Math.max(...vals), r = mx - mn || 1;
    const p = vals.map((v, i) => `${(i / (vals.length - 1) * w).toFixed(1)},${(h - 2 - (v - mn) / r * (h - 4)).toFixed(1)}`).join(' ');
    return `<svg class="m3-sp" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${p}" fill="none" stroke="${up ? 'var(--m3-up)' : 'var(--m3-dn)'}" stroke-width="1.3" vector-effect="non-scaling-stroke"/></svg>`;
  };
  function cartao(c) {
    const X = api.X();
    if (c.s === '__juros') {
      const f = X.fed, s = X.selic, hoje = api.isoDay();
      const dm = (d) => (d ? d.split('-').reverse().slice(0, 2).join('/') : '—');
      return `<div class="m3-k m3-kj"><div class="m3-kt"><span>JUROS: FED &amp; SELIC</span></div>
        <div class="m3-kr"><em>FED</em><b>${f ? `${api.nf(f.lo, 2)}–${api.nf(f.up, 2)}%` : '—'}</b></div>
        <div class="m3-kr"><em>SELIC</em><b>${s ? `${api.nf(s.v, 2)}%` : '—'}</b></div>
        <div class="m3-ks">FOMC ${dm(api.FOMC.find((d) => d >= hoje))} · COPOM ${dm(api.COPOM().find((d) => d >= hoje))}</div></div>`;
    }
    if (c.s === '__dce') {
      const m = X.dce, has = !!m;
      return `<div class="m3-k" title="Bolsa de Dalian (China), contrato principal do minério de ferro, em US$ por tonelada. A variação é a do contrato, em yuan.">
        <div class="m3-kt"><span>MINÉRIO (DALIAN)</span><em class="${api.cls(has ? m.c : null)}">${has && m.c != null ? api.pct(m.c) : '—'}</em></div>
        <div class="m3-kv">${has ? 'US$ ' + api.nf(m.v, 2) : '—'}</div>
        <div class="m3-ks">${has && m.cny != null ? `¥ ${api.nf(m.cny, 1)} / ton` : 'por tonelada'}${has ? ' · ' + api.hhmm(m.ts) : ''}</div></div>`;
    }
    const q = api.q(c.s), has = q && ok(q.v);
    return `<div class="m3-k ms-card${has && !q.live ? ' old' : ''}" data-sym="${e(c.s)}" data-name="${e(c.n)}" role="button" tabindex="0" title="Abrir o gráfico de ${e(c.n)}">
      <div class="m3-kt ms-ct"><span>${e(c.n.toUpperCase())}</span><em class="${api.cls(has ? q.c : null)}">${has ? api.pct(q.c) : '—'}</em></div>
      <div class="m3-kv ms-cv${pisca('k:' + c.s, has ? q.v : null)}">${has ? e(c.pre) + api.nf(q.v, c.d) : '—'}</div>
      ${faisca(has ? q.sp : null, has && q.c >= 0)}</div>`;
  }

  /* ---------- curva de juros ---------- */
  const NOME_CURVA = { di: 'DI', dap: 'REAL', pre: 'PRÉ', ipca: 'IPCA+' };
  function curvaHTML() {
    const C = api.curva(), k = C.kind;
    const s2 = api.interp(C.pts, 2), s5 = api.interp(C.pts, 5), c2 = api.interp(C.cmp, 2), c5 = api.interp(C.cmp, 5);
    const sl = ok(s2) && ok(s5) ? Math.round((s5 - s2) * 100) : null;
    const dsl = sl != null && ok(c2) && ok(c5) ? sl - Math.round((c5 - c2) * 100) : null;
    const sinal = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
    const cmpNome = C.cmpRot === 'o ajuste' || C.cmpRot === 'ajuste' ? 'Ajuste' : C.cmpRot || 'Comparação';
    const rot = (v) => (Math.abs(v) === 1 ? 'bp' : 'bps');
    // 02/12/2026: contratos em lista curta (5 vencimentos), variação em bps, fechada até a pessoa abrir
    let aberto = false; try { aberto = localStorage.getItem('mm_m3_contratos') === '1'; } catch (er) { /* sem acesso */ }
    const ano = new Date().getFullYear(), alvo = [1, 3, 5, 7, 10].map((n) => String(ano + n).slice(2));
    let lista = k === 'di' ? C.contratos.filter((c) => alvo.includes(String(c.s).slice(-2))) : C.contratos;
    if (lista.length > 5) { const p = (lista.length - 1) / 4; lista = [0, 1, 2, 3, 4].map((n) => lista[Math.round(n * p)]); }
    const contratos = lista.length ? `<button type="button" class="m3-ctg" data-m3-ct aria-expanded="${aberto}">${k === 'di' ? 'Contratos DI' : k === 'dap' ? 'Contratos DAP' : 'Títulos'} ${aberto ? '▾' : '▸'}</button>${aberto ? `<table class="m3-t m3-ct">${cab([['Contrato', '', '52%'], ['Taxa', 'num', '24%'], ['Var. (bps)', 'num', '24%']])}<tbody>${lista.map((c) => {
      const v = ok(c.taxa) && ok(c.aj) ? Math.round((c.taxa - c.aj) * 100) : null, d = C.vivo ? 3 : 2;
      return `<tr><td class="nm"><span class="m3-s m3-amb">${e(c.s)}</span> <span class="m3-mut">${e(c.sub)}</span></td>
        <td class="num m3-w">${ok(c.taxa) ? api.nf(c.taxa, d) : '—'}</td><td class="num ${api.cls(v)}">${v != null ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}` : '—'}</td></tr>`;
    }).join('')}</tbody></table>` : ''}` : '';
    const cmpSel = C.cmpSel ? C.cmpSel.replace('class="ms-cmp"', 'class="m3-cmp" aria-label="Comparar a curva com"').replace('>Sem comparação<', '>Sem comparação<') : '';
    return `<div class="m3-ph"><h3>Curva de juros</h3><span class="m3-tabs" role="group" aria-label="Tipo de curva">${Object.entries(NOME_CURVA).map(([id, n]) => `<button type="button" data-c3="${id}" class="${id === k ? 'on' : ''}">${n}</button>`).join('')}</span></div>
      <div class="m3-cm"><span>Inclinação 2a-5a: <b>${sl != null ? sinal(sl) + ' bps' : '—'}</b>${dsl != null ? ` <span class="${api.cls(dsl)}">(${sinal(dsl)} ${rot(dsl)} vs ${e(cmpNome.toLowerCase())})</span>` : ''}</span>
        <span class="m3-leg"><i class="m3-la"></i>Atual${C.cmp.length >= 2 ? `<i class="m3-lb"></i>${e(cmpNome)}` : ''}</span></div>
      ${cmpSel ? `<div class="m3-cmpl"><label>Comparar com ${cmpSel}</label></div>` : ''}
      <div class="m3-cw">${C.pts.length >= 2 ? '' : linhaVazia(C.vazio)}</div>
      ${contratos}
      ${C.fonte ? `<div class="m3-foot">${e(C.fonte)}.</div>` : ''}`;
  }
  // mesmo desenho do protótipo: eixo das taxas à direita, grade pontilhada, linha fina, mira e caixinha ao passar o mouse
  function desenharCurva() {
    const box = root?.querySelector('.m3-cw'); if (!box) return;
    const C = api.curva(), pts = C.pts, cmp = C.cmp;
    if (pts.length < 2) return;
    const W = Math.max(280, box.clientWidth), H = 190, L = 10, R = 48, T = 12, B = 22;
    const todos = [...pts, ...cmp];
    let y0 = Math.min(...todos.map((p) => p.taxa)), y1 = Math.max(...todos.map((p) => p.taxa));
    const pad = Math.max(0.05, (y1 - y0) * 0.1); y0 -= pad; y1 += pad;
    const xMin = Math.min(...pts.map((p) => p.y)), xMax = Math.max(...todos.map((p) => p.y));
    const PX = (y) => L + ((y - xMin) / ((xMax - xMin) || 1)) * (W - L - R), PY = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
    const linhaPts = (ps) => ps.map((p) => `${PX(p.y).toFixed(1)},${PY(p.taxa).toFixed(1)}`).join(' ');
    const passos = 4, d = C.vivo ? 3 : 2;
    let grade = '';
    for (let i = 0; i <= passos; i++) {
      const v = y1 - (y1 - y0) * i / passos, y = PY(v);
      grade += `<line x1="${L}" x2="${W - R}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" class="m3-g"/><text x="${W - R + 6}" y="${(y + 3).toFixed(1)}" class="m3-ax">${api.nf(v, 2)}</text>`;
    }
    const anos = [...new Set(pts.map((p) => p.venc.getFullYear()))];
    const passoAno = Math.ceil(anos.length / Math.max(2, Math.floor((W - L - R) / 58)));
    const rotX = anos.filter((_, i) => i % passoAno === 0).map((a) => { const p = pts.find((q) => q.venc.getFullYear() === a); return `<text x="${PX(p.y).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="m3-ax">${a}</text>`; }).join('');
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Curva de juros ${NOME_CURVA[C.kind]}">
      ${grade}<line x1="${W - R}" x2="${W - R}" y1="${T}" y2="${H - B}" class="m3-axl"/><line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" class="m3-axl"/>${rotX}
      ${cmp.length >= 2 ? `<polyline points="${linhaPts(cmp)}" class="m3-cb"/>` : ''}
      <polyline points="${linhaPts(pts)}" class="m3-ca"/>
      <line class="m3-chv" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/><line class="m3-chh" x1="${L}" x2="${W - R}" y1="0" y2="0" visibility="hidden"/>
      <rect class="m3-chd" width="6" height="6" visibility="hidden"/>
    </svg><div class="m3-tip" hidden></div>`;
    const svg = box.querySelector('svg'), tip = box.querySelector('.m3-tip');
    const [chv, chh, chd] = ['.m3-chv', '.m3-chh', '.m3-chd'].map((s) => svg.querySelector(s));
    const cmpNome = C.cmpRot === 'o ajuste' || C.cmpRot === 'ajuste' ? 'AJUSTE' : (C.cmpRot || 'COMP.').toUpperCase();
    const MES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
    const mostra = (ev) => {
      const r = svg.getBoundingClientRect(), x = (ev.clientX - r.left) * (W / r.width);
      let p = pts[0], bd = Infinity;
      pts.forEach((q) => { const dd = Math.abs(PX(q.y) - x); if (dd < bd) { bd = dd; p = q; } });
      const cx = PX(p.y), cy = PY(p.taxa);
      chv.setAttribute('x1', cx); chv.setAttribute('x2', cx); chh.setAttribute('y1', cy); chh.setAttribute('y2', cy);
      chd.setAttribute('x', cx - 3); chd.setAttribute('y', cy - 3);
      [chv, chh, chd].forEach((n) => n.setAttribute('visibility', 'visible'));
      const antes = cmp.length >= 2 ? api.interp(cmp, p.y) : null, bps = ok(antes) ? Math.round((p.taxa - antes) * 100) : null;
      const vert = p.s || `${MES[p.venc.getMonth()]}/${String(p.venc.getFullYear()).slice(2)}`;
      tip.innerHTML = `<div class="m3-th">${NOME_CURVA[C.kind]} // VÉRTICE ${e(vert)}</div>
        <div class="m3-tr"><span>VENC.:</span><span>${String(p.venc.getDate()).padStart(2, '0')}/${String(p.venc.getMonth() + 1).padStart(2, '0')}/${p.venc.getFullYear()}</span></div>
        <div class="m3-tr"><span>ATUAL:</span><b class="m3-amb">${api.nf(p.taxa, d)}%${C.kind === 'ipca' || C.kind === 'dap' ? ' + IPCA' : ''}</b></div>
        ${ok(antes) ? `<div class="m3-tr"><span>${e(cmpNome)}:</span><span class="m3-cy">${api.nf(antes, d)}%</span></div>
        <div class="m3-tr"><span>DIFF:</span><span class="${api.cls(bps)}">${bps > 0 ? '+' : ''}${bps} bps</span></div>` : ''}
        ${C.vivo && p.hoje === false ? '<div class="m3-tr m3-mut">sem negócio hoje: ajuste anterior</div>' : ''}`;
      tip.hidden = false;
      const px = (cx / W) * r.width, larg = tip.offsetWidth || 150;
      tip.style.left = `${Math.max(4, px > r.width * 0.55 ? px - larg - 12 : px + 12)}px`;
    };
    svg.addEventListener('pointermove', mostra);
    svg.addEventListener('pointerdown', mostra);
    svg.addEventListener('pointerleave', () => { tip.hidden = true; [chv, chh, chd].forEach((n) => n.setAttribute('visibility', 'hidden')); });
  }
  function redesenharCurva() {
    const b = root?.querySelector('#m3b-crvf'); if (!b) return;
    b.innerHTML = curvaHTML();
    requestAnimationFrame(desenharCurva);
  }

  /* ---------- notícias (feed TOP) ---------- */
  function noticiasHTML() {
    const L = api.noticias();
    if (!L.length) return linhaVazia(window.__newsErro ? 'Notícias indisponíveis agora.' : 'Carregando notícias…');
    const hoje = new Date();
    return `<div class="m3-news">${L.map((n) => {
      const f = n.fonte === 'Google News' ? (n.veiculo || 'Google News') : n.fonte, t = new Date(n.data);
      const mesmoDia = t.toDateString() === hoje.toDateString();
      const hr = mesmoDia ? t.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : t.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      return `<a class="m3-ni" href="${e(n.link || '#')}" target="_blank" rel="noopener" title="${e(f)}"><span class="m3-nt">${hr}</span><span class="m3-ns">${e(sigla(f))}</span><span class="m3-nh">${e(n.titulo)}</span></a>`;
    }).join('')}</div>`;
  }

  /* ---------- barra de comando ---------- */
  const TECLAS = ['WEI', 'FXC', 'CMDT', 'CRVF', 'TOP'];
  function barraComando() {
    const st = api.estado();
    const hora = st.lastTs ? new Date(st.lastTs).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }) : '';
    return `<div class="m3-cmd">
      <form class="m3-in" autocomplete="off"><span class="m3-pr">&gt;</span><input type="text" class="m3-inp" spellcheck="false" aria-label="Ativo ou função" placeholder="DIGITE ATIVO OU FUNÇÃO (EX: IBOV, WEI, FXC, CRVF, TOP, AI) &lt;GO&gt;"><button type="submit" class="m3-go">GO</button></form>
      <span class="m3-fk">${TECLAS.map((t) => `<button type="button" data-fn="${t}">${t}</button>`).join('')}<button type="button" data-fn="AI" class="m3-ai" title="Abre o Assistente (só responde quando você pergunta)">AI &lt;GO&gt;</button></span>
      <span class="m3-st${st.errMsg ? ' err' : ''}">${st.errMsg ? 'SEM CONEXÃO' : hora ? `ATUALIZ. ${hora}` : st.busy ? 'CARREGANDO…' : 'VALORES SALVOS'}</span>
      <span class="m3-toast" role="status" hidden></span>
      <span class="m3-jan"><button type="button" class="m3-tela" data-m3-tela title="Tela cheia do navegador (some também a barra de endereço)" aria-label="Tela cheia do navegador">⛶</button><button type="button" class="m3-x" data-m3-fechar title="Fechar a Mesa 3 (Esc)" aria-label="Fechar a Mesa 3">✕</button></span>
    </div>`;
  }
  let toastT = null;
  function aviso(msg) {
    const t = root?.querySelector('.m3-toast'); if (!t) return;
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600);
  }
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  function comando(bruto) {
    const cmd = norm(bruto).replace(/\s*<?GO>?$/, '').trim();
    if (!cmd) return;
    root.querySelectorAll('.m3-hit').forEach((r) => r.classList.remove('m3-hit'));
    if (cmd === 'AI') { window.MMAssistente?.abrir?.(); return; }
    if (FUNCOES[cmd]) {
      const alvo = root.querySelector('#' + FUNCOES[cmd]);
      alvo?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      alvo?.classList.add('m3-flash'); setTimeout(() => alvo?.classList.remove('m3-flash'), 900);
      root.querySelectorAll('.m3-fk [data-fn]').forEach((b) => b.classList.toggle('on', b.dataset.fn === cmd));
      return;
    }
    if (['DI', 'REAL', 'PRE', 'IPCA', 'IPCA+'].includes(cmd)) { api.trocarCurva({ DI: 'di', REAL: 'dap', PRE: 'pre', IPCA: 'ipca', 'IPCA+': 'ipca' }[cmd]); redesenharCurva(); root.querySelector('#m3b-crvf')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    // ativo da tela: código curto, nome ou símbolo
    const linhas = [...root.querySelectorAll('.m3 tbody tr')];
    const txt = (tr) => [tr.querySelector('.m3-s')?.textContent, tr.querySelector('.m3-full')?.textContent, tr.dataset.sym].map(norm);
    const tr = linhas.find((r) => txt(r).some((t) => t === cmd)) || linhas.find((r) => txt(r).some((t) => t && t.startsWith(cmd))) || linhas.find((r) => txt(r).some((t) => t && t.includes(cmd)));
    if (tr) {
      tr.classList.add('m3-hit');
      tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
      aviso(`${tr.querySelector('.m3-s')?.textContent || cmd} <GO>: Enter de novo abre o gráfico`);
      ultimoAchado = { cmd, tr, sym: tr.dataset.sym };
      return;
    }
    // ação brasileira (PETR4, VALE3…) ou BDR fora da tela: abre o gráfico direto
    if (/^[A-Z]{4}\d{1,2}$/.test(cmd) && typeof window.openAssetChart === 'function') { window.openAssetChart(cmd + '.SA', cmd, [{ s: cmd + '.SA', n: cmd }], null, 'mesa'); return; }
    aviso(`"${cmd}" não encontrado. Tente IBOV, DXY, BRENT, PETR4, CRVF ou AI.`);
  }
  let ultimoAchado = null;

  /* ---------- montagem ---------- */
  function html(a) {
    api = a;
    const col = (n) => api.TABLES.filter((t) => t.col === n).map(tabela).join('');
    return `<div class="m3">
      ${barraComando()}
      <div class="m3-ks-row">${api.CARDS.map(cartao).join('')}</div>
      <div class="m3-grid">
        <div class="m3-col" id="m3c-wei">${col(1)}</div>
        <div class="m3-col" id="m3c-fxc">${col(2)}${futB3()}</div>
        <div class="m3-col" id="m3c-cmdt">${col(3)}${cripto()}</div>
        <div class="m3-col m3-c4">
          <section class="m3-p m3-crv" id="m3b-crvf">${curvaHTML()}</section>
          <section class="m3-p m3-top" id="m3b-top"><div class="m3-ph"><h3>Top notícias</h3><button type="button" class="m3-meta m3-lk" data-go="news-panel" title="Abrir a aba Notícias">TOP &lt;GO&gt;</button></div>${noticiasHTML()}</section>
        </div>
      </div>
    </div>`;
  }
  // tela cheia (01/12/2026, pedido do Dante): a Mesa 3 cobre a página inteira; o X (ou Esc) volta para a Mesa de antes
  function fechar() {
    document.documentElement.classList.remove('m3-cheia');
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    let ant = '1'; try { ant = localStorage.getItem('mm_mesa_anterior_v1') || '1'; } catch (e) { /* sem acesso */ }
    globalThis.MMDeskWindows?.trocarModo?.(ant === '2' ? '2' : '1');
  }
  function depois(r, a) {
    root = r; api = a;
    const m = root.querySelector('.m3'); if (!m) return;
    if (document.getElementById('mesa-panel')?.classList.contains('active')) document.documentElement.classList.add('m3-cheia');
    m.querySelector('[data-m3-fechar]')?.addEventListener('click', fechar);
    m.querySelector('[data-m3-tela]')?.addEventListener('click', () => {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      else document.documentElement.requestFullscreen?.().catch(() => aviso('O navegador não deixou abrir em tela cheia.'));
    });
    requestAnimationFrame(desenharCurva);
    const inp = m.querySelector('.m3-inp');
    m.querySelector('.m3-in').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const v = inp.value;
      // Enter de novo no mesmo ativo achado: abre o gráfico dele
      // (a Mesa pode ter sido redesenhada entre um Enter e outro: acha a linha de novo pelo símbolo)
      if (ultimoAchado && norm(v) === ultimoAchado.cmd) {
        const tr = ultimoAchado.tr.isConnected ? ultimoAchado.tr : [...root.querySelectorAll('.m3 tbody tr')].find((t) => t.dataset.sym && t.dataset.sym === ultimoAchado.sym);
        if (tr) { tr.click(); ultimoAchado = null; return; }
      }
      comando(v);
    });
    m.querySelector('.m3-fk').addEventListener('click', (ev) => { const b = ev.target.closest('[data-fn]'); if (b) comando(b.dataset.fn); });
    m.querySelector('#m3b-crvf').addEventListener('change', (ev) => {
      if (!ev.target.classList.contains('m3-cmp')) return;
      api.trocarCmp(ev.target.value); redesenharCurva();
    });
    m.querySelector('#m3b-crvf').addEventListener('click', (ev) => {
      const t = ev.target.closest('[data-m3-ct]');
      if (t) { try { localStorage.setItem('mm_m3_contratos', t.getAttribute('aria-expanded') === 'true' ? '0' : '1'); } catch (er) { /* sem acesso */ } redesenharCurva(); return; }
      const b = ev.target.closest('[data-c3]'); if (!b) return;
      api.trocarCurva(b.dataset.c3); redesenharCurva();
      api.carregarCurva().then(redesenharCurva);
    });
    // a curva ao vivo (DI e DAP) chega aos poucos: redesenha quando os dados chegam e a cada minuto
    api.carregarCurva().then(redesenharCurva);
    clearInterval(timerCurva);
    timerCurva = setInterval(() => { if (!root?.querySelector('.m3') || document.hidden) return; api.carregarCurva().then(redesenharCurva); const n = root.querySelector('#m3b-top'); if (n) n.lastElementChild.outerHTML = noticiasHTML(); }, 60 * 1000);
  }
  // "/" leva o cursor para a barra de comando quando a Mesa 3 está à vista
  addEventListener('keydown', (ev) => {
    if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const inp = root?.querySelector('.m3 .m3-inp'); if (!inp || !inp.offsetParent) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable) return;
    ev.preventDefault(); inp.focus(); inp.select();
  });
  // Esc: com algo digitado na barra, limpa; senão fecha a Mesa 3 (na tela cheia do navegador, o primeiro Esc é do navegador)
  addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || !document.documentElement.classList.contains('m3-cheia')) return;
    // uma janela aberta por cima (gráfico, ajustes) fecha primeiro
    if ([...document.querySelectorAll('[role="dialog"], [aria-modal="true"], .modal.open')].some((d) => d.offsetParent && !d.closest('#mesa-panel'))) return;
    const inp = root?.querySelector('.m3 .m3-inp');
    if (inp && document.activeElement === inp && inp.value) { inp.value = ''; return; }
    if (!root?.querySelector('.m3')?.offsetParent) return;
    ev.preventDefault(); fechar();
  });
  // saiu da aba Mesa (TOP <GO>, atalho, menu): sai da tela cheia; voltou com a Mesa 3 escolhida: volta a ela
  (function vigiarAba() {
    const p = document.getElementById('mesa-panel');
    if (!p) { setTimeout(vigiarAba, 500); return; }
    new MutationObserver(() => {
      const ativa = p.classList.contains('active');
      if (!ativa) document.documentElement.classList.remove('m3-cheia');
      else if (globalThis.MMDeskWindows?.modo?.() === '3' && p.querySelector('.m3')) document.documentElement.classList.add('m3-cheia');
    }).observe(p, { attributes: true, attributeFilter: ['class'] });
  })();
  let rs = null;
  addEventListener('resize', () => { clearTimeout(rs); rs = setTimeout(() => { if (root?.querySelector('.m3-cw')?.offsetParent) desenharCurva(); }, 150); });
  return { html, depois };
})();
