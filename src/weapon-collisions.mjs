import { clamp, directionFromAngle, RADIANS_PER_DEGREE } from './geometry.mjs';

import { updateRayFront } from './ray-display.mjs';

// Distancias en píxeles con celdas de 50. Cada paso de 40 ms incluye siete
// avances de proyectiles y 70 del láser, repartidos en el mismo reloj.
const SUBSTEPS = 7;
export const RADII = { bullet: 2, gatling: 1.4, fragment: 1, frag: 3, mine: 4, remote: 3, homing: 3 };
export const DEATH_RAY_RADIUS = 2.5;
const EPS = 1e-7;
const HEAD_ON = -Math.cos(15 * RADIANS_PER_DEGREE);

function pointAt(a, b, fraction) {
  return { x: a.x + (b.x - a.x) * fraction, y: a.y + (b.y - a.y) * fraction };
}

// Primer contacto de dos discos en movimiento relativo, incluido el cruce
// entre muestras. Los discos que se están separando no rebotan otra vez.
export function impactTime(a, b, radius) {
  const x = a.x - b.x,
    y = a.y - b.y;
  const vx = a.p.x - b.p.x - x,
    vy = a.p.y - b.p.y - y;
  const approach = x * vx + y * vy;
  const gap = x * x + y * y - radius * radius;
  if (gap <= EPS) return approach < 0 || (gap < -EPS && approach === 0) ? 0 : null;
  if (approach >= 0) return null;
  const speed2 = vx * vx + vy * vy;
  const discriminant = approach * approach - speed2 * gap;
  if (discriminant < 0) return null;
  const time = gap / (-approach + Math.sqrt(discriminant));
  return time <= 1 ? time : null;
}

// La IA y el simulador comparten el mismo límite para anular dos balas.
export function headOn(angleA, angleB) {
  const a = directionFromAngle(angleA),
    b = directionFromAngle(angleB);
  return a.x * b.x + a.y * b.y <= HEAD_ON;
}

// Impulso elástico de masas iguales. Se intercambia la velocidad normal al
// contacto y se conserva la tangencial. En el choque frontal se anulan.
export function scatter(a, b) {
  if (headOn(a.angle, b.angle)) return false;
  const u = directionFromAngle(a.angle),
    v = directionFromAngle(b.angle);
  const distance = Math.hypot(b.x - a.x, b.y - a.y);
  if (distance < EPS) return false;
  const nx = (b.x - a.x) / distance,
    ny = (b.y - a.y) / distance;
  const impulse = (a.speed * u.x - b.speed * v.x) * nx + (a.speed * u.y - b.speed * v.y) * ny;
  if (impulse <= EPS) return true;
  function setVelocity(p, x, y) {
    p.angle = Math.atan2(x, -y) / RADIANS_PER_DEGREE;
    p.speed = Math.hypot(x, y);
  }
  setVelocity(a, a.speed * u.x - impulse * nx, a.speed * u.y - impulse * ny);
  setVelocity(b, b.speed * v.x + impulse * nx, b.speed * v.y + impulse * ny);
  return true;
}

// Intersección de dos segmentos. Para rayos enfrentados sobre la misma
// recta se elige el punto de encuentro equidistante de los dos emisores.
function crossing(a, b, c, d, distanceA, distanceB) {
  const ux = b.x - a.x,
    uy = b.y - a.y;
  const vx = d.x - c.x,
    vy = d.y - c.y;
  const x = c.x - a.x,
    y = c.y - a.y;
  const det = ux * vy - uy * vx;
  if (Math.abs(det) > EPS) {
    const t = (x * vy - y * vx) / det,
      s = (x * uy - y * ux) / det;
    if (t < -EPS || t > 1 + EPS || s < -EPS || s > 1 + EPS) return null;
    return pointAt(a, b, clamp(t, 0, 1));
  }
  const len = Math.hypot(ux, uy);
  if (len < EPS || Math.abs(x * uy - y * ux) > EPS) return null;
  const start = (x * ux + y * uy) / len;
  const end = start + (vx * ux + vy * uy) / len;
  const low = Math.max(0, Math.min(start, end)),
    high = Math.min(len, Math.max(start, end));
  if (low > high + EPS) return null;
  const meeting = end < start ? (distanceB + start - distanceA) / 2 : low;
  return pointAt(a, b, clamp(meeting, low, high) / len);
}

