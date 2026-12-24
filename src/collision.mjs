export const CONTACT_EPSILON = 1e-6;

// Las franjas superpuestas conservan el orden de los muros para resolver empates
// igual que al recorrer la lista completa. Se recalculan al generar cada mapa.
export function indexWalls(walls, scale, boardHeight) {
  const bandHeight = scale / 2;
  const padding = scale / 2;
  const count = Math.max(1, Math.ceil(boardHeight / bandHeight));
  const bands = Array.from({ length: count }, (_, row) => {
    const top = row * bandHeight - padding;
    const bottom = (row + 1) * bandHeight + padding;
    return walls.filter(([, y, , height]) => y + height >= top && y <= bottom);
  });
  return { walls, bandHeight, padding, bands };
}

export function wallsNear(index, top, bottom) {
  const { walls, bands, bandHeight, padding } = index;
  const row = Math.floor((top + bottom) / (2 * bandHeight));
  if (!bands[row] || top < row * bandHeight - padding ||
      bottom > (row + 1) * bandHeight + padding) return walls;
  return bands[row];
}

// Busca el eje con menor solapamiento. El chasis y el cañón se prueban por separado.
export function findWallContact(wallIndex, x, y, hull, accepts = null) {
  let contact = null;
  let topOffset = Infinity;
  let bottomOffset = -Infinity;
  for (const part of hull) {
    topOffset = Math.min(topOffset, part.top);
    bottomOffset = Math.max(bottomOffset, part.bottom);
  }
  for (const bounds of wallsNear(wallIndex, y + topOffset, y + bottomOffset)) {
    const [left, top, width, height] = bounds;
    for (const part of hull) {
      if (x + part.right <= left || x + part.left >= left + width || y + part.bottom <= top || y + part.top >= top + height) continue;
      const dx = left + width / 2 - x;
      const dy = top + height / 2 - y;
      let nearest = null;
      for (const axis of part.axes) {
        const projection = dx * axis.x + dy * axis.y;
        const radius = (width * Math.abs(axis.x) + height * Math.abs(axis.y)) / 2;
        const along = projection + radius - axis.min;
        const against = axis.max - projection + radius;
        const depth = Math.min(along, against);
        if (depth <= CONTACT_EPSILON) {
          nearest = null;
          break;
        }
        if (!nearest || depth < nearest.depth) {
          const sign = along < against ? 1 : -1;
          nearest = { x: axis.x * sign, y: axis.y * sign, depth, bounds, part };
        }
      }
      if (nearest && (!accepts || accepts(nearest)) && (!contact || nearest.depth > contact.depth)) contact = nearest;
    }
  }
  return contact;
}

// Las piezas convexas se tocan si no existe un eje que las separe.
export function hullPartsTouch(a, b, dx, dy) {
  function separated(part, other, offsetX, offsetY) {
    for (const axis of part.axes) {
      const offset = offsetX * axis.x + offsetY * axis.y;
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < other.xs.length; i++) {
        const projection = other.xs[i] * axis.x + other.ys[i] * axis.y + offset;
        min = Math.min(min, projection);
        max = Math.max(max, projection);
      }
      if (min > axis.max + CONTACT_EPSILON || max < axis.min - CONTACT_EPSILON) return true;
    }
    return false;
  }
  return !separated(a, b, dx, dy) && !separated(b, a, -dx, -dy);
}

// Intersección entre un segmento y los rectángulos del mapa. Devuelve una
// fracción de 0 a 1 o null si el fragmento puede completar el paso.
export function firstWallImpact(wallIndex, origin, dx, dy, radius) {
  const { x, y } = origin;
  const leftEdge = Math.min(x, x + dx) - radius;
  const rightEdge = Math.max(x, x + dx) + radius;
  const topEdge = Math.min(y, y + dy) - radius;
  const bottomEdge = Math.max(y, y + dy) + radius;
  let first = 1;
  let contact = false;
  for (const [left, top, width, height] of wallsNear(wallIndex, topEdge, bottomEdge)) {
    const right = left + width;
    const bottom = top + height;
    if (right < leftEdge || left > rightEdge || bottom < topEdge || top > bottomEdge) continue;

    // Permite salir de una explosión que se originó dentro del margen del sprite.
    const startsNear = x > left - radius && x < right + radius && y > top - radius && y < bottom + radius;
    const margin = startsNear ? 0 : radius;
    const horizontal = segmentInterval(x, dx, left - margin, right + margin);
    const vertical = segmentInterval(y, dy, top - margin, bottom + margin);
    if (!horizontal || !vertical) continue;
    const enter = Math.max(0, horizontal[0], vertical[0]);
    const exit = Math.min(first, horizontal[1], vertical[1]);
    if (enter <= exit && exit > 0) {
      first = enter;
      contact = true;
    }
  }
  return contact ? first : null;
}

function segmentInterval(start, delta, min, max) {
  if (Math.abs(delta) < 1e-9) return start >= min && start <= max ? [-Infinity, Infinity] : null;
  const first = (min - start) / delta;
  const last = (max - start) / delta;
  return [Math.min(first, last), Math.max(first, last)];
}
