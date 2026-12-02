/* Câmbio da Mesa (Cesta do DXY e Moedas emergentes).
   - Ao vivo: os pares que a Deriv transmite (WebSocket público, sem chave nem conta), um preço por segundo.
   - O resto: lote /quotes do worker (Yahoo) a cada 30 s; o worker guarda cada lote por até 60 s.
   A variação do dia de um par ao vivo usa o fechamento anterior do Yahoo. Sem esse fechamento, mostra só o preço. */
globalThis.MMForexLive = (() => {
  // símbolo do Yahoo usado na Mesa -> par da Deriv; inv = a Mesa mostra o inverso (USD/EUR = 1 / EUR/USD)
  const DERIV = Object.freeze({
    'EUR=X': { s: 'frxEURUSD', inv: true },
    'JPY=X': { s: 'frxUSDJPY' },
    'GBP=X': { s: 'frxGBPUSD', inv: true },
    'CAD=X': { s: 'frxUSDCAD' },
    'CHF=X': { s: 'frxUSDCHF' },
    'MXN=X': { s: 'frxUSDMXN' },
    'AUD=X': { s: 'frxAUDUSD', inv: true },
    // aba Mercado
    'EURUSD=X': { s: 'frxEURUSD' },
    'GBPUSD=X': { s: 'frxGBPUSD' },
    // metais à vista: não têm par no Yahoo; a variação é contra o fechamento diário da própria Deriv (00h GMT)
    '__xau': { s: 'frxXAUUSD', spot: true },
    '__xag': { s: 'frxXAGUSD', spot: true },
    '__xpt': { s: 'frxXPTUSD', spot: true },
    '__xpd': { s: 'frxXPDUSD', spot: true }
  });
  const YAHOO = Object.freeze(['BRL=X', 'MXN=X', 'CLP=X', 'COP=X', 'ARS=X', 'CNY=X', 'INR=X', 'ZAR=X', 'TRY=X', 'AUD=X', 'EURBRL=X',
    'EUR=X', 'JPY=X', 'GBP=X', 'CAD=X', 'SEK=X', 'CHF=X']);
  // par da Deriv -> símbolos da Mesa/Mercado que usam esse par (EUR/USD vale para EUR=X invertido e EURUSD=X direto)
  const DE_DERIV = {};
  for (const [k, v] of Object.entries(DERIV)) (DE_DERIV[v.s] ||= []).push(k);
  // DXY calculado (04/11/2026, Severino): fórmula oficial da ICE com as 5 moedas ao vivo e a coroa sueca do Yahoo (peso 4,2%)
  // DXY = 50,14348112 × EURUSD^-0,576 × USDJPY^0,136 × GBPUSD^-0,119 × USDCAD^0,091 × USDSEK^0,042 × USDCHF^0,036
  // (EUR=X e GBP=X aqui já são o inverso: USD/EUR e USD/GBP, por isso os expoentes ficam positivos)
  const DXY = 'DX-Y.NYB';
  const DXY_PESOS = Object.freeze({ 'EUR=X': 0.576, 'JPY=X': 0.136, 'GBP=X': 0.119, 'CAD=X': 0.091, 'CHF=X': 0.036 });
  const WS_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';
  const VELHO = 20000; // preço da Deriv sem atualizar há 20 s deixa de valer (mercado fechado ou conexão parada)

  // Capital.com (repasse do servidor do site em /api/capital/ws): USD/BRL, VIX, futuros e, desde 04/11/2026, índices à vista (CFD)
  const CAPITAL = Object.freeze(['BRL=X', '^VIX', 'GC=F', 'SI=F', 'HG=F', 'BZ=F', 'CL=F', 'NG=F', 'KC=F', 'ES=F', 'NQ=F', 'YM=F', 'RTY=F',
    '^N225', '^HSI', '^AXJO', '^GDAXI', '^FTSE', '^FCHI', '^STOXX50E', '^GSPC', '^DJI',
    // ETFs dos EUA da lista pronta da Watchlist (10/11/2026); valem também fora do pregão, enquanto a Capital negociar
    'SPY', 'VOO', 'QQQ', 'DIA', 'IWM', 'VTI', 'EEM', 'EFA', 'EWZ', 'FXI', 'SHY', 'IEF', 'TLT', 'LQD', 'HYG', 'GLD', 'SLV', 'USO', 'DBC',
    'SMH', 'XLK', 'XLF', 'XLE', 'XLV', 'VNQ', 'ONEQ', 'VGK', 'EWG', 'EWU', 'EWJ', 'EWA', 'EPP', 'EWY', 'EWT', 'INDA', 'BKF',
    // 02/12/2026: ações e ETFs da Mesa 2 (a mesma lista de ACOES_MESA2 em src/capital.js)
    'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AVGO', 'JPM', 'V', 'MA', 'NFLX', 'AMD', 'COST', 'WMT', 'XOM', 'UNH', 'LLY', 'ORCL', 'BAC', 'ARKK', 'TQQQ']);
  const CAP_VELHO = 10 * 60000; // preço da Capital parado há 10 min deixa de valer
  const POLL_VELHO = 3 * 60000; // lote do Yahoo não renovado há 3 min (aba parada): a Mesa volta aos dados dela

  class Client {
    // ref(símbolo) -> { v, c } do Yahoo que a Mesa já tem: escolhe o contrato certo e dá o fechamento anterior
    constructor({ enabled = true, onChange = () => {}, ref = () => null } = {}) {
      this.enabled = enabled;
      this.onChange = onChange;
      this.ref = ref;
      this.cap = null; this.capMapa = {}; this.capPreco = {}; this.capFixo = {}; this.capRetry = null; this.capTent = 0; this.capErro = '';
      this.active = false;
      this.socket = null;
      this.live = new Map();   // Deriv: símbolo Yahoo -> { value, ts, received }
      this.polled = new Map(); // Yahoo: símbolo -> { value, change, base, ts }
      this.spotBase = new Map(); // metais: símbolo -> fechamento do dia anterior na Deriv
      this.status = 'paused';
      this.pollTimer = null;
      this.pingTimer = null;
      this.retry = null;
      this.attempt = 0;
    }

    state() {
      return { status: this.status, count: [...this.live.keys()].filter((s) => this.liveQuote(s)).length };
    }

    liveQuote(symbol) {
      const q = this.live.get(symbol);
      return q && Date.now() - q.received <= VELHO ? q : null;
    }

    covers(symbol) { return symbol === DXY || symbol in DERIV || YAHOO.includes(symbol) || CAPITAL.includes(symbol); }

    // DXY só sai quando as 5 moedas estão ao vivo e há coroa sueca recente; senão a tela fica com o DXY do Yahoo
    dxyQuote() {
      let v = 50.14348112, ts = 0;
      for (const [s, w] of Object.entries(DXY_PESOS)) {
        const l = this.liveQuote(s);
        if (!l) return null;
        v *= l.value ** w; ts = Math.max(ts, l.ts);
      }
      // coroa sueca só da consulta recente ao Yahoo (até 3 min); sem ela o DXY volta ao do Yahoo (04/11/2026)
      const sek = this.pollFresco('SEK=X')?.value;
      if (!(sek > 0)) return null;
      v *= sek ** 0.042;
      const ant = this.dxyAnt;
      if (!ant || ant.v !== v) this.dxyAnt = { v, dir: ant ? Math.sign(v - ant.v) : 0 };
      const b = this.base(DXY), dir = this.dxyAnt.dir;
      return { symbol: DXY, value: v, change: b ? (v / b - 1) * 100 : null, ts, source: 'Calculado', direction: dir };
    }

    // contrato da Capital para o símbolo: aberto, recente e com preço até 3% do Yahoo (o mesmo contrato que o Yahoo mostra).
    // A escolha fica fixa enquanto o contrato continuar valendo; numa escolha nova, o vencimento mais próximo ganha
    // de um posterior que esteja só um pouco mais perto do Yahoo (o Yahoo pode estar atrasado alguns minutos).
    capQuote(symbol) {
      const eps = this.capMapa[symbol];
      if (!eps) return null;
      const r = this.pollFresco(symbol)?.value ?? this.ref(symbol)?.v;
      const ok = [];
      for (const e of eps) { // eps vem do servidor em ordem de vencimento
        const q = this.capPreco[e];
        if (!q || q.st !== 'TRADEABLE' || !(q.b > 0) || !(q.o > 0) || Date.now() - q.t > CAP_VELHO) continue;
        const mid = (q.b + q.o) / 2, d = r ? Math.abs(mid / r - 1) : (eps.length === 1 ? 0 : Infinity);
        if (d <= 0.03) ok.push({ e, mid, t: q.t, dir: q.dir || 0, d });
      }
      if (!ok.length) { delete this.capFixo[symbol]; return null; }
      const fixo = ok.find((x) => x.e === this.capFixo[symbol]);
      if (fixo) return fixo;
      const menor = Math.min(...ok.map((x) => x.d));
      const escolha = ok.find((x) => x.d <= menor + 0.005);
      this.capFixo[symbol] = escolha.e;
      return escolha;
    }
    pollFresco(symbol) {
      const p = this.polled.get(symbol);
      return p && Date.now() - p.recv <= POLL_VELHO ? p : null;
    }
    base(symbol) {
      const p = this.pollFresco(symbol);
      if (p && p.base) return p.base;
      const r = this.ref(symbol);
      return r && r.v > 0 && r.c != null && isFinite(r.c) ? r.v / (1 + r.c / 100) : null;
    }

    // o que a Mesa mostra: Deriv ao vivo, senão Capital ao vivo, senão o Yahoo
    quote(symbol) {
      if (symbol === DXY) return this.dxyQuote();
      const l = this.liveQuote(symbol), p = this.pollFresco(symbol);
      // 04/11/2026 (Severino): CFD só vale com o mercado do ativo aberto; fechado, fica o preço oficial (fechamento)
      let c = !l && this.capQuote(symbol);
      if (c) { try { if (window.MMMercadoAberto?.(symbol) === false) c = null; } catch (e) { /* sem a regra, segue o CFD */ } }
      if (c) {
        const b = this.base(symbol);
        return { symbol, value: c.mid, change: b ? (c.mid / b - 1) * 100 : null, ts: c.t, source: 'Capital.com', epic: c.e, direction: c.dir };
      }
      if (l) {
        const base = DERIV[symbol]?.spot ? this.spotBase.get(symbol) : this.base(symbol);
        const change = base ? (l.value / base - 1) * 100 : null;
        return { symbol, value: l.value, change, ts: l.ts, source: 'Deriv', direction: l.direction || 0 };
      }
      return p ? { symbol, value: p.value, change: p.change, ts: p.ts, source: 'Yahoo', direction: p.direction || 0 } : null;
    }

    emit(event) { this.onChange({ ...event, state: this.state() }); }

    setActive(value) {
      value = !!value && this.enabled;
      if (value === this.active) return;
      this.active = value;
      if (!value) { this.stop(); return; }
      this.startPoll();
      this.connect();
      this.capLigar();
    }

    capLigar() {
      if (!this.active || this.cap || typeof WebSocket === 'undefined' || !/^https?:$/.test(location.protocol)) return;
      let ws;
      try { ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/capital/ws'); } catch (_) { return; }
      this.cap = ws;
      ws.onmessage = (ev) => {
        if (this.cap !== ws) return;
        let m; try { m = JSON.parse(ev.data); } catch (_) { return; }
        if (m.tipo === 'mapa' || m.tipo === 'precos') {
          if (m.mapa) { this.capMapa = m.mapa; this.capFixo = {}; if (!Object.keys(m.mapa).length) this.capPreco = {}; }
          for (const [e, q] of Object.entries(m.precos || {})) this.capPreco[e] = { ...q, dir: 0 };
          this.capTent = 0; this.capErro = '';
          for (const s of Object.keys(this.capMapa)) this.emit({ type: 'quote', symbol: s, quote: this.quote(s) });
        } else if (m.tipo === 'q' && m.e) {
          const v = this.capPreco[m.e] || {};
          const mid = (m.b + m.o) / 2, old = v.b > 0 ? (v.b + v.o) / 2 : null;
          this.capPreco[m.e] = { b: m.b, o: m.o, t: m.t || Date.now(), st: m.st ?? v.st, dir: old && old !== mid ? Math.sign(mid - old) : 0 };
          for (const [s, eps] of Object.entries(this.capMapa)) if (eps.includes(m.e) && this.capQuote(s)?.e === m.e) this.emit({ type: 'quote', symbol: s, quote: this.quote(s) });
        } else if (m.tipo === 'erro') this.capErro = m.erro;
      };
      ws.onclose = ws.onerror = () => {
        if (this.cap !== ws) return;
        this.cap = null;
        if (!this.active) return;
        clearTimeout(this.capRetry);
        this.capRetry = setTimeout(() => { this.capRetry = null; this.capLigar(); }, Math.min(120000, 5000 * 2 ** Math.min(this.capTent++, 5)));
      };
    }

    stop() {
      this.closeSocket();
      clearTimeout(this.capRetry); this.capRetry = null;
      const c = this.cap; this.cap = null;
      if (c) { c.onmessage = c.onclose = c.onerror = null; try { c.close(); } catch (_) {} }
      clearTimeout(this.retry); this.retry = null;
      clearInterval(this.pollTimer); this.pollTimer = null;
      this.live.clear();
      this.status = 'paused';
      this.emit({ type: 'state' });
    }

    closeSocket() {
      clearInterval(this.pingTimer); this.pingTimer = null;
      const old = this.socket; this.socket = null;
      if (old) { old.onopen = old.onmessage = old.onclose = old.onerror = null; try { old.close(); } catch (_) {} }
    }

    connect() {
      if (!this.active || this.socket || typeof WebSocket === 'undefined') return;
      let ws;
      try { ws = new WebSocket(WS_URL); } catch (_) { this.reconnect(); return; }
      this.socket = ws;
      this.status = 'connecting';
      this.emit({ type: 'state' });
      ws.onopen = () => {
        if (this.socket !== ws) return;
        for (const [s, syms] of Object.entries(DE_DERIV)) {
          const spot = DERIV[syms[0]].spot;
          ws.send(JSON.stringify({ ticks: s, subscribe: 1 }));
          // velas diárias: a penúltima fecha o dia anterior
          if (spot) ws.send(JSON.stringify({ ticks_history: s, style: 'candles', granularity: 86400, count: 2, end: 'latest' }));
        }
        // a Deriv fecha conexões paradas: um ping a cada 30 s mantém aberta.
        // Na virada do dia em UTC (00h GMT, quando a vela diária fecha) pede de novo o fechamento dos metais.
        let dia = new Date().toISOString().slice(0, 10);
        this.pingTimer = setInterval(() => {
          try {
            ws.send('{"ping":1}');
            const hoje = new Date().toISOString().slice(0, 10);
            if (hoje !== dia) {
              dia = hoje;
              for (const [s, syms] of Object.entries(DE_DERIV)) if (DERIV[syms[0]].spot) { this.spotBase.delete(syms[0]); ws.send(JSON.stringify({ ticks_history: s, style: 'candles', granularity: 86400, count: 2, end: 'latest' })); }
            }
          } catch (_) {}
        }, 30000);
      };
      ws.onmessage = (ev) => {
        if (this.socket !== ws || typeof ev.data !== 'string' || ev.data.length > 8000) return;
        let m; try { m = JSON.parse(ev.data); } catch (_) { return; }
        if (m.msg_type === 'candles' && Array.isArray(m.candles) && m.candles.length >= 2) {
          const sym = DE_DERIV[m.echo_req?.ticks_history]?.[0], close = Number(m.candles[m.candles.length - 2].close);
          if (sym && isFinite(close) && close > 0) { this.spotBase.set(sym, close); if (this.liveQuote(sym)) this.emit({ type: 'quote', symbol: sym, quote: this.quote(sym) }); }
          return;
        }
        if (m.msg_type !== 'tick' || !m.tick) return; // erros (mercado fechado etc.) só deixam o Yahoo valendo
        const syms = DE_DERIV[m.tick.symbol];
        const raw = Number(m.tick.quote);
        if (!syms || !isFinite(raw) || raw <= 0) return;
        this.attempt = 0;
        if (this.status !== 'live') { this.status = 'live'; this.emit({ type: 'state' }); }
        for (const sym of syms) {
          const value = DERIV[sym].inv ? 1 / raw : raw;
          const prev = this.liveQuote(sym);
          const direction = prev && prev.value !== value ? Math.sign(value - prev.value) : 0;
          this.live.set(sym, { value, ts: (Number(m.tick.epoch) || Date.now() / 1000) * 1000, received: Date.now(), direction });
          this.emit({ type: 'quote', symbol: sym, quote: this.quote(sym) });
        }
        if (syms.some((s) => s in DXY_PESOS)) { const d = this.dxyQuote(); if (d) this.emit({ type: 'quote', symbol: DXY, quote: d }); }
      };
      ws.onerror = ws.onclose = () => { if (this.socket === ws) this.reconnect(); };
    }

    reconnect() {
      this.closeSocket();
      if (!this.active) return;
      this.status = 'reconnecting';
      this.emit({ type: 'state' });
      clearTimeout(this.retry);
      const wait = Math.min(60000, 2000 * 2 ** Math.min(this.attempt++, 5));
      this.retry = setTimeout(() => { this.retry = null; this.connect(); }, wait);
    }

    startPoll() {
      if (this.pollTimer) return;
      const run = async () => {
        if (!this.active) return;
        try {
          const proxy = (typeof CORS_PROXY !== 'undefined' && CORS_PROXY) || 'https://shrill-meadow-89c1.danilo-nillo.workers.dev';
          const res = await fetch(`${proxy}/quotes?symbols=${encodeURIComponent(YAHOO.join(','))}`);
          if (!res.ok) return;
          const json = await res.json();
          for (const s of YAHOO) {
            const meta = json[s]?.chart?.result?.[0]?.meta;
            if (meta?.regularMarketPrice == null || !isFinite(meta.regularMarketPrice)) continue;
            const value = meta.regularMarketPrice;
            const base = meta.chartPreviousClose ?? meta.previousClose ?? null;
            const change = base ? (value / base - 1) * 100 : null;
            const prev = this.polled.get(s);
            const direction = prev && prev.value !== value ? Math.sign(value - prev.value) : 0;
            this.polled.set(s, { value, change, base, ts: meta.regularMarketTime ? meta.regularMarketTime * 1000 : Date.now(), recv: Date.now(), direction });
            // par ao vivo: quem pisca é a Deriv; aqui só avisa os pares do Yahoo que mudaram
            if (direction !== 0 && !this.liveQuote(s)) this.emit({ type: 'quote', symbol: s, quote: this.quote(s) });
          }
        } catch (_) { /* fica o último valor */ }
      };
      run();
      this.pollTimer = setInterval(run, 30000);
    }
  }

    // um cliente só para a Mesa e a aba Mercado: uma conexão com a Deriv e uma com o servidor, não duas de cada
  const usuarios = new Map();
  let comum = null;
  function entrar(nome, { onChange = () => {}, ref = () => null } = {}) {
    if (!comum) comum = new Client({
      onChange: (e) => { for (const u of usuarios.values()) { try { u.onChange(e); } catch (_) {} } },
      ref: (s) => { for (const u of usuarios.values()) { const r = u.ref(s); if (r) return r; } return null; },
    });
    usuarios.set(nome, { onChange, ref, ativo: false });
    const c = comum;
    return {
      covers: (s) => c.covers(s), quote: (s) => c.quote(s), state: () => c.state(),
      setActive(v) { usuarios.get(nome).ativo = !!v; c.setActive([...usuarios.values()].some((u) => u.ativo)); },
    };
  }

  return { DERIV, YAHOO, CAPITAL, Client, entrar };
})();
