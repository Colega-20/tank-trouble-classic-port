import { RADIANS_PER_DEGREE, clamp, normalizeAngle, distanceBetween, angleTo, directionFromAngle } from './src/geometry.mjs';
import { CONTACT_EPSILON, findWallContact, hullPartsTouch } from './src/collision.mjs';
import { BABY_BODY_COLOR, BABY_GUN_COLOR, isBabyLaika } from './src/tank-colors.mjs';
import { DebugPanel } from './src/debug.mjs';
import { babyInput } from './src/laika-baby.mjs';
import { createLaika } from './src/laika.mjs';
import { createProjections } from './src/laika-projections.mjs';
import { createGraphics } from './src/graphics.mjs';
import { createMazeTools } from './src/maze.mjs';
import { createControls } from './src/controls.mjs';
import { createWeapons, DEATH_RAY_CHARGE_MS } from './src/weapons.mjs';
import { createRecording } from './src/replays.mjs';
import { createReplayPlayer } from './src/replay-player.mjs';

(() => {
  // Dimensiones y tiempo base del juego, independientes de la pantalla.
  const SIMULATION_STEP_MS = 40;
  const LOCAL_DRAW_INTERVAL_MS = 1000 / 45;
  const MAX_CATCH_UP_MS = 3 * SIMULATION_STEP_MS;
  ('use strict');
  const canvas = document.querySelector('#game'),
    ctx = canvas.getContext('2d');
  const menu = document.querySelector('#menu'),
    panel = document.querySelector('#settings-dialog');
  const settingsButton = document.querySelector('#settings');
  const recordSetting = panel.querySelector('[name="recordReplays"]');
  const darkBoardSetting = panel.querySelector('[name="darkBoard"]');
  const alternateAudio = panel.querySelector('[name="alternateAudio"]');
  const alternateFiles = new Set(JSON.parse(alternateAudio.dataset.files));
  const eventAudio = panel.querySelector('[name="eventAudio"]');
  const eventFiles = new Set(JSON.parse(eventAudio.dataset.files));
  const savedSettings = [
    [eventAudio, 'tank-trouble-event-audio'],
    [alternateAudio, 'tank-trouble-alternate-audio'],
    [recordSetting, 'tank-trouble-record-replays'],
    [darkBoardSetting, 'tank-trouble-dark-board'],
    [panel.querySelector('[name="advancedCollisions"]'), 'tank-trouble-advanced-collisions'],
  ];
  try {
    for (const [input, key] of savedSettings) {
      const stored = localStorage.getItem(key);
      if (stored !== null) input.checked = stored === '1';
    }
  } catch {
    // Los ajustes siguen disponibles durante esta visita aunque el navegador bloquee localStorage.
  }
  let recording, recordingMaze, recordingMap, recordingSounds, pendingReplaySave;
  let replayMaps, replayMap;
  const replayMotors = new Map();
  const raySounds = new Map();
  const chargeClipSeconds = 2.08975;
  const chargeSeconds = DEATH_RAY_CHARGE_MS / 1000;
  const rayAudio = {
    deathCharge: { offset: chargeClipSeconds - chargeSeconds, rate: 1 },
    deathray: { offset: 0.144, rate: (1.56 - 0.144) / 1.44 },
  };
  // Los modelos y los nombres de armas del menu vienen del HTML generado por index.php.
  const models = JSON.parse(canvas.dataset.models);
  const cratesByType = { laser: 1, frag: 2, gatling: 3, homing: 4, deathRay: 6, mine: 7, remote: 8 };
  const settingsForm = panel.querySelector('form');
  const roundLimit = settingsForm.elements.roundLimit;
  const roundClock = document.querySelector('#round-clock');
  const clockText = roundClock.querySelector('span');
  const minuteHand = roundClock.querySelector('.clock-minute');
  const secondHand = roundClock.querySelector('.clock-second');
  try {
    const savedLimit = localStorage.getItem('tank-trouble-round-limit');
    if (Array.from(roundLimit.options).some((option) => option.value === savedLimit)) roundLimit.value = savedLimit;
  } catch {
    // El selector conserva su valor durante la visita.
  }
  let difficulty = 'normal';
  let arrowsVsLaika = false,
    duoVsLaika = false,
    mouseVsLaika = false,
    mouseTankId = 2,
    cooperative = false;
  const debug = new DebugPanel(document.querySelector('#debug-panel'), document.querySelector('#game-layout'), settingsForm.elements.debug, SIMULATION_STEP_MS);
  const weaponOptions = Array.from(settingsForm.querySelectorAll('input[name="weapons[]"]'));
  const options = {
    bulletLimit: 5,
    crateLimit: 3,
    crateRate: 1,
    screenShake: true,
    weapons: Object.keys(cratesByType),
  };
  const CANVAS_WIDTH = 712,
    CANVAS_HEIGHT = 484;
  const randomInt = (limit) => Math.floor(Math.random() * limit);
  const randomChoice = (items) => items[randomInt(items.length)];

  // Estado de la ronda. La simulación escribe aquí y el dibujo lee el resultado.
  let maze,
    simulationStep = 0,
    mode = 0,
    roundEndTicks = 0,
    roundLimitTicks = 0,
    eliminationStep,
    shake = 0,
    rayStrikes = [],
    crateSpawnTicks = 0,
    muted = false;
  let tanks = [],
    bullets = [],
    beams = [],
    mines = [],
    crates = [],
    particles = [],
    scores = [];
  // Carga y cachés de recursos. Los fotogramas se reutilizan para dibujar y detectar impactos.
  const images = {},
    audioTemplates = new Map(),
    activeSounds = new Set();
  // Una plantilla por ruta. El navegador prueba el MP3 original si falla el alternativo.
  function audioTemplate(name) {
    const basename = name + '.mp3';
    const file = eventFiles.has(basename) ? 'eventos/' + basename : basename;
    const alternate = alternateAudio.checked && alternateFiles.has(file);
    const key = alternate ? 'Alternativos/' + file : file;
    if (!audioTemplates.has(key)) {
      const audio = new Audio();
      for (const path of alternate ? [key, file] : [file]) {
        const source = document.createElement('source');
        source.src = 'media/audio/' + path;
        audio.append(source);
      }
      audioTemplates.set(key, audio);
    }
    return audioTemplates.get(key);
  }
  for (const name of Object.keys(rayAudio)) audioTemplate(name);
  const source = { body: 'body', stage: 'ui/stage', dog: 'ui/laika', tracks: 'ui/tracks', gun: 'ui/gun' };
  source.idle = 'ui/menu-laika-head';
  source.smile = 'ui/laika-smile';
  source.growl = 'ui/laika-growl';
  for (const face of ['idle', 'smile', 'growl']) source[face + 'Christmas'] = 'ui/laika-christmas-' + face;
  for (const n of [285, 287]) source[n] = 'ui/' + n;
  for (const n of Object.values(models).flat()) source['t' + n] = 'turret/' + n;
  for (const [key, n] of Object.entries(cratesByType)) source['c' + key] = 'crates/' + n;
  for (const name of ['bullet', 'fragment', 'fragbomb', 'mine', 'armed', 'missile', 'gatling', 'homing']) source[name] = 'projectiles/' + name;
  const imagesReady = Promise.all(
    Object.entries(source).map(async ([key, path]) => {
      const img = new Image();
      img.src = 'media/' + path + '.png';
      await img.decode();
      images[key] = img;
    }),
  );
  let assetsLoaded = false;
  let displayPoses = new WeakMap();
  function sound(name, volume = 0.5, loop = false, ownerId, replayRate = 1, oldCharge = false) {
    // En las repeticiones antiguas suena también el comienzo del clip.
    const timing = name === 'deathCharge' && oldCharge ? { offset: 0.025, rate: (chargeClipSeconds - 0.025) / 2 } : Object.hasOwn(rayAudio, name) ? rayAudio[name] : null;
    if (timing) stopRaySound(ownerId);
    if (!loop) recordingSounds?.push(ownerId === undefined ? [name, volume] : [name, volume, ownerId]);
    if (!eventAudio.checked && name === 'Faah sound effect') name = 'Dash Sound EffeDt';
    if (muted || activeSounds.size >= 32 || (!eventAudio.checked && eventFiles.has(name + '.mp3'))) return;
    const s = audioTemplate(name).cloneNode(true);
    s.volume = volume;
    s.loop = loop;
    if (timing) {
      s.currentTime = timing.offset;
      s.playbackRate = timing.rate * replayRate;
      raySounds.set(ownerId, s);
    }
    activeSounds.add(s);
    s.onended = () => activeSounds.delete(s);
    s.play().catch((error) => {
      // Una pausa durante la carga puede cancelar la promesa antes del primer sonido.
      if (error.name !== 'AbortError' || !timing || raySounds.get(ownerId) !== s) activeSounds.delete(s);
    });
    return s;
  }
  function silence(s) {
    if (s) {
      s.pause();
      activeSounds.delete(s);
    }
  }
  function stopRaySound(ownerId) {
    silence(raySounds.get(ownerId));
    raySounds.delete(ownerId);
  }

  function quiet() {
    activeSounds.forEach(silence);
    raySounds.clear();
  }
  // Máscaras alfa de los fotogramas para el equivalente de hitTest con shapeFlag.
  const masks = new Map();
  function opaque(id, x, y) {
    const img = images[id];
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) return false;
    if (!masks.has(id)) {
      const g = tinted(id, '#fff').getContext('2d');
      masks.set(id, g.getImageData(0, 0, img.width, img.height).data);
    }
    return masks.get(id)[(y * img.width + x) * 4 + 3] > 40;
  }
  const { worldScale, center, cell, createMaze, calcReachable, buildBoard, pointOnWall, findPath } = createMazeTools(() => maze, randomInt);

  function setupRound(first = false) {
    tanks.forEach((t) => {
      silence(t.engine);
      stopRaySound(t.id);
    });
    const count = mode === 1 ? 1 + Number(arrowsVsLaika) + Number(duoVsLaika) + Number(mouseVsLaika) : mode;
    let grid, width, height, start, reachable;
    do {
      width = 4 + randomInt(9);
      height = 4 + randomInt(7);
      grid = createMaze(width, height);
      start = { x: randomInt(width), y: randomInt(height) };
      reachable = calcReachable(grid, start.x, start.y);
    } while (reachable.length < 2 * count);
    maze = buildBoard(grid, width, height, reachable);
    displayPoses = new WeakMap();
    invalidateHud();
    const positions = [start];
    while (positions.length < count) {
      const p = randomChoice(reachable);
      if (!positions.some((q) => p.x === q.x && p.y === q.y)) positions.push(p);
    }
    tanks = positions.map((p, id) => {
      const ai = mode === 1 && id === count - 1,
        color = ['#ff0000', '#00ff00', '#0000ff'][mouseVsLaika && id === mouseTankId ? 2 : mode === 1 && !arrowsVsLaika ? 1 : id];
      const t = {
        ...center(p),
        id,
        ai,
        mouseControlled: !ai && (mode === 3 || mouseVsLaika) && id === mouseTankId,
        alive: true,
        angle: randomInt(36) * 10,
        color: ai ? (difficulty === 'baby' ? BABY_BODY_COLOR : '#262626') : color,
        gun: ai ? (difficulty === 'baby' ? BABY_GUN_COLOR : '#666666') : color,
        trigger: false,
        stuck: 0,
      };
      if (ai && difficulty === 'expert') {
        t.boost = laikaAI.createBoostState();
      }
      equip(t, 'bullet');
      return t;
    });
    bullets = [];
    beams = [];
    mines = [];
    crates = [];
    particles = [];
    simulationStep = shake = roundEndTicks = 0;
    roundLimitTicks = (Number(roundLimit.value) * 1000) / SIMULATION_STEP_MS;
    eliminationStep = undefined;
    rayStrikes = [];
    if (first) crateSpawnTicks = crateDelay(false);
    canvas.focus({ preventScroll: true });
  }
  // Dimensiones y anclajes en píxeles del recurso original. También determinan el contorno de colisión.
  // Contorno de los tanques y contacto con muros

  const chassis = { halfWidth: 30.5, halfLength: 40.5, scale: 0.0055 };
  const turretAnchor = { x: 37.5, y: 75.5 };
  const turretHulls = new Map();

  function convexHull(points) {
    const ordered = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
    function chain(sequence) {
      const edge = [];
      for (const p of sequence) {
        while (edge.length >= 2) {
          const a = edge[edge.length - 2];
          const b = edge[edge.length - 1];
          if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 0) break;
          edge.pop();
        }
        edge.push(p);
      }
      edge.pop();
      return edge;
    }
    return chain(ordered).concat(chain(ordered.reverse()));
  }

  function hullAxes(vertices) {
    const axes = [];
    for (let i = 0; i < vertices.length; i++) {
      const a = vertices[i];
      const b = vertices[(i + 1) % vertices.length];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (!length) continue;
      const x = (b.y - a.y) / length;
      const y = (a.x - b.x) / length;
      if (axes.some((axis) => Math.abs(axis.x * x + axis.y * y) > 1 - CONTACT_EPSILON)) continue;
      const projections = vertices.map((p) => p.x * x + p.y * y);
      axes.push({ x, y, min: Math.min(...projections), max: Math.max(...projections) });
    }
    return { vertices, axes };
  }

  const chassisHull = hullAxes([
    { x: -chassis.halfWidth, y: -chassis.halfLength },
    { x: chassis.halfWidth, y: -chassis.halfLength },
    { x: chassis.halfWidth, y: chassis.halfLength },
    { x: -chassis.halfWidth, y: chassis.halfLength },
  ]);

  // Solo se añade la parte del cañón que sobresale del chasis, usando la silueta de cada fotograma.
  function turretHull(id) {
    if (!turretHulls.has(id)) {
      const imageId = 't' + id;
      const image = images[imageId];
      const points = [];
      const frontRows = turretAnchor.y - chassis.halfLength;
      for (let y = 0; y < frontRows; y++) {
        // El resto de la torreta queda dentro del rectángulo del chasis.
        let first = 0;
        while (first < image.width && !opaque(imageId, first, y)) first++;
        if (first === image.width) continue;
        let previousFrameMs = image.width - 1;
        while (!opaque(imageId, previousFrameMs, y)) previousFrameMs--;
        for (const x of [first, previousFrameMs + 1]) {
          points.push({ x: x - turretAnchor.x, y: y - turretAnchor.y });
          points.push({ x: x - turretAnchor.x, y: y + 1 - turretAnchor.y });
        }
      }
      turretHulls.set(id, points.length ? hullAxes(convexHull(points)) : null);
    }
    return turretHulls.get(id);
  }

  function tankHull(id, angle) {
    const hulls = maze.hulls;
    const key = id + ':' + normalizeAngle(angle);
    if (hulls.has(key)) return hulls.get(key);
    const s = Math.sin(angle * RADIANS_PER_DEGREE);
    const c = Math.cos(angle * RADIANS_PER_DEGREE);
    const scale = chassis.scale * maze.scale;
    const gun = turretHull(id);
    const hull = (gun ? [chassisHull, gun] : [chassisHull]).map((piece) => {
      const xs = piece.vertices.map((p) => scale * (p.x * c - p.y * s));
      const ys = piece.vertices.map((p) => scale * (p.x * s + p.y * c));
      const left = Math.min(...xs);
      const right = Math.max(...xs);
      const top = Math.min(...ys);
      const bottom = Math.max(...ys);
      const axes = [
        { x: 1, y: 0, min: left, max: right },
        { x: 0, y: 1, min: top, max: bottom },
      ];
      for (const axis of piece.axes) {
        const x = axis.x * c - axis.y * s;
        const y = axis.x * s + axis.y * c;
        if (Math.abs(x) < CONTACT_EPSILON || Math.abs(y) < CONTACT_EPSILON) continue;
        axes.push({ x, y, min: axis.min * scale, max: axis.max * scale });
      }
      return { left, right, top, bottom, axes, xs, ys };
    });
    if (hulls.size >= 512) hulls.clear();
    hulls.set(key, hull);
    return hull;
  }

  // Compara las proyecciones de cada pieza del tanque con el muro. Si se solapan, calcula cuánto y en qué dirección separarlas.
  // El filtro opcional permite buscar una cara concreta, por ejemplo la que impide girar en una unión en T.
  function wallContact(x, y, hull, accepts = null) {
    return findWallContact(maze.wallIndex, x, y, hull, accepts);
  }

  // Corrige la penetración por la normal de contacto.
  function resolveTankContact(x, y, hull, allowance) {
    const startX = x;
    const startY = y;
    let firstContact = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const contact = wallContact(x, y, hull);
      if (!contact) return { x, y, contact: firstContact };
      firstContact ??= contact;
      const distance = contact.depth + CONTACT_EPSILON;
      x += contact.x * distance;
      y += contact.y * distance;
      if (Math.hypot(x - startX, y - startY) > allowance + CONTACT_EPSILON) return null;
    }
    return null;
  }

  // Valida el contorno nuevo al cambiar de fotograma para que un cañón que se alarga no aparezca dentro de un muro.
  function syncTurretCollision(tank) {
    const frameId = turret(tank);
    if (tank.wallFrame === frameId) return;
    const hull = tankHull(frameId, tank.angle);
    const fitted = resolveTankContact(tank.x, tank.y, hull, 12 * worldScale());
    // Si la torreta se alarga junto al muro, desplaza el tanque antes de mostrarla.
    if (fitted) {
      tank.x = fitted.x;
      tank.y = fitted.y;
      tank.wallFrame = frameId;
    }
  }

  function wallFace(contact) {
    const vertical = Math.abs(contact.x) > Math.abs(contact.y);
    const normal = vertical ? contact.x : contact.y;
    return Math.abs(normal) >= 0.85 ? { vertical, normal } : null;
  }

  // Devuelve la fracción del movimiento dirigida hacia el muro. El signo del paso distingue avance de reversa.
  function approachAngle(direction, normal, step) {
    return -(direction.x * normal.x + direction.y * normal.y) * Math.sign(step);
  }

  function brakeAgainstWall(tank, position, hull, direction, step) {
    const normal = position.contact;
    const incidence = clamp(approachAngle(direction, normal, step), 0, 1);
    const tangentX = -normal.y;
    const tangentY = normal.x;
    const distance = (position.x - tank.x) * tangentX + (position.y - tank.y) * tangentY;
    // El roce consume parte del avance paralelo. La pérdida tiende a cero al alinearse.
    const loss = distance * incidence * 0.72;
    const x = position.x - loss * tangentX;
    const y = position.y - loss * tangentY;
    if (wallContact(x, y, hull)) return position;
    return { x, y, contact: normal };
  }

  function steeringIntoWall(tank, angle, step, contact) {
    if (!contact) return false;
    const face = wallFace(contact);
    if (!face) return false;
    const direction = directionFromAngle(tank.angle);
    const normal = face.vertical ? { x: Math.sign(face.normal), y: 0 } : { x: 0, y: Math.sign(face.normal) };
    const before = approachAngle(direction, normal, step);
    const after = approachAngle(directionFromAngle(angle), normal, step);
    return after > Math.max(0, before) + CONTACT_EPSILON;
  }

  // Ajustes del derrape en caras rectas. El umbral frontal está en radianes y el de apoyo trasero en grados.
  const frontalTolerance = 12 * RADIANS_PER_DEGREE;
  const rearAlignmentLimit = 38;

  function faceRotation(tank, direction, step, contact, vertical) {
    const normal = vertical ? Math.sign(contact.x) : Math.sign(contact.y);
    const sideSpeed = vertical ? direction.x : direction.y;
    const tangentSpeed = vertical ? direction.y : direction.x;
    const inward = -sideSpeed * normal * Math.sign(step);
    if (inward <= 0) return 0;
    const outAngle = vertical ? normal * 90 : normal > 0 ? 180 : 0;
    const rearError = normalizeAngle(outAngle - tank.angle);
    if (step < 0 && Math.abs(rearError) <= rearAlignmentLimit) {
      // En reversa, el borde posterior se asienta plano sobre la pared.
      return clamp(rearError, -0.9, 0.9);
    }
    const blend = clamp((Math.abs(tangentSpeed) - Math.sin(frontalTolerance)) / (Math.sin(22 * RADIANS_PER_DEGREE) - Math.sin(frontalTolerance)), 0, 1);
    const parallel = vertical ? 0 : 90;
    const goal = parallel + 180 * Math.round((tank.angle - parallel) / 180);
    const limit = blend * (0.35 + inward * 1.4);
    return clamp(normalizeAngle(goal - tank.angle), -limit, limit);
  }

  function shift(t, d, offset = 0) {
    const v = directionFromAngle(t.angle + offset);
    t.x += v.x * d;
    t.y += v.y * d;
  }
  // Avance y reversa se reparten en cinco subpasos. En cada uno se prueba el giro, el desplazamiento y la corrección por contacto.
  // Laika también llama a esta función con una copia del tanque. preview evita emitir partículas en esas simulaciones.
  function moveTank(tank, input, preview = false) {
    const baseStep = ((4 * Number(!!input.forward) * (input.throttle ?? 1) - 2.5 * Number(!!input.back)) * worldScale()) / 5;
    let stepDistance = baseStep;
    const turn = 2 * (Number(!!input.right) - Number(!!input.left));
    if (!stepDistance && !turn && input.aim == null && !input.target) {
      tank.stuck = tank.turnStall = tank.turnBlocked = 0;
      return;
    }
    const initialPose = { x: tank.x, y: tank.y, angle: tank.angle };
    let hull = tankHull(tank.wallFrame, tank.angle);
    let brushedWall = false;
    let resistedTurn = false;

    function tryTurn(rotation, driving = false) {
      // Incluso con el ratón, la punta del cañón recorre el arco en pasos cortos.
      const segments = Math.ceil(Math.abs(rotation) / 3);
      const increment = rotation / segments;
      const allowance = Math.abs(increment) * 0.4 * worldScale();
      for (let i = 0; i < segments; i++) {
        const angle = tank.angle + increment;
        const rotated = tankHull(tank.wallFrame, angle);
        if (driving && wallContact(tank.x, tank.y, rotated, (contact) => steeringIntoWall(tank, angle, stepDistance, contact))) return false;
        const fittedPose = resolveTankContact(tank.x, tank.y, rotated, allowance);
        if (!fittedPose) return false;
        tank.x = fittedPose.x;
        tank.y = fittedPose.y;
        tank.angle = angle;
        hull = rotated;
        brushedWall ||= !!fittedPose.contact;
      }
      return true;
    }

    for (let i = 0; i < 5; i++) {
      const mouseTarget = input.target;
      const aim = mouseTarget ? (distanceBetween(tank, mouseTarget) > 0.1 * worldScale() ? angleTo(tank, mouseTarget) : tank.angle) : input.aim;
      const rotation = aim == null ? turn : clamp(normalizeAngle(aim - tank.angle), -18, 18);
      // El ratón puede cambiar la orientación en contacto si el contorno cabe.
      const blocked = rotation && !tryTurn(rotation, stepDistance !== 0 && !mouseTarget);
      if (blocked) resistedTurn = brushedWall = true;
      if (mouseTarget) stepDistance = mouseFollowStep(tank, mouseTarget, aim);
      if (mouseTarget && !rotation && !stepDistance) break;
      if (!stepDistance) continue;
      const direction = directionFromAngle(tank.angle);
      const desiredX = tank.x + direction.x * stepDistance;
      const desiredY = tank.y + direction.y * stepDistance;
      let nextPosition = resolveTankContact(desiredX, desiredY, hull, Math.abs(stepDistance) * 1.1);
      if (mouseTarget && (!nextPosition || nextPosition.contact)) {
        const contact = nextPosition?.contact ?? wallContact(desiredX, desiredY, hull);
        const guided = contact && slideTowardPointer(tank, mouseTarget, direction, contact, nextPosition, hull, stepDistance);
        if (guided) {
          tank.x = guided.x;
          tank.y = guided.y;
        }
        brushedWall = true;
        continue;
      }
      if (!nextPosition) {
        // Si chocan dos paredes, prueba por separado los dos ejes de avance.
        if (!wallContact(desiredX, tank.y, hull)) tank.x = desiredX;
        if (!wallContact(tank.x, desiredY, hull)) tank.y = desiredY;
        brushedWall = true;
        continue;
      }
      let rotationFromContact = 0;
      if (nextPosition.contact) {
        brushedWall = true;
        const contact = nextPosition.contact;
        const manualSteering = input.aim != null || turn !== 0;
        const face = wallFace(contact);
        if (!manualSteering && face) {
          rotationFromContact = faceRotation(tank, direction, stepDistance, contact, face.vertical);
        }
        nextPosition = brakeAgainstWall(tank, nextPosition, hull, direction, stepDistance);
      }
      tank.x = nextPosition.x;
      tank.y = nextPosition.y;
      if (rotationFromContact) tryTurn(rotationFromContact);
    }
    tank.angle = normalizeAngle(tank.angle);
    if (!preview && !tank.boost && brushedWall && (stepDistance || turn) && simulationStep % 2 === 0) skid(tank, stepDistance);
    tank.turnBlocked = resistedTurn ? (tank.turnBlocked || 0) + 1 : 0;
    tank.turnStall = turn && Math.abs(normalizeAngle(initialPose.angle - tank.angle)) < 1 ? (tank.turnStall || 0) + 1 : 0;
    tank.stuck = stepDistance && distanceBetween(tank, initialPose) < 0.15 ? tank.stuck + 1 : 0;
  }
  // El módulo de controles traduce teclado y puntero en órdenes para cada tanque.
  const controls = createControls({
    canvas,
    panel,
    menu,
    canvasWidth: CANVAS_WIDTH,
    canvasHeight: CANVAS_HEIGHT,
    worldScale,
    wallContact,
    getState: () => ({ mode, mouseVsLaika, mouseTankId, maze, arrowsVsLaika, replayActive: replayPlayer.active }),
    getLaikaInput: (tank) =>
      difficulty === 'baby'
        ? laikaAI.practiceMissiles(tank, babyInput(tank, tanks, simulationStep, { cell, center, findPath, pointOnWall, worldScale }, crates))
        : laikaAI.inputFor(tank),
    beginMatch,
    render: () => render(),
    sound,
    onHome: () => home(),
    onSettings: () => settings(),
    onDebugToggle: () => {
      debug.setEnabled(!debug.enabled);
      if (assetsLoaded && maze && mode) render();
    },
    getReplay: () => replayPlayer,
  });
  const { mouse, control, mouseGuideDistance, mouseFollowStep, slideTowardPointer, clearTaps, resetKeys, closeReadyScreen, openReadyScreen, clearReadyKeys } = controls;

  // Vista estable: las entidades se leen al usarlas, sin asignar un objeto por proyectil.
  const weaponState = {
    get maze() {
      return maze;
    },
    get tanks() {
      return tanks;
    },
    get bullets() {
      return bullets;
    },
    get beams() {
      return beams;
    },
    get mines() {
      return mines;
    },
    get crates() {
      return crates;
    },
    get particles() {
      return particles;
    },
    get simulationStep() {
      return simulationStep;
    },
    options,
    models,
  };
  // Armas y proyectiles consultan siempre las entidades de la ronda actual.
  const {
    turret,
    equip,
    steerRemote,
    steerHoming,
    projectileHitsTank,
    onMine,
    muzzle,
    advanceProjectile,
    moveFragment,
    traceDeathRay,
    deathRayHits,
    rayStrike,
    shootWeapon,
    stopGatling,
    driveTank,
    homingRoute,
    updateProjectile,
    updateMine,
    updateBeam,
    updateAdvancedWeapons,
    deathRay,
  } = createWeapons({
    getState: () => weaponState,
    simulationStepMs: SIMULATION_STEP_MS,
    onRayStrike: (strike) => rayStrikes.push({ ...strike, at: simulationStep }),
    stopRaySound,
    getLaikaAI: () => laikaAI,
    syncTurretCollision,
    worldScale,
    pointOnWall,
    opaque,
    chassis,
    turretAnchor,
    shift,
    puff,
    randomInt,
    randomChoice,
    sound,
    silence,
    teammates,
    destroy,
    control,
    moveTank,
    cell,
    center,
    findPath,
  });

  // Efectos, impactos y armas
  // Partículas de presentación para derrapes, impactos y explosiones.
  function puff(p, n, speed, radius, life, color = '#555', damping = 0.93) {
    for (let i = 0; i < n; i++) {
      const v = directionFromAngle(randomInt(360)),
        k = speed * worldScale() * Math.random();
      particles.push({
        x: p.x,
        y: p.y,
        vx: v.x * k,
        vy: v.y * k,
        color,
        r: radius * worldScale() * (0.45 + Math.random() * 0.55),
        life,
        max: life,
        damping,
        angle: randomInt(360),
        chunk: color !== '#555',
      });
    }
  }
  function skid(t, step) {
    const p = { ...t };
    shift(p, step < 0 ? 8 * worldScale() : -8 * worldScale());
    shift(p, randomChoice([-7, 7]) * worldScale(), 90);
    puff(p, 2, 1.6, 1.3, 14, '#444', 0.85);
    puff(p, 1, 1, 3.8, 22);
  }
  function teammates(owner, tank) {
    return cooperative && owner && owner !== tank && !owner.ai && !tank.ai;
  }

  function roundDecided() {
    const alive = tanks.filter((tank) => tank.alive);
    return alive.length < 2 || (cooperative && alive.every((tank) => !tank.ai));
  }

  function chassisTouch(a, b) {
    // Cada chasis es un rectángulo orientado. Deben solaparse en los ejes de ambos.
    const scale = chassis.scale * maze.scale;
    const width = chassis.halfWidth * scale;
    const length = chassis.halfLength * scale;
    const delta = (a.angle - b.angle) * RADIANS_PER_DEGREE;
    const cos = Math.abs(Math.cos(delta));
    const sin = Math.abs(Math.sin(delta));
    const dx = b.x - a.x,
      dy = b.y - a.y;
    return [a, b].every((tank) => {
      const angle = tank.angle * RADIANS_PER_DEGREE;
      const x = Math.cos(angle),
        y = Math.sin(angle);
      return Math.abs(dx * x + dy * y) <= width * (1 + cos) + length * sin && Math.abs(dy * x - dx * y) <= length * (1 + cos) + width * sin;
    });
  }

  function barrelsTouch(a, b) {
    const [, first] = tankHull(a.wallFrame, a.angle);
    const [, second] = tankHull(b.wallFrame, b.angle);
    return first && second && hullPartsTouch(first, second, b.x - a.x, b.y - a.y);
  }

  // El retrato usa su propio azar para no alterar la simulación de la partida.
  function animatePortrait(tank) {
    const previous = tank.portrait;
    const age = simulationStep - tank.reactionAt;
    const growl = !tank.alive && age < 41;
    const smile = tank.alive && age < 31;
    const face = growl ? 'growl' : smile ? 'smile' : 'idle';
    let seed = previous?.seed ?? 17;
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const blink = random() < 1 / 30 ? Math.floor(random() * 3) : Math.max(0, (previous?.blink ?? 0) - 1);
    const tilt = growl ? Math.PI / 2 + random() : smile ? Math.PI / 2 : 0;
    const idleAge = tank.reactionAt == null ? simulationStep : age - (tank.alive ? 31 : 41);
    const bob = growl ? Math.PI / 2 + random() : smile ? Math.PI / 2 + age : idleAge / 10;
    const rotation = (previous?.rotation ?? 0) * 0.7 + tilt * 0.3;
    const phase = (previous?.phase ?? 0) % (2 * Math.PI);
    const target = previous?.face === face && age !== 0 ? previous.phase : phase;
    tank.portrait = { face, rotation, phase: target * 0.7 + bob * 0.3, blink, seed };
  }

  function destroy(t, owner) {
    if (!t.alive) return;
    if (owner?.ai && owner.alive && owner !== t && (chassisTouch(owner, t) || barrelsTouch(owner, t))) {
      sound('Punch Sound Effect');
    }
    if (t.ai) t.reactionAt = simulationStep;
    else if (owner?.ai && owner.alive) owner.reactionAt = simulationStep;
    else if (owner === t) {
      const laika = tanks.find((tank) => tank.ai && tank.alive);
      if (laika && (laika.focusId === t.id || (laika.focusId == null && tanks.length === 2))) {
        laika.reactionAt = simulationStep;
      }
    }
    t.alive = false;
    silence(t.engine);
    stopRaySound(t.id);
    sound('explode', 0.8);
    sound('explode3', 0.7);
    if (tanks.every((tank) => !tank.alive)) {
      eliminationStep = simulationStep;
      // Reserva tres segundos y la entrada del rótulo antes de congelar la escena.
      if (eventAudio.checked && roundEndTicks) roundEndTicks = Math.max(roundEndTicks, 50 + Math.ceil(3400 / SIMULATION_STEP_MS));
      sound('All eliminates');
    }
    shake = options.screenShake ? 7 : 0;
    puff(t, 10, 4, 7.5, 50);
    puff(t, 8, 7, 4, 32, t.color);
    if (!roundEndTicks && roundDecided()) roundEndTicks = 180; // antes su valor era 200
  }
  const {
    render: renderScene,
    resize,
    spriteAngle,
    tinted,
    invalidateHud,
  } = createGraphics({
    canvas,
    ctx,
    images,
    darkBoardSetting,
    panel,
    mouse,
    getState: () => ({
      maze,
      tanks,
      bullets,
      mines,
      beams,
      crates,
      particles,
      scores,
      mode,
      mouseVsLaika,
      mouseTankId,
      simulationStep,
      shake,
      screenShake: options.screenShake,
      eventAudioEnabled: eventAudio.checked,
      simulationStepMs: SIMULATION_STEP_MS,
      eliminationStep,
      debugHull: debug.enabled ? tankHull : null,
      tankHull,
      rayStrikes,
      displayPoses,
      readyCheck: controls.readyCheck,
      assetsLoaded,
    }),
    worldScale,
    shift,
    pointOnWall,
    muzzle,
    advanceProjectile,
    projectileHitsTank,
    mouseGuideDistance,
    chassis,
    turretAnchor,
    deathRay,
  });

  function render(alpha = 1) {
    renderScene(alpha);
    roundClock.hidden = !mode || !roundLimitTicks;
    if (roundClock.hidden) return;
    const seconds = Math.max(0, ((roundLimitTicks - simulationStep) * SIMULATION_STEP_MS) / 1000);
    const whole = Math.ceil(seconds);
    const text = Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
    if (clockText.textContent !== text) clockText.textContent = text;
    minuteHand.setAttribute('transform', 'rotate(' + seconds / 10 + ' 16 21)');
    secondHand.setAttribute('transform', 'rotate(' + ((seconds * 6) % 360) + ' 16 21)');
    roundClock.classList.toggle('clock-expiring', seconds <= 10);
  }

  // Cajas de armas y simulación de la ronda
  function collects(t, c) {
    if (!t.alive || t.weapon !== 'bullet') return false;
    if (t.ai && difficulty !== 'baby' && !laikaAI.acceptsCrate(t, c)) return false;
    const k = maze.scale * 0.0055,
      a = t.angle * RADIANS_PER_DEGREE;
    const dx = t.x + 6.5 * k * Math.sin(a) - c.x,
      dy = t.y - 6.5 * k * Math.cos(a) - c.y;
    const w = k * (30.5 * Math.abs(Math.cos(a)) + 47 * Math.abs(Math.sin(a)));
    const h = k * (30.5 * Math.abs(Math.sin(a)) + 47 * Math.abs(Math.cos(a)));
    for (let i = 0; i < 4; i++) {
      const v = directionFromAngle(c.angle + 45 + i * 90),
        r = Math.SQRT2 * 10 * c.size * maze.scale;
      if (Math.abs(dx - v.x * r) <= w && Math.abs(dy - v.y * r) <= h) return true;
    }
    return false;
  }
  // La frecuencia del menú multiplica la espera. El ajuste por tamaño usa las celdas alcanzables de esta ronda.
  function crateDelay(includeMapSize) {
    const mapDelay = includeMapSize ? 2000 / maze.reachable.length : 0;
    return Math.ceil((350 + randomInt(200) + mapDelay) * options.crateRate);
  }

  function updateCrates() {
    const choices = options.weapons;
    if (choices.length && --crateSpawnTicks <= 0 && crates.length < options.crateLimit) {
      const cells = maze.reachable.filter(
        (p) =>
          ![...crates, ...tanks.filter((t) => t.alive)].some((q) => {
            const c = cell(q);
            return Math.abs(p.x - c.x) + Math.abs(p.y - c.y) <= 1;
          }),
      );
      if (cells.length) {
        crates.push({ ...center(randomChoice(cells)), type: randomChoice(choices), angle: randomInt(91) - 45, size: 0, v: 0.002 });
        sound('crate');
      }
      crateSpawnTicks = crateDelay(true);
    }
    crates = crates.filter((c) => {
      if (!c.imagesReady) {
        c.size += c.v;
        if (c.size > 0.015) c.v -= 0.0005;
        if (c.v < 0 && c.size <= 0.015) {
          c.size = 0.015;
          c.imagesReady = true;
          puff(c, 6, 2, 4, 14);
          sound('crateLand');
        }
      }
      const t = tanks.find((q) => collects(q, c));
      if (!t) return true;
      equip(t, c.type);
      if (c.remaining) t.ammo = c.remaining;
      sound('load');
      if (isBabyLaika(t)) sound('emotion');
      return false;
    });
  }
  // Orden de simulación. Primero conduce y dispara cada tanque, después se procesan las cajas, los proyectiles y los impactos.
  const projections = createProjections();

  function stepSimulation() {
    if (!roundEndTicks && roundLimitTicks && simulationStep >= roundLimitTicks) {
      // La ronda pendiente termina sin adjudicar puntos.
      setupRound();
      return;
    }
    if (roundEndTicks) {
      if (--roundEndTicks === 50) {
        const winner = tanks.find((t) => t.alive);
        if (winner && cooperative && !winner.ai) {
          for (const ally of tanks) if (!ally.ai) scores[ally.id]++;
        } else if (winner) scores[winner.id]++;
        if (winner && isBabyLaika(winner)) sound('emotion');
        // La pausa muestra la última pose real, sin repetir la del paso anterior.
        displayPoses = new WeakMap();
        shake = 0;
      }
      if (!roundEndTicks) {
        setupRound();
        return;
      }
      if (roundEndTicks <= 50) return;
    }
    {
      for (const group of [tanks, bullets, mines, particles]) {
        for (const item of group) displayPoses.set(item, { x: item.x, y: item.y, angle: spriteAngle(item) });
      }
    }
    simulationStep++;
    if (rayStrikes.length) rayStrikes = rayStrikes.filter((s) => simulationStep - s.at < 4);
    shake = Math.max(0, shake - 0.5);
    for (const tank of tanks) {
      const preview = debug.enabled && tank.ai && tank.alive;
      if (preview) projections.begin(tank, maze.scale);
      driveTank(tank);
      if (tank.ai) tank.projections = preview ? projections.finish(tank, simulationStep) : undefined;
    }
    clearTaps();
    updateCrates();
    if (options.advancedCollisions) {
      updateAdvancedWeapons();
      bullets = bullets.filter((p) => p.life > 0);
      mines = mines.filter((p) => p.life > 0);
      beams = beams.filter((p) => p.life > 0);
    } else {
      bullets.forEach(updateProjectile);
      bullets = bullets.filter((b) => b.life > 0);
      mines = mines.filter(updateMine);
      beams = beams.filter(updateBeam);
    }
    for (const tank of tanks) if (tank.alive) syncTurretCollision(tank);
    for (const tank of tanks) if (tank.ai) animatePortrait(tank);
    particles.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= p.damping;
      p.vy *= p.damping;
      p.life--;
      p.angle += 17;
      if (p.chunk && p.max > 20 && simulationStep % 2 === 0) puff(p, 1, 0.4, 2.6, 14);
    });
    particles = particles.filter((p) => p.life > 0);
  }

  function recordFrame(sounds = []) {
    if (maze !== recordingMaze) {
      recordingMaze = maze;
      recordingMap = recording.addMap(maze.grid);
    }
    const pose = (item) => ({ x: item.x, y: item.y, angle: item.angle, before: displayPoses.get(item) });
    recording.addFrame({
      map: recordingMap,
      step: simulationStep,
      roundLimitTicks,
      eliminationStep,
      rayStrikes,
      scores,
      shake,
      sounds,
      mouseTankId: mode === 3 || mouseVsLaika ? mouseTankId : null,
      mouse: { x: mouse.x, y: mouse.y, active: mouse.active },
      tanks: tanks.map((t) => ({
        ...pose(t),
        id: t.id,
        ai: t.ai,
        portrait: t.portrait,
        recoveryInfo: t.recoveryInfo,
        projections: t.projections,
        color: t.color,
        gun: t.gun,
        alive: t.alive,
        weapon: t.weapon,
        wallFrame: t.wallFrame,
        beam: !!t.beam,
        missile: t.missile ? bullets.indexOf(t.missile) : -1,
        motor: t.alive && t.weapon === 'gatling' && t.spin > 9,
        boost: t.boost && {
          spent: t.boost.spent,
          motion: t.boost.motion?.at === simulationStep ? t.boost.motion : undefined,
          trail: t.boost.trail.filter((p) => simulationStep - p.at < 7),
        },
      })),
      bullets: bullets.map((p) => ({ ...pose(p), kind: p.kind, heading: p.heading, age: p.age, owner: p.owner.id })),
      mines: mines.map((p) => ({ ...pose(p), age: p.age, active: p.active, owner: p.owner.id })),
      beams: beams.map((p) => ({
        x: p.x,
        y: p.y,
        kind: p.kind,
        age: p.age,
        path: p.path,
        clash: p.clash,
        owner: p.owner.id,
        chargeTicks: p.chargeTicks,
        durationTicks: p.durationTicks,
        guards: p.guards,
        front: p.front,
      })),
      crates: crates.map((c) => ({ x: c.x, y: c.y, angle: c.angle, size: c.size, type: c.type })),
      particles: particles.map((p) => ({
        ...pose(p),
        r: p.r,
        color: p.color,
        life: p.life,
        max: p.max,
        opacity: p.opacity,
        chunk: p.chunk,
      })),
    });
  }

  function stopReplayAudio() {
    quiet();
    replayMotors.clear();
  }

  // El visor reconstruye las referencias necesarias para dibujar, sin ejecutar las físicas ni la IA.
  // En partidas locales antiguas reconstruye solo una baja inequívoca al expirar
  // el único rayo. La curva se calcula con las poses guardadas al terminar la carga.
  function oldRayStrikes(frame, history) {
    const strikes = [];
    if (!history || mode === 1) return strikes;
    for (let ago = 0; ago < 4; ago++) {
      const end = history(ago),
        before = history(ago + 1);
      if (
        !before ||
        end?.map !== frame.map ||
        before.map !== frame.map ||
        before.beams.length !== 1 ||
        end.beams.length ||
        before.bullets.length ||
        end.bullets.length ||
        before.mines.length ||
        end.mines.length ||
        end.sounds.some(([name]) => !['explode', 'explode3', 'Punch Sound Effect'].includes(name))
      )
        continue;
      const beam = before.beams[0];
      if (beam.kind !== 'deathRay' || !beam.clash || beam.age + 1 !== beam.chargeTicks + beam.durationTicks) continue;
      const victims = end.tanks.filter((t) => !t.alive && before.tanks[t.id]?.alive);
      if (!victims.length) continue;
      const launch = history(ago + 1 + beam.age - beam.chargeTicks);
      if (launch?.map !== end.map) continue;
      const owner = launch.tanks[beam.owner];
      const shot = { ...beam, owner, angle: owner.angle };
      shot.path = traceDeathRay(shot, launch.tanks, () => false);
      // Verifica la curva contra las muestras guardadas antes del corte final.
      if (beam.path.slice(0, -1).some((point, i) => !shot.path[i] || distanceBetween(point, shot.path[i]) > 0.1)) continue;
      for (const victim of victims) {
        const strike = rayStrike(shot, { ...victim, alive: true }, beam);
        if (strike) strikes.push({ ...strike, at: end.step });
      }
    }
    return strikes;
  }

  function showReplayFrame(frame, forward, replayRate, history) {
    const newMap = replayMap !== frame.map;
    if (newMap) {
      for (const ownerId of raySounds.keys()) stopRaySound(ownerId);
      const grid = replayMaps[frame.map];
      maze = buildBoard(grid, grid.length, grid[0].length, []);
      replayMap = frame.map;
      invalidateHud();
    }
    simulationStep = frame.step;
    roundLimitTicks = frame.roundLimitTicks ?? 0;
    eliminationStep = frame.eliminationStep;
    scores = frame.scores;
    shake = frame.shake;
    rayStrikes = frame.rayStrikes ?? oldRayStrikes(frame, history);
    mouseVsLaika = mode === 1 && frame.mouseTankId !== null;
    mouseTankId = frame.mouseTankId ?? 2;
    Object.assign(mouse, frame.mouse);
    tanks = frame.tanks.map((t) => ({ ...t }));
    bullets = frame.bullets.map((p) => ({ ...p, owner: tanks[p.owner] }));
    mines = frame.mines.map((p) => ({ ...p, owner: tanks[p.owner] }));
    // Las primeras grabaciones del rayo guardaban solo la edad.
    beams = frame.beams.map((p) => ({ chargeTicks: 15, durationTicks: 30, ...p, owner: tanks[p.owner] }));
    crates = frame.crates;
    particles = frame.particles;
    for (const tank of tanks) tank.missile = bullets[tank.missile];
    displayPoses = new WeakMap();
    for (const item of [...tanks, ...bullets, ...mines, ...particles]) {
      if (item.before) displayPoses.set(item, item.before);
    }
    if (newMap) resize();
    if (!forward || muted) return;
    for (const [name, volume, ownerId] of frame.sounds) {
      const legacyAge = name === 'deathCharge' ? 1 : name === 'deathray' ? 15 : undefined;
      const legacyOwner = legacyAge === undefined ? undefined : frame.beams.find((p) => p.kind === 'deathRay' && p.age === legacyAge)?.owner;
      const sourceId = ownerId ?? legacyOwner;
      const oldCharge = name === 'deathCharge' && beams.find((p) => p.kind === 'deathRay' && p.owner.id === sourceId)?.chargeTicks !== deathRay.charge;
      sound(name, volume, false, sourceId, replayRate, oldCharge);
    }
    for (const ownerId of raySounds.keys()) {
      if (!tanks[ownerId]?.alive || !beams.some((p) => p.kind === 'deathRay' && p.owner.id === ownerId)) stopRaySound(ownerId);
    }
    for (const t of tanks) {
      const motor = replayMotors.get(t.id);
      if (t.motor && !activeSounds.has(motor)) replayMotors.set(t.id, sound('motor', 0.25, true));
      if (!t.motor && replayMotors.has(t.id)) {
        silence(motor);
        replayMotors.delete(t.id);
      }
    }
  }

  const replayPlayer = createReplayPlayer({
    begin(replay) {
      menu.hidden = true;
      settingsButton.hidden = true;
      canvas.classList.remove('mouse-aim');
      resetKeys();
      replayMap = -1;
      replayMaps = replay.maps;
      mode = replay.mode;
    },
    end() {
      replayMaps = undefined;
      settingsButton.hidden = false;
      stopReplayAudio();
      home();
    },
    showFrame: showReplayFrame,
    draw: render,
    stopAudio: stopReplayAudio,
  });
  document.querySelector('#open-replays').onclick = () => {
    if (assetsLoaded) replayPlayer.open(pendingReplaySave);
  };

  // Menús y eventos del navegador
  const laikaAI = createLaika(
    {
      get maze() {
        return maze;
      },
      get tanks() {
        return tanks;
      },
      get bullets() {
        return bullets;
      },
      get advancedCollisions() {
        return options.advancedCollisions;
      },
      get bulletLimit() {
        return options.bulletLimit;
      },
      get beams() {
        return beams;
      },
      get mines() {
        return mines;
      },
      get crates() {
        return crates;
      },
      get simulationStep() {
        return simulationStep;
      },
      get roundEndTicks() {
        return roundEndTicks;
      },
      get displayPoses() {
        return displayPoses;
      },
    },
    {
      worldScale,
      cell,
      center,
      findPath,
      pointOnWall,
      projections,
      moveTank(pose, command, preview) {
        moveTank(pose, command, preview);
        if (preview && debug.enabled) projections.sample(pose);
      },
      advanceProjectile,
      moveFragment,
      projectileHitsTank,
      onMine,
      muzzle,
      steerRemote,
      steerHoming,
      homingRoute,
      teammates,
      shift,
      tankHull,
      wallContact,
      traceDeathRay,
      deathRayHits,
      deathRay,
      sound,
    },
    SIMULATION_STEP_MS,
  );

  controls.bindReadyButtons();
  // Reutiliza el sonido de confirmación para los interruptores del menú.
  for (const container of [panel, controls.readyTeam]) {
    container.addEventListener('change', (event) => {
      if (event.target.matches('input[type="checkbox"]')) sound('load', 0.25);
    });
  }
  document.querySelector('#ready-back').onclick = home;

  function beginMatch(n, selection) {
    ({ arrowsVsLaika, duoVsLaika, mouseVsLaika, mouseTankId, cooperative, difficulty } = selection);
    mode = n;
    scores = [0, 0, 0, 0];
    menu.hidden = true;
    setupRound(true);
    if (recordSetting.checked) {
      recording = createRecording(mode, tanks.filter((t) => !t.ai).length, SIMULATION_STEP_MS, mode === 1 ? difficulty : undefined);
      recordFrame();
    }
    resize();
    render();
  }
  function home() {
    if (recording) {
      const finished = recording;
      recording = recordingMaze = undefined;
      menu.setAttribute('data-saving-replay', '');
      const save = Promise.resolve(pendingReplaySave)
        .then(() => finished.save())
        .then(
          () => true,
          (error) => {
            console.warn('No se pudo guardar la repetición.', error);
            return false;
          },
        )
        .finally(() => {
          if (pendingReplaySave === save) menu.removeAttribute('data-saving-replay');
        });
      pendingReplaySave = save;
    }
    closeReadyScreen();
    clearReadyKeys();
    mode = 0;
    mouseVsLaika = false;
    quiet();
    resetKeys();
    menu.hidden = false;
    if (assetsLoaded) {
      resize();
      render();
    }
  }
  function syncRayAudioPause() {
    if (replayPlayer.active) return;
    const paused = panel.open || document.hidden;
    for (const audio of raySounds.values()) {
      if (!activeSounds.has(audio)) continue;
      if (paused) audio.pause();
      else if (!muted && audio.paused) audio.play().catch(() => activeSounds.delete(audio));
    }
  }

  document.addEventListener('visibilitychange', syncRayAudioPause);

  function settings() {
    resetKeys();
    panel.returnValue = 'back';
    panel.showModal();
    syncRayAudioPause();
  }
  // Lee el diálogo y ajusta la espera pendiente de las cajas en proporción al cambio de frecuencia.
  function applyOptions() {
    const values = new FormData(settingsForm);
    try {
      for (const [input, key] of savedSettings) localStorage.setItem(key, input.checked ? '1' : '0');
      localStorage.setItem('tank-trouble-round-limit', roundLimit.value);
    } catch {
      // Los controles conservan los valores elegidos durante esta visita.
    }
    document.body.classList.toggle('dark-board', darkBoardSetting.checked);
    const rate = Number(values.get('crateRate'));
    if (crateSpawnTicks > 0) crateSpawnTicks = Math.ceil((crateSpawnTicks * rate) / options.crateRate);
    options.bulletLimit = Number(values.get('bulletLimit'));
    options.crateLimit = Number(values.get('crateLimit'));
    options.crateRate = rate;
    options.screenShake = values.has('screenShake');
    options.advancedCollisions = values.has('advancedCollisions');
    debug.setEnabled(values.has('debug'));
    options.weapons = weaponOptions.filter((input) => input.checked).map((input) => input.value);
    crates = crates.filter((crate) => options.weapons.includes(crate.type));
    if (!options.screenShake) shake = 0;
    if (assetsLoaded && maze && mode) render();
  }
  settingsForm.addEventListener('change', applyOptions);
  document.querySelector('#reset-settings').onclick = () => {
    settingsForm.reset();
    applyOptions();
  };
  for (const [id, enabled] of [
    ['all-weapons', true],
    ['no-weapons', false],
  ]) {
    document.getElementById(id).onclick = () => {
      for (const checkbox of weaponOptions) checkbox.checked = enabled;
      applyOptions();
    };
  }
  settingsButton.onclick = settings;
  panel.onclose = () => {
    if (panel.returnValue === 'menu') home();
    else {
      syncRayAudioPause();
      canvas.focus();
    }
  };
  document.querySelector('#sound').onclick = (e) => {
    muted = !muted;
    e.currentTarget.setAttribute('aria-pressed', String(!muted));
    if (muted) stopReplayAudio();
    else sound('load');
    canvas.focus();
  };
  const full = document.querySelector('#full');
  if (!document.fullscreenEnabled) full.hidden = true;
  full.onclick = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
    canvas.focus();
  };
  // Los accesos del menú sin sonido propio comparten el mismo clic.
  for (const button of [...menu.querySelectorAll('[data-mode]'), document.querySelector('#open-replays'), settingsButton, full]) {
    button.addEventListener('click', () => sound('click', 0.4));
  }
  controls.bindKeyboard();
  controls.bindPointer();

  // Flash ejecutaba la simulación en pasos de 40 ms, independientemente del monitor.
  let nextLocalDrawMs = 0;
  let previousFrameMs = 0,
    accumulatedMs = 0,
    needsRedraw = true;
  function publishDebug(now, paused, replay = false) {
    debug.show(now, {
      mode,
      paused,
      replay,
      maze,
      canvas,
      simulationStep,
      tanks,
      bullets: bullets.length,
      beams: beams.length,
      mines: mines.length,
      crates: crates.length,
      particles: particles.length,
    });
  }

  function loop(now) {
    const measuring = debug.enabled && !document.hidden;
    const frameInterval = now - previousFrameMs;
    if (replayPlayer.active) {
      const start = measuring ? performance.now() : 0;
      const drew = Boolean(replayPlayer.advance(frameInterval));
      if (measuring && debug.recordFrame(now, frameInterval, 0, performance.now() - start, drew)) {
        publishDebug(now, replayPlayer.paused, true);
      }
      previousFrameMs = now;
      accumulatedMs = 0;
      nextLocalDrawMs = 0;
      requestAnimationFrame(loop);
      return;
    }
    const simulationStart = measuring ? performance.now() : 0;
    if (mode && !panel.open && !document.hidden) {
      accumulatedMs += Math.min(MAX_CATCH_UP_MS, now - previousFrameMs);
      while (accumulatedMs >= SIMULATION_STEP_MS) {
        if (measuring) debug.beforeStep(tanks);
        if (recording) recordingSounds = [];
        stepSimulation();
        if (recording) {
          recordFrame(recordingSounds);
          recordingSounds = undefined;
        }
        if (measuring) debug.afterStep(tanks);
        accumulatedMs -= SIMULATION_STEP_MS;
        needsRedraw = true;
      }
    } else accumulatedMs = 0;
    previousFrameMs = now;
    const simulationMs = measuring ? performance.now() - simulationStart : 0;
    const smooth = (mode === 3 || mouseVsLaika) && !panel.open && !document.hidden;
    const hideCursor = smooth && mouse.active && !!tanks[mouseTankId]?.alive;
    canvas.classList.toggle('mouse-aim', hideCursor);
    const localPlay = (mode === 1 || mode === 2) && !mouseVsLaika && !panel.open && !document.hidden;
    // Conserva el ritmo medio aunque los refrescos del monitor caigan entre dos dibujos.
    const localDraw = localPlay && now >= nextLocalDrawMs;
    if (!localPlay) nextLocalDrawMs = 0;
    else if (localDraw) {
      nextLocalDrawMs += (Math.floor((now - nextLocalDrawMs) / LOCAL_DRAW_INTERVAL_MS) + 1) * LOCAL_DRAW_INTERVAL_MS;
    }
    const drew = smooth || localDraw || (!localPlay && needsRedraw);
    let drawingMs = 0;
    if (drew) {
      const drawingStart = measuring ? performance.now() : 0;
      render(smooth || localPlay ? accumulatedMs / SIMULATION_STEP_MS : 1);
      if (measuring) drawingMs = performance.now() - drawingStart;
      needsRedraw = false;
    }
    if (measuring && debug.recordFrame(now, frameInterval, simulationMs, drawingMs, drew)) {
      publishDebug(now, panel.open);
    }
    requestAnimationFrame(loop);
  }
  imagesReady
    .then(() => {
      assetsLoaded = true;
      applyOptions();
      menu.querySelectorAll('[data-mode]').forEach((el) => (el.onclick = () => openReadyScreen(Number(el.dataset.mode))));
      requestAnimationFrame(loop);
    })
    .catch((error) => {
      console.error(error);
      menu.textContent = 'Faltan recursos del juego. Revisa la carpeta media.';
    });
})();
