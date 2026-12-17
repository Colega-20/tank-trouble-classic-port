import { RADIANS_PER_DEGREE, clamp, normalizeAngle, distanceBetween, angleTo, directionFromAngle } from './src/geometry.mjs';
import { CONTACT_EPSILON, indexWalls, findWallContact, firstWallImpact } from './src/collision.mjs';
import { DebugPanel } from './src/debug.mjs';

(() => {
  // Dimensiones y tiempo base del juego, independientes de la pantalla.
  const SIMULATION_STEP_MS = 40;
  const LOCAL_DRAW_INTERVAL_MS = 1000 / 32;
  const MAX_CATCH_UP_MS = 3 * SIMULATION_STEP_MS;
  ('use strict');
  const canvas = document.querySelector('#game'),
    ctx = canvas.getContext('2d');
  const menu = document.querySelector('#menu'),
    panel = document.querySelector('dialog');
  // Los modelos y los nombres de armas del menú vienen del HTML generado por index.php.
  const models = JSON.parse(canvas.dataset.models);
  const cratesByType = { laser: 1, frag: 2, gatling: 3, homing: 4, deathRay: 6, mine: 7, remote: 8 };
  const settingsForm = panel.querySelector('form');
  const debug = new DebugPanel(document.querySelector('#debug-panel'), document.querySelector('#game-layout'), settingsForm.elements.debug, SIMULATION_STEP_MS);
  const weaponOptions = Array.from(settingsForm.querySelectorAll('input[name="weapons[]"]'));
  const options = {
    bulletLimit: 5,
    crateLimit: 3,
    crateRate: 1,
    screenShake: true,
    weapons: Object.keys(cratesByType),
  };
  // keys guarda las teclas mantenidas. taps conserva las pulsaciones breves hasta el siguiente paso.
  const keys = new Set(),
    taps = new Set(),
    mouse = { x: 356, y: 245, down: false };
  const CANVAS_WIDTH = 712,
    CANVAS_HEIGHT = 484,
    BOARD_AREA_WIDTH = 692,
    BOARD_AREA_HEIGHT = 480,
    HUD_RESERVED_HEIGHT = 80;
  const randomInt = (limit) => Math.floor(Math.random() * limit);
  const randomChoice = (items) => items[randomInt(items.length)];

  // Estado de la ronda. La simulación escribe aquí y el dibujo lee el resultado.
  let maze,
    simulationStep = 0,
    mode = 0,
    roundEndTicks = 0,
    shake = 0,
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
    tintedSpriteCache = new Map(),
    audioTemplates = new Map(),
    activeSounds = new Set();
  const source = { body: 'body', stage: 'ui/stage', dog: 'ui/laika', tracks: 'ui/tracks', gun: 'ui/gun' };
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
  const laserGuides = new WeakMap();
  let hudCache = null;
  // El lienzo se adapta a la pantalla sin cambiar la escala de la simulación.
  function resize() {
    // Tres jugadores dibujan en cada refresco. Limita el coste en pantallas grandes.
    const scale = Math.min(mode === 3 ? 1.5 : 4, Math.max(1, (devicePixelRatio * canvas.clientWidth) / CANVAS_WIDTH));
    const width = Math.round(CANVAS_WIDTH * scale),
      height = Math.round(CANVAS_HEIGHT * scale);
    if (canvas.width === width && canvas.height === height && assetsLoaded) return;
    canvas.width = width;
    canvas.height = height;
    hudCache = null;
    ctx.setTransform(canvas.width / CANVAS_WIDTH, 0, 0, canvas.height / CANVAS_HEIGHT, 0, 0);
    ctx.imageSmoothingQuality = mode === 3 ? 'low' : 'high';
    if (assetsLoaded) render();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  function sound(name, volume = 0.5, loop = false) {
    if (muted || activeSounds.size >= 32) return;
    if (!audioTemplates.has(name)) audioTemplates.set(name, new Audio('media/audio/' + name + '.mp3'));
    const s = audioTemplates.get(name).cloneNode();
    s.volume = volume;
    s.loop = loop;
    activeSounds.add(s);
    s.onended = () => activeSounds.delete(s);
    s.play().catch(() => activeSounds.delete(s));
    return s;
  }
  function silence(s) {
    if (s) {
      s.pause();
      activeSounds.delete(s);
    }
  }
  function quiet() {
    activeSounds.forEach(silence);
  }
  function tinted(id, color) {
    const key = id + color;
    if (tintedSpriteCache.has(key)) return tintedSpriteCache.get(key);
    const img = images[id],
      c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(img, 0, 0);
    tintedSpriteCache.set(key, c);
    return c;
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
  // El origen de todas las torretas es el centro del anillo, incluso durante el retroceso.
  function turret(t) {
    const frames = models[t.weapon];
    if (t.weapon === 'gatling' && (t.spin || t.brake)) return 13 + (simulationStep % 3);
    if (t.missile) return frames[1];
    if (t.beam && t.weapon === 'deathRay') return 20 + Math.min(11, Math.floor(t.beam.age * 0.8));
    return frames[t.recoil > 0 ? frames.length - t.recoil : 0];
  }
  function equip(t, weapon) {
    t.weapon = weapon;
    t.recoil = 0;
    t.spin = 0;
    t.brake = 0;
    t.ammo = weapon === 'mine' ? 3 : 20;
    t.bomb = t.beam = t.missile = null;
    syncTurretCollision(t);
  }
  // Convierte distancias calibradas para celdas de 50 píxeles a la escala actual del mapa.
  function worldScale() {
    return maze.scale / 50;
  }
  function center(cell) {
    return { x: (cell.x + 0.5) * maze.scale, y: (cell.y + 0.5) * maze.scale };
  }
  function cell(p) {
    return { x: clamp(Math.floor(p.x / maze.scale), 0, maze.width - 1), y: clamp(Math.floor(p.y / maze.scale), 0, maze.height - 1) };
  }

  // Cada celda guarda su muro inferior en la posición 1 y el izquierdo en la posición 2.
  // Mapa y preparación de la ronda

  function createMaze(xsize, ysize) {
    const randomGrid = Array.from({ length: xsize + 1 }, () => Array.from({ length: ysize + 1 }, () => randomInt(4)));
    const result = Array.from({ length: xsize }, (_, x) =>
      Array.from({ length: ysize }, (_, y) => {
        const bottom = randomGrid[x][y + 1] === 2 || randomGrid[x + 1][y + 1] === 0;
        const left = randomGrid[x][y] === 1 || randomGrid[x][y + 1] === 3;
        return [1, bottom ? 1 : 0, left ? 1 : 0];
      }),
    );
    return result;
  }

  function calcReachable(grid, startX, startY) {
    const visited = new Set();
    const stack = [{ x: startX, y: startY }];
    const cells = [];
    const key = (x, y) => `${x},${y}`;
    while (stack.length) {
      const p = stack.pop();
      if (p.x < 0 || p.y < 0 || p.x >= grid.length || p.y >= grid[0].length || visited.has(key(p.x, p.y))) continue;
      visited.add(key(p.x, p.y));
      cells.push(p);
      if (grid[p.x][p.y][2] === 0) stack.push({ x: p.x - 1, y: p.y });
      if (p.x < grid.length - 1 && grid[p.x + 1][p.y][2] === 0) stack.push({ x: p.x + 1, y: p.y });
      if (p.y > 0 && grid[p.x][p.y - 1][1] === 0) stack.push({ x: p.x, y: p.y - 1 });
      if (grid[p.x][p.y][1] === 0) stack.push({ x: p.x, y: p.y + 1 });
    }
    return cells;
  }

  // Primera arena de la referencia. Cada lista indica los segmentos de una fila.
  function openingMaze() {
    const bottom = [[0, 3, 8, 10, 11], [2, 3, 5, 9, 10, 11], [0, 3, 4, 5, 8, 10], [0, 3, 5, 8, 9], [1, 3, 4, 11], [2, 4, 10], []];
    const left = [[1, 2, 4, 5, 6, 7, 10], [4, 5], [1, 3, 5, 7, 8, 11], [2, 5, 7, 10, 11], [1, 2, 4, 6, 10], [1, 5, 6, 7, 8, 9, 10], [5]];
    return Array.from({ length: 12 }, (_, x) => bottom.map((row, y) => [1, +row.includes(x), +left[y].includes(x)]));
  }
  // Construye las tres representaciones del mapa a partir de la misma cuadrícula.
  function buildBoard(grid, width, height, reachable) {
    const scale = Math.min((BOARD_AREA_HEIGHT - HUD_RESERVED_HEIGHT) / (height + 0.125), BOARD_AREA_WIDTH / (width + 0.125));
    const h = Math.floor(scale / 16),
      w = Math.floor(width * scale),
      b = Math.floor(height * scale);
    const ox = 11 + h + Math.floor((692 - Math.min(w + 2 * h + 2, 692)) / 2),
      oy = 7 + h;
    // walls contiene rectángulos para el contacto del tanque. mask permite consultar puntos para los proyectiles.
    const walls = [],
      stride = w + 1,
      mask = new Uint8Array(stride * (b + 1));
    function wall(x, y, X, Y) {
      const l = Math.floor(x * scale) - h,
        r = Math.floor(X * scale) + h;
      const top = Math.floor(y * scale) - h,
        bot = Math.floor(Y * scale) + h;
      walls.push([l, top, r - l, bot - top]);
      for (let j = Math.max(0, top); j < Math.min(bot, b); j++) mask.fill(1, j * stride + Math.max(l, 0), j * stride + Math.min(w, r));
    }
    wall(0, 0, width, 0);
    wall(0, height, width, height);
    wall(0, 0, 0, height);
    wall(width, 0, width, height);
    // Una cara continua no tiene extremos en las juntas entre celdas.
    for (let row = 1; row < height; row++) {
      for (let x = 0; x < width; ) {
        const startX = x;
        while (x < width && grid[x][row - 1][1]) x++;
        if (x > startX) wall(startX, row, x, row);
        else x++;
      }
    }
    for (let column = 1; column < width; column++) {
      for (let y = 0; y < height; ) {
        const startY = y;
        while (y < height && grid[column][y][2]) y++;
        if (y > startY) wall(column, startY, column, y);
        else y++;
      }
    }
    // Marca si cada extremo se une a otro muro. Solo las puntas libres permiten la corrección de esquina.
    const closedEnds = new Map();
    for (const face of walls) {
      const [x, y, w, hgt] = face;
      const vertical = hgt > w;
      const ends = vertical
        ? [
            [x + h, y + h],
            [x + h, y + hgt - h],
          ]
        : [
            [x + h, y + h],
            [x + w - h, y + h],
          ];
      closedEnds.set(
        face,
        ends.map(([px, py]) =>
          walls.some((other) => {
            const [l, t, sw, sh] = other;
            return other !== face && px >= l && px <= l + sw && py >= t && py <= t + sh;
          }),
        ),
      );
    }
    const wallPath = new Path2D();
    for (const wall of walls) wallPath.rect(...wall);
    return {
      grid,
      width,
      height,
      scale,
      h,
      w,
      b,
      ox,
      oy,
      walls,
      wallIndex: indexWalls(walls, scale, b),
      wallPath,
      closedEnds,
      reachable,
      mask,
      stride,
      hulls: new Map(),
    };
  }

  function setupRound(first = false) {
    tanks.forEach((t) => silence(t.engine));
    const opening = first && mode === 1,
      count = Math.max(mode, 2);
    let grid, width, height, start, reachable;
    do {
      width = opening ? 12 : 4 + randomInt(9);
      height = opening ? 7 : 4 + randomInt(7);
      grid = opening ? openingMaze() : createMaze(width, height);
      start = opening ? { x: 3, y: 3 } : { x: randomInt(width), y: randomInt(height) };
      reachable = calcReachable(grid, start.x, start.y);
    } while (!opening && reachable.length < 2 * count);
    maze = buildBoard(grid, width, height, reachable);
    const { scale } = maze;
    displayPoses = new WeakMap();
    hudCache = null;
    const positions = [start];
    if (opening) positions.push({ x: 7, y: 6 });
    while (positions.length < count) {
      const p = randomChoice(reachable);
      if (!positions.some((q) => p.x === q.x && p.y === q.y)) positions.push(p);
    }
    tanks = positions.map((p, id) => {
      const ai = mode === 1 && id === 1,
        color = ['#ff0000', '#00ff00', '#0000ff'][id];
      const t = {
        ...center(p),
        id,
        ai,
        alive: true,
        angle: opening ? [50, 90][id] : randomInt(36) * 10,
        color: ai ? '#262626' : color,
        gun: ai ? '#666666' : color,
        trigger: false,
        stuck: 0,
      };
      if (opening) {
        t.x += (id ? 0 : 0.08) * scale;
        t.y += (id ? 0.11 : 0.13) * scale;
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
    if (first) crateSpawnTicks = crateDelay(false);
    canvas.focus({ preventScroll: true });
  }
  function pointOnWall(x, y) {
    return x < 0 || y < 0 || x >= maze.w || y >= maze.b || maze.mask[Math.floor(y) * maze.stride + Math.floor(x)] === 1;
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

  // Localiza el apoyo de la pieza que chocó (chasis o cañón) en la cara del muro.
  function contactPoint(tank, contact) {
    const {
      x: nx,
      y: ny,
      part,
      bounds: [left, top, width, height],
    } = contact;
    const normalDistances = part.xs.map((x, i) => x * nx + part.ys[i] * ny);
    const nearest = Math.min(...normalDistances);
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (let i = 0; i < normalDistances.length; i++) {
      if (normalDistances[i] > nearest + 1e-4 * worldScale()) continue;
      const x = tank.x + part.xs[i],
        y = tank.y + part.ys[i];
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    function support(start, size, axis, low, high) {
      if (axis > CONTACT_EPSILON) return start + size;
      if (axis < -CONTACT_EPSILON) return start;
      const midpoint = (Math.max(start, low) + Math.min(start + size, high)) / 2;
      return clamp(midpoint, start, start + size);
    }
    return { x: support(left, width, nx, minX, maxX), y: support(top, height, ny, minY, maxY) };
  }

  // La zona de una punta se mide sobre la pieza que toca el muro. La cercanía del centro por sí sola no basta.
  function freeTipContact(tank, contact) {
    const [x, y, w, h] = contact.bounds;
    const vertical = h > w;
    const length = vertical ? h : w;
    const centerAlong = vertical ? tank.y - y : tank.x - x;
    const end = centerAlong < length / 2 ? 0 : 1;
    if (maze.closedEnds?.get(contact.bounds)?.[end]) return null;
    const reach = 0.44 * maze.scale;
    if ((end ? length - centerAlong : centerAlong) > reach) return null;
    const point = contactPoint(tank, contact);
    const along = vertical ? point.y - y : point.x - x;
    const cap = Math.min(w, h);
    return (end ? length - along : along) <= cap + CONTACT_EPSILON ? { point, end } : null;
  }

  function wallFace(tank, contact, endMargin) {
    const [left, top, width, height] = contact.bounds;
    const vertical = height > width;
    const normal = vertical ? contact.x : contact.y;
    const along = vertical ? tank.y - top : tank.x - left;
    const length = vertical ? height : width;
    if (Math.abs(normal) < 0.85) return null;
    const joined = maze.closedEnds?.get(contact.bounds);
    if ((!joined?.[0] && along < endMargin) || (!joined?.[1] && along > length - endMargin)) return null;
    return { vertical, normal };
  }

  // Devuelve la fracción del movimiento dirigida hacia el muro. El signo del paso distingue avance de reversa.
  function approachAngle(direction, normal, step) {
    return -(direction.x * normal.x + direction.y * normal.y) * Math.sign(step);
  }

  function brakeAgainstWall(tank, position, hull, direction, step, friction = 0.72) {
    const normal = position.contact;
    const incidence = clamp(approachAngle(direction, normal, step), 0, 1);
    const tangentX = -normal.y;
    const tangentY = normal.x;
    const distance = (position.x - tank.x) * tangentX + (position.y - tank.y) * tangentY;
    // El roce consume parte del avance paralelo. La pérdida tiende a cero al alinearse.
    const loss = distance * incidence * friction;
    const x = position.x - loss * tangentX;
    const y = position.y - loss * tangentY;
    if (wallContact(x, y, hull)) return position;
    return { x, y, contact: normal };
  }

  function steeringIntoWall(tank, angle, step, contact) {
    if (!contact) return false;
    // La maniobra cerca de una punta conserva el pivote que deja rodearla.
    const endMargin = chassis.halfLength * chassis.scale * maze.scale * 0.55;
    const face = wallFace(tank, contact, endMargin);
    if (!face) return false;
    const normal = face.vertical ? { x: Math.sign(face.normal), y: 0 } : { x: 0, y: Math.sign(face.normal) };
    const before = approachAngle(directionFromAngle(tank.angle), normal, step);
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

  // Calcula una sola desviación para ese extremo y sentido de marcha. Guardarla evita sumar giros al mantener pulsada la tecla.
  function tipDeflection(tank, direction, step, contact, tip) {
    const previous = tank.tipSkid;
    if (previous && previous.bounds === contact.bounds && previous.end === tip.end && previous.driveTank === Math.sign(step)) return previous;
    const vertical = Math.abs(contact.x) > Math.abs(contact.y);
    const tangent = vertical ? Math.abs(direction.y) : Math.abs(direction.x);
    const inward = clamp(approachAngle(direction, contact, step), 0, 1);
    const offset = (tip.point.x - tank.x) * contact.y - (tip.point.y - tank.y) * contact.x;
    const obliquity = clamp((tangent - Math.sin(frontalTolerance)) / 0.34, 0, 1);
    const amount = clamp(offset / (1.5 * worldScale()), -1, 1) * inward * obliquity * 14;
    return { x: tank.x, y: tank.y, bounds: contact.bounds, end: tip.end, driveTank: Math.sign(step), angle: tank.angle + amount * 0.5, slip: amount };
  }

  function shift(t, d, offset = 0) {
    const v = directionFromAngle(t.angle + offset);
    t.x += v.x * d;
    t.y += v.y * d;
  }
  // Avance y reversa se reparten en cinco subpasos. En cada uno se prueba el giro, el desplazamiento y la corrección por contacto.
  // Laika también llama a esta función con una copia del tanque. preview evita emitir partículas en esas simulaciones.
  function moveTank(tank, input, preview = false) {
    const baseStep = ((4 * Number(!!input.forward) - 2.5 * Number(!!input.back)) * worldScale()) / 5;
    let stepDistance = baseStep;
    const turn = 2 * (Number(!!input.right) - Number(!!input.left));
    if (!stepDistance && !turn && input.aim == null && !input.target) {
      tank.tipSkid = null;
      tank.stuck = tank.turnStall = tank.turnBlocked = 0;
      return;
    }
    if (
      turn ||
      input.target ||
      input.aim != null ||
      tank.tipSkid?.driveTank !== Math.sign(stepDistance) ||
      (tank.tipSkid && distanceBetween(tank, tank.tipSkid) > 0.48 * maze.scale)
    )
      tank.tipSkid = null;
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
        // En una unión comprueba todas las caras que bloquearían el giro.
        if (driving && wallContact(tank.x, tank.y, rotated, (c) => steeringIntoWall(tank, angle, stepDistance, c))) return false;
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
        const manualSteering = input.aim != null || (turn && !blocked);
        const tip = freeTipContact(nextPosition, contact);
        const face = wallFace(nextPosition, contact, 0);
        const rearOnFace =
          stepDistance < 0 &&
          Math.min(Math.abs(contact.x), Math.abs(contact.y)) < CONTACT_EPSILON &&
          approachAngle(direction, contact, stepDistance) >= Math.cos(rearAlignmentLimit * RADIANS_PER_DEGREE);
        if (tip && !rearOnFace && !manualSteering) {
          // La inclinación al entrar fija una sola desviación; no se acumula al insistir.
          tank.tipSkid = tipDeflection(tank, direction, stepDistance, contact, tip);
          rotationFromContact = clamp(normalizeAngle(tank.tipSkid.angle - tank.angle), -0.55, 0.55);
          const sliding = directionFromAngle(tank.angle + tank.tipSkid.slip);
          const distance = stepDistance * (1 - 0.3 * clamp(approachAngle(direction, contact, stepDistance), 0, 1));
          const adjusted = resolveTankContact(tank.x + sliding.x * distance, tank.y + sliding.y * distance, hull, Math.abs(stepDistance) * 1.1);
          if (adjusted) nextPosition = adjusted;
        } else if (!manualSteering && (face || rearOnFace)) {
          const vertical = face ? face.vertical : Math.abs(contact.x) > Math.abs(contact.y);
          rotationFromContact = faceRotation(tank, direction, stepDistance, contact, vertical);
        }
        if (nextPosition.contact) nextPosition = brakeAgainstWall(tank, nextPosition, hull, direction, stepDistance, tip ? 0.2 : 0.72);
      }
      tank.x = nextPosition.x;
      tank.y = nextPosition.y;
      if (rotationFromContact) tryTurn(rotationFromContact);
    }
    tank.angle = normalizeAngle(tank.angle);
    if (!preview && brushedWall && (stepDistance || turn) && simulationStep % 2 === 0) skid(tank, stepDistance);
    tank.turnBlocked = resistedTurn ? (tank.turnBlocked || 0) + 1 : 0;
    tank.turnStall = turn && Math.abs(normalizeAngle(initialPose.angle - tank.angle)) < 1 ? (tank.turnStall || 0) + 1 : 0;
    tank.stuck = stepDistance && distanceBetween(tank, initialPose) < 0.15 ? tank.stuck + 1 : 0;
  }
  // Navegación de la IA por celdas. La búsqueda en anchura respeta las mismas paredes que el generador.
  // Navegación, evasión y decisiones de Laika

  function findPath(start, goal) {
    const q = [start],
      seen = new Map([[`${start.x},${start.y}`, null]]);
    const dirs = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ];
    for (let i = 0; i < q.length; i++) {
      const p = q[i];
      if (p.x === goal.x && p.y === goal.y) break;
      for (const [dx, dy] of dirs) {
        const x = p.x + dx,
          y = p.y + dy;
        if (x < 0 || y < 0 || x >= maze.width || y >= maze.height) continue;
        const blocked = dx === -1 ? maze.grid[p.x][p.y][2] : dx === 1 ? maze.grid[x][y][2] : dy === -1 ? maze.grid[p.x][p.y - 1][1] : maze.grid[p.x][p.y][1];
        const id = `${x},${y}`;
        if (!blocked && !seen.has(id)) {
          seen.set(id, p);
          q.push({ x, y });
        }
      }
    }
    let node = goal,
      path = [];
    while (node && seen.has(`${node.x},${node.y}`)) {
      path.unshift(node);
      node = seen.get(`${node.x},${node.y}`);
    }
    return path.length ? path : [start];
  }

  function lineOfSight(x1, y1, x2, y2) {
    const dx = x2 - x1,
      dy = y2 - y1;
    const length = Math.hypot(dx, dy),
      steps = Math.ceil(length / 3);
    for (let i = 1; i < steps; i++) if (pointOnWall(x1 + (dx * i) / steps, y1 + (dy * i) / steps, 0)) return false;
    return true;
  }

  function route(p, goal) {
    const current = cell(p),
      path = findPath(current, cell(goal));
    if (path.length === 1) return goal;
    if (!p.waypoint || distanceBetween(p, p.waypoint) < 0.09 * maze.scale) {
      const here = center(current);
      const next = center(path[1]);
      const offset = next.x === here.x ? Math.abs(p.x - here.x) : Math.abs(p.y - here.y);
      p.waypoint = offset > 0.1 * maze.scale ? here : next;
    }
    return p.waypoint;
  }
  // Predicción sobre el laberinto del juego, con los mismos subpasos que el proyectil.
  function forecastBullet(bullet, horizon) {
    const p = { ...bullet };
    const trajectory = [];
    if (p.kind === 'fragment') {
      if (p.stuck) return trajectory;
      for (let i = 0; i < Math.min(horizon, p.life); i++) {
        if (moveFragment(p)) break;
        trajectory.push({ x: p.x, y: p.y });
      }
      return trajectory;
    }
    const step = (p.speed * worldScale()) / p.steps;
    for (let i = 0; i < Math.min(horizon, p.life); i++) {
      for (let j = 0; j < p.steps; j++) {
        advanceProjectile(p, step);
      }
      trajectory.push({ x: p.x, y: p.y });
    }
    return trajectory;
  }

  // Compara la maniobra prevista con varias alternativas y penaliza más los impactos cercanos en el tiempo.
  function dodgeInput(tank, intended) {
    const nearby = bullets.filter((b) => distanceBetween(b, tank) <= maze.scale * (b.kind === 'fragment' || b.kind === 'gatling' ? 3 : 4));
    if (!nearby.length) return intended;
    const paths = nearby.map((b) => forecastBullet(b, b.kind === 'fragment' ? 50 : 75));
    const margin = 15 * worldScale();
    function danger(command) {
      const ghost = { ...tank };
      let risk = 0;
      for (let i = 0; i < 75; i++) {
        if (i < 24) {
          const controls = i < 5 ? command : { forward: command.forward, back: command.back };
          moveTank(ghost, controls, true);
        }
        for (const path of paths) {
          const p = path[i];
          if (!p) continue;
          const gap = distanceBetween(ghost, p);
          if (gap > margin * 1.45) continue;
          const weight = 1 / (1 + i * 0.09);
          risk += weight * (1.45 - gap / margin);
          if (gap < margin * 1.25 && projectileHitsTank(p, ghost)) risk += 70 * weight;
        }
      }
      return risk;
    }
    let best = intended;
    let least = danger(intended);
    if (least < 0.2) return intended;
    for (const steering of [
      {},
      { forward: true },
      { back: true },
      { forward: true, left: true },
      { forward: true, right: true },
      { back: true, left: true },
      { back: true, right: true },
    ]) {
      const risk = danger(steering);
      if (risk + 0.05 < least) {
        best = steering;
        least = risk;
        if (!risk) break;
      }
    }
    return best;
  }

  // Comprueba si la trayectoria llega al rival. Los rebotes se simulan incluso al apuntar a un blanco fuera de la línea directa.
  function firingLane(tank, enemy, kind) {
    const p = muzzle(tank);
    const horizon = kind === 'laser' ? 125 : 65;
    const speed = kind === 'laser' ? 4 : kind === 'gatling' ? 5.5 : 4.5;
    const path = forecastBullet({ ...p, kind, speed, steps: 7, life: horizon }, horizon);
    let firstEnemy = -1;
    for (let i = 0; i < path.length; i++) {
      if (projectileHitsTank(path[i], tank) && (firstEnemy < 0 || i < 10)) return false;
      const blast = kind === 'frag' && distanceBetween(path[i], enemy) < 32 * worldScale() && distanceBetween(path[i], tank) > 68 * worldScale();
      if (firstEnemy < 0 && (projectileHitsTank(path[i], enemy) || blast)) firstEnemy = i;
      if (firstEnemy >= 0 && i >= 10) return true;
    }
    return firstEnemy >= 0;
  }

  // Orden de decisión de Laika. Elige un destino, comprueba si necesita esquivar y solo entonces decide si dispara.
  function laika(t) {
    const enemy = tanks[0],
      p = (t.weapon === 'remote' && t.missile) || t;
    if (!enemy.alive) return p === t ? dodgeInput(t, {}) : {};
    const d = distanceBetween(p, enemy) / worldScale();
    const visible = lineOfSight(p.x, p.y, enemy.x, enemy.y);
    const crate =
      t.weapon === 'bullet' &&
      crates.filter((c) => c.imagesReady && (!visible || distanceBetween(c, p) < distanceBetween(enemy, p))).sort((a, b) => distanceBetween(p, a) - distanceBetween(p, b))[0];
    if (p === t && (!t.check || simulationStep - t.check.at >= 40)) {
      if (t.check && distanceBetween(t, t.check) < 0.18 * maze.scale) {
        t.seekUntil = simulationStep + 45;
        t.waypoint = center(cell(t));
      }
      t.check = { x: t.x, y: t.y, at: simulationStep };
    }
    const seek = !!crate || (t.weapon !== 'deathRay' && (simulationStep < t.seekUntil || !visible));
    let goal = seek ? route(p, crate || enemy) : enemy;
    // Con minas busca un pasillo de salida antes de soltar la carga por detrás.
    const layingMine = t.weapon === 'mine' && d < 150;
    if (layingMine || simulationStep < t.leaveMineUntil) {
      if (!t.mineExit || distanceBetween(t, t.mineExit) < 0.15 * maze.scale) {
        const here = cell(t);
        const exits = maze.reachable
          .filter((c) => Math.abs(c.x - here.x) + Math.abs(c.y - here.y) === 1)
          .map(center)
          .filter((q) => lineOfSight(t.x, t.y, q.x, q.y));
        t.mineExit = exits.sort((a, b) => distanceBetween(b, enemy) - distanceBetween(a, enemy))[0];
      }
      if (t.mineExit) goal = t.mineExit;
    } else t.mineExit = null;
    if (!seek) p.waypoint = null;
    let delta = normalizeAngle(angleTo(p, goal) - (p === t ? p.angle : p.heading));
    let forward = (seek || d > 100 || layingMine || simulationStep < t.leaveMineUntil) && Math.abs(delta) < (seek ? 11 : 35),
      back = false;
    if (p === t) {
      if (t.stuck > 3 || t.turnStall > 5 || t.turnBlocked > 6) {
        t.reverse = 4;
        t.stuck = t.turnStall = t.turnBlocked = 0;
        t.seekUntil = simulationStep + 55;
        t.waypoint = center(cell(t));
      }
      if (t.reverse > 0) {
        t.reverse--;
        back = true;
        forward = false;
        delta = 0;
      }
    }
    const input = { left: delta < -5, right: delta > 5, forward, back, fire: false };
    if (p !== t) return input;
    const safe = dodgeInput(t, input);
    if (safe !== input) return safe;
    // Decide con la orientación que tendrá al disparar después del movimiento.
    const next = { ...t };
    moveTank(next, input, true);
    const distance = distanceBetween(next, enemy) / worldScale();
    if (t.bomb) {
      input.fire = distanceBetween(t.bomb, enemy) < 55 * worldScale() && distanceBetween(t.bomb, next) > 65 * worldScale();
    } else if (t.weapon === 'mine') {
      input.fire = layingMine && !!t.mineExit && Math.abs(delta) < 18 && !mines.some((m) => distanceBetween(m, next) < maze.scale);
      if (input.fire) t.leaveMineUntil = simulationStep + 20;
    } else if (t.weapon === 'deathRay') {
      if (!t.beam && simulationStep % 3 === 0) {
        const ray = { ...muzzle(next, true), owner: t };
        input.fire = deathRayHits(traceDeathRay(ray), enemy);
      }
    } else if (t.weapon === 'homing' || t.weapon === 'remote') {
      const nose = muzzle(next);
      const toward = directionFromAngle(next.angle);
      const clearance = { x: nose.x + toward.x * 25 * worldScale(), y: nose.y + toward.y * 25 * worldScale() };
      input.fire = !t.missile && distance > 48 && Math.abs(delta) < 15 && lineOfSight(nose.x, nose.y, clearance.x, clearance.y);
      if (input.fire && t.weapon === 'homing') {
        const path = forecastBullet({ ...nose, kind: 'homing', speed: 4.5, steps: 5, life: 50 }, 50);
        const intercept = path.findIndex((point) => projectileHitsTank(point, enemy));
        const returnHit = path.findIndex((point) => projectileHitsTank(point, next));
        input.fire = intercept >= 0 ? returnHit < 0 || intercept < returnHit : returnHit < 0 && distanceBetween(path.at(-1), enemy) < distanceBetween(path.at(-1), next);
      }
    } else if (t.weapon === 'gatling') {
      input.fire = !t.brake && (t.spin || simulationStep % 3 === 0) && firingLane(next, enemy, 'gatling');
    } else if (!t.trigger && simulationStep % 8 === 0) {
      input.fire = firingLane(next, enemy, t.weapon);
    }
    if (input.fire && ['laser', 'deathRay', 'remote'].includes(t.weapon)) {
      const hold = {};
      input.fire = dodgeInput(next, hold) === hold;
    }
    return input;
  }
  // Controles de los jugadores

  const mouseGuideDistance = () => 24 * worldScale();
  const remoteAimDeadZone = () => 6 * worldScale();

  // Usa el mismo punto de referencia que el círculo dibujado frente al cañón.
  function mouseFollowStep(tank, target, aim) {
    const distance = distanceBetween(tank, target);
    const error = distance - mouseGuideDistance();
    const alignment = Math.cos(normalizeAngle(aim - tank.angle) * RADIANS_PER_DEGREE);
    const scale = worldScale();
    if (Math.abs(error) <= 0.04 * scale || alignment <= 0 || (error < 0 && alignment < 0.98)) return 0;
    return clamp(error, -0.5 * scale, 0.8 * scale) * alignment;
  }

  // Si la pared bloquea el avance, el puntero decide hacia dónde deslizarse.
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
  function control(tank) {
    if (tank.ai) return laika(tank);
    if (tank.id === 2) {
      const steeredObject = tank.missile && tank.weapon === 'remote' ? tank.missile : tank;
      const target = { x: mouse.x - maze.ox, y: mouse.y - maze.oy };
      const fire = mouse.down || taps.has('Click');
      if (!mouse.active) return { fire };
      if (steeredObject !== tank) return { aim: distanceBetween(steeredObject, target) > remoteAimDeadZone() ? angleTo(steeredObject, target) : null, fire };
      return { target, fire };
    }
    const [up, left, down, right, key] = mode === 1 || tank.id === 1 ? ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'KeyM'] : ['KeyE', 'KeyS', 'KeyD', 'KeyF', 'KeyQ'];
    return { left: keys.has(left), right: keys.has(right), forward: keys.has(up), back: keys.has(down), fire: keys.has(key) || taps.has(key) };
  }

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
  function destroy(t) {
    if (!t.alive) return;
    t.alive = false;
    silence(t.engine);
    sound('explode', 0.8);
    sound('explode3', 0.7);
    shake = options.screenShake ? 7 : 0;
    puff(t, 10, 4, 7.5, 50);
    puff(t, 8, 7, 4, 32, t.color);
    if (!roundEndTicks && tanks.filter((t) => t.alive).length < 2) roundEndTicks = 125;
  }
  // Comprueba el punto en las coordenadas locales del tanque y consulta la transparencia del fotograma que se ve en pantalla.
  function projectileHitsTank(p, t) {
    if (!t.alive) return false;
    const a = t.angle * RADIANS_PER_DEGREE,
      k = maze.scale * 0.0055;
    const x = (p.x - t.x) / k,
      y = (p.y - t.y) / k;
    const side = x * Math.cos(a) + y * Math.sin(a),
      rear = y * Math.cos(a) - x * Math.sin(a);
    return opaque('body', side + chassis.halfWidth, rear + chassis.halfLength) || opaque('t' + t.wallFrame, side + turretAnchor.x, rear + turretAnchor.y);
  }
  function onMine(p, t) {
    if (!t.alive) return false;
    const a = t.angle * RADIANS_PER_DEGREE,
      x = p.x - t.x,
      y = p.y - t.y;
    const dx = Math.abs(x * Math.cos(a) + y * Math.sin(a)) - 30.5 * 0.0055 * maze.scale;
    const dy = Math.abs(y * Math.cos(a) - x * Math.sin(a)) - 40.5 * 0.0055 * maze.scale;
    return Math.hypot(Math.max(0, dx), Math.max(0, dy)) <= 6.25 * worldScale();
  }
  function muzzle(t, throughWall = false) {
    const p = { x: t.x, y: t.y, angle: t.angle };
    const length = (maze.scale * 4.5) / 16;
    const steps = Math.ceil(length * 2);
    for (let i = 0; i < steps; i++) {
      const next = { ...p };
      shift(next, length / steps);
      if (!throughWall && pointOnWall(next.x, next.y)) break;
      Object.assign(p, next);
    }
    return p;
  }
  // El mapa de colisión es binario y se comparte con la guía del láser.
  function advanceProjectile(projectile, speed) {
    const direction = directionFromAngle(projectile.angle);
    let dx = direction.x * speed,
      dy = direction.y * speed;
    if (!pointOnWall(projectile.x + dx, projectile.y + dy)) {
      projectile.x += dx;
      projectile.y += dy;
      return false;
    }
    const blockedWithXFlipped = pointOnWall(projectile.x - dx, projectile.y + dy);
    const blockedWithYFlipped = pointOnWall(projectile.x + dx, projectile.y - dy);
    if (blockedWithXFlipped && !blockedWithYFlipped) {
      dy = -dy;
      if (projectile.kind === 'remote') projectile.heading = 180 - projectile.heading;
    } else if (blockedWithYFlipped && !blockedWithXFlipped) {
      dx = -dx;
      if (projectile.kind === 'remote') projectile.heading = -projectile.heading;
    } else {
      dx = -dx;
      dy = -dy;
      if (projectile.kind === 'remote') projectile.heading += 180;
    }
    projectile.angle = Math.atan2(dx, -dy) / RADIANS_PER_DEGREE;
    if (!pointOnWall(projectile.x + dx, projectile.y + dy)) {
      projectile.x += dx;
      projectile.y += dy;
    }
    return true;
  }
  const fragmentFlightTicks = 32;
  const fragmentWallTicks = 3;

  // El tramo se recorta en el primer muro y la posición queda fija hasta expirar.
  function moveFragment(fragment) {
    if (pointOnWall(fragment.x, fragment.y)) return true;

    const direction = directionFromAngle(fragment.angle);
    const scale = worldScale();
    const dx = direction.x * fragment.speed * scale;
    const dy = direction.y * fragment.speed * scale;
    const impact = firstWallImpact(maze.wallIndex, fragment, dx, dy, 1.5 * scale);
    const fraction = impact === null ? 1 : Math.max(0, impact - 1e-5);
    fragment.x += dx * fraction;
    fragment.y += dy * fraction;
    return impact !== null;
  }

  function updateFragment(fragment) {
    if (!fragment.stuck) {
      if (moveFragment(fragment)) {
        fragment.stuck = true;
        fragment.life = Math.min(fragment.life, fragmentWallTicks);
      } else {
        const target = tanks.find((tank) => projectileHitsTank(fragment, tank));
        if (target) {
          destroy(target);
          fragment.life = 0;
        }
      }
    }
    fragment.life--;
  }

  function spawnFragments(explosive) {
    sound('fragment');
    puff(explosive, 6, 2, 4, 20);
    for (let i = 0; i < 40; i++)
      bullets.push({
        x: explosive.x,
        y: explosive.y,
        angle: randomInt(360),
        kind: 'fragment',
        speed: 4 + Math.random() * 4.5,
        life: fragmentFlightTicks,
        steps: 6,
        age: 0,
        owner: explosive.owner,
      });
  }
  // Inicializa el arma equipada. Los movimientos y efectos posteriores se procesan en los pasos de la partida.
  function shootWeapon(t) {
    const kind = t.weapon;
    if (t.missile || t.beam || t.bomb || (kind === 'gatling' && t.brake)) return;
    if (kind === 'bullet' && bullets.filter((b) => b.owner === t && b.kind === kind).length >= options.bulletLimit) return;
    const p = { ...muzzle(t, kind === 'deathRay'), owner: t, kind, age: 0, life: 250, speed: 4.5, steps: 7 };
    switch (kind) {
      case 'bullet':
        sound('shot');
        t.recoil = 2;
        break;
      case 'frag':
        sound('fragbomb');
        t.recoil = 4;
        t.bomb = p;
        break;
      case 'gatling':
        p.angle += Math.random() * 11 - 5.5;
        p.speed = 5.5;
        p.life = 125;
        sound('gatling', 0.35);
        t.ammo--;
        break;
      case 'homing':
      case 'remote':
        t.missile = p;
        p.steps = 5;
        if (kind === 'remote') p.heading = p.angle;
        sound(kind === 'remote' ? 'remote' : 'homingFire');
        puff(t, 6, 3, 4, 22);
        break;
      case 'laser':
      case 'deathRay':
        sound(kind === 'laser' ? 'laser' : 'deathCharge');
        p.path = [{ x: p.x, y: p.y }];
        t.beam = p;
        beams.push(p);
        return;
      case 'mine':
        sound('mineLand');
        mines.push({ ...p, x: t.x, y: t.y, angle: t.angle + 180, speed: 5.5 });
        if (--t.ammo === 0) equip(t, 'bullet');
        return;
    }
    bullets.push(p);
  }
  function driveTank(t) {
    if (!t.alive) return;
    const input = control(t),
      pressed = input.fire && !t.trigger;
    t.trigger = input.fire;
    if (t.recoil) t.recoil--;
    syncTurretCollision(t);
    if (t.beam) return;
    if (t.missile && t.weapon === 'remote') {
      t.missile.heading = input.aim ?? t.missile.heading + 15 * (Number(!!input.right) - Number(!!input.left));
      return;
    }
    moveTank(t, input);
    if (t.weapon === 'gatling') {
      if (t.brake) {
        if (--t.brake === 0) equip(t, 'bullet');
      } else if (input.fire && t.ammo) {
        if (!t.spin) sound('gatlingStart');
        if (t.spin === 9) t.engine = sound('motor', 0.25, true);
        if (++t.spin >= 12 && t.spin % 3 === 0) shootWeapon(t);
      } else if (t.spin) {
        silence(t.engine);
        t.brake = 35 + Math.min(10, t.spin);
        t.spin = 0;
        sound('gatlingStop');
      }
    } else if (pressed) {
      if (t.bomb) t.bomb.life = 0;
      else shootWeapon(t);
    }
    syncTurretCollision(t);
  }

  function updateProjectile(projectile) {
    if (projectile.kind === 'fragment') {
      updateFragment(projectile);
      return;
    }
    const owner = projectile.owner,
      missile = owner.missile === projectile;
    projectile.age++;
    let seekPoint;
    if (missile) {
      if (projectile.kind === 'remote') {
        const a = directionFromAngle(projectile.angle),
          b = directionFromAngle(projectile.heading);
        const vx = projectile.speed * a.x + 0.35 * 4.5 * b.x,
          vy = projectile.speed * a.y + 0.35 * 4.5 * b.y;
        projectile.angle = Math.atan2(vx, -vy) / RADIANS_PER_DEGREE;
        projectile.speed = Math.min(4.5, Math.hypot(vx, vy));
      } else if (projectile.age > 50) {
        let best = Infinity;
        const startCell = cell(projectile);
        for (const tank of tanks) {
          if (!tank.alive) continue;
          const targetCell = cell(tank);
          const path = findPath(startCell, targetCell);
          const sameCell = startCell.x === targetCell.x && startCell.y === targetCell.y;
          if (path.length === 1 && !sameCell) continue;
          if (path.length < best || (path.length === best && tank !== owner)) {
            best = path.length;
            seekPoint = sameCell ? tank : center(path[1]);
            projectile.target = tank;
          }
        }
        if (projectile.target !== projectile.previous) {
          sound('homing', 0.3);
          projectile.previous = projectile.target;
        }
        if (projectile.age % (4 * best) === 0) sound('homingB', 0.24);
      }
      const smoke = { ...projectile };
      shift(smoke, -8 * worldScale());
      puff(smoke, 1, 1, 2.5, 24);
      const cloud = particles[particles.length - 1];
      // El misil remoto y el buscador antes de adquirir objetivo emiten humo neutro.
      if (projectile.kind === 'homing' && seekPoint) {
        cloud.color = projectile.target.ai ? '#151515' : projectile.target.color;
        cloud.opacity = 0.55;
      } else {
        cloud.opacity = 0.26;
      }
    }
    if (owner.bomb === projectile && !owner.alive) projectile.life = 0;
    for (let i = 0; i < projectile.steps && projectile.life > 0; i++) {
      if (advanceProjectile(projectile, (projectile.speed * worldScale()) / projectile.steps)) {
        sound(randomChoice(['bounce1', 'bounce2']), 0.28);
        puff(projectile, 2, 1, 1.3, 7, '#444');
      }
      if (seekPoint) {
        const direction = directionFromAngle(projectile.angle);
        const vx = projectile.speed * direction.x + (0.12 * Math.sign(seekPoint.x - projectile.x)) / worldScale();
        const vy = projectile.speed * direction.y + (0.12 * Math.sign(seekPoint.y - projectile.y)) / worldScale();
        projectile.angle = Math.atan2(vx, -vy) / RADIANS_PER_DEGREE;
        projectile.speed = Math.min(4.5, Math.hypot(vx, vy));
      }
    }
    if (projectile.life > 0 && (projectile.kind !== 'gatling' || projectile.age > 2)) {
      const target = tanks.find((tank) => projectileHitsTank(projectile, tank));
      if (target) {
        destroy(target);
        projectile.life = 0;
      }
    }
    if (--projectile.life > 0) return;
    if (owner.bomb === projectile) {
      spawnFragments(projectile);
      equip(owner, 'bullet');
    }
    if (missile) {
      sound('explode2');
      puff(projectile, 8, 3, 6, 25);
      equip(owner, 'bullet');
    }
  }
  function updateMine(p) {
    if (++p.age <= 20) {
      for (let i = 0; i < 4; i++) advanceProjectile(p, (p.speed * worldScale()) / 4);
      p.speed *= 0.75;
      if (p.age === 20) sound('mineArm', 0.28);
    } else if (tanks.some((t) => onMine(p, t)) && !p.fuse) {
      if (!p.active) sound('mineActivate');
      p.active = true;
    } else if (p.active && (p.fuse = (p.fuse || 0) + 1) >= 6) {
      sound('mineDetonate');
      spawnFragments(p);
      return false;
    }
    return true;
  }
  // Carga y duración en pasos de simulación. El radio se expresa en píxeles para una celda de 50 y se escala con el mapa.
  // La curvatura es el inverso del radio. Dividirlo por 1.05 permite curvar un 5% más.
  const deathRay = { charge: 15, duration: 30, radius: 650 / (1.05 * 1.15) };
  const deathRayAimAssist = { angle: 25, maxCurvatureMultiplier: 2 };

  // Traza desde el cañón hasta el límite exterior. Al rebasar un blanco, busca el siguiente por delante de la dirección actual.
  function traceDeathRay(beam) {
    const h = maze.h;
    const tip = { x: clamp(beam.x, h, maze.w - h), y: clamp(beam.y, h, maze.b - h) };
    let angle = beam.angle * RADIANS_PER_DEGREE;
    let target = null;
    let curvature = 0;
    const passed = new Set([beam.owner]);
    const path = [{ ...tip }];
    const pitch = maze.scale / 16;
    const maxSteps = Math.ceil((4 * (maze.w + maze.b)) / pitch);
    for (let i = 0; i < maxSteps; i++) {
      const vx = Math.sin(angle),
        vy = -Math.cos(angle);
      if (target && (target.x - tip.x) * vx + (target.y - tip.y) * vy <= 0) {
        passed.add(target);
        target = null;
      }
      if (!target) {
        let nearest = Infinity;
        curvature = 0;
        for (const tank of tanks) {
          if (!tank.alive || passed.has(tank)) continue;
          const dx = tank.x - tip.x,
            dy = tank.y - tip.y;
          const squared = dx * dx + dy * dy;
          if (dx * vx + dy * vy <= 0 || squared >= nearest) continue;
          nearest = squared;
          target = tank;
          // Permite cerrar más la curva solo si el cañón ya apunta cerca del blanco.
          const gap = Math.abs(normalizeAngle(angleTo(tip, tank) - angle / RADIANS_PER_DEGREE));
          const assist = gap <= deathRayAimAssist.angle ? deathRayAimAssist.maxCurvatureMultiplier : 1;
          const limit = assist / (deathRay.radius * worldScale());
          curvature = clamp((2 * (dx * -vy + dy * vx)) / squared, -limit, limit);
        }
      }
      const halfTurn = (curvature * pitch) / 2;
      const stepX = Math.sin(angle + halfTurn);
      const stepY = -Math.cos(angle + halfTurn);
      let travel = pitch;
      if (stepX > 0) travel = Math.min(travel, (maze.w - h - tip.x) / stepX);
      if (stepX < 0) travel = Math.min(travel, (h - tip.x) / stepX);
      if (stepY > 0) travel = Math.min(travel, (maze.b - h - tip.y) / stepY);
      if (stepY < 0) travel = Math.min(travel, (h - tip.y) / stepY);
      tip.x += stepX * travel;
      tip.y += stepY * travel;
      path.push({ ...tip });
      if (travel < pitch) break;
      angle += curvature * pitch;
    }
    return path;
  }

  function deathRayHits(path, tank) {
    const radius = 2.5 * worldScale();
    for (let i = 1; i < path.length; i++) {
      const p = path[i],
        prev = path[i - 1];
      if (Math.abs(p.x - tank.x) > 0.45 * maze.scale || Math.abs(p.y - tank.y) > 0.45 * maze.scale) continue;
      if (projectileHitsTank(p, tank)) return true;
      const length = distanceBetween(prev, p);
      if (!length) continue;
      const nx = ((prev.y - p.y) * radius) / length,
        ny = ((p.x - prev.x) * radius) / length;
      if (projectileHitsTank({ x: p.x + nx, y: p.y + ny }, tank) || projectileHitsTank({ x: p.x - nx, y: p.y - ny }, tank)) return true;
    }
    return false;
  }

  // El láser normal avanza y rebota. El rayo de muerte conserva la trayectoria calculada al acabar la carga.
  function updateBeam(p) {
    const t = p.owner;
    p.age++;
    if (p.kind === 'laser') {
      if (p.retract) {
        p.path.splice(0, 70);
        return !!p.path.length;
      }
      for (let i = 0; i < 70; i++) {
        advanceProjectile(p, worldScale());
        p.path.push({ x: p.x, y: p.y });
        const target = p.path.length > 7 && tanks.find((q) => projectileHitsTank(p, q));
        if (target) {
          destroy(target);
          p.retract = true;
          break;
        }
      }
      if (p.age >= 8) p.retract = true;
      if (p.retract) equip(t, 'bullet');
    } else {
      if (!t.alive) return false;
      if (p.age === deathRay.charge) {
        sound('deathray');
        p.path = traceDeathRay(p);
      }
      if (p.age >= deathRay.charge) {
        for (const tank of tanks) {
          if (tank !== t && tank.alive && deathRayHits(p.path, tank)) destroy(tank);
        }
      }
      if (p.age >= deathRay.charge + deathRay.duration) {
        equip(t, 'bullet');
        return false;
      }
    }
    return true;
  }
  // Cajas de armas y simulación de la ronda

  function collects(t, c) {
    if (!t.alive || t.weapon !== 'bullet') return false;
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
      sound('load');
      return false;
    });
  }
  // Orden de simulación. Primero conduce y dispara cada tanque, después se procesan las cajas, los proyectiles y los impactos.
  function stepSimulation() {
    if (roundEndTicks) {
      if (--roundEndTicks === 60) {
        const winner = tanks.find((t) => t.alive);
        if (winner) scores[winner.id]++;
        // La pausa muestra la última pose real, sin repetir la del paso anterior.
        displayPoses = new WeakMap();
        shake = 0;
      }
      if (!roundEndTicks) {
        setupRound();
        return;
      }
      if (roundEndTicks <= 60) return;
    }
    {
      for (const group of [tanks, bullets, mines, particles]) {
        for (const item of group) displayPoses.set(item, { x: item.x, y: item.y, angle: spriteAngle(item) });
      }
    }
    simulationStep++;
    shake = Math.max(0, shake - 0.5);
    tanks.forEach(driveTank);
    taps.clear();
    updateCrates();
    bullets.forEach(updateProjectile);
    bullets = bullets.filter((b) => b.life > 0);
    mines = mines.filter(updateMine);
    beams = beams.filter(updateBeam);
    for (const tank of tanks) if (tank.alive) syncTurretCollision(tank);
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

  // Dibujo del tablero y del marcador

  // Dibujo de la escena. Los desplazamientos del lienzo y la sacudida afectan solo a la imagen.
  function sprite(img, p, k = 1) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle * RADIANS_PER_DEGREE);
    ctx.scale(k, k);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    ctx.restore();
  }
  function line(points, width, color) {
    if (!points.length) return;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.lineWidth = width * worldScale();
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  function drawTank(t, visual = t) {
    if (t.weapon === 'remote' && t.missile) {
      const origin = { ...t };
      shift(origin, -10 * worldScale());
      const a = angleTo(origin, t.missile) * RADIANS_PER_DEGREE - Math.PI / 2;
      const r = Math.min(70 * worldScale(), distanceBetween(origin, t.missile));
      ctx.save();
      ctx.strokeStyle = t.gun;
      ctx.lineWidth = 1.8 * worldScale();
      for (let i = 0; i < 3; i++) {
        const f = ((t.missile.age + 5 * i) % 15) / 15;
        ctx.globalAlpha = 0.8 * (1 - f);
        ctx.beginPath();
        ctx.arc(origin.x, origin.y, r * f, a - 0.72, a + 0.72);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (t.weapon === 'laser' && !t.beam) {
      let guide = laserGuides.get(t);
      if (!guide || guide.simulationStep !== simulationStep) {
        const tip = muzzle(t);
        const path = new Path2D();
        for (let i = 0; i < 100; i++) {
          path.moveTo(tip.x, tip.y);
          advanceProjectile(tip, 2 * worldScale());
          if ((i * i * 13 + i * 37 + simulationStep * 19) % 101 < 30) path.lineTo(tip.x, tip.y);
          if (i >= 6 && i % 2 === 0 && tanks.some((q) => projectileHitsTank(tip, q))) break;
        }
        guide = { simulationStep, path };
        laserGuides.set(t, guide);
      }
      ctx.lineWidth = 3 * worldScale();
      ctx.strokeStyle = '#0005';
      ctx.stroke(guide.path);
      ctx.lineWidth = 2 * worldScale();
      ctx.strokeStyle = t.gun;
      ctx.stroke(guide.path);
    }
    ctx.save();
    ctx.translate(visual.x, visual.y);
    ctx.rotate(visual.angle * RADIANS_PER_DEGREE);
    const k = maze.scale * 0.0055;
    ctx.scale(k, k);
    ctx.drawImage(tinted('body', t.color), -chassis.halfWidth, -chassis.halfLength);
    ctx.drawImage(tinted('t' + t.wallFrame, t.gun), -turretAnchor.x, -turretAnchor.y);
    ctx.restore();
  }
  const deathRayEffects = new WeakMap();

  function prepareDeathRayEffect(path) {
    const track = new Path2D();
    const contacts = [];
    track.moveTo(path[0].x, path[0].y);
    let insideWall = pointOnWall(path[0].x, path[0].y);
    for (let i = 1; i < path.length; i++) {
      const point = path[i];
      track.lineTo(point.x, point.y);
      const inWall = pointOnWall(point.x, point.y);
      if (inWall !== insideWall || i === path.length - 1) {
        const previous = path[i - 1];
        contacts.push({ x: (previous.x + point.x) / 2, y: (previous.y + point.y) / 2 });
      }
      insideWall = inWall;
    }
    return { track, contacts };
  }

  function drawDeathRay(beam, interpolation = 1) {
    const scale = worldScale();
    const color = beam.owner.gun;
    const time = Math.max(0, beam.age - 1 + interpolation);
    ctx.save();
    if (beam.age < deathRay.charge) {
      const progress = time / deathRay.charge;
      const pulse = 0.94 + 0.06 * Math.sin(time * 1.65);
      const radius = (1.5 + 6 * progress) * scale * pulse;
      const glow = ctx.createRadialGradient(beam.x, beam.y, 0, beam.x, beam.y, radius);
      glow.addColorStop(0, '#fff');
      glow.addColorStop(0.3, color);
      glow.addColorStop(1, color + '00');
      ctx.globalAlpha = 0.35 + progress * 0.65;
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(beam.x, beam.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    const elapsed = Math.max(0, time - deathRay.charge);
    const fade = clamp((deathRay.duration - elapsed) / 6, 0, 1);
    const width = (0.64 + 0.36 * Math.min(1, elapsed / 3)) * (0.26 + 0.74 * fade);
    let effect = deathRayEffects.get(beam);
    if (!effect || effect.path !== beam.path) {
      effect = { ...prepareDeathRayEffect(beam.path), path: beam.path };
      deathRayEffects.set(beam, effect);
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // El trazo físico queda fijo. Los pulsos viajan sobre él hacia el borde.
    ctx.globalAlpha = fade * 0.21;
    ctx.strokeStyle = color;
    ctx.lineWidth = 6 * width * scale;
    ctx.stroke(effect.track);
    ctx.globalAlpha = fade * 0.88;
    ctx.lineWidth = 2.8 * width * scale;
    ctx.stroke(effect.track);
    ctx.globalAlpha = fade * 0.95;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.1 * width * scale;
    ctx.setLineDash([14 * scale, 34 * scale, 5 * scale, 19 * scale]);
    ctx.lineDashOffset = -elapsed * 5.3 * scale;
    ctx.stroke(effect.track);
    ctx.setLineDash([]);

    // Fases deterministas para no consumir el azar de la simulación al dibujar.
    for (const [index, contact] of effect.contacts.entries()) {
      for (let spark = 0; spark < 4; spark++) {
        const age = (elapsed * 0.21 + index * 0.29 + spark * 0.23) % 1;
        const angle = index * 2.4 + spark * 2.1 + Math.floor(elapsed / 5) * 0.8;
        const reach = (1 + age * (4 + spark * 2)) * scale;
        const x = contact.x + Math.cos(angle) * reach;
        const y = contact.y + Math.sin(angle) * reach;
        ctx.globalAlpha = (1 - age) * fade * 0.8;
        ctx.fillStyle = spark === 0 ? '#464646' : color;
        ctx.fillRect(x, y, (1.8 - age) * scale, (1.8 - age) * scale);
      }
    }
    ctx.restore();
  }

  // El remoto apunta según el mando. El buscador gira con su trayectoria real.
  function spriteAngle(item) {
    return item.kind === 'remote' ? item.heading : item.angle;
  }
  // Interpola únicamente el dibujo. Las colisiones conservan sus pasos de 40 ms.
  function visualPose(item, alpha) {
    const before = alpha < 1 && displayPoses.get(item);
    if (!before && item.kind !== 'remote') return item;
    const angle = spriteAngle(item);
    return before
      ? {
          x: before.x + (item.x - before.x) * alpha,
          y: before.y + (item.y - before.y) * alpha,
          angle: before.angle + normalizeAngle(angle - before.angle) * alpha,
        }
      : { x: item.x, y: item.y, angle };
  }

  function drawMouseGuide(t, alpha) {
    const pose = visualPose(t.missile && t.weapon === 'remote' ? t.missile : t, alpha);
    const direction = directionFromAngle(pose.angle);
    const distance = mouseGuideDistance();
    ctx.strokeStyle = '#555';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(pose.x + direction.x * distance, pose.y + direction.y * distance, 3.9, 0, 2 * Math.PI);
    ctx.stroke();
  }

  function drawBoard(alpha) {
    ctx.save();
    ctx.translate(maze.ox + shake * (Math.random() - 0.5), maze.oy + shake * (Math.random() - 0.5));
    const { h, w, b, wallPath } = maze;
    ctx.fillStyle = '#222';
    ctx.fillRect(-h - 1, -h - 1, w + h * 2 + 2, b + h * 2 + 2);
    ctx.fillStyle = '#e8e8e8';
    ctx.fillRect(0, 0, w, b);
    for (const c of crates) sprite(images['c' + c.type], c, c.size * maze.scale);
    for (const p of mines) {
      ctx.globalAlpha = p.active || p.age < 20 ? 1 : Math.max(0, 1 - (p.age - 20) * 0.1);
      sprite(tinted(p.age >= 19 ? 'armed' : 'mine', p.owner.gun), visualPose(p, alpha), 0.25 * worldScale());
      ctx.globalAlpha = 1;
    }
    for (const t of tanks) if (t.alive) drawTank(t, visualPose(t, alpha));
    for (const p of bullets) {
      if (p.kind === 'fragment') sprite(images.fragment, visualPose(p, alpha), worldScale());
    }
    ctx.fillStyle = '#4d4d4d';
    ctx.fill(wallPath);
    for (const p of bullets) {
      if (p.kind === 'fragment') continue;
      const id = { remote: 'missile', frag: 'fragbomb' }[p.kind] || p.kind;
      sprite(p.owner.missile === p ? tinted(id, p.owner.gun) : images[id], visualPose(p, alpha), worldScale());
    }
    for (const p of beams) {
      if (p.kind === 'laser') {
        line(p.path, 3, '#0005');
        line(p.path, 2, p.owner.gun);
      } else {
        drawDeathRay(p, alpha);
      }
    }
    for (const p of particles) {
      const visual = visualPose(p, alpha);
      ctx.save();
      ctx.translate(visual.x, visual.y);
      ctx.globalAlpha = (p.life / p.max) * (p.opacity ?? (p.chunk ? 1 : 0.55));
      ctx.fillStyle = p.color;
      ctx.beginPath();
      if (p.chunk) {
        ctx.rotate(visual.angle * RADIANS_PER_DEGREE);
        ctx.moveTo(-p.r, -p.r * 0.5);
        ctx.lineTo(p.r * 0.6, -p.r);
        ctx.lineTo(p.r, p.r);
        ctx.lineTo(-p.r, p.r * 0.7);
        ctx.closePath();
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 0.7;
        ctx.stroke();
      } else ctx.arc(0, 0, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (mode === 3 && tanks[2]?.alive && !panel.open) drawMouseGuide(tanks[2], alpha);
    ctx.restore();
  }
  function icon(x, y, t, mirror, scale = 1, g = ctx) {
    g.save();
    g.translate(x, y);
    g.scale(mirror ? -scale : scale, scale);
    if (t.ai) {
      g.save();
      g.beginPath();
      g.rect(-40, -100, 80, 99);
      g.clip();
      g.drawImage(images.dog, -25, -87, 55, 103);
      g.restore();
    }
    function layer(id, color, x, y, w, h) {
      const edge = tinted(id, '#0b0b0b');
      for (let a = 0; a < 360; a += 45) {
        const v = directionFromAngle(a);
        g.drawImage(edge, x + v.x * 1.25, y + v.y * 1.25, w, h);
      }
      g.drawImage(tinted(id, color), x, y, w, h);
    }
    layer('gun', t.gun, -26, -39, 67, 53);
    layer('tracks', t.color, -37, -9, 74, 25);
    g.restore();
  }
  // El marcador solo cambia con la puntuación, la ronda o la resolución del lienzo.
  function drawHud() {
    const key = mode + ':' + scores.join(',') + ':' + document.fonts.check('18px Euro');
    if (hudCache?.key !== key) {
      const layer = document.createElement('canvas');
      const scale = canvas.width / CANVAS_WIDTH;
      const top = 320;
      layer.width = canvas.width;
      layer.height = Math.ceil((CANVAS_HEIGHT - top) * scale);
      const g = layer.getContext('2d');
      g.setTransform(scale, 0, 0, scale, 0, -top * scale);
      for (const t of tanks) {
        const x = mode === 3 ? [123, 356, 589][t.id] : [185, 524][t.id],
          mirror = t.id === tanks.length - 1;
        icon(x, 449, t, mirror, 1, g);
        g.fillStyle = '#555';
        g.textAlign = mirror ? 'right' : 'left';
        g.font = '18px Euro, Arial';
        g.fillText(scores[t.id], x + (mirror ? -45 : 45), 464);
        if (t.ai) {
          g.textAlign = 'center';
          g.font = '14px Euro, Arial';
          g.fillText('Laika', x, 481);
        }
      }
      hudCache = { key, layer, top, scale };
    }
    const { layer, top, scale } = hudCache;
    ctx.drawImage(layer, 0, top, CANVAS_WIDTH, layer.height / scale);
  }

  function render(alpha = 1) {
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.drawImage(images.stage, 0, -6);
    if (!mode) {
      ctx.drawImage(images[285], 198, 16);
      ctx.drawImage(images[287], 74, 180);
      icon(356, 182, { color: '#fff', gun: '#fff' }, false, 3.7);
      return;
    }
    drawBoard(alpha);
    drawHud();
    if (mode === 3 && tanks[2]?.alive && mouse.active && !panel.open) {
      const { x, y } = mouse;
      ctx.strokeStyle = '#444';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - 7, y);
      ctx.lineTo(x + 7, y);
      ctx.moveTo(x, y - 7);
      ctx.lineTo(x, y + 7);
      ctx.stroke();
    }
  }

  // Menús y eventos del navegador

  function resetKeys() {
    keys.clear();
    taps.clear();
    mouse.down = mouse.active = false;
  }
  function start(n) {
    quiet();
    resetKeys();
    mode = n;
    scores = [0, 0, 0];
    menu.hidden = true;
    setupRound(true);
    resize();
    render();
  }
  function home() {
    mode = 0;
    quiet();
    resetKeys();
    menu.hidden = false;
    if (assetsLoaded) {
      resize();
      render();
    }
  }
  function settings() {
    resetKeys();
    panel.returnValue = 'back';
    panel.showModal();
  }
  // Lee el diálogo y ajusta la espera pendiente de las cajas en proporción al cambio de frecuencia.
  function applyOptions() {
    const values = new FormData(settingsForm);
    const rate = Number(values.get('crateRate'));
    if (crateSpawnTicks > 0) crateSpawnTicks = Math.ceil((crateSpawnTicks * rate) / options.crateRate);
    options.bulletLimit = Number(values.get('bulletLimit'));
    options.crateLimit = Number(values.get('crateLimit'));
    options.crateRate = rate;
    options.screenShake = values.has('screenShake');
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
  document.querySelector('#settings').onclick = settings;
  panel.onclose = () => {
    if (panel.returnValue === 'menu') home();
    else canvas.focus();
  };
  document.querySelector('#sound').onclick = (e) => {
    muted = !muted;
    e.currentTarget.setAttribute('aria-pressed', String(!muted));
    if (muted) quiet();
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
  window.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.code === 'F3') {
      e.preventDefault();
      if (!e.repeat) debug.setEnabled(!debug.enabled);
      return;
    }
    if (panel.open) return;
    if (e.code === 'Escape' && mode) {
      home();
      return;
    }
    if (e.code === 'KeyP' && !e.repeat) {
      settings();
      return;
    }
    if (!mode) return;
    if (e.code.startsWith('Arrow')) e.preventDefault();
    if (!e.repeat) taps.add(e.code);
    keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', resetKeys);
  function pointer(e) {
    if (mode !== 3 || panel.open) return;
    if (e.pointerType === 'touch' && (!e.isPrimary || e.target !== canvas)) return;
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    mouse.x = ((e.clientX - r.left) * CANVAS_WIDTH) / r.width;
    mouse.y = ((e.clientY - r.top) * CANVAS_HEIGHT) / r.height;
    mouse.active = true;
  }
  // Sigue el puntero en toda la ventana, incluidos los márgenes del tablero.
  window.addEventListener('pointermove', pointer, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => {
    mouse.active = mouse.down = false;
  });
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return;
    pointer(e);
    mouse.down = true;
    taps.add('Click');
  };
  window.addEventListener('pointerup', () => (mouse.down = false));
  window.addEventListener('pointercancel', resetKeys);

  // Flash ejecutaba la simulación en pasos de 40 ms, independientemente del monitor.
  let nextLocalDrawMs = 0;
  let previousFrameMs = 0,
    accumulatedMs = 0,
    needsRedraw = true;
  function loop(now) {
    const measuring = debug.enabled && !document.hidden;
    const frameInterval = now - previousFrameMs;
    const simulationStart = measuring ? performance.now() : 0;
    if (mode && !panel.open && !document.hidden) {
      accumulatedMs += Math.min(MAX_CATCH_UP_MS, now - previousFrameMs);
      while (accumulatedMs >= SIMULATION_STEP_MS) {
        if (measuring) debug.beforeStep(tanks);
        stepSimulation();
        if (measuring) debug.afterStep(tanks);
        accumulatedMs -= SIMULATION_STEP_MS;
        needsRedraw = true;
      }
    } else accumulatedMs = 0;
    previousFrameMs = now;
    const simulationMs = measuring ? performance.now() - simulationStart : 0;
    const smooth = mode === 3 && !panel.open && !document.hidden;
    const hideCursor = smooth && mouse.active && !!tanks[2]?.alive;
    canvas.classList.toggle('mouse-aim', hideCursor);
    const localPlay = (mode === 1 || mode === 2) && !panel.open && !document.hidden;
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
      debug.show(now, {
        mode,
        paused: panel.open,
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
    requestAnimationFrame(loop);
  }
  imagesReady
    .then(() => {
      assetsLoaded = true;
      applyOptions();
      menu.querySelectorAll('[data-mode]').forEach((el) => (el.onclick = () => start(Number(el.dataset.mode))));
      requestAnimationFrame(loop);
    })
    .catch((error) => {
      console.error(error);
      menu.textContent = 'Faltan recursos del juego. Revisa la carpeta media.';
    });
})();
