/* Campanha de janeiro (Dante, 31/12/2026): relógio até o fim real da campanha, 30/01/2027 às 23h59.
   Faixa no topo da vitrine (acima do menu) com o desconto e o relógio; o X esconde até o fim da visita
   e a faixa some sozinha quando a campanha acaba. O quadro em Planos usa o mesmo relógio. */
(function () {
  'use strict';
  // começa já em 31/12/2026 (pedido do Dante) e termina no fim de 30/01/2027
  var start = Date.parse('2026-12-31T00:00:00-03:00');
  var end = Date.parse('2027-01-31T00:00:00-03:00');
  var root = document.getElementById('mm-campanha-jan');
  var clock = root && root.querySelector('[data-campanha-relogio]');
  var faixa = null, faixaClock = null, fechada = false;
  try { fechada = sessionStorage.getItem('mm_camp_jan_x') === '1'; } catch (e) { /* sem armazenamento */ }
  function montaFaixa() {
    var topo = document.querySelector('.nv-top');
    if (!topo || fechada) return;
    faixa = document.createElement('div');
    faixa.id = 'mm-camp-faixa';
    faixa.setAttribute('role', 'region');
    faixa.setAttribute('aria-label', 'Campanha de janeiro');
    faixa.innerHTML = '<a class="mm-cf-link" href="#planos"><b>Campanha de janeiro</b><span class="mm-cf-off">até 72% OFF</span>'
      + '<span class="mm-cf-rel">termina em <time data-cf-relogio>30d 00:00:00</time></span><span class="mm-cf-ver">Ver os planos</span></a>'
      + '<button type="button" class="mm-cf-x" aria-label="Fechar o aviso da campanha">×</button>';
    topo.parentNode.insertBefore(faixa, topo);
    faixaClock = faixa.querySelector('[data-cf-relogio]');
    faixa.querySelector('.mm-cf-x').addEventListener('click', function () {
      faixa.remove(); faixa = null; faixaClock = null;
      try { sessionStorage.setItem('mm_camp_jan_x', '1'); } catch (e) { /* sem armazenamento */ }
    });
  }
  var interval;
  function texto(now) {
    var seconds = Math.ceil((end - now) / 1000), dias = Math.floor(seconds / 86400);
    return (dias ? dias + 'd ' : '') + [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60].map(function (n) { return String(n).padStart(2, '0'); }).join(':');
  }
  function tick() {
    var now = Date.now(), ativa = now >= start && now < end;
    if (root) root.hidden = !ativa;
    if (!ativa) {
      if (faixa) { faixa.remove(); faixa = null; }
      if (now >= end) clearInterval(interval);
      return;
    }
    if (!faixa && !fechada) montaFaixa();
    var t = texto(now);
    if (clock) clock.textContent = t;
    if (faixaClock) faixaClock.textContent = t;
  }
  interval = setInterval(tick, 1000);
  tick();
}());
