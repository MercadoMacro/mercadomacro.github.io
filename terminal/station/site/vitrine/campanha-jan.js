/* Campanha de janeiro: relógio diário informativo, não indica expiração do preço. */
(function () {
  'use strict';
  var root = document.getElementById('mm-campanha-jan');
  if (!root) return;
  var start = Date.parse('2027-01-01T00:00:00-03:00');
  var day = 86400000, end = start + 30 * day;
  var clock = root.querySelector('[data-campanha-relogio]');
  var interval;
  function tick() {
    var now = Date.now();
    root.hidden = now < start || now >= end;
    if (now >= end) { clearInterval(interval); return; }
    if (root.hidden) return;
    var seconds = Math.ceil((day - (now - start) % day) / 1000);
    clock.textContent = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(function (n) { return String(n).padStart(2, '0'); }).join(':');
  }
  interval = setInterval(tick, 1000);
  tick();
}());