function projection(point, segment) {
  const dx = segment.b.x - segment.a.x,
    dy = segment.b.y - segment.a.y;
  return clamp(((point.x - segment.a.x) * dx + (point.y - segment.a.y) * dy) / (segment.length ** 2 || 1), 0, 1);
}

// Las proyecciones detectan el roce entre segmentos separados. El avance
// simultáneo sitúa el encuentro de dos haces paralelos entre los emisores.
function contourContact(a, b, reach) {
  let best;
  function consider(ta, tb) {
    const tipA = pointAt(a.a, a.b, ta),
      tipB = pointAt(b.a, b.b, tb);
    if ((tipA.x - tipB.x) ** 2 + (tipA.y - tipB.y) ** 2 > reach ** 2 + EPS) return;
    const da = a.distance + ta * a.length,
      db = b.distance + tb * b.length;
    const order = Math.max(da, db);
    if (!best || order < best.order - EPS || (Math.abs(order - best.order) <= EPS && Math.abs(da - db) < Math.abs(best.da - best.db))) {
      best = { da, db, tipA, tipB, point: pointAt(tipA, tipB, 0.5), order };
    }
  }

  consider(0, projection(a.a, b));
  consider(1, projection(a.b, b));
  consider(projection(b.a, a), 0);
  consider(projection(b.b, a), 1);

  const start = Math.max(a.distance, b.distance);
  const end = Math.min(a.distance + a.length, b.distance + b.length);
  if (start <= end && a.length > EPS && b.length > EPS) {
    const fraction = (segment, distance) => (distance - segment.distance) / segment.length;
    const beginA = pointAt(a.a, a.b, fraction(a, start));
    const beginB = pointAt(b.a, b.b, fraction(b, start));
    const endA = pointAt(a.a, a.b, fraction(a, end));
    const endB = pointAt(b.a, b.b, fraction(b, end));
    const gap2 = (beginA.x - beginB.x) ** 2 + (beginA.y - beginB.y) ** 2;
    const time = gap2 <= reach ** 2 + EPS ? 0 : impactTime({ ...beginA, p: endA }, { ...beginB, p: endB }, reach);
    if (time !== null) {
      const distance = start + (end - start) * time;
      consider(fraction(a, distance), fraction(b, distance));
    }
  }
  return best;
}

