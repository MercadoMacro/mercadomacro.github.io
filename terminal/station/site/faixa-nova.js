/* Faixa da Mesa mais enxuta (17/12/2026, pedido do Dante: "não ficar tanta informação, algo mais profissional").
   Antes: 7 caixas soltas (Calendário, Fluxo estrangeiro, Congelar, Risk-on, Restaurar, Montar mesa, 1|2|3), quase tudo
   com a mesma borda e a mesma cor. Agora, 3 grupos:
     - Risk-on como indicador (bolinha + texto, sem caixa);
     - Calendário | Fluxo estrangeiro num bloco só;
     - 1|2|3 à vista e um menu "⋯" com Montar mesa, Congelar cotações e Restaurar layout padrão.
   Congelado, o aviso "Congelado às 14:32 · Descongelar" continua na faixa; editando a mesa, "Concluir" também.
   Nada muda de lugar no HTML (os outros módulos reposicionam os botões a cada segundo): só a ordem do flex e o estilo,
   mais o botão "⋯", que aciona os botões originais (escondidos).
   Prévia: ?faixa=nova liga, ?faixa=antiga desliga (fica guardado no navegador). */
(function () {
  'use strict';
  const CHAVE = 'mm_faixa_nova';
  // 17/12/2026: aprovada pelo Dante e ligada para todos (?faixa=antiga guarda a escolha de voltar à antiga)
  let ligado = true;
  try {
    const q = new URLSearchParams(location.search).get('faixa');
    if (q === 'antiga') localStorage.setItem(CHAVE, '0');
    if (q === 'nova') localStorage.removeItem(CHAVE);
    ligado = localStorage.getItem(CHAVE) !== '0';
  } catch (e) { /* sem armazenamento: faixa nova */ }
  if (!ligado) return;
  document.documentElement.classList.add('fx-nova');

  let menu = null;
  const qb = () => document.querySelector('.qbanner');
  const naMesa = () => !!document.getElementById('mesa-panel')?.classList.contains('active');

  function fecharMenu() {
    if (!menu) return;
    menu.remove(); menu = null;
    const b = qb()?.querySelector('.qb-mais'); if (b) b.setAttribute('aria-expanded', 'false');
  }
  function abrirMenu(btn) {
    if (menu) { fecharMenu(); return; }
    const q = qb(); if (!q) return;
    const montar = q.querySelector('[data-mj-montar]'), restaurar = q.querySelector('[data-mj-restaurar]'), cg = q.querySelector('.qb-cg');
    const congelado = !!window.MMCongelar?.ativo?.();
    const itens = [];
    if (montar && !montar.hidden) itens.push(['fa-th-large', montar.classList.contains('on') ? 'Concluir montagem' : 'Montar mesa', () => montar.click()]);
    if (cg) itens.push(['fa-snowflake', congelado ? 'Descongelar cotações' : 'Congelar cotações', () => cg.click()]);
    if (montar && !montar.hidden && restaurar) itens.push(['fa-undo', 'Restaurar layout padrão', () => restaurar.click()]);
    if (!itens.length) return;
    menu = document.createElement('div');
    menu.className = 'qb-mais-menu'; menu.setAttribute('role', 'menu');
    menu.innerHTML = itens.map(([ic, t], i) => `<button type="button" role="menuitem" data-i="${i}"><i class="fas ${ic}" aria-hidden="true"></i><span>${t}</span></button>`).join('');
    menu.addEventListener('click', (ev) => {
      const it = ev.target.closest('[data-i]'); if (!it) return;
      const fn = itens[+it.dataset.i][2]; fecharMenu(); fn();
    });
    document.body.append(menu);
    const r = btn.getBoundingClientRect();
    menu.style.top = `${Math.round(r.bottom + 6)}px`;
    menu.style.right = `${Math.round(innerWidth - r.right)}px`;
    btn.setAttribute('aria-expanded', 'true');
    menu.querySelector('button')?.focus();
  }
  document.addEventListener('mousedown', (ev) => { if (menu && !menu.contains(ev.target) && !ev.target.closest('.qb-mais')) fecharMenu(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && menu) { ev.stopPropagation(); fecharMenu(); } }, true);
  addEventListener('resize', fecharMenu);

  function botao() {
    const q = qb(); if (!q) return;
    let b = q.querySelector('.qb-mais');
    if (!b) {
      b = document.createElement('button');
      b.type = 'button'; b.className = 'qb-mais';
      b.title = 'Mais opções da Mesa'; b.setAttribute('aria-label', 'Mais opções da Mesa');
      b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false');
      b.innerHTML = '<i class="fas fa-ellipsis-h" aria-hidden="true"></i>';
      b.addEventListener('click', () => abrirMenu(b));
      q.append(b);
    }
    const mj = q.querySelector('.qb-mj');
    b.hidden = !naMesa() || !mj || mj.hidden;
    if (b.hidden) fecharMenu();
  }
  setInterval(botao, 1000);
  setTimeout(botao, 300);

  const css = document.createElement('style');
  css.textContent = `
  html.fx-nova { --fx-neutro: var(--text-2); --fx-borda: var(--line); }
  html.fx-nova[data-term="on"] { --fx-neutro: #a3a3a3; --fx-borda: #333; }
  /* ordem: frase · indicador · bloco de consulta · aviso de congelado · 1|2|3 · ⋯ */
  html.fx-nova .qbanner > .qb-temp { order: 1; margin-left: auto !important; }
  html.fx-nova .qbanner > .qb-cal:not(.qb-fx) { order: 2; margin-left: 16px !important; }
  html.fx-nova .qbanner > .qb-fx { order: 3; margin-left: -9px !important; } /* a faixa tem gap de 8px */
  html.fx-nova .qbanner > .qb-cg { order: 4; margin-left: 12px !important; }
  html.fx-nova .qbanner > .qb-mj { order: 5; margin-left: 16px !important; }
  html.fx-nova .qbanner > .qb-mais { order: 6; }
  html.fx-nova .qbanner > .qb-ms { order: 7; }

  /* Risk-on: indicador, sem caixa */
  html.fx-nova body .qbanner .qb-temp { border: 0 !important; background: none !important; min-width: 0 !important; padding: 0 4px !important; }

  /* Calendário | Fluxo estrangeiro: um bloco */
  html.fx-nova body .qbanner .qb-cal { color: var(--fx-neutro) !important; border-color: var(--fx-borda) !important; background: none !important; }
  html.fx-nova body .qbanner .qb-cal:not(.qb-fx) { border-top-right-radius: 0 !important; border-bottom-right-radius: 0 !important; }
  html.fx-nova body .qbanner .qb-fx { border-top-left-radius: 0 !important; border-bottom-left-radius: 0 !important; }
  html.fx-nova body .qbanner .qb-cal:hover { color: var(--text) !important; background: var(--surface-2, rgba(255,255,255,.05)) !important; }
  html.fx-nova body .qbanner .qb-cal i { opacity: .8; }

  /* Congelar e Montar mesa saem da faixa (vão para o ⋯); voltam como aviso quando ativos */
  html.fx-nova .qbanner .qb-cg:not(.ativo) { display: none !important; }
  html.fx-nova .qbanner .qb-mj [data-mj-montar]:not(.on) { display: none !important; }

  /* 1|2|3: o único laranja da faixa */
  html.fx-nova body .qbanner .qb-mj-seg { border-color: var(--fx-borda) !important; }
  html.fx-nova body .qbanner .qb-mj-seg .qb-mj-n:not(.on) { color: var(--fx-neutro) !important; background: none !important; }

  .qb-mais { flex: 0 0 auto; margin-left: 6px; width: 30px; height: 26px; box-sizing: border-box; display: inline-grid; place-items: center; padding: 0; font: inherit; font-size: 13px; color: var(--fx-neutro); background: none; border: 1px solid var(--fx-borda); border-radius: 999px; cursor: pointer; }
  .qb-mais:hover, .qb-mais[aria-expanded="true"] { color: var(--text); background: var(--surface-2, rgba(255,255,255,.05)); }
  .qb-mais[hidden] { display: none; }
  html[data-term="on"] .qb-mais { border-radius: 0; }
  .qb-mais-menu { position: fixed; z-index: 9100; min-width: 220px; padding: 6px; background: var(--surface, #0e1524); border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 14px 36px rgba(0,0,0,.4); display: flex; flex-direction: column; }
  html[data-term="on"] .qb-mais-menu { border-radius: 0; box-shadow: none; border-color: #333; background: #0a0a0a; }
  .qb-mais-menu button { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 10px; font: inherit; font-size: 13px; text-align: left; color: var(--text); background: none; border: 0; border-radius: 6px; cursor: pointer; }
  .qb-mais-menu button i { width: 14px; text-align: center; color: var(--text-3); font-size: 12px; }
  .qb-mais-menu button:hover, .qb-mais-menu button:focus-visible { background: var(--surface-2, rgba(255,255,255,.06)); outline: none; }
  `;
  document.head.append(css);
})();
