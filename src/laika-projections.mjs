import { distanceBetween, normalizeAngle, RADIANS_PER_DEGREE } from './geometry.mjs';

// Cada copia del tanque representa una alternativa. El observador solo guarda
// poses, nunca controles ni referencias a los objetos de la simulación.
export const PROJECTION_TICKS = 12;
const MAX_PATHS = 4;

function poseOf({ x, y, angle }) {
  return { x, y, angle };
}

export function createProjections() {
  const traces = new WeakMap();
  let origin, size, candidates;

  function begin(tank, scale) {
    origin = poseOf(tank);
    size = scale;
    candidates = [];
  }

  // El planificador de minas ramifica una pose varias veces, incluso en
  // pasos distintos. Cada rama comparte el prefijo hasta su primera maniobra.
  function fork(parent, child) {
    if (!candidates) return;
    const prefix = traces.get(parent);
    if (prefix) traces.set(child, { points: prefix.points.slice(), length: prefix.length, reverse: prefix.reverse });
  }

  function sample(ghost, boost = false) {
    if (!candidates) return;
    let trace = traces.get(ghost);
    if (!trace) {
      // Descarta ensayos iniciados en un puesto hipotético lejano.
      if (distanceBetween(ghost, origin) > size * 0.3) return;
      trace = { points: [origin], length: 0 };
      traces.set(ghost, trace);
    }
    const last = trace.points.at(-1);
    const shift = distanceBetween(last, ghost) / size;
    const turn = Math.abs(normalizeAngle(ghost.angle - last.angle));
    if (shift < 0.001 && turn < 0.1) return;
    if (!trace.listed) {
      trace.listed = true;
      trace.boost = boost;
      candidates.push(trace);
    }
    if (shift > 0.005 && trace.reverse === undefined) {
      const radians = ghost.angle * RADIANS_PER_DEGREE;
      trace.reverse = (ghost.x - last.x) * Math.sin(radians) - (ghost.y - last.y) * Math.cos(radians) < 0;
    }
    trace.length += shift + turn / 360;
    trace.points.push(poseOf(ghost));
  }

  // Elige recorridos distintos, evitando superponer decenas de giros casi
  // iguales. Una tanda conserva su origen mientras se anima hasta el final.
  function finish(tank, tick) {
    const previous = tank.projections;
    const active = previous && tick - previous.at < PROJECTION_TICKS;
    const paths = [];
    const newBoost = candidates.some(c => c.boost && c.length >= 0.16) && !previous?.paths.some(p => p.boost);
    if (!active || newBoost) {
      // Prioriza una muestra de cada tipo antes de completar con variantes.
      const distinct = new Map(), variants = [];
      for (const trace of candidates.sort((a, b) => b.length - a.length)) {
        if (trace.length < 0.16) break;
        const type = trace.boost ? 'boost' : trace.reverse ? 'back' : 'forward';
        if (distinct.has(type)) variants.push(trace);
        else distinct.set(type, trace);
      }
      for (const trace of [...distinct.values(), ...variants]) {
        const tip = trace.points.at(-1);
        if (paths.some(path => {
          const other = path.points.at(-1);
          return path.boost === trace.boost && distanceBetween(other, tip) < 0.42 * size &&
            Math.abs(normalizeAngle(tip.angle - other.angle)) < 40;
        })) continue;
        paths.push({ points: trace.points, boost: trace.boost, reverse: trace.reverse });
        if (paths.length === MAX_PATHS) break;
      }
    }
    candidates = null;
    if (paths.length) return { at: tick, frame: tank.wallFrame, paths };
    return active ? previous : undefined;
  }

  return { begin, fork, sample, finish };
}

// Interpola por el arco angular corto, también al cruzar los ±180 grados.
export function projectionPose(points, progress) {
  const index = progress * (points.length - 1);
  const i = Math.floor(index);
  const a = points[i], b = points[i + 1] ?? a;
  const fraction = index - i;
  return {
    x: a.x + (b.x - a.x) * fraction,
    y: a.y + (b.y - a.y) * fraction,
    angle: a.angle + normalizeAngle(b.angle - a.angle) * fraction,
  };
}
