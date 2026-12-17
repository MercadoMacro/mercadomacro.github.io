/* =========================================================
   MERCADO NOVO (24/10/2026, no ar para todos): aba Mercado em cartões por região.
   Cada cartão tem bandeira, situação do pregão, um gráfico (1D, 5D, 3M) do ativo escolhido,
   uma frase calculada dos números e 4 linhas; clicar numa linha troca o gráfico.
   Ordem fixa: Ásia, Europa, EUA, Brasil, Juros, Moedas, Commodities e Cripto.
   Única visão da aba Mercado; o modo clássico selecionável saiu em 24/10/2026 (backup no ramo git backup-mercado-classico).
   A aba Mercado de sempre continua por baixo, escondida: ela traz os preços ao vivo, Selic, IPCA, Treasury 20 anos e minério.
   Fontes: lote /quotes e /history do worker (Yahoo). Sem dado, mostra "—"; a frase só aparece com números.
   ========================================================= */
(() => {
  if (window.__mercadoNovo) return;
  window.__mercadoNovo = true;
  const panel = document.getElementById('market-panel');
  if (!panel) return;
  const root = document.createElement('div');
  root.className = 'market-wrap mn-root';
  panel.prepend(root);
  panel.classList.add('mn-on');

  const PROXY = (typeof CORS_PROXY !== 'undefined' && CORS_PROXY) || 'https://shrill-meadow-89c1.danilo-nillo.workers.dev';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const getJSON = async (url, ms = 20000) => {
    const r = await fetchT(url, {}, ms);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  };
  const ok = (v) => v != null && isFinite(v);
  const nf = (v, d = 2) => (ok(v) ? v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
  const pct = (v, d = 2) => { if (!ok(v)) return '—'; const r = +v.toFixed(d); return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(d).replace('.', ',')}%`; };
  const pb = (v) => { if (!ok(v)) return '—'; const r = Math.round(v); return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r)} p.b.`; };
  const cls = (v) => (!ok(v) ? 'na' : v > 0 ? 'up' : v < 0 ? 'dn' : 'eq');

  /* ---------------- regiões ---------------- */
  // linhas: [símbolo Yahoo, nome, casas, prefixo]; mais: aparecem ao abrir o cartão (›)
  // sessão: fuso da bolsa e horário local de abertura e fechamento (feriados da B3 e de Nova York em situacao())
  // a B3 fecha às 17h enquanto vale o horário de verão nos EUA e às 18h no resto do ano
  const veraoEUA = (d = new Date()) => {
    const h = (tz) => +new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(d);
    return ((h('UTC') - h('America/New_York') + 24) % 24) === 4;
  };
  const ICON = {
    br: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="10" fill="#1f9e57"/><path d="M10 3.6 17 10l-7 6.4L3 10Z" fill="#f7d117"/><circle cx="10" cy="10" r="3.6" fill="#1d3f8f"/><path d="M6.6 9.3c2.3-.6 4.7-.3 6.8.9" stroke="#fff" stroke-width=".8" fill="none"/></svg>',
    us: '<svg viewBox="0 0 20 20"><clipPath id="mn-us"><circle cx="10" cy="10" r="10"/></clipPath><g clip-path="url(#mn-us)"><rect width="20" height="20" fill="#fff"/><path d="M0 0h20v1.54H0Zm0 3.08h20v1.54H0Zm0 3.08h20V7.7H0Zm0 3.08h20v1.54H0Zm0 3.08h20v1.54H0Zm0 3.08h20v1.54H0Zm0 3.08h20V20H0Z" fill="#c8323a"/><rect width="10" height="10.8" fill="#26387a"/></g></svg>',
    eu: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="10" fill="#1f3f99"/>' + Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6; return `<circle cx="${(10 + 5.6 * Math.cos(a)).toFixed(2)}" cy="${(10 + 5.6 * Math.sin(a)).toFixed(2)}" r=".85" fill="#ffcc00"/>`; }).join('') + '</svg>',
    as: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="10" fill="#f3f3f3"/><circle cx="10" cy="10" r="4.6" fill="#d22f3c"/></svg>',
    ju: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="10" fill="#5b6cff"/><path d="M6.5 13.5 13.5 6.5" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><circle cx="7" cy="7" r="1.6" fill="none" stroke="#fff" stroke-width="1.4"/><circle cx="13" cy="13" r="1.6" fill="none" stroke="#fff" stroke-width="1.4"/></svg>',
    co: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="10" fill="#b7791f"/><path d="M10 4.5c2.6 3 4 5 4 6.8a4 4 0 0 1-8 0c0-1.8 1.4-3.8 4-6.8Z" fill="#fff"/></svg>',
    mo: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="10" fill="#0f9a68"/><text x="10" y="14.4" text-anchor="middle" font-size="12" font-weight="700" fill="#fff" font-family="Arial, sans-serif">$</text></svg>',
    cr: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="10" fill="#f7931a"/><text x="10" y="14.2" text-anchor="middle" font-size="12" font-weight="700" fill="#fff" font-family="Arial, sans-serif">₿</text></svg>'
  };
  // os mesmos ativos da aba Mercado de sempre (MARKET_SECTIONS no app.js), agrupados por região.
  // linhas com @ vêm de fontes próprias da aba (BCB, FRED, rota do minério) e não têm gráfico
  const REGIOES = [
    { id: 'br', t: 'Brasil', tz: 'America/Sao_Paulo', ab: '10:00', fe: () => (veraoEUA() ? '17:00' : '18:00'), linhas: [['^BVSP', 'Ibovespa', 0], ['BRL=X', 'Dólar (USD/BRL)', 4, 'R$ '], ['IFIX.SA', 'IFIX', 0], ['PETR4.SA', 'Petrobras PN', 2, 'R$ ']],
      mais: [['VALE3.SA', 'Vale', 2, 'R$ '], ['ITUB4.SA', 'Itaú PN', 2, 'R$ '], ['BBAS3.SA', 'Banco do Brasil', 2, 'R$ '], ['@selic', 'Selic', 2], ['@ipca', 'IPCA (12 meses)', 2]] },
    { id: 'us', t: 'Estados Unidos', tz: 'America/New_York', ab: '09:30', fe: '16:00', linhas: [['^GSPC', 'S&P 500', 2], ['^IXIC', 'Nasdaq', 2], ['^DJI', 'Dow Jones', 2], ['^VIX', 'VIX (volatilidade)', 2]],
      mais: [['^NDX', 'Nasdaq 100', 2], ['^RUT', 'Russell 2000', 2]] },
    { id: 'mo', t: 'Moedas', tz: 'America/New_York', fx: true, linhas: [['DX-Y.NYB', 'Dólar Index (DXY)', 2], ['BRL=X', 'Dólar (USD/BRL)', 4, 'R$ '], ['6L=F', 'Dólar futuro CME', 4, 'R$ '], ['EURUSD=X', 'Euro (EUR/USD)', 4, 'US$ '], ['GBPUSD=X', 'Libra (GBP/USD)', 4, 'US$ ']],
      mais: [['JPY=X', 'Iene (USD/JPY)', 2], ['EURBRL=X', 'Euro (EUR/BRL)', 4, 'R$ '], ['GBPBRL=X', 'Libra (GBP/BRL)', 4, 'R$ ']] },
    { id: 'eu', t: 'Europa', tz: 'Europe/Berlin', ab: '09:00', fe: '17:30', linhas: [['^STOXX50E', 'Euro Stoxx 50', 2], ['^GDAXI', 'DAX', 2], ['^FTSE', 'FTSE 100', 2], ['^FCHI', 'CAC 40', 2]], mais: [] },
    { id: 'as', t: 'Ásia', tz: 'Asia/Tokyo', ab: '09:00', fe: '15:30', linhas: [['^N225', 'Nikkei 225', 2], ['^HSI', 'Hang Seng', 2], ['000001.SS', 'Shanghai Composite', 2], ['^KS11', 'KOSPI', 2]], mais: [] },
    { id: 'ju', t: 'Juros dos EUA', tz: 'America/New_York', cme: true, juros: true, linhas: [['^IRX', 'Treasury 13 semanas', 3], ['^TNX', 'Treasury 10 anos', 3], ['@fred', 'Treasury 20 anos', 2], ['^TYX', 'Treasury 30 anos', 3]], mais: [] },
    { id: 'co', t: 'Commodities', tz: 'America/New_York', cme: true, linhas: [['BZ=F', 'Petróleo (Brent)', 2, 'US$ '], ['CL=F', 'Petróleo (WTI)', 2, 'US$ '], ['GC=F', 'Ouro', 2, 'US$ '], ['@minerio', 'Minério (Cingapura)', 2], ['@minerio_dce', 'Minério (Dalian)', 2]],
      mais: [['SI=F', 'Prata', 3, 'US$ '], ['KC=F', 'Café (US¢/lb)', 2], ['ZS=F', 'Soja (US¢/bushel)', 2]] },
    { id: 'cr', t: 'Criptomoedas', tz: 'UTC', h24: true, linhas: [['BTC-USD', 'Bitcoin', 0, 'US$ '], ['ETH-USD', 'Ethereum', 2, 'US$ '], ['SOL-USD', 'Solana', 2, 'US$ '], ['XRP-USD', 'Ripple', 4, 'US$ ']],
      mais: [['ADA-USD', 'Cardano', 4, 'US$ '], ['DOGE-USD', 'Dogecoin', 4, 'US$ ']] }
  ];
  // chave de cada linha @ no cache da aba Mercado de sempre (marketDataCache, app.js)
  const ESPECIAL = { '@selic': 'selic', '@ipca': 'ipca', '@fred': 'fred', '@minerio': 'TIO=F', '@minerio_dce': 'DCE-I' };
  const esp = (s) => { try { const d = marketDataCache[ESPECIAL[s]]; return d && ok(d.value) ? d : null; } catch (e) { return null; } };
  const SYMS = [...new Set(REGIOES.flatMap((r) => [...r.linhas, ...r.mais].map((l) => l[0])))].filter((s) => !s.startsWith('@'));
  // Dólar futuro CME (26/10/2026, pedido do Severino): o contrato da CME é o real em dólares (6L=F, US$ por R$ 1).
  // O cartão mostra o inverso, em reais por dólar, para comparar com o USD/BRL; negocia de domingo à noite a sexta.
  const INVERTE = new Set(['6L=F']);
  const DICA = { '6L=F': 'Real futuro na CME (6L, contrato do mês mais próximo), mostrado em reais por dólar (1 ÷ preço). Traz um pouco de juros embutido, então fica levemente acima do dólar à vista. Negocia de domingo às 19h a sexta; variação sobre o ajuste anterior da CME.' };
  const invQ = (s, q) => {
    if (!INVERTE.has(s) || !q || !ok(q.v) || q.v <= 0) return q;
    const prev = ok(q.c) ? q.v / (1 + q.c / 100) : null;
    return { ...q, v: 1 / q.v, c: prev ? (prev / q.v - 1) * 100 : null };
  };
  const invS = (s, c) => (INVERTE.has(s) ? c.map((x) => (x > 0 ? +(1 / x).toPrecision(7) : x)) : c);
  const INFO = Object.fromEntries(REGIOES.flatMap((r) => [...r.linhas, ...r.mais].map((l) => [l[0], { n: l[1], d: l[2], pre: l[3] || '', juros: !!r.juros }])));

  /* ---------------- horário ---------------- */
  // minutos desde meia-noite e dia da semana (0 = domingo) no fuso da bolsa
  const agoraEm = (tz, d = new Date()) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
    return { min: (+p.hour) * 60 + (+p.minute), dia: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
  };
  const hm = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  // momento exato em que o relógio da bolsa marca alvoMin, perto de agora + falta minutos (acerta horário de verão)
  const alvo = (tz, falta, alvoMin) => {
    const d = new Date(Date.now() + falta * 60000);
    let dif = alvoMin - agoraEm(tz, d).min;
    if (dif > 720) dif -= 1440; if (dif < -720) dif += 1440;
    return new Date(d.getTime() + dif * 60000);
  };
  const BR = { timeZone: 'America/Sao_Paulo' };
  const quando = (d) => {
    const hora = d.toLocaleTimeString('pt-BR', { ...BR, hour: '2-digit', minute: '2-digit' }).replace(':00', 'h').replace(':', 'h');
    const dia = d.toLocaleDateString('pt-BR', BR);
    if (dia === new Date().toLocaleDateString('pt-BR', BR)) return hora;
    if (dia === new Date(Date.now() + 86400000).toLocaleDateString('pt-BR', BR)) return `amanhã ${hora}`;
    return `${d.toLocaleDateString('pt-BR', { ...BR, weekday: 'short' }).replace('.', '')} ${hora}`;
  };
  // { aberto, txt, falta } com horários em Brasília
  function situacao(r) {
    if (r.h24) return { aberto: true, txt: '24 horas' };
    const { min, dia } = agoraEm(r.tz);
    if (r.fx) {
      // câmbio à vista: negocia sem pausa de domingo 17h a sexta 17h (Nova York)
      const fechado = dia === 6 || (dia === 0 && min < 1020) || (dia === 5 && min >= 1020);
      if (!fechado) return { aberto: true, txt: '24h em dias úteis' };
      const falta = (dia === 5 ? 2 * 1440 : dia === 6 ? 1440 : 0) + 1020 - min;
      return { aberto: false, txt: `abre ${quando(alvo(r.tz, falta, 1020))}`, falta };
    }
    if (r.cme) {
      // futuros na CME: domingo 18h até sexta 17h (Nova York), pausa diária das 17h às 18h.
      // Feriados (feriados.js): Natal, Ano-Novo e Sexta-feira Santa fecham o dia todo (a sessão da véspera, das 18h, não abre);
      // nos outros feriados de Nova York para às 13h e volta às 18h.
      const cmeF = (d) => { try { return window.MMFeriados ? MMFeriados.cme(MMFeriados.hojeEm(r.tz, d)) : null; } catch (e) { return null; } };
      const aberto = (d) => {
        const { min, dia } = agoraEm(r.tz, d);
        if (dia === 6 || (dia === 0 && min < 1080) || (dia === 5 && min >= 1020) || (min >= 1020 && min < 1080)) return false;
        const hoje = cmeF(d);
        if (hoje?.fechado && min < 1080) return false;
        if (hoje?.ate && min >= hm(hoje.ate) && min < 1080) return false;
        if (min >= 1080 && cmeF(new Date(d.getTime() + 8 * 3600000))?.fechado) return false;
        return true;
      };
      const agora = new Date(), fh = cmeF(agora);
      if (aberto(agora)) return fh?.ate && min < hm(fh.ate) ? { aberto: true, txt: `feriado · fecha ${quando(alvo(r.tz, hm(fh.ate) - min, hm(fh.ate)))}`, nome: `Feriado: ${fh.nome}` } : { aberto: true, txt: 'quase 24h' };
      // próxima abertura: a CME sempre reabre às 18h de Nova York; procura o primeiro dia em que às 18h ela está aberta
      let falta = 1080 - min; if (falta <= 0) falta += 1440;
      for (let i = 0; i < 6 && !aberto(new Date(alvo(r.tz, falta, 1080).getTime() + 60000)); i++) falta += 1440;
      const fer = fh && (fh.fechado || min >= hm(fh.ate));
      return { aberto: false, txt: `${fer ? 'feriado · ' : ''}abre ${quando(alvo(r.tz, falta, 1080))}`, falta, nome: fer ? `Feriado: ${fh.nome}` : '' };
    }
    // feriados (feriados.js): B3, Nova York, Xetra (Europa) e Tóquio (Ásia)
    const bolsa = { br: 'b3', us: 'nyse', eu: 'xetra', as: 'jpx' }[r.id] || null;
    const fer = (k) => { try { return bolsa && window.MMFeriados ? MMFeriados[bolsa](MMFeriados.hojeEm(r.tz, new Date(Date.now() + k * 86400000))) : null; } catch (e) { return null; } };
    const abreEm = (k) => { const x = fer(k); return x?.abre ? hm(x.abre) : hm(r.ab); };
    const fHoje = fer(0), a = abreEm(0), f = hm(typeof r.fe === 'function' ? r.fe() : r.fe), util = dia >= 1 && dia <= 5 && !(fHoje && !fHoje.abre);
    if (util && min >= a && min < f) return { aberto: true, txt: `fecha ${quando(alvo(r.tz, f - min, f))}`, falta: 0 };
    let k = util && min < a ? 0 : 1, d = (dia + k) % 7;
    while (k < 15 && (d === 0 || d === 6 || (fer(k) && !fer(k).abre))) { k++; d = (d + 1) % 7; }
    const ak = abreEm(k), falta = ak - min + k * 1440;
    const feriadoHoje = dia >= 1 && dia <= 5 && fHoje && !fHoje.abre;
    return { aberto: false, txt: `${feriadoHoje ? 'feriado · ' : ''}abre ${quando(alvo(r.tz, falta, ak))}`, falta, nome: feriadoHoje ? `Feriado: ${fHoje.nome}` : '' };
  }
  // ordem fixa escolhida pelo Severino (24/10/2026): segue o dia do mercado, da Ásia ao Brasil
  const ORDEM = ['as', 'eu', 'us', 'br', 'ju', 'mo', 'co', 'cr'];
  const ordem = () => ORDEM.map((id) => REGIOES.find((r) => r.id === id));

  /* ---------------- dados ---------------- */
  const PREF = 'mercado_novo_v1';
  let pref = {};
  try { pref = JSON.parse(localStorage.getItem(PREF) || '{}') || {}; } catch (e) { pref = {}; }
  const salvaPref = () => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch (e) { /* sem armazenamento */ } };
  const escolha = (r) => (pref[r.id]?.s && INFO[pref[r.id].s] ? pref[r.id].s : r.linhas[0][0]);
  // 17/12/2026: mais histórico no gráfico (1M, 1A e 5A; o worker já servia essas faixas para a Watchlist)
  const FAIXAS = [['1d', '1D'], ['5d', '5D'], ['1mo', '1M'], ['3mo', '3M'], ['1y', '1A'], ['5y', '5A']];
  const faixa = (r) => (FAIXAS.some(([k]) => k === pref[r.id]?.f) ? pref[r.id].f : '1d');

  let Q = {}, H3 = {}, lastTs = 0, busy = false, errMsg = '';
  let PERP = null; // rota /perps do worker: QQQ, SPY e EWZ em perpétuos de corretoras cripto
  let CMC = null, cmcEm = 0; // rota /cripto do worker: dominância, valor total e Fear & Greed (CoinMarketCap, muda a cada 15 min)
  const G = {}; // gráficos: `${faixa}|${sym}` -> { t, c, ts }
  const abertos = new Set();

  // as cotações vêm do mesmo lote /quotes que o app.js já busca para o resto do site (ensureYahooBatch, yahooMemo);
  // só os símbolos que não estão nesse lote são pedidos à parte. Antes eram dois lotes iguais a cada atualização.
  const loteApp = () => { try { return typeof ensureYahooBatch === 'function' && Array.isArray(YAHOO_SYMBOLS) ? YAHOO_SYMBOLS : null; } catch (e) { return null; } };
  async function loadQuotes(force) {
    let n = 0;
    const lote = loteApp(), doApp = lote ? SYMS.filter((s) => lote.includes(s)) : [], fora = SYMS.filter((s) => !doApp.includes(s));
    if (doApp.length) {
      try { await ensureYahooBatch(!!force); } catch (e) { /* sem lote: fica com o último dado */ }
      doApp.forEach((s) => { const v = yahooMemo[s]; if (v && ok(v.value)) { Q[s] = invQ(s, { v: v.value, c: v.change, ts: v.ts }); n++; } });
    }
    const parts = [];
    for (let i = 0; i < fora.length; i += 45) parts.push(fora.slice(i, i + 45));
    const res = await Promise.allSettled(parts.map((p) => getJSON(`${PROXY}/quotes?symbols=${encodeURIComponent(p.join(','))}`)));
    res.forEach((r) => {
      if (r.status !== 'fulfilled') return;
      Object.entries(r.value || {}).forEach(([sym, chart]) => {
        try {
          const v = parseYahooChart(chart);
          if (!ok(v.value)) return;
          Q[sym] = invQ(sym, { v: v.value, c: v.change, ts: v.ts });
          n++;
        } catch (e) { /* sem dado: fica "—" */ }
      });
    });
    return n;
  }
  async function loadHist(syms, f) {
    // 3 meses: aproveita o histórico do dia que o app.js já guardou (mkt3m), sem pedir de novo ao worker
    if (f === '3mo') { try { if (mkt3m && mkt3m.day === anaToday()) syms.forEach((s) => { const v = mkt3m.data?.[s], k = `3mo|${s}`; if (v && Array.isArray(v.c) && v.c.length > 1 && !G[k]) G[k] = { t: v.t, c: invS(s, v.c), ts: Date.now() }; }); } catch (e) { /* sem o cache do app.js */ } }
    const falta = syms.filter((s) => { const g = G[`${f}|${s}`]; return !g || Date.now() - g.ts > (f === '1d' ? 120000 : f === '5d' ? 900000 : 1800000); });
    for (let i = 0; i < falta.length; i += 45) {
      const j = await getJSON(`${PROXY}/history?symbols=${encodeURIComponent(falta.slice(i, i + 45).join(','))}${f === '3mo' ? '' : '&r=' + f}`).catch(() => null);
      Object.entries(j || {}).forEach(([s, v]) => { if (v && Array.isArray(v.c) && v.c.length > 1) G[`${f}|${s}`] = { t: v.t, c: invS(s, v.c), ts: Date.now() }; });
    }
  }
  async function refresh(force) {
    if (busy) return;
    busy = true;
    root.querySelector('.mn-refresh')?.classList.add('busy');
    carimbo();
    try {
      const [n] = await Promise.all([loadQuotes(force), loadHist(SYMS, '3mo'), getJSON(`${PROXY}/perps`).then((j) => { if (j?.ativos) PERP = j; }).catch(() => {}),
        Date.now() - cmcEm > 600000 ? getJSON(`${PROXY}/cripto`).then((j) => { if (j && (j.global || j.fg)) { CMC = j; cmcEm = Date.now(); } }).catch(() => {}) : null]);
      errMsg = n ? '' : 'Sem conexão com o servidor de cotações agora.';
      if (n) lastTs = Date.now();
      // gráfico de cada cartão na faixa escolhida (um lote por faixa)
      const porFaixa = {};
      REGIOES.forEach((r) => { (porFaixa[faixa(r)] ||= []).push(escolha(r)); });
      await Promise.all(Object.entries(porFaixa).map(([f, ss]) => (f === '3mo' ? null : loadHist(ss, f))));
    } catch (e) {
      errMsg = 'Não foi possível atualizar agora.';
    } finally {
      busy = false;
      render();
    }
  }

  /* ---------------- tempo real ----------------
     A aba Mercado de sempre já recebe preços ao vivo e avisa por window.__onMercadoVivo (src: '' câmbio/metais, 'CFD' índices e futuros, 'Binance (USDT)').
     O preço ao vivo vale por 60 s; a variação do dia usa o fechamento anterior do Yahoo. */
  const LV = {};
  const vivo = (s) => { const l = LV[s]; return l && Date.now() - l.em < 60000 ? l : null; };
  function atual(s) {
    const q = Q[s], l = vivo(s);
    if (!q || !ok(q.v)) return l ? { v: l.v, c: null, src: l.src } : null;
    if (!l) return { v: q.v, c: q.c };
    const base = ok(q.c) ? q.v / (1 + q.c / 100) : null;
    return { v: l.v, c: base ? (l.v / base - 1) * 100 : null, src: l.src };
  }
  // bolinha laranja (04/11/2026, Severino): preço ao vivo de CFD com o mercado do card fechado
  const DICA_CFD = 'Mercado fechado: cotação CFD (contrato que negocia quase 24 horas; pode diferir do valor oficial)';
  const cfdFora = (r, src) => src === 'CFD' && !!r && !situacao(r).aberto;
  // a Mesa usa a mesma regra: mercado do ativo aberto? (null = ativo fora dos cartões; futuros seguem a CME)
  // bolsas com horário próprio, diferente do cartão (Hong Kong fecha depois de Tóquio; Austrália não tem cartão), sem feriados
  const HORARIO = { '^HSI': { id: 'x-hk', tz: 'Asia/Hong_Kong', ab: '09:30', fe: '16:00' }, '^AXJO': { id: 'x-au', tz: 'Australia/Sydney', ab: '10:00', fe: '16:00' } };
  window.MMMercadoAberto = (s) => {
    if (HORARIO[s]) return situacao(HORARIO[s]).aberto;
    // ETFs dos EUA (10/11/2026, Severino): o preço da Capital vale também fora do pregão de Nova York, enquanto ela negociar
    if (window.MMWatchlists?.ETFS_EUA?.includes(s)) return null;
    const r = REGIOES.find((x) => [...x.linhas, ...x.mais].some((l) => l[0] === s)) || (/=F$/.test(s) ? REGIOES.find((x) => x.id === 'co') : null);
    return r ? situacao(r).aberto : null;
  };
  window.MMDicaCfd = DICA_CFD;
  window.__onMercadoVivo = (s, l, dir) => {
    if (!INFO[s] || !l || !ok(l.v)) return;
    LV[s] = { v: l.v, src: l.src, em: Date.now() };
    const a = atual(s);
    root.querySelectorAll(`.mn-row[data-s="${CSS.escape(s)}"]`).forEach((row) => {
      row.querySelector('.mn-v').textContent = valor(s);
      const c = row.querySelector('.mn-c'); c.textContent = pct(a?.c); c.className = `mn-c ${cls(a?.c)}`;
      row.classList.add('rt');
      const fora = cfdFora(REGIOES.find((x) => x.id === row.dataset.r), l.src);
      if (fora !== row.classList.contains('cfd-off')) { row.classList.toggle('cfd-off', fora); row.title = fora ? DICA_CFD : (DICA[s] || `Ver ${row.querySelector('.mn-n').textContent} no gráfico`); }
      if (dir) { row.classList.remove('fl-up', 'fl-dn'); void row.offsetWidth; row.classList.add(dir > 0 ? 'fl-up' : 'fl-dn'); }
    });
  };

  /* ---------------- frase do cartão (só com números) ---------------- */
  const verbo = (c) => (c > 0 ? 'sobe' : 'cai');
  function bp(sym) { // variação em pontos-base para juros (o Yahoo dá o rendimento em %)
    const q = Q[sym]; if (!q || !ok(q.c) || !ok(q.v)) return null;
    const prev = q.v / (1 + q.c / 100); return (q.v - prev) * 100;
  }
  function frase(r) {
    const vivos = r.linhas.filter((l) => !l[0].startsWith('@')).map((l) => ({ s: l[0], n: l[1], c: atual(l[0])?.c })).filter((x) => ok(x.c));
    if (vivos.length < 2) return '';
    const m = vivos.reduce((a, b) => (Math.abs(b.c) > Math.abs(a.c) ? b : a));
    if (Math.abs(m.c) < 0.005) return '';
    if (r.juros) {
      const v = bp(m.s); if (!ok(v) || Math.abs(v) < 0.5) return '';
      const iguais = vivos.every((x) => Math.sign(x.c) === Math.sign(m.c));
      return `${m.n} ${verbo(v)} ${Math.abs(Math.round(v))} p.b.${iguais ? `; ${vivos.length} de ${vivos.length} prazos ${v > 0 ? 'em alta' : 'em queda'}` : ''}`;
    }
    const h = G[`3mo|${m.s}`]?.c;
    if (h && h.length > 20) {
      const rets = []; for (let i = 1; i < h.length - 1; i++) rets.push((h[i] / h[i - 1] - 1) * 100);
      if (m.c < 0 && m.c < Math.min(...rets)) return `${m.n} cai ${pct(Math.abs(m.c)).slice(1)}, maior queda em 3 meses`;
      if (m.c > 0 && m.c > Math.max(...rets)) return `${m.n} sobe ${pct(m.c).slice(1)}, maior alta em 3 meses`;
    }
    const alta = vivos.filter((x) => x.c > 0).length, queda = vivos.filter((x) => x.c < 0).length;
    if (alta === vivos.length) return `${alta} de ${vivos.length} em alta; destaque para ${m.n} (${pct(m.c)})`;
    if (queda === vivos.length) return `${queda} de ${vivos.length} em queda; destaque para ${m.n} (${pct(m.c)})`;
    return `Dia dividido: ${alta} em alta, ${queda} em queda; ${m.n} ${verbo(m.c)} ${pct(Math.abs(m.c)).slice(1)}`;
  }

  /* ---------------- gráfico ---------------- */
  const W = 400, H = 96;
  function grafico(r) {
    const s = escolha(r), f = faixa(r), g = G[`${f}|${s}`];
    if (!g || g.c.length < 2) return `<div class="mn-chart-vazio">${busy ? 'Carregando gráfico…' : 'Gráfico indisponível agora'}</div>`;
    const c = g.c, q = Q[s];
    // no 1D a linha de base é o fechamento anterior (mesma conta da variação do dia)
    const base = f === '1d' && q && ok(q.v) && ok(q.c) ? q.v / (1 + q.c / 100) : c[0];
    const ag = atual(s);
    const vals = f === '1d' && ag?.src && ok(ag.v) ? [...c.slice(0, -1), ag.v] : c;
    const lo = Math.min(...vals, base), hi = Math.max(...vals, base), span = hi - lo || 1;
    const x = (i) => (i / (vals.length - 1)) * W, y = (v) => 6 + (1 - (v - lo) / span) * (H - 12);
    const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
    const sobe = vals[vals.length - 1] >= base;
    const id = `mn-g-${r.id}`;
    return `<svg class="mn-svg ${sobe ? 'up' : 'dn'}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".28"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
      <line x1="0" x2="${W}" y1="${y(base).toFixed(1)}" y2="${y(base).toFixed(1)}" class="mn-base"/>
      <path d="M${pts.join('L')}L${W},${H}L0,${H}Z" fill="url(#${id})" stroke="none"/>
      <polyline points="${pts.join(' ')}" fill="none" stroke="currentColor" stroke-width="1.8" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
    </svg><div class="mn-tip" hidden></div>`;
  }
  function varFaixa(r) {
    const s = escolha(r), f = faixa(r), q = Q[s];
    if (f === '1d') return INFO[s]?.juros ? pb(bp(s)) : pct(atual(s)?.c);
    const g = G[`${f}|${s}`]; if (!g) return '—';
    const ult = q && ok(q.v) ? q.v : g.c[g.c.length - 1];
    if (INFO[s]?.juros) return pb((ult - g.c[0]) * 100);
    return pct((ult / g.c[0] - 1) * 100);
  }

  /* ---------------- tela ---------------- */
  const valor = (s) => { const i = INFO[s], q = atual(s); return q && ok(q.v) ? `${i.pre}${nf(q.v, i.d)}${i.juros ? '%' : ''}` : '—'; };
  const linhaEsp = (r, l) => {
    const d = esp(l[0]), pctUnid = l[0] !== '@minerio' && l[0] !== '@minerio_dce';
    const pre = !d || pctUnid ? '' : 'US$ '; // minério sempre em dólar (Dalian convertido no servidor, 30/10/2026)
    const v = d ? `${pre}${nf(d.value, l[2])}${pctUnid ? '%' : ''}` : '—';
    // Treasury 20 anos (FRED): variação em p.b., como as outras linhas de juros
    const pbFred = l[0] === '@fred' && d && ok(d.change) ? (d.value - d.value / (1 + d.change / 100)) * 100 : null;
    const ch = d ? (d.chgText || (l[0] === '@fred' ? pb(pbFred) : pctUnid ? '—' : pct(d.change))) : '—';
    const tom = d && ok(d.change) ? cls(d.change) : 'na';
    const dica = l[0] === '@fred' && d?.date ? `FRED, dado de ${d.date.split('-').reverse().join('/')} (sai com 1 dia de atraso)` : d?.note || 'Sem gráfico nesta visão';
    return `<div class="mn-row mn-row-esp" title="${esc(dica)}">
      <span class="mn-n">${esc(l[1])}</span><span class="mn-v">${v}</span><span class="mn-c ${tom}">${esc(ch)}</span></div>`;
  };
  const linha = (r, l) => {
    if (l[0].startsWith('@')) return linhaEsp(r, l);
    const s = l[0], q = atual(s), j = INFO[s].juros, ch = j ? bp(s) : q?.c;
    const fora = q && 'src' in q && cfdFora(r, q.src);
    const rt = `${q && 'src' in q ? ' rt' : ''}${fora ? ' cfd-off' : ''}" title="${esc(fora ? DICA_CFD : DICA[s] || `Ver ${l[1]} no gráfico`)}`;
    return `<button type="button" class="mn-row${escolha(r) === s ? ' on' : ''}${rt}" data-r="${r.id}" data-s="${esc(s)}">
      <span class="mn-n">${esc(l[1])}</span><span class="mn-v">${valor(s)}</span><span class="mn-c ${cls(ch)}">${j ? pb(ch) : pct(ch)}</span></button>`;
  };
  function cartao(r) {
    const st = situacao(r), s = escolha(r), f = faixa(r), fr = frase(r), aberto = abertos.has(r.id);
    const vf = varFaixa(r);
    return `<article class="mn-card mn-regional" data-r="${r.id}">
      <header class="mn-head">
        <span class="mn-flag">${ICON[r.id]}</span>
        <h3>${esc(r.t)}</h3>
        <span class="mn-st ${st.aberto ? 'on' : ''}"${st.nome ? ` title="${esc(st.nome)}"` : ''}><i></i>${st.aberto ? `Aberto · ${esc(st.txt)}` : esc(st.txt[0].toUpperCase() + st.txt.slice(1))}</span>
        ${r.mais.length ? `<button type="button" class="mn-mais" data-mais="${r.id}" aria-expanded="${aberto}" title="${aberto ? 'Mostrar menos' : 'Mostrar mais ativos'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>` : ''}
      </header>
      <div class="mn-chart-top">
        <span class="mn-sel">${esc(INFO[s].n)} <b class="${cls(vf.startsWith('−') ? -1 : vf.startsWith('+') ? 1 : vf === '—' ? null : 0)}">${vf}</b></span>
        <span class="mn-faixas" role="group" aria-label="Período do gráfico">${FAIXAS.map(([k, t]) => `<button type="button" data-f="${k}" title="${{ '1d': 'Hoje', '5d': '5 dias', '1mo': '1 mês', '3mo': '3 meses', '1y': '1 ano', '5y': '5 anos' }[k]}" data-r="${r.id}" class="${f === k ? 'on' : ''}" aria-pressed="${f === k}">${t}</button>`).join('')}</span>
      </div>
      <div class="mn-chart" data-r="${r.id}">${grafico(r)}</div>
      ${fr ? `<p class="mn-frase">${esc(fr)}</p>` : ''}
      <div class="mn-rows"><div class="mn-table-head" aria-hidden="true"><span>${r.juros ? 'Título' : ['as', 'eu', 'us'].includes(r.id) ? 'Índice' : 'Ativo'}</span><span>${r.juros ? 'Taxa' : ['as', 'eu', 'us'].includes(r.id) ? 'Pontos' : 'Cotação'}</span><span>${r.juros ? 'Var. pb' : 'Var. %'}</span></div>${r.linhas.map((l) => linha(r, l)).join('')}${aberto ? r.mais.map((l) => linha(r, l)).join('') : ''}</div>
    </article>`;
  }
  /* ---------------- fora do horário (26/10/2026, pedido do Severino) ----------------
     QQQ, SPY e EWZ em contratos perpétuos de corretoras cripto, que negociam 24/7 (fim de semana e madrugada).
     Mostra a mediana das corretoras, a variação sobre o último preço oficial do ETF (Yahoo) e a faixa entre elas.
     Não é preço oficial; com corretoras muito diferentes entre si, a linha avisa. */
  const PERP_ATIVOS = [['QQQ', 'Nasdaq 100 (QQQ)'], ['SPY', 'S&P 500 (SPY)'], ['EWZ', 'Brasil (EWZ)']];
  const mediana = (a) => { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  // EWZ ao vivo pela Hyperliquid (WebSocket público, sem chave; pedido do Severino em 26/10/2026).
  // O preço é o meio do livro (midPx); vale por 30 s. As outras corretoras seguem na mediana de comparação.
  const HL = { ws: null, v: null, oracle: null, em: 0, tenta: 0, timer: null, ping: null, ultTela: 0 };
  const hlVivo = () => (HL.v != null && Date.now() - HL.em < 30000 ? HL : null);
  function perpDados(a) {
    const d = PERP?.ativos?.[a], todas = (d?.venues || []).filter((x) => ok(x.v));
    const live = a === 'EWZ' ? hlVivo() : null;
    // ao vivo: o preço é o da Hyperliquid e a comparação é com a mediana das outras corretoras
    const vs = live ? todas.filter((x) => x.n !== 'Hyperliquid') : todas;
    const med = vs.length ? mediana(vs.map((x) => x.v)) : null;
    const v = live ? live.v : med;
    const of = d?.oficial && ok(d.oficial.v) ? d.oficial : null;
    const ch = ok(v) && of ? (v / of.v - 1) * 100 : null;
    const lo = vs.length ? Math.min(...vs.map((x) => x.v)) : null, hi = vs.length ? Math.max(...vs.map((x) => x.v)) : null;
    const dif = live ? (ok(med) ? Math.abs(live.v / med - 1) * 100 : null) : vs.length > 1 ? (hi / lo - 1) * 100 : null;
    const diverge = ok(dif) && dif > 2;
    const ofTxt = of ? `Último oficial: US$ ${nf(of.v)}${of.t ? ` (${new Date(of.t * 1000).toLocaleString('pt-BR', { ...BR, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace('.', '')})` : ''}` : 'Último oficial: —';
    const dica = [live ? `Tempo real pela Hyperliquid (meio do livro); oráculo: US$ ${nf(live.oracle, 3)}` : '', ofTxt, ...vs.map((x) => `${x.n}: US$ ${nf(x.v)}`)].filter(Boolean).join('\n');
    const sub = live
      ? `ao vivo · Hyperliquid${ok(med) ? ` · outras ${vs.length}: ${nf(med)}` : ''}${diverge ? ` · diferem ${nf(dif, 1)}%` : ''}`
      : vs.length ? `${vs.length} ${vs.length === 1 ? 'corretora' : 'corretoras'}${vs.length > 1 ? ` · ${nf(lo)}–${nf(hi)}` : ''}${diverge ? ` · diferem ${nf(dif, 1)}%` : ''}` : 'sem cotação agora';
    return { v, ch, sub, diverge, dica, live: !!live };
  }
  const valorPerp = (v) => (ok(v) ? `US$ ${nf(v, hlVivo() ? 3 : 2)}` : '—');
  function cartaoPerp() {
    const us = situacao(REGIOES.find((r) => r.id === 'us'));
    const linhas = PERP_ATIVOS.map(([a, n]) => {
      const x = perpDados(a);
      return `<div class="mn-row mn-row-esp mn-perp${x.live ? ' rt' : ''}" data-perp="${a}" title="${esc(x.dica)}">
        <span class="mn-n"><span class="mn-pn">${esc(n)}</span><small class="${x.diverge ? 'aviso' : ''}">${esc(x.sub)}</small></span><span class="mn-v">${a === 'EWZ' ? valorPerp(x.v) : ok(x.v) ? `US$ ${nf(x.v)}` : '—'}</span><span class="mn-c ${cls(x.ch)}">${pct(x.ch)}</span></div>`;
    }).join('');
    const nomes = [...new Set(PERP_ATIVOS.flatMap(([a]) => (PERP?.ativos?.[a]?.venues || []).map((x) => x.n)))].filter((n) => !(hlVivo() && n === 'Hyperliquid'));
    return `<article class="mn-card mn-card-perp">
      <header class="mn-head">
        <span class="mn-flag"><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="10" fill="#4b5875"/><circle cx="10" cy="10" r="5.6" fill="none" stroke="#fff" stroke-width="1.5"/><path d="M10 6.8V10l2.2 1.5" stroke="#fff" stroke-width="1.5" fill="none" stroke-linecap="round"/></svg></span>
        <h3>Fora do horário</h3>
        <span class="mn-st"${us.nome ? ` title="${esc(us.nome)}"` : ''}><i></i>${us.aberto ? 'NYSE aberta' : `NYSE ${esc(us.txt)}`}</span>
      </header>
      <p class="mn-perp-nota">Derivativos (contratos perpétuos) negociados 24 horas em corretoras cripto. Não é preço oficial. Variação sobre o último preço oficial do ETF.</p>
      <div class="mn-rows">${linhas}</div>
      <p class="mn-perp-fonte">Fonte: ${hlVivo() ? 'EWZ ao vivo pela Hyperliquid; ' : ''}${nomes.length ? esc(nomes.join(', ')) : '—'} (mediana); oficial: Yahoo</p>
    </article>`;
  }
  /* ---------------- panorama cripto (26/10/2026, pedido do Severino) ----------------
     CoinMarketCap pelo worker (a chave fica no segredo do Worker): índice Fear & Greed de 0 a 100,
     dominância do Bitcoin e do Ethereum, valor total do mercado cripto e volume de 24 h. */
  const FG_TXT = { 'extreme fear': 'Medo extremo', fear: 'Medo', neutral: 'Neutro', greed: 'Ganância', 'extreme greed': 'Ganância extrema' };
  const usdGrande = (v) => (!ok(v) ? '—' : v >= 1e12 ? `US$ ${nf(v / 1e12)} tri` : v >= 1e9 ? `US$ ${nf(v / 1e9, 1)} bi` : `US$ ${nf(v / 1e6, 0)} mi`);
  function cartaoCmc() {
    const g = CMC?.global, fg = CMC?.fg;
    const fv = fg && ok(fg.v) ? Math.max(0, Math.min(100, fg.v)) : null;
    const fgTxt = fg ? FG_TXT[String(fg.txt).toLowerCase()] || fg.txt || '' : '';
    const linhaC = (n, v, c, dica) => `<div class="mn-row mn-row-esp"${dica ? ` title="${esc(dica)}"` : ''}><span class="mn-n">${esc(n)}</span><span class="mn-v">${v}</span><span class="mn-c ${c == null ? 'na' : cls(c)}">${c == null ? '' : pct(c)}</span></div>`;
    const quandoFg = fg?.t ? new Date(fg.t).toLocaleString('pt-BR', { ...BR, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    return `<article class="mn-card mn-card-cmc">
      <header class="mn-head">
        <span class="mn-flag">${ICON.cr}</span>
        <h3>Panorama cripto</h3>
      </header>
      <div class="mn-fg" title="Índice Fear & Greed da CoinMarketCap: 0 é medo extremo, 100 é ganância extrema${quandoFg ? `. Atualizado em ${esc(quandoFg)}` : ''}">
        <div class="mn-fg-top"><span>Medo e ganância</span><b>${ok(fv) ? Math.round(fv) : '—'}${fgTxt ? ` <em>${esc(fgTxt)}</em>` : ''}</b></div>
        <div class="mn-fg-barra">${ok(fv) ? `<i style="left:${fv}%"></i>` : ''}</div>
        <div class="mn-fg-esc"><span>Medo extremo</span><span>Neutro</span><span>Ganância extrema</span></div>
      </div>
      <div class="mn-rows">
        ${linhaC('Dominância BTC', ok(g?.btc) ? `${nf(g.btc)}%` : '—', null, 'Parte do valor total do mercado cripto que está em Bitcoin')}
        ${linhaC('Dominância ETH', ok(g?.eth) ? `${nf(g.eth)}%` : '—', null, 'Parte do valor total do mercado cripto que está em Ethereum')}
        ${linhaC('Mercado total', usdGrande(g?.cap), ok(g?.capVar) ? g.capVar : null, 'Soma do valor de mercado de todas as criptomoedas; variação em 24 horas')}
        ${linhaC('Volume 24h', usdGrande(g?.vol), null, '')}
      </div>
      <p class="mn-perp-fonte">Fonte: CoinMarketCap (atualiza a cada 15 min)</p>
    </article>`;
  }
  // linha do EWZ atualizada no lugar (no máximo 2 vezes por segundo), sem redesenhar a aba
  function telaEwz(dir) {
    if (Date.now() - HL.ultTela < 500 && !dir) return;
    HL.ultTela = Date.now();
    const row = root.querySelector('.mn-perp[data-perp="EWZ"]');
    if (!row) return;
    const x = perpDados('EWZ');
    row.title = x.dica;
    row.classList.toggle('rt', x.live);
    row.querySelector('.mn-v').textContent = valorPerp(x.v);
    const c = row.querySelector('.mn-c'); c.textContent = pct(x.ch); c.className = `mn-c ${cls(x.ch)}`;
    const sm = row.querySelector('small'); sm.textContent = x.sub; sm.className = x.diverge ? 'aviso' : '';
    if (dir) { row.classList.remove('fl-up', 'fl-dn'); void row.offsetWidth; row.classList.add(dir > 0 ? 'fl-up' : 'fl-dn'); }
  }
  function hlLiga() {
    if (HL.ws || document.hidden || !panel.classList.contains('active')) return;
    let ws;
    try { ws = new WebSocket('wss://api.hyperliquid.xyz/ws'); } catch (e) { return; }
    HL.ws = ws;
    ws.onopen = () => {
      HL.tenta = 0;
      ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'activeAssetCtx', coin: 'xyz:EWZ' } }));
      HL.ping = setInterval(() => { try { ws.send('{"method":"ping"}'); } catch (e) { /* fechou */ } }, 45000);
    };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch (er) { return; }
      const c = m?.channel === 'activeAssetCtx' && m.data?.coin === 'xyz:EWZ' ? m.data.ctx : null;
      if (!c) return;
      const v = +(c.midPx ?? c.markPx);
      if (!(v > 0)) return;
      const antes = HL.v;
      HL.v = v; HL.oracle = +c.oraclePx || null; HL.em = Date.now();
      telaEwz(antes != null && v !== antes ? Math.sign(v - antes) : 0);
    };
    ws.onclose = () => {
      clearInterval(HL.ping); HL.ws = null;
      if (document.hidden || !panel.classList.contains('active')) return;
      // reconecta com espera crescente (até 1 min)
      clearTimeout(HL.timer);
      HL.timer = setTimeout(hlLiga, Math.min(60000, 2000 * 2 ** HL.tenta++));
    };
    ws.onerror = () => { try { ws.close(); } catch (e) { /* já fechado */ } };
  }
  function hlDesliga() { clearTimeout(HL.timer); if (HL.ws) { const w = HL.ws; HL.ws = null; w.onclose = null; clearInterval(HL.ping); try { w.close(); } catch (e) { /* já fechado */ } } }
  const hlConfere = () => (!document.hidden && panel.classList.contains('active') ? hlLiga() : hlDesliga());
  document.addEventListener('visibilitychange', hlConfere);

  function render() {
    const hora = lastTs ? new Date(lastTs).toLocaleTimeString('pt-BR', { ...BR, hour: '2-digit', minute: '2-digit' }) : '—';
    root.innerHTML = `<div class="mn">
      <div class="mn-bar">
        <div><h2>Mercado</h2><span class="mn-sub">${errMsg ? `<span class="mn-err">${esc(errMsg)}</span>` : `Atualizado às ${hora}`}</span></div>
        <div class="mn-acts"><button type="button" class="mn-btn mn-refresh" aria-label="Atualizar cotações" title="Atualizar cotações"><i class="fas fa-sync-alt" aria-hidden="true"></i><span>Atualizar</span></button></div>
      </div>
      ${errMsg ? `<p class="quotes-warning" role="status">Não foi possível atualizar as cotações. Os valores podem estar desatualizados ou indisponíveis.</p>` : ''}
      <div class="mn-grid">${ordem().map(cartao).join('')}${cartaoCmc()}${cartaoPerp()}</div>
    </div>`;
    carimbo(hora);
  }
  // hora da atualização e botão de atualizar ficam discretos à direita da linha da frase;
  // sem a linha da frase visível (celular, por exemplo), volta o cabeçalho da aba
  function carimbo(hora) {
    const qb = document.querySelector('.qbanner');
    if (!qb || !qb.offsetParent) { root.classList.remove('mn-qb'); return; }
    let el = qb.querySelector('.qb-mn');
    if (!el) {
      el = document.createElement('span');
      el.className = 'qb-mn';
      el.innerHTML = '<span class="qb-mn-t"></span><button type="button" class="qb-mn-r" title="Atualizar cotações" aria-label="Atualizar cotações"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg></button>';
      el.querySelector('button').addEventListener('click', () => refresh(true));
      qb.appendChild(el);
    }
    el.hidden = !panel.classList.contains('active');
    el.classList.toggle('busy', busy);
    const t = el.querySelector('.qb-mn-t');
    t.title = errMsg || '';
    t.textContent = (errMsg && 'Sem conexão') || `Atualizado às ${hora ?? (lastTs ? new Date(lastTs).toLocaleTimeString('pt-BR', { ...BR, hour: '2-digit', minute: '2-digit' }) : '—')}`;
    t.classList.toggle('err', !!errMsg);
    root.classList.add('mn-qb');
  }

  /* ---------------- interação ---------------- */
  root.addEventListener('click', async (e) => {
    const row = e.target.closest('.mn-row[data-s]');
    const fb = e.target.closest('.mn-faixas button');
    const mais = e.target.closest('[data-mais]');
    if (e.target.closest('.mn-refresh')) { refresh(true); return; }
    if (mais) { const id = mais.dataset.mais; abertos.has(id) ? abertos.delete(id) : abertos.add(id); render(); return; }
    if (!row && !fb) return;
    const r = REGIOES.find((x) => x.id === (row || fb).dataset.r);
    if (row) {
      if (escolha(r) === row.dataset.s && !INVERTE.has(row.dataset.s) && typeof window.openAssetChart === 'function') {
        // segundo clique na mesma linha abre o gráfico completo
        window.openAssetChart(row.dataset.s, INFO[row.dataset.s].n, [...r.linhas, ...r.mais].filter((l) => !l[0].startsWith('@') && !INVERTE.has(l[0])).map((l) => ({ s: l[0], n: l[1] })));
        return;
      }
      pref[r.id] = { ...(pref[r.id] || {}), s: row.dataset.s };
    } else pref[r.id] = { ...(pref[r.id] || {}), f: fb.dataset.f };
    salvaPref();
    render();
    const f = faixa(r);
    if (f !== '3mo' || !G[`3mo|${escolha(r)}`]) { await loadHist([escolha(r)], f); render(); }
  });
  // Mouse, caneta e toque compartilham a consulta, sem bloquear a rolagem.
  function mostraPonto(e) {
    const box = e.target.closest('.mn-chart');
    if (!box) return;
    const r = REGIOES.find((x) => x.id === box.dataset.r), g = G[`${faixa(r)}|${escolha(r)}`], tip = box.querySelector('.mn-tip');
    if (!g || !tip) return;
    const rc = box.getBoundingClientRect(), k = Math.max(0, Math.min(g.c.length - 1, Math.round(((e.clientX - rc.left) / rc.width) * (g.c.length - 1))));
    const i = INFO[escolha(r)], d = new Date(g.t[k] * 1000);
    const fx = faixa(r), quandoTxt = fx === '5y' ? d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : fx === '1y' ? d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : ['1mo', '3mo'].includes(fx) ? d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
    tip.hidden = false;
    tip.textContent = `${i.pre}${nf(g.c[k], i.d)}${i.juros ? '%' : ''} · ${quandoTxt}`;
    tip.style.left = `${Math.min(rc.width - 150, Math.max(0, e.clientX - rc.left - 75))}px`;
  }
  const escondePontos = () => root.querySelectorAll('.mn-tip').forEach((tip) => tip.setAttribute('hidden', ''));
  root.addEventListener('pointerdown', mostraPonto, { passive: true });
  root.addEventListener('pointermove', mostraPonto, { passive: true });
  root.addEventListener('pointerout', (e) => { const box = e.target.closest('.mn-chart'); if (box && !box.contains(e.relatedTarget)) box.querySelector('.mn-tip')?.setAttribute('hidden', ''); });
  root.addEventListener('pointercancel', escondePontos);
  root.addEventListener('scroll', escondePontos, { passive: true });
  document.addEventListener('pointerdown', (e) => { if (!root.contains(e.target) || !e.target.closest('.mn-chart')) escondePontos(); }, { passive: true });

  /* ---------------- estilos ---------------- */
  const css = document.createElement('style');
  css.textContent = `
  .mn-root .mn { display:flex; flex-direction:column; gap:16px; }
  .mn-root .mn-bar { display:flex; align-items:flex-end; justify-content:space-between; gap:12px; flex-wrap:wrap; }
  .mn-root .mn-bar h2 { margin:0; font-size:20px; color:var(--text); }
  .mn-root .mn-sub { font-size:12.5px; color:var(--text-3); }
  .mn-root .mn-err { color:var(--neg); }
  .mn-root .mn-acts { display:flex; gap:8px; align-items:center; }
  .mn-root .mn-btn { font:inherit; font-size:12.5px; color:var(--text-2); background:var(--surface); border:1px solid var(--line); border-radius:8px; padding:6px 10px; cursor:pointer; }
  .mn-root .mn-btn:hover { color:var(--text); }
  .mn-root .mn-refresh.busy { opacity:.6; pointer-events:none; }
  .mn-root .mn-refresh i { display:none; }
  .mn-root .mn-refresh.busy i { animation:mn-gira 1s linear infinite; }
  @keyframes mn-gira { to { transform:rotate(360deg); } }
  /* celular (14/11/2026): sem o título repetido (a aba já diz Mercado), só a hora e o atualizar redondo; sem a barrinha de rolagem */
  @media (max-width: 640px) {
    .mn-root { scrollbar-width:none; }
    .mn-root::-webkit-scrollbar { display:none; }
    .mn-root .mn { gap:12px; }
    .mn-root .mn-bar { align-items:center; flex-wrap:nowrap; padding:0 2px; }
    .mn-root .mn-bar h2 { display:none; }
    .mn-root .mn-sub { font-size:13px; }
    .mn-root .mn-refresh { width:36px; height:36px; padding:0; border-radius:50%; display:inline-flex; align-items:center; justify-content:center; }
    .mn-root .mn-refresh i { display:inline-block; font-size:14px; }
    .mn-root .mn-refresh span { display:none; }
  }
  .mn-root .mn-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(330px, 1fr)); gap:14px; align-items:start; }
  .mn-root .mn-card { background:var(--surface); border:1px solid var(--line); border-radius:14px; padding:14px 14px 8px; display:flex; flex-direction:column; gap:8px; min-width:0; }
  .mn-root .mn-head { display:flex; align-items:center; gap:10px; min-width:0; }
  .mn-root .mn-flag svg { width:30px; height:30px; display:block; border-radius:50%; box-shadow:0 0 0 1px color-mix(in srgb, var(--text) 12%, transparent); }
  .mn-root .mn-head h3 { margin:0; font-size:16px; font-weight:600; color:var(--text); white-space:nowrap; }
  .mn-root .mn-st { margin-left:auto; display:inline-flex; align-items:center; gap:6px; font-size:11.5px; color:var(--text-3); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
  .mn-root .mn-st i { width:7px; height:7px; border-radius:50%; background:var(--text-3); flex:0 0 7px; }
  .mn-root .mn-st.on { color:var(--text-2); }
  .mn-root .mn-st.on i { background:var(--pos); box-shadow:0 0 0 3px color-mix(in srgb, var(--pos) 22%, transparent); }
  .mn-root .mn-mais { flex:0 0 auto; width:28px; height:28px; border-radius:8px; border:0; background:none; color:var(--text-3); cursor:pointer; display:grid; place-items:center; }
  .mn-root .mn-mais svg { width:18px; height:18px; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; transition:transform .2s; }
  .mn-root .mn-mais[aria-expanded="true"] svg { transform:rotate(90deg); }
  .mn-root .mn-mais:hover { color:var(--text); background:color-mix(in srgb, var(--text) 6%, transparent); }
  .mn-root .mn-chart-top { display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:12.5px; color:var(--text-2); }
  .mn-root .mn-sel b { font-weight:600; margin-left:4px; }
  .mn-root .mn-faixas { display:inline-flex; gap:2px; background:color-mix(in srgb, var(--text) 5%, transparent); border-radius:7px; padding:2px; }
  .mn-root .mn-faixas button { font:inherit; font-size:11px; font-weight:600; border:0; background:none; color:var(--text-3); padding:3px 8px; border-radius:5px; cursor:pointer; }
  .mn-root .mn-faixas button.on { background:var(--surface); color:var(--text); box-shadow:0 1px 2px rgba(0,0,0,.2); }
  .mn-root .mn-chart { position:relative; height:96px; }
  .mn-root .mn-svg { width:100%; height:96px; display:block; overflow:visible; }
  .mn-root .mn-svg.up { color:var(--pos); } .mn-root .mn-svg.dn { color:var(--neg); }
  .mn-root .mn-base { stroke:var(--text-3); stroke-width:1; stroke-dasharray:3 4; opacity:.55; vector-effect:non-scaling-stroke; }
  .mn-root .mn-chart-vazio { height:96px; display:grid; place-items:center; font-size:12px; color:var(--text-3); border:1px dashed var(--line); border-radius:10px; }
  .mn-root .mn-tip { position:absolute; top:-4px; width:150px; text-align:center; font-size:11px; color:var(--text); background:var(--surface-2, var(--surface)); border:1px solid var(--line); border-radius:6px; padding:2px 4px; pointer-events:none; white-space:nowrap; }
  .mn-root .mn-frase { margin:0; font-size:12.5px; color:var(--text-2); line-height:1.4; border-left:2px solid var(--accent); padding-left:8px; }
  .mn-root .mn-table-head { display:none; }
  .mn-root .mn-rows { display:flex; flex-direction:column; }
  .mn-root .mn-row { display:grid; grid-template-columns:minmax(0,1fr) auto 76px; gap:10px; align-items:center; font:inherit; font-size:13px; text-align:left; background:none; border:0; border-top:1px solid var(--line); padding:8px 4px; color:var(--text-2); cursor:pointer; border-radius:0; }
  .mn-root .mn-row-esp { cursor:default; }
  .mn-root .mn-row.rt .mn-n::after { content:''; display:inline-block; width:6px; height:6px; border-radius:50%; background:var(--pos); margin-left:6px; vertical-align:middle; }
  .mn-root .mn-row.fl-up .mn-v { animation:mn-fl-up .8s; } .mn-root .mn-row.fl-dn .mn-v { animation:mn-fl-dn .8s; }
  @keyframes mn-fl-up { from { background:color-mix(in srgb, var(--pos) 25%, transparent); } }
  @keyframes mn-fl-dn { from { background:color-mix(in srgb, var(--neg) 25%, transparent); } }
  .mn-root .mn-row:hover { background:color-mix(in srgb, var(--text) 4%, transparent); }
  .mn-root .mn-row.on { color:var(--text); box-shadow:inset 2px 0 0 var(--accent); background:color-mix(in srgb, var(--accent) 7%, transparent); }
  .mn-root .mn-n { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-transform:uppercase; font-size:12.5px; letter-spacing:.02em; }
  .mn-root .mn-v { font-variant-numeric:tabular-nums; color:var(--text); text-align:right; }
  .mn-root .mn-c { font-variant-numeric:tabular-nums; text-align:right; }
  .mn-root .mn .up { color:var(--pos-ink, var(--pos)); } .mn-root .mn .dn { color:var(--neg); } .mn-root .mn .na, .mn-root .mn .eq { color:var(--text-3); }
  .mn-root .mn-fg { display:flex; flex-direction:column; gap:6px; padding:2px 0 6px; }
  .mn-root .mn-fg-top { display:flex; justify-content:space-between; align-items:baseline; font-size:12.5px; color:var(--text-2); }
  .mn-root .mn-fg-top b { font-size:20px; font-weight:600; color:var(--text); font-variant-numeric:tabular-nums; }
  .mn-root .mn-fg-top em { font-style:normal; font-size:12.5px; font-weight:500; color:var(--text-2); margin-left:4px; }
  .mn-root .mn-fg-barra { position:relative; height:8px; border-radius:4px; background:linear-gradient(90deg, var(--neg), #c98a12 50%, var(--pos)); opacity:.85; }
  .mn-root .mn-fg-barra i { position:absolute; top:-4px; width:4px; height:16px; margin-left:-2px; border-radius:2px; background:var(--text); box-shadow:0 0 0 2px var(--surface); }
  .mn-root .mn-fg-esc { display:flex; justify-content:space-between; font-size:10.5px; color:var(--text-3); }
  .mn-root .mn-perp-nota { margin:0; font-size:12px; color:var(--text-3); line-height:1.4; }
  .mn-root .mn-perp .mn-n { display:flex; flex-direction:column; gap:1px; }
  .mn-root .mn-perp .mn-n { white-space:normal; }
  .mn-root .mn-row.rt.cfd-off .mn-n::after { background:#f59e0b; }
  .mn-root .mn-perp.rt .mn-n::after { display:none; }
  .mn-root .mn-perp.rt .mn-pn::after { content:''; display:inline-block; width:6px; height:6px; border-radius:50%; background:var(--pos); margin-left:6px; vertical-align:middle; }
  .mn-root .mn-perp small { text-transform:none; letter-spacing:0; font-size:11px; color:var(--text-3); line-height:1.35; }
  .mn-root .mn-perp small.aviso { color:#c98a12; }
  .mn-root .mn-perp-fonte { margin:0; padding:6px 4px 4px; border-top:1px solid var(--line); font-size:11px; color:var(--text-3); }
  .mn-root.mn-qb .mn-bar { display:none; }
  @media (min-width: 641px) {.mn-root .mn-bar { display:none; } }
  .qb-mn { margin-left:auto; flex:0 0 auto; display:inline-flex; align-items:center; gap:4px; padding-left:12px; font-size:11.5px; color:var(--text-3); font-variant-numeric:tabular-nums; white-space:nowrap; }
  .qb-mn[hidden] { display:none; }
  .qb-mn-t.err { color:var(--neg); }
  @media (max-width: 640px) { .qb-mn { max-width:45%; padding-left:6px; } .qb-mn-t { overflow:hidden; text-overflow:ellipsis; } }
  .qb-mn-r { width:22px; height:22px; border:0; border-radius:6px; background:none; color:var(--text-3); cursor:pointer; display:grid; place-items:center; padding:0; }
  .qb-mn-r svg { width:13px; height:13px; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
  .qb-mn-r:hover { color:var(--text); background:color-mix(in srgb, var(--text) 6%, transparent); }
  .qb-mn.busy .qb-mn-r svg { animation:mn-gira 1s linear infinite; }
  @keyframes mn-gira { to { transform:rotate(360deg); } }
  @media (max-width: 640px) {.mn-root .mn-grid { grid-template-columns:1fr; } .mn-root .mn-st { display:none; } .mn-root .mn-mais { margin-left:auto; } }
  `;
  document.head.appendChild(css);

  render();
  refresh();
  hlConfere();
  // Selic, IPCA, Treasury 20 anos e minério chegam pela aba Mercado de sempre, que roda por baixo
  [5000, 15000].forEach((ms) => setTimeout(() => { if (!busy) render(); }, ms));
  let timer = setInterval(() => { if (!document.hidden && panel.classList.contains('active')) refresh(); }, 120000);
  // situação dos pregões muda com o relógio: redesenha a cada minuto
  setInterval(() => { if (!document.hidden && panel.classList.contains('active') && !busy) render(); }, 60000);
  // a linha da frase nasce depois (espera as frases): coloca a hora nela assim que aparecer
  const topo = document.querySelector('.topbar');
  if (topo) new MutationObserver(() => { if (!topo.querySelector('.qb-mn')) carimbo(); }).observe(topo, { childList: true });
  new MutationObserver(() => { carimbo(); hlConfere(); if (panel.classList.contains('active') && Date.now() - lastTs > 60000) refresh(); }).observe(panel, { attributes: true, attributeFilter: ['class'] });
  void timer;
})();
