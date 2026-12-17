// Coordenadas del lienzo. Arriba es 0°, derecha es 90° y el eje Y crece hacia abajo.
export const RADIANS_PER_DEGREE = Math.PI / 180;

export function clamp(value, min, max) {
  return Math.max(min, Math.min(value, max));
}

export function normalizeAngle(angle) {
  return (((angle % 360) + 540) % 360) - 180;
}

export function distanceBetween(from, to) {
  return Math.hypot(from.x - to.x, from.y - to.y);
}

export function angleTo(from, to) {
  return Math.atan2(to.x - from.x, from.y - to.y) / RADIANS_PER_DEGREE;
}

export function directionFromAngle(angle) {
  const radians = angle * RADIANS_PER_DEGREE;
  return { x: Math.sin(radians), y: -Math.cos(radians) };
}
