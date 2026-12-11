/* Botão "voltar ao topo" com anel de progresso (11/12/2026).
   O anel dourado enche conforme a página é rolada; no fim fica completo. Clique volta ao início. */
(function () {
  if (document.querySelector('.mm-topo')) return;
  var CLARO = !!(document.currentScript && document.currentScript.dataset.tema === 'claro');
  var R = 20, C = 2 * Math.PI * R;
  var css = document.createElement('style');
  css.textContent =
    '.mm-topo{position:fixed;right:20px;bottom:calc(78px + env(safe-area-inset-bottom,0px));z-index:64;width:48px;height:48px;padding:0;border:0;border-radius:50%;' +
    'background:rgba(8,13,24,.82);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);box-shadow:0 8px 24px -8px rgba(0,0,0,.8),inset 0 0 0 1px rgba(255,255,255,.08);' +
    'color:#f0b90b;cursor:pointer;display:grid;place-items:center;opacity:0;transform:translateY(10px) scale(.9);pointer-events:none;transition:opacity .25s ease,transform .25s ease,background .2s}' +
    '.mm-topo.on{opacity:1;transform:none;pointer-events:auto}' +
    '.mm-topo:hover{background:rgba(16,25,42,.92)}' +
    '.mm-topo:focus-visible{outline:2px solid #f0b90b;outline-offset:3px}' +
    '.mm-topo svg{position:absolute;inset:0;width:100%;height:100%;transform:rotate(-90deg)}' +
    '.mm-topo .tr{fill:none;stroke:rgba(255,255,255,.12);stroke-width:2.5}' +
    '.mm-topo .pg{fill:none;stroke:#f0b90b;stroke-width:2.5;stroke-linecap:round;stroke-dasharray:' + C.toFixed(2) + ';stroke-dashoffset:' + C.toFixed(2) + ';filter:drop-shadow(0 0 3px rgba(240,185,11,.5))}' +
    '.mm-topo i{position:relative;width:16px;height:16px;display:block;transition:transform .2s}' +
    '.mm-topo:hover i{transform:translateY(-2px)}' +
    '@media (max-width:760px){.mm-topo{right:12px;bottom:calc(140px + env(safe-area-inset-bottom,0px));width:44px;height:44px}}' +
    '@media (prefers-reduced-motion:reduce){.mm-topo,.mm-topo i{transition:none}}' +
    /* sem botão de ajuda na página, a setinha desce para o canto */
    'body:not(:has(.mmh-launch)) .mm-topo{bottom:calc(20px + env(safe-area-inset-bottom,0px))}' +
    '@media (max-width:760px){body:not(:has(.mmh-launch)) .mm-topo{bottom:calc(16px + env(safe-area-inset-bottom,0px))}}' +
    /* versão clara (páginas do Jornal, em papel) */
    '.mm-topo.claro{background:rgba(255,255,255,.92);color:#111;box-shadow:0 6px 18px -6px rgba(0,0,0,.25),inset 0 0 0 1px #d9d5cc}' +
    '.mm-topo.claro:hover{background:#fff}.mm-topo.claro .tr{stroke:#e6e1d6}.mm-topo.claro .pg{stroke:#8a5a00;filter:none}.mm-topo.claro:focus-visible{outline-color:#8a5a00}';
  document.head.appendChild(css);
  var b = document.createElement('button');
  b.type = 'button'; b.className = 'mm-topo' + (CLARO ? ' claro' : ''); b.setAttribute('aria-label', 'Voltar ao topo da página'); b.title = 'Voltar ao topo';
  b.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><circle class="tr" cx="24" cy="24" r="' + R + '"/><circle class="pg" cx="24" cy="24" r="' + R + '"/></svg>' +
    '<i aria-hidden="true"><svg viewBox="0 0 16 16" style="position:static;transform:none"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></i>';
  document.body.appendChild(b);
  var pg = b.querySelector('.pg'), pend = false;
  function atualiza() {
    pend = false;
    var el = document.documentElement, max = el.scrollHeight - innerHeight, y = scrollY || el.scrollTop;
    var p = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
    pg.style.strokeDashoffset = (C * (1 - p)).toFixed(2);
    b.classList.toggle('on', y > 400);
  }
  addEventListener('scroll', function () { if (!pend) { pend = true; requestAnimationFrame(atualiza); } }, { passive: true });
  addEventListener('resize', atualiza);
  b.addEventListener('click', function () {
    var suave = !(matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    scrollTo({ top: 0, behavior: suave ? 'smooth' : 'auto' });
    b.blur();
  });
  atualiza();
})();
