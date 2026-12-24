import { angleTo, distanceBetween, normalizeAngle, clamp } from './geometry.mjs';

// Reacciona cada 8 pasos y deja una pausa entre disparos para practicar.
export function babyInput(tank, tanks, tick, { cell, center, findPath, pointOnWall, worldScale }, crates = []) {
  const state = (tank.practice ??= { nextLook: 25, nextShot: 64 });
  if (tick >= state.nextLook) {
    state.nextLook = tick + 8;
    const rivals = tanks.filter((other) => other.alive && !other.ai);
    const rival = rivals.sort((a, b) => distanceBetween(tank, a) - distanceBetween(tank, b))[0];
    tank.focusId = rival?.id;
    if (!rival) {
      state.goal = null;
      return {};
    }
    const distance = distanceBetween(tank, rival);
    const samples = Math.ceil(distance / (2 * worldScale()));
    let clear = true;
    for (let i = 1; i <= samples; i++) {
      const k = i / samples;
      if (pointOnWall(tank.x + k * (rival.x - tank.x), tank.y + k * (rival.y - tank.y))) {
        clear = false;
        break;
      }
    }
    // Busca una caja cercana mientras el rival est? fuera de vista.
    const box = !clear && tank.weapon === 'bullet' && crates.find((c) => distanceBetween(tank, c) < 100 * worldScale());
    const destination = box || rival;
    const next = clear ? null : findPath(cell(tank), cell(destination))[1];
    state.goal = next ? center(next) : { x: destination.x, y: destination.y };

    state.advance = !clear || distance > 75 * worldScale();
    state.canFire = clear;
  }
  if (!state.goal) return {};
  const error = normalizeAngle(angleTo(tank, state.goal) - tank.angle);
  if (tank.weapon === 'remote' && tank.missile) return {};
  if (tank.bomb) return { fire: tank.bomb.age >= 22 && !tank.trigger };
  const fire = state.canFire && tick === state.nextLook - 8 && tick >= state.nextShot && Math.abs(error) < 10;
  if (fire) {
    state.nextShot = tick + 64;
    if (tank.weapon === 'gatling') state.burstUntil = tick + 16;
  }
  return { aim: tank.angle + clamp(error, -10, 10), forward: state.advance && Math.abs(error) < 30, fire: fire || (tank.weapon === 'gatling' && tick < state.burstUntil) };
}
