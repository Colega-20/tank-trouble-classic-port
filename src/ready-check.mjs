export function createReadyCheck(mode) {
  const required = mode !== 2 ? ['KeyQ', 'KeyM', 'Click'] : ['KeyQ', 'KeyM'];
  const ready = new Set();
  return {
    mode,
    ready,
    confirm(key) {
      if (!required.includes(key) || ready.has(key)) return false;
      ready.add(key);
      return true;
    },
    get complete() {
      return required.every((key) => ready.has(key));
    },
    get waitingForPartner() {
      return mode === 1 && ready.size > 0;
    },
  };
}
