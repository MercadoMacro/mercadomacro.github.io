/* Tela cheia (09/12/2026, pedido do Dante): botão na ponta direita da faixa de cotações do topo. Usa a tela cheia do
   navegador na página inteira, então continua valendo ao trocar de aba. Clicar de novo (ou Esc) volta ao normal.
   Some onde o navegador não oferece tela cheia (iPhone, por exemplo). */
(function () {
  'use strict';
  const pode = !!(document.fullscreenEnabled && document.documentElement.requestFullscreen);
  let bt = null;

  function pintar() {
    if (!bt) return;
    const on = !!document.fullscreenElement;
    bt.innerHTML = `<i class="fas ${on ? 'fa-compress' : 'fa-expand'}" aria-hidden="true"></i>`;
    bt.title = on ? 'Sair da tela cheia (Esc)' : 'Tela cheia';
    bt.setAttribute('aria-label', bt.title);
    bt.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  function alternar() {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {
      try { window.toast?.('O navegador não deixou abrir em tela cheia.'); } catch (e) { /* nada */ }
    });
  }
  function colocar() {
    const tk = document.getElementById('ticker');
    if (!pode || !tk) return;
    if (!bt) {
      bt = document.createElement('button');
      bt.type = 'button'; bt.className = 'tk-cheia';
      // 09/12/2026: o foco ficava no botão e a faixa pausa quando algo dentro dela tem foco; solta o foco depois do clique
      bt.addEventListener('click', (ev) => { ev.stopPropagation(); alternar(); bt.blur(); });
      pintar();
    }
    // 09/12/2026 (Dante): o botão fica à parte, fora da caixa da faixa, na mesma linha dela
    const top = tk.parentElement;
    if (document.body.classList.contains('hdr2') && top && top.classList.contains('topbar')) {
      if (bt.parentNode !== top || bt.previousElementSibling !== tk) tk.after(bt);
    } else if (bt.parentNode !== tk || tk.lastElementChild !== bt) tk.append(bt);
  }
  document.addEventListener('fullscreenchange', pintar);
  setTimeout(colocar, 200);
  setInterval(colocar, 2000);

  const css = document.createElement('style');
  css.textContent = `
  body.hdr2 .topbar > .tk-cheia { grid-area:ticker; justify-self:end; align-self:center; width:40px; height:40px; display:inline-flex; align-items:center; justify-content:center; padding:0; border:1px solid var(--line); border-radius:10px; background:var(--surface); color:var(--text-2); cursor:pointer; font-size:13px; }
  body.hdr2 .topbar > .tk-cheia:hover { color:var(--text); border-color:var(--line-2); }
  body.hdr2 .topbar > .tk-cheia[aria-pressed="true"] { color:var(--accent); }
  html body.hdr2 .topbar:has(> .tk-cheia) > .ticker { margin-right:48px !important; }
  @media (max-width: 900px) { body.hdr2 .topbar > .tk-cheia { display:none; } html body.hdr2 .topbar:has(> .tk-cheia) > .ticker { margin-right:0 !important; } }
  .ticker .tk-cheia { flex:0 0 auto; align-self:stretch; display:inline-flex; align-items:center; justify-content:center; width:38px; margin:-4px -4px -4px 4px; padding:0; border:0; border-left:1px solid var(--line); background:none; color:var(--text-2); cursor:pointer; font-size:13px; }
  .ticker .tk-cheia:hover { color:var(--text); background:color-mix(in srgb, var(--text) 6%, transparent); }
  .ticker .tk-cheia[aria-pressed="true"] { color:var(--accent); }
  @media (max-width: 900px) { .ticker .tk-cheia { display:none; } }
  `;
  document.head.append(css);
})();
