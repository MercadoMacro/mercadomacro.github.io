/* Leitura do Jornal (09/12/2026). Conta a leitura só depois de 8 segundos com a página visível: robôs que abrem todas as
   matérias de uma vez (o pico de 07/12) não contam mais. Manda só o endereço da matéria e de onde a pessoa veio. */
(() => {
  try {
    const p = location.pathname;
    if (!/^\/jornal(\/[a-z0-9-]{1,140})?\/?$/.test(p)) return;
    const q = new URLSearchParams(location.search);
    const dados = JSON.stringify({ p, de: q.get('de') || '', utm: q.get('utm_source') || '', ref: document.referrer || '' });
    let t = null, foi = false;
    const enviar = () => {
      if (foi) return; foi = true;
      const ok = navigator.sendBeacon && navigator.sendBeacon('/api/jornal/leitura', new Blob([dados], { type: 'application/json' }));
      if (!ok) fetch('/api/jornal/leitura', { method: 'POST', body: dados, headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(() => {});
    };
    const armar = () => { clearTimeout(t); if (!foi && document.visibilityState === 'visible') t = setTimeout(enviar, 8000); };
    document.addEventListener('visibilitychange', armar);
    armar();
  } catch (e) { /* sem contagem, sem problema */ }
})();
