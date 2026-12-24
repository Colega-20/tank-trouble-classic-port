import { RADIANS_PER_DEGREE, clamp, normalizeAngle, distanceBetween, angleTo } from './geometry.mjs';
import { createReadyCheck } from './ready-check.mjs';

// Convierte entradas humanas en órdenes de conducción y disparo.
export function createControls({
  canvas,
  panel,
  menu,
  canvasWidth,
  canvasHeight,
  worldScale,
  wallContact,
  getState,
  getLaikaInput,
  beginMatch,
  render,
  sound,
  onHome,
  onSettings,
  onDebugToggle,
  getReplay,
  readyUi = globalThis.document,
}) {
  // keys conserva pulsaciones mantenidas; taps dura un solo paso de simulación.
  const keys = new Set();
  const taps = new Set();
  const mouse = { x: 356, y: 245, down: false };
  const readyScreen = readyUi?.querySelector('#ready-screen');
  const readyCards = [...(readyScreen?.querySelectorAll('[data-ready-key]') ?? [])];
  const readyStatus = readyUi?.querySelector('#ready-status');
  const readyTeam = readyUi?.querySelector('#ready-team');
  const difficulties = ['baby', 'normal', 'expert'];
  const difficultyNames = ['Baby', 'Normal', 'Experta'];
  const difficultySlider = readyUi?.querySelector('#ready-difficulty');
  const readyCoop = readyUi?.querySelector('#ready-coop');
  const heldReadyKeys = new Set();
  let readyCheck = null;
  let readyTimer = null;
  const READY_FEEDBACK_MS = 1500;

  const mouseGuideDistance = () => 24 * worldScale();
  const remoteAimDeadZone = () => 6 * worldScale();

  // El centro del círculo delante del cañón sirve también para frenar el tanque azul.
  function mouseFollowStep(tank, target, aim) {
    const distance = distanceBetween(tank, target);
    const error = distance - mouseGuideDistance();
    const alignment = Math.cos(normalizeAngle(aim - tank.angle) * RADIANS_PER_DEGREE);
    const scale = worldScale();
    if (Math.abs(error) <= 0.04 * scale || alignment <= 0 || (error < 0 && alignment < 0.98)) return 0;
    return clamp(error, -0.5 * scale, 0.8 * scale) * alignment;
  }

  // El puntero dirige el deslizamiento cuando una pared bloquea el avance.
  function slideTowardPointer(tank, target, direction, contact, fitted, hull, step) {
    const tangentX = -contact.y;
    const tangentY = contact.x;
    const separation = ((fitted?.x ?? tank.x) - tank.x) * contact.x + ((fitted?.y ?? tank.y) - tank.y) * contact.y;
    const guideX = tank.x + direction.x * mouseGuideDistance();
    const guideY = tank.y + direction.y * mouseGuideDistance();
    const along = (target.x - guideX) * tangentX + (target.y - guideY) * tangentY;
    const limit = Math.abs(step) * 0.72;
    const slide = Math.abs(along) <= 0.15 * worldScale() ? 0 : clamp(along, -limit, limit);
    const faceX = tank.x + contact.x * separation;
    const faceY = tank.y + contact.y * separation;
    const x = faceX + tangentX * slide;
    const y = faceY + tangentY * slide;
    if (!wallContact(x, y, hull)) return { x, y };
    if (!wallContact(faceX, faceY, hull)) return { x: faceX, y: faceY };
    return null;
  }

  // Selecciona el esquema de cada jugador y conserva el control del misil remoto.
  function control(tank) {
    if (tank.ai) return getLaikaInput(tank);
    const { mode, mouseVsLaika, mouseTankId, maze, arrowsVsLaika } = getState();
    if ((mode === 3 || mouseVsLaika) && tank.id === mouseTankId) {
      const steeredObject = tank.missile && tank.weapon === 'remote' ? tank.missile : tank;
      const target = { x: mouse.x - maze.ox, y: mouse.y - maze.oy };
      const fire = mouse.down || taps.has('Click');
      if (!mouse.active) return { fire };
      if (steeredObject !== tank) return { aim: distanceBetween(steeredObject, target) > remoteAimDeadZone() ? angleTo(steeredObject, target) : null, fire };
      return { target, fire };
    }
    const [up, left, down, right, key] = (mode === 1 ? arrowsVsLaika && tank.id === 0 : tank.id === 1)
      ? ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'KeyM']
      : ['KeyE', 'KeyS', 'KeyD', 'KeyF', 'KeyQ'];
    return { left: keys.has(left), right: keys.has(right), forward: keys.has(up), back: keys.has(down), fire: keys.has(key) || taps.has(key) };
  }

  function keyDown(event) {
    if (event.code.startsWith('Arrow')) event.preventDefault();
    if (!event.repeat) taps.add(event.code);
    keys.add(event.code);
  }

  function keyUp(event) {
    keys.delete(event.code);
  }

  function clearTaps() {
    taps.clear();
  }

  function resetKeys() {
    keys.clear();
    taps.clear();
    if (!getState().replayActive) mouse.down = mouse.active = false;
  }

  function closeReadyScreen() {
    clearTimeout(readyTimer);
    readyTimer = null;
    readyCheck = null;
    readyScreen.hidden = true;
  }

  function openReadyScreen(selectedMode) {
    resetKeys();
    heldReadyKeys.clear();
    closeReadyScreen();
    readyCheck = createReadyCheck(selectedMode);
    readyScreen.hidden = false;
    readyScreen.classList.toggle('ready-laika', selectedMode === 1);
    menu.hidden = true;
    readyTeam.hidden = selectedMode !== 1;
    readyStatus.textContent = selectedMode === 1 ? 'Confirma con tu control para iniciar la cuenta atrás.' : '';
    const playerKeys = selectedMode === 1 ? ['KeyM', 'KeyQ', 'Click'] : ['KeyQ', 'KeyM', 'Click'];
    for (const card of readyCards) {
      const code = card.dataset.readyKey;
      card.hidden = code === 'Click' && selectedMode === 2;
      if (!card.hidden) card.querySelector('h2').textContent = 'Jugador ' + (playerKeys.indexOf(code) + 1);
      card.classList.remove('confirmed');
      card.querySelector('p').textContent = { Click: 'Clic izquierdo', KeyQ: 'Presiona Q', KeyM: 'Presiona M' }[code];
    }
    canvas.focus({ preventScroll: true });
    render();
  }

  function confirmReady(code) {
    const check = readyCheck;
    if (!check?.confirm(code)) return;
    if (code !== 'Click') heldReadyKeys.add(code);
    const card = readyCards.find((item) => item.dataset.readyKey === code);
    card.classList.add('confirmed');
    card.querySelector('p').textContent = 'Listo';
    sound('load');
    if (check.complete) {
      clearTimeout(readyTimer);
      readyStatus.textContent = '';
      readyTimer = setTimeout(() => {
        if (readyCheck === check) start(check.mode, check.ready);
      }, READY_FEEDBACK_MS);
    } else if (check.waitingForPartner && readyTimer === null) {
      const deadline = performance.now() + 3000;
      function countDown() {
        if (readyCheck !== check) return;
        const remaining = deadline - performance.now();
        if (remaining <= 0) {
          start(1, check.ready);
          return;
        }
        readyStatus.textContent = 'Otros jugadores pueden unirse. La partida empieza en ' + Math.ceil(remaining / 1000) + ' s.';
        readyTimer = setTimeout(countDown, Math.min(1000, remaining));
      }
      countDown();
    }
  }

  function start(n, readyPlayers) {
    const arrowsVsLaika = n === 1 && readyPlayers.has('KeyM');
    const duoVsLaika = n === 1 && readyPlayers.has('KeyQ');
    const mouseVsLaika = n === 1 && readyPlayers.has('Click');
    const mouseTankId = mouseVsLaika ? Number(arrowsVsLaika) + Number(duoVsLaika) : 2;
    const cooperative = n === 1 && readyPlayers.size > 1 && readyCoop.checked;
    const difficulty = n === 1 ? difficulties[difficultySlider.valueAsNumber] : 'normal';
    closeReadyScreen();
    resetKeys();
    beginMatch(n, { arrowsVsLaika, duoVsLaika, mouseVsLaika, mouseTankId, cooperative, difficulty });
  }

  // Lee el puntero de toda la ventana, incluidos los márgenes del tablero.
  function pointer(event) {
    const { mode, mouseVsLaika, replayActive } = getState();
    if (replayActive || (mode !== 3 && !mouseVsLaika) || panel.open) return;
    if (event.pointerType === 'touch' && (!event.isPrimary || event.target !== canvas)) return;
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    mouse.x = ((event.clientX - bounds.left) * canvasWidth) / bounds.width;
    mouse.y = ((event.clientY - bounds.top) * canvasHeight) / bounds.height;
    mouse.active = true;
  }

  function bindPointer() {
    window.addEventListener('contextmenu', (event) => {
      if (panel.open) return;
      const { mode, mouseVsLaika } = getState();
      if (event.target === canvas && (mode === 3 || mouseVsLaika || mode > 0)) event.preventDefault();
    });
    window.addEventListener('pointermove', pointer, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => {
      if (!getState().replayActive) mouse.active = mouse.down = false;
    });
    canvas.onpointerdown = (event) => {
      const { replayActive } = getState();
      if (event.button !== 0 || replayActive) return;
      if (readyCheck) {
        confirmReady('Click');
        return;
      }
      pointer(event);
      mouse.down = true;
      taps.add('Click');
    };
    window.addEventListener('pointerup', () => (mouse.down = false));
    window.addEventListener('pointercancel', resetKeys);
  }

  function bindKeyboard() {
    window.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const replay = getReplay();
      if (event.code === 'F3' && !replay.historyOpen) {
        event.preventDefault();
        if (!event.repeat) onDebugToggle();
        return;
      }
      if (replay.active) {
        if (event.code === 'Escape') replay.close();
        if (!event.target.closest?.('select') && (event.code === 'ArrowLeft' || event.code === 'ArrowRight')) {
          event.preventDefault();
          replay.skip(event.code === 'ArrowLeft' ? -5 : 5);
        }
        return;
      }
      if (replay.historyOpen || panel.open) return;
      if (event.code === 'Escape' && (getState().mode || readyCheck)) {
        onHome();
        return;
      }
      if (event.code === 'KeyP') {
        event.preventDefault();
        if (!event.repeat) onSettings();
        return;
      }
      if (readyCheck) {
        if (!event.repeat && (event.code === 'KeyM' || event.code === 'KeyQ')) confirmReady(event.code);
        return;
      }
      if (heldReadyKeys.has(event.code) || !getState().mode) return;
      keyDown(event);
    });
    window.addEventListener('keyup', (event) => {
      keyUp(event);
      heldReadyKeys.delete(event.code);
    });
    window.addEventListener('blur', () => {
      resetKeys();
      heldReadyKeys.clear();
    });
  }

  function clearReadyKeys() {
    heldReadyKeys.clear();
  }

  function bindReadyButtons() {
    difficultySlider.addEventListener('input', () => {
      const position = difficultySlider.valueAsNumber;
      difficultySlider.setAttribute('aria-valuetext', difficultyNames[position]);
      difficultySlider.style.setProperty('--difficulty-progress', position * 100 + '%');
    });
    readyUi.querySelector('#ready-mouse').onclick = () => confirmReady('Click');
    readyScreen.addEventListener('pointerdown', (event) => {
      if (event.button === 0 && !event.target.closest('button, input, label')) confirmReady('Click');
    });
  }

  return {
    mouse,
    control,
    mouseGuideDistance,
    mouseFollowStep,
    slideTowardPointer,
    keyDown,
    keyUp,
    clearTaps,
    resetKeys,
    closeReadyScreen,
    openReadyScreen,
    clearReadyKeys,
    bindPointer,
    bindKeyboard,
    bindReadyButtons,
    get readyCheck() {
      return readyCheck;
    },
    get readyTeam() {
      return readyTeam;
    },
  };
}
