/* =========================================================
   EXTRAS DO SITE ANTIGO (Mercado Macro), refeitos para o painel
   1. Minha watchlist (aba própria): seus ativos, com cotação, mini gráfico do dia
      e de 3 meses, igual aos outros cards. Estrela em qualquer card adiciona ou tira.
      Salva no navegador em "trader_watchlist_v2:<usuario>", após confirmar a conta.
   2. Resumo semanal (aba própria): lê o arquivo resumo-semanal.txt (mesma pasta do index.html), com os dias da semana, leitura completa e cópia para WhatsApp.
   3. Frases: uma frase de investidor por vez abaixo das cotações do topo (arquivo frases.json).
      Liga e desliga em Ajustes > Painel.
   ========================================================= */
(() => {
  if (window.__extrasLoaded) return;
  window.__extrasLoaded = true;

  const PROXY = (typeof CORS_PROXY !== 'undefined' && CORS_PROXY) || 'https://shrill-meadow-89c1.danilo-nillo.workers.dev';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const say = (m, t) => { if (typeof toast === 'function') toast(m, t); };
  const getJSON = async (url, ms = 15000) => {
    const r = await fetchT(url, {}, ms);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  };
  const PREFS_KEY = 'trader_prefs_v1';
  const prefs = () => { try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {}; } catch (e) { return {}; } };
  const css = document.createElement('style');
  document.head.appendChild(css);

  /* =========================================================
     1. MINHA WATCHLIST
     ========================================================= */
  const WL3_KEY = 'watch_3m_v1', WL_MAX = 30;
  let wlUser = null, wlReady = false, wl = [], wlListId = 'main', wlProprios = [];
  const listsStore = new window.MMWatchlistsStore({
    changed: state => {
      wlUser = state.user; wlReady = state.ready; wl = state.items; wlListId = state.active;
      // a Jade só olha as listas do assinante: com a lista pronta (ETFs dos EUA) aberta, segue a última lista dele (10/11/2026)
      if (!state.pronta) wlProprios = state.items;
      else if (!wlProprios.length) wlProprios = listsStore.doc?.lists?.[0]?.items || []; // abriu o site já na lista pronta
      wlRender(); wlStars();
      if (state.quotes && document.getElementById('watch-panel')?.classList.contains('active')) {
        if (typeof wlLast !== 'undefined') wlLast = 0;
        wlRefresh();
      }
    },
    notify: message => say(message, 'warning')
  });
  const wlSave = (sync = true) => {
    if (!wlReady || window.__mmLoggingOut) return;
    try { listsStore.saveItems(wl, sync); } catch (e) { say(e.message, 'warning'); }
  };
  const wlSync = () => listsStore.sync();
  // o mascote do Assistente olha a watchlist para avisar de movimentos fortes (só leitura; atualizar = 1 chamada em lote)
  window.MMWatchRobo = { itens: () => (wlReady ? wlProprios.map((x) => x.s) : []), cot: (s) => wlMemo[s] || null, ultimo: () => wlLast, atualizar: () => wlRefresh(), nome: (s) => nice(s) };
  const inWl = (s) => wl.some((x) => x.s === s);
  const grid = document.getElementById('grid-watch');
  const ALIAS = {
    IBOV: '^BVSP', IBOVESPA: '^BVSP', SP500: '^GSPC', 'S&P500': '^GSPC', SPX: '^GSPC', NASDAQ: '^IXIC', DOW: '^DJI', VIX: '^VIX',
    DOLAR: 'BRL=X', 'DÓLAR': 'BRL=X', USDBRL: 'BRL=X', EURBRL: 'EURBRL=X', EURO: 'EURBRL=X', DXY: 'DX-Y.NYB',
    OURO: 'GC=F', GOLD: 'GC=F', PRATA: 'SI=F', BRENT: 'BZ=F', WTI: 'CL=F', PETROLEO: 'BZ=F', 'PETRÓLEO': 'BZ=F'
  };
  const CRYPTO = ['BTC', 'ETH', 'SOL', 'ADA', 'XRP', 'DOGE', 'BNB', 'AVAX', 'DOT', 'LINK', 'LTC', 'MATIC', 'TRX', 'SHIB', 'TON', 'USDT'];
  function normSym(raw) {
    let s = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!s) return '';
    if (ALIAS[s]) return ALIAS[s];
    if (CRYPTO.includes(s)) return s + '-USD';
    if (/^[A-Z]{4}\d{1,2}F$/.test(s)) s = s.slice(0, -1);          // fracionário: PETR4F -> PETR4
    if (/^[A-Z]{4}\d{1,2}$/.test(s)) return s + '.SA';            // B3
    return s;
  }
  const nice = (s) => s.replace(/\.SA$/, '');

  let wlMemo = {}, wlBusy = false, wlLast = 0;
  let wlTableOwner = null, wlTableFresh = new Set();
  // 1 chamada em lote ao worker para todos os ativos da watchlist
  async function wlFetch(syms) {
    const out = {};
    for (let i = 0; i < syms.length; i += 45) {
      const part = syms.slice(i, i + 45);
      const j = await getJSON(`${PROXY}/quotes?symbols=${encodeURIComponent(part.join(','))}`, 20000);
      Object.entries(j || {}).forEach(([sym, chart]) => {
        try {
          const v = parseYahooChart(chart);
          const meta = chart?.chart?.result?.[0]?.meta || {};
          v.currency = meta.currency || '';
          // dados do dia para o painel do ativo (watchlist-table.js); sem dado, fica "—"
          const iq = chart?.chart?.result?.[0]?.indicators?.quote?.[0] || {};
          const op = (iq.open || []).find((x) => x != null && isFinite(x));
          // o Yahoo às vezes manda máxima, mínima e volume zerados (ações da B3): aí vale o que as barras de 5 min do dia somam
          const num = (x) => (typeof x === 'number' && isFinite(x) && x > 0 ? x : null);
          const barras = (k) => (iq[k] || []).filter((x) => typeof x === 'number' && isFinite(x) && x > 0);
          const hs = barras('high'), ls = barras('low'), vs = barras('volume');
          v.dia = { abertura: num(op), max: num(meta.regularMarketDayHigh) ?? (hs.length ? Math.max(...hs) : null), min: num(meta.regularMarketDayLow) ?? (ls.length ? Math.min(...ls) : null), ant: num(meta.chartPreviousClose) ?? num(meta.previousClose) };
          // volume do dia e faixa de 52 semanas (tabela da Watchlist, 10/11/2026); sem o dado, a tela mostra "—"
          v.vol = num(meta.regularMarketVolume) ?? (vs.length ? vs.reduce((a, b) => a + b, 0) : null); v.max52 = num(meta.fiftyTwoWeekHigh); v.min52 = num(meta.fiftyTwoWeekLow);
          out[sym] = { v, name: meta.shortName || meta.longName || '' };
        } catch (e) { /* sem dados para esse ativo */ }
      });
    }
    return out;
  }
  function wlCardHTML(it) {
    return quoteCardHTML({ name: it.n || nice(it.s), symbol: it.s, type: 'yahoo' }, { cls: 'wl-card', label: `Abrir o gráfico de ${it.n || nice(it.s)} (${nice(it.s)})` })
      .replace('class="quote-card wl-card"', `class="quote-card wl-card" title="Abrir o gráfico de ${esc(it.n || nice(it.s))}"`)
      .replace('<span class="qc-badge', `<button type="button" class="wl-x" data-wlrm="${esc(it.s)}" title="Tirar da watchlist" aria-label="Tirar ${esc(nice(it.s))} da watchlist"><i class="fas fa-times"></i></button><span class="qc-badge`);
  }

  function wlTablePublish() {
    const allowed = wlReady && !window.__mmLoggingOut;
    const rows = allowed ? wl.map(it => ({
      symbol: it.s, name: it.n || nice(it.s), grupo: it.g || '',
      quote: wlTableOwner === wlUser ? wlMemo[it.s] || null : null,
      fresh: wlTableOwner === wlUser && wlTableFresh.has(it.s)
    })) : [];
    window.dispatchEvent(new CustomEvent('mm-watchlist-table', {
      detail: { user: allowed ? wlUser : null, rows, loading: wlBusy }
    }));
  }
  window.addEventListener('mm-watchlist-table-request', wlTablePublish);

  function wlListsPublish() {
    const ready = listsStore.writable;
    const add = document.getElementById('wl-add-btn'), input = document.getElementById('wl-input');
    if (add) add.disabled = !ready;
    if (input) input.disabled = !ready;
    window.dispatchEvent(new CustomEvent('mm-watchlists-state', { detail: listsStore.state() }));
  }
  window.addEventListener('mm-watchlists-request', wlListsPublish);
  window.addEventListener('mm-watchlists-action', e => {
    const a = e.detail || {};
    try {
      if (a.type === 'select') listsStore.select(a.id);
      else if (a.type === 'create') listsStore.create(a.name, a.id);
      else if (a.type === 'rename') listsStore.rename(a.id, a.name);
      else if (a.type === 'remove') listsStore.remove(a.id);
      else if (a.type === 'retry') { if (listsStore.ready) listsStore.push(); else listsStore.sync(); }
    } catch (error) { say(error.message, 'warning'); }
  });
  window.addEventListener('online', () => { if (listsStore.error) { if (listsStore.ready) listsStore.push(); else listsStore.sync(); } });
  function wlRender() {
    wlTablePublish();
    wlListsPublish();
    if (!grid) return;
    const n = wl.length;
    const cnt = document.getElementById('m-count-watch');
    if (cnt) cnt.textContent = n ? `${n} ${n === 1 ? 'ativo' : 'ativos'}` : 'vazia';
    if (!n) {
      grid.innerHTML = `<div class="wl-empty"><i class="fas fa-star"></i><div><b>Sua watchlist está vazia.</b><span>Digite um código acima (PETR4, AAPL, BTC, IBOV, dólar…) ou toque na estrela de qualquer card da aba Mercado.</span></div></div>`;
      wlStars();
      return;
    }
    grid.innerHTML = wl.map(wlCardHTML).join('');
    // mostra na hora o último valor conhecido
    wl.forEach((it, i) => {
      const card = grid.children[i];
      const d = wlMemo[it.s] || (typeof marketDataCache !== 'undefined' && marketDataCache[it.s]) || (typeof storedMarket !== 'undefined' && storedMarket.data?.[it.s]);
      if (d && d.value !== undefined) { applyQuoteToCard(card, d, d.unit || ''); if (!wlMemo[it.s] && typeof markStale === 'function') markStale(card, d.ts || storedMarket?.timestamp); }
    });
    wlDecorate();
    wlStars();
  }
  async function wlRefresh() {
    if (!wlReady || window.__mmLoggingOut || !grid || !wl.length || wlBusy) return;
    wlBusy = true;
    const tableOwner = wlUser, tableList = wlListId;
    wlTableFresh = new Set();
    wlTablePublish();
    document.getElementById('wl-refresh-btn')?.classList.add('busy');
    try {
      const r = await wlFetch(wl.map((x) => x.s));
      if (tableOwner !== wlUser || tableList !== wlListId || !wlReady || window.__mmLoggingOut) return;
      wlTableOwner = tableOwner;
      let changed = false;
      wl.forEach((it) => {
        const q = r[it.s];
        if (!q) return;
        wlMemo[it.s] = { ...q.v, quoteAt: q.v.ts, ts: Date.now() };
        wlTableFresh.add(it.s);
        if (typeof yahooMemo !== 'undefined' && !yahooMemo[it.s]) yahooMemo[it.s] = wlMemo[it.s];
        if (q.name && !it.n) { it.n = q.name; changed = true; }
      });
      if (changed) wlSave(false);
      [...grid.querySelectorAll('.wl-card')].forEach((card) => {
        const s = card.dataset.symbol, d = wlMemo[s];
        if (d) { applyQuoteToCard(card, d, ''); if (typeof markStale === 'function') markStale(card, null); }
        else {
          const old = marketDataCache?.[s];
          if (old && old.value !== undefined) { applyQuoteToCard(card, old, ''); if (typeof markStale === 'function') markStale(card, old.ts); }
          else applyQuoteToCard(card, null);
        }
        if (changed) { const it = wl.find((x) => x.s === s); const nm = card.querySelector('.qc-name'); if (it && nm) { nm.textContent = it.n || nice(s); card.setAttribute('aria-label', `Abrir o gráfico de ${it.n || nice(s)} (${nice(s)})`); } }
      });
      if (typeof saveMarketCache === 'function') saveMarketCache();
      wlLast = Date.now();
      const info = document.getElementById('wl-info');
      if (info) {
        const hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }), n = wlTableFresh.size;
        // ponto verde só quando chegaram cotações; sem nenhuma (ou só parte), ponto âmbar
        info.innerHTML = n === wl.length
          ? `<span class="dot"></span>Atualizado às <b>${hora}</b> · atualiza a cada 5 min com a aba aberta`
          : n ? `<span class="dot warn"></span>Atualizado às <b>${hora}</b> · ${n} de ${wl.length} ativos com cotação`
            : `<span class="dot warn"></span>Sem cotações na tentativa das <b>${hora}</b> · nova tentativa em 5 min com a aba aberta`;
      }
    } catch (e) {
      const info = document.getElementById('wl-info');
      if (info) info.innerHTML = `<span class="dot warn"></span>Não foi possível atualizar as cotações agora · nova tentativa em 5 min com a aba aberta`;
      [...grid.querySelectorAll('.wl-card')].forEach((card) => {
        const old = marketDataCache?.[card.dataset.symbol];
        if (old && old.value !== undefined && typeof markStale === 'function') markStale(card, old.ts);
        else if (!old) applyQuoteToCard(card, null);
      });
    } finally {
      wlBusy = false; document.getElementById('wl-refresh-btn')?.classList.remove('busy'); wlTablePublish();
      if ((tableOwner !== wlUser || tableList !== wlListId) && wlReady && !window.__mmLoggingOut && document.getElementById('watch-panel')?.classList.contains('active')) setTimeout(wlRefresh, 0);
    }
    wl3mEnsure().then(wlDecorate);
  }
  async function wlAdd(raw, name, quiet) {
    if (listsStore.prontaAtiva) { say('Esta é uma lista pronta e não muda. Para montar a sua, escolha ou crie outra lista no menu ⋯.', 'info'); return; }
    if (!listsStore.writable) { say(listsStore.migrating ? 'Preparando suas listas na conta. Aguarde a sincronização.' : 'Aguarde a identificação da conta. Se necessário, reabra o painel.', 'warning'); return; }
    const s = normSym(raw), targetOwner = wlUser, targetList = wlListId;
    if (!s) return;
    if (inWl(s)) { say(`${nice(s)} já está na watchlist`, 'info'); return; }
    if (wl.length >= WL_MAX) { say(`A watchlist aceita até ${WL_MAX} ativos`, 'warning'); return; }
    if (!name) {
      // confere se o código existe antes de adicionar
      const btn = document.getElementById('wl-add-btn'); btn?.classList.add('busy');
      try {
        const r = await wlFetch([s]);
        if (targetOwner !== wlUser || targetList !== wlListId || !listsStore.writable) { say('A lista mudou. Adicione o ativo novamente.', 'warning'); return; }
        if (!r[s]) { say(`Não encontrei "${raw}". Use o código do Yahoo (ex.: PETR4, AAPL, BTC, ^BVSP).`, 'warning'); return; }
        wlMemo[s] = { ...r[s].v, quoteAt: r[s].v.ts, ts: Date.now() };
        if (wlTableOwner !== wlUser) wlTableFresh = new Set();
        wlTableOwner = wlUser; wlTableFresh.add(s);
        name = r[s].name;
      } catch (e) { say('Sem conexão com o servidor de cotações agora. Tente de novo.', 'danger'); return; }
      finally { btn?.classList.remove('busy'); }
    }
    if (targetOwner !== wlUser || targetList !== wlListId || !listsStore.writable || inWl(s) || wl.length >= WL_MAX) return;
    wl.push({ s, n: (name || '').slice(0,80) });
    wlSave(); wlRender();
    if (!quiet) say(`${name || nice(s)} entrou na watchlist`, 'success');
    if (!wlMemo[s]) wlRefresh(); else wl3mEnsure().then(wlDecorate);
  }
  function wlRemove(s) {
    if (!listsStore.writable) return;
    if (listsStore.prontaAtiva) { say('Esta é uma lista pronta e não muda. Para montar a sua, escolha ou crie outra lista no menu ⋯.', 'info'); return; }
    const it = wl.find((x) => x.s === s);
    wl = wl.filter((x) => x.s !== s);
    wlSave(); wlRender();
    say(`${(it && it.n) || nice(s)} saiu da watchlist`, 'info');
  }

  // estrela nos demais cards (só ativos do Yahoo)
  function wlStars() {
    document.querySelectorAll('#market-panel .quote-card[data-symbol]:not(.wl-card)').forEach((card) => {
      const s = card.dataset.symbol;
      if (['selic', 'ipca', 'fred'].includes(s)) return;
      let b = card.querySelector('.wl-star');
      if (!b) {
        b = document.createElement('button');
        b.type = 'button'; b.className = 'wl-star'; b.dataset.wlstar = s;
        card.querySelector('.qc-badge')?.before(b);
      }
      const on = inWl(s);
      b.classList.toggle('on', on);
      b.title = on ? 'Tirar da watchlist' : 'Adicionar à watchlist';
      b.setAttribute('aria-label', b.title);
      b.innerHTML = `<i class="${on ? 'fas' : 'far'} fa-star"></i>`;
    });
  }

  // histórico de 3 meses dos ativos da watchlist (1 vez por dia, como o dos outros cards)
  let wl3 = null;
  try { wl3 = JSON.parse(localStorage.getItem(WL3_KEY) || 'null'); } catch (e) { wl3 = null; }
  const today = () => (typeof anaToday === 'function' ? anaToday() : new Date().toISOString().slice(0, 10));
  let wl3Busy = false;
  async function wl3mEnsure() {
    if (wl3Busy || !wl.length) return;
    if (!wl3 || wl3.day !== today()) wl3 = { day: today(), data: {} };
    const falta = wl.map((x) => x.s).filter((s) => !wl3.data[s] && !(typeof mkt3m !== 'undefined' && mkt3m?.data?.[s]) && !(typeof anaHist !== 'undefined' && anaHist?.data?.[s]));
    if (!falta.length) return;
    wl3Busy = true;
    try {
      for (let i = 0; i < falta.length; i += 45) {
        const j = await getJSON(`${PROXY}/history?symbols=${encodeURIComponent(falta.slice(i, i + 45).join(','))}`, 20000).catch(() => null);
        Object.entries(j || {}).forEach(([k, v]) => { if (v && Array.isArray(v.c) && v.c.length > 1) wl3.data[k] = v; });
      }
      try { localStorage.setItem(WL3_KEY, JSON.stringify(wl3)); } catch (e) { /* cheio */ }
    } finally { wl3Busy = false; }
  }
  function wl3Vals(sym) {
    const h = wl3?.data?.[sym];
    if (!h) return null;
    const t = h.t.slice(), c = h.c.slice(), live = wlMemo[sym];
    if (live && live.value != null && live.ts && typeof anaExchDay === 'function') {
      const lt = Math.floor(live.ts / 1000);
      if (anaExchDay(lt, h.off || 0) > anaExchDay(t[t.length - 1], h.off || 0)) { t.push(lt); c.push(live.value); }
      else if (lt >= t[t.length - 1]) c[c.length - 1] = live.value;
    }
    const cut = t[t.length - 1] - 91 * 86400;
    return c.filter((_, i) => t[i] >= cut);
  }
  // o desenho de 3 meses dos outros cards passa a enxergar também a watchlist
  if (typeof mkt3mVals === 'function') {
    const base = mkt3mVals;
    mkt3mVals = function (sym) { return base(sym) || wl3Vals(sym); };
  }
  function wlDecorate() {
    if (!grid || typeof anaSparkSVG !== 'function') return;
    grid.querySelectorAll('.wl-card').forEach((card) => {
      const vals = typeof mkt3mVals === 'function' ? mkt3mVals(card.dataset.symbol) : wl3Vals(card.dataset.symbol);
      let el = card.querySelector('.qc-3m');
      if (!vals || vals.length < 2) { el?.remove(); return; }
      if (!el) { el = document.createElement('div'); el.className = 'qc-3m'; card.querySelector('.qc-footer')?.before(el); }
      const r = (vals[vals.length - 1] / vals[0] - 1) * 100;
      el.title = 'Últimos 3 meses';
      el.innerHTML = `<span>3M</span>${anaSparkSVG(vals, 120, 16)}<span class="${anaCls(r)}">${anaPct(r, 1)}</span>`;
    });
  }

  if (grid) {
    const form = document.getElementById('wl-form');
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = document.getElementById('wl-input');
      const v = inp.value.trim();
      if (!v) { inp.focus(); return; }
      inp.value = '';
      const list = v.split(/[,;]+/).map((x) => x.trim()).filter(Boolean).slice(0, WL_MAX);
      const n0 = wl.length;
      list.reduce((p, x) => p.then(() => wlAdd(x, '', list.length > 1)), Promise.resolve())
        .then(() => { if (list.length > 1 && wl.length > n0) say(`${wl.length - n0} ${wl.length - n0 === 1 ? 'ativo entrou' : 'ativos entraram'} na watchlist`, 'success'); });
    });
    // estrela nos cards da aba Mercado: antes do clique geral dos cards (que atualiza a cotação)
    document.getElementById('market-panel')?.addEventListener('click', (e) => {
      const st = e.target.closest('[data-wlstar]');
      if (!st) return;
      e.stopPropagation();
      const s = st.dataset.wlstar;
      if (inWl(s)) wlRemove(s);
      else wlAdd(s, st.closest('.quote-card')?.querySelector('.qc-name')?.textContent || '');
    });
    const wp = document.getElementById('watch-panel');
    wp?.addEventListener('click', (e) => {
      const rm = e.target.closest('[data-wlrm]');
      if (rm) { e.stopPropagation(); wlRemove(rm.dataset.wlrm); return; }
      // clique num card da watchlist: abre o gráfico completo (como no site antigo)
      const card = e.target.closest('.wl-card');
      if (card) wlChart(card.dataset.symbol);
    });
    wp?.addEventListener('keydown', (e) => {
      const card = e.target.closest?.('.wl-card');
      if (card && e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); wlChart(card.dataset.symbol); }
    });
    document.getElementById('wl-refresh-btn')?.addEventListener('click', () => wlRefresh());
    // as estrelas acompanham os cards da aba Mercado quando eles são redesenhados
    if (typeof updateMarketPanel === 'function') {
      const prev = updateMarketPanel;
      updateMarketPanel = async function () {
        const r = await prev.apply(this, arguments);
        wlStars();
        return r;
      };
    }
    // cotações da watchlist: ao abrir a aba (se a última tiver mais de 1 min) e a cada 5 min com ela aberta
    const wpOn = () => wp?.classList.contains('active');
    const prevHook = window.__onTabSwitch;
    window.__onTabSwitch = (tabId) => {
      if (prevHook) prevHook(tabId);
      if (tabId === 'watch-panel' && Date.now() - wlLast > 60 * 1000) wlRefresh();
    };
    setInterval(() => { if (wpOn() && !document.hidden && Date.now() - wlLast >= 5 * 60 * 1000) wlRefresh(); }, 30 * 1000);
    wlRender();
    setTimeout(wlStars, 2500);
    wlSync();
  }

  /* ---- gráfico do ativo (TradingView), aberto ao clicar num card da watchlist ---- */
  // código do Yahoo -> código do TradingView
  const TV_MAP = {
    '^BVSP': 'BMFBOVESPA:IBOV', '^GSPC': 'SP:SPX', '^IXIC': 'NASDAQ:IXIC', '^NDX': 'NASDAQ:NDX', '^DJI': 'DJ:DJI', '^VIX': 'TVC:VIX',
    '^RUT': 'TVC:RUT', '^FTSE': 'TVC:UKX', '^GDAXI': 'XETR:DAX', '^FCHI': 'TVC:CXA', '^N225': 'TVC:NI225', '^HSI': 'TVC:HSI', '^STOXX50E': 'TVC:SX5E',
    '^TNX': 'TVC:US10Y', '^IRX': 'TVC:US03MY', '^FVX': 'TVC:US05Y', '^TYX': 'TVC:US30Y', 'DX-Y.NYB': 'TVC:DXY',
    'GC=F': 'COMEX:GC1!', 'SI=F': 'COMEX:SI1!', 'HG=F': 'COMEX:HG1!', 'CL=F': 'NYMEX:CL1!', 'BZ=F': 'TVC:UKOIL', 'NG=F': 'NYMEX:NG1!',
    'ZS=F': 'CBOT:ZS1!', 'ZC=F': 'CBOT:ZC1!', 'ZW=F': 'CBOT:ZW1!', 'KC=F': 'ICEUS:KC1!', 'SB=F': 'ICEUS:SB1!', 'CC=F': 'ICEUS:CC1!',
    'BRL=X': 'FX_IDC:USDBRL', 'EURBRL=X': 'FX_IDC:EURBRL',
    'ES=F': 'CME_MINI:ES1!', 'NQ=F': 'CME_MINI:NQ1!', 'YM=F': 'CBOT_MINI:YM1!', 'RTY=F': 'CME_MINI:RTY1!', 'TIO=F': 'SGX:FEF1!',
    '^GSPTSE': 'TSX:TSX', '^MXX': 'BMV:ME', '^MERV': 'BCBA:IMV', '^IBEX': 'BME:IBC', '^SSMI': 'SIX:SMI', '^AEX': 'EURONEXT:AEX', 'FTSEMIB.MI': 'INDEX:FTSEMIB',
    '^KS11': 'KRX:KOSPI', '^TWII': 'TWSE:TAIEX', '^AXJO': 'ASX:XJO', '^BSESN': 'BSE:SENSEX', '000001.SS': 'SSE:000001', '399001.SZ': 'SZSE:399001', 'EWZ': 'AMEX:EWZ'
  };
  function tvSym(s) {
    if (TV_MAP[s]) return TV_MAP[s];
    if (/\.SA$/.test(s)) return 'BMFBOVESPA:' + s.replace(/\.SA$/, '');
    let m = /^([A-Z0-9]+)-USD$/.exec(s);
    if (m) return `BINANCE:${m[1]}USDT`;
    m = /^([A-Z]{6})=X$/.exec(s);
    if (m) return (/BRL/.test(m[1]) ? 'FX_IDC:' : 'FX:') + m[1];
    m = /^([A-Z]{3})=X$/.exec(s);
    if (m) return `FX_IDC:USD${m[1]}`;
    return s.replace(/^\^/, '').replace(/=F$/, '1!');
  }
  let tvBox = null, tvLast = null;
  const historyView = new window.MMAssetHistory.Viewer((sym, r) => getJSON(`${PROXY}/history?symbols=${encodeURIComponent(sym)}${r ? '&r=' + r : ''}`, 20000), { longo: true });
  // ctx (opcional): { name, list } para abrir de outras abas (a Mesa usa); sem ctx, navega pela watchlist
  function wlChart(sym, ctx) {
    const list = (ctx && ctx.list) || wl;
    const it = list.find((x) => x.s === sym) || wl.find((x) => x.s === sym) || { s: sym, n: (ctx && ctx.name) || '' };
    const tv = tvSym(sym), light = document.body.classList.contains('light');
    const canEmbed = ctx?._source !== 'mesa' && window.MMAssetHistory.canEmbed(tv, sym);
    const mode = canEmbed ? ctx?._chartMode || window.MMAssetHistory.defaultMode(sym, tv) : 'history';
    if (!tvBox) {
      tvBox = document.createElement('div');
      tvBox.className = 'wlc';
      tvBox.hidden = true;
      tvBox.innerHTML = `<div class="wlc-scrim" data-wlc="close"></div>
        <div class="wlc-box" role="dialog" aria-modal="true" aria-labelledby="wlc-name">
          <header class="wlc-head"></header>
          <div class="wlc-fund" hidden></div>
          <div class="wlc-chart"></div>
        </div>`;
      document.body.appendChild(tvBox);
      tvBox.addEventListener('click', (e) => {
        const b = e.target.closest('[data-wlc]');
        if (!b) return;
        if (b.dataset.wlc === 'close') wlChartClose();
        else if (b.dataset.wlc === 'fund') abrirFundamentos(b.dataset.cvm);
        else if (b.dataset.wlc === 'history' || b.dataset.wlc === 'tradingview') wlChart(tvBox.dataset.sym, { ...(tvBox._ctx || {}), list: tvBox._list, _chartMode: b.dataset.wlc });
        else if (b.dataset.wlc === 'prev' || b.dataset.wlc === 'next') {
          const L = tvBox._list || wl;
          const i = L.findIndex((x) => x.s === tvBox.dataset.sym);
          const n = L[(i + (b.dataset.wlc === 'next' ? 1 : -1) + L.length) % L.length];
          if (n) wlChart(n.s, tvBox._ctx);
        }
      });
      document.addEventListener('keydown', (e) => {
        if (!tvBox || tvBox.hidden) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); wlChartClose(); }
        else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) {
          tvBox.querySelector(`[data-wlc="${e.key === 'ArrowRight' ? 'next' : 'prev'}"]`)?.click();
        }
      }, true);
    }
    tvBox.dataset.sym = sym;
    tvBox._list = list; tvBox._ctx = ctx || null;
    const d = wlMemo[sym] || (ctx && ctx.quote && ctx.quote(sym)) || (typeof marketDataCache !== 'undefined' && marketDataCache[sym]) || null;
    const has = d && d.value != null && !isNaN(d.value);
    const chg = has && d.change != null && !isNaN(d.change) ? d.change : null;
    const price = has ? (typeof fmtNumber === 'function' ? fmtNumber(d.value, { min: 2, max: d.value < 10 ? 4 : 2 }) : d.value.toFixed(2)) : '—';
    tvBox.querySelector('.wlc-head').innerHTML = `
      <div class="wlc-id"><b id="wlc-name">${esc(it.n || nice(sym))}</b><span>${esc(nice(sym))} · ${mode === 'history' ? 'Histórico diário' : 'TradingView ' + esc(tv)}</span></div>
      <div class="wlc-q"><b>${price}</b>${chg == null ? '<em class="na">—</em>' : `<em class="${chg >= 0 ? 'up' : 'dn'}">${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%</em>`}</div>
      <span class="sp"></span>
      ${canEmbed ? `<div class="wlc-modes" role="group" aria-label="Tipo de gráfico"><button type="button" class="wlc-b" data-wlc="history" aria-pressed="${mode === 'history'}">Histórico</button><button type="button" class="wlc-b" data-wlc="tradingview" aria-pressed="${mode === 'tradingview'}">Avançado</button></div>` : ''}
      ${list.length > 1 ? `<button type="button" class="wlc-b" data-wlc="prev" title="Ativo anterior (seta esquerda)" aria-label="Ativo anterior"><i class="fas fa-chevron-left"></i></button>
      <button type="button" class="wlc-b" data-wlc="next" title="Próximo ativo (seta direita)" aria-label="Próximo ativo"><i class="fas fa-chevron-right"></i></button>` : ''}
      <a class="wlc-b wlc-ext" href="https://br.tradingview.com/chart/?symbol=${encodeURIComponent(tv)}" target="_blank" rel="noopener" title="Abrir no TradingView"><i class="fas fa-external-link-alt"></i><span>TradingView</span></a>
      <button type="button" class="wlc-b" data-wlc="close" title="Fechar (Esc)" aria-label="Fechar"><i class="fas fa-times"></i></button>`;
    // gráfico avançado do TradingView (o mesmo do site antigo): diário, média móvel, troca de ativo, detalhes e notícias
    const box = tvBox.querySelector('.wlc-chart');
    historyView.destroy();
    if (mode === 'history') { tvLast = null; box.replaceChildren(); }
    else if (tvLast !== `${tv}|${light}`) {
      box.innerHTML = '<div class="tradingview-widget-container" style="height:100%;width:100%"><div class="tradingview-widget-container__widget" style="height:100%;width:100%"></div></div><div class="wlc-load">Carregando gráfico…</div>';
      const sc = document.createElement('script');
      sc.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
      sc.async = true;
      sc.textContent = JSON.stringify({
        autosize: true, symbol: tv, interval: 'D', timezone: 'America/Sao_Paulo', theme: light ? 'light' : 'dark', style: '1', locale: 'br',
        allow_symbol_change: true, details: true, hotlist: false, calendar: false, withdateranges: true, hide_side_toolbar: false,
        studies: ['STD;SMA'], support_host: 'https://www.tradingview.com'
      });
      sc.onerror = () => { if (tvBox.hidden || tvBox.dataset.sym !== sym || tvBox._ctx?._chartMode === 'history') return; wlChart(sym, { ...(ctx || {}), list, _chartMode: 'history' }); };
      box.querySelector('.tradingview-widget-container').appendChild(sc);
      tvLast = `${tv}|${light}`;
    }
    if (tvBox.hidden) {
      tvBox._focus = document.activeElement;
      tvBox.hidden = false;
      document.body.classList.add('wlc-open');
      requestAnimationFrame(() => tvBox.classList.add('on'));
      setTimeout(() => tvBox.querySelector('[data-wlc="close"].wlc-b')?.focus(), 60);
    }
    if (mode === 'history') historyView.show(box, sym, it.n || nice(sym), light);
    faixaFundamentos(sym, has ? d.value : null);
  }

  /* Ação da B3 na janela do gráfico: resumo dos fundamentos (dados da CVM, mesmos da aba Fundamentos) e atalho para a aba.
     Indicadores de preço (P/L, dividend yield) só quando a empresa tem uma classe de ação, para não misturar ON e PN. */
  const FUND_RAW = 'https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/fundamentos/';
  let fundIdx = null; const fundDocs = new Map();
  const jsonOuNada = (u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  async function fundamentosDe(tk) {
    const idx = await (fundIdx ||= jsonOuNada(FUND_RAW + 'index.json'));
    if (!idx || !Array.isArray(idx.empresas)) { fundIdx = null; return null; }
    const e = idx.empresas.find((x) => (x.tickers || []).includes(tk));
    if (!e) return null;
    if (!fundDocs.has(e.cvm)) fundDocs.set(e.cvm, jsonOuNada(FUND_RAW + encodeURIComponent(e.cvm) + '.json'));
    const doc = await fundDocs.get(e.cvm);
    if (!doc) fundDocs.delete(e.cvm);
    return doc;
  }
  async function faixaFundamentos(sym, preco) {
    const el = tvBox.querySelector('.wlc-fund');
    if (!el) return;
    const m = /^([A-Z]{4}\d{1,2})\.SA$/.exec(sym || '');
    el.hidden = true; el.replaceChildren();
    if (!m) return;
    const f = await fundamentosDe(m[1]);
    if (!f || !el.isConnected || tvBox.hidden || tvBox.dataset.sym !== sym) return;
    const ok = (v) => v != null && isFinite(v);
    const n = (v, dd = 1) => v.toLocaleString('pt-BR', { minimumFractionDigits: dd, maximumFractionDigits: dd });
    const brl = (v) => { const a = Math.abs(v), sg = v < 0 ? '−' : ''; return a >= 1e9 ? `${sg}R$ ${n(a / 1e9, 1)} bi` : `${sg}R$ ${n(a / 1e6, 0)} mi`; };
    const t = f.ttm || {}, b = f.balanco || {};
    const q = f.acoes, umaClasse = q && (q.on > 0) !== (q.pn > 0);
    const mcap = umaClasse && ok(preco) ? preco * (q.on + q.pn) : null;
    const itens = [
      ['Lucro 12 meses', ok(t.lucro) ? brl(t.lucro) : '—'],
      ['ROE', ok(t.lucro) && b.pl > 0 ? n(t.lucro / b.pl * 100) + '%' : '—'],
      ['Margem líquida', ok(t.lucro) && t.receita > 0 ? n(t.lucro / t.receita * 100) + '%' : '—'],
    ];
    if (!f.financeira) itens.push(['Dív. líq./EBITDA', ok(b.div_liq) && t.ebitda > 0 ? n(b.div_liq / t.ebitda, 2) + 'x' : '—']);
    if (mcap) {
      itens.unshift(['P/L', t.lucro > 0 ? n(mcap / t.lucro) + 'x' : '—']);
      itens.push(['Dividend yield', ok(t.proventos) ? n(t.proventos / mcap * 100) + '%' : '—']);
    }
    const ref = t.ref || b.ref || '';
    const tri = ref ? (+ref.slice(5, 7) === 12 ? `ano de ${ref.slice(0, 4)}` : `${Math.ceil(+ref.slice(5, 7) / 3)}º tri/${ref.slice(0, 4)}`) : '';
    const doc = b.doc && /^https:\/\/[\w.-]*cvm\.gov\.br\//.test(b.doc) ? `<a class="wlc-fdoc" href="${esc(/NumeroSequencialDocumento=(\d+)/.test(b.doc) ? 'https://www.rad.cvm.gov.br/ENET/frmGerenciaPaginaFRE.aspx?NumeroSequencialDocumento=' + RegExp.$1 + '&CodigoTipoInstituicao=2' : b.doc)}" target="_blank" rel="noopener" title="Documento original entregue à CVM">documento na CVM</a>` : '';
    el.innerHTML = `<span class="wlc-ft">Fundamentos <small>${esc(tri)}</small></span>
      ${itens.map(([k, v]) => `<span class="wlc-fi"><small>${esc(k)}</small><b>${esc(v)}</b></span>`).join('')}
      <span class="sp"></span>${doc}
      <button type="button" class="wlc-b" data-wlc="fund" data-cvm="${esc(f.cvm)}">Ver tudo em Fundamentos</button>`;
    el.hidden = false;
  }
  function abrirFundamentos(cvm) {
    if (!cvm) return;
    try { const k = 'fund_prefs_v1', p = JSON.parse(localStorage.getItem(k) || '{}') || {}; localStorage.setItem(k, JSON.stringify({ ...p, cvm, view: 'empresa' })); } catch (e) { /* padrão */ }
    wlChartClose();
    if (typeof window.__fundAbrir === 'function') window.__fundAbrir(cvm);
    if (typeof switchTab === 'function') switchTab('fund-panel');
  }
  window.openAssetChart = (sym, name, list, quote, source) => wlChart(sym, { _source: source, name, list: list && list.length ? list : [{ s: sym, n: name }], quote });
  function wlChartClose() {
    if (!tvBox || tvBox.hidden) return;
    historyView.destroy(); tvLast = null;
    tvBox.querySelector('.wlc-chart').replaceChildren();
    tvBox.classList.remove('on');
    document.body.classList.remove('wlc-open');
    setTimeout(() => { tvBox.hidden = true; }, 180);
    tvBox._focus?.focus?.();
  }

  css.textContent += `
  .wl-head-form { display:flex; gap:6px; margin-left:auto; }
  .wl-head-form input { width:220px; height:32px; padding:0 10px; border-radius:9px; font-size:12.5px; text-transform:uppercase; }
  .wl-head-form input::placeholder { text-transform:none; }
  .wl-head-form button { height:32px; display:inline-flex; align-items:center; gap:6px; }
  .wl-head-form button.busy i, #wl-refresh-btn.busy i { animation:spin .8s linear infinite; }
  #wl-info b { color:var(--text-2); font-weight:600; }
  #watch-panel .market-section { margin-top:6px; }
  .wl-card { cursor:pointer; }
  .wl-card:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .wlc { position:fixed; inset:0; z-index:8500; }
  .wlc-scrim { position:absolute; inset:0; background:rgba(3,6,12,.6); opacity:0; transition:opacity .18s; }
  .wlc.on .wlc-scrim { opacity:1; }
  .wlc-box { position:absolute; inset:4vh 4vw; display:flex; flex-direction:column; background:var(--surface); border:1px solid var(--line-2); border-radius:16px; overflow:hidden; box-shadow:var(--shadow-lg);
    opacity:0; transform:scale(.98); transition:opacity .18s, transform .18s; }
  .wlc.on .wlc-box { opacity:1; transform:none; }
  .wlc-head { display:flex; align-items:center; flex-wrap:wrap; gap:8px 16px; padding:12px 14px 12px 18px; border-bottom:1px solid var(--line); }
  .wlc-head .sp { flex:1; }
  .wlc-id { display:flex; flex-direction:column; min-width:0; }
  .wlc-id b { font-size:16px; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .wlc-id span { font:11px 'JetBrains Mono', monospace; color:var(--text-3); }
  .wlc-q { display:flex; align-items:baseline; gap:10px; font-family:'JetBrains Mono', monospace; }
  .wlc-q b { font-size:20px; color:var(--text); font-variant-numeric:tabular-nums; }
  .wlc-q em { font-style:normal; font-size:13px; font-weight:600; }
  .wlc-q em.up { color:var(--pos-ink); } .wlc-q em.dn { color:var(--neg); } .wlc-q em.na { color:var(--text-3); }
  .wlc-b { display:inline-flex; align-items:center; gap:7px; height:34px; min-width:34px; justify-content:center; padding:0 10px; border:1px solid var(--line); border-radius:9px; background:var(--surface-2); color:var(--text-2); font:inherit; font-size:12.5px; cursor:pointer; text-decoration:none; }
  .wlc-b:hover { color:var(--text); border-color:var(--line-2); }
  .wlc-chart { position:relative; flex:1; min-height:0; }
  .wlc-fund { display:flex; align-items:center; flex-wrap:wrap; gap:6px 18px; padding:8px 14px 8px 18px; border-bottom:1px solid var(--line); background:color-mix(in srgb, var(--surface-2) 60%, transparent); }
  .wlc-fund[hidden] { display:none; }
  .wlc-ft { font-size:10.5px; font-weight:700; letter-spacing:.1em; text-transform:uppercase; color:var(--text-2); }
  .wlc-ft small { font-weight:500; letter-spacing:0; text-transform:none; color:var(--text-3); margin-left:4px; }
  .wlc-fi { display:flex; flex-direction:column; line-height:1.2; }
  .wlc-fi small { font-size:10.5px; color:var(--text-3); }
  .wlc-fi b { font:600 13px 'JetBrains Mono', monospace; color:var(--text); }
  .wlc-fund .sp { flex:1; }
  .wlc-fdoc { font-size:11.5px; color:var(--accent-ink); }
  @media (max-width: 640px) { .wlc-fund { gap:6px 12px; padding:8px 10px 8px 14px; } .wlc-fund .sp { display:none; } }
  .wlc-load { position:absolute; inset:0; display:grid; place-items:center; color:var(--text-3); font-size:13px; pointer-events:none; z-index:0; text-align:center; padding:20px; }
  .wlc-chart .tradingview-widget-container { position:relative; z-index:1; }
  .wlc-load a { pointer-events:auto; color:var(--accent-ink); }
  body.wlc-open { overflow:hidden; }
  @media (max-width: 640px) { .wlc-box { inset:0; border-radius:0; } .wlc-ext span { display:none; } .wlc-head { padding:10px 10px 10px 14px; } .wlc-q b { font-size:17px; } }
  .wl-empty { grid-column:1 / -1; display:flex; align-items:center; gap:14px; padding:16px 18px; border:1px dashed var(--line-2); border-radius:14px; color:var(--text-3); font-size:12.5px; }
  .wl-empty > i { font-size:18px; color:var(--accent-ink); }
  .wl-empty b { display:block; color:var(--text-2); font-size:13px; margin-bottom:2px; }
  .wl-x, .wl-star { border:0; background:transparent; color:var(--text-3); cursor:pointer; padding:2px 4px; margin-right:4px; font-size:11px; line-height:1; border-radius:6px; }
  .wl-x { opacity:0; transition:opacity .15s; }
  .wl-card:hover .wl-x, .wl-x:focus-visible { opacity:1; }
  .wl-x:hover { color:var(--neg); }
  .wl-star { opacity:0; transition:opacity .15s, color .15s; }
  .quote-card:hover .wl-star, .wl-star:focus-visible, .wl-star.on { opacity:1; }
  .wl-star:hover, .wl-star.on { color:var(--accent-ink); }
  @media (hover: none) { .wl-x { opacity:.7; } .wl-star { opacity:.55; } }
  .quote-card .qc-head { align-items:flex-start; }
  .quote-card .qc-head > .wl-x, .quote-card .qc-head > .wl-star { margin-left:auto; }
  @media (max-width: 640px) {
    #watch-section .market-section-head { flex-wrap:wrap; }
    .wl-head-form { width:100%; margin-left:0; }
    .wl-head-form input { flex:1; width:auto; min-width:0; }
  }
  `;

  /* =========================================================
     2. RESUMO SEMANAL (arquivo resumo-semanal.txt)
     ========================================================= */
  const RS_LOCAL = 'trader_resumo_semanal_v1';
  const noEmoji = (s) => s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, '').replace(/\s{2,}/g, ' ').trim();
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[\s(“"])\*([^*\n]+?)\*(?=[\s.,;:!?)”"]|$)/g, '$1<i>$2</i>');
  // transforma o texto em blocos: título, dias (com bolinha verde/vermelha), seções e parágrafos
  function rsParse(txt) {
    const lines = String(txt || '').replace(/\r\n?/g, '\n').split('\n');
    const out = { title: '', intro: [], days: [], blocks: [] };
    let cur = null;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const mood = /^\u{1F534}/u.test(line) ? 'dn' : /^\u{1F7E2}/u.test(line) ? 'up' : /^\u{1F7E1}/u.test(line) ? 'eq' : '';
      const clean = noEmoji(line);
      const head = /^\*\*([^*]+)\*\*$/.exec(clean);
      if (!out.title && head) { out.title = head[1]; continue; }
      if (head) {
        cur = { h: head[1], mood, p: [] };
        out.blocks.push(cur);
        // 09/12/2026: só dias viram etiqueta (antes qualquer título com bolinha, como "Ibovespa" ou "Lá fora", entrava junto)
        if (/feira|s[áa]bado|domingo/i.test(head[1]) || /\(\d{1,2}\/\d{1,2}\)/.test(head[1])) out.days.push({ h: head[1].replace(/\s*\(.*\)$/, ''), date: (/\(([^)]+)\)/.exec(head[1]) || [])[1] || '', mood, i: out.blocks.length - 1 });
        continue;
      }
      if (cur) cur.p.push(clean); else out.intro.push(clean);
    }
    return out;
  }
  function rsWhats(txt) {
    return String(txt || '').replace(/\r\n?/g, '\n')
      .replace(/(^|[\s(“"])\*([^*\n]+?)\*(?=[\s.,;:!?)”"]|$)/g, '$1_$2_')
      .replace(/\*\*(.+?)\*\*/g, '*$1*')
      .replace(/\n{3,}/g, '\n\n').trim();
  }
  // data de fim da semana escrita no título ("Semana de 29 de Setembro a 3 de Outubro de 2025")
  const RS_MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  function rsTitleDate(title) {
    const m = [...String(title || '').matchAll(/(\d{1,2})\s+de\s+([a-zà-ú]+)\s+de\s+(\d{4})/gi)].pop()
      || [...String(title || '').matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g)].pop();
    if (!m) return null;
    const mes = /^\d+$/.test(m[2]) ? +m[2] - 1 : RS_MESES.indexOf(m[2].toLowerCase().replace('marco', 'março'));
    if (mes < 0 || mes > 11) return null;
    const dt = new Date(+m[3], mes, +m[1], 12);
    return isNaN(dt) ? null : dt;
  }
  let rsTxt = '', rsSrc = '', rsDate = null, rsEdit = false, rsLoaded = false;
  let rsHist = [], rsAnt = null, rsShownTitle = '';
  // só o administrador edita; o que ele publica vai para todos (07/11/2026)
  const rsAdmin = () => !!(window.__conta && window.__conta.admin);
  window.addEventListener('mm-conta', () => { if (rsLoaded && !rsEdit) rsRender(); });
  const rsRoot = document.getElementById('rs-root');
  let rsBox = null;
  if (rsRoot) {
    rsBox = document.createElement('section');
    rsBox.className = 'rs-card';
    rsBox.id = 'rs-card';
    rsRoot.replaceChildren(rsBox);
  }
  function rsRender() {
    if (!rsBox) return;
    if (!rsTxt && !rsEdit) {
      rsBox.innerHTML = rsLoaded ? `
        <div class="rs-top"><span class="rs-kicker"><i class="fas fa-book-open"></i> Resumo semanal</span><span class="sp"></span>
          ${rsAdmin() ? '<button type="button" class="rs-ic" data-rs="edit"><i class="fas fa-pen"></i><span>Escrever</span></button>' : ''}</div>
        <p class="rs-lead">Nenhum resumo publicado ainda.</p>`
        : '<div class="ind-boot">Carregando resumo semanal…</div>';
      return;
    }
    if (rsEdit) {
      rsBox.innerHTML = `
        <div class="rs-top"><span class="rs-kicker"><i class="fas fa-pen"></i> Editar resumo semanal</span></div>
        <p class="rs-help">Cole o texto da semana. A primeira linha em <b>**negrito**</b> vira o título; os dias (<b>🔴 **Segunda-feira (06/10)**</b>, com bolinha vermelha, verde ou amarela) viram as etiquetas do topo. Ao publicar, o texto vale na hora para todos os assinantes.</p>
        <textarea id="rs-ta" spellcheck="true">${esc(rsTxt)}</textarea>
        <div class="rs-actions">
          <button type="button" class="btn-sm rs-pri" data-rs="save"><i class="fas fa-check"></i> Publicar para todos</button>
          <button type="button" class="btn-sm" data-rs="cancel">Cancelar</button>
        </div>`;
      setTimeout(() => document.getElementById('rs-ta')?.focus(), 30);
      return;
    }
    const ant = rsAnt != null ? rsHist[rsAnt] : null;   // resumo de uma semana anterior aberto pela lista
    const d = rsParse(ant ? ant.txt : rsTxt);
    const pubD = ant ? new Date(ant.ts) : rsDate;
    const when = pubD ? pubD.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
    // idade do resumo: pela data do título; sem ela, pela data de publicação do arquivo
    const ref = rsTitleDate(d.title) || pubD;
    const refTxt = ref ? ref.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
    const dias = ref ? Math.floor((Date.now() - ref.getTime()) / 86400000) : null;
    const velho = !ant && dias != null && dias > 10;
    rsShownTitle = d.title;
    const body = `
      <div class="rs-body">
        ${d.intro.map((p) => `<p>${inline(p)}</p>`).join('')}
        ${d.blocks.map((b, i) => `<div class="rs-blk" id="rs-b${i}"><h4>${b.mood ? `<i class="rs-dot ${b.mood}"></i>` : ''}${inline(b.h)}</h4>${b.p.map((p) => `<p>${inline(p)}</p>`).join('')}</div>`).join('')}
      </div>`;
    rsBox.innerHTML = `
      <div class="rs-top">
        <span class="rs-kicker"><i class="fas fa-newspaper"></i> Resumo semanal</span>
        ${when ? `<span class="rs-tag">publicado em ${when}</span>` : ''}
        <span class="sp"></span>
        <a class="rs-ic" href="/semana" target="_blank" rel="noopener" title="Relatório da semana com gráficos, para ler ou baixar em PDF"><i class="fas fa-chart-bar"></i><span>Relatório</span></a>
        <button type="button" class="rs-ic" data-rs="copy" title="Copiar no formato do WhatsApp"><i class="fab fa-whatsapp"></i><span>Copiar</span></button>
        ${rsAdmin() ? '<button type="button" class="rs-ic" data-rs="edit" title="Editar o texto da semana (só o administrador)"><i class="fas fa-pen"></i><span>Editar</span></button>' : ''}
      </div>
      ${ant ? `<p class="rs-ant" role="note"><i class="fas fa-history"></i> Você está lendo um resumo anterior. <button type="button" class="rs-link" data-rs="atual">Voltar ao resumo atual</button></p>` : ''}
      <h3 class="rs-title">${inline(d.title || 'Resumo da semana')}</h3>
      ${velho ? `<p class="rs-old" role="note"><i class="fas fa-exclamation-triangle"></i> Resumo antigo: ${rsTitleDate(d.title) ? 'semana encerrada em' : 'publicado em'} ${refTxt}, há ${dias} dias. Não reflete o mercado desta semana.</p>` : ''}
      <div id="rs-pl-slot">${plHTML(d.title)}</div>
      ${d.days.length ? `<div class="rs-days">${d.days.map((x) => `<button type="button" class="rs-day ${x.mood}" data-rsday="${x.i}"><i class="rs-dot ${x.mood}"></i>${esc(x.h.replace(/-feira/i, ''))}${x.date ? `<em>${esc(x.date)}</em>` : ''}</button>`).join('')}</div>` : ''}
      ${body}`;
  }
  async function rsLoad() {
    let pub = '', pubDate = null;
    try {
      const r = await fetchT(`resumo-semanal.txt?t=${Math.floor(Date.now() / 600000)}`, {}, 10000);
      if (r.ok) {
        pub = (await r.text()).trim();
        const lm = r.headers.get('last-modified');
        if (lm && !isNaN(Date.parse(lm))) pubDate = new Date(lm);
        if (/<html|<!doctype/i.test(pub.slice(0, 200))) pub = '';   // hospedagem devolveu a página no lugar do arquivo
      }
    } catch (e) { /* sem arquivo publicado */ }
    // o texto que o administrador publica pelo site (guardado na conta) vale sobre o arquivo, se for mais novo
    let conta = null;
    try { const r = await fetchT('/api/resumo-semanal', { credentials: 'same-origin', cache: 'no-store' }, 10000); if (r.ok) conta = await r.json(); } catch (e) { conta = null; }
    if (conta && conta.txt && (!pub || !pubDate || conta.ts > pubDate.getTime())) { rsTxt = conta.txt; rsSrc = 'conta'; rsDate = new Date(conta.ts); }
    else if (pub) { rsTxt = pub; rsSrc = 'file'; rsDate = pubDate; }
    rsLoaded = true;
    rsRender();
  }
  rsBox?.addEventListener('click', (e) => {
    const day = e.target.closest('[data-rsday]');
    if (day) {
      const el = document.getElementById(`rs-b${day.dataset.rsday}`);
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); }
      return;
    }
    const b = e.target.closest('[data-rs]');
    if (!b) return;
    const a = b.dataset.rs;
    if (a === 'copy') {
      const t = rsWhats(rsAnt != null ? rsHist[rsAnt].txt : rsTxt);
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => say('Resumo semanal copiado no formato do WhatsApp', 'success'), () => say('Não foi possível copiar', 'danger'));
    }
    else if (a === 'edit') { if (rsAdmin()) { rsAnt = null; rsEdit = true; rsRender(); } }
    else if (a === 'atual') { rsAnt = null; plWeek = null; rsRender(); rsBox.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    else if (a === 'plretry') { plState = 'idle'; plLoad(); }
    else if (a === 'plweek') { plWeek = b.dataset.w; plSlot(); }
    else if (a === 'plcopy') {
      const t = plWhats();
      if (!t) { say('Placar ainda não carregado', 'warning'); return; }
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => say('Placar copiado no formato do WhatsApp', 'success'), () => say('Não foi possível copiar', 'danger'));
    }
    else if (a === 'cancel') { rsEdit = false; rsRender(); }
    else if (a === 'save') {
      const v = document.getElementById('rs-ta').value.trim();
      if (!v) { say('O texto está vazio', 'warning'); return; }
      b.disabled = true;
      fetch('/api/admin/resumo-semanal', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rsSrc === 'file' && rsTxt && rsTxt !== v ? { txt: v, anterior: rsTxt, anteriorTs: rsDate ? rsDate.getTime() : null } : { txt: v }) })
        .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok || !j.ok) throw new Error(j.erro || 'Não foi possível publicar'); return j; })
        .then((j) => { rsTxt = v; rsSrc = 'conta'; rsDate = new Date(j.ts); rsEdit = false; plWeek = null; rsRender(); hsLoad(true); say('Resumo publicado para todos', 'success'); })
        .catch((err) => { b.disabled = false; say(err.message || 'Não foi possível publicar', 'danger'); });
    }
  });
  /* ---------------------------------------------------------
     2b. COMPLEMENTOS DO RESUMO SEMANAL (29/11/2026)
     Placar da semana: variação de Ibovespa, dólar, juros, bolsas lá fora e commodities, tirada dos
       fechamentos diários (historico/fechamentos.json e curva.json, gravados pelo robô no GitHub).
       Mostra a semana do título do resumo; se o resumo estiver antigo, oferece também a última semana.
     Agenda da próxima semana: os eventos de alto impacto do calendário (mesmo feed da aba Calendário).
     Semanas anteriores: os resumos que o administrador já publicou (guardados no servidor).
     Tudo carrega só quando a aba é aberta, para não gastar chamadas à toa.
     --------------------------------------------------------- */
  const RS_RAW = 'https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/historico/';
  // [símbolo, nome, grupo, tipo, casas, prefixo, sufixo]; tipo p = preço (variação em %), j = taxa em % (variação em pontos-base), b = nível em pontos-base
  const PL_ITENS = [
    ['^BVSP', 'Ibovespa', 'br', 'p', 0, '', ' pts'], ['BRL=X', 'Dólar', 'br', 'p', 4, 'R$ ', ''], ['IFIX.SA', 'IFIX', 'br', 'p', 0, '', ' pts'],
    ['PRE', 'Prefixado', 'br', 'j', 2, '', '%'], ['CDS_BR_5A', 'CDS Brasil 5 anos', 'br', 'b', 0, '', ' pts'],
    ['^GSPC', 'S&P 500', 'ex', 'p', 0, '', ' pts'], ['^IXIC', 'Nasdaq', 'ex', 'p', 0, '', ' pts'], ['^TNX', 'Treasury 10 anos', 'ex', 'j', 2, '', '%'], ['^VIX', 'VIX', 'ex', 'p', 1, '', ''],
    ['BZ=F', 'Petróleo Brent', 'co', 'p', 2, 'US$ ', ''], ['GC=F', 'Ouro', 'co', 'p', 0, 'US$ ', ''], ['BTC-USD', 'Bitcoin', 'co', 'p', 0, 'US$ ', '']
  ];
  const PL_GRUPOS = [['br', 'Brasil'], ['ex', 'Lá fora'], ['co', 'Commodities e cripto']];
  const SP = 'America/Sao_Paulo';
  const hoje = () => new Date().toLocaleDateString('sv-SE', { timeZone: SP });
  const addD = (k, n) => { const [y, m, d] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n, 12)).toISOString().slice(0, 10); };
  const segunda = (k) => addD(k, -((new Date(k + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const dm = (k) => `${k.slice(8, 10)}/${k.slice(5, 7)}`;
  const isoLocal = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  const num = (v, c) => v.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });
  let plSeries = null, plPre = '', plState = 'idle', plWeek = null, plView = null;

  async function plLoad() {
    if (plState !== 'idle') return;
    plState = 'loading'; plSlot();
    try {
      const [f, c] = await Promise.all([
        getJSON(`${RS_RAW}fechamentos.json?t=${Math.floor(Date.now() / 3600000)}`, 20000),
        getJSON(`${RS_RAW}curva.json?t=${Math.floor(Date.now() / 3600000)}`, 25000).catch(() => null)
      ]);
      const s = { ...(f && f.s) };
      // prefixado mais longo sem cupom que existe no último dia da curva (hoje, Prefixado 2032)
      const dias = c && c.dias ? Object.keys(c.dias).sort() : [];
      const ult = dias.length ? c.dias[dias[dias.length - 1]] : [];
      const pre = ult.filter((x) => /^Tesouro Prefixado \d{4}$/.test(x[0])).sort((a, b) => a[0].localeCompare(b[0])).pop();
      if (pre) {
        plPre = pre[0].replace('Tesouro ', '');
        s.PRE = dias.slice(-120).map((k) => [k, (c.dias[k].find((x) => x[0] === pre[0]) || [])[1]]).filter((x) => isFinite(x[1]));
      }
      plSeries = s; plState = 'ok';
    } catch (e) { plState = 'erro'; }
    plSlot();
  }
  // variação de cada item na semana que contém o dia "fim": último fechamento da semana contra o último da semana anterior
  function plCalc(fim) {
    // 09/12/2026: semana de segunda a sexta e base no último fechamento até a sexta anterior. O bitcoin negocia no
    // fim de semana; com a base no sábado ele mostrava +12,4% numa semana em que caiu 1,3% contra a sexta.
    const mon = segunda(fim), sun = addD(mon, 4), sexAnt = addD(mon, -3);
    const out = [];
    for (const [sym, nome, g, tipo, casas, pre, suf] of PL_ITENS) {
      const pts = (plSeries[sym] || []).filter((x) => x && isFinite(x[1]));
      const sem = pts.filter((x) => x[0] >= mon && x[0] <= sun);
      const base = pts.filter((x) => x[0] <= sexAnt).pop();
      if (!sem.length || !base) continue;
      const fimV = sem[sem.length - 1][1], b = base[1];
      const chg = tipo === 'p' ? (fimV / b - 1) * 100 : tipo === 'j' ? (fimV - b) * 100 : fimV - b;
      out.push({ sym, nome: sym === 'PRE' ? plPre : nome, g, tipo, casas, pre, suf, v: fimV, chg, spark: [b, ...sem.map((x) => x[1])] });
    }
    const ib = (plSeries['^BVSP'] || []).filter((x) => x[0] >= mon && x[0] <= sun);
    const d0 = ib.length ? ib[0][0] : mon, d1 = ib.length ? ib[ib.length - 1][0] : addD(mon, 4);
    const parcial = d1 < addD(mon, 4) && hoje() <= addD(mon, 4);
    return { mon, d0, d1, parcial, itens: out };
  }
  const chgTxt = (x) => {
    const a = Math.abs(x.chg);
    // 09/12/2026: o que arredonda para zero sai sem sinal (antes aparecia "−0,0%")
    const zero = x.tipo === 'p' ? a < 0.05 : a < 0.5;
    const sg = zero ? '' : x.chg > 0 ? '+' : '−';
    return x.tipo === 'p' ? `${sg}${num(a, 1)}%` : `${sg}${num(a, 0)} pb`;
  };
  function sparkSVG(v) {
    const lo = Math.min(...v), hi = Math.max(...v), r = hi - lo || 1;
    const pts = v.map((y, i) => `${(i / (v.length - 1 || 1) * 60).toFixed(1)},${(17 - (y - lo) / r * 16).toFixed(1)}`).join(' ');
    return `<svg class="rs-sp" viewBox="0 0 60 18" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  }
  function plHTML(title) {
    if (plState === 'idle' || plState === 'loading') return '<div class="rs-pl rs-pl-boot">Carregando o placar da semana…</div>';
    if (plState === 'erro' || !plSeries) return '<div class="rs-pl rs-pl-boot">Não foi possível carregar o placar agora. <button type="button" class="rs-link" data-rs="plretry">Tentar de novo</button></div>';
    const ultimo = ((plSeries['^BVSP'] || []).slice(-1)[0] || [])[0];
    if (!ultimo) return '';
    const td = rsTitleDate(title);
    const semTitulo = td ? segunda(isoLocal(td)) : null;
    const temTitulo = semTitulo && (plSeries['^BVSP'] || []).some((x) => x[0] < semTitulo) && semTitulo <= ultimo;
    if (rsAnt != null && !temTitulo) return '';   // resumo anterior a todos os fechamentos guardados
    const semUlt = segunda(ultimo);
    const opcoes = [];
    // 09/12/2026: com a semana atual ainda pela metade, entra também a última semana completa (antes ela sumia)
    const semPass = addD(semUlt, -7), ultParcial = plCalc(ultimo).parcial;
    if (temTitulo) opcoes.push(['t', addD(semTitulo, 4), 'Semana do resumo']);
    if (ultParcial && semPass !== semTitulo && (plSeries['^BVSP'] || []).some((x) => x[0] < semPass)) opcoes.push(['p', addD(semPass, 4), 'Semana passada']);
    if (!temTitulo || semTitulo !== semUlt) opcoes.push(['u', ultimo, ultParcial ? 'Semana atual' : 'Última semana']);
    // resumo atual e antigo: começa pela última semana; resumo da semana ou um anterior aberto: pela semana do texto
    const velho = td && rsAnt == null && (Date.now() - td.getTime()) / 86400000 > 10;
    const esc1 = opcoes.find((o) => o[0] === plWeek) || (velho ? opcoes.find((o) => o[0] === 'p') || opcoes.find((o) => o[0] === 'u') : null) || opcoes[0];
    const r = plCalc(esc1[1]);
    plView = r;
    if (!r.itens.length) return '';
    const chips = opcoes.length > 1 ? `<div class="rs-pl-ws" role="group" aria-label="Semana do placar">${opcoes.map((o) => {
      const s = plCalc(o[1]);
      return `<button type="button" class="rs-pl-w${o === esc1 ? ' on' : ''}" data-rs="plweek" data-w="${o[0]}" aria-pressed="${o === esc1}">${esc(o[2])} <em>${dm(s.d0)} a ${dm(s.d1)}</em></button>`;
    }).join('')}</div>` : '';
    const grupos = PL_GRUPOS.map(([g, nomeG]) => {
      const it = r.itens.filter((x) => x.g === g);
      if (!it.length) return '';
      return `<div class="rs-pl-g"><h5>${esc(nomeG)}</h5><div class="rs-pl-row">${it.map((x) => {
        const cls = x.chg > 0 ? 'up' : x.chg < 0 ? 'dn' : '';
        return `<div class="rs-pl-it ${cls}"><span class="n">${esc(x.nome)}</span><span class="v">${esc(x.pre)}${num(x.v, x.casas)}${esc(x.suf)}</span><span class="c">${chgTxt(x)}</span>${sparkSVG(x.spark)}</div>`;
      }).join('')}</div></div>`;
    }).join('');
    return `<div class="rs-pl">
      <div class="rs-pl-h"><span class="rs-pl-t">Placar da semana</span><span class="rs-tag">${dm(r.d0)} a ${dm(r.d1)}${r.parcial ? ' · parcial' : ''}</span><span class="sp"></span>
        <button type="button" class="rs-ic" data-rs="plcopy" title="Copiar o placar no formato do WhatsApp"><i class="fab fa-whatsapp"></i><span>Copiar placar</span></button></div>
      ${chips}${grupos}
      <p class="rs-pl-f">Fechamento do último pregão da semana contra o da semana anterior. Juros e CDS em pontos-base (pb). Fontes: Tesouro Direto e provedores de mercado.</p>
    </div>`;
  }
  function plSlot() { const el = document.getElementById('rs-pl-slot'); if (el) el.innerHTML = plHTML(rsShownTitle); }
  function plWhats() {
    if (!plView || !plView.itens.length) return '';
    const r = plView;
    const blocos = PL_GRUPOS.map(([g, nomeG]) => {
      const it = r.itens.filter((x) => x.g === g);
      return it.length ? `*${nomeG}*\n${it.map((x) => `${x.chg > 0 ? '▲' : x.chg < 0 ? '▼' : '•'} ${x.nome}: ${x.pre}${num(x.v, x.casas)}${x.suf} (${chgTxt(x)})`).join('\n')}` : '';
    }).filter(Boolean);
    return `*Placar da semana* (${dm(r.d0)} a ${dm(r.d1)}${r.parcial ? ', parcial' : ''})\n\n${blocos.join('\n\n')}\n\n_Variação contra o fechamento da semana anterior. Juros em pontos-base._`;
  }

  // agenda: o mesmo feed da aba Calendário (app.js); só eventos de alto impacto e os de médio impacto do Brasil
  const AG_PAIS = { BRL: 'Brasil', USD: 'EUA', EUR: 'Europa', CNY: 'China' };
  let agState = 'idle', agDias = [], agTs = 0;
  async function agLoad() {
    if (agState === 'loading') return;
    if (typeof loadCalendarFeed !== 'function') { agState = 'erro'; agRender(); return; }
    agState = 'loading'; agRender();
    try {
      const feed = await loadCalendarFeed();
      const h = hoje();
      const dias = [];
      for (let i = 0; i < 8; i++) { const k = addD(h, i); if (![0, 6].includes(new Date(k + 'T12:00:00Z').getUTCDay())) dias.push(k); }
      // feriado na B3 ou em Nova York (feriados.js)
      const fer = (k) => {
        const F = window.MMFeriados; if (!F) return '';
        const b3 = F.b3(k), ny = F.nyse(k);
        return [b3 && `B3: ${b3.abre ? `${b3.nome}, abre às ${b3.abre}` : `${b3.nome}, fechada`}`, ny && `NY: ${ny.abre ? `${ny.nome}, abre às ${ny.abre}` : `${ny.nome}, fechada`}`].filter(Boolean).join(' · ');
      };
      agDias = dias.slice(0, 5).map((k) => {
        const vistos = new Set();
        const ev = (Array.isArray(feed) ? feed : [])
          .filter((e) => e && e.date && new Date(e.date).toLocaleDateString('sv-SE', { timeZone: SP }) === k && AG_PAIS[e.country]
            && (e.impact === 'High' || (e.impact === 'Medium' && e.country === 'BRL')) && !(typeof calIgnored === 'function' && calIgnored(e)))
          .map((e) => {
            const t = (typeof calTitle === 'function' ? calTitle(e.country, e.title) : e.title).replace(/\s*\((Mensal|Anual|Trimestral|ano a ano|[a-z]{3})\)/gi, '').trim();
            const hr = /T00:00:00-/.test(e.date) ? '' : new Date(e.date).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: SP });
            return { hr, pais: AG_PAIS[e.country], t, proj: e.forecast || '', alto: e.impact === 'High' };
          })
          .filter((x) => { const c = x.pais + x.t; if (vistos.has(c)) return false; vistos.add(c); return true; })
          .sort((a, b) => (a.hr || '99').localeCompare(b.hr || '99'));
        if (typeof COPOM_DECISIONS !== 'undefined' && COPOM_DECISIONS.includes(k) && !ev.some((x) => /copom|selic/i.test(x.t))) ev.push({ hr: '18:30', pais: 'Brasil', t: 'Decisão do Copom (Selic)', proj: '', alto: true });
        return { k, ev: ev.slice(0, 7), mais: Math.max(0, ev.length - 7), fer: fer(k) };
      });
      agState = 'ok';
    } catch (e) { agState = 'erro'; }
    agRender();
  }
  function agRender() {
    const el = document.getElementById('rs-ag');
    if (!el) return;
    const top = `<div class="rs-top"><span class="rs-kicker"><i class="fas fa-calendar-week"></i> Agenda dos próximos dias</span><span class="sp"></span>
      <button type="button" class="rs-ic" data-ag="copy" title="Copiar a agenda no formato do WhatsApp"><i class="fab fa-whatsapp"></i><span>Copiar</span></button>
      <button type="button" class="rs-ic" data-ag="cal" title="Abrir a aba Calendário"><i class="fas fa-calendar-alt"></i><span>Calendário</span></button></div>`;
    if (agState !== 'ok') { el.innerHTML = top + `<p class="rs-lead">${agState === 'erro' ? 'Não foi possível carregar a agenda agora.' : 'Carregando a agenda…'}</p>`; return; }
    const com = agDias.filter((d) => d.ev.length);
    if (!com.length) { el.innerHTML = top + '<p class="rs-lead">Nenhum evento de alto impacto nos próximos dias. A agenda da semana seguinte sai no domingo.</p>'; return; }
    const lbl = (k) => { const s = new Date(k + 'T12:00:00Z').toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'UTC' }); return s.charAt(0).toUpperCase() + s.slice(1); };
    el.innerHTML = top + `<div class="rs-ag-dias">${agDias.map((d) => `<div class="rs-ag-d"><h5>${esc(lbl(d.k))} <em>${dm(d.k)}</em>${d.fer ? ` <span class="rs-ag-f">${esc(d.fer)}</span>` : ''}</h5>
      ${d.ev.length ? `<ul>${d.ev.map((x) => `<li${x.alto ? ' class="alto"' : ''}><span class="h">${esc(x.hr || 'Dia')}</span><span class="p">${esc(x.pais)}</span><span class="t">${esc(x.t)}${x.proj ? ` <em>proj. ${esc(x.proj)}</em>` : ''}</span></li>`).join('')}</ul>${d.mais ? `<p class="rs-ag-m">e mais ${d.mais} no Calendário</p>` : ''}` : '<p class="rs-ag-m">Sem eventos de alto impacto.</p>'}</div>`).join('')}</div>
      <p class="rs-pl-f">Horário de Brasília. Alto impacto do Brasil, EUA, Europa e China, mais os de médio impacto do Brasil.</p>`;
  }

  // semanas anteriores: guardadas no servidor a cada publicação de uma semana nova
  let hsState = 'idle';
  async function hsLoad(force = false) {
    if (hsState === 'loading' || (hsState === 'ok' && !force)) return;
    hsState = 'loading'; hsRender();
    try {
      const r = await fetchT('/api/resumo-semanal?hist=1', { credentials: 'same-origin', cache: 'no-store' }, 10000);
      const j = r.ok ? await r.json() : null;
      rsHist = j && Array.isArray(j.itens) ? j.itens.filter((x) => x && typeof x.txt === 'string' && x.txt.trim()) : [];
      hsState = 'ok';
    } catch (e) { rsHist = []; hsState = 'erro'; }
    hsRender();
  }
  function hsRender() {
    const el = document.getElementById('rs-hs');
    if (!el) return;
    const top = '<div class="rs-top"><span class="rs-kicker"><i class="fas fa-history"></i> Semanas anteriores</span></div>';
    if (hsState !== 'ok') { el.innerHTML = top + `<p class="rs-lead">${hsState === 'erro' ? 'Não foi possível carregar os resumos anteriores.' : 'Carregando…'}</p>`; return; }
    const atual = rsParse(rsTxt).title;
    const lista = rsHist.map((x, i) => ({ i, t: rsParse(x.txt).title || 'Resumo da semana', ts: x.ts })).filter((x) => x.t !== atual);
    el.innerHTML = top + (lista.length
      ? `<ul class="rs-hs-l">${lista.map((x) => `<li><button type="button" data-hs="${x.i}"${rsAnt === x.i ? ' aria-current="true"' : ''}><span class="t">${inline(x.t)}</span><span class="d">publicado em ${new Date(x.ts).toLocaleDateString('pt-BR')}</span></button></li>`).join('')}</ul>`
      : '<p class="rs-lead">Os resumos aparecem aqui conforme as próximas semanas forem publicadas.</p>');
  }

  let rsSide = null;
  if (rsRoot) {
    rsSide = document.createElement('div');
    rsSide.className = 'rs-side';
    rsSide.innerHTML = '<section class="rs-card rs-mini" id="rs-ag"></section><section class="rs-card rs-mini" id="rs-hs"></section>';
    rsRoot.appendChild(rsSide);
    agRender(); hsRender();
    rsSide.addEventListener('click', (e) => {
      const h = e.target.closest('[data-hs]');
      if (h) { rsAnt = +h.dataset.hs; plWeek = null; rsEdit = false; rsRender(); hsRender(); rsBox?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      const b = e.target.closest('[data-ag]');
      if (!b) return;
      if (b.dataset.ag === 'cal') { document.getElementById('tab-calendar-panel')?.click(); return; }
      if (b.dataset.ag === 'copy') {
        if (typeof buildWeekAgendaText !== 'function') { say('Agenda indisponível', 'danger'); return; }
        // o clipboard precisa ser pedido no clique: o texto vai num ClipboardItem que espera a agenda
        const p = buildWeekAgendaText();
        const ok = () => say('Agenda copiada no formato do WhatsApp', 'success'), no = () => say('Não foi possível copiar', 'danger');
        if (window.ClipboardItem && navigator.clipboard?.write) navigator.clipboard.write([new ClipboardItem({ 'text/plain': p.then((t) => new Blob([t], { type: 'text/plain' })) })]).then(ok, () => p.then((t) => navigator.clipboard.writeText(t)).then(ok, no));
        else p.then((t) => navigator.clipboard.writeText(t)).then(ok, no);
      }
    });
    // carrega placar, agenda e semanas anteriores só quando a aba aparece
    const io = new IntersectionObserver((ents) => {
      if (!ents.some((x) => x.isIntersecting)) return;
      plLoad(); hsLoad();
      if (agState !== 'ok' || Date.now() - agTs > 30 * 60000) { agTs = Date.now(); agLoad(); }
    });
    io.observe(rsRoot);
  }

  rsLoad();

  css.textContent += `
  .rs-card { --rs-px:24px; max-width:980px; margin:0 auto 16px; padding:20px var(--rs-px); border:1px solid var(--line); border-radius:16px; background:radial-gradient(120% 160% at 0% 0%, var(--accent-soft), transparent 50%), var(--surface); }
  .rs-top { display:flex; align-items:center; flex-wrap:wrap; gap:8px 10px; }
  .rs-top .sp { flex:1; }
  .rs-kicker { font-size:10.5px; font-weight:700; letter-spacing:.12em; text-transform:uppercase; color:var(--accent-ink); display:inline-flex; gap:7px; align-items:center; }
  .rs-tag { font:11px 'JetBrains Mono', monospace; color:var(--text-3); border:1px solid var(--line); border-radius:99px; padding:2px 8px; }
  .rs-old { margin:10px 0 0; padding:9px 12px; border:1px solid var(--accent-line); border-radius:10px; background:var(--accent-soft); color:var(--text); font-size:12.5px; line-height:1.5; }
  .rs-old i { color:var(--accent-ink); margin-right:4px; }
  .rs-ic { display:inline-flex; align-items:center; gap:6px; border:1px solid var(--line); background:var(--surface-2); color:var(--text-2); font:inherit; font-size:12px; padding:5px 10px; border-radius:9px; cursor:pointer; }
  .rs-ic:hover { color:var(--text); border-color:var(--line-2); }
  .rs-title { margin:12px 0 0; font-size:20px; line-height:1.35; letter-spacing:-.01em; color:var(--text); }
  .rs-days { display:flex; flex-wrap:wrap; gap:6px; margin:14px calc(-1 * var(--rs-px)) 0; position:sticky; top:0; z-index:2; padding:8px var(--rs-px);
    background:var(--surface); border-top:1px solid var(--line); border-bottom:1px solid var(--line); }
  .rs-day { display:inline-flex; align-items:center; gap:7px; border:1px solid var(--line); background:var(--surface-2); color:var(--text-2); font:inherit; font-size:12px; font-weight:600; padding:5px 10px; border-radius:99px; cursor:pointer; }
  .rs-day em { font-style:normal; font:11px 'JetBrains Mono', monospace; color:var(--text-3); }
  .rs-day:hover { border-color:var(--line-2); color:var(--text); }
  .rs-dot { display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--text-3); flex:0 0 auto; }
  .rs-dot.up { background:var(--pos); box-shadow:0 0 0 3px color-mix(in srgb, var(--pos) 18%, transparent); }
  .rs-dot.dn { background:var(--neg); box-shadow:0 0 0 3px color-mix(in srgb, var(--neg) 18%, transparent); }
  .rs-dot.eq { background:var(--accent); }
  .rs-lead { margin:12px 0 0; font-size:13.5px; line-height:1.6; color:var(--text-2); max-width:90ch; }
  .rs-body { margin-top:8px; font-size:14.5px; line-height:1.75; color:var(--text-2); }
  .rs-blk { scroll-margin-top:70px; }
  .rs-body p { margin:0 0 10px; max-width:90ch; }
  .rs-body b { color:var(--text); }
  .rs-blk { margin-top:16px; padding:2px 0 0 12px; border-left:2px solid var(--line); transition:background .3s; border-radius:0 8px 8px 0; }
  .rs-blk.flash { background:var(--accent-soft); }
  .rs-blk h4 { margin:0 0 8px; font-size:14px; color:var(--text); display:flex; align-items:center; gap:8px; }
  .rs-more { margin-top:12px; border:0; background:none; color:var(--accent-ink); font:inherit; font-size:12.5px; font-weight:600; cursor:pointer; padding:0; display:inline-flex; gap:7px; align-items:center; }
  .rs-help { font-size:12px; line-height:1.55; color:var(--text-3); margin:10px 0; }
  #rs-ta { width:100%; min-height:300px; resize:vertical; padding:12px; font:12.5px/1.55 'JetBrains Mono', monospace; border-radius:10px; }
  .rs-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:10px; }
  .rs-actions .btn-sm { display:inline-flex; align-items:center; gap:7px; }
  .rs-actions .rs-pri { color:var(--accent-ink); border-color:var(--accent-line); }
  @media (max-width: 640px) { .rs-card { --rs-px:14px; padding:14px var(--rs-px); } .rs-ic span { display:none; } a.rs-ic { text-decoration:none; } .rs-title { font-size:16.5px; } .rs-body { font-size:14px; } }
  /* 29/11/2026: no celular, a data de publicação desce para a linha de baixo (antes o botão de editar quebrava sozinho numa linha);
     no tema Terminal, o título do resumo não fica em caixa alta (o tema põe todo h3 em maiúsculas e o título ocupava 3 linhas) */
  @media (max-width: 640px) { #rs-card > .rs-top::after { content:''; order:8; flex-basis:100%; } #rs-card > .rs-top > .rs-tag { order:9; } }
  html[data-term="on"] body .rs-card h3.rs-title { text-transform:none; letter-spacing:0; font-size:18px; color:var(--text) !important; }
  @media (max-width: 640px) { html[data-term="on"] body .rs-card h3.rs-title { font-size:15.5px; } }

  /* complementos: placar, agenda e semanas anteriores (29/11/2026) */
  .rs-ant { margin:10px 0 0; padding:9px 12px; border:1px solid var(--line); border-radius:10px; background:var(--surface-2); font-size:12.5px; color:var(--text-2); }
  .rs-ant i { color:var(--accent-ink); margin-right:4px; }
  .rs-link { border:0; background:none; padding:0; font:inherit; font-weight:600; color:var(--accent-ink); cursor:pointer; text-decoration:underline; text-underline-offset:2px; }
  .rs-pl { margin:14px 0 0; padding:14px 0 2px; border-top:1px solid var(--line); }
  .rs-pl-boot { font-size:12.5px; color:var(--text-3); padding-bottom:8px; }
  .rs-pl-h { display:flex; align-items:center; flex-wrap:wrap; gap:8px 10px; }
  .rs-pl-h .sp { flex:1; }
  .rs-pl-t { font-size:13px; font-weight:700; color:var(--text); }
  .rs-pl-ws { display:flex; flex-wrap:wrap; gap:6px; margin-top:10px; }
  .rs-pl-w { border:1px solid var(--line); background:var(--surface-2); color:var(--text-2); font:inherit; font-size:12px; font-weight:600; padding:5px 10px; border-radius:99px; cursor:pointer; }
  .rs-pl-w em { font-style:normal; font:11px 'JetBrains Mono', monospace; color:var(--text-3); margin-left:4px; }
  .rs-pl-w.on { border-color:var(--accent-line); color:var(--accent-ink); background:var(--accent-soft); }
  .rs-pl-g { margin-top:12px; }
  .rs-pl-g h5 { margin:0 0 6px; font-size:11.5px; font-weight:600; color:var(--text-3); }
  .rs-pl-row { display:grid; grid-template-columns:repeat(auto-fill, minmax(172px, 1fr)); gap:8px; }
  .rs-pl-it { display:grid; grid-template-columns:minmax(0,1fr) auto; grid-template-areas:'n n' 'v c' 'sp sp'; gap:3px 8px; align-items:baseline; padding:9px 11px 8px; border:1px solid var(--line); border-radius:11px; background:var(--surface-2); }
  .rs-pl-it .n { grid-area:n; font-size:12px; color:var(--text-2); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .rs-pl-it .v { grid-area:v; font:12.5px 'JetBrains Mono', monospace; color:var(--text); white-space:nowrap; }
  .rs-pl-it .c { grid-area:c; font:600 12.5px 'JetBrains Mono', monospace; white-space:nowrap; justify-self:end; color:var(--text-2); }
  .rs-pl-it .rs-sp { grid-area:sp; width:100%; height:16px; margin-top:3px; color:var(--text-3); }
  .rs-pl-it.up .c, .rs-pl-it.up .rs-sp { color:var(--pos); }
  .rs-pl-it.dn .c, .rs-pl-it.dn .rs-sp { color:var(--neg); }
  .rs-pl-f { margin:10px 0 0; font-size:11.5px; line-height:1.5; color:var(--text-3); }
  .rs-side { max-width:980px; margin:0 auto 16px; display:grid; grid-template-columns:minmax(0,1.35fr) minmax(0,1fr); gap:16px; align-items:start; }
  .rs-side .rs-card { margin:0; max-width:none; background:var(--surface); }
  .rs-ag-dias { margin-top:10px; display:grid; gap:12px; }
  .rs-ag-d h5 { margin:0 0 6px; font-size:13px; color:var(--text); display:flex; flex-wrap:wrap; align-items:baseline; gap:6px; }
  .rs-ag-d h5 em { font-style:normal; font:11px 'JetBrains Mono', monospace; color:var(--text-3); }
  .rs-ag-f { font-size:11px; font-weight:600; color:var(--accent-ink); }
  .rs-ag-d ul { list-style:none; margin:0; padding:0; }
  .rs-ag-d li { display:grid; grid-template-columns:44px 52px minmax(0,1fr); gap:8px; padding:5px 0; border-bottom:1px dashed var(--line); font-size:13px; color:var(--text-2); }
  .rs-ag-d li:last-child { border-bottom:0; }
  .rs-ag-d li.alto .t { color:var(--text); font-weight:600; }
  .rs-ag-d .h { font:12px 'JetBrains Mono', monospace; color:var(--text-3); white-space:nowrap; }
  .rs-ag-d .p { font-size:11.5px; color:var(--text-3); white-space:nowrap; }
  .rs-ag-d .t em { font-style:normal; font-weight:400; font-size:11.5px; color:var(--text-3); white-space:nowrap; }
  .rs-ag-m { margin:4px 0 0; font-size:12px; color:var(--text-3); }
  .rs-hs-l { list-style:none; margin:10px 0 0; padding:0; display:grid; gap:6px; }
  .rs-hs-l button { width:100%; text-align:left; display:grid; gap:2px; padding:9px 11px; border:1px solid var(--line); border-radius:10px; background:var(--surface-2); color:var(--text); font:inherit; cursor:pointer; }
  .rs-hs-l button:hover, .rs-hs-l button[aria-current] { border-color:var(--accent-line); }
  .rs-hs-l .t { font-size:13px; line-height:1.4; }
  .rs-hs-l .d { font-size:11.5px; color:var(--text-3); }
  @media (max-width: 760px) { .rs-side { grid-template-columns:minmax(0,1fr); } }
  @media (max-width: 640px) { .rs-side .rs-card { padding:14px; } .rs-pl-row { grid-template-columns:repeat(2, minmax(0,1fr)); } .rs-pl-it { padding:8px 9px 7px; } .rs-pl-it .v, .rs-pl-it .c { font-size:11.5px; } .rs-pl-h .rs-ic span { display:none; } }
  `;

  /* =========================================================
     3. FRASES (arquivo frases.json) abaixo das cotações do topo
     ========================================================= */
  const ticker = document.getElementById('ticker');
  let frases = [], fi = -1, fTimer = null, fBar = null;
  const fOn = () => true;   // frases sempre ligadas no topo (escolha do Severino, 24/10/2026)
  function fShow(step = 1) {
    if (!fBar || !frases.length) return;
    fi = fi < 0 ? Math.floor(Math.random() * frases.length) : (fi + step + frases.length) % frases.length;
    const raw = frases[fi], k = raw.lastIndexOf(' — ');
    const txt = k > 0 ? raw.slice(0, k) : raw, who = k > 0 ? raw.slice(k + 3) : '';
    const sp = fBar.querySelector('.qb-txt');
    sp.classList.remove('in'); void sp.offsetWidth;
    sp.innerHTML = `<span>${esc(noEmoji(txt))}</span>${who ? `<em>${esc(who)}</em>` : ''}`;
    sp.classList.add('in');
  }
  function fStart() {
    clearInterval(fTimer);
    fTimer = setInterval(() => { if (!document.hidden && !fBar?.matches(':hover')) fShow(1); }, 30000);
  }
  function fMount() {
    if (!ticker) return;
    if (!fOn()) { fBar?.remove(); fBar = null; clearInterval(fTimer); return; }
    if (fBar || !frases.length) return;
    fBar = document.createElement('div');
    fBar.className = 'qbanner';
    fBar.innerHTML = `<i class="fas fa-quote-left qb-ic" aria-hidden="true"></i><div class="qb-txt" aria-live="polite"></div>
      <button type="button" class="qb-btn" data-q="prev" title="Frase anterior" aria-label="Frase anterior"><i class="fas fa-chevron-left"></i></button>
      <button type="button" class="qb-btn" data-q="next" title="Próxima frase" aria-label="Próxima frase"><i class="fas fa-chevron-right"></i></button>`;
    // ao lado da marca, como no site antigo (sem a marca, cai abaixo da faixa)
    const right = document.querySelector('.topbar-right');
    if (right) right.before(fBar); else ticker.after(fBar);
    fBar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-q]');
      if (!b) return;
      if (b.dataset.q === 'next') { fShow(1); fStart(); }
      else if (b.dataset.q === 'prev') { fShow(-1); fStart(); }
      else if (b.dataset.q === 'off') {
        const p = prefs(); p.frasesTopo = 'off';
        try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (err) { /* nada */ }
        fMount();
        say('Frases escondidas. Para voltar: Ajustes > Painel.', 'info');
        window.dispatchEvent(new Event('prefs-changed'));
      }
    });
    fShow(1); fStart();
  }
  (async () => {
    try {
      const r = await fetchT('frases.json', {}, 10000);
      if (!r.ok) throw new Error('sem arquivo');
      const j = await r.json();
      frases = (Array.isArray(j) ? j : j.phrases || []).filter((x) => typeof x === 'string' && x.trim());
    } catch (e) { frases = []; }
    fMount();
  })();
  // Ajustes liga/desliga
  window.__frasesSync = fMount;
  window.addEventListener('storage', (e) => { if (e.key === PREFS_KEY) fMount(); });

  css.textContent += `
  .qbanner { display:flex; align-items:center; gap:8px; min-width:0; max-width:760px; justify-self:center; width:100%; padding:7px 6px 7px 14px;
    background:var(--surface); border:1px solid var(--line); border-left:3px solid var(--accent); border-radius:10px; color:var(--text-3); font-size:12.5px; }
  .topbar:has(> .qbanner) { grid-template-columns:auto minmax(0,1fr) auto; }
  /* para a frase caber ao lado da marca: subtítulo quebra em 2 linhas e a busca vira só o atalho */
  .topbar:has(> .qbanner) .brand { max-width:360px; }
  .topbar:has(> .qbanner) .brand-text .sub { flex-wrap:wrap; row-gap:3px; }
  .topbar:has(> .qbanner) .cmdk-hint { min-width:0; }
  .topbar:has(> .qbanner) .cmdk-hint .tx { display:none; }
  .qb-ic { color:var(--accent-ink); font-size:11px; opacity:.8; flex:0 0 auto; }
  .qb-txt { flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .qb-txt span { font-style:italic; color:var(--text-2); }
  .qb-txt em { font-style:normal; margin-left:8px; font-size:11.5px; color:var(--text-3); font-family:'JetBrains Mono', monospace; }
  .qb-txt em::before { content:'— '; }
  .qb-txt.in { animation:qbIn .5s ease; }
  @keyframes qbIn { from { opacity:0; transform:translateY(3px); } to { opacity:1; transform:none; } }
  .qbanner:hover .qb-txt { white-space:normal; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }
  .qb-btn { flex:0 0 auto; border:0; background:none; color:var(--text-3); cursor:pointer; width:22px; height:22px; border-radius:6px; font-size:10px; opacity:.6; }
  .qb-btn:hover { opacity:1; color:var(--text); background:var(--surface-2); }
  html[data-motion="off"] .qb-txt.in { animation:none; }
  .qb-btn { opacity:0; transition:opacity .15s; }
  .qbanner:hover .qb-btn, .qbanner:focus-within .qb-btn { opacity:.6; }
  .qbanner .qb-btn:hover { opacity:1; }
  @media (max-width: 1100px) { .topbar:has(> .qbanner) { grid-template-columns:minmax(0,1fr) auto; } .qbanner { grid-column:1 / -1; grid-row:2; max-width:none; } }
  @media (max-width: 640px) { .topbar:has(> .qbanner) { grid-template-columns:1fr; } .qbanner { grid-row:auto; font-size:12px; padding:6px 4px 6px 10px; } .qb-btn { opacity:.6; } .qb-btn[data-q="prev"] { display:none; } }
  `;

  /* =========================================================
     4. COTAÇÕES DO TOPO EM CARROSSEL CORRIDO (como o site antigo)
     Os itens originais (com ids) continuam sendo os atualizados pelo painel;
     uma cópia sem ids vem logo atrás para o giro não ter emenda.
     ========================================================= */
  if (ticker && !ticker.querySelector('.tk-track')) {
    const items = [...ticker.querySelectorAll(':scope > .item')];
    const track = document.createElement('div');
    track.className = 'tk-track';
    const grpA = document.createElement('div');
    grpA.className = 'tk-grp';
    items.forEach((it) => grpA.appendChild(it));
    const grpB = document.createElement('div');
    grpB.className = 'tk-grp tk-clone';
    grpB.setAttribute('aria-hidden', 'true');
    track.append(grpA, grpB);
    const vp = document.createElement('div');
    vp.className = 'tk-vp';
    vp.appendChild(track);
    ticker.prepend(vp);
    ticker.classList.add('tk-marquee');

    let syncQ = false;
    const sync = () => {
      syncQ = false;
      const c = grpA.cloneNode(true);
      c.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      c.querySelectorAll('[tabindex]').forEach((el) => el.setAttribute('tabindex', '-1'));
      grpB.replaceChildren(...c.childNodes);
      // velocidade constante (~45 px/s), qualquer que seja a largura
      const w = grpA.scrollWidth;
      if (w) track.style.setProperty('--tk-dur', `${Math.max(20, Math.round(w / 45))}s`);
    };
    const queue = () => { if (!syncQ) { syncQ = true; requestAnimationFrame(sync); } };
    new MutationObserver(queue).observe(grpA, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'title'] });
    window.addEventListener('resize', queue);
    sync();
    // clique na cópia faz o mesmo que no original
    grpB.addEventListener('click', (e) => {
      const it = e.target.closest('.item');
      const orig = it && grpA.querySelector(`.item[data-symbol="${it.dataset.symbol}"]`);
      if (orig) orig.click();
    });
  }

  css.textContent += `
  .ticker.tk-marquee { display:flex !important; align-items:center; gap:4px; overflow:hidden !important; padding:4px 4px 4px 0; -webkit-mask-image:none !important; mask-image:none !important; }
  .tk-marquee .tk-vp { flex:1; min-width:0; overflow:hidden;
    -webkit-mask-image:linear-gradient(90deg,transparent,#000 4%,#000 96%,transparent); mask-image:linear-gradient(90deg,transparent,#000 4%,#000 96%,transparent); }
  .tk-marquee .tk-track { display:flex; width:max-content; animation:tkRun var(--tk-dur, 60s) linear infinite; }
  .tk-marquee:hover .tk-track, .tk-marquee:focus-within .tk-track { animation-play-state:paused; }
  .tk-marquee .tk-grp { display:flex; flex:0 0 auto; align-items:center; }
  .tk-marquee .item { flex:0 0 auto; overflow:visible; position:relative; padding:5px 14px; }
  .tk-marquee .item + .item::before { content:''; position:absolute; left:0; top:50%; width:3px; height:3px; margin-top:-1.5px; border-radius:50%; background:var(--text-3); opacity:.5; }
  .tk-marquee .tk-grp + .tk-grp > .item:first-child::before { content:''; position:absolute; left:0; top:50%; width:3px; height:3px; margin-top:-1.5px; border-radius:50%; background:var(--text-3); opacity:.5; }
  .tk-marquee .refresh-btn { flex:0 0 auto; }
  @keyframes tkRun { from { transform:translateX(0); } to { transform:translateX(-50%); } }
  html[data-motion="off"] .tk-marquee .tk-clone { display:none; }
  html[data-motion="off"] .tk-marquee .tk-vp { overflow-x:auto; scrollbar-width:none; -webkit-mask-image:none; mask-image:none; }
  @media (prefers-reduced-motion: reduce) {
    .tk-marquee .tk-track { animation:none; }
    .tk-marquee .tk-clone { display:none; }
    .tk-marquee .tk-vp { overflow-x:auto; scrollbar-width:none; -webkit-mask-image:none; mask-image:none; }
  }
  @media (max-width: 640px) { .tk-marquee .item { padding:4px 10px; } }
  `;
})();
