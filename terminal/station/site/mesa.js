/* =========================================================
   MESA (aba "Mesa"): tudo o que o trader precisa numa tela só.
   Cripto no topo, cards de destaque, índices das Américas, Europa e Ásia,
   moedas (cesta do DXY e emergentes), commodities, futuros e juros dos EUA,
   curva de juros do Tesouro Direto e as últimas notícias do painel.
   Fontes: Yahoo (lote /quotes do worker), Tesouro Direto (/tesouro), CDS (/cds),
   FRED (meta do Fed), BCB/SGS (Selic). Regra do painel: se a fonte falhar, mostra "—".
   O arquivo só é baixado na primeira vez que a aba é aberta.
   ========================================================= */
(() => {
  if (window.__mesaLoaded) return;
  window.__mesaLoaded = true;
  const root = document.getElementById('mesa-root');
  const panel = document.getElementById('mesa-panel');
  if (!root || !panel) return;

  const PROXY = (typeof CORS_PROXY !== 'undefined' && CORS_PROXY) || 'https://shrill-meadow-89c1.danilo-nillo.workers.dev';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const getJSON = async (url, ms = 20000) => {
    const r = await fetchT(url, {}, ms);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  };
  const nf = (v, d = 2) => (v == null || !isFinite(v) ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }));
  // arredonda antes do sinal: -0,001% vira 0,00%, não −0,00%
  const pct = (v, d = 2) => { if (v == null || !isFinite(v)) return '—'; const r = +v.toFixed(d); return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(d).replace('.', ',')}%`; };
  const cls = (v) => (v == null || !isFinite(v) ? 'na' : v > 0 ? 'up' : v < 0 ? 'dn' : 'eq');
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const hhmm = (ts) => {
    if (!ts) return '';
    const d = new Date(ts);
    return sameDay(d, new Date()) ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  };
  const isoDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  /* ---------------- o que aparece na tela ---------------- */
  // [símbolo do Yahoo, nome, sigla do país/região, casas decimais]
  const CRYPTO = [['BTC-USD', 'Bitcoin'], ['ETH-USD', 'Ethereum'], ['USDT-USD', 'Tether'], ['BNB-USD', 'BNB'], ['XRP-USD', 'XRP'],
    ['SOL-USD', 'Solana'], ['DOGE-USD', 'Dogecoin'], ['USDC-USD', 'USDC'], ['ADA-USD', 'Cardano']];
  // Mesa 1 e 2 (12/11/2026): tabela Cripto no lugar da faixa de cima (primeiro na Mesa 2, depois nas duas). Sem stablecoins (valem sempre cerca de US$ 1), tudo em
  // US$ (a Binance cota em USDT, que acompanha o dólar) e o Bitcoin também em reais. Ícone: círculo com o símbolo ou a
  // inicial de cada moeda (sem logotipos), na cor que o mercado associa a ela.
  const CRIPTO_TB = [['BTC-USD', 'Bitcoin', '₿', '#f7931a'], ['ETH-USD', 'Ethereum', 'Ξ', '#627eea'], ['SOL-USD', 'Solana', 'S', '#0f9b8e'],
    ['XRP-USD', 'XRP', 'X', '#3b4a5e'], ['BNB-USD', 'BNB', 'B', '#c99a0e'], ['DOGE-USD', 'Dogecoin', 'D', '#b39b3a'], ['ADA-USD', 'Cardano', 'A', '#1f4ec4'],
    ['BTC-BRL', 'Bitcoin em reais', 'R$', '#f7931a']];
  const CARDS = [
    // nc: nome curto, usado no celular, onde o nome inteiro cortava ("Dólar (USD/…") (27/11/2026)
    { s: '^BVSP', n: 'Ibovespa', d: 0, pre: '' },
    { s: 'BRL=X', n: 'Dólar (USD/BRL)', nc: 'Dólar', d: 4, pre: 'R$ ' },
    { s: 'DX-Y.NYB', n: 'Índice dólar (DXY)', nc: 'DXY', d: 2, pre: '' },
    { s: 'ES=F', n: 'S&P 500 futuro', nc: 'S&P fut.', d: 2, pre: '' },
    { s: 'BZ=F', n: 'Petróleo Brent', nc: 'Brent', d: 2, pre: 'US$ ' },
    // minério na bolsa de Dalian (DCE), contrato principal, em US$/t: rota /minerio?m=dce do worker (pedido de 12/11/2026)
    { s: '__dce', n: 'Minério (Dalian)', nc: 'Minério', d: 2, pre: 'US$ ' },
    { s: '__juros', n: 'Juros: Fed e Selic', nc: 'Juros' }
  ];
  // 09/12/2026 (Dante): o "Próximo evento" da Mesa 2 também na Mesa 1, como um cartão no fim da fileira de cima.
  // aprovado pelo Dante em 10/12/2026: vale para todos (a chave da prévia saiu)
  try { localStorage.removeItem('mm_m1_evento'); } catch (e) { /* nada */ }
  const EVENTO = true;
  if (EVENTO) CARDS.push({ s: '__evento', n: 'Próximo evento' });
  const EV_PAIS = { USD: ['us', 'EUA'], EUR: ['eu', 'Zona do euro'], CNY: ['cn', 'China'], GBP: ['gb', 'Reino Unido'], BRL: ['br', 'Brasil'], JPY: ['jp', 'Japão'] };
  // mesmo filtro da Mesa 2: alto impacto (e médio do Brasil), com hora marcada, ainda por vir
  function proximoEvento() {
    const agora = Date.now();
    return (window.__calFeed || []).filter((e) => e && e.date && !/T00:00:00-/.test(e.date) && EV_PAIS[e.country] && (e.impact === 'High' || (e.impact === 'Medium' && e.country === 'BRL')))
      .map((e) => ({ ...e, t: Date.parse(e.date) })).filter((e) => isFinite(e.t) && e.t > agora).sort((a, b) => a.t - b.t)[0] || null;
  }
  const evRelogio = (ms) => { const x = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(x / 86400); return (d ? d + 'd ' : '') + [Math.floor(x / 3600) % 24, Math.floor(x / 60) % 60, x % 60].map((n) => String(n).padStart(2, '0')).join(':'); };
  if (EVENTO && typeof setInterval === 'function') setInterval(() => {
    const el = root.querySelector('[data-ms-cd]'); if (!el) return;
    const t = +el.dataset.msCd, falta = t - Date.now();
    el.textContent = evRelogio(falta);
    if (falta < -1000) el.closest('.ms-ev')?.replaceWith(Object.assign(document.createElement('div'), { innerHTML: cardHTML({ s: '__evento', n: 'Próximo evento' }) }).firstElementChild);
  }, 1000);
  const nomeCard = (c) => c.nc ? `<b class="ms-nl">${esc(c.n)}</b><b class="ms-nc">${esc(c.nc)}</b>` : esc(c.n);
  const TABLES = [
    { id: 'am', col: 1, t: 'Índices das Américas', rows: [['^BVSP', 'Ibovespa', 'BR', 2], ['^GSPC', 'S&P 500', 'US'], ['^DJI', 'Dow Jones', 'US'], ['^IXIC', 'Nasdaq', 'US'],
      ['^RUT', 'Russell 2000', 'US'], ['^VIX', 'VIX (volatilidade)', 'US'], ['^GSPTSE', 'S&P/TSX', 'CA'], ['^MXX', 'S&P/BMV IPC', 'MX'], ['^MERV', 'Merval', 'AR']] },
    { id: 'eu', col: 1, t: 'Índices europeus', rows: [['^STOXX50E', 'Euro Stoxx 50', 'EU'], ['^GDAXI', 'DAX', 'DE'], ['^FCHI', 'CAC 40', 'FR'], ['^FTSE', 'FTSE 100', 'UK'],
      ['FTSEMIB.MI', 'FTSE MIB', 'IT'], ['^IBEX', 'IBEX 35', 'ES'], ['^SSMI', 'SMI', 'CH'], ['^AEX', 'AEX', 'NL']] },
    { id: 'as', col: 1, t: 'Índices asiáticos', rows: [['^N225', 'Nikkei 225', 'JP'], ['^HSI', 'Hang Seng', 'HK'], ['000001.SS', 'Shanghai', 'CN'], ['399001.SZ', 'Shenzhen', 'CN'],
      ['^KS11', 'KOSPI', 'KR'], ['^TWII', 'Taiwan', 'TW'], ['^AXJO', 'S&P/ASX 200', 'AU'], ['^BSESN', 'Sensex', 'IN']] },
    { id: 'dx', col: 2, t: 'Cesta do DXY', rows: [['DX-Y.NYB', 'DXY', 'US'], ['EUR=X', 'USD/EUR', 'EU', 4], ['JPY=X', 'USD/JPY', 'JP'], ['GBP=X', 'USD/GBP', 'UK', 4],
      ['CAD=X', 'USD/CAD', 'CA', 4], ['SEK=X', 'USD/SEK', 'SE', 4], ['CHF=X', 'USD/CHF', 'CH', 4]] },
    { id: 'em', col: 2, t: 'Moedas emergentes', rows: [['BRL=X', 'USD/BRL', 'BR', 4], ['MXN=X', 'USD/MXN', 'MX', 4], ['CLP=X', 'USD/CLP', 'CL'], ['COP=X', 'USD/COP', 'CO'],
      ['ARS=X', 'USD/ARS', 'AR'], ['CNY=X', 'USD/CNY', 'CN', 4], ['INR=X', 'USD/INR', 'IN'], ['ZAR=X', 'USD/ZAR', 'ZA', 4], ['TRY=X', 'USD/TRY', 'TR', 4],
      ['AUD=X', 'USD/AUD', 'AU', 4], ['EURBRL=X', 'EUR/BRL', 'BR', 4]] },
    // Ordem de 12/11/2026 (pedido do Dante): em cima, o que o trader de bolsa brasileira olha primeiro; o resto fica
    // rolando dentro do quadro (vis = quantas linhas aparecem sem rolar). Minério e petróleo vêm antes porque Vale
    // (11,1%) e Petrobras (10,1%) são os maiores pesos do Ibovespa (B3, ago/2025); ouro, gás natural e cobre estão
    // entre os futuros de commodities mais negociados do mundo.
    { id: 'co', col: 3, t: 'Commodities', vis: 7, rows: [['__dce', 'Minério (Dalian, US$/t)', 'CN', 2], ['TIO=F', 'Minério (Singapura, US$/t)', 'SG'],
      ['BZ=F', 'Petróleo Brent', 'UK'], ['CL=F', 'Petróleo WTI', 'US'], ['GC=F', 'Ouro (futuro)', 'US'], ['NG=F', 'Gás natural', 'US', 3], ['HG=F', 'Cobre', 'US', 3],
      ['SI=F', 'Prata (futuro)', 'US'], ['__xau', 'Ouro à vista', 'XAU', 2], ['__xag', 'Prata à vista', 'XAG', 3], ['__xpt', 'Platina à vista', 'XPT', 2], ['__xpd', 'Paládio à vista', 'XPD', 2],
      ['ZS=F', 'Soja', 'US'], ['ZC=F', 'Milho', 'US'], ['KC=F', 'Café', 'US'], ['SB=F', 'Açúcar', 'US']] },
    { id: 'ou', col: 3, t: 'Futuros, juros e risco', rows: [['ES=F', 'S&P 500 futuro', 'US'], ['NQ=F', 'Nasdaq futuro', 'US'], ['YM=F', 'Dow Jones futuro', 'US', 0],
      ['RTY=F', 'Russell 2000 futuro', 'US'], ['^IRX', 'Treasury 3 meses', 'US', 3], ['^FVX', 'Treasury 5 anos', 'US', 3], ['^TNX', 'Treasury 10 anos', 'US', 3],
      ['^TYX', 'Treasury 30 anos', 'US', 3], ['EWZ', 'EWZ (Brasil em NY)', 'BR'], ['__cds', 'CDS Brasil 5 anos', 'BR']] }
  ];
  // datas de decisão do Fed e do Copom vêm do index.html (FOMC_DECISIONS e COPOM_DECISIONS)
  const FOMC = (typeof FOMC_DECISIONS !== 'undefined' && FOMC_DECISIONS.length) ? FOMC_DECISIONS : ['2026-10-28', '2026-12-09'];

  const SYMS = [...new Set([...CRYPTO.map((c) => c[0]), ...CARDS.map((c) => c.s), ...TABLES.flatMap((t) => t.rows.map((r) => r[0]))])].filter((s) => !s.startsWith('__'));

  /* ---------------- dados ---------------- */
  const CACHE_KEY = 'mesa_cache_v1', CURVE_KEY = 'mesa_curva_v1';
  let cryptoStream = null;
  const cryptoEnabled = !!window.MMCryptoLive?.hostAllowed(location.hostname);
  let forexStream = null;
  const forexEnabled = typeof window.MMForexLive !== 'undefined';
  let Q = {}, X = { cds: null, fed: null, selic: null, min: null }, lastTs = 0, busy = false, errMsg = '';
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (c && c.q) {
      Q = c.q; X = { ...X, ...(c.x || {}) };
      Object.values(Q).forEach((q) => { q.live = false; });
      Object.values(X).forEach((q) => { if (q) q.live = false; });
    }
  } catch (e) { /* sem cache */ }
  const saveCache = () => { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), q: Q, x: X })); } catch (e) { /* cheio */ } };

  async function loadQuotes() {
    const parts = [];
    for (let i = 0; i < SYMS.length; i += 45) parts.push(SYMS.slice(i, i + 45));
    let ok = 0;
    const res = await Promise.allSettled(parts.map((p) => getJSON(`${PROXY}/quotes?symbols=${encodeURIComponent(p.join(','))}`)));
    res.forEach((r) => {
      if (r.status !== 'fulfilled') return;
      Object.entries(r.value || {}).forEach(([sym, chart]) => {
        try {
          const v = parseYahooChart(chart);
          if (v.value == null || !isFinite(v.value)) return;
          Q[sym] = { v: v.value, c: v.change, ts: v.ts, sp: (v.sparkline || []).filter((x) => x != null), live: true };
          ok++;
        } catch (e) { /* sem dados desse ativo: fica o último valor salvo, marcado como antigo */ }
      });
    });
    // Ibovespa e ações brasileiras: Yahoo de novo desde 04/11/2026 (Severino); a B3 (atraso ~15 min) só cobre o que o Yahoo não trouxe
    const faltam = window.mmB3 ? SYMS.filter((sym) => window.mmB3.ticker(sym) && !Q[sym]?.live) : [];
    const b3 = faltam.length ? await window.mmB3.cotacoes(faltam).catch(() => ({})) : {};
    Object.entries(b3).forEach(([sym, b]) => {
      const v = window.mmB3.junta(b, null);
      if (!Q[sym]?.live) ok++;
      Q[sym] = { v: v.value, c: v.change, ts: v.ts || Q[sym]?.ts || null, sp: v.sparkline.length > 1 ? v.sparkline : (Q[sym]?.sp || []), live: true, b3: true };
    });
    return ok;
  }
  // Futuros da B3 (28/10/2026): um contrato por ativo pelo servidor de dados (/futb3), site de cotações da B3, atraso ~15 min
  let futB3 = null;
  async function loadFutB3() {
    try { const j = await getJSON(`${PROXY}/futb3`); if (j && Array.isArray(j.f) && j.f.length) futB3 = j; } catch (e) { /* fica com o anterior */ }
  }
  async function loadExtras() {
    const fb = loadFutB3();
    const [cds, fu, fl, se, mi, md, fj] = await Promise.allSettled([
      getJSON(`${PROXY}/cds`),
      getJSON(`${PROXY}/fred/series?id=DFEDTARU&units=lin&limit=1`),
      getJSON(`${PROXY}/fred/series?id=DFEDTARL&units=lin&limit=1`),
      getJSON(`${PROXY}/bcb?c=432&q=${encodeURIComponent('/ultimos/1')}`).catch(() => getJSON('https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json')),
      getJSON(`${PROXY}/minerio`),
      getJSON(`${PROXY}/minerio?m=dce`),
      // 10/12/2026: o FRED leva um dia ou mais para mostrar a faixa nova do Fed; o robô do Fed lê o comunicado do FOMC
      getJSON('https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/fed/fed.json')
    ]);
    // card do minério em Dalian: só vale se veio em dólar (yuan dividido pelo câmbio); sem resposta, fica o valor anterior
    const d = md.status === 'fulfilled' ? md.value : null;
    if (d && d.moeda === 'USD' && d.valor != null && isFinite(d.valor)) X.dce = { v: d.valor, c: isFinite(d.variacao) ? d.variacao : null, cny: isFinite(d.valorCNY) ? d.valorCNY : null, cambio: isFinite(d.cambio) ? d.cambio : null, ts: d.ts || Date.now() };
    // minério: rota própria do worker (Investing/SGX em US$, ou Dalian em yuan); o TIO=F do Yahoo fica só de reserva
    const m = mi.status === 'fulfilled' ? mi.value : null;
    if (m && m.valor != null && isFinite(m.valor)) X.min = { v: m.valor, c: m.variacao, ts: m.ts || Date.now(), moeda: m.moeda, mercado: m.mercado, live: true };
    if (cds.status === 'fulfilled' && cds.value?.valor != null) X.cds = { v: cds.value.valor, c: cds.value.variacao, ts: cds.value.ts || Date.now(), live: true };
    const up = fu.status === 'fulfilled' ? fu.value?.obs?.[0] : null, lo = fl.status === 'fulfilled' ? fl.value?.obs?.[0] : null;
    if (up && lo) X.fed = { lo: +lo[1], up: +up[1], d: up[0], live: true };
    const al = fj.status === 'fulfilled' ? fj.value?.alvo : null;
    if (al && isFinite(al.min) && isFinite(al.max) && (!X.fed || String(al.data || '') >= String(X.fed.d || ''))) X.fed = { lo: +al.min, up: +al.max, d: al.data, live: true };
    const s = se.status === 'fulfilled' && Array.isArray(se.value) ? se.value[se.value.length - 1] : null;
    if (s) X.selic = { v: parseFloat(s.valor), d: s.data, live: true };
    await fb;
  }
  async function refresh(force) {
    if (busy) return;
    busy = true;
    root.querySelector('.ms-refresh')?.classList.add('busy');
    carimbo();
    // valores vindos do cache ficam marcados como antigos até chegar o novo
    Object.values(Q).forEach((q) => { q.live = false; });
    Object.values(X).forEach((q) => { if (q) q.live = false; });
    try {
      const [n] = await Promise.all([loadQuotes(), loadExtras(), force || !curve || Date.now() - curve.ts > 30 * 60 * 1000 ? loadCurve() : null]);
      errMsg = n ? '' : `Sem conexão com o servidor de cotações agora.${Object.keys(Q).length ? ' Mostrando os últimos valores salvos.' : ''}`;
      if (n) { lastTs = Date.now(); saveCache(); }
    } catch (e) { errMsg = 'Falha ao atualizar. Mostrando os últimos valores salvos.'; }
    finally { busy = false; root.querySelector('.ms-refresh')?.classList.remove('busy'); }
    render();
  }

  /* ---------------- curva de juros (Tesouro Direto) ---------------- */
  let curve = null, curveErr = '', curveKind = 'di', curveCmp = null;
  const parseVenc = (s) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(s || '').trim()); return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null; };
  function curvePoints(tit, kind) {
    const now = Date.now();
    return (tit || []).filter((t) => {
      const n = String(t[0] || t.nome || '');
      if (/renda\+|educa\+|selic/i.test(n)) return false;
      return kind === 'pre' ? /prefixado/i.test(n) : /ipca\+/i.test(n);
    }).map((t) => {
      const nome = t.nome ?? t[0], taxa = t.taxa ?? t[1], venc = parseVenc(t.vencimento ?? t[2]);
      return venc ? { nome, taxa, venc, y: (venc - now) / (365.25 * 86400000) } : null;
    }).filter((p) => p && p.y > 0 && isFinite(p.taxa)).sort((a, b) => a.y - b.y);
  }
  function loadSnaps() { try { return JSON.parse(localStorage.getItem(CURVE_KEY) || '{}') || {}; } catch (e) { return {}; } }
  // curvas diárias de até 400 dias, gravadas pelo robô do GitHub (historico/curva.json, fonte Tesouro Transparente)
  const HIST_CURVA = ['https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/historico/curva.json', 'historico/curva.json'];
  let histCurva = null, histCurvaTentou = false;
  async function loadHistCurva() {
    if (histCurvaTentou) return;
    histCurvaTentou = true;
    for (const u of HIST_CURVA) {
      try { const j = await getJSON(u); if (j && j.dias && Object.keys(j.dias).length) { histCurva = j.dias; break; } } catch (e) { /* tenta a próxima */ }
    }
    if (histCurva && root) { const b = root.querySelector('.ms-curvebox'); if (b) { b.innerHTML = curveHTML(); mobileGroups(); drawCurve(); } }
  }
  // dias guardados no navegador + histórico do GitHub (o oficial vale quando os dois têm o mesmo dia)
  const allSnaps = () => ({ ...loadSnaps(), ...(histCurva || {}) });
  // curva DI x pré da B3 (robô curva.yml, terminal/curva/curva.json): último pregão, anterior, 1 semana e 1 mês
  const DI_URL = 'https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/curva/curva.json';
  const DI_CMP = [['ontem', 'pregão anterior'], ['semana', '1 semana'], ['mes', '1 mês']];
  let diCurvas = null, diTentou = 0, diCmp = 'ajuste';
  async function loadDI() {
    if (diCurvas || Date.now() - diTentou < 60000) return;
    diTentou = Date.now();
    try { const j = await getJSON(DI_URL); if (j && j.curvas && j.curvas.hoje) diCurvas = j.curvas; } catch (e) { /* fica sem */ }
    if (diCurvas && root && curveKind === 'di') { const b = root.querySelector('.ms-curvebox'); if (b) { b.innerHTML = curveHTML(); mobileGroups(); drawCurve(); } }
  }
  // DI futuro ao vivo (26/10/2026): todos os vencimentos do DI1 pelo servidor de dados (/di), que lê o site de cotações
  // da B3 (atraso de cerca de 15 minutos). Taxa de hoje = último negócio; sem negócio hoje, fica o ajuste do pregão anterior.
  let diVivo = null, diVivoTs = 0;
  async function loadDIvivo(forcar) {
    if (!forcar && Date.now() - diVivoTs < 60000) return;
    diVivoTs = Date.now();
    try { const j = await getJSON(`${PROXY}/di`); if (j && Array.isArray(j.c) && j.c.length) diVivo = j; } catch (e) { /* fica com o anterior ou com a curva da noite */ }
    if (root && curveKind === 'di') { const b = root.querySelector('.ms-curvebox'); if (b) { b.innerHTML = curveHTML(); mobileGroups(); drawCurve(); } }
  }
  // juro real da B3 (28/10/2026): DAP, cupom de IPCA, pelo servidor de dados (/dap), mesma leitura do DI
  let dapVivo = null, dapTs = 0, dapCmp = 'ajuste', dapTentou = false;
  async function loadDAP(forcar) {
    if (!forcar && Date.now() - dapTs < 60000) return;
    dapTs = Date.now();
    try { const j = await getJSON(`${PROXY}/dap`); if (j && Array.isArray(j.c) && j.c.length) dapVivo = j; } catch (e) { /* fica com o anterior */ }
    dapTentou = true;
    if (root && curveKind === 'dap') { const b = root.querySelector('.ms-curvebox'); if (b) { b.innerHTML = curveHTML(); mobileGroups(); drawCurve(); } }
  }
  // taxa do ajuste do pregão anterior: o worker manda "ref" (meio dos limites da B3), que não muda à noite;
  // o "aj" da B3 vira o ajuste de hoje depois do fechamento
  const ajAnt = (c) => (c.ref != null ? c.ref : c.aj);
  const dapTx = (c) => (c.t != null && c.neg >= 50 ? c.t : null);
  function dapPoints(campo) {
    if (!dapVivo) return [];
    const hoje = Date.now();
    return dapVivo.c.filter((c) => c.oi >= 10000).map((c) => {
      const venc = new Date(c.venc + 'T12:00:00'), y = (venc - hoje) / (365.25 * 86400000);
      const taxa = campo === 'aj' ? ajAnt(c) : (dapTx(c) != null ? dapTx(c) : c.aj);
      return { nome: `${c.s} · DAP ${MES3[venc.getMonth()]}/${venc.getFullYear()}`, taxa, venc, y, s: c.s, hoje: dapTx(c) != null };
    }).filter((p) => p.y >= 1 && p.y <= 30 && p.taxa != null && isFinite(p.taxa));
  }
  // (13/11/2026) o horário que a B3 manda (dtTm) é o da consulta, não o do último negócio: fora do pregão (antes das 9h,
  // depois das 18h30 e no fim de semana) dizia "últimos negócios (B3 às 23:57)". Fora do pregão, mostra de qual pregão são.
  function rotuloNegocios(b3) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(b3 || '');
    if (!m) return 'taxas dos últimos negócios';
    const min = +m[4] * 60 + +m[5], d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])), dia = d.getUTCDay();
    if (dia >= 1 && dia <= 5 && min >= 9 * 60 && min <= 18 * 60 + 30) return `taxas dos últimos negócios (B3 às ${m[4]}:${m[5]})`;
    // fora do pregão: o último pregão é hoje (se já abriu) ou o dia útil anterior
    if (!(dia >= 1 && dia <= 5 && min > 18 * 60 + 30)) do { d.setUTCDate(d.getUTCDate() - 1); } while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
    return `taxas de fechamento do pregão de ${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  function curveHTMLdap() {
    loadDAP();
    const pts = dapPoints('t'), cmp = dapCmp ? dapPoints('aj') : [];
    const s2 = interp(pts, 2), s5 = interp(pts, 5), c2 = interp(cmp, 2), c5 = interp(cmp, 5);
    const slope = s2 != null && s5 != null ? Math.round((s5 - s2) * 100) : null;
    const dSlope = slope != null && c2 != null && c5 != null ? slope - Math.round((c5 - c2) * 100) : null;
    const hora = dapVivo && dapVivo.b3 ? dapVivo.b3.slice(11, 16) : '';
    const negociou = pts.some((p) => p.hoje);
    const L = dapVivo ? dapVivo.c.filter((c) => c.oi >= 10000) : [];
    return `
      <div class="ms-head"><h3>Curva de juros</h3><span class="sp"></span>${segHTML()}</div>
      <div class="ms-curve-sub">
        <span>${slope != null ? `Inclinação 2a–5a: <b>${slope > 0 ? '+' : ''}${slope} bps</b>${dSlope != null ? ` · <span class="${cls(dSlope)}">${dSlope > 0 ? '+' : ''}${dSlope} bps</span> desde o ajuste` : ''}` : (pts.length ? 'Inclinação 2a–5a: —' : '')}</span>
        <span class="sp"></span>
        <label>Comparar com <select class="ms-cmp" ${pts.length ? '' : 'disabled'}><option value="">Sem comparação</option><option value="ajuste" ${dapCmp ? 'selected' : ''}>ajuste do pregão anterior</option></select></label>
      </div>
      <div class="ms-curve" data-n="${pts.length}">${pts.length >= 2 ? '' : `<div class="ms-empty">${dapTentou && !dapVivo ? 'Curva de juro real indisponível agora.' : 'Carregando curva…'}</div>`}</div>
      ${L.length ? contratosCurtos('Contratos DAP', (L.length > 5 ? [0, 1, 2, 3, 4].map((k) => L[Math.round(k * (L.length - 1) / 4)]) : L).map((c) => { const venc = new Date(c.venc + 'T12:00:00'); return { nome: c.s, sub: `DAP ${MES3[venc.getMonth()]}/${venc.getFullYear()}`, t: dapTx(c), a: ajAnt(c) }; })) : ''}
      ${dapVivo ? `<div class="ms-foot">Juro real: DAP (cupom de IPCA) da B3, taxa ao ano acima da inflação. ${negociou ? (s => s[0].toUpperCase() + s.slice(1))(rotuloNegocios(dapVivo && dapVivo.b3)) : 'Sem negócios ainda hoje: taxas do ajuste do pregão anterior'}.</div>` : ''}`;  // 04/11/2026 (Severino): nota curta
  }
  const MES3 = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  // pontos da curva ao vivo: contratos com pelo menos 10 mil em aberto, até 10 anos; campo = 't' (hoje) ou 'aj' (ajuste anterior)
  // Último negócio só conta com volume mínimo; um negócio isolado distorce a curva.
  const diTx = (c) => (c.t != null && c.neg >= 100 ? c.t : null);
  function diVivoPoints(campo) {
    if (!diVivo) return [];
    const hoje = Date.now();
    return diVivo.c.filter((c) => c.oi >= 10000).map((c) => {
      const venc = new Date(c.venc + 'T12:00:00'), y = (venc - hoje) / (365.25 * 86400000);
      const taxa = campo === 'aj' ? ajAnt(c) : (diTx(c) != null ? diTx(c) : c.aj);
      return { nome: `${c.s} · DI ${MES3[venc.getMonth()]}/${venc.getFullYear()}`, taxa, venc, y, s: c.s, hoje: diTx(c) != null };
    }).filter((p) => p.y > 0.02 && p.y <= 10.5 && p.taxa != null && isFinite(p.taxa));
  }
  const diVivoOk = () => diVivoPoints('t').length >= 4;
  function diPoints(c) {
    if (!c || !c.v) return [];
    const d0 = new Date(c.d + 'T12:00:00');
    return c.v.map(([, dc, taxa]) => {
      const venc = new Date(d0.getTime() + dc * 86400000), y = dc / 365.25;
      return { nome: `DI ${MES3[venc.getMonth()]}/${venc.getFullYear()}`, taxa, venc, y };
    }).filter((p) => p.y > 0.05 && p.y <= 10.5 && isFinite(p.taxa));
  }
  async function loadCurve() {
    loadHistCurva();
    try {
      const j = await getJSON(`${PROXY}/tesouro`);
      if (!Array.isArray(j.titulos) || !j.titulos.length) throw new Error('vazio');
      curve = { t: j.titulos, ts: j.tsTaxas || j.ts || Date.now(), old: !!j.suspenso };
      // negociação suspensa no Tesouro: as taxas são as da última abertura (16/11/2026)
      curveErr = j.suspenso ? 'Negociação suspensa no Tesouro Direto: taxas da última abertura.' : '';
      if (j.suspenso) {
        // sem a última lista completa no servidor: usa a curva salva neste aparelho
        if (j.titulos.filter((t) => /prefixado|ipca\+/i.test(t.nome)).length < 2) {
          const snaps = allSnaps(), k = Object.keys(snaps).sort().pop();
          if (k) curve = { t: snaps[k].map(([nome, taxa, vencimento]) => ({ nome, taxa, vencimento })), ts: new Date(k + 'T12:00:00').getTime(), old: true };
        }
        return;
      }
      // guarda a curva do dia para comparar depois (até 60 dias)
      const snaps = loadSnaps();
      snaps[isoDay()] = j.titulos.filter((t) => /prefixado|ipca\+/i.test(t.nome) && !/renda\+|educa\+/i.test(t.nome)).map((t) => [t.nome, t.taxa, t.vencimento]);
      Object.keys(snaps).sort().slice(0, -60).forEach((k) => delete snaps[k]);
      try { localStorage.setItem(CURVE_KEY, JSON.stringify(snaps)); } catch (e) { /* cheio */ }
    } catch (e) {
      curveErr = 'Tesouro Direto indisponível agora.';
      const snaps = allSnaps(), k = Object.keys(snaps).sort().pop();
      if (!curve && k) { curve = { t: snaps[k].map(([nome, taxa, vencimento]) => ({ nome, taxa, vencimento })), ts: new Date(k + 'T12:00:00').getTime(), old: true }; }
    }
  }
  // o histórico oficial traz também títulos que não estão mais à venda: compara só os mesmos títulos da curva de hoje
  const mesmos = (cmp, pts) => { const f = cmp.filter((c) => pts.some((q) => +q.venc === +c.venc && /semestr/i.test(q.nome) === /semestr/i.test(c.nome))); return f.length >= 2 ? f : cmp; };
  const interp = (pts, y) => {
    if (pts.length < 2 || y < pts[0].y || y > pts[pts.length - 1].y) return null;
    for (let i = 1; i < pts.length; i++) if (pts[i].y >= y) { const a = pts[i - 1], b = pts[i]; return a.taxa + (b.taxa - a.taxa) * (y - a.y) / ((b.y - a.y) || 1); }
    return null;
  };
  function curveHTML() {
    if (curveKind === 'di') return curveHTMLdi();
    if (curveKind === 'dap') return curveHTMLdap();
    const snaps = allSnaps();
    const todos = Object.keys(snaps).filter((k) => k !== isoDay()).sort().reverse();
    const days = todos.slice(0, 10);
    // datas mais antigas: o dia guardado mais perto de 1, 3, 6 e 12 meses atrás
    const marcos = {};
    [[30, '1 mês'], [91, '3 meses'], [182, '6 meses'], [365, '1 ano']].forEach(([n, l]) => {
      const alvo = new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
      const k = todos.find((d) => d <= alvo);
      if (k && !days.includes(k) && !marcos[k] && (Date.parse(alvo) - Date.parse(k)) < 10 * 86400000) { days.push(k); marcos[k] = l; }
    });
    if (curveCmp && !days.includes(curveCmp)) curveCmp = null;
    if (curveCmp === null && days.length) {
      // padrão: o dia guardado mais perto de 1 semana atrás
      const alvo = Date.now() - 7 * 86400000;
      curveCmp = days.reduce((m, k) => (Math.abs(new Date(k + 'T12:00:00') - alvo) < Math.abs(new Date(m + 'T12:00:00') - alvo) ? k : m), days[0]);
    }
    const pts = curve ? curvePoints(curve.t, curveKind) : [];
    const cmp = curveCmp && snaps[curveCmp] ? mesmos(curvePoints(snaps[curveCmp], curveKind), pts) : [];
    const s2 = interp(pts, 2), s5 = interp(pts, 5);
    const slope = s2 != null && s5 != null ? Math.round((s5 - s2) * 100) : null;
    const c2 = interp(cmp, 2), c5 = interp(cmp, 5);
    const dSlope = slope != null && c2 != null && c5 != null ? slope - Math.round((c5 - c2) * 100) : null;
    const fmtDay = (k) => (marcos[k] ? `${k.split('-').reverse().join('/').replace(/\/(\d{2})(\d{2})$/, '/$2')} (${marcos[k]})` : k.split('-').reverse().slice(0, 2).join('/'));
    return `
      <div class="ms-head"><h3>Curva de juros</h3><span class="sp"></span>${segHTML()}</div>
      <div class="ms-curve-sub">
        <span>${slope != null ? `Inclinação 2a–5a: <b>${slope > 0 ? '+' : ''}${slope} bps</b>${dSlope != null ? ` · <span class="${cls(dSlope)}">${dSlope > 0 ? '+' : ''}${dSlope} bps</span> desde ${fmtDay(curveCmp)}` : ''}` : (pts.length ? 'Inclinação 2a–5a: —' : '')}</span>
        <span class="sp"></span>
        <label>Comparar com <select class="ms-cmp" ${days.length ? '' : 'disabled'}>${days.length ? `<option value="">Sem comparação</option>${days.map((k) => `<option value="${k}" ${k === curveCmp ? 'selected' : ''}>${fmtDay(k)}</option>`).join('')}` : '<option>sem histórico ainda</option>'}</select></label>
      </div>
      <div class="ms-curve" data-n="${pts.length}">${pts.length >= 2 ? '' : `<div class="ms-empty">${curve ? 'Sem títulos desse tipo no arquivo do Tesouro.' : (curveErr || 'Carregando curva…')}</div>`}</div>
      <div class="ms-foot">${curve ? `Taxas de compra do Tesouro Direto${curve.old ? `, salvas em ${new Date(curve.ts).toLocaleDateString('pt-BR')} (${curveErr ? 'negociação suspensa no Tesouro agora' : 'fonte fora do ar agora'})` : `, ${new Date(curve.ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`}.` : ''}${histCurva ? ' Curvas anteriores: Tesouro Transparente.' : days.length ? '' : ' A comparação aparece a partir do segundo dia de uso, com as curvas que o painel guarda.'}</div>`;
  }
  const segHTML = () => `<div class="ms-seg" role="group" aria-label="Tipo de curva">
          <button type="button" data-curve="di" class="${curveKind === 'di' ? 'on' : ''}" title="Curva DI x pré da B3 (DI futuro)">DI</button>
          <button type="button" data-curve="dap" class="${curveKind === 'dap' ? 'on' : ''}" title="Juro real da B3 (DAP, cupom de IPCA)">Real</button>
          <button type="button" data-curve="pre" class="${curveKind === 'pre' ? 'on' : ''}" title="Tesouro Prefixado">Pré</button>
          <button type="button" data-curve="ipca" class="${curveKind === 'ipca' ? 'on' : ''}" title="Tesouro IPCA+ (juro real)">IPCA+</button>
        </div>`;
  // curva de comparação do DI: 'ajuste' = ajuste do pregão anterior (ao vivo); as outras vêm da curva da noite (curva.json)
  const diCmpPoints = () => (diCmp === 'ajuste' ? (diVivoOk() ? diVivoPoints('aj') : []) : diCmp && diCurvas?.[diCmp] ? diPoints(diCurvas[diCmp]) : []);
  const diHojePoints = () => (diVivoOk() ? diVivoPoints('t') : diPoints(diCurvas?.hoje));
  const diCmpData = () => (diCmp === 'ajuste' ? 'o ajuste' : diCurvas?.[diCmp] ? diCurvas[diCmp].d.split('-').reverse().slice(0, 2).join('/') : '');
  // lista dos vencimentos de janeiro (os mais negociados), como nas telas de DI: taxa e variação desde o ajuste anterior
  // 02/12/2026 (Dante): nas Mesas 1 e 2 os contratos vêm como na Mesa 3: recolhidos numa linha que abre e fecha
  // (lembrada neste navegador, a mesma escolha nas duas), só 5 vencimentos e variação em bps.
  function contratosCurtos(rotulo, L) {
    let aberto = false; try { aberto = localStorage.getItem('mm_m2_contratos') === '1'; } catch (e) { /* sem acesso */ }
    const linhas = aberto ? L.map(({ nome, sub, t, a }) => {
      const v = t != null && a != null ? Math.round((t - a) * 100) : null;
      return `<tr><td class="nm"><b>${esc(nome)}</b><small>${esc(sub)}</small></td><td class="px">${t != null ? nf(t, 3) : '<span title="Sem negócios suficientes hoje">—</span>'}</td><td class="ch ${cls(v)}">${v != null ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}` : '—'}</td></tr>`;
    }).join('') : '';
    return `<button type="button" class="ms-ctg" data-ms-ct aria-expanded="${aberto}">${esc(rotulo)} ${aberto ? '▾' : '▸'}</button>`
      + (aberto ? `<div class="ms-dilw ms-dilc"><table class="ms-dil"><thead><tr><th>Contrato</th><th>Taxa</th><th title="Diferença para o ajuste do pregão anterior, em pontos-base (0,01 ponto percentual)">Var. (bps)</th></tr></thead><tbody>${linhas}</tbody></table></div>` : '');
  }
  function diListaHTML() {
    if (!diVivoOk()) return '';
    const hoje = new Date().getFullYear();
    const L = diVivo.c.filter((c) => /^DI1F\d\d$/.test(c.s) && +c.venc.slice(0, 4) <= hoje + 10);
    if (!L.length) return '';
    const anos = [1, 3, 5, 7, 10].map((k) => hoje + k);
    const C5 = anos.map((y) => L.find((c) => +c.venc.slice(0, 4) === y)).filter(Boolean);
    return contratosCurtos('Contratos DI', (C5.length ? C5 : L.slice(0, 5)).map((c) => ({ nome: c.s, sub: 'DI jan/' + c.venc.slice(0, 4), t: diTx(c), a: ajAnt(c) })));
  }
  function curveHTMLdi() {
    loadDI(); loadDIvivo();
    const C = diCurvas || {}, vivo = diVivoOk();
    const pts = diHojePoints(), cmp = diCmpPoints();
    const s2 = interp(pts, 2), s5 = interp(pts, 5), c2 = interp(cmp, 2), c5 = interp(cmp, 5);
    const slope = s2 != null && s5 != null ? Math.round((s5 - s2) * 100) : null;
    const dSlope = slope != null && c2 != null && c5 != null ? slope - Math.round((c5 - c2) * 100) : null;
    const dd = (k) => (C[k] ? C[k].d.split('-').reverse().slice(0, 2).join('/') : '');
    const opts = [...(vivo ? [['ajuste', 'ajuste do pregão anterior']] : []), ...DI_CMP.filter(([k]) => C[k] && !(vivo && k === 'ontem'))];
    if (diCmp && !(diCmp === 'ajuste' && !diVivo) && !opts.some(([k]) => k === diCmp)) diCmp = opts.length ? opts[0][0] : '';
    const hora = vivo && diVivo.b3 ? diVivo.b3.slice(11, 16) : '';
    const negociou = vivo && diVivo.c.some((c) => diTx(c) != null);
    return `
      <div class="ms-head"><h3>Curva de juros</h3><span class="sp"></span>${segHTML()}</div>
      <div class="ms-curve-sub">
        <span>${slope != null ? `Inclinação 2a–5a: <b>${slope > 0 ? '+' : ''}${slope} bps</b>${dSlope != null ? ` · <span class="${cls(dSlope)}">${dSlope > 0 ? '+' : ''}${dSlope} bps</span> desde ${diCmpData()}` : ''}` : (pts.length ? 'Inclinação 2a–5a: —' : '')}</span>
        <span class="sp"></span>
        <label>Comparar com <select class="ms-cmp" ${opts.length ? '' : 'disabled'}>${opts.length ? `<option value="">Sem comparação</option>${opts.map(([k, l]) => `<option value="${k}" ${k === diCmp ? 'selected' : ''}>${k === 'ajuste' ? l : `${dd(k)} (${l})`}</option>`).join('')}` : '<option>—</option>'}</select></label>
      </div>
      <div class="ms-curve" data-n="${pts.length}">${pts.length >= 2 ? '' : `<div class="ms-empty">${diTentou && !diCurvas ? 'Curva DI indisponível agora.' : 'Carregando curva…'}</div>`}</div>
      ${diListaHTML()}
      ${vivo ? `<div class="ms-foot">DI futuro, ${negociou ? rotuloNegocios(diVivo && diVivo.b3) : 'sem negócios ainda hoje: taxas do ajuste do pregão anterior'}.</div>` : ''}
      ${!vivo && C.hoje ? `<div class="ms-foot">Curva DI x pré da B3 (DI futuro), fechamento de ${C.hoje.d.split('-').reverse().join('/')}; atualiza à noite. Fonte: B3, Taxas de Swap.</div>` : ''}`;  // 04/11/2026 (Severino): nota curta
  }
  function drawCurve() {
    const box = root.querySelector('.ms-curve');
    const di = curveKind === 'di', dap = curveKind === 'dap';
    if (!box || (!di && !dap && !curve)) return;
    const pts = dap ? dapPoints('t') : di ? diHojePoints() : curvePoints(curve.t, curveKind);
    if (pts.length < 2) return;
    const snaps = di || dap ? null : allSnaps();
    const cmpKey = di ? diCmp : curveCmp;
    const cmp = dap ? (dapCmp ? dapPoints('aj') : []) : di ? diCmpPoints() : (curveCmp && snaps[curveCmp] ? mesmos(curvePoints(snaps[curveCmp], curveKind), pts) : []);
    const pontos = !di || diVivoOk();
    const vivo = dap || (di && diVivoOk()); // a curva da noite tem ~225 vértices: sem bolinhas
    // 02/12/2026: na Mesa 2 com os contratos abertos, a curva encolhe para caber na caixa (antes a caixa rolava e o
    // título, as abas e o "Comparar com" sumiam por cima)
    const apertada = !!(box.closest('.m2-c-juros, .ms-janelas') && box.parentElement?.querySelector('.ms-dilc')); // Mesa 1 montada (altura fixa) também
    const W = Math.max(260, box.clientWidth), H = apertada ? Math.max(110, Math.min(220, box.clientHeight - 4)) : 220, L = 44, R = 12, T = 12, B = 24;
    const all = [...pts, ...cmp];
    let y0 = Math.min(...all.map((p) => p.taxa)), y1 = Math.max(...all.map((p) => p.taxa));
    const pad = Math.max(0.1, (y1 - y0) * 0.12); y0 -= pad; y1 += pad;
    const xMax = Math.max(...all.map((p) => p.y));
    const PX = (y) => L + (y / xMax) * (W - L - R), Y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
    const path = (ps) => ps.map((p, i) => `${i ? 'L' : 'M'}${PX(p.y).toFixed(1)},${Y(p.taxa).toFixed(1)}`).join('');
    const ticks = 5, yt = [...Array(ticks)].map((_, i) => y0 + (y1 - y0) * i / (ticks - 1));
    const years = [...new Set(pts.map((p) => p.venc.getFullYear()))];
    const step = Math.ceil(years.length / Math.max(2, Math.floor((W - L) / 56)));
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Curva de juros ${{ pre: 'prefixada', ipca: 'IPCA+', di: 'DI', dap: 'juro real' }[curveKind] || ''}">
      ${yt.map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="g"/><text x="${L - 6}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end" class="ax">${nf(v, 2)}</text>`).join('')}
      ${years.filter((_, i) => i % step === 0).map((yr) => { const p = pts.find((q) => q.venc.getFullYear() === yr); return `<text x="${PX(p.y).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="ax">${yr}</text>`; }).join('')}
      ${cmp.length >= 2 ? `<path d="${path(cmp)}" class="cmp"/>` : ''}
      <path d="${path(pts)}" class="ln"/>
      ${!pontos ? '' : pts.map((p, i) => `<circle cx="${PX(p.y).toFixed(1)}" cy="${Y(p.taxa).toFixed(1)}" r="3" class="pt" data-i="${i}"/>`).join('')}
      <line class="hv" x1="0" x2="0" y1="${T}" y2="${H - B}" style="display:none"/>
    </svg><div class="ms-tip" hidden></div>`;
    const svg = box.querySelector('svg'), tip = box.querySelector('.ms-tip'), hv = box.querySelector('.hv');
    const show = (ev) => {
      const r = svg.getBoundingClientRect(), x = (ev.clientX - r.left) * (W / r.width);
      let best = pts[0], bd = Infinity;
      pts.forEach((p) => { const d = Math.abs(PX(p.y) - x); if (d < bd) { bd = d; best = p; } });
      const cx = PX(best.y);
      hv.setAttribute('x1', cx); hv.setAttribute('x2', cx); hv.style.display = '';
      svg.querySelectorAll('.pt').forEach((c) => c.classList.toggle('on', +c.dataset.i === pts.indexOf(best)));
      const old = cmp.length ? interp(cmp, best.y) : null;
      const bp = old != null ? Math.round((best.taxa - old) * 100) : null;
      tip.hidden = false;
      const desde = dap ? 'o ajuste' : di ? diCmpData() : cmpKey.split('-').reverse().slice(0, Date.now() - Date.parse(cmpKey) > 300 * 86400000 ? 3 : 2).join('/');
      tip.innerHTML = `<b>${esc(best.nome)}</b><span>${nf(best.taxa, vivo ? 3 : 2)}% ao ano${curveKind === 'ipca' || dap ? ' + IPCA' : ''}${vivo && !best.hoje ? ' (ajuste anterior)' : ''}</span>${bp != null ? `<span class="${cls(bp)}">${bp > 0 ? '+' : ''}${bp} bps desde ${desde}</span>` : ''}`;
      const left = (cx / W) * r.width;
      tip.style.left = `${Math.min(Math.max(left, 70), r.width - 70)}px`;
    };
    svg.addEventListener('pointermove', show);
    svg.addEventListener('pointerdown', show);
    svg.addEventListener('pointerleave', () => { tip.hidden = true; hv.style.display = 'none'; svg.querySelectorAll('.pt.on').forEach((c) => c.classList.remove('on')); });
  }

  /* ---------------- desenho ---------------- */
  const spark = (vals, up) => {
    if (!vals || vals.length < 2) return '';
    const w = 120, h = 30, mn = Math.min(...vals), mx = Math.max(...vals), r = mx - mn || 1;
    const p = vals.map((v, i) => `${(i / (vals.length - 1) * w).toFixed(1)},${(h - 2 - (v - mn) / r * (h - 4)).toFixed(1)}`).join(' ');
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${p}" fill="none" stroke="var(${up ? '--pos' : '--neg'})" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
  };
  const dec = (v, d) => (d != null ? d : Math.abs(v) >= 10000 ? 2 : Math.abs(v) < 10 ? 4 : 2);
  // Marca de cada linha nas duas Mesas (12/11/2026), no estilo dos terminais de mercado: bandeira redonda do país;
  // nos pares de moedas, as duas bandeiras sobrepostas (a primeira moeda na frente); nas commodities, um ícone próprio
  // por grupo (desenhado aqui, sem imagem). Bandeiras: flag-icons, licença MIT (bandeiras/LICENSE-flag-icons.txt),
  // em imagem de 32x32 para aparecer igual no Windows (lá a bandeira em emoji vira só letras).
  const PAISES = { AR: 'Argentina', AU: 'Austrália', BR: 'Brasil', CA: 'Canadá', CH: 'Suíça', CL: 'Chile', CN: 'China', CO: 'Colômbia', DE: 'Alemanha', ES: 'Espanha',
    EU: 'Zona do euro', FR: 'França', HK: 'Hong Kong', IN: 'Índia', IT: 'Itália', JP: 'Japão', KR: 'Coreia do Sul', MX: 'México', NL: 'Holanda', SE: 'Suécia',
    SG: 'Singapura', TR: 'Turquia', TW: 'Taiwan', UK: 'Reino Unido', US: 'Estados Unidos', ZA: 'África do Sul' };
  const MOEDAS = { USD: ['us', 'Dólar americano'], EUR: ['eu', 'Euro'], JPY: ['jp', 'Iene'], GBP: ['gb', 'Libra esterlina'], CAD: ['ca', 'Dólar canadense'],
    SEK: ['se', 'Coroa sueca'], CHF: ['ch', 'Franco suíço'], BRL: ['br', 'Real'], MXN: ['mx', 'Peso mexicano'], CLP: ['cl', 'Peso chileno'], COP: ['co', 'Peso colombiano'],
    ARS: ['ar', 'Peso argentino'], CNY: ['cn', 'Yuan'], INR: ['in', 'Rupia indiana'], ZAR: ['za', 'Rand sul-africano'], TRY: ['tr', 'Lira turca'], AUD: ['au', 'Dólar australiano'] };
  // ícones das commodities: círculo colorido com o desenho em branco (viewBox 16x16)
  const G = {
    gota: '<path d="M8 3.3c2 2.7 3.1 4.4 3.1 5.9a3.1 3.1 0 0 1-6.2 0C4.9 7.7 6 6 8 3.3z"/>',
    chama: '<path d="M8.6 2.9C9 5 11.3 6 11.3 9a3.3 3.3 0 0 1-6.6 0c0-1.6.8-2.6 1.5-3.3-.1 1.2.4 2 1.1 2.3C6.9 6 7.6 4.3 8.6 2.9z"/><path d="M8 12.3a1.5 1.5 0 0 1-1.5-1.5c0-.9.6-1.4 1-2 .1.6.4.9.8 1 .2-.5.3-1 .2-1.5.7.6 1 1.4 1 2.5A1.5 1.5 0 0 1 8 12.3z" fill="var(--mk-bg)"/>',
    barras: '<path d="M3.4 11.6l.8-2.1h3l.8 2.1zM8 11.6l.8-2.1h3l.8 2.1zM5.7 8.7l.8-2.1h3l.8 2.1z"/>',
    lingote: '<path d="M3.7 10.9l1.4-3.6h5.8l1.4 3.6z"/>',
    pedra: '<path d="M3.9 11.1l1.2-3.8 2.8-2.4 3.1 1 1.6 2.7-.7 2.5z"/><path d="M7.9 4.9l.6 3.3 3.8.5" fill="none" stroke="var(--mk-bg)" stroke-width=".6" opacity=".55"/>',
    grao: '<path d="M8 3.4c2.1 1.7 2.8 4.8 0 9.2-2.8-4.4-2.1-7.5 0-9.2z"/>',
    cafe: '<ellipse cx="8" cy="8" rx="3.1" ry="4.4" transform="rotate(32 8 8)"/><path d="M6.9 4.6c1.6 1.9.6 4.9 2.2 6.9" fill="none" stroke="var(--mk-bg)" stroke-width="1"/>',
    cubo: '<path d="M4.8 6.3L8 4.6l3.2 1.7v3.6L8 11.6 4.8 9.9z"/><path d="M4.8 6.3 8 8l3.2-1.7M8 8v3.6" fill="none" stroke="var(--mk-bg)" stroke-width=".8"/>',
  };
  const ic = (g, cor) => `<svg viewBox="0 0 16 16" style="--mk-bg:${cor}"><circle cx="8" cy="8" r="8" fill="${cor}"/><g fill="#fff">${G[g]}</g></svg>`;
  const ICONES = {
    __dce: ic('pedra', '#8a3b1e'), 'TIO=F': ic('pedra', '#8a3b1e'),
    'BZ=F': ic('gota', '#334155'), 'CL=F': ic('gota', '#334155'), 'NG=F': ic('chama', '#2563eb'),
    'GC=F': ic('barras', '#c9930a'), __xau: ic('barras', '#c9930a'), 'SI=F': ic('barras', '#8b95a5'), __xag: ic('barras', '#8b95a5'),
    __xpt: ic('barras', '#64748b'), __xpd: ic('barras', '#7c8aa0'), 'HG=F': ic('lingote', '#b45f2a'),
    'ZS=F': ic('grao', '#5f8f1f'), 'ZC=F': ic('grao', '#c89b18'), 'KC=F': ic('cafe', '#6f4e37'), 'SB=F': ic('cubo', '#0e8ac4'),
  };
  const bandeira = (c) => `<img src="bandeiras/${c}.webp" width="16" height="16" alt="" decoding="async">`;
  function marca(s, n, cc, tid) {
    if (ICONES[s]) return `<span class="ms-mk" aria-hidden="true">${ICONES[s]}</span>`;
    const par = /^([A-Z]{3})\/([A-Z]{3})$/.exec(n);
    if (par && MOEDAS[par[1]] && MOEDAS[par[2]]) {
      const t = MOEDAS[par[1]][1] + ' / ' + MOEDAS[par[2]][1];
      return `<span class="ms-mk ms-par" role="img" aria-label="${t}" title="${t}">${bandeira(MOEDAS[par[2]][0])}${bandeira(MOEDAS[par[1]][0])}</span>`;
    }
    if (tid !== 'co' && PAISES[cc]) return `<span class="ms-mk" role="img" aria-label="${PAISES[cc]}" title="${PAISES[cc]}">${bandeira(cc === 'UK' ? 'gb' : cc.toLowerCase())}</span>`;
    return `<span class="cc">${esc(cc)}</span>`;
  }
  function rowHTML([s, n, cc, d], tid) {
    let q = s === '__cds' ? X.cds : s === '__dce' ? (X.dce ? { ...X.dce, live: true } : null) : Q[s];
    const fq = forexStream?.covers(s) ? forexStream.quote(s) : null;
    if (fq) {
      q = { ...(q || {}), v: fq.value, ...(fq.change != null && isFinite(fq.change) ? { c: fq.change } : {}), ts: fq.ts, live: true, stream: true };
    }
    if (s === 'TIO=F' && X.min && (X.min.live || !(q && q.live))) {
      // a linha de cima já mostra Dalian em dólar; esta é a de Singapura. Se a fonte de Singapura cair e sobrar só
      // Dalian em yuan, a linha avisa no nome (antes de 12/11/2026 a tabela tinha uma linha só de minério)
      q = X.min;
      n = X.min.mercado === 'DCE' ? 'Minério de ferro (Dalian, ¥/t)' : 'Minério (Singapura, US$/t)';
      cc = X.min.mercado === 'DCE' ? 'CN' : 'SG';
    }
    const has = q && q.v != null && isFinite(q.v);
    const stale = has && !q.live;
    const fonte = fq ? '' : q?.b3 ? ' · fonte: B3, atraso de cerca de 15 min' : '';
    const tag = s === '__cds' ? '' : s === '__dce' ? ' title="Bolsa de Dalian (China), contrato principal, convertido para US$ por tonelada. A variação é a do contrato, em yuan."' : s.startsWith('__x') ? ` title="${esc(n)} · ao vivo · variação desde 00h GMT"` : ` data-sym="${esc(s)}" data-tb="${tid}" role="button" tabindex="0" title="Abrir o gráfico de ${esc(n)}${fonte}"`;
    const fora = cfdFora(s, fq);
    return `<tr class="${stale ? 'old' : ''}${fq && fq.source !== 'Yahoo' ? ' ms-fx-live' : ''}${fora ? ' ms-cfd-off' : ''}"${s.startsWith('__x') ? ` data-x="${s}"` : ''}${fora ? tag.replace(/ title="[^"]*"/, ` title="${esc(window.MMDicaCfd)}"`) : tag}>
      <td class="nm">${marca(s, n, cc, tid)}${esc(n)}</td>
      <td class="px">${has ? nf(q.v, dec(q.v, d)) : '—'}</td>
      <td class="ch ${cls(has ? q.c : null)}">${has ? pct(q.c) : '—'}</td>
      <td class="tm">${has ? (stale ? '<i title="Valor salvo; a fonte não respondeu agora">salvo</i>' : hhmm(q.ts)) : ''}</td>
    </tr>`;
  }
  function futB3HTML() {
    const L = futB3 ? futB3.f : [];
    const hora = futB3 && futB3.b3 ? futB3.b3.slice(11, 16) : '';
    return `<section class="ms-box ms-tb ms-fb3" data-tb="b3">
      <div class="ms-head"><h3>Futuros B3</h3><span class="sp"></span><span class="ms-hsub" title="Site de cotações da B3, atraso de cerca de 15 minutos">${hora ? (/últimos negócios/.test(rotuloNegocios(futB3.b3)) ? `B3 às ${hora}` : rotuloNegocios(futB3.b3).replace('taxas de fechamento do pregão', 'fechamento')) : ''}</span></div>
      ${L.length ? `<table><tbody>${L.map((x) => {
        // variação contra a referência do pregão (meio dos limites da B3); sem ela, contra o ajuste anterior
        const base = x.ref || x.aj, v = x.t != null ? x.t : x.aj, c = x.t != null && base ? (x.t / base - 1) * 100 : null;
        return `<tr title="${esc(x.nome)} · contrato ${esc(x.s)}${x.t == null ? ' · sem negócio hoje, valor do ajuste anterior' : ''} · fonte: B3, atraso de cerca de 15 min" class="${x.t == null ? 'old' : ''}">
          <td class="nm">${esc(x.nome)}<small>${esc(x.s)}</small></td>
          <td class="px">${v != null ? nf(v, x.d) : '—'}</td>
          <td class="ch ${cls(c)}">${c != null ? pct(c) : x.t == null ? '<i class="aj-ant">ajuste</i>' : '—'}</td>
          <td class="tm"></td>
        </tr>`;
      }).join('')}</tbody></table>` : `<div class="ms-empty">${futB3 === null ? 'Carregando futuros da B3…' : 'Futuros da B3 indisponíveis agora.'}</div>`}
    </section>`;
  }
  const tableHTML = (t) => `<section class="ms-box ms-tb" data-tb="${t.id}">
      <div class="ms-head"><h3>${esc(t.t)}</h3>${t.vis && t.rows.length > t.vis ? `<span class="sp"></span><span class="ms-hsub ms-mais">role para ver mais ${t.rows.length - t.vis}</span>` : ''}</div>
      ${t.vis ? `<div class="ms-tw" data-vis="${t.vis}">` : ''}<table><tbody>${t.rows.map((r) => rowHTML(r, t.id)).join('')}</tbody></table>${t.vis ? '</div>' : ''}
    </section>`;
  function cardHTML(c) {
    if (c.s === '__evento') {
      const e = proximoEvento();
      if (!e) return `<div class="ms-card ms-ev" role="button" tabindex="0" data-ms-ev title="Abrir o calendário econômico"><div class="ms-ct"><span>${nomeCard(c)}</span></div><div class="ms-cv ms-ev-cd">—</div><div class="ms-jn">Carregando a agenda…</div></div>`;
      const [pf, pn] = EV_PAIS[e.country], imp = e.impact === 'High' ? 3 : 2;
      const quando = new Date(e.t).toLocaleString('pt-BR', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
      return `<div class="ms-card ms-ev" role="button" tabindex="0" data-ms-ev title="${esc(pn + ': ' + e.title)} · clique para abrir o calendário">
        <div class="ms-ct"><span>${nomeCard(c)}</span><em class="ms-ev-imp" aria-label="Impacto ${imp === 3 ? 'alto' : 'médio'}">${'<i></i>'.repeat(imp)}${'<i class="off"></i>'.repeat(3 - imp)}</em></div>
        <div class="ms-cv ms-ev-cd" data-ms-cd="${e.t}">${evRelogio(e.t - Date.now())}</div>
        <div class="ms-ev-t"><img src="bandeiras/${pf}.webp" width="13" height="13" alt="">${esc(e.title)}</div>
        <div class="ms-jn">${esc(quando)}${e.forecast ? ` · prev. ${esc(e.forecast)}` : ''}${e.previous ? ` · ant. ${esc(e.previous)}` : ''}</div>
      </div>`;
    }
    if (c.s === '__juros') {
      const f = X.fed, s = X.selic;
      const today = isoDay();
      const nextF = FOMC.find((d) => d >= today), nextC = (typeof COPOM_DECISIONS !== 'undefined' ? COPOM_DECISIONS : []).find((d) => d >= today);
      const dm = (d) => d ? d.split('-').reverse().slice(0, 2).join('/') : '—';
      return `<div class="ms-card ms-jur">
        <div class="ms-ct"><span>${nomeCard(c)}</span></div>
        <div class="ms-jr"><em>Fed</em><b>${f ? `${nf(f.lo, 2)}–${nf(f.up, 2)}%` : '—'}</b></div>
        <div class="ms-jr"><em>Selic</em><b>${s ? `${nf(s.v, 2)}%` : '—'}</b></div>
        <div class="ms-jn" title="Próximas decisões de juros: Fed (FOMC) e Copom">FOMC ${dm(nextF)} · Copom ${dm(nextC)}</div>
      </div>`;
    }
    if (c.s === '__dce') {
      const m = X.dce, has = !!m;
      const dica = 'Bolsa de Dalian (China), contrato principal do minério de ferro, convertido para US$ por tonelada' + (has && m.cny != null && m.cambio != null ? ` (¥ ${nf(m.cny, 1)} a ${nf(m.cambio, 4)} yuan por dólar)` : '') + '. A variação é a do contrato, em yuan.';
      return `<div class="ms-card ms-dce ${has ? cls(m.c) : ''}" title="${esc(dica)}">
        <div class="ms-ct"><span>${nomeCard(c)}</span><em class="${cls(has ? m.c : null)}">${has && m.c != null ? pct(m.c) : '—'}</em></div>
        <div class="ms-cv">${has ? esc(c.pre) + nf(m.v, c.d) : '—'}</div>
        <div class="ms-jn">${has && m.cny != null ? `¥ ${nf(m.cny, 1)} por tonelada` : 'por tonelada'}${has ? ' · ' + hhmm(m.ts) : ''}</div>
      </div>`;
    }
    let q = Q[c.s];
    const fq = forexStream?.covers(c.s) ? forexStream.quote(c.s) : null;
    if (fq && fq.source !== 'Yahoo') q = { ...(q || {}), v: fq.value, ...(fq.change != null && isFinite(fq.change) ? { c: fq.change } : {}), live: true };
    const has = q && q.v != null && isFinite(q.v);
    return `<div class="ms-card ${has ? cls(q.c) : ''} ${has && !q.live ? 'old' : ''}" data-sym="${esc(c.s)}" data-name="${esc(c.n)}" role="button" tabindex="0" title="Abrir o gráfico de ${esc(c.n)}">
      <div class="ms-ct"><span>${nomeCard(c)}</span><em class="${cls(has ? q.c : null)}">${has ? pct(q.c) : '—'}</em></div>
      <div class="ms-cv">${has ? esc(c.pre) + nf(q.v, c.d) : '—'}</div>
      <div class="ms-cs">${has ? spark(q.sp, q.c >= 0) : ''}</div>
    </div>`;
  }
  function cryptoView(s) {
    const q=cryptoStream?.quote(s);
    return q?{v:q.value,c:q.change,ts:q.ts,live:true,stream:true}:Q[s];
  }
  function cryptoPrice(q) { return q&&q.v!=null&&isFinite(q.v)?(q.stream?'USDT ':'US$ ')+nf(q.v,q.v<2?4:2):'—'; }
  function cryptoTitle(s,n,q) {
    return q?.stream?'Binance · '+s.replace('-USD','/USDT')+' · variação das últimas 24h. Clique para histórico diário em USD (Yahoo Finance).':'Abrir o gráfico de '+n+(cryptoEnabled?' · Yahoo Finance · USD · atualização periódica':'');
  }
  function cryptoHTML() {
    return CRYPTO.map(([s,n])=>{
      const q=cryptoView(s),has=q&&q.v!=null&&isFinite(q.v);
      return '<button type="button" class="ms-cr '+(has&&!q.live?'old':'')+'" data-sym="'+esc(s)+'" data-name="'+esc(n)+'" title="'+esc(cryptoTitle(s,n,q))+'"><span>'+esc(n)+'</span><b>'+cryptoPrice(q)+'</b><em class="'+cls(has?q.c:null)+'">'+(has?pct(q.c):'')+'</em></button>';
    }).join('');
  }
  // Bitcoin em reais = Bitcoin em dólar (ao vivo) × dólar em reais (ao vivo quando há, senão o último do Yahoo).
  // O Yahoo não devolve BTC-BRL (12/11/2026: a linha ficava em "—"). A variação junta as duas: a do Bitcoin (24h)
  // e a do dólar no dia.
  function btcReais() {
    const b = cryptoView('BTC-USD'), fq = forexStream?.covers('BRL=X') ? forexStream.quote('BRL=X') : null;
    const d = fq && isFinite(fq.value) ? { v: fq.value, c: fq.change != null && isFinite(fq.change) ? fq.change : Q['BRL=X']?.c, ts: fq.ts, live: true } : Q['BRL=X'];
    if (!b || !d || !isFinite(b.v) || !isFinite(d.v)) return null;
    const c = isFinite(b.c) && isFinite(d.c) ? ((1 + b.c / 100) * (1 + d.c / 100) - 1) * 100 : null;
    return { v: b.v * d.v, c, ts: Math.max(b.ts || 0, d.ts || 0) || null, live: !!(b.live && d.live) };
  }
  function criptoLinha([s, n, l, cor]) {
    const q = s === 'BTC-BRL' ? btcReais() : cryptoView(s), has = q && q.v != null && isFinite(q.v);
    const ic = `<span class="ms-mk" aria-hidden="true"><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="8" fill="${cor}"/><text x="8" y="${l.length > 1 ? 10.9 : 11.6}" text-anchor="middle" font-size="${l.length > 1 ? 6.6 : 9.6}" font-weight="700" fill="#fff" font-family="Arial, sans-serif">${l}</text></svg></span>`;
    const tit = s === 'BTC-BRL' ? 'Bitcoin em reais, calculado: Bitcoin em dólar × dólar em reais. A variação junta a do Bitcoin (24h) e a do dólar no dia.' : cryptoTitle(s, n, q);
    return `<tr data-sym="${esc(s)}" data-name="${esc(n)}" data-cr="${esc(s)}" data-fonte="${q?.stream ? 'binance' : 'yahoo'}" class="${has && !q.live ? 'old' : ''}" title="${esc(tit)}">
      <td class="nm">${ic}${esc(n)}</td>
      <td class="px">${has ? (s === 'BTC-BRL' ? 'R$ ' : '') + nf(q.v, q.v < 2 ? 4 : 2) : '—'}</td>
      <td class="ch ${cls(has ? q.c : null)}">${has ? pct(q.c) : '—'}</td>
      <td class="tm">${has ? hhmm(q.ts) : ''}</td>
    </tr>`;
  }
  function criptoTbHTML() {
    return `<section class="ms-box ms-tb" data-tb="cr"><div class="ms-head"><h3>Cripto</h3><span class="sp"></span><span class="ms-hsub${cryptoEnabled ? ' ms-live-status' : ''}" title="Variação das últimas 24 horas. Cotações em dólar; a Binance cota em USDT, que acompanha o dólar.">em US$ · 24h</span></div>
      <table><tbody>${CRIPTO_TB.map(criptoLinha).join('')}</tbody></table></section>`;
  }
  function paintCrypto(event) {
    if(!cryptoEnabled)return;
    // tabela Cripto da Mesa 2: troca só a linha que mudou (sem redesenhar a Mesa)
    for (const def of CRIPTO_TB) {
      const brl = def[0] === 'BTC-BRL';
      if (event?.type === 'quote' && event.symbol !== (brl ? 'BTC-USD' : def[0])) continue;
      const tr = root.querySelector(`tr[data-cr="${CSS.escape(def[0])}"]`); if (!tr) continue;
      const q = brl ? btcReais() : cryptoView(def[0]), has = q && q.v != null && isFinite(q.v); if (!has) continue;
      const px = tr.querySelector('.px'), ch = tr.querySelector('.ch'), tm = tr.querySelector('.tm');
      px.textContent = (brl ? 'R$ ' : '') + nf(q.v, q.v < 2 ? 4 : 2); ch.textContent = pct(q.c); ch.className = 'ch ' + cls(q.c); tm.innerHTML = hhmm(q.ts);
      tr.classList.remove('old'); if (!brl) { tr.title = cryptoTitle(def[0], def[1], q); tr.dataset.fonte = q.stream ? 'binance' : 'yahoo'; }
      if (event?.type === 'quote' && event.quote.direction) { px.classList.remove('ms-tick-up', 'ms-tick-down'); void px.offsetWidth; px.classList.add(event.quote.direction > 0 ? 'ms-tick-up' : 'ms-tick-down'); }
    }
    for(const [s,n]of CRYPTO){
      if(event?.type==='quote'&&event.symbol!==s)continue;
      const node=[...root.querySelectorAll('.ms-cr')].find(el=>el.dataset.sym===s);if(!node)continue;
      const q=cryptoView(s),price=node.querySelector('b'),change=node.querySelector('em'),has=q&&q.v!=null&&isFinite(q.v);
      node.title=cryptoTitle(s,n,q);node.classList.toggle('old',!!has&&!q.live);
      price.textContent=cryptoPrice(q);change.textContent=has?pct(q.c):'';change.className=cls(has?q.c:null);
      if(event?.type==='quote'&&event.quote.direction){
        price.classList.remove('ms-tick-up','ms-tick-down');void price.offsetWidth;
        price.classList.add(event.quote.direction>0?'ms-tick-up':'ms-tick-down');
      }
    }
    const status=root.querySelector('.ms-live-status');if(status){
      const state=cryptoStream?.state(),count=state?.count||0;
      // fica no topo da tabela Cripto: curto, para caber ao lado do título
      status.textContent=count?'em US$ · 24h · ao vivo':state?.status==='reconnecting'?'em US$ · reconectando':state?.status==='connecting'||state?.status==='waiting'?'em US$ · conectando':'em US$ · a cada 2 min';
      status.classList.toggle('on',count>0);
    }
  }

  function paintForex(event) {
    if (!root || !forexEnabled) return;
    for (const tid of TABLES.map((t) => t.id)) {
      const table = root.querySelector(`.ms-tb[data-tb="${tid}"]`);
      const def = TABLES.find((t) => t.id === tid);
      if (!table || !def) continue;
      for (const [s, n, cc, d] of def.rows) {
        if (event?.type === 'quote' && event.symbol !== s) continue;
        if (!forexStream?.covers(s)) continue;
        const tr = table.querySelector(`tr[data-sym="${CSS.escape(s)}"]`) || table.querySelector(`tr[data-x="${s}"]`);
        const fq = tr && forexStream?.quote(s);
        if (!fq) continue;
        const pxEl = tr.querySelector('.px'), tmEl = tr.querySelector('.tm'), chEl = tr.querySelector('.ch');
        if (pxEl) pxEl.textContent = nf(fq.value, dec(fq.value, d));
        if (tmEl) tmEl.innerHTML = hhmm(fq.ts);
        if (chEl && fq.change != null && isFinite(fq.change)) { chEl.textContent = pct(fq.change); chEl.className = 'ch ' + cls(fq.change); }
        tr.classList.remove('old');
        tr.title = s.startsWith('__x') ? n + ' · ao vivo · variação desde 00h GMT' : 'Abrir o gráfico de ' + n;
        tr.classList.toggle('ms-fx-live', fq.source !== 'Yahoo');
        const fora = cfdFora(s, fq);
        tr.classList.toggle('ms-cfd-off', fora);
        if (fora) tr.title = window.MMDicaCfd;
        if (event?.type === 'quote' && event.quote?.direction) {
          tr.classList.remove('ms-tick-up', 'ms-tick-down');
          void tr.offsetWidth;
          tr.classList.add(event.quote.direction > 0 ? 'ms-tick-up' : 'ms-tick-down');
        }
      }
    }
    // cards de destaque (dólar, S&P futuro, Brent): mesmo preço da tabela
    for (const c of CARDS) {
      if (event?.type === 'quote' && event.symbol !== c.s) continue;
      const fq = forexStream?.covers(c.s) ? forexStream.quote(c.s) : null;
      const el = fq && fq.source !== 'Yahoo' && root.querySelector(`.ms-card[data-sym="${CSS.escape(c.s)}"]`);
      if (!el) continue;
      const v = el.querySelector('.ms-cv'), ch = el.querySelector('.ms-ct em');
      if (v) v.textContent = c.pre + nf(fq.value, c.d);
      if (ch && fq.change != null && isFinite(fq.change)) { ch.textContent = pct(fq.change); ch.className = cls(fq.change); }
      el.title = 'Abrir o gráfico de ' + c.n;
    }
  }

  // bolinha laranja (04/11/2026, Severino): preço de CFD com o mercado do ativo fechado (regra da aba Mercado)
  function cfdFora(s, fq) {
    if (!fq || fq.source !== 'Capital.com' || !window.MMDicaCfd) return false;
    try { return window.MMMercadoAberto?.(s) === false; } catch (e) { return false; }
  }

  // 28/12/2026 (Dante): prévia das notícias da Mesa 1 no formato TOP da Mesa 3 (hora, sigla da fonte, manchete).
  // ?noticias=top liga, ?noticias=antiga desliga
  let newsTop = false;
  try {
    const q = new URLSearchParams(location.search).get('noticias');
    if (q === 'top') localStorage.setItem('mm_m1_news_top', '1');
    if (q === 'antiga') localStorage.removeItem('mm_m1_news_top');
    newsTop = localStorage.getItem('mm_m1_news_top') === '1';
  } catch (e) { /* sem acesso */ }
  // a mesma prévia liga as linhas zebradas nas tabelas da Mesa 1, como na Mesa 3 (Dante, 28/12/2026)
  document.documentElement.classList.toggle('ms-grade', newsTop);
  const SIGLA_NEWS = { Reuters: 'RTRS', Bloomberg: 'BBG', 'Bloomberg Línea': 'BBG', CNBC: 'CNBC', 'Financial Juice': 'FJ', ForexLive: 'FXL', ZeroHedge: 'ZH', 'Zero Hedge': 'ZH',
    InfoMoney: 'INFO', Valor: 'VALOR', 'Valor Econômico': 'VALOR', 'Investing.com': 'INV', 'Investing.com BR': 'INV', 'Money Times': 'MT', Estadão: 'ESTD', Folha: 'FOLHA',
    'Folha de S.Paulo': 'FOLHA', G1: 'G1', Exame: 'EXAME', BitNotícias: 'BITN', Suno: 'SUNO', 'Wall Street Journal': 'WSJ', 'Financial Times': 'FT', 'The Economist': 'ECON',
    MarketWatch: 'MKTW', 'Yahoo Finance': 'YHOO', 'Agência Brasil': 'ABR', 'Banco Central': 'BCB', B3: 'B3', CVM: 'CVM' };
  const siglaNews = (f) => SIGLA_NEWS[f] || String(f || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]/g, '').slice(0, 5).toUpperCase() || '—';
  function newsHTML() {
    const list = (typeof newsAll !== 'undefined' && Array.isArray(newsAll) ? newsAll : []).filter((n) => n && n.titulo && n.data).slice().sort((a, b) => b.data - a.data).slice(0, newsTop ? 18 : 14);
    if (!list.length) return window.__newsErro ? '<div class="ms-empty">Notícias indisponíveis agora.</div>' : '<div class="ms-empty">Carregando notícias…</div>';
    if (newsTop) return `<ul class="ms-news ms-news-top">${list.map((n) => {
      const fonte = n.fonte === 'Google News' ? (n.veiculo || 'Google News') : n.fonte;
      const t = new Date(n.data);
      const hr = sameDay(t, new Date()) ? t.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : t.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      return `<li><a href="${esc(n.link || '#')}" target="_blank" rel="noopener" title="${esc(fonte || '')}"${n.id ? ` data-nid="${esc(n.id)}"` : ''}><span class="nt">${hr}</span><span class="ns">${esc(siglaNews(fonte))}</span><span class="nh">${esc(n.titulo)}</span></a></li>`;
    }).join('')}</ul>`;
    return `<ul class="ms-news">${list.map((n) => {
      const fonte = n.fonte === 'Google News' ? (n.veiculo || 'Google News') : n.fonte;
      const t = new Date(n.data), recent = Date.now() - n.data < 60 * 60 * 1000;
      return `<li><a href="${esc(n.link || '#')}" target="_blank" rel="noopener"${n.id ? ` data-nid="${esc(n.id)}"` : ''}><span class="tt">${esc(n.titulo)}</span><span class="src">${esc(fonte || '')}</span><span class="hr ${recent ? 'new' : ''}">${sameDay(t, new Date()) ? t.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : t.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</span></a></li>`;
    }).join('')}</ul>`;
  }

  // hora e Atualizar na linha da frase, no canto direito, como na aba Mercado (mercado-novo.js);
  // sem essa linha (celular), o cabeçalho .ms-bar aparece no lugar
  function carimbo() {
    const qb = document.querySelector('.qbanner');
    const ativo = panel.classList.contains('active');
    if (!qb || !qb.offsetParent) { root.classList.remove('ms-qb'); return; }
    let el = qb.querySelector('.qb-ms');
    if (!el) {
      el = document.createElement('span');
      el.className = 'qb-ms';
      el.innerHTML = '<span class="qb-mn-t"></span><button type="button" class="qb-mn-r" title="Atualizar cotações" aria-label="Atualizar cotações"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg></button>';
      el.querySelector('button').addEventListener('click', () => refresh(true));
      qb.appendChild(el);
    }
    el.hidden = !ativo;
    el.classList.toggle('busy', busy);
    const t = el.querySelector('.qb-mn-t');
    t.title = errMsg || '';
    t.textContent = errMsg ? 'Sem conexão' : lastTs ? `Atualizado às ${new Date(lastTs).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}` : busy ? 'Carregando…' : 'Últimos valores salvos';
    t.classList.toggle('err', !!errMsg);
    root.classList.add('ms-qb');
  }

  // Estado independente da organização da Mesa; recolher não oculta no desktop.
  const foldKey = 'mm_mesa_folds_v1';
  let folds = {};
  try { const v = JSON.parse(localStorage.getItem(foldKey) || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) folds = v; } catch {}
  function mobileGroups() {
    root.querySelectorAll('.ms-box').forEach((section, index) => {
      const head = section.querySelector('.ms-head'), title = head?.querySelector('h3');
      if (!head || !title || section.querySelector(':scope > .ms-fold-body')) return;
      const key = section.dataset.tb || (section.classList.contains('ms-curvebox') ? 'curve' : 'news');
      const content = document.createElement('div'); content.className = 'ms-fold-body'; content.id = 'ms-fold-' + key;
      // a barra e o canto do modo Montar mesa (mesa-janelas.js) ficam fora do conteúdo recolhível
      [...section.children].filter(n => n !== head && !n.classList.contains('mj-barra') && !n.classList.contains('mj-canto')).forEach(n => content.append(n)); section.append(content);
      const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'ms-fold-toggle';
      toggle.setAttribute('aria-controls', content.id);
      const paint = () => {
        const open = typeof folds[key] === 'boolean' ? folds[key] : index === 0;
        section.classList.toggle('ms-folded', !open); toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', (open ? 'Recolher ' : 'Expandir ') + title.textContent);
        toggle.textContent = open ? '−' : '+';
      };
      paint(); head.append(toggle);
      toggle.addEventListener('click', () => {
        folds[key] = toggle.getAttribute('aria-expanded') !== 'true'; paint();
        try { localStorage.setItem(foldKey, JSON.stringify(folds)); } catch {}
        if (folds[key]) requestAnimationFrame(drawCurve);
      });
    });
  }

  // altura do quadro = exatamente as N primeiras linhas (as outras rolam dentro dele); devolve a rolagem de antes
  function ajustaVis(rol) {
    root.querySelectorAll('.ms-tw[data-vis]').forEach((t) => {
      const linhas = t.querySelectorAll('tr'), n = +t.dataset.vis;
      if (linhas.length > n && linhas[n - 1].offsetHeight) t.style.maxHeight = Math.round(linhas[n - 1].getBoundingClientRect().bottom - linhas[0].getBoundingClientRect().top) + 'px';
      const antes = rol && rol[t.closest('[data-tb]')?.dataset.tb];
      if (antes) t.scrollTop = antes;
      // "role para ver mais N" conta o que está mesmo escondido: numa janela da Mesa montada a tabela ocupa a
      // altura da janela (mesa-layout.css), então N muda com o tamanho dela; sem nada escondido, o aviso some
      const mais = t.closest('.ms-tb')?.querySelector('.ms-mais');
      if (mais && t.clientHeight) {
        const fundo = t.getBoundingClientRect().bottom, esc = [...linhas].filter((l) => l.getBoundingClientRect().bottom > fundo + 1).length;
        mais.textContent = esc ? 'role para ver mais ' + esc : ''; mais.hidden = !esc;
      }
    });
  }
  const barraHTML = () => `<div class="ms-bar">
        <div><h2>Mesa</h2><span class="ms-sub">${errMsg ? `<span class="ms-err">Sem conexão</span>` : lastTs ? `Atualizado às ${new Date(lastTs).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}` : busy ? 'Carregando cotações…' : 'Últimos valores salvos'}</span></div>
        <span class="ms-bar-acoes"><button type="button" class="ms-temp-btn" data-mm-temp title="Risk-on ou risk-off: termômetro do apetite a risco com as cotações do dia">Temperatura<span class="ms-tl"> do mercado</span> <span data-mm-temp-v>${window.MMTemp?.badge?.() || ''}</span></button>
        <button type="button" class="ms-temp-btn mm-cg-btn" data-mm-congelar aria-pressed="false" title="Para as cotações na tela para apresentar a alguém; por trás continuam atualizando"><i class="fas fa-snowflake" aria-hidden="true"></i> Congelar</button>
        <button type="button" class="ms-mj-btn ms-mj-n" data-mj-modo="1" aria-label="Mesa 1, a de sempre">1</button><button type="button" class="ms-mj-btn ms-mj-n" data-mj-modo="2" aria-label="Mesa 2, a nova">2</button><button type="button" class="ms-mj-btn ms-mj-n" data-mj-modo="3" aria-label="Mesa 3, estilo terminal">3</button><button type="button" class="ms-mj-btn ms-montar" data-mj-montar title="Arrastar e redimensionar as janelas da Mesa">Montar mesa</button><button type="button" class="ms-mj-btn" data-mj-restaurar hidden title="Volta as janelas para a organização padrão">Restaurar</button><button type="button" class="ms-refresh ${busy ? 'busy' : ''}" title="Atualizar tudo" aria-label="Atualizar tudo"><i class="fas fa-rotate-right ms-ri" aria-hidden="true"></i><span class="ms-rt">Atualizar</span></button></span>
      </div>`;
  // o que a Mesa 2 (mesa2.js) usa daqui: cotações já com câmbio e cripto ao vivo, listas, curva e formatação
  function qAgora(s) {
    if (s === 'BTC-BRL') return btcReais();
    if (CRIPTO_TB.some((c) => c[0] === s)) { const v = cryptoView(s); if (v) return v; }
    if (s === '__dce') return X.dce ? { ...X.dce, live: true } : null;
    if (s === '__cds') return X.cds;
    if (s === 'TIO=F' && X.min && X.min.mercado !== 'DCE' && (X.min.live || !(Q[s] && Q[s].live))) return X.min;
    let q = Q[s];
    const fq = forexStream?.covers(s) ? forexStream.quote(s) : null;
    if (fq) q = { ...(q || {}), v: fq.value, ...(fq.change != null && isFinite(fq.change) ? { c: fq.change } : {}), ts: fq.ts, live: true, stream: true };
    return q;
  }
  const MERCADO_CO = { CN: 'Bolsa de Dalian', SG: 'Bolsa de Singapura', UK: 'ICE Londres', US: 'bolsas dos EUA' };
  function subtitulo(s, n, cc) {
    const par = /^([A-Z]{3})\/([A-Z]{3})$/.exec(n);
    if (par && MOEDAS[par[1]] && MOEDAS[par[2]]) return MOEDAS[par[1]][1] + ' / ' + MOEDAS[par[2]][1];
    if (ICONES[s]) return MERCADO_CO[cc] || '';
    return PAISES[cc] || '';
  }
  const iconeCripto = (s) => { const r = CRIPTO_TB.find((c) => c[0] === s); return r ? criptoLinha(r).match(/<span class="ms-mk"[\s\S]*?<\/svg><\/span>/)[0] : ''; };
  const apiM2 = {
    TABLES, CRIPTO_TB, PROXY, getJSON, nf, pct, dec, interp, subtitulo, q: qAgora, X: () => X,
    marca: (s, n, cc, tid) => (tid === 'cr' ? iconeCripto(s) : marca(s, n, cc, tid)),
    diPontos: () => diHojePoints(), curveHTML: () => curveHTML(), drawCurve: () => drawCurve(),
    // redesenha os Juros só quando a curva mudou de verdade (senão ficava num laço: desenhar → pedir → desenhar)
    carregarDI: () => {
      const marca0 = (p) => p.length + ':' + (p[p.length - 1]?.taxa ?? ''), antes = marca0(diHojePoints());
      Promise.all([loadDI(), loadDIvivo()]).then(() => { if (marca0(diHojePoints()) !== antes) window.MMMesa2?.atualizar?.('juros'); }).catch(() => {});
    },
  };
  // o que a Mesa 3 (mesa3.js, 01/12/2026) usa daqui: os mesmos dados da Mesa 1, em formato de terminal
  const SIGLA_TD = (n) => (/ipca\+/i.test(n) ? (/semestr/i.test(n) ? 'NTN-B' : 'NTN-B P') : /semestr/i.test(n) ? 'NTN-F' : 'LTN');
  function curva3() {
    const h1 = curveHTML(); // escolhe as comparações padrão e dispara as cargas da curva escolhida
    // 02/12/2026: o mesmo seletor de comparação da Mesa 1, para a Mesa 3 mostrar e trocar (as duas ficam ligadas)
    const cmpSel = (h1.match(/<select class="ms-cmp"[\s\S]*?<\/select>/) || [''])[0];
    const di = curveKind === 'di', dap = curveKind === 'dap';
    const pts = dap ? dapPoints('t') : di ? diHojePoints() : (curve ? curvePoints(curve.t, curveKind) : []);
    let cmp = [], cmpRot = '';
    if (dap) { cmp = dapCmp ? dapPoints('aj') : []; cmpRot = 'ajuste'; }
    else if (di) { cmp = diCmpPoints(); cmpRot = diCmpData(); }
    else { const snaps = allSnaps(); cmp = curveCmp && snaps[curveCmp] ? mesmos(curvePoints(snaps[curveCmp], curveKind), pts) : []; cmpRot = curveCmp ? curveCmp.split('-').reverse().slice(0, 2).join('/') : ''; }
    const ano = new Date().getFullYear();
    let contratos = [];
    if (di && diVivoOk()) contratos = diVivo.c.filter((c) => /^DI1F\d\d$/.test(c.s) && +c.venc.slice(0, 4) <= ano + 10).map((c) => ({ s: c.s, sub: `01 jan/${c.venc.slice(0, 4)}`, taxa: diTx(c), aj: ajAnt(c) }));
    else if (dap && dapVivo) contratos = dapVivo.c.filter((c) => c.oi >= 10000).map((c) => { const v = new Date(c.venc + 'T12:00:00'); return { s: c.s, sub: `15 ${MES3[v.getMonth()]}/${v.getFullYear()}`, taxa: dapTx(c), aj: ajAnt(c) }; });
    else if (!di && !dap) contratos = pts.map((p) => ({ s: `${SIGLA_TD(p.nome)} ${String(p.venc.getFullYear()).slice(2)}`, sub: `${String(p.venc.getDate()).padStart(2, '0')} ${MES3[p.venc.getMonth()]}/${p.venc.getFullYear()}`, taxa: p.taxa, aj: cmp.length ? interp(cmp, p.y) : null }));
    const vivo = dap || (di && diVivoOk());
    const fonte = di ? (diVivoOk() ? `DI futuro da B3, ${diVivo.c.some((c) => diTx(c) != null) ? rotuloNegocios(diVivo.b3) : 'sem negócios ainda hoje: ajuste do pregão anterior'}` : diCurvas?.hoje ? `DI x pré da B3, fechamento de ${diCurvas.hoje.d.split('-').reverse().join('/')}` : '')
      : dap ? (dapVivo ? `DAP (cupom de IPCA) da B3, ${rotuloNegocios(dapVivo.b3)}` : '')
      : curve ? `Taxas de compra do Tesouro Direto${curve.old ? ' (últimas salvas)' : ''}` : '';
    const vazio = pts.length >= 2 ? '' : di ? (diTentou && !diCurvas ? 'Curva DI indisponível agora.' : 'Carregando curva…') : dap ? (dapTentou && !dapVivo ? 'Juro real indisponível agora.' : 'Carregando curva…') : (curve ? 'Sem títulos desse tipo agora.' : (curveErr || 'Carregando curva…'));
    return { kind: curveKind, pts, cmp, cmpRot, contratos, vivo, fonte, vazio, cmpSel };
  }
  const apiM3 = {
    ...apiM2, CARDS, FOMC, COPOM: () => (typeof COPOM_DECISIONS !== 'undefined' ? COPOM_DECISIONS : []), isoDay, hhmm, cls, esc,
    futB3: () => futB3, estado: () => ({ lastTs, busy, errMsg }), barra: () => barraHTML(), refresh: () => refresh(true),
    noticias: () => (typeof newsAll !== 'undefined' && Array.isArray(newsAll) ? newsAll : []).filter((n) => n && n.titulo && n.data).slice().sort((a, b) => b.data - a.data).slice(0, 18),
    curva: curva3, tipoCurva: () => curveKind,
    trocarCurva: (k) => { if (['di', 'dap', 'pre', 'ipca'].includes(k)) curveKind = k; },
    trocarCmp: (v) => { if (curveKind === 'di') diCmp = v || ''; else if (curveKind === 'dap') dapCmp = v || ''; else curveCmp = v || ''; },
    carregarCurva: () => Promise.all([loadDI(), loadDIvivo(), loadDAP(), curve ? null : loadCurve()]).catch(() => {}),
  };
  function render() {
    // montando a mesa (mesa-janelas.js): não redesenha no meio do arraste; ao concluir, volta a atualizar
    if (window.MMDeskWindows?.editando?.() && root.querySelector('.ms-janelas')) return;
    carimbo();
    const col = (n) => TABLES.filter((t) => t.col === n).map(tableHTML).join('');
    const sc = root.querySelector('.ms-wrap')?.scrollTop || 0, cx = root.querySelector('.ms-car')?.scrollLeft || 0;
    // posição da rolagem de cada tabela com linhas escondidas (a Mesa redesenha a cada atualização)
    const rolTw = {}; root.querySelectorAll('.ms-tw[data-vis]').forEach((t) => { rolTw[t.closest('[data-tb]')?.dataset.tb] = t.scrollTop; });
    // Mesa 2 (mesa2.js, 12/11/2026): painel próprio, sem a grade de tabelas nem as janelas da Mesa 1
    // Mesa 3 (mesa3.js, 01/12/2026): painel no estilo dos terminais profissionais, com os dados desta Mesa
    if (window.MMDeskWindows?.modo?.() === '3' && window.MMMesa3) {
      // 02/12/2026: a Mesa 3 é redesenhada a cada atualização; guarda e devolve a rolagem, o que está digitado na barra
      // de comando (com o cursor) e o ativo destacado, para a atualização não apagar o que a pessoa está fazendo
      const v3 = root.querySelector('.m3');
      const est3 = v3 ? { top: v3.scrollTop, rol: [...v3.querySelectorAll('.m3-col, .m3-news')].map((e) => e.scrollTop), inp: v3.querySelector('.m3-inp'), hit: v3.querySelector('tr.m3-hit')?.dataset.sym } : null;
      const foco = est3?.inp && document.activeElement === est3.inp, val = est3?.inp?.value || '', ini = est3?.inp?.selectionStart, fim = est3?.inp?.selectionEnd;
      root.innerHTML = `<div class="ms-wrap ms-wrap-m3">${barraHTML()}${window.MMMesa3.html(apiM3)}</div>`;
      window.MMMesa3.depois(root, apiM3);
      const n3 = root.querySelector('.m3');
      if (est3 && n3) {
        n3.scrollTop = est3.top;
        n3.querySelectorAll('.m3-col, .m3-news').forEach((e, i) => { if (est3.rol[i]) e.scrollTop = est3.rol[i]; });
        const ni = n3.querySelector('.m3-inp');
        if (ni && val) ni.value = val;
        if (ni && foco) { ni.focus({ preventScroll: true }); try { ni.setSelectionRange(ini, fim); } catch (e) { /* campo sem seleção */ } }
        if (est3.hit) [...n3.querySelectorAll('tbody tr')].find((t) => t.dataset.sym === est3.hit)?.classList.add('m3-hit');
      }
      return;
    }
    if (window.MMDeskWindows?.modo?.() === '2' && window.MMMesa2) {
      if (window.MMMesa2.ocupado?.() && root.querySelector('.m2')) return; // editando a lista do seletor
      root.innerHTML = `<div class="ms-wrap ms-wrap-m2">${barraHTML()}${errMsg ? `<p class="quotes-warning" role="status">Não foi possível atualizar as cotações agora. ${Object.keys(Q).length ? 'Mostrando os últimos valores salvos; atualiza sozinho quando voltar.' : 'Os valores aparecem assim que a conexão voltar.'}</p>` : ''}${window.MMMesa2.html(apiM2)}</div>`;
      window.MMMesa2.depois(root);
      const w2 = root.querySelector('.ms-wrap'); if (w2) w2.scrollTop = sc;
      return;
    }
    root.innerHTML = `<div class="ms-wrap">
      ${barraHTML()}
      ${errMsg ? `<p class="quotes-warning" role="status">Não foi possível atualizar as cotações agora. ${Object.keys(Q).length ? 'Mostrando os últimos valores salvos; atualiza sozinho quando voltar.' : 'Os valores aparecem assim que a conexão voltar.'}</p>` : ''}
      <div class="ms-cards${EVENTO ? ' ms-c8' : ''}">${CARDS.map(cardHTML).join('')}</div>
      ${window.MMDeskWindows?.modo?.() === '2' ? `<div class="ms-vinc"><section class="ms-box ms-vbox" data-v="grafico" aria-label="Gráfico do ativo vinculado"></section></div>` : ''}
      <div class="ms-grid">
        <div class="ms-col">${col(1)}</div>
        <div class="ms-col">${col(2)}${futB3HTML()}</div>
        <div class="ms-col">${col(3)}${criptoTbHTML()}</div>
        <div class="ms-col ms-c4">
          <section class="ms-box ms-curvebox">${curveHTML()}</section>
          <section class="ms-box ms-newsbox"><div class="ms-head"><h3>Notícias</h3><span class="sp"></span><button type="button" class="ms-link" data-go="news-panel">Ver todas</button></div>${newsHTML()}</section>
        </div>
      </div>
      <!-- 08/12/2026: rodapé técnico virou "Fontes e metodologia" recolhido (pedido do Dante: mais profissional); avisos de defasagem e CFD continuam dentro -->
      <details class="ms-note ms-meta"><summary><i class="fas fa-info-circle" aria-hidden="true"></i> Fontes e metodologia</summary>
        <p><b>Cotações:</b> provedores de mercado, com defasagem conforme a bolsa de origem; o ponto verde indica cotação ao vivo. <b>Calculado:</b> DXY pela fórmula oficial, com o câmbio ao vivo. <b>CFD:</b> contrato que acompanha o índice ou futuro, usado só com o mercado do ativo aberto; fora do pregão vale o último preço oficial. <b>Juros e risco-país:</b> Tesouro Direto, Banco Central, FRED e provedores de mercado. Conteúdo informativo; não é recomendação de investimento.</p>
      </details>
    </div>`;
    let layout = null;
    try { layout = JSON.parse(localStorage.getItem('trader_prefs_v1') || '{}')?.mesaLayout; } catch (e) { /* padrão */ }
    // vínculo por cor (mesa-vinculo.js) antes da grade, para as janelas novas serem medidas já com conteúdo
    window.MMDeskLink?.montar(root, { PROXY, getJSON, quote: (s) => Q[s] || null });
    // janelas soltas (mesa-janelas.js) precisam da grade personalizada mesmo sem ordem própria nos Ajustes
    const janelas = window.MMDeskWindows && (window.MMDeskWindows.temPosicoes() || window.MMDeskWindows.editando());
    window.MMDeskLayout?.apply(root, layout || (janelas ? {} : null));
    window.MMDeskWindows?.aplicar(root);
    window.MMDeskLink?.pintar(); // marca as cores nos blocos já com data-mesa-block
    mobileGroups();
    paintCrypto();
    paintForex();
    const w = root.querySelector('.ms-wrap'); if (w) w.scrollTop = sc;
    ajustaVis(rolTw);
    const car = root.querySelector('.ms-car'); if (car) { car.scrollLeft = cx; carSetas(); }
    requestAnimationFrame(drawCurve);
  }

  window.addEventListener('mesa-layout-changed', render);

  /* ---------------- faixa de cripto: carrossel (arrastar com o mouse, roda do mouse ou setas) ---------------- */
  function carSetas() {
    const car = root.querySelector('.ms-car'); if (!car) return;
    const max = car.scrollWidth - car.clientWidth;
    root.querySelectorAll('.ms-car-btn').forEach((b) => { b.disabled = b.dataset.car < 0 ? car.scrollLeft <= 2 : car.scrollLeft >= max - 2; b.hidden = max <= 2; });
  }
  let arr = null, arrastou = false;
  root.addEventListener('pointerdown', (e) => {
    const car = e.target.closest('.ms-car');
    if (!car || e.pointerType !== 'mouse' || e.button !== 0) return;
    arr = { car, x: e.clientX, sl: car.scrollLeft }; arrastou = false;
  });
  window.addEventListener('pointermove', (e) => {
    if (!arr) return;
    const dx = e.clientX - arr.x;
    if (!arrastou && Math.abs(dx) > 5) { arrastou = true; arr.car.classList.add('drag'); }
    if (arrastou) arr.car.scrollLeft = arr.sl - dx;
  });
  window.addEventListener('pointerup', () => { if (arr) arr.car.classList.remove('drag'); arr = null; });
  // depois de arrastar, soltar o mouse em cima de uma moeda não abre o gráfico
  root.addEventListener('click', (e) => { if (arrastou && e.target.closest('.ms-car')) { e.stopPropagation(); e.preventDefault(); arrastou = false; } }, true);
  root.addEventListener('wheel', (e) => {
    const car = e.target.closest('.ms-car'); if (!car || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    const max = car.scrollWidth - car.clientWidth;
    if ((e.deltaY < 0 && car.scrollLeft <= 0) || (e.deltaY > 0 && car.scrollLeft >= max)) return; // na ponta, a página rola
    e.preventDefault(); car.scrollLeft += e.deltaY;
  }, { passive: false });
  root.addEventListener('scroll', (e) => { if (e.target.classList?.contains('ms-car')) carSetas(); }, true);
  window.addEventListener('resize', carSetas);

  /* ---------------- interação ---------------- */
  function openChart(sym, name, list) {
    const quote = (k) => { const q = Q[k]; return q && q.v != null ? { value: q.v, change: q.c } : null; };
    if (typeof window.openAssetChart === 'function') window.openAssetChart(sym, name, list, quote, 'mesa');
  }
  const listOf = (tid) => {
    if (tid === 'cr') return CRIPTO_TB.map((r) => ({ s: r[0], n: r[1] }));
    const t = TABLES.find((x) => x.id === tid);
    return t ? t.rows.filter((r) => !r[0].startsWith('__')).map((r) => ({ s: r[0], n: r[1] })) : null;
  };
  root.addEventListener('click', (e) => {
    if (e.target.closest('.ms-refresh')) { refresh(true); return; }
    const cb = e.target.closest('.ms-car-btn');
    if (cb) { const car = root.querySelector('.ms-car'); car?.scrollBy({ left: Math.sign(+cb.dataset.car) * car.clientWidth * 0.8, behavior: 'smooth' }); return; }
    if (e.target.closest('[data-ms-ct]')) {
      try { localStorage.setItem('mm_m2_contratos', localStorage.getItem('mm_m2_contratos') === '1' ? '0' : '1'); } catch (er) { /* sem acesso */ }
      const b = root.querySelector('.ms-curvebox'); if (b) { b.innerHTML = curveHTML(); mobileGroups(); drawCurve(); } return;
    }
    // 08/12/2026 (Dante): notícia da Mesa abre no leitor lateral, como na aba Notícias; Ctrl/⌘ + clique segue indo ao site
    const nl = e.target.closest('.ms-news a[data-nid]');
    if (nl && window.openNewsReader && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) { e.preventDefault(); window.openNewsReader(nl.dataset.nid); return; }
    const cv = e.target.closest('[data-curve]');
    if (cv) { curveKind = cv.dataset.curve; const b = root.querySelector('.ms-curvebox'); if (b) { b.innerHTML = curveHTML(); mobileGroups(); drawCurve(); } return; }
    const go = e.target.closest('[data-go]');
    if (go) { switchTab(go.dataset.go); return; }
    if (e.target.closest('[data-ms-ev]')) { if (window.MMCalMesa?.abrir) window.MMCalMesa.abrir(); else switchTab('calendar-panel'); return; }
    const tr = e.target.closest('tr[data-sym]');
    if (tr && window.MMDeskLink?.clicou(tr)) return;
    if (tr) { openChart(tr.dataset.sym, tr.querySelector('.nm')?.lastChild?.textContent || tr.dataset.sym, listOf(tr.dataset.tb)); return; }
    const c = e.target.closest('.ms-card[data-sym], .ms-cr[data-sym]');
    if (c && window.MMDeskLink?.clicou(c)) return;
    if (c) {
      const group = c.classList.contains('ms-cr') ? CRYPTO.map(([s, n]) => ({ s, n })) : CARDS.filter((x) => !x.s.startsWith('__')).map((x) => ({ s: x.s, n: x.n }));
      openChart(c.dataset.sym, c.dataset.name, group);
    }
  });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const t = e.target.closest?.('tr[data-sym], .ms-card[data-sym]');
    if (t && e.target === t) { e.preventDefault(); t.click(); }
  });
  root.addEventListener('change', (e) => {
    if (e.target.classList.contains('ms-cmp')) {
      if (curveKind === 'di') diCmp = e.target.value || ''; else if (curveKind === 'dap') dapCmp = e.target.value || ''; else curveCmp = e.target.value || '';
      const b = root.querySelector('.ms-curvebox'); if (b) { b.innerHTML = curveHTML(); mobileGroups(); drawCurve(); }
    }
  });
  let rt = null;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (panel.classList.contains('active')) drawCurve(); }, 150); });

  // atualiza ao abrir a aba (se passou 1 min) e a cada 2 min com ela aberta; notícias seguem o painel de Notícias
  const active = () => panel.classList.contains('active') && !document.hidden;
  function syncCrypto() {
    if(!cryptoStream)return;
    // a faixa (Mesa 1) ou a tabela Cripto (Mesa 2): a conexão com a Binance só fica aberta com uma delas à vista
    const strip=root.querySelector('.ms-crypto')||root.querySelector('.ms-tb[data-tb="cr"]')||root.querySelector('.m2')||root.querySelector('.m3');
    if(active())carSetas();
    cryptoStream.setActive(active()&&!window.__mmLoggingOut&&!!strip&&!strip.hidden&&getComputedStyle(strip).display!=='none');
  }
  if(cryptoEnabled){
    cryptoStream=new window.MMCryptoLive.Client({enabled:true,onChange:paintCrypto});
    setInterval(syncCrypto,1000);
    window.addEventListener('pagehide',()=>cryptoStream.setActive(false));
    window.addEventListener('pageshow',syncCrypto);
    document.addEventListener('click',e=>{if(e.target.closest?.('[data-act="sair"]'))cryptoStream.setActive(false);},true);
  }

  function syncForex() {
    if (!forexStream) return;
    forexStream.setActive(active() && !window.__mmLoggingOut);
  }
  if (forexEnabled) {
    forexStream = window.MMForexLive.entrar('mesa', { onChange: paintForex, ref: (s) => (Q[s] && Q[s].live ? { v: Q[s].v, c: Q[s].c } : null) });
    setInterval(syncForex, 1000);
    window.addEventListener('pagehide', () => forexStream.setActive(false));
    window.addEventListener('pageshow', syncForex);
    document.addEventListener('click', (e) => { if (e.target.closest?.('[data-act="sair"]')) forexStream.setActive(false); }, true);
  }
  // a linha da frase pode nascer depois: põe a hora nela assim que aparecer
  const topo = document.querySelector('.topbar');
  if (topo) new MutationObserver(() => { if (!topo.querySelector('.qb-ms')) carimbo(); }).observe(topo, { childList: true });
  new MutationObserver(() => { carimbo(); syncCrypto(); syncForex(); if (panel.classList.contains('active') && Date.now() - lastTs > 60 * 1000) refresh(); else if (panel.classList.contains('active')) render(); })
    .observe(panel, { attributes: true, attributeFilter: ['class'] });
  setInterval(() => { if (active() && Date.now() - lastTs >= 2 * 60 * 1000) refresh(); }, 20 * 1000);
  setInterval(() => { if (active() && curveKind === 'di') loadDIvivo(); if (active() && curveKind === 'dap') loadDAP(); }, 60 * 1000);
  const redrawNews = () => { const b = root.querySelector('.ms-newsbox'); if (b) { const content = b.querySelector('.ms-fold-body'); if (content) content.innerHTML = newsHTML(); else { b.innerHTML = b.querySelector('.ms-head').outerHTML + newsHTML(); mobileGroups(); } } };
  setInterval(() => { if (active()) redrawNews(); }, 60 * 1000);
  window.addEventListener('mm-news-erro', redrawNews);
  window.addEventListener('mm-news-ok', () => { if (active()) redrawNews(); window.MMDeskLink?.pintar?.(); });
  document.addEventListener('visibilitychange', () => { syncCrypto(); syncForex(); if (active() && Date.now() - lastTs >= 2 * 60 * 1000) refresh(); });

  /* ---------------- estilos ---------------- */
  const css = document.createElement('style');
  css.textContent = `
  #mesa-root { padding:0; overflow:hidden; display:flex; flex-direction:column; }
  .ms-wrap { flex:1; min-height:0; overflow-y:auto; padding:8px 24px 32px; }
  /* mesmo cabeçalho da aba Mercado (mercado-novo.js): título, hora e Atualizar à direita */
  .ms-bar { display:flex; align-items:flex-end; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-bottom:14px; }
  .ms-bar h2 { margin:0; font-size:20px; color:var(--text); }
  .ms-sub { display:block; font-size:12.5px; color:var(--text-3); }
  .ms-err { color:var(--neg); }
  .ms-refresh { font:inherit; font-size:12.5px; color:var(--text-2); background:var(--surface); border:1px solid var(--line); border-radius:8px; padding:6px 10px; cursor:pointer; }
  .ms-refresh:hover { color:var(--text); }
  .ms-mj-btn { font:inherit; font-size:12.5px; color:var(--text-2); background:var(--surface); border:1px solid var(--line); border-radius:8px; padding:6px 10px; cursor:pointer; }
  .ms-mj-btn:hover { color:var(--text); }
  .ms-mj-btn[hidden] { display:none; }
  .ms-mj-btn.on { color:var(--accent); border-color:var(--accent-line); background:var(--accent-soft); }
  .ms-mj-n { min-width:32px; }
  .ms-bar-acoes { display:flex; gap:8px; flex-wrap:wrap; }
  .ms-temp-btn { font:inherit; font-size:12.5px; color:var(--text-2); background:var(--surface); border:1px solid var(--line); border-radius:8px; padding:6px 10px; cursor:pointer; }
  .ms-temp-btn:hover { color:var(--text); }
  .ms-refresh.busy { opacity:.6; pointer-events:none; }
  #mesa-root.ms-qb .ms-bar { display:none; }
  /* situação da Binance: só para leitor de tela (a barra de cima saiu em 29/10/2026) */
  .ms-live-status { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); clip-path:inset(50%); white-space:nowrap; }
  /* na tabela Cripto (12/11/2026) a situação aparece no topo, ao lado do título */
  .ms-hsub.ms-live-status { position:static; width:auto; height:auto; overflow:visible; clip:auto; clip-path:none; }
  .ms-hsub.ms-live-status.on { color:var(--pos); }
  .qb-ms { margin-left:auto; flex:0 0 auto; display:inline-flex; align-items:center; gap:4px; padding-left:12px; font-size:11.5px; color:var(--text-3); font-variant-numeric:tabular-nums; white-space:nowrap; }
  .qb-ms[hidden] { display:none; }
  .qb-ms.busy .qb-mn-r svg { animation:spin 1s linear infinite; }
  @media (max-width: 640px) { .qb-ms { max-width:45%; padding-left:6px; } .qb-ms .qb-mn-t { overflow:hidden; text-overflow:ellipsis; } }
  .ms-wrap .up { color:var(--pos-ink); } .ms-wrap .dn { color:var(--neg); } .ms-wrap .na, .ms-wrap .eq { color:var(--text-3); }

  /* faixa de cripto em carrossel: arrasta com o mouse, rola com a roda ou pelas setas; no celular, com o dedo */
  .ms-crypto { display:flex; align-items:center; gap:6px; margin-bottom:10px; }
  .ms-car { flex:1; min-width:0; display:flex; gap:6px; overflow-x:auto; scrollbar-width:none; padding:1px 0 2px; cursor:grab;
    -webkit-mask-image:linear-gradient(90deg, transparent 0, #000 14px, #000 calc(100% - 14px), transparent 100%); mask-image:linear-gradient(90deg, transparent 0, #000 14px, #000 calc(100% - 14px), transparent 100%); }
  .ms-car::-webkit-scrollbar { display:none; }
  .ms-car.drag { cursor:grabbing; user-select:none; }
  .ms-car.drag .ms-cr { pointer-events:none; }
  .ms-car-btn { flex:none; width:28px; height:28px; display:inline-flex; align-items:center; justify-content:center; border:1px solid var(--line); border-radius:50%; background:var(--surface); color:var(--text-2); font-size:11px; cursor:pointer; }
  .ms-car-btn:hover:not(:disabled) { border-color:var(--line-2); color:var(--text); }
  .ms-car-btn:disabled { opacity:.3; cursor:default; }
  .ms-car-btn[hidden] { display:none; }
  @media (pointer:coarse) { .ms-car-btn { display:none; } }
  .ms-cr { flex:0 0 auto; display:inline-flex; align-items:baseline; gap:7px; padding:6px 11px; border:1px solid var(--line); border-radius:99px; background:var(--surface); color:var(--text-3); font:inherit; font-size:11.5px; cursor:pointer; white-space:nowrap; }
  .ms-cr b { font:600 12px 'JetBrains Mono', monospace; color:var(--text); }
  .ms-cr em { font:normal 11px 'JetBrains Mono', monospace; }
  .ms-cr:hover { border-color:var(--line-2); }
  .ms-cr.old b { color:var(--text-3); }

  .ms-cards { display:grid; grid-template-columns:repeat(7, minmax(0,1fr)); gap:10px; margin-bottom:12px; }
  /* 8 cartões só em tela larga (acima de 1500 px vale a grade de 4 colunas de sempre); nomes curtos para caber */
  @media (min-width: 1501px) {
    .ms-cards.ms-c8 { grid-template-columns:repeat(7, minmax(0,1fr)) minmax(0,1.3fr); }
    html body #mesa-root .ms-c8 .ms-nl { display:none; } html body #mesa-root .ms-c8 .ms-nc { display:inline; }
  }
  .ms-ev .ms-ev-cd { color:var(--accent); font-variant-numeric:tabular-nums; letter-spacing:.02em; }
  .ms-ev .ms-ev-imp { display:inline-flex; gap:2px; background:none !important; padding:0 !important; }
  .ms-ev .ms-ev-imp i { width:5px; height:10px; border-radius:1px; background:var(--neg); }
  .ms-ev .ms-ev-imp i.off { background:var(--line-2); }
  .ms-ev .ms-ev-t { display:flex; align-items:center; gap:6px; font-size:12px; font-weight:600; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
  .ms-ev .ms-ev-t img { border-radius:50%; flex:none; }
  .ms-ev .ms-jn { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .ms-card { position:relative; display:flex; flex-direction:column; gap:4px; padding:11px 13px 8px; border:1px solid var(--line); border-radius:12px; background:var(--surface); cursor:pointer; min-width:0; overflow:hidden; }
  .ms-card::before { content:''; position:absolute; left:0; top:0; bottom:0; width:3px; background:var(--line-2); }
  .ms-card.up::before { background:var(--pos); } .ms-card.dn::before { background:var(--neg); }
  .ms-card:hover { border-color:var(--line-2); }
  .ms-card:focus-visible, .ms-tb tr:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }
  .ms-ct { display:flex; align-items:center; gap:8px; font-size:11.5px; color:var(--text-3); }
  .ms-ct span { flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .ms-ct em { font:normal 600 11px 'JetBrains Mono', monospace; padding:1px 6px; border-radius:6px; background:var(--surface-2); }
  .ms-cv { font:600 20px 'JetBrains Mono', monospace; color:var(--text); font-variant-numeric:tabular-nums; white-space:nowrap; letter-spacing:-.02em; }
  .ms-card.old .ms-cv { color:var(--text-2); }
  .ms-cs { height:26px; } .ms-cs svg { width:100%; height:26px; display:block; }
  .ms-jur, .ms-dce { cursor:default; }
  .ms-jur { gap:3px; }
  .ms-jur::before { background:var(--info); }
  .ms-jr { display:flex; align-items:baseline; gap:8px; font-family:'JetBrains Mono', monospace; }
  .ms-jr em { font:normal 11px 'Inter', sans-serif; color:var(--text-3); width:34px; flex:0 0 34px; }
  .ms-jr b { font-size:15px; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .ms-jn { font-size:10.5px; color:var(--text-3); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:auto; }

  .ms-grid { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)) minmax(0,1.35fr); gap:12px; align-items:start; }
  .ms-col { display:flex; flex-direction:column; gap:12px; min-width:0; }
  .ms-box { border:1px solid var(--line); border-radius:12px; background:var(--surface); overflow:hidden; min-width:0; }
  .ms-head { display:flex; align-items:center; gap:8px; padding:9px 12px; border-bottom:1px solid var(--line); background:color-mix(in srgb, var(--surface-2) 70%, transparent); }
  /* títulos dos blocos mais fortes (26/10/2026, pedido do Severino): maiores, na cor do texto e com uma barrinha da cor de destaque, para o olho achar cada bloco rápido */
  .ms-head h3 { margin:0; display:flex; align-items:center; gap:8px; font-size:12.5px; font-weight:700; letter-spacing:.07em; text-transform:uppercase; color:var(--text); }
  .ms-head h3::before { content:''; flex:0 0 3px; width:3px; height:14px; border-radius:2px; background:var(--accent); }
  .ms-head .sp, .ms-curve-sub .sp { flex:1; }
  /* colunas do tamanho do conteúdo (12/11/2026): a cotação tinha 80 px fixos e números grandes saíam cortados
     ("172.060,…"). Agora os números nunca cortam; quando falta espaço, quem encurta com reticências é o nome. */
  .ms-tb table { width:100%; border-collapse:collapse; table-layout:auto; }
  .ms-tb tr { cursor:pointer; }
  .ms-tb tr:hover { background:var(--surface-2); }
  .ms-tb td { padding:5px 8px; font-size:12px; border-bottom:1px solid color-mix(in srgb, var(--line) 60%, transparent); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .ms-tb tr:last-child td { border-bottom:0; }
  .ms-tb td.nm { color:var(--text-2); padding-left:12px; width:100%; max-width:0; }
  .ms-tb td.px { text-align:right; font-family:'JetBrains Mono', monospace; color:var(--text); font-variant-numeric:tabular-nums; }
  .ms-tb td.px { width:1%; min-width:56px; padding-left:8px; overflow:visible; }
  .ms-tb td.ch { text-align:right; width:1%; min-width:58px; overflow:visible; padding-left:8px; padding-right:6px; font-family:'JetBrains Mono', monospace; font-size:11.5px; }
  .ms-tb td.tm { text-align:right; width:1%; min-width:50px; overflow:visible; padding-left:6px; font:10.5px 'JetBrains Mono', monospace; color:var(--text-3); padding-right:10px; }
  .ms-tb td.tm i { font-style:normal; color:var(--accent-ink); }
  .ms-tb tr.old td.px { color:var(--text-3); }
  .ms-tb tr:not([data-sym]) { cursor:default; }
  /* tabela com as linhas principais à vista e o resto rolando dentro do quadro (ajustaVis acerta a altura exata) */
  .ms-tw[data-vis] { max-height:204px; overflow-y:auto; overscroll-behavior:contain; scrollbar-width:thin; }
  .ms-mais { margin-right:2px; }
  @media (max-width: 640px) { .ms-tw[data-vis] { max-height:none !important; overflow:visible; } .ms-mais { display:none; } }
  .ms-fb3 td.nm small { margin-left:6px; font:10px 'JetBrains Mono', monospace; color:var(--text-3); }
  .ms-fb3 td.ch i.aj-ant { font-style:normal; font-size:10.5px; color:var(--text-3); }
  .ms-hsub { font:10.5px 'JetBrains Mono', monospace; color:var(--text-3); }
  .ms-mk { display:inline-block; position:relative; width:24px; height:16px; margin-right:7px; vertical-align:-3px; flex:none; }
  .ms-mk > img, .ms-mk > svg { display:block; width:16px; height:16px; border-radius:50%; }
  .ms-mk > img { object-fit:cover; box-shadow:0 0 0 1px rgba(255,255,255,.12); }
  .ms-par > img { position:absolute; width:14px; height:14px; }
  .ms-par > img:first-child { right:0; top:-1px; }
  .ms-par > img:last-child { left:0; bottom:-1px; box-shadow:0 0 0 1.5px var(--surface, #111827); }
  .cc { display:inline-block; min-width:22px; margin-right:7px; padding:0 3px; border-radius:4px; background:var(--surface-3); color:var(--text-3); font:600 9px 'JetBrains Mono', monospace; text-align:center; vertical-align:1px; }

  .ms-seg { display:inline-flex; gap:2px; padding:2px; border:1px solid var(--line); border-radius:8px; background:var(--surface); }
  .ms-seg button { border:0; background:none; color:var(--text-3); font:inherit; font-size:11px; font-weight:600; padding:3px 9px; border-radius:6px; cursor:pointer; }
  .ms-seg button.on { background:var(--accent-soft); color:var(--accent-ink); }
  .ms-curve-sub { display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; padding:8px 12px 0; font-size:11.5px; color:var(--text-3); }
  .ms-curve-sub b { color:var(--text); font-family:'JetBrains Mono', monospace; }
  .ms-curve-sub select { height:26px; padding:0 6px; font-size:11.5px; border-radius:7px; background:var(--surface-2); color:var(--text); border:1px solid var(--line-2); margin-left:4px; }
  .ms-curve { position:relative; padding:4px 6px 0; min-height:120px; }
  .ms-curve svg { display:block; width:100%; height:auto; touch-action:pan-y; }
  .ms-curve .g { stroke:var(--line); stroke-width:1; }
  .ms-curve .ax { fill:var(--text-3); font:10px 'JetBrains Mono', monospace; }
  .ms-curve .ln { fill:none; stroke:var(--accent); stroke-width:2; stroke-linejoin:round; }
  .ms-curve .cmp { fill:none; stroke:var(--text-3); stroke-width:1.4; stroke-dasharray:4 4; }
  .ms-curve .pt { fill:var(--surface); stroke:var(--accent); stroke-width:1.5; }
  .ms-curve .pt.on { fill:var(--accent); r:4.5; }
  .ms-curve .hv { stroke:var(--line-2); stroke-dasharray:3 3; }
  .ms-tip { position:absolute; top:6px; transform:translateX(-50%); display:flex; flex-direction:column; gap:2px; padding:7px 10px; border:1px solid var(--line-2); border-radius:9px; background:var(--surface-2); font-size:11.5px; color:var(--text-2); pointer-events:none; white-space:nowrap; box-shadow:var(--shadow-lg); }
  .ms-tip[hidden] { display:none; }
  .ms-tip b { color:var(--text); font-size:12px; }
  .ms-foot { padding:4px 12px 10px; font-size:10.5px; color:var(--text-3); line-height:1.5; }
  /* Mesa 1 montada (janelas com altura fixa): contratos abertos fazem a curva encolher, sem a caixa rolar */
  .ms-janelas .ms-curvebox:has(.ms-dilc) { display:flex; flex-direction:column; }
  .ms-janelas .ms-curvebox:has(.ms-dilc) > .ms-fold-body { flex:1 1 auto; min-height:0; display:flex; flex-direction:column; }
  .ms-janelas .ms-curvebox:has(.ms-dilc) .ms-curve { flex:1 1 0; min-height:110px; overflow:hidden; }
  .ms-janelas .ms-curvebox:has(.ms-dilc) .ms-dilw.ms-dilc { flex:none; margin-bottom:2px; }
  .ms-janelas .ms-curvebox:has(.ms-dilc) .ms-foot { display:none; }
  .ms-ctg { display:block; width:calc(100% - 12px); margin:6px 6px 0; padding:5px 8px; border:1px solid var(--line); border-radius:8px; background:none; color:var(--text-2); font:600 11px Inter,system-ui,sans-serif; letter-spacing:.06em; text-transform:uppercase; text-align:left; cursor:pointer; }
  .ms-ctg:hover { color:var(--text); border-color:var(--line-2); }
  .ms-dilw.ms-dilc { max-height:none; overflow:visible; }
  .ms-dilw { margin:6px 6px 4px; max-height:114px; overflow-y:auto; overscroll-behavior:contain; scrollbar-width:thin; }
  .ms-dil { width:100%; border-collapse:collapse; font-size:12px; }
  .ms-dil thead th { position:sticky; top:0; z-index:1; background:var(--surface); }
  .ms-dil th { white-space:nowrap; font-size:10px; letter-spacing:.06em; text-transform:uppercase; color:var(--text-3); font-weight:600; text-align:right; padding:4px 8px; border-bottom:1px solid var(--line); }
  .ms-dil th:first-child { text-align:left; }
  .ms-dil td { padding:4px 8px; border-bottom:1px solid color-mix(in srgb, var(--line) 60%, transparent); text-align:right; font-family:'JetBrains Mono', monospace; font-variant-numeric:tabular-nums; white-space:nowrap; }
  .ms-dil tr:last-child td { border-bottom:0; }
  .ms-dil td.nm { text-align:left; font-family:inherit; }
  .ms-dil td.nm b { display:inline; margin-right:6px; color:var(--text); font-weight:600; font-family:'JetBrains Mono', monospace; font-size:12px; }
  .ms-dil td.nm small { color:var(--text-3); font-size:10.5px; }
  .ms-dil td.px { color:var(--text); }
  .ms-dil td.ajv { color:var(--text-3); }
  .ms-empty { padding:24px 12px; text-align:center; color:var(--text-3); font-size:12px; }

  .ms-news { list-style:none; margin:0; padding:0; max-height:520px; overflow-y:auto; }
  .ms-news li + li { border-top:1px solid color-mix(in srgb, var(--line) 60%, transparent); }
  .ms-news a { display:grid; grid-template-columns:minmax(0,1fr) auto; grid-template-areas:'tt hr' 'src hr'; gap:2px 10px; padding:8px 12px; color:inherit; text-decoration:none; }
  .ms-news a:hover { background:var(--surface-2); }
  .ms-news .tt { grid-area:tt; font-size:12.5px; line-height:1.4; color:var(--text); }
  .ms-news .src { grid-area:src; font-size:10.5px; color:var(--text-3); }
  .ms-news .hr { grid-area:hr; align-self:start; font:600 10.5px 'JetBrains Mono', monospace; color:var(--text-3); padding:2px 6px; border-radius:6px; background:var(--surface-2); }
  .ms-news .hr.new { background:var(--neg); color:#fff; }
  html.ms-grade .ms-tb tbody tr:nth-child(even), html.ms-grade .ms-dil tbody tr:nth-child(even) { background:color-mix(in srgb, var(--text) 5%, transparent); }
  html.ms-grade .ms-tb tbody tr:hover, html.ms-grade .ms-dil tbody tr:hover { background:color-mix(in srgb, var(--text) 10%, transparent); }
  html.ms-grade .ms-tb td { border-bottom-color:color-mix(in srgb, var(--line) 35%, transparent); }
  .ms-news-top { font-family:'JetBrains Mono', ui-monospace, monospace; }
  .ms-news-top li + li { border-top:1px solid color-mix(in srgb, var(--line) 45%, transparent); }
  .ms-news-top li:nth-child(even) a { background:color-mix(in srgb, var(--text) 5%, transparent); }
  .ms-news-top a { grid-template-columns:42px 46px minmax(0,1fr); grid-template-areas:none; gap:8px; align-items:baseline; padding:7px 10px; }
  .ms-news-top a:hover, .ms-news-top li:nth-child(even) a:hover { background:var(--surface-2); }
  .ms-news-top .nt { color:#f5a623; font-size:11px; font-weight:700; }
  .ms-news-top .ns { color:#38bdf8; font-size:10.5px; font-weight:700; white-space:nowrap; overflow:hidden; }
  .ms-news-top .nh { color:var(--text); font-size:12px; font-weight:600; line-height:1.4; }
  body.light .ms-news-top .nt { color:#b45309; }
  body.light .ms-news-top .ns { color:#0369a1; }
  .ms-link { border:0; background:none; color:var(--accent-ink); font:inherit; font-size:11.5px; cursor:pointer; padding:0; }
  .ms-note { margin:14px 2px 0; font-size:11px; color:var(--text-3); }
  .ms-tb tr.ms-fx-live td.tm { position:relative; }
  .ms-tb tr.ms-fx-live.ms-cfd-off td.tm::before { background:#f59e0b; }
  .ms-tb tr.ms-fx-live td.tm::before { content:''; position:absolute; left:3px; top:50%; width:5px; height:5px; margin-top:-2.5px; border-radius:50%; background:var(--pos); }

  /* quando a coluna da hora some, a bolinha (verde ao vivo, laranja CFD com mercado fechado) vai para antes do preço (04/11/2026) */
  .ms-tb tr.ms-fx-live td.px::before { content:''; display:none; width:5px; height:5px; margin-right:5px; border-radius:50%; background:var(--pos); vertical-align:2px; }
  .ms-tb tr.ms-fx-live.ms-cfd-off td.px::before { background:#f59e0b; }
  @media (min-width: 1501px) and (max-width: 1850px) { .ms-tb td.tm { display:none; } .ms-tb tr.ms-fx-live td.px::before { display:inline-block; } }
  /* barra lateral aberta tira ~190px da mesa: a coluna da hora some até 2040px para o nome do ativo caber */
  @media (min-width: 1851px) and (max-width: 2040px) { body.has-side:not(.side-collapsed) .ms-tb td.tm { display:none; } body.has-side:not(.side-collapsed) .ms-tb tr.ms-fx-live td.px::before { display:inline-block; } }
  @media (max-width: 1500px) { .ms-grid { grid-template-columns:repeat(2, minmax(0,1fr)); } .ms-c4 { grid-column:1 / -1; display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); align-items:start; } }
  @media (max-width: 1500px) { .ms-cards { grid-template-columns:repeat(4, minmax(0,1fr)); } }
  @media (max-width: 1000px) { .ms-cards { grid-template-columns:repeat(3, minmax(0,1fr)); } .ms-cards .ms-jur, .ms-cards .ms-ev { grid-column:1 / -1; } } /* 13/12/2026: Próximo evento ocupava meia linha sozinho */
  @media (max-width: 860px) { .ms-grid, .ms-c4 { grid-template-columns:minmax(0,1fr); display:flex; flex-direction:column; } .ms-c4 { align-items:stretch; } }
  @media (max-width: 640px) {
    .ms-wrap { padding:8px 12px 90px; }
    .ms-cards { grid-template-columns:repeat(2, minmax(0,1fr)); gap:8px; }
    .ms-cv { font-size:17px; }
    .ms-tb td.tm { display:none; }
    .ms-tb tr.ms-fx-live td.px::before { display:inline-block; }
  }
  `;
  document.head.appendChild(css);

  render();
  syncCrypto();
  refresh(true);
})();
