import { RADIANS_PER_DEGREE, clamp, normalizeAngle, distanceBetween, angleTo, directionFromAngle } from './geometry.mjs';
import { DEATH_RAY_RADIUS, RADII, touchesPath } from './weapon-collisions.mjs';
import { visibleRayPaths } from './ray-display.mjs';
import { isBabyLaika } from './tank-colors.mjs';
import { projectionPose, PROJECTION_TICKS } from './laika-projections.mjs';

// El renderizador consulta el estado actual porque cada ronda reemplaza sus entidades.
export function createGraphics({
  canvas,
  ctx,
  images,
  darkBoardSetting,
  panel,
  mouse,
  getState,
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
}) {
  const CANVAS_WIDTH = 712;
  const CANVAS_HEIGHT = 484;
  const tintedSpriteCache = new Map();
  const laserGuides = new WeakMap();
  const deathRayEffects = new WeakMap();
  let darkStage;
  let hudCache = null;
  let maze, tanks, bullets, mines, beams, crates, particles, scores;
  let mode, mouseVsLaika, mouseTankId, simulationStep, shake, displayPoses, readyCheck;

  // El lienzo se adapta a la pantalla sin cambiar la escala de la simulación.
  function resize() {
    const { mode, mouseVsLaika, assetsLoaded } = getState();
    // Tres jugadores dibujan en cada refresco. Limita el coste en pantallas grandes.
    const scale = Math.min(mode === 3 || mouseVsLaika ? 1.5 : 4, Math.max(1, (devicePixelRatio * canvas.clientWidth) / CANVAS_WIDTH));
    const width = Math.round(CANVAS_WIDTH * scale),
      height = Math.round(CANVAS_HEIGHT * scale);
    if (canvas.width === width && canvas.height === height && assetsLoaded) return;
    canvas.width = width;
    canvas.height = height;
    invalidateHud();
    ctx.setTransform(canvas.width / CANVAS_WIDTH, 0, 0, canvas.height / CANVAS_HEIGHT, 0, 0);
    ctx.imageSmoothingQuality = mode === 3 || mouseVsLaika ? 'low' : 'high';
    if (assetsLoaded) render();
  }

  function invalidateHud() {
    hudCache = null;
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
    if (t.boost) {
      const trail = t.boost.trail;
      while (trail.length && simulationStep - trail[0].at >= 7) trail.shift();
      ctx.save();
      for (const pose of trail) {
        ctx.globalAlpha = 0.32 * (1 - (simulationStep - pose.at) / 7);
        drawChassis(t, pose, pose.frame);
      }
      ctx.restore();
    }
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
    drawChassis(t, visual, t.wallFrame);
  }

  function drawChassis(t, visual, frame) {
    ctx.save();
    ctx.translate(visual.x, visual.y);
    ctx.rotate(visual.angle * RADIANS_PER_DEGREE);
    const k = maze.scale * 0.0055;
    ctx.scale(k, k);
    ctx.drawImage(tinted('body', t.color), -chassis.halfWidth, -chassis.halfLength);
    ctx.drawImage(tinted('t' + frame, t.gun), -turretAnchor.x, -turretAnchor.y);
    if (t.boost) {
      // Cada esquina se apaga en 320 ms al consumir su carga.
      const opacity = ctx.globalAlpha;
      for (let i = 0; i < 4; i++) {
        const spentAt = t.boost.spent[i];
        const fade = spentAt == null ? 1 : Math.max(0, 1 - (simulationStep - spentAt) / 8);
        if (!fade) continue;
        ctx.globalAlpha = opacity * fade;
        const x = (i % 2 ? 1 : -1) * (chassis.halfWidth - 8);
        const y = (i < 2 ? -1 : 1) * (chassis.halfLength - 8);
        ctx.fillStyle = '#00bcd4';
        ctx.fillRect(x - 7, y - 7, 14, 14);
        ctx.fillStyle = '#9effff';
        ctx.fillRect(x - 4, y - 4, 8, 8);
      }
    }
    ctx.restore();
  }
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

  function drawDeathRay(beam, interpolation = 1, path = beam.path) {
    const scale = worldScale();
    const color = beam.owner.gun;
    const time = Math.max(0, beam.age - 1 + interpolation);
    ctx.save();
    const charge = beam.chargeTicks ?? deathRay.charge;
    const duration = beam.durationTicks ?? deathRay.duration;
    if (beam.age < charge) {
      const progress = time / charge;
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

    const elapsed = Math.max(0, time - charge);
    const fade = clamp((duration - elapsed) / 6, 0, 1);
    const width = (0.64 + 0.36 * Math.min(1, elapsed / 3)) * (0.26 + 0.74 * fade);
    let effect = deathRayEffects.get(beam);
    if (!effect || effect.path !== path) {
      effect = { ...prepareDeathRayEffect(path), path };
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
        ctx.fillStyle = spark === 0 && !isBabyLaika(beam.owner) ? '#464646' : color;
        ctx.fillRect(x, y, (1.8 - age) * scale, (1.8 - age) * scale);
      }
    }
    ctx.restore();
  }

  // Un solo destello por contacto, incluso con tres haces o al reproducir una partida.
  function rayImpacts(views, alpha) {
    const groups = [];
    const diameter = 2 * DEATH_RAY_RADIUS * worldScale();
    for (const beam of beams) {
      if (!beam.clash || groups.some((g) => distanceBetween(g, beam.clash) <= diameter)) continue;
      const sources = beams.filter(
        (b) =>
          b.kind === 'deathRay' &&
          b.age >= (b.chargeTicks ?? deathRay.charge) &&
          views.get(b)?.some((path) => touchesPath(beam.clash, path, diameter)) &&
          (!b.front || b.age - b.front.age + alpha >= 2 || distanceBetween(b.clash, beam.clash) > diameter),
      );
      if (sources.length < 2) continue;
      const tips = sources.filter((b) => distanceBetween(beam.clash, b.path.at(-1)) <= diameter);
      if (tips.length) groups.push({ ...beam.clash, sources, tips, secondary: tips.length === 1 });
    }
    // Dos contactos cercanos sobre un mismo haz comparten el halo principal.
    // Cada pequeña descarga lateral conserva su posición sobre el trazo.
    groups.sort((a, b) => b.tips.length - a.tips.length);
    for (let i = 1; i < groups.length; i++) {
      const contact = groups[i];
      const primary = groups
        .slice(0, i)
        .find((other) => !other.parent && distanceBetween(other, contact) <= 18 * worldScale() && other.sources.some((source) => contact.sources.includes(source)));
      if (primary) {
        contact.parent = primary;
        contact.secondary = true;
        primary.colors = [...new Set([...(primary.colors ?? primary.sources), ...contact.sources])];
      }
    }
    return groups;
  }

  function glow(x, radius, color, opacity) {
    const light = ctx.createRadialGradient(x, 0, 0, x, 0, radius);
    light.addColorStop(0, color);
    light.addColorStop(1, color + '00');
    ctx.globalAlpha = opacity;
    ctx.fillStyle = light;
    ctx.fillRect(x - radius, -radius, radius * 2, radius * 2);
  }

  // Las trayectorias dependen del instante de simulación y admiten pausa y retroceso.
  function drawClashSparks(sources, time, count = 32) {
    ctx.lineCap = 'round';
    for (let i = 0; i < count; i++) {
      const cycle = time / (4 + (i % 6)) + i * 0.618;
      const age = cycle % 1;
      const angle = i * 2.4 + Math.floor(cycle) * 1.73;
      const distance = 15 + ((i * 13) % 28);
      const dx = Math.cos(angle) * distance;
      const dy = Math.sin(angle) * distance - 5;
      const tail = Math.max(0, age - 0.17);
      const x = dx * age,
        y = dy * age + 11 * age * age;
      ctx.globalAlpha = (1 - age * age) * 0.95;
      ctx.strokeStyle = sources[i % sources.length].owner.gun;
      ctx.lineWidth = 1.55 - age;
      ctx.beginPath();
      ctx.moveTo(dx * tail, dy * tail + 11 * tail * tail);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.fillStyle = '#fffbe1';
      ctx.fillRect(x - 0.55, y - 0.55, 1.1, 1.1);
    }
  }

  function drawGuardContacts(beam, time) {
    for (const guard of beam.guards) {
      const point = beam.path[guard.entry];
      ctx.save();
      ctx.translate(point.x, point.y);
      ctx.scale(worldScale(), worldScale());
      glow(0, 6, beam.owner.gun, 0.9);
      glow(0, 2.2, '#fff8de', 0.85);
      ctx.strokeStyle = guard.color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const angle = i * 2.4 + Math.floor(time) * 0.45;
        const length = 3 + ((i + Math.floor(time)) % 4);
        ctx.moveTo(Math.cos(angle) * 2, Math.sin(angle) * 2);
        ctx.lineTo(Math.cos(angle) * length, Math.sin(angle) * length);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawRayImpact({ x, y, sources, colors, secondary, parent }, time) {
    const pulse = 1 + 0.12 * Math.sin(time * 1.7) + 0.06 * Math.sin(time * 3.1);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(worldScale(), worldScale());
    if (parent) {
      ctx.strokeStyle = sources.find((beam) => parent.sources.includes(beam)).owner.gun;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo((parent.x - x) / worldScale(), (parent.y - y) / worldScale());
      ctx.stroke();
    }
    if (secondary) ctx.scale(0.58, 0.58);
    for (const beam of colors ?? sources) {
      // Sigue la tangente local también cuando el choque cae a mitad del haz.
      let nearest = 0;
      let best = Infinity;
      for (let i = 0; i < beam.path.length; i++) {
        const gap = Math.hypot(beam.path[i].x - x, beam.path[i].y - y);
        if (gap < best) {
          best = gap;
          nearest = i;
        }
      }
      const from = beam.path[Math.max(0, nearest - 3)];
      ctx.save();
      ctx.rotate(Math.atan2(from.y - y, from.x - x));
      glow(5, 17 * pulse, beam.owner.gun, 0.55);
      glow(3, 7 * pulse, beam.owner.gun, 0.95);
      ctx.restore();
    }
    drawClashSparks(colors ?? sources, time + (secondary ? 2.7 : 0), secondary ? 12 : 32);
    // Destellos cruzados sobre los halos de color de los emisores.
    ctx.globalCompositeOperation = 'screen';
    ctx.rotate(0.18 * Math.sin(time * 0.45));
    for (const length of secondary ? [11] : [21, 10]) {
      ctx.save();
      ctx.scale(length * pulse, 1.7);
      glow(0, 1, '#fffbd8', 0.95);
      ctx.restore();
      ctx.rotate(Math.PI / 2);
    }
    ctx.globalCompositeOperation = 'lighter';
    glow(0, 9 * pulse, '#fff2ad', 0.84);
    glow(0, 4 * pulse, '#ffffff', 1);
    ctx.restore();
  }

  // El remoto apunta según el mando. El buscador gira con su trayectoria real.
  function spriteAngle(item) {
    return item.kind === 'remote' ? item.heading : item.angle;
  }
  // Interpola únicamente el dibujo. Las colisiones conservan sus pasos de 40 ms.
  function visualPose(item, alpha) {
    const motion = item.boost?.motion;
    if (alpha < 1 && motion?.at === simulationStep) {
      const { poses } = motion;
      const position = alpha * (poses.length - 1);
      const index = Math.floor(position);
      const from = poses[index],
        to = poses[index + 1];
      const fraction = position - index;
      return {
        x: from.x + (to.x - from.x) * fraction,
        y: from.y + (to.y - from.y) * fraction,
        angle: from.angle + normalizeAngle(to.angle - from.angle) * fraction,
      };
    }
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
    ctx.strokeStyle = darkBoardSetting.checked ? '#f0f0f0' : '#929292';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(pose.x + direction.x * distance, pose.y + direction.y * distance, 3.9, 0, 2 * Math.PI);
    ctx.stroke();
  }

  // El trazo residual une la posición del bloqueo con el punto de impacto.
  // Su brillo cae durante cuatro pasos y se reproduce desde el reloj del juego.
  function drawRayStrike(strike, alpha) {
    const { path, color } = strike;
    const progress = clamp((simulationStep - strike.at + alpha) / 4, 0, 1);
    const fade = (1 - progress) ** 2;
    const tip = path.at(-1),
      from = path[0],
      scale = worldScale();
    ctx.save();
    const gradient = ctx.createLinearGradient(from.x, from.y, tip.x, tip.y);
    gradient.addColorStop(0, color + '00');
    gradient.addColorStop(0.65, color);
    gradient.addColorStop(1, '#fffbe8');
    ctx.strokeStyle = gradient;
    ctx.lineCap = 'round';
    ctx.lineWidth = (1.6 + fade) * scale;
    ctx.globalAlpha = fade;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    for (const point of path.slice(1)) ctx.lineTo(point.x, point.y);
    ctx.stroke();
    ctx.translate(tip.x, tip.y);
    ctx.scale(scale, scale);
    ctx.rotate(Math.atan2(tip.y - from.y, tip.x - from.x));
    glow(0, 9 + 4 * progress, color, fade * 0.86);
    ctx.globalAlpha = fade;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (const angle of [-1.15, -0.48, 0.58, 1.24]) {
      const x = Math.cos(angle),
        y = Math.sin(angle);
      ctx.moveTo(x * (2 + 7 * progress), y * (2 + 7 * progress));
      ctx.lineTo(x * (5 + 11 * progress), y * (5 + 11 * progress));
    }
    ctx.stroke();
    glow(0, 3.5, '#fffbe8', fade);
    ctx.restore();
  }

  // Superpone las formas de colisión con la misma cámara e interpolación que los sprites.
  function drawHitboxes(alpha, hull) {
    const scale = worldScale();
    ctx.save();
    ctx.strokeStyle = '#ffed00';
    ctx.lineWidth = 1;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const t of tanks) {
      if (!t.alive) continue;
      const pose = visualPose(t, alpha);
      for (const { xs, ys } of hull(t.wallFrame, pose.angle)) {
        ctx.moveTo(pose.x + xs[0], pose.y + ys[0]);
        for (let i = 1; i < xs.length; i++) ctx.lineTo(pose.x + xs[i], pose.y + ys[i]);
        ctx.closePath();
      }
    }
    for (const c of crates) {
      const half = 10 * c.size * maze.scale;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.angle * RADIANS_PER_DEGREE);
      ctx.rect(-half, -half, 2 * half, 2 * half);
      ctx.restore();
    }
    function circle({ x, y }, radius) {
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, Math.PI * 2);
    }
    for (const p of bullets) circle(visualPose(p, alpha), RADII[p.kind] * scale);
    for (const m of mines) {
      const pose = visualPose(m, alpha);
      circle(pose, RADII.mine * scale);
      if (m.age >= 20) circle(pose, 6.25 * scale);
    }
    for (const beam of beams) {
      const radius = (beam.kind === 'laser' ? 1 : DEATH_RAY_RADIUS) * scale;
      const path = beam.path || [];
      for (const offset of [-radius, radius]) {
        for (let i = 0; i < path.length; i++) {
          const a = path[i - 1] || path[i],
            b = path[i + 1] || path[i];
          const k = offset / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
          const x = path[i].x - (b.y - a.y) * k,
            y = path[i].y + (b.x - a.x) * k;
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // Las alternativas nacen en la pose desde la que se hizo el cálculo.
  // El cuerpo real, las minas y los contornos de F3 quedan por encima.
  function drawProjections(tank, time) {
    const batch = tank.projections;
    const age = (time - batch.at + 1) / PROJECTION_TICKS;
    if (age < 0 || age >= 1) return;
    const progress = Math.min(1, age / 0.82);
    const fade = Math.min(1, (1 - age) / 0.22);
    ctx.save();
    for (const path of batch.paths) {
      const { points, boost, reverse } = path;
      const origin = points[0],
        tip = points.at(-1);
      const ghost = boost ? { color: '#5842ff', gun: '#b8acff' } : reverse ? { color: '#058c86', gun: '#64fff2' } : { color: '#008adf', gun: '#88eeff' };
      // En giros cerrados reduce la estela para que se distinga el cañón.
      const span = distanceBetween(tip, origin) / maze.scale;
      const copies = Math.min(4, Math.floor(span * 2.5));
      for (let i = copies; i >= 0; i--) {
        const position = progress - i * 0.16;
        if (position <= 0) continue;
        const pose = projectionPose(points, position);
        ctx.globalAlpha = fade * (i === 0 ? 0.54 : 0.3 - i * 0.055);
        drawChassis(ghost, pose, batch.frame);
      }
    }
    ctx.restore();
  }

  function drawBoard(alpha, screenShake, strikes, debugHull) {
    ctx.save();
    let x = maze.ox + shake * (Math.random() - 0.5);
    let y = maze.oy + shake * (Math.random() - 0.5);
    const views = new Map();
    for (const beam of beams) {
      if (beam.kind === 'deathRay') views.set(beam, visibleRayPaths(beam, alpha));
    }
    const impacts = rayImpacts(views, alpha);
    const time = simulationStep - 1 + alpha;
    if (screenShake && impacts.length && shake < 3) {
      x += 1.5 * Math.sin(time * 2.7);
      y += 1.3 * Math.cos(time * 2.3);
    }
    ctx.translate(x, y);
    const { h, w, b, wallPath } = maze;
    ctx.fillStyle = '#222';
    ctx.fillRect(-h - 1, -h - 1, w + h * 2 + 2, b + h * 2 + 2);
    ctx.fillStyle = darkBoardSetting.checked ? '#c2c2c2' : '#e8e8e8';
    ctx.fillRect(0, 0, w, b);
    if (debugHull) {
      for (const tank of tanks) if (tank.alive && tank.ai && tank.projections) drawProjections(tank, time);
    }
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
        for (const path of views.get(p)) drawDeathRay(p, alpha, path);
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
    for (const strike of strikes) drawRayStrike(strike, alpha);
    for (const beam of beams) if (beam.guards) drawGuardContacts(beam, time);
    for (let i = impacts.length - 1; i >= 0; i--) drawRayImpact(impacts[i], time);
    if ((mode === 3 || mouseVsLaika) && tanks[mouseTankId]?.alive && !panel.open) drawMouseGuide(tanks[mouseTankId], alpha);
    ctx.restore();
    return { x, y };
  }
  const pinkParts = new Map();
  // Copia el retrato una vez. Los p?xeles de color (ojos y accesorios) se conservan.
  function pinkPortrait(original) {
    if (pinkParts.has(original)) return pinkParts.get(original);
    const copy = document.createElement('canvas');
    copy.width = original.width;
    copy.height = original.height;
    const g = copy.getContext('2d');
    g.drawImage(original, 0, 0);
    const pixels = g.getImageData(0, 0, copy.width, copy.height);
    const data = pixels.data;
    for (let i = 0; i < data.length; i += 4) {
      const [red, green, blue] = [data[i], data[i + 1], data[i + 2]];
      if (!data[i + 3] || red < 9 || red > 165 || Math.max(red, green, blue) - Math.min(red, green, blue) > 12) continue;
      data[i] = 148 + red * 0.6;
      data[i + 1] = 54 + green * 0.75;
      data[i + 2] = 96 + blue * 0.75;
    }
    g.putImageData(pixels, 0, 0);
    pinkParts.set(original, copy);
    return copy;
  }
  function icon(x, y, t, mirror, scale = 1, g = ctx) {
    g.save();
    g.translate(x, y);
    g.scale(mirror ? -scale : scale, scale);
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
  function drawPortrait(tank, x) {
    const pose = tank.portrait;
    const bob = Math.sin(pose?.phase ?? simulationStep / 10);
    const tilt = Math.sin(pose?.rotation ?? 0);
    const part = (image) => (isBabyLaika(tank) ? pinkPortrait(image) : image);
    ctx.save();
    ctx.translate(x + 25, 362);
    ctx.scale(-55 / images.dog.width, 103 / images.dog.height);
    // Recorta la cabeza fija por la unión del cuello. La torreta tapa la base.
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 99);
    ctx.lineTo(49, 99);
    ctx.lineTo(80, 119);
    ctx.lineTo(88, 130);
    ctx.lineTo(112, 145);
    ctx.lineTo(112, 205);
    ctx.lineTo(0, 205);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(part(images.dog), 0, 0);
    ctx.restore();
    // La abertura del torso queda fija mientras se mueven las piezas dentro.
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(49, 116);
    ctx.lineTo(65, 116);
    ctx.lineTo(75, 143);
    ctx.lineTo(65, 160);
    ctx.lineTo(40, 174);
    ctx.lineTo(38, 153);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = '#171415';
    ctx.fillRect(38, 116, 37, 58);
    ctx.translate(56, 139 + 2.5 * bob);
    ctx.rotate(tilt * 3 * RADIANS_PER_DEGREE);
    ctx.drawImage(part(images.dog), -56, -139);
    ctx.restore();

    ctx.translate(55, 107 + 2 * bob);
    ctx.rotate(tilt * 10 * RADIANS_PER_DEGREE);
    ctx.translate(-31, -105);
    const date = new Date();
    const month = date.getMonth();
    const day = date.getDate();
    const christmas = (month === 11 && day >= 20) || (month === 0 && day === 1);
    const face = (pose?.face ?? 'idle') + (christmas ? 'Christmas' : '');
    const head = part(images[face]);
    const outline = tinted(face, '#0b0b0b');
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      ctx.drawImage(outline, 4 * Math.cos(angle), 4 * Math.sin(angle));
    }
    ctx.drawImage(head, 0, 0);
    if (pose?.blink) {
      ctx.fillStyle = '#070707';
      ctx.beginPath();
      ctx.ellipse(50, 69, 7, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawHud() {
    const positions = tanks.length === 4 ? [80, 260, 440, 625] : tanks.length === 3 ? [123, 356, 589] : [185, 524];
    const laika = tanks.find((tank) => tank.ai);
    const portraitX = laika ? positions[laika.id] : undefined;
    if (laika) drawPortrait(laika, portraitX);
    const key = mode + ':' + scores.join(',') + ':' + document.fonts.check('18px Euro') + ':' + darkBoardSetting.checked;
    if (hudCache?.key !== key) {
      const layer = document.createElement('canvas');
      const scale = canvas.width / CANVAS_WIDTH;
      const top = 320;
      layer.width = canvas.width;
      layer.height = Math.ceil((CANVAS_HEIGHT - top) * scale);
      const g = layer.getContext('2d');
      g.setTransform(scale, 0, 0, scale, 0, -top * scale);
      for (const t of tanks) {
        const x = positions[t.id],
          mirror = t.id === tanks.length - 1;
        icon(x, 449, t, mirror, 1, g);
        g.fillStyle = darkBoardSetting.checked ? '#e1e1e1' : '#555';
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
    return portraitX;
  }

  function getDarkStage() {
    if (darkStage) return darkStage;
    darkStage = document.createElement('canvas');
    darkStage.width = images.stage.width;
    darkStage.height = images.stage.height;
    const layer = darkStage.getContext('2d');
    layer.drawImage(images.stage, 0, 0);
    // Conserva los iconos impresos en el fondo, con contraste sobre el nuevo gris.
    const pixels = layer.getImageData(0, 0, darkStage.width, darkStage.height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const gray = Math.max(67, 65 + (255 - pixels.data[i]) * 0.62);
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = gray;
    }
    layer.putImageData(pixels, 0, 0);
    return darkStage;
  }

  let eliminationScene;
  function drawElimination(age, stepMs) {
    const width = CANVAS_WIDTH,
      height = CANVAS_HEIGHT;
    const x = width / 2,
      y = height / 2;
    const wash = clamp((age + 1) / 13, 0, 1);
    const elapsed = age * stepMs;
    const entrance = clamp((elapsed - 2000 + stepMs) / 400, 0, 1);
    const showTitle = elapsed >= 2000;
    const reveal = 1 - (1 - entrance) ** 3;
    ctx.save();

    if (elapsed < 3200) {
      eliminationScene ??= document.createElement('canvas');
      if (eliminationScene.width !== canvas.width || eliminationScene.height !== canvas.height) {
        eliminationScene.width = canvas.width;
        eliminationScene.height = canvas.height;
      }
      const scene = eliminationScene.getContext('2d');
      scene.clearRect(0, 0, canvas.width, canvas.height);
      scene.drawImage(canvas, 0, 0);

      const settle = Math.sin(Math.PI * clamp(elapsed / 3200, 0, 1));
      const drift = Math.sin(elapsed / 360) * 9 * settle;
      const zoom = 1 + 0.1 * settle;
      const strip = 4;
      ctx.save();
      ctx.translate(x + drift, y - 8 * settle);
      ctx.rotate(0.045 * Math.sin(elapsed / 700) * settle);
      ctx.scale(zoom, zoom);
      ctx.translate(-x, -y);
      for (let row = 0; row < height; row += strip) {
        const offset = Math.sin(row / 29 - elapsed / 95) * (6 * settle);
        const sourceY = Math.round((row * canvas.height) / height);
        const sourceEnd = Math.round((Math.min(row + strip, height) * canvas.height) / height);
        if (sourceEnd > sourceY) {
          ctx.drawImage(eliminationScene, 0, sourceY, canvas.width, sourceEnd - sourceY, offset, row, width, Math.min(strip + 0.4, height - row));
        }
      }
      ctx.restore();
    }

    ctx.globalCompositeOperation = 'saturation';
    ctx.globalAlpha = wash;
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    const vignette = ctx.createRadialGradient(x, y, 65, x, y, width * 0.55);
    vignette.addColorStop(0, 'rgba(8, 5, 9, ' + wash * 0.14 + ')');
    vignette.addColorStop(1, 'rgba(8, 5, 9, ' + wash * 0.76 + ')');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
    if (age < 6) {
      ctx.fillStyle = 'rgba(255, 224, 216, ' + 0.34 * (1 - age / 6) ** 2 + ')';
      ctx.fillRect(0, 0, width, height);
    }

    if (showTitle) {
      const halfHeight = 43 * reveal;
      const band = ctx.createLinearGradient(0, y - halfHeight, 0, y + halfHeight);
      band.addColorStop(0, 'rgba(12, 7, 10, 0)');
      band.addColorStop(0.26, 'rgba(12, 7, 10, .87)');
      band.addColorStop(0.74, 'rgba(12, 7, 10, .87)');
      band.addColorStop(1, 'rgba(12, 7, 10, 0)');
      ctx.globalAlpha = reveal;
      ctx.fillStyle = band;
      ctx.fillRect(0, y - halfHeight, width, halfHeight * 2);

      ctx.translate(x, y + 8 * (1 - reveal));
      const scale = 1.16 - 0.16 * reveal;
      ctx.scale(scale, scale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 40px Arial, sans-serif';
      ctx.shadowColor = '#120407';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#f4767e';
      ctx.fillText('TODOS ELIMINADOS', 0, 0);
    }
    ctx.restore();
  }

  function render(alpha = 1) {
    const state = getState();
    ({ maze, tanks, bullets, mines, beams, crates, particles, scores, mode, mouseVsLaika, mouseTankId, simulationStep, shake, displayPoses, readyCheck } = state);
    const dark = mode && darkBoardSetting.checked;
    ctx.fillStyle = dark ? '#434343' : 'white';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.drawImage(dark ? getDarkStage() : images.stage, 0, mode || readyCheck ? -6 : -70);
    if (!mode) {
      ctx.save();
      ctx.drawImage(images[285], 198, 16);
      ctx.drawImage(images[287], 58, 175);
      // El tanque del menú tiene proporciones y un borde propios.
      for (const [id, x, y, width, height] of [['gun', 267, 13, 238, 188], ['tracks', 227, 121, 275, 92]]) {
        const outline = tinted(id, '#0b0b0b');
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          ctx.drawImage(outline, x + dx, y + dy, width, height);
        }
        ctx.drawImage(images[id], x, y, width, height);
      }
      // Aclarar el dibujo ya compuesto evita que los contornos superpuestos
      // del tanque oscurezcan las indicaciones del jugador central.
      if (readyCheck) {
        ctx.fillStyle = 'rgba(255,255,255,.79)';
        ctx.fillRect(0, 0, CANVAS_WIDTH, 330);
      }
      ctx.restore();
      return;
    }
    const origin = drawBoard(alpha, state.screenShake, state.rayStrikes, state.debugHull);
    const portraitX = drawHud();
    const overlapsPortrait = portraitX != null && origin.y + maze.b >= 345 && origin.x < portraitX + 43 && origin.x + maze.w > portraitX - 43;
    if (state.debugHull || overlapsPortrait) {
      ctx.save();
      if (!state.debugHull) {
        // En partida normal solo muestra los contornos en la zona del retrato y el gorro.
        ctx.beginPath();
        ctx.rect(portraitX - 43, 345, 86, 121);
        ctx.clip();
      }
      ctx.translate(origin.x, origin.y);
      drawHitboxes(alpha, state.tankHull);
      ctx.restore();
    }
    if (state.eventAudioEnabled && tanks.length && tanks.every((tank) => !tank.alive)) {
      // Las grabaciones anteriores no guardaban el paso de la última baja.
      const age = state.eliminationStep == null ? Math.ceil(3400 / state.simulationStepMs) : simulationStep - state.eliminationStep;
      drawElimination(age, state.simulationStepMs);
    }
    if ((mode === 3 || mouseVsLaika) && tanks[mouseTankId]?.alive && mouse.active && !panel.open) {
      const { x, y } = mouse;
      ctx.strokeStyle = dark ? '#f0f0f0' : '#444';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - 7, y);
      ctx.lineTo(x + 7, y);
      ctx.moveTo(x, y - 7);
      ctx.lineTo(x, y + 7);
      ctx.stroke();
    }
  }

  new ResizeObserver(resize).observe(canvas);
  resize();
  return { render, resize, spriteAngle, tinted, invalidateHud };
}
