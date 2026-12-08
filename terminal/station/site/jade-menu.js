/* 08/12/2026 (Dante): a Jade sai do canto da tela e vira um item "Assistente" no menu lateral (no celular, nos
   Atalhos do menu). Quem quiser o robô flutuante de volta liga em Ajustes > Jeito da Jade. Ela continua só
   respondendo quando a pessoa pergunta. Prévia: liga com ?jade=menu e desliga com ?jade=antes (fica lembrado
   neste navegador); sem isso, nada muda. */
(() => {
  let ligado = false;
  try {
    const v = new URLSearchParams(location.search).get('jade');
    if (v === 'menu') localStorage.setItem('mm_jade_menu', '1'); else if (v === 'antes') localStorage.removeItem('mm_jade_menu');
    ligado = localStorage.getItem('mm_jade_menu') === '1';
  } catch (e) { /* sem armazenamento */ }
  if (!ligado) return;
  const prefs = () => { try { return JSON.parse(localStorage.getItem('trader_prefs_v1') || '{}') || {}; } catch (e) { return {}; } };
  // quem chega pelo Radar do WhatsApp é recebido pela Jade nessa visita
  let doRadar = false;
  try { const p = new URLSearchParams(location.search); doRadar = /radar/i.test(p.get('origem') || p.get('utm_source') || p.get('de') || ''); } catch (e) { /* sem endereço */ }
  const css = document.createElement('style');
  css.textContent = 'body.jade-recolhida #ia-fab,body.jade-recolhida .rq{display:none!important}';
  document.head.append(css);
  const sync = () => document.body.classList.toggle('jade-recolhida', !(prefs().jadeFlutuante === true || doRadar));
  sync();
  const abrir = () => {
    if (window.MMAssistente) return window.MMAssistente.abrir();
    let n = 0; const t = setInterval(() => { if (window.MMAssistente) { clearInterval(t); window.MMAssistente.abrir(); } else if (++n > 30) clearInterval(t); }, 200);
  };
  const noLado = () => {
    const foot = document.querySelector('.side .side-foot');
    if (!foot) return false;
    if (document.getElementById('side-jade')) return true;
    const b = document.createElement('button');
    b.className = 'side-item'; b.id = 'side-jade'; b.title = 'Assistente de IA (Jade)';
    b.innerHTML = '<i class="si-ico fas fa-robot" aria-hidden="true"></i><span class="si-lbl">Assistente</span>';
    b.addEventListener('click', abrir);
    foot.prepend(b);
    return true;
  };
  const noCelular = () => {
    const r = document.getElementById('mn-summary')?.closest('.mn-row');
    if (!r) return false;
    if (document.getElementById('mn-jade')) return true;
    const row = document.createElement('div'); row.className = 'mn-row';
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'mn-jade'; b.className = 'mn-atalho';
    b.innerHTML = '<i class="fas fa-robot" aria-hidden="true"></i><span>Assistente (Jade)</span>';
    b.addEventListener('click', () => { const l = r.parentElement; if (l) l.hidden = true; abrir(); });
    row.append(b); r.after(row);
    return true;
  };
  let n = 0;
  const t = setInterval(() => { const a = noLado(), c = noCelular(); if ((a && c) || ++n > 40) clearInterval(t); }, 250);
  window.MMJadeMenu = { sync };
})();
