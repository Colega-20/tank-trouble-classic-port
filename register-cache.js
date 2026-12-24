// Los navegadores sin Service Worker siguen cargando el juego directamente.
if ('serviceWorker' in navigator) {
  const worker = document.currentScript?.dataset.worker ?? 'cache-worker.php';
  const previousWorker = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!previousWorker || navigator.serviceWorker.controller === previousWorker) return;
    const menu = document.querySelector('#menu');
    const canReload = () => !menu.hidden && !menu.hasAttribute('data-saving-replay') && !document.querySelector('dialog[open]');
    const reloadWhenIdle = () => {
      if (canReload()) window.location.reload();
    };
    if (canReload()) {
      reloadWhenIdle();
    } else {
      new MutationObserver(reloadWhenIdle).observe(menu, { attributes: true, attributeFilter: ['hidden', 'data-saving-replay'] });
      for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('close', reloadWhenIdle);
    }
  }, { once: true });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./' + worker, { updateViaCache: 'none' })
      .catch((error) => console.warn('No se pudo activar la caché del juego.', error));
  }, { once: true });
}