function raySegments(ray) {
  let distance = 0;
  const segments = [];
  for (let i = 1; i < ray.path.length; i++) {
    const a = ray.path[i - 1],
      b = ray.path[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    segments.push({ a, b, distance, length, i });
    distance += length;
  }
  return segments;
}

// Cuando los ejes se cruzan, usa su intersección. Para un roce se conserva
// el punto intermedio entre las dos puntas que realmente se tocan.
function rayContacts(segments, reach, resolved) {
  const contacts = [];
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      const key = i * segments.length + j;
      if (resolved.has(key)) continue;
      let opposed, contour;
      const crosses = [];
      for (const a of segments[i])
        for (const b of segments[j]) {
          if (
            Math.max(a.a.x, a.b.x) + reach < Math.min(b.a.x, b.b.x) ||
            Math.max(b.a.x, b.b.x) + reach < Math.min(a.a.x, a.b.x) ||
            Math.max(a.a.y, a.b.y) + reach < Math.min(b.a.y, b.b.y) ||
            Math.max(b.a.y, b.b.y) + reach < Math.min(a.a.y, a.b.y)
          )
            continue;
          const point = crossing(a.a, a.b, b.a, b.b, a.distance, b.distance);
          if (!point) {
            const contact = contourContact(a, b, reach);
            if (
              contact &&
              (!contour ||
                contact.order < contour.order - EPS ||
                (Math.abs(contact.order - contour.order) <= EPS && Math.abs(contact.da - contact.db) < Math.abs(contour.da - contour.db)))
            ) {
              contour = { i, j, a, b, ...contact };
            }
            continue;
          }
          const da = a.distance + Math.hypot(point.x - a.a.x, point.y - a.a.y);
          const db = b.distance + Math.hypot(point.x - b.a.x, point.y - b.a.y);
          const hit = { i, j, a, b, da, db, point, order: Math.max(da, db) };
          // Un solapamiento recto puede ocupar muchos segmentos consecutivos.
          const cross = (a.b.x - a.a.x) * (b.b.y - b.a.y) - (a.b.y - a.a.y) * (b.b.x - b.a.x);
          if (Math.abs(cross) > EPS) crosses.push(hit);
          else if (!opposed || hit.order < opposed.order) opposed = hit;
        }
      if (opposed) crosses.push(opposed);
      if (crosses.length) contacts.push(...crosses);
      else if (contour) contacts.push(contour);
    }
  }
  return contacts.sort((a, b) => a.order - b.order);
}

// Conserva el trazado completo para recuperar la parte bloqueada al expirar
// un rival. Cada choque modifica los tramos que puede tocar un tercer haz.
export function clashRays(rays, scale = 1, previous) {
  const reach = 2 * DEATH_RAY_RADIUS * scale;
  for (const ray of rays) {
    ray.fullPath ??= ray.path;
    ray.path = ray.fullPath;
    ray.clash = undefined;
  }
  if (rays.length < 2) return;
  const anchored = new Set();
  const resolved = new Set();
  while (true) {
    const contacts = rayContacts(rays.map(raySegments), reach, resolved);
    if (!contacts.length) break;
    const nearest = rays.map(() => Infinity);
    for (const hit of contacts) {
      nearest[hit.i] = Math.min(nearest[hit.i], hit.da);
      nearest[hit.j] = Math.min(nearest[hit.j], hit.db);
    }
    // Prioriza los encuentros que son el primer obstáculo de ambos haces.
    // Dos emisores que ya compartían un choque lo sostienen mientras sigan
    // tocándose. Un tercero puede descargar en un costado de ese tramo.
    const established =
      previous &&
      contacts.find((hit) =>
        [hit.i, hit.j].every((index) => {
          const old = previous.get(rays[index])?.clash;
          return old && Math.hypot(old.x - hit.point.x, old.y - hit.point.y) <= EPS;
        }),
      );
    const {
      i,
      j,
      a,
      b,
      point,
      tipA = point,
      tipB = point,
    } = established ?? contacts.find((hit) => hit.da <= nearest[hit.i] + EPS && hit.db <= nearest[hit.j] + EPS) ?? contacts[0];
    resolved.add(i * rays.length + j);
    for (const [index, segment, tip] of [
      [i, a, tipA],
      [j, b, tipB],
    ]) {
      if (anchored.has(index)) continue;
      anchored.add(index);
      const ray = rays[index];
      ray.path = [...ray.path.slice(0, segment.i), tip];
      ray.clash = point;
    }
  }
}

// Distancia a cada tramo del haz, incluidos los extremos. El láser avanza
// como máximo un píxel de referencia entre consultas.
export function touchesPath(point, path, radius) {
  const limit = radius * radius;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    if (point.x < Math.min(a.x, b.x) - radius || point.x > Math.max(a.x, b.x) + radius || point.y < Math.min(a.y, b.y) - radius || point.y > Math.max(a.y, b.y) + radius) continue;
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const x = point.x - a.x,
      y = point.y - a.y;
    const t = clamp((x * dx + y * dy) / (dx * dx + dy * dy || 1), 0, 1);
    if ((x - t * dx) ** 2 + (y - t * dy) ** 2 <= limit) return true;
  }
  return false;
}

