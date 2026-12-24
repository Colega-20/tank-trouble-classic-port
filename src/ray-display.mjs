import { clamp, distanceBetween } from './geometry.mjs';

// Longitud sobre la curva para que el avance sea continuo entre muestras del haz.
function lengthOf(path) {
  let distance = 0;
  for (let i = 1; i < path.length; i++) distance += distanceBetween(path[i - 1], path[i]);
  return distance;
}

function prefix(path, length) {
  const result = [path[0]];
  for (let i = 1; i < path.length && length > 0; i++) {
    const a = path[i - 1], b = path[i];
    const segment = distanceBetween(a, b);
    if (length < segment) {
      const part = length / segment;
      result.push({ x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part });
      break;
    }
    result.push(b);
    length -= segment;
  }
  return result;
}

function animatedPath(ray, alpha) {
  const motion = ray.front;
  if (!motion) return ray.path;
  const t = clamp((ray.age - motion.age + alpha) / 2, 0, 1);
  if (t === 1) return ray.path;
  const ease = t * t * (3 - 2 * t);
  return prefix(motion.track ?? ray.path, motion.from + (motion.to - motion.from) * ease);
}

export function visibleRayPaths(ray, alpha) {
  const path = animatedPath(ray, alpha);
  if (!ray.guards?.length) return [path];
  const paths = [];
  let start = 0;
  for (const guard of ray.guards) {
    if (guard.entry >= path.length) break;
    if (start <= guard.entry) paths.push(path.slice(start, guard.entry + 1));
    if (!guard.showAfter) return paths;
    start = Math.max(start, guard.exit);
  }
  if (start < path.length) paths.push(path.slice(start));
  return paths;
}

// El estado anterior conserva la punta visible incluso si cambia el encuentro
// mientras todavía estaba avanzando. La física sigue usando ray.path.
export function updateRayFront(ray, previous, charge) {
  if (!ray.clash) {
    ray.front = undefined;
    return;
  }
  if (previous.clash && distanceBetween(previous.clash, ray.clash) < 0.001) {
    if (ray.front && ray.age - ray.front.age >= 2) ray.front = undefined;
    return;
  }
  const fromPath = previous.age < charge ? [ray.path[0]] : visibleRayPaths(previous, 1)[0];
  const from = fromPath ? lengthOf(fromPath) : 0;
  const to = lengthOf(ray.path);
  ray.front = { age: ray.age, from, to, track: from > to ? fromPath : undefined };
}
