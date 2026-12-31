/* Mercado Macro: vitrine nova (30/11/2026), a partir de vitrine.js. Entrar e criar conta numa janela (não no topo),
   dois números grandes com o gráfico do dia ao passar o mouse, colunas densas, blocos com dados reais e, se a fonte
   das cotações falhar, o último dado salvo (neste aparelho) ou o último fechamento registrado pelo terminal, com selo.
   Base: vitrine da tela de login.
   Cotações reais pelo worker (/quotes), Selic e IPCA do Banco Central, fluxo da B3 e número de empresas
   pelos arquivos do robô no GitHub. Sem dado, mostra "—". Fotos do painel: /vitrine/fotos (robô vitrine.yml). */
(function () {
  'use strict';
  // de onde a pessoa chegou (só o site de origem), guardado na primeira página da visita; vai junto no pedido de acesso
  try { if (!sessionStorage.getItem('mm_origem')) { var qs = new URLSearchParams(location.search); sessionStorage.setItem('mm_origem', JSON.stringify({ ref: document.referrer, utm: qs.get('utm_source') || qs.get('origem') || (/[?&](gclid|gbraid|wbraid)=/.test(location.search + '&' + (qs.get('volta') || '')) ? 'google-anuncio' : '') })); } } catch (e) { /* sem armazenamento */ }
  var API = 'https://shrill-meadow-89c1.danilo-nillo.workers.dev';
  // visitantes sem login usam o worker da segunda conta da Cloudflare (terminal/vitrine-worker);
  // se ele falhar, cai no worker principal
  var VT = 'https://mercadomacro-vitrine.cota-cotacao10.workers.dev';
  var okJson = function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  var RAW = 'https://raw.githubusercontent.com/MercadoMacro/mercadomacro.github.io/main/terminal/';
  var reduz = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (id) { return document.getElementById(id); };
  /* visual 2 (aprovado em 11/12/2026): papel de gráfico + linha real do Ibovespa no topo */
  var VT2 = true;
  document.documentElement.classList.add('vt2');
  // linha real do Ibovespa (fechamentos do terminal) como marca d'água atrás do título
  function papel(l) {
    if (!VT2 || !l || l.length < 10) return;
    var h = document.querySelector('.nv-heroi'); if (!h || h.querySelector('.nv-papel')) return;
    var W = 1600, H = 640, top = 120, bot = 560, vs = l.map(function (x) { return x[1]; });
    var mn = Math.min.apply(null, vs), mx = Math.max.apply(null, vs), r = mx - mn || 1;
    var P = l.map(function (x, i) { return [i / (l.length - 1) * W, bot - (x[1] - mn) / r * (bot - top)]; });
    var d = 'M' + P[0][0].toFixed(1) + ' ' + P[0][1].toFixed(1);
    for (var i = 0; i < P.length - 1; i++) { // curva suave (Catmull-Rom) passando por todos os fechamentos
      var p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2;
      d += ' C' + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(1) + ' ' + (p1[1] + (p2[1] - p0[1]) / 6).toFixed(1) + ' ' + (p2[0] - (p3[0] - p1[0]) / 6).toFixed(1) + ' ' + (p2[1] - (p3[1] - p1[1]) / 6).toFixed(1) + ' ' + p2[0].toFixed(1) + ' ' + p2[1].toFixed(1);
    }
    var u = P[P.length - 1], dm = function (s) { return s.slice(8, 10) + '/' + s.slice(5, 7); };
    var el = document.createElement('div'); el.className = 'nv-papel'; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none"><defs><linearGradient id="vt2g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="rgba(240,185,11,.10)"/><stop offset="1" stop-color="rgba(240,185,11,0)"/></linearGradient></defs>' +
      '<path class="ar" d="' + d + ' L' + W + ' ' + H + ' L0 ' + H + 'Z"/><line class="gd" x1="0" x2="' + W + '" y1="' + u[1].toFixed(1) + '" y2="' + u[1].toFixed(1) + '"/>' +
      '<path class="ln" pathLength="1" d="' + d + '"/></svg>' +
      '<p class="nv-papel-leg"></p><i class="nv-papel-vl" hidden></i><i class="nv-papel-pt" hidden></i>';
    h.insertBefore(el, h.firstChild);
    // 31/12/2026 (Dante): gráfico interativo. Parado: último fechamento e variação no período.
    // Mouse em cima (ou toque no celular): linha vertical, ponto na curva e o fechamento daquele dia.
    // Escuta na seção inteira sem bloquear cliques; botões e links continuam funcionando.
    var leg = el.querySelector('.nv-papel-leg'), vl = el.querySelector('.nv-papel-vl'), pt = el.querySelector('.nv-papel-pt');
    var pts = function (v) { return Math.round(v).toLocaleString('pt-BR'); };
    var pct = function (a, b) { var x = (a / b - 1) * 100; return (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%'; };
    var cls = function (a, b) { return a > b ? 'up' : a < b ? 'dn' : ''; };
    var ult = l[l.length - 1], pri = l[0];
    function repouso() {
      vl.hidden = pt.hidden = true; el.classList.remove('ativo');
      leg.innerHTML = 'Ibovespa <b>' + pts(ult[1]) + '</b> <span class="' + cls(ult[1], pri[1]) + '">' + pct(ult[1], pri[1]) + '</span> desde ' + dm(pri[0]) + ' <em>· passe o mouse no gráfico</em>';
    }
    function mostra(clientX) {
      var r = el.getBoundingClientRect(); if (!r.width) return;
      var f = Math.min(1, Math.max(0, (clientX - r.left) / r.width)), i = Math.round(f * (l.length - 1));
      var x = P[i][0] / W * r.width, y = P[i][1] / H * r.height, ant = l[i - 1] || l[i];
      vl.style.transform = 'translateX(' + x.toFixed(1) + 'px)'; pt.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
      vl.hidden = pt.hidden = false; el.classList.add('ativo');
      leg.innerHTML = dm(l[i][0]) + '/' + l[i][0].slice(2, 4) + ' · Ibovespa <b>' + pts(l[i][1]) + '</b> <span class="' + cls(l[i][1], ant[1]) + '">' + pct(l[i][1], ant[1]) + ' no dia</span> · <span class="' + cls(l[i][1], pri[1]) + '">' + pct(l[i][1], pri[1]) + ' desde ' + dm(pri[0]) + '</span>';
    }
    repouso();
    var dentro = function (e) { var r = el.getBoundingClientRect(); return e.clientY >= r.top && e.clientY <= r.bottom; };
    h.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse' && dentro(e)) mostra(e.clientX); else if (e.pointerType === 'mouse') repouso(); });
    h.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') repouso(); });
    // no celular: toque fora de botão ou link mostra o dia; arrastar de lado percorre a curva sem atrapalhar a rolagem
    var tocando = false;
    h.addEventListener('pointerdown', function (e) { if (e.pointerType !== 'mouse' && dentro(e) && !e.target.closest('a,button,input,label')) { tocando = true; mostra(e.clientX); } });
    h.addEventListener('pointermove', function (e) { if (tocando && e.pointerType !== 'mouse') mostra(e.clientX); });
    var solta = function () { if (tocando) { tocando = false; setTimeout(repouso, 2500); } };
    h.addEventListener('pointerup', solta); h.addEventListener('pointercancel', solta);
  }
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  // chamada "E tem mais: role…" some quando a pessoa começa a rolar (31/12/2026)
  (function () {
    var r = document.querySelector('.nv-rolar'); if (!r) return;
    var f = function () { r.classList.toggle('sumiu', window.scrollY > 120); };
    window.addEventListener('scroll', f, { passive: true }); f();
  }());

  /* ---------------- acesso (entrar / pedir acesso) ---------------- */
  var tE = $('t-entrar'), tC = $('t-cad'), fE = $('f-entrar'), fC = $('f-cad');
  var quemAbriu = null;
  function abrir(cad, origem) {
    quemAbriu = origem || document.activeElement;
    $('pronto').hidden = true; $('forms').hidden = false;
    aba(cad, false);
    $('modal').hidden = false; document.documentElement.style.overflow = 'hidden';
    setTimeout(function () { (cad ? fC : fE).querySelector('input').focus({ preventScroll: true }); }, 30);
    if (cad && typeof tsCarregar === 'function') tsCarregar();
  }
  function fechar() {
    $('modal').hidden = true; document.documentElement.style.overflow = '';
    if (quemAbriu && quemAbriu.focus) quemAbriu.focus({ preventScroll: true });
  }
  function aba(cad, foco) {
    tE.setAttribute('aria-selected', !cad); tC.setAttribute('aria-selected', cad);
    $('p-entrar').hidden = cad; $('p-cad').hidden = !cad;
    $('auth-t').textContent = cad ? 'Crie sua conta' : 'Entre no terminal';
    $('auth-s').textContent = cad ? 'Leva menos de um minuto. Depois você escolhe o plano.' : 'Já tem conta? Entre com seu e-mail e senha.';
    if (foco) (cad ? fC : fE).querySelector('input').focus({ preventScroll: true });
  }
  tE.onclick = function () { aba(false, true); };
  tC.onclick = function () { aba(true, true); };
  // sessão encerrada porque a conta entrou em outro aparelho (limite de 2 ao mesmo tempo)
  if (/[?&]aparelho=1/.test(location.search)) {
    abrir(false);
    var av = fE.querySelector('.vt-msg');
    av.className = 'vt-msg erro';
    av.textContent = 'Sua conta foi aberta em outro aparelho. Cada conta pode ficar conectada em até 2 aparelhos ao mesmo tempo. Entre de novo para continuar aqui.';
  }
  // veio de um link que pede login (ex.: Ver os planos do e-mail): abre o Entrar já visível, com o motivo
  // 24/11/2026 (etapa 1 da nova vitrine): quem chega pelo anúncio do Google (gclid/gbraid/wbraid, inclusive dentro do
  // ?volta=) quase nunca tem conta; abre direto o Criar conta, com o Entrar a um toque
  var doAnuncio = /[?&](gclid|gbraid|wbraid)=/.test(location.search + '&' + decodeURIComponent((location.search.match(/[?&]volta=([^&]*)/) || [])[1] || ''));
  if (doAnuncio && !/[?&]aparelho=1/.test(location.search) && location.hash !== '#cadastrar') {
    // anúncio: a pessoa vê a página primeiro; a janela já abre em Criar conta quando ela tocar em qualquer botão
    aba(true);
  } else if (/[?&]volta=/.test(location.search) && !/[?&]aparelho=1/.test(location.search) && location.hash !== '#cadastrar') {
    abrir(false);
    var vv = new URLSearchParams(location.search).get('volta') || '';
    var avv = fE.querySelector('.vt-msg');
    if (avv && /^\/assinar/.test(vv)) { avv.className = 'vt-msg'; avv.textContent = 'Entre na sua conta para ver os planos.'; }
  }
  if (location.hash === '#cadastrar' || location.hash === '#entrar') abrir(location.hash === '#cadastrar');
  // 25/12/2026: o botão de cada plano (Assinar o Básico / o Completo) leva a escolha até a página de assinatura
  var planoEscolhido = '';
  document.querySelectorAll('[data-ir]').forEach(function (b) {
    b.addEventListener('click', function () { if (b.dataset.plano) planoEscolhido = b.dataset.plano; abrir(b.dataset.ir === 'cadastrar', b); });
  });
  // prévia do layout novo dos planos: ?planos=novo liga, ?planos=antigo desliga
  // 31/12/2026: prévia do de/por no Completo (?oferta=1 liga, ?oferta=0 desliga)
  try { var qof = new URLSearchParams(location.search).get('oferta'); if (qof === '1') localStorage.setItem('mm_oferta', '1'); if (qof === '0') localStorage.removeItem('mm_oferta'); if (localStorage.getItem('mm_oferta') === '1') document.documentElement.classList.add('oferta'); } catch (e) { /* nada */ }
  try { var qpl = new URLSearchParams(location.search).get('planos'); if (qpl === 'novo') localStorage.setItem('mm_pl2', '1'); if (qpl === 'antigo') localStorage.removeItem('mm_pl2'); if (localStorage.getItem('mm_pl2') === '1') document.documentElement.classList.add('pl2'); } catch (e) { /* nada */ }
  document.querySelectorAll('[data-fechar]').forEach(function (b) { b.addEventListener('click', fechar); });
  document.addEventListener('keydown', function (e) {
    if ($('modal').hidden) return;
    if (e.key === 'Escape') fechar();
    if (e.key === 'Tab') { // o foco fica dentro da janela
      var f = Array.prototype.filter.call($('acesso').querySelectorAll('button, input, a[href]'), function (x) { return x.offsetParent !== null && !x.disabled; });
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  });
  /* proteção contra robôs no cadastro (Turnstile da Cloudflare, 16/11/2026): só existe quando ligada em /admin.
     O script carrega quando a pessoa abre "Criar conta"; na maioria das vezes não aparece nada para clicar. */
  var tsEl = $('c-ts'), tsId = null, tsCarregou = false;
  function tsCarregar() {
    if (!tsEl || tsCarregou) return;
    tsCarregou = true;
    window.mmTsPronto = function () {
      try { tsId = window.turnstile.render(tsEl, { sitekey: tsEl.dataset.chave, language: 'pt-br', appearance: 'interaction-only', action: 'cadastro' }); } catch (e) { /* sem proteção no aparelho: o servidor decide */ }
    };
    var sc = document.createElement('script');
    sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=mmTsPronto';
    sc.async = true; sc.defer = true;
    document.head.appendChild(sc);
  }
  function tsToken() { try { return tsId != null && window.turnstile ? window.turnstile.getResponse(tsId) || '' : ''; } catch (e) { return ''; } }
  function tsReiniciar() { try { if (tsId != null && window.turnstile) window.turnstile.reset(tsId); } catch (e) { /* segue */ } }
  if (tsEl) {
    if (!$('p-cad').hidden) tsCarregar();
    tC.addEventListener('click', tsCarregar);
    fC.addEventListener('focusin', tsCarregar);
  }
  function enviar(form, rota, ok) {
    form.onsubmit = function (ev) {
      ev.preventDefault();
      var msg = form.querySelector('.vt-msg'), bt = form.querySelector('button[type=submit]');
      // a verificação ainda está rodando: espera até 8 segundos antes de mandar
      if (rota === 'cadastrar' && tsEl && !tsToken() && !form._tsEsperou) {
        tsCarregar();
        msg.className = 'vt-msg'; msg.textContent = 'Só um instante, conferindo a segurança…'; bt.disabled = true;
        var t0 = Date.now();
        (function espera() {
          if (tsToken() || Date.now() - t0 > 8000) { bt.disabled = false; form._tsEsperou = true; form.requestSubmit ? form.requestSubmit() : form.onsubmit(ev); form._tsEsperou = false; return; }
          setTimeout(espera, 250);
        })();
        return;
      }
      var dados = {}; new FormData(form).forEach(function (v, k) { dados[k] = v; });
      if (rota === 'cadastrar') try { var o = JSON.parse(sessionStorage.getItem('mm_origem') || '{}'); dados.ref = o.ref || ''; dados.utm = o.utm || ''; } catch (e) { /* sem origem */ }
      msg.className = 'vt-msg'; msg.textContent = ''; bt.disabled = true;
      fetch('/api/auth/' + rota, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados), credentials: 'same-origin' })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { r: r, j: j }; }); })
        .then(function (x) { if (x.r.ok) ok(x.j); else { msg.className = 'vt-msg erro'; msg.textContent = x.j.erro || 'Não foi possível. Tente de novo.'; if (rota === 'cadastrar') tsReiniciar(); } })
        .catch(function () { msg.className = 'vt-msg erro'; msg.textContent = 'Sem conexão. Tente de novo.'; })
        .then(function () { bt.disabled = false; });
    };
  }
  enviar(fE, 'entrar', function () {
    var v = new URLSearchParams(location.search).get('volta') || '/';
    var ok = /^\/(?![\/\\])/.test(v) && !/[\u0000-\u001f\\]/.test(v);
    try { ok = ok && new URL(v, location.origin).origin === location.origin; } catch (e) { ok = false; }
    location.replace(ok ? v : '/');
  });
  var emailCad = '', confirmar = false, volta = '/assinar';
  enviar(fC, 'cadastrar', function (j) {
    confirmar = !!j.confirmar;
    if (j.confirmar) { $('pronto-tit').textContent = 'Confirme seu e-mail'; $('pronto-entrar').firstChild.textContent = 'Já confirmei: entrar e escolher meu plano '; }
    if (j.msg) $('pronto-txt').textContent = j.msg;
    emailCad = $('c-email').value;
    $('forms').hidden = true; $('pronto').hidden = false; fC.reset(); tsReiniciar(); conviteCanal();
    try { if (window.mmAdsCadastro) window.mmAdsCadastro(); } catch (e) { /* medição do anúncio é opcional */ } });
  // depois do cadastro: entra e cai direto na escolha do plano (/assinar)
  $('pronto-entrar').onclick = function () {
    if (planoEscolhido && volta === '/assinar') volta = '/assinar?plano=' + encodeURIComponent(planoEscolhido);
    try { history.replaceState(null, '', location.pathname + '?volta=' + encodeURIComponent(volta)); } catch (e) { /* segue sem trocar o endereço */ }
    $('pronto').hidden = true; $('forms').hidden = false; aba(false, false);
    if (emailCad) $('e-email').value = emailCad;
    $(emailCad ? 'e-senha' : 'e-email').focus();
  };
  // convite para o canal do Telegram, com as cotações de agora (as mesmas da vitrine; sem dado, só o convite)
  var TG_ATIVOS = ['^BVSP', 'BRL=X', '^GSPC', 'BTC-USD'];
  function conviteCotacoes() {
    var m = $('pronto-tg-msg'), tem = TG_ATIVOS.filter(function (s) { return Q[s]; });
    if (!m || $('pronto-tg').hidden || !tem.length) { if (m) m.hidden = true; return; }
    m.innerHTML = '<b>Agora no mercado</b>' + tem.map(function (s) {
      var q = Q[s];
      return '<div><span>' + esc(INFO[s][1]) + '</span><span>' + fmtV(s, q) + ' <span class="' + tom(q.ch) + '">' + pct(q.ch) + '</span></span></div>';
    }).join('');
    m.hidden = false;
  }
  function reaisC(c) { return 'R$ ' + num(c / 100, 2); }
  function conviteCanal() {
    fetch('/api/publico/canal').then(okJson).then(function (j) {
      // com o plano grátis, esta tela mostra só ele (um passo só); os preços aparecem depois, em /assinar
      var gr = (j.planos || []).filter(function (p) { return p.id === 'gratis'; });
      if (gr.length) {
        volta = '/assinar?plano=gratis';
        $('pronto-plt').textContent = 'Comece grátis';
        $('pronto-pls').textContent = 'Depois das 48 horas, se gostar, você escolhe um plano lá dentro.';
        $('pronto-entrar').firstChild.textContent = (confirmar ? 'Já confirmei: entrar e começar grátis ' : 'Entrar e começar grátis ');
        $('pronto-pl').innerHTML = '<li class="destaque"><span><b>Grátis</b><small>48 horas com a Mesa, as Notícias e a Educação, sem pagar nada. Uma vez só.</small></span><strong>R$ 0</strong></li>';
        $('pronto-planos').hidden = false;
      } else if (j.planos && j.planos.length) {
        $('pronto-pl').innerHTML = j.planos.map(function (p) {
          return '<li' + (p.id === 'gratis' ? ' class="destaque"' : '') + '><span><b>' + esc(p.nome) + '</b><small>' + esc(p.desc || (p.periodo + ' de acesso')) + (p.id === 'gratis' ? ', sem pagar nada' : '') + '</small></span>'
            + '<strong>' + (p.valor ? reaisC(p.valor) : 'R$ 0') + (p.meses > 1 ? '<small>' + reaisC(Math.round(p.valor / p.meses)) + ' por mês</small>' : '') + '</strong></li>';
        }).join('');
        $('pronto-planos').hidden = false;
      }
      if (!j.canal) return;
      $('pronto-tg').hidden = false;
      conviteCotacoes();
    }).catch(function () { /* sem convite */ }).then(function () {
      // sem a lista de planos, o botão para entrar e escolher continua à vista
      if ($('pronto-planos').hidden) { $('pronto-pl').hidden = true; $('pronto-planos').hidden = false; }
    });
  }
  $('voltar').onclick = function () { $('pronto').hidden = true; $('forms').hidden = false; aba(false, true); };

  /* ---------------- formatação ---------------- */
  function num(v, d) { if (v == null || !isFinite(v)) return '—'; return (+v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function casas(v) { return Math.abs(v) >= 10000 ? 0 : Math.abs(v) >= 100 ? 2 : Math.abs(v) >= 1 ? 2 : 4; }
  function pct(v) { return isFinite(v) ? (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v), 2) + '%' : '—'; }
  function tom(v) { return !isFinite(v) || v === 0 ? 'neu' : v > 0 ? 'pos' : 'neg'; }
  function spark(c, up, w, h) {
    if (!c || c.length < 2) return '<svg viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true"></svg>';
    var mn = Math.min.apply(null, c), mx = Math.max.apply(null, c), r = mx - mn || 1;
    var pts = c.map(function (v, i) { return (i / (c.length - 1) * w).toFixed(1) + ',' + (h - 2 - (v - mn) / r * (h - 4)).toFixed(1); });
    var cor = up ? '#19d38f' : '#ff5c67', id = 'g' + Math.random().toString(36).slice(2, 8);
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="' + id + '" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="' + cor + '" stop-opacity=".28"/><stop offset="1" stop-color="' + cor + '" stop-opacity="0"/></linearGradient></defs>'
      + '<path d="M0,' + h + ' L' + pts.join(' L') + ' L' + w + ',' + h + ' Z" fill="url(#' + id + ')"/>'
      + '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + cor + '" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>';
  }

  /* ---------------- cotações ---------------- */
  // [símbolo, nome, rótulo curto, prefixo]
  var BR = [['^BVSP', 'Ibovespa', 'IBOV'], ['PETR4.SA', 'Petrobras', 'PETR4', 'R$ '], ['VALE3.SA', 'Vale', 'VALE3', 'R$ '], ['ITUB4.SA', 'Itaú Unibanco', 'ITUB4', 'R$ '], ['BBAS3.SA', 'Banco do Brasil', 'BBAS3', 'R$ '], ['IFIX.SA', 'IFIX', 'Fundos imobiliários']];
  var MUNDO = [['^GSPC', 'S&P 500', 'EUA'], ['^IXIC', 'Nasdaq', 'EUA'], ['^DJI', 'Dow Jones', 'EUA'], ['^STOXX50E', 'Euro Stoxx 50', 'Europa'], ['^N225', 'Nikkei 225', 'Japão'], ['^VIX', 'VIX', 'Medo nos EUA']];
  var MC = [['BRL=X', 'Dólar', 'USD/BRL', 'R$ '], ['EURBRL=X', 'Euro', 'EUR/BRL', 'R$ '], ['DX-Y.NYB', 'DXY', 'Dólar no mundo'], ['BZ=F', 'Petróleo Brent', 'US$/barril', 'US$ '], ['GC=F', 'Ouro', 'US$/onça', 'US$ '], ['BTC-USD', 'Bitcoin', 'BTC', 'US$ '], ['ETH-USD', 'Ethereum', 'ETH', 'US$ ']];
  var MINI = ['^GSPC', 'BTC-USD', 'BZ=F', 'GC=F'];
  // nome curto no mapa do dia
  var CURTO = { '^GSPC': 'S&P 500', '^IXIC': 'Nasdaq', '^DJI': 'Dow', '^STOXX50E': 'Stoxx 50', '^N225': 'Nikkei', '^VIX': 'VIX', 'BRL=X': 'Dólar', 'EURBRL=X': 'Euro', 'DX-Y.NYB': 'DXY', 'BZ=F': 'Brent', 'GC=F': 'Ouro', 'BTC-USD': 'Bitcoin', 'ETH-USD': 'Ether', 'IFIX.SA': 'IFIX' };
  var FOCO = ['^BVSP', 'BRL=X'];
  var TODOS = BR.concat(MUNDO, MC);
  var INFO = {}; TODOS.forEach(function (a) { INFO[a[0]] = a; });
  var Q = {}, ultima = 0, origem = 'vivo', origemQuando = 0;
  var GUARDA = 'mm_vt_cot';

  function parse(ch) {
    var r = ch && ch.chart && ch.chart.result && ch.chart.result[0];
    if (!r || !r.meta || !isFinite(r.meta.regularMarketPrice)) return null;
    var p = r.meta.regularMarketPrice, prev = r.meta.chartPreviousClose != null ? r.meta.chartPreviousClose : r.meta.previousClose;
    var cl = ((r.indicators && r.indicators.quote && r.indicators.quote[0] && r.indicators.quote[0].close) || []).filter(function (v) { return v != null; });
    var mx = cl.length ? Math.max.apply(null, cl) : NaN, mn = cl.length ? Math.min.apply(null, cl) : NaN, ab = cl.length ? cl[0] : NaN;
    if (cl.length > 80) { var s = cl.length / 80, o = []; for (var i = 0; i < 80; i++) o.push(cl[Math.floor(i * s)]); o.push(cl[cl.length - 1]); cl = o; }
    return { v: p, ch: prev ? (p - prev) / prev * 100 : NaN, c: cl, t: r.meta.regularMarketTime ? r.meta.regularMarketTime * 1000 : 0, mx: mx, mn: mn, ab: ab };
  }
  function dec(sym, v) { return sym === 'BRL=X' || sym === 'EURBRL=X' ? 4 : casas(v); }
  function fmtN(sym, v) { var a = INFO[sym], pre = (a && a[3]) || ''; return isFinite(v) ? pre + num(v, dec(sym, v)) : '—'; }
  function fmtV(sym, q) { return q ? fmtN(sym, q.v) : '—'; }
  function linha(c, up, w, h, cls) {
    if (!c || c.length < 2) return '';
    var mn = Math.min.apply(null, c), mx = Math.max.apply(null, c), r = mx - mn || 1;
    var pts = c.map(function (v, i) { return (i / (c.length - 1) * w).toFixed(1) + ',' + (h - 3 - (v - mn) / r * (h - 6)).toFixed(1); });
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" aria-hidden="true"' + (cls ? ' class="' + cls + '"' : '') + '><polyline points="' + pts.join(' ') + '" fill="none" stroke="' + (up ? '#19d38f' : '#ff5c67') + '" stroke-width="1.8" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  }
  function area(c, up, w, h) {
    if (!c || c.length < 2) return '';
    var mn = Math.min.apply(null, c), mx = Math.max.apply(null, c), r = mx - mn || 1, cor = up ? '#19d38f' : '#ff5c67', id = 'a' + Math.random().toString(36).slice(2, 7);
    var pts = c.map(function (v, i) { return (i / (c.length - 1) * w).toFixed(1) + ',' + (h - 4 - (v - mn) / r * (h - 10)).toFixed(1); });
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="' + id + '" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="' + cor + '" stop-opacity=".3"/><stop offset="1" stop-color="' + cor + '" stop-opacity="0"/></linearGradient></defs><path d="M0,' + h + ' L' + pts.join(' L') + ' L' + w + ',' + h + ' Z" fill="url(#' + id + ')"/><polyline points="' + pts.join(' ') + '" fill="none" stroke="' + cor + '" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>';
  }
  // último dado bom fica guardado neste aparelho, para a página nunca abrir com traços
  function guardar() { try { localStorage.setItem(GUARDA, JSON.stringify({ t: Date.now(), q: Q })); } catch (e) { /* sem armazenamento */ } }
  function guardado() { try { var g = JSON.parse(localStorage.getItem(GUARDA) || 'null'); return g && g.q && Date.now() - g.t < 7 * 864e5 ? g : null; } catch (e) { return null; } }
  // sem nada guardado: o último fechamento que o terminal registrou (historico/fechamentos.json)
  function doFechamento() {
    return fetch(RAW + 'historico/fechamentos.json').then(okJson).then(function (d) {
      var s = d.s || {}, q = {}, dia = '';
      Object.keys(INFO).forEach(function (k) {
        var l = s[k]; if (!l || l.length < 2) return;
        var u = l[l.length - 1], a = l[l.length - 2];
        q[k] = { v: u[1], ch: (u[1] - a[1]) / a[1] * 100, c: l.slice(-22).map(function (x) { return x[1]; }), t: Date.parse(u[0] + 'T21:00:00Z'), cinco: true };
        if (u[0] > dia) dia = u[0];
      });
      if (!Object.keys(q).length) throw new Error('vazio');
      return { q: q, dia: dia };
    });
  }

  function carregarCotacoes() {
    var lista = encodeURIComponent(TODOS.map(function (a) { return a[0]; }).join(','));
    return fetch(VT + '/quotes?symbols=' + lista).then(okJson)
      .catch(function () { return fetch(API + '/quotes?mmp=vitrine&symbols=' + lista).then(okJson); })
      .then(function (d) {
        var novo = {};
        Object.keys(d).forEach(function (k) { var q = parse(d[k]); if (q) novo[k] = q; });
        if (!Object.keys(novo).length) throw new Error('sem dados');
        var mudou = [];
        Object.keys(novo).forEach(function (k) { if (Q[k] && Q[k].v !== novo[k].v) mudou.push(k); });
        Q = novo; ultima = Date.now(); origem = 'vivo'; guardar();
        desenhar(mudou); conviteCotacoes();
      })
      .catch(function () {
        if (ultima && origem === 'vivo') return; // já tem dado ao vivo na tela: mantém
        var g = guardado();
        if (g) { Q = g.q; origem = 'salvo'; origemQuando = g.t; desenhar([]); return; }
        return doFechamento().then(function (f) { Q = f.q; origem = 'fechamento'; origemQuando = Date.parse(f.dia + 'T12:00:00Z'); desenhar([]); })
          .catch(function () { /* continua com o esqueleto, sem traços */ });
      });
  }
  function selo() {
    if (origem === 'vivo') return '<span class="nv-tag">Ao vivo</span>Consultado às ' + new Date(ultima).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '. Mercados fechados mostram o último fechamento.';
    var d = new Date(origemQuando);
    if (origem === 'salvo') return '<span class="nv-tag">Último dado salvo</span>' + d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '. Atualiza sozinho em instantes.';
    return '<span class="nv-tag">Fechamento</span>' + d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + '. Atualiza sozinho em instantes.';
  }
  function desenhar(mudou) {
    // mosaico do topo: Ibovespa grande, dólar e mapa do dia
    var ib = Q['^BVSP'];
    if (ib) {
      $('m-ibov-v').innerHTML = fmtV('^BVSP', ib) + '<small> pts</small>';
      $('m-ibov-ch').className = 'm-ch ' + tom(ib.ch); $('m-ibov-ch').textContent = pct(ib.ch);
      $('m-ibov-g').innerHTML = area(ib.c, ib.ch >= 0, 600, 150);
      $('m-ibov-dl').innerHTML = ib.cinco ? '<div><dt>Período</dt><dd>Último mês</dd></div><div><dt>Mínima</dt><dd>' + fmtN('^BVSP', Math.min.apply(null, ib.c)) + '</dd></div><div><dt>Máxima</dt><dd>' + fmtN('^BVSP', Math.max.apply(null, ib.c)) + '</dd></div>'
        : '<div><dt>Abertura</dt><dd>' + fmtN('^BVSP', ib.ab) + '</dd></div><div><dt>Mínima</dt><dd>' + fmtN('^BVSP', ib.mn) + '</dd></div><div><dt>Máxima</dt><dd>' + fmtN('^BVSP', ib.mx) + '</dd></div>';
    }
    var dl = Q['BRL=X'];
    if (dl) {
      $('m-dolar-v').textContent = fmtV('BRL=X', dl);
      $('m-dolar-ch').className = 'm-ch ' + tom(dl.ch); $('m-dolar-ch').textContent = pct(dl.ch);
      $('m-dolar-g').innerHTML = area(dl.c, dl.ch >= 0, 300, 60);
    }
    var tiles = TODOS.filter(function (a) { return Q[a[0]] && isFinite(Q[a[0]].ch); }).slice(0, 16);
    if (tiles.length) $('m-mapa').innerHTML = tiles.map(function (a) {
      var ch = Q[a[0]].ch, f = Math.min(1, Math.abs(ch) / 2.5);
      var cor = ch >= 0 ? 'rgba(25,211,143,' + (0.14 + f * 0.6).toFixed(2) + ')' : 'rgba(255,92,103,' + (0.14 + f * 0.6).toFixed(2) + ')';
      return '<span style="background:' + cor + '" title="' + esc(a[1]) + ' ' + pct(ch) + '"><b>' + esc(CURTO[a[0]] || a[2]) + '</b>' + pct(ch) + '</span>';
    }).join('');
    // os quatro de baixo
    $('mini').innerHTML = MINI.map(function (s) { var q = Q[s]; return '<div><b>' + esc(INFO[s][1]) + '</b><span>' + (q ? fmtV(s, q) : '<span class="sk">00.000</span>') + '</span>' + (q ? '<small class="' + tom(q.ch) + '">' + pct(q.ch) + '</small>' : '') + '</div>'; }).join('');
    // colunas
    [['col-br', BR], ['col-mundo', MUNDO], ['col-mc', MC]].forEach(function (x) {
      $(x[0]).innerHTML = x[1].map(function (a) {
        var q = Q[a[0]];
        if (!q) return '';
        return '<div class="nv-rw" tabindex="0"><div class="nv-rw-c"><div><b>' + esc(a[1]) + '</b><small>' + esc(a[2]) + '</small></div><div class="px">' + fmtV(a[0], q) + '<span class="' + tom(q.ch) + '">' + pct(q.ch) + '</span></div></div>'
          + '<div class="nv-rw-x">' + linha(q.c, q.ch >= 0, 96, 28) + (q.cinco ? '<span>Último mês</span>' : '<span>Mín <strong>' + fmtN(a[0], q.mn) + '</strong></span><span>Máx <strong>' + fmtN(a[0], q.mx) + '</strong></span>') + '</div></div>';
      }).join('') || '<div class="nv-rw"><span class="sk">carregando cotações</span></div>';
    });
    $('hora-dados').innerHTML = selo();
    $('hora-topo').innerHTML = selo();
  }
  // esqueleto (sem traços) enquanto carrega
  $('mini').innerHTML = MINI.map(function (s) { return '<div><b>' + esc(INFO[s][1]) + '</b><span><span class="sk">00.000</span></span></div>'; }).join('');
  ['col-br', 'col-mundo', 'col-mc'].forEach(function (id) { $(id).innerHTML = '<div class="nv-rw"><span class="sk">carregando cotações</span></div><div class="nv-rw"><span class="sk">carregando</span></div><div class="nv-rw"><span class="sk">carregando</span></div>'; });
  // com dado guardado, já desenha na hora (marcado como salvo) e troca pelo ao vivo quando chegar
  // um dado faltando no cache não pode derrubar o resto da página
  try { (function () { var g = guardado(); if (g) { Q = g.q; origem = 'salvo'; origemQuando = g.t; desenhar([]); } })(); } catch (e) { /* segue sem o cache */ }
  carregarCotacoes();
  setInterval(function () { if (!document.hidden) carregarCotacoes(); }, 120000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && Date.now() - ultima > 120000) carregarCotacoes(); });

  // toque abre o detalhe (no celular não existe "passar o mouse")
  document.addEventListener('click', function (e) {
    var f = e.target.closest('.nv-foco, .nv-rw');
    if (f) f.classList.toggle('aberto');
    var t = e.target.closest('.nv-col-t');
    if (t && matchMedia('(max-width: 760px)').matches) t.setAttribute('aria-expanded', t.getAttribute('aria-expanded') === 'true' ? 'false' : 'true');
  });
  document.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.nv-foco, .nv-rw')) { e.preventDefault(); e.target.classList.toggle('aberto'); } });

  // a bolsa está aberta agora? (dia útil, 10h às 17h55 de Brasília; feriados ficam como "fechada" pelo preço parado)
  (function () {
    var br = new Date(Date.now() - 3 * 3600e3), d = br.getUTCDay(), m = br.getUTCHours() * 60 + br.getUTCMinutes();
    var aberta = d >= 1 && d <= 5 && m >= 600 && m < 1075;
    $('status-mercado').textContent = aberta ? 'Bolsa aberta agora · Brasil, EUA e Europa' : 'Terminal financeiro · Brasil, EUA e Europa';
    if (aberta) $('ponto-mercado').classList.add('aberto');
  })();

  /* ---------------- indicadores (Banco Central e B3) ---------------- */
  function bcb(c, n) {
    var direto = 'https://api.bcb.gov.br/dados/serie/bcdata.sgs.' + c + '/dados/ultimos/' + n + '?formato=json';
    var ok = function (r) { if (!r.ok) throw new Error(); return r.json(); };
    return fetch(VT + '/bcb?c=' + c + '&n=' + n).then(ok)
      .catch(function () { return fetch(API + '/bcb?mmp=vitrine&c=' + c + '&q=' + encodeURIComponent('/ultimos/' + n)).then(ok); })
      .catch(function () { return fetch(direto).then(ok); })
      .then(function (d) { if (!Array.isArray(d) || !d.length) throw new Error(); return d; });
  }
  var MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  var macro = { selic: null, ipca: null, fluxoMes: null, fluxoAno: null };
  function bi(mil) { return (mil > 0 ? '+' : mil < 0 ? '−' : '') + 'R$ ' + num(Math.abs(mil) / 1e6, 1) + ' bi'; }
  function desenharMacro() {
    var m = macro;
    var c = [
      ['Selic', m.selic ? num(m.selic.v, 2) + '%' : '—', m.selic ? 'Meta ao ano, Banco Central' : 'Banco Central'],
      ['IPCA 12 meses', m.ipca ? num(m.ipca.v, 2) + '%' : '—', m.ipca ? 'Até ' + m.ipca.ref + ', IBGE' : 'IBGE'],
      ['Estrangeiro na B3 no mês', m.fluxoMes ? bi(m.fluxoMes.v) : '—', m.fluxoMes ? 'Saldo até ' + m.fluxoMes.ate + ', todos os mercados' : 'Boletim Diário da B3'],
      ['Estrangeiro na B3 no ano', m.fluxoAno ? bi(m.fluxoAno.v) : '—', m.fluxoAno ? 'Saldo de ' + m.fluxoAno.ano + ' até ' + m.fluxoAno.ate : 'Boletim Diário da B3']
    ];
    $('macro').innerHTML = c.map(function (x, i) {
      var cls = i >= 2 && x[1] !== '—' ? (x[1].charAt(0) === '+' ? ' pos' : ' neg') : '';
      return '<div class="mc"><div class="t">' + x[0] + '</div><div class="v' + cls + '">' + x[1] + '</div><div class="s">' + esc(x[2]) + '</div></div>';
    }).join('');
  }
  desenharMacro();
  bcb(432, 1).then(function (d) { macro.selic = { v: parseFloat(d[d.length - 1].valor) }; desenharMacro(); }).catch(function () {});
  bcb(13522, 1).then(function (d) {
    var x = d[d.length - 1], p = x.data.split('/');
    macro.ipca = { v: parseFloat(x.valor), ref: MESES[+p[1] - 1] + '/' + p[2] }; desenharMacro();
  }).catch(function () {});
  fetch(RAW + 'fluxo/fluxo.json').then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).then(function (d) {
    var ks = Object.keys(d.meses || {}).sort(); if (!ks.length) return;
    var ult = ks[ks.length - 1], mes = d.meses[ult], e = mes && mes.tipos && mes.tipos.estrangeiro;
    var br = function (iso) { var p = iso.split('-'); return p[2] + '/' + p[1]; };
    if (e && isFinite(e.saldo)) macro.fluxoMes = { v: e.saldo, ate: br(mes.ate) };
    var ano = ult.slice(0, 4), n = +ult.slice(5), soma = 0, ok = true;
    for (var i = 1; i <= n; i++) {
      var k = ano + '-' + (i < 10 ? '0' : '') + i, mm = d.meses[k];
      if (!mm || !mm.tipos || !mm.tipos.estrangeiro || !isFinite(mm.tipos.estrangeiro.saldo)) { ok = false; break; }
      soma += mm.tipos.estrangeiro.saldo;
    }
    if (ok) macro.fluxoAno = { v: soma, ano: ano, ate: br(mes.ate) };
    desenharMacro(); bentoFluxoNums(); bentoFluxo(d);
  }).catch(function () {});

  /* ---------------- por dentro do painel ---------------- */
  var TOUR = [
    ['mercado', 'fa-chart-bar', 'Mercado', 'O panorama completo em cartões: índices do mundo todo, Brasil, moedas, cripto, juros e commodities.',
      ['Gráfico do dia em cada cartão e histórico de 3 meses', 'Selic e IPCA com a próxima reunião do Copom', 'Clique em qualquer cartão para abrir o gráfico completo']],
    ['mesa', 'fa-th-large', 'Mesa', 'Uma tela só, densa como a de uma mesa de operações, para bater o olho e entender o dia.',
      ['Tabelas de índices, moedas e commodities lado a lado', 'Curva de juros do Tesouro, prefixada e IPCA+, com comparação de datas', 'Temperatura do mercado, risco-país (CDS) e as últimas notícias']],
    ['mapa', 'fa-th', 'Mapa de calor', 'Veja de uma vez quem sobe e quem cai, do Ibovespa ao Nasdaq e às criptomoedas.',
      ['Ibovespa, S&P 500, Nasdaq 100, Dow Jones e cripto', 'Períodos do dia ao ano, agrupado por setor', 'Tela cheia para acompanhar no monitor extra']],
    ['indicadores', 'fa-percentage', 'Indicadores', 'Economia do Brasil, dos EUA e da Europa com séries oficiais e leitura do momento.',
      ['Juro real, Selic contra Fed, inflação contra a meta e curva dos EUA', 'Comparação com 20 anos de história', 'Boletim Focus, balança comercial e leilões do Tesouro americano']],
    ['fundamentos', 'fa-building', 'Fundamentos', 'Balanços das empresas da B3, direto da CVM, e das empresas americanas.',
      ['Receita, lucro, margens, dívida e indicadores de valor', 'Séries anuais para ver a evolução da empresa', 'Ranking das maiores empresas do Brasil e dos EUA']],
    ['calendario', 'fa-calendar-alt', 'Calendário', 'A agenda que move o mercado, com o que já saiu e o que vem por aí.',
      ['Agenda econômica do Brasil e do mundo, com o que saiu acima ou abaixo do esperado', 'Datas de balanço das empresas da B3 e dos EUA, e proventos', 'Boletim Focus semana a semana']],
    ['analises', 'fa-chart-line', 'Macro e Fluxo', 'O que os grandes investidores estão fazendo, com dados oficiais.',
      ['Posição dos especuladores em dólar, bolsas, juros e commodities (CFTC)', 'Carteiras dos grandes fundos dos EUA e quem tem cada ação (SEC 13F)', 'Compras e vendas de controladores e diretores (insiders, CVM)', 'Probabilidades do Fed e do Copom, fluxo na B3 e análise avançada']],
    ['calculadora', 'fa-calculator', 'Calculadoras', 'Simuladores que recalculam na hora, enquanto você digita.',
      ['Renda fixa líquida de IR, com taxas do Tesouro Direto', 'Juros compostos, aposentadoria e financiamento SAC ou Price', 'Preço médio, risco por operação e inflação acumulada']],
    ['opcoes', 'fa-bullseye', 'Opções', 'Um laboratório completo para montar e entender estratégias com opções.',
      ['21 estratégias prontas para montar com um clique', 'Gráfico de resultado, gregas, cenários e chance de lucro', 'Volatilidade, cadeia teórica e trilha de estudo']],
    ['noticias', 'fa-newspaper', 'Notícias', 'As notícias que importam, de fontes do Brasil e do mundo, num só lugar.',
      ['Destaque para o que tem mais impacto no mercado', 'Notícias ao vivo e resumo das notícias feito pela IA', 'Clique e leia a notícia completa na fonte']]
  ];
  /* ---------------- por dentro: telas reais ---------------- */
  var tabs = $('tour-tabs'), img = $('tour-img'), txt = $('tour-txt'), atual = -1, auto = null, perto = false, mexeu = false;
  tabs.innerHTML = TOUR.map(function (t, i) { return '<button type="button" role="tab" aria-selected="false" data-i="' + i + '">' + esc(t[2]) + '</button>'; }).join('');
  img.innerHTML = TOUR.map(function (t, i) { return '<img alt="Tela ' + esc(t[2]) + ' do Mercado Macro" data-src="/vitrine/fotos/' + t[0] + '.jpg" data-srcset="/vitrine/fotos/' + t[0] + '-720.webp 720w, /vitrine/fotos/' + t[0] + '.jpg 1440w" sizes="(max-width: 980px) 100vw, 860px" data-i="' + i + '" width="1440" height="900">'; }).join('');
  // tela sem foto sai da lista (nunca fica um quadro vazio)
  img.querySelectorAll('img').forEach(function (im) { im.onerror = function () { var i = +im.dataset.i, b = tabs.querySelector('[data-i="' + i + '"]'); if (b) b.hidden = true; im.remove(); if (i === atual) ir(i + 1); }; });
  function carregaImg(i) { var im = img.querySelector('img[data-i="' + i + '"]'); if (im && perto && !im.src) { im.srcset = im.dataset.srcset; im.src = im.dataset.src; } return im; }
  function ir(i) {
    var n = TOUR.length, tent = 0;
    i = (i + n) % n;
    while (tent++ < n && !img.querySelector('img[data-i="' + i + '"]')) i = (i + 1) % n;
    atual = i;
    var t = TOUR[atual];
    tabs.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-selected', +b.dataset.i === atual); });
    img.querySelectorAll('img').forEach(function (im) { im.classList.toggle('on', +im.dataset.i === atual); });
    carregaImg(atual); carregaImg((atual + 1) % n);
    $('tour-url').textContent = 'mercadomacro.com.br · ' + t[2].toLowerCase();
    txt.innerHTML = '<h3>' + esc(t[2]) + '</h3><p>' + esc(t[3]) + '</p><ul>' + t[4].map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
  }
  tabs.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; mexeu = true; ir(+b.dataset.i); b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
  ir(0);
  // troca sozinha a cada 6 s enquanto está na tela, até a pessoa clicar numa aba
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) {
      if (es[0].isIntersecting) { perto = true; carregaImg(atual); carregaImg(atual + 1); if (!auto && !reduz) auto = setInterval(function () { if (!mexeu && !document.hidden) ir(atual + 1); }, 6000); }
      else if (auto) { clearInterval(auto); auto = null; }
    }, { rootMargin: '400px 0px' }).observe($('tour'));
  } else { perto = true; carregaImg(atual); }

  /* ---------------- blocos com dados reais ---------------- */
  // manchetes do Jornal (as últimas publicadas)
  fetch('/jornal/hoje.json?ultimas=1').then(okJson).then(function (j) {
    var it = (j.itens || []).slice(0, 3);
    if (!it.length) throw new Error();
    $('m-manchete').href = '/jornal/' + it[0].slug; $('m-manchete').innerHTML = '<span>' + esc(it[0].tipo || 'Jornal') + '</span><b>' + esc(it[0].titulo) + '</b>';
    $('manchetes').innerHTML = it.map(function (m) { return '<li><a href="/jornal/' + esc(m.slug) + '"><small>' + esc(m.tipo || m.secao || 'Jornal') + '</small><b>' + esc(m.titulo) + '</b>' + (m.linha_fina ? '<span>' + esc(m.linha_fina) + '</span>' : '') + '</a></li>'; }).join('');
  }).catch(function () { $('manchetes').innerHTML = '<li><a href="/jornal"><small>Jornal</small><b>Abertura, meio-dia e fechamento do mercado, todo dia útil</b></a></li>'; });

  // fluxo do estrangeiro: mês, ano e os últimos 6 meses em barras
  function bentoFluxo(d) {
    var ks = Object.keys(d.meses || {}).sort().slice(-6), vs = ks.map(function (k) { var e = d.meses[k].tipos && d.meses[k].tipos.estrangeiro; return e && isFinite(e.saldo) ? e.saldo : null; });
    if (!ks.length) return;
    var mx = Math.max.apply(null, vs.map(function (v) { return Math.abs(v || 0); })) || 1;
    $('m-fluxo-b').innerHTML = ks.map(function (k, i) { var v = vs[i] || 0, h = Math.max(3, Math.abs(v) / mx * 26); return '<i style="height:' + h.toFixed(0) + 'px;background:' + (v >= 0 ? 'var(--pos)' : 'var(--neg)') + '" title="' + MESES[+k.slice(5) - 1] + ' ' + bi(v) + '"></i>'; }).join('');
    $('fluxo-barras').innerHTML = ks.map(function (k, i) { var v = vs[i] || 0, h = Math.max(3, Math.abs(v) / mx * 30); return '<div><i style="height:' + h.toFixed(0) + 'px;background:' + (v >= 0 ? 'var(--pos)' : 'var(--neg)') + ';transform:translateY(' + (v >= 0 ? -h / 2 : h / 2).toFixed(0) + 'px)"></i><span>' + MESES[+k.slice(5) - 1] + '</span></div>'; }).join('');
  }
  function bentoFluxoNums() {
    var m = macro;
    if (!m.fluxoMes && !m.fluxoAno) return;
    if (m.fluxoMes) { $('m-fluxo-v').className = 'm-big ' + (m.fluxoMes.v >= 0 ? 'pos' : 'neg'); $('m-fluxo-v').textContent = bi(m.fluxoMes.v); $('m-fluxo-s').textContent = 'no mês, até ' + m.fluxoMes.ate + (m.fluxoAno ? ' · no ano ' + bi(m.fluxoAno.v) : ''); }
    $('fluxo').innerHTML = '<div><small>No mês</small><b class="' + (m.fluxoMes && m.fluxoMes.v >= 0 ? 'pos' : 'neg') + '">' + (m.fluxoMes ? bi(m.fluxoMes.v) : '—') + '</b></div><div><small>No ano</small><b class="' + (m.fluxoAno && m.fluxoAno.v >= 0 ? 'pos' : 'neg') + '">' + (m.fluxoAno ? bi(m.fluxoAno.v) : '—') + '</b></div>';
    $('fluxo-f').textContent = 'Saldo do investidor estrangeiro, todos os mercados' + (m.fluxoMes ? ', até ' + m.fluxoMes.ate : '') + '. Boletim Diário da B3.';
  }

  // curva prefixada: hoje e um mês antes
  fetch('/api/publico/curva').then(okJson).then(function (j) {
    if (!j.hoje || j.hoje.length < 2) throw new Error();
    var todos = j.hoje.concat(j.mes || []), ys = todos.map(function (p) { return p[1]; }), xs = todos.map(function (p) { return p[0]; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys) - .2, y1 = Math.max.apply(null, ys) + .2, W = 300, H = 120;
    var X = function (v) { return 30 + (v - x0) / (x1 - x0 || 1) * (W - 40); }, Y = function (v) { return 8 + (1 - (v - y0) / (y1 - y0 || 1)) * (H - 28); };
    var l = function (pts, cor, larg) { return '<polyline fill="none" stroke="' + cor + '" stroke-width="' + larg + '" stroke-linejoin="round" points="' + pts.map(function (p) { return X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1); }).join(' ') + '"/>' + pts.map(function (p) { return '<circle cx="' + X(p[0]).toFixed(1) + '" cy="' + Y(p[1]).toFixed(1) + '" r="2.5" fill="' + cor + '"/>'; }).join(''); };
    var ult = j.hoje[j.hoje.length - 1];
    $('curva').innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" aria-label="Curva prefixada do Tesouro Direto">' + (j.mes && j.mes.length > 1 ? l(j.mes, '#7f8ba3', 1.4) : '') + l(j.hoje, '#f0b90b', 2.2)
      + j.hoje.map(function (p) { return '<text x="' + X(p[0]).toFixed(1) + '" y="' + (H - 4) + '" text-anchor="middle">' + p[0] + '</text>'; }).join('') + '</svg>';
    // 25/12/2026: tabela com as taxas de cada vencimento (hoje, um mês antes e a variação), embaixo do gráfico
    var antes = {}; (j.mes || []).forEach(function (p) { antes[p[0]] = p[1]; });
    var anos = j.hoje.map(function (p) { return p[0]; }), pega = anos.length <= 5 ? anos : [anos[0], anos[1], anos[Math.floor(anos.length / 2)], anos[anos.length - 2], anos[anos.length - 1]];
    var linhas = j.hoje.filter(function (p) { return pega.indexOf(p[0]) >= 0; }).map(function (p) {
      var a = antes[p[0]], d = a != null ? p[1] - a : null;
      return '<tr><th scope="row">' + p[0] + '</th><td>' + num(p[1], 2) + '%</td><td>' + (a != null ? num(a, 2) + '%' : '—') + '</td><td class="' + (d == null ? '' : d > 0 ? 'neg' : d < 0 ? 'pos' : '') + '">' + (d == null ? '—' : (d > 0 ? '+' : d < 0 ? '−' : '') + num(Math.abs(d), 2)) + '</td></tr>';
    }).join('');
    $('curva-t').innerHTML = '<table><thead><tr><th scope="col">Vencimento</th><th scope="col">' + esc(j.dataHoje || 'Hoje') + '</th><th scope="col">' + esc(j.dataMes || 'Há 1 mês') + '</th><th scope="col">Var. (p.p.)</th></tr></thead><tbody>' + linhas + '</tbody></table>';
    $('curva-f').innerHTML = '<span style="color:var(--ouro)">●</span> ' + esc(j.dataHoje || 'hoje') + (j.mes && j.mes.length ? ' · <span style="color:#7f8ba3">●</span> ' + esc(j.dataMes || 'um mês antes') : '') + '. Taxas do Tesouro Prefixado, em % ao ano. Tesouro Direto.';
  }).catch(function () { $('curva').innerHTML = '<p class="nv-b-p">Curva prefixada e IPCA+ do Tesouro Direto, com comparação de datas.</p>'; });

  // fotos dos blocos e do celular: só baixam quando chegam perto da tela
  function lazy(el, faz) {
    if (!el) return;
    if (!('IntersectionObserver' in window)) return faz();
    var o = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { o.disconnect(); faz(); } }, { rootMargin: '500px 0px' });
    o.observe(el);
  }
  document.querySelectorAll('img[data-src]').forEach(function (im) { if (im.closest('#tour-img')) return; lazy(im, function () { im.src = im.dataset.src; }); });
  lazy($('phone'), function () { var c = new Image(); c.onload = function () { $('phone').style.backgroundImage = 'url(/vitrine/fotos/celular.jpg)'; }; c.src = '/vitrine/fotos/celular.jpg'; });
  /* ---------------- perfis: a ferramenta abre a tela de verdade ---------------- */
  document.querySelectorAll('[data-tela]').forEach(function (b) {
    b.addEventListener('click', function () {
      var i = -1; TOUR.forEach(function (t, k) { if (t[0] === b.dataset.tela) i = k; });
      if (i < 0) return;
      mexeu = true; perto = true; ir(i);
      $('por-dentro').scrollIntoView({ behavior: reduz ? 'auto' : 'smooth', block: 'start' });
    });
  });

  /* ---------------- momento da economia: leitura de uma linha com os números reais ---------------- */
  var ibovMes = null;
  fetch(RAW + 'historico/fechamentos.json').then(okJson).then(function (d) {
    var l = (d.s || {})['^BVSP'] || [];
    papel(l);
    if (l.length < 2) return;
    var u = l[l.length - 1], alvo = new Date(Date.parse(u[0]) - 30 * 864e5).toISOString().slice(0, 10), base = null;
    l.forEach(function (x) { if (x[0] <= alvo) base = x; });
    if (base) ibovMes = (u[1] / base[1] - 1) * 100;
    momento();
  }).catch(function () {});
  function momento() {
    var m = macro, partes = [], chips = [];
    if (m.selic) { partes.push(m.selic.v >= 12 ? 'juros <em>altos</em>' : m.selic.v >= 8 ? 'juros <em>moderados</em>' : 'juros <em>baixos</em>'); chips.push(['Selic', num(m.selic.v, 2) + '%']); }
    if (m.ipca) { partes.push(m.ipca.v > 4.5 ? 'inflação <em>acima do teto da meta</em>' : m.ipca.v > 3 ? 'inflação <em>acima do centro da meta</em>' : 'inflação <em>na meta</em>'); chips.push(['IPCA 12 meses', num(m.ipca.v, 2) + '%']); }
    if (m.selic && m.ipca) chips.push(['Juro real aproximado', num(m.selic.v - m.ipca.v, 1) + '%']);
    if (m.fluxoMes) { partes.push('estrangeiro <em>' + (m.fluxoMes.v >= 0 ? 'comprando' : 'vendendo') + '</em> na B3 no mês'); chips.push(['Estrangeiro no mês', bi(m.fluxoMes.v)]); }
    if (ibovMes != null) { partes.push('Ibovespa <em>' + (ibovMes >= 0 ? 'em alta' : 'em queda') + '</em> em 30 dias'); chips.push(['Ibovespa em 30 dias', pct(ibovMes)]); }
    if (partes.length < 2) return;
    var t = partes.slice(0, -1).join(', ') + ' e ' + partes[partes.length - 1];
    $('momento-txt').innerHTML = t.charAt(0).toUpperCase() + t.slice(1) + '.';
    $('momento-chips').innerHTML = chips.map(function (c) { return '<li>' + esc(c[0]) + '<b>' + esc(c[1]) + '</b></li>'; }).join('');
  }
  var desenharMacro0 = desenharMacro;
  desenharMacro = function () { desenharMacro0(); momento(); };

  /* ---------------- assistente de IA: exemplo fixo (sem chamar a IA na vitrine, para não gastar) ----------------
     Trechos de respostas reais do assistente em 30/11/2026. A lista acende conforme a rolagem e a janela troca a conversa. */
  var CONVERSAS = [
    { p: 'Como está o mercado hoje?', st: 'Consultando cotações e notícias', r: 'O Ibovespa fechou esta segunda-feira (30/11) em alta de **1,01%**, aos **178.348 pontos**, e acumulou ganho de **6,2% em novembro**.\n\nNo câmbio, o dólar fechou a **R$ 5,5685** (+0,19%), acompanhando a força do dólar no mundo. Nos EUA, o S&P 500 subiu 0,65% e a Nasdaq, 1,45%.' },
    { p: 'O que mexeu com o dólar hoje?', st: 'Lendo as manchetes do dia', r: 'O dólar fechou em alta de **0,19%**, a **R$ 5,5685**, descolado da alta da bolsa. As manchetes apontam o ambiente externo:\n- O **DXY**, que mede o dólar contra moedas fortes, subiu **0,39%**, com apostas sobre os juros do Fed (FXStreet).\n- O fortalecimento global da moeda americana pressionou os emergentes, mesmo num dia de alta da bolsa brasileira (InfoMoney).' },
    { p: 'O estrangeiro está comprando ou vendendo na B3?', st: 'Consultando o fluxo da B3', r: 'Vendendo. Pelo boletim mais recente da B3, com dados até **26/11**, o saldo de novembro está negativo em **R$ 10,2 bilhões**, com saída de R$ 1,46 bilhão só no dia 26.\n\nNo ano, o saldo ainda é positivo, em **R$ 25,3 bilhões**.' },
    { nota: true, st: 'Explicando, sem recomendar', r: '**Explica, não recomenda.**\n- Mostra os números e de onde eles vêm\n- Cita as aulas da Educação quando o assunto é conceito\n- Não diz o que comprar, vender ou quando entrar' }
  ];
  function md(t) {
    var linhas = esc(String(t || '')).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split(/\n+/), out = '', lista = false;
    linhas.forEach(function (l) {
      var it = l.match(/^\s*[-•]\s+(.*)$/);
      if (it) { if (!lista) { out += '<ul>'; lista = true; } out += '<li>' + it[1] + '</li>'; return; }
      if (lista) { out += '</ul>'; lista = false; }
      if (l.trim()) out += '<p>' + l + '</p>';
    });
    return out + (lista ? '</ul>' : '');
  }
  var iaAtual = -1, iaTimer = null;
  function iaMostra(i) {
    if (i === iaAtual) return;
    iaAtual = i;
    document.querySelectorAll('#ia-lista li').forEach(function (li) { li.classList.toggle('on', +li.dataset.i === i); });
    var c = CONVERSAS[i], corpo = $('ia-corpo'), st = $('ia-status');
    clearTimeout(iaTimer);
    corpo.innerHTML = c.nota ? '' : '<div class="nv-msg-p">' + esc(c.p) + '</div>';
    st.querySelector('span').textContent = c.st + '…'; st.classList.add('on');
    iaTimer = setTimeout(function () {
      corpo.insertAdjacentHTML('beforeend', '<div class="nv-msg-r' + (c.nota ? ' nota' : '') + '">' + md(c.r) + '</div>');
      st.classList.remove('on');
    }, reduz ? 0 : 900);
  }
  document.querySelectorAll('#ia-lista li').forEach(function (li) { li.addEventListener('click', function () { iaMostra(+li.dataset.i); }); });
  iaMostra(0);
  if ('IntersectionObserver' in window && matchMedia('(min-width: 861px)').matches) {
    var obIa = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) iaMostra(+e.target.dataset.i); }); }, { rootMargin: '-45% 0px -45% 0px' });
    document.querySelectorAll('#ia-lista li').forEach(function (li) { obIa.observe(li); });
  }
  $('ia-f').textContent = 'Trechos de conversas reais com o assistente em 30/11/2026. Dentro do terminal, as respostas usam os dados do momento. Conteúdo informativo, não é recomendação.';

  /* notícias explicadas: cartões de exemplo fixos no HTML (pedido do Dante, 30/11/2026) */

  /* ---------------- mosaico: próximo Copom (opções de Copom da B3) ---------------- */
  fetch(RAW + 'copom/copom.json').then(okJson).then(function (d) {
    var hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
    var r = (d.reunioes || []).filter(function (x) { return x.data >= hoje; })[0];
    if (!r) return;
    var dias = Math.round((Date.parse(r.data) - Date.parse(hoje)) / 864e5);
    $('m-copom-dias').textContent = dias === 0 ? 'Hoje' : dias + (dias === 1 ? ' dia' : ' dias');
    $('m-copom-data').textContent = r.nome || r.data;
    $('m-copom-pontos').innerHTML = Array.apply(null, Array(Math.min(30, Math.max(dias, 0)) + 1)).map(function (_, i) { return '<i' + (i === 0 ? ' class="on"' : '') + '></i>'; }).join('');
    var p = r.vivo && Object.keys(r.vivo).length ? r.vivo : (r.hist && r.hist.length ? r.hist[r.hist.length - 1].p : null);
    if (p) {
      var k = Object.keys(p).sort(function (a, b) { return p[b] - p[a]; })[0], v = +k;
      var nome = v === 0 ? 'manutenção da Selic' : (v > 0 ? 'alta de ' : 'corte de ') + num(Math.abs(v) / 100, 2) + ' ponto';
      $('m-copom-prob').innerHTML = '<b>' + num(p[k], 0) + '%</b> de chance de ' + esc(nome) + ', pelas opções de Copom da B3';
    }
  }).catch(function () { var c = document.querySelector('.m-copom'); if (c) c.hidden = true; });
  fetch(RAW + 'fundamentos/index.json').then(okJson).then(function (d) {
    var n = Array.isArray(d.empresas) ? d.empresas.length : (d.empresas ? Object.keys(d.empresas).length : 0);
    if (n) $('n-empresas').textContent = num(n, 0);
  }).catch(function () {});


  /* 11/12/2026: no celular, botão fixo e ajuda só aparecem depois que o botão do topo sai da tela */
  (function () {
    var cta = document.querySelector('.nv-heroi .nv-cta');
    if (!cta || !('IntersectionObserver' in window)) return;
    new IntersectionObserver(function (es) { document.body.classList.toggle('nv-no-topo', es[0].isIntersecting || es[0].boundingClientRect.top > 0); }).observe(cta);
  })();
})();