// Esta fase solo se ejecuta con la opción activada. Los fragmentos nacidos
// durante el paso entran en la simulación en el siguiente, como en el modo clásico.
export function advanceWeapons(state, actions) {
  const { bullets, mines, beams } = state;
  const {
    worldScale,
    deathRay,
    prepareProjectile,
    finishProjectile,
    moveFragment,
    advanceProjectile,
    steerHoming,
    finishMine,
    prepareBeam,
    damageRay,
    laserTarget,
    destroy,
    equip,
    spawnFragments,
    sound,
    puff,
    pointOnWall,
  } = actions;
  const scale = worldScale();
  const shots = bullets.slice();
  const intercepted = new Set();
  const rays = [],
    lasers = [];

  function release(p) {
    if (p.owner.missile === p || p.owner.bomb === p || p.owner.beam === p) equip(p.owner, 'bullet');
  }

  // Una intercepción por rayo de muerte consume también la carga explosiva.
  function intercept(p, vaporize = false) {
    p.life = 0;
    intercepted.add(p);
    release(p);
    if (vaporize) return;
    if (p.kind === 'frag' || (p.kind === 'mine' && p.age >= 20)) {
      sound(p.kind === 'mine' ? 'mineDetonate' : 'fragbomb');
      spawnFragments(p);
    } else if (p.kind === 'homing' || p.kind === 'remote') {
      sound('explode2');
      puff(p, 6, 2, 4, 18);
    }
  }

  function flash(p) {
    puff(p, 3, 1.5, 1.6, 6, '#eea436');
  }

  const previous = new Map();
  for (const beam of beams) {
    if (beam.kind === 'deathRay')
      previous.set(beam, {
        age: beam.age,
        path: beam.path,
        clash: beam.clash,
        front: beam.front,
        guards: beam.guards,
      });
    if (!prepareBeam(beam)) {
      beam.life = 0;
      continue;
    }
    if (beam.kind === 'laser') lasers.push(beam);
    else if (beam.age >= deathRay.charge) rays.push(beam);
  }
  clashRays(rays, scale, previous);
  for (const ray of rays) updateRayFront(ray, previous.get(ray), deathRay.charge);
  const inRay = (point, radius) => rays.some((ray) => touchesPath(point, ray.path, radius + DEATH_RAY_RADIUS * scale));
  for (const laser of lasers) {
    if (rays.length && laser.path.some((point) => inRay(point, scale))) intercept(laser, true);
  }

  const bodies = [];
  for (const p of [...shots, ...mines]) {
    if (p.kind === 'bullet') p.launchSpeed ??= p.speed;
    if (p.kind === 'mine') p.age++;
    const seek = p.kind !== 'mine' && p.kind !== 'fragment' ? prepareProjectile(p) : null;
    if (p.life <= 0 || p.stuck) continue;
    const radius = RADII[p.kind] * scale;
    if (inRay(p, radius)) intercept(p, true);
    else bodies.push({ p, seek, radius, x: p.x, y: p.y });
  }

  function advanceBody(body, step) {
    const { p, seek } = body;
    body.x = p.x;
    body.y = p.y;
    if (p.kind === 'fragment') {
      if (moveFragment(p, 1 / SUBSTEPS)) p.stuck = true;
    } else if (p.kind !== 'mine' || p.age <= 20) {
      if (advanceProjectile(p, (p.speed * scale) / SUBSTEPS) && p.kind !== 'mine') {
        sound('bounce1', 0.28);
        puff(p, 2, 1, 1.3, 7, '#444');
      }
      // Conserva el número de correcciones del buscador por paso.
      if (seek && Math.floor(((step + 1) * p.steps) / SUBSTEPS) > Math.floor((step * p.steps) / SUBSTEPS)) steerHoming(p, seek);
    }
    body.left = Math.min(body.x, p.x) - body.radius;
    body.right = Math.max(body.x, p.x) + body.radius;
  }

  // Barrido por el eje X para evitar comparar todas las esquirlas del mapa.
  function collideBodies() {
    bodies.sort((a, b) => a.left - b.left);
    const contacts = [];
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      if (!a.p.life || a.p.stuck) continue;
      for (let j = i + 1; j < bodies.length && bodies[j].left <= a.right; j++) {
        const b = bodies[j];
        if (!b.p.life || b.p.stuck || (a.p.burst && a.p.burst === b.p.burst)) continue;
        const time = impactTime(a, b, a.radius + b.radius);
        if (time !== null) contacts.push({ a, b, time });
      }
    }
    contacts.sort((a, b) => a.time - b.time);
    const deflected = new Set();
    for (const { a, b, time } of contacts) {
      const p = a.p,
        q = b.p;
      if (!p.life || !q.life || deflected.has(p) || deflected.has(q)) continue;
      const first = pointAt(a, p, time),
        second = pointAt(b, q, time);
      const contact = pointAt(first, second, 0.5);
      if (pointOnWall(contact.x, contact.y)) continue;
      Object.assign(p, first);
      Object.assign(q, second);
      flash(contact);
      if (p.kind === 'bullet' && q.kind === 'bullet' && scatter(p, q)) {
        sound('bounce2', 0.3);
        for (const round of [p, q]) {
          if (round.speed + EPS < round.launchSpeed * 0.4) {
            //desaparece si conserva menos del 40 %, es decir, si perdió más del 60 % tras un choque entre balas con las colisiones avanzadas activadas.
            intercept(round);
            sound('poof', 0.35);
            continue;
          }
          deflected.add(round);
          advanceProjectile(round, (round.speed * scale * (1 - time)) / SUBSTEPS);
        }
      } else {
        // La IA confirma quién neutralizó el disparo antes de contraatacar.
        p.interceptedBy = q.owner;
        q.interceptedBy = p.owner;
        intercept(p);
        intercept(q);
      }
    }
  }

  function advanceLasers() {
    for (let i = 0; i < 10; i++) {
      for (const laser of lasers) {
        if (!laser.life || laser.retract) continue;
        advanceProjectile(laser, scale);
        laser.path.push({ x: laser.x, y: laser.y });
        if (inRay(laser, scale)) {
          intercept(laser, true);
          continue;
        }
        const other = lasers.find((l) => l !== laser && l.life && touchesPath(laser, l.path, 2 * scale));
        if (other) {
          flash(laser);
          intercept(laser);
          intercept(other);
          continue;
        }
        for (const { p, radius } of bodies) {
          if (p.life && !p.stuck && Math.hypot(p.x - laser.x, p.y - laser.y) <= radius + scale) {
            flash(p);
            intercept(p);
          }
        }
        const target = laserTarget(laser);
        if (target) {
          destroy(target, laser.owner);
          laser.retract = true;
          release(laser);
        }
      }
    }
  }

  for (let step = 0; step < SUBSTEPS; step++) {
    for (const body of bodies) {
      const { p, radius } = body;
      if (!p.life || p.stuck) continue;
      advanceBody(body, step);
      if (inRay(p, radius)) intercept(p, true);
      else if (lasers.some((l) => l.life && touchesPath(p, l.path, radius + scale))) {
        flash(p);
        intercept(p);
      }
    }
    collideBodies();
    if (lasers.length) advanceLasers();
  }

  for (const p of shots) {
    if (!intercepted.has(p)) finishProjectile(p);
  }
  for (const mine of mines) if (mine.life && !finishMine(mine)) mine.life = 0;
  for (const laser of lasers) {
    if (laser.life && laser.age >= 8 && !laser.retract) {
      laser.retract = true;
      release(laser);
    }
  }
  for (const ray of rays) damageRay(ray, true, previous.get(ray));
}
