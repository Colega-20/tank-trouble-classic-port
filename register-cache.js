// Los navegadores sin Service Worker siguen cargando el juego directamente.
if ('serviceWorker' in navigator) {
  const previousWorker = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!previousWorker || navigator.serviceWorker.controller === previousWorker) return;
    const menu = document.querySelector('#menu');
    const reloadWhenIdle = () => {
      if (menu.hidden || document.querySelector('dialog')?.open) return;
      window.location.reload();
    };
    if (!menu.hidden && !document.querySelector('dialog')?.open) {
      reloadWhenIdle();
    } else {
      new MutationObserver(reloadWhenIdle).observe(menu, { attributes: true, attributeFilter: ['hidden'] });
      document.querySelector('dialog')?.addEventListener('close', reloadWhenIdle);
    }
  }, { once: true });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./cache-worker.php', { updateViaCache: 'none' })
      .catch((error) => console.warn('No se pudo activar la caché del juego.', error));
  }, { once: true });
}
