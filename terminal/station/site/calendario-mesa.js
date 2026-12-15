/* Calendário econômico na Mesa (09/12/2026, pedido do Dante). Um botão com ícone de calendário na faixa do topo,
   ao lado do Congelar, abre a mesma agenda da aba Calendário (dias, países, impacto e a lista de eventos) numa janela.
   Fecha no X, com Esc ou clicando fora. A lista é a da aba (o elemento #ecal muda de lugar enquanto a janela está
   aberta e volta depois), então filtros e atualizações são os mesmos.
   Aprovado e liberado para todos em 09/12/2026. */
(function () {
  'use strict';
  // 09/12/2026: aprovado pelo Dante; vale para todos (a chave da prévia saiu)
  try { localStorage.removeItem('mm_calmesa'); } catch (e) { /* nada */ }
  const ligado = () => true;

  let fundo = null, marca = null, ultimoFoco = null;

  function abrir() {
    const ecal = document.getElementById('ecal');
    if (!ecal || fundo) return;
    ultimoFoco = document.activeElement;
    marca = document.createComment('ecal');
    ecal.before(marca);
    fundo = document.createElement('div');
    fundo.className = 'mm-calm-fundo';
    fundo.innerHTML = `<div class="mm-calm" role="dialog" aria-modal="true" aria-labelledby="mm-calm-t">
      <div class="mm-calm-h"><i class="fas fa-calendar-alt" aria-hidden="true"></i><h2 id="mm-calm-t">Calendário econômico</h2>
        <span class="mm-calm-sp"></span>
        <button type="button" class="mm-calm-ir">Abrir a aba Calendário</button>
        <button type="button" class="mm-calm-x" aria-label="Fechar"><i class="fas fa-times" aria-hidden="true"></i></button></div>
      <div class="mm-calm-c"></div></div>`;
    fundo.querySelector('.mm-calm-c').append(ecal);
    document.body.append(fundo);
    document.body.classList.add('mm-calm-aberto');
    // os dados são os da aba; se ainda não chegaram, busca agora
    try {
      if (!(window.__calFeed && window.__calFeed.length) && typeof refreshEcal === 'function') refreshEcal();
      else if (typeof renderEcal === 'function') renderEcal();
    } catch (e) { /* a lista mostra o próprio aviso */ }
    fundo.addEventListener('mousedown', (ev) => { if (ev.target === fundo) fechar(); });
    fundo.querySelector('.mm-calm-x').addEventListener('click', fechar);
    fundo.querySelector('.mm-calm-ir').addEventListener('click', () => { fechar(); document.querySelector('[data-tab="calendar-panel"]')?.click(); });
    fundo.querySelector('.mm-calm-x').focus();
  }
  function fechar() {
    if (!fundo) return;
    const ecal = fundo.querySelector('#ecal');
    if (ecal && marca && marca.parentNode) marca.replaceWith(ecal);
    fundo.remove(); fundo = null; marca = null;
    document.body.classList.remove('mm-calm-aberto');
    try { ultimoFoco && ultimoFoco.focus && ultimoFoco.focus(); } catch (e) { /* nada */ }
  }
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && fundo) { ev.stopPropagation(); fechar(); } }, true);
  window.MMCalMesa = { abrir, fechar }; // o cartão "Próximo evento" da Mesa 1 abre esta janela (09/12/2026)

  function botao() {
    const qb = document.querySelector('.qbanner'); if (!qb) return;
    let b = qb.querySelector('.qb-cal');
    if (!ligado()) { if (b) b.remove(); return; }
    const cg = qb.querySelector('.qb-cg'), temp = qb.querySelector('.qb-temp');
    if (!b) {
      b = document.createElement('button');
      b.type = 'button'; b.className = 'qb-cal';
      b.title = 'Calendário econômico'; b.setAttribute('aria-label', 'Abrir o calendário econômico');
      // 15/12/2026: com o nome escrito (só o ícone quase não recebia clique)
      b.innerHTML = '<i class="fas fa-calendar-alt" aria-hidden="true"></i><span>Calendário</span>';
      b.addEventListener('click', abrir);
    }
    const ref = cg || temp;
    if (ref && b.nextElementSibling !== ref) ref.before(b); else if (!ref && !b.parentNode) qb.append(b);
    b.hidden = !document.getElementById('mesa-panel')?.classList.contains('active');
  }
  setInterval(botao, 1000);
  setTimeout(botao, 300);

  const css = document.createElement('style');
  css.textContent = `
  .qbanner .qb-cal { margin-left:auto; flex:0 0 auto; font:inherit; color:var(--text-2); background:none; border:1px solid var(--line); border-radius:999px; height:26px; box-sizing:border-box; padding:0 11px; gap:6px; font-size:12px; font-weight:600; white-space:nowrap; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; }
  @media (max-width: 520px) { .qbanner .qb-cal span { display:none; } .qbanner .qb-cal { padding:0; width:28px; } }
  .qbanner .qb-cal:hover { color:var(--text); border-color:var(--line-2); }
  .qbanner .qb-cal[hidden] { display:none; }
  .qbanner .qb-cal i { font-size:12px; }
  .qbanner .qb-cal + .qb-cg, .qbanner .qb-cal + .qb-temp { margin-left:6px; }
  .mm-calm-fundo { position:fixed; inset:0; z-index:9000; background:rgba(3,7,15,.55); display:flex; align-items:flex-start; justify-content:center; padding:7vh 16px 16px; }
  .mm-calm { width:min(920px, 100%); max-height:86vh; display:flex; flex-direction:column; background:var(--surface, #0e1524); color:var(--text); border:1px solid var(--line); border-radius:14px; box-shadow:0 24px 60px rgba(0,0,0,.45); overflow:hidden; }
  .mm-calm-h { display:flex; align-items:center; gap:10px; padding:12px 14px 10px 18px; border-bottom:1px solid var(--line); }
  .mm-calm-h > i { color:var(--accent); }
  .mm-calm-h h2 { margin:0; font-size:16px; font-weight:600; }
  .mm-calm-sp { flex:1; }
  .mm-calm-ir { font:inherit; font-size:12px; color:var(--text-2); background:none; border:1px solid var(--line); border-radius:999px; padding:3px 11px; cursor:pointer; white-space:nowrap; }
  .mm-calm-ir:hover { color:var(--text); border-color:var(--line-2); }
  .mm-calm-x { width:32px; height:32px; border-radius:8px; border:0; background:none; color:var(--text-2); cursor:pointer; font-size:16px; }
  .mm-calm-x:hover { background:var(--surface-2, rgba(255,255,255,.06)); color:var(--text); }
  .mm-calm-c { overflow:auto; padding:12px 16px 16px; }
  .mm-calm-c .ecal.hidden, .mm-calm-c .ecal { display:block !important; }
  body.mm-calm-aberto { overflow:hidden; }
  @media (max-width:640px) { .mm-calm-fundo { padding:0; } .mm-calm { max-height:100vh; height:100%; border-radius:0; } .mm-calm-ir { display:none; } }
  `;
  document.head.append(css);
})();
