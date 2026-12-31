/* Campanha de janeiro (Dante, 31/12/2026): relógio até o fim real da campanha, 30/01/2027 às 23h59. */
(function () {
  'use strict';
  var root = document.getElementById('mm-campanha-jan');
  if (!root) return;
  // começa já em 31/12/2026 (pedido do Dante) e termina no fim de 30/01/2027
  var start = Date.parse('2026-12-31T00:00:00-03:00');
  var end = Date.parse('2027-01-31T00:00:00-03:00');
  var clock = root.querySelector('[data-campanha-relogio]');
  var interval;
  function tick() {
    var now = Date.now();
    root.hidden = now < start || now >= end;
    if (now >= end) { clearInterval(interval); return; }
    if (root.hidden) return;
    var seconds = Math.ceil((end - now) / 1000), dias = Math.floor(seconds / 86400);
    clock.textContent = (dias ? dias + 'd ' : '') + [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60].map(function (n) { return String(n).padStart(2, '0'); }).join(':');
  }
  interval = setInterval(tick, 1000);
  tick();
}());
