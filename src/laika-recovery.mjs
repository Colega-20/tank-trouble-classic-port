import { angleTo, distanceBetween, normalizeAngle, directionFromAngle } from './geometry.mjs';

const key = c => c.x + ',' + c.y;
const steering = [
  { forward: true }, { forward: true, left: true }, { forward: true, right: true },
  { left: true }, { right: true }, { back: true }, { back: true, left: true }, { back: true, right: true },
];

// Conserva la memoria en el tanque para que caduque al cambiar de ronda.
export function createRecovery(world, physics, stepMs, tactics) {
  const { cell, center, findPath, moveTank, onMine, sound } = physics;
  const { routeTank, exposedTo, shieldsHull, lineOfSight, firingLane } = tactics;
  const ticks = ms => Math.ceil(ms / stepMs);

  // Ensaya giros, marcha atrás y pasos laterales en bloques de tres pasos.
  // Si pisa una mina, exige protección antes de que lleguen las esquirlas.
  function* maneuver(tank, path, rivals, precise = false, allowContact = false) {
    const size = world.maze.scale;
    const dense = world.mines.length >= 3;
    // En un campo denso, el centro de la segunda celda puede ser otra mina.
    // Busca una salida un poco más allá y deja espacio para girar al terminar.
    const exit = dense && path.slice(2, 4).find(c => !world.mines.some(m => key(cell(m)) === key(c)));
    const goal = center(exit || path[Math.min(2, path.length - 1)]);
    const stride = precise ? 2 : 3;
    const width = (tank.boost ? 16 : 10) * (precise ? 2 : 1);
    let candidates = [{ pose: tank, steps: [], released: 0 }];
    const seen = new Set();
    for (let depth = 0; depth * stride < 45; depth++) {
      const next = [];
      for (const candidate of candidates) {
        commands: for (const command of steering) {
          const pose = { ...candidate.pose };
          physics.projections?.fork(candidate.pose, pose);
          let { touched, released } = candidate;
          for (let i = 0; i < stride; i++) {
            moveTank(pose, command, true);
            if (rivals.some(r => exposedTo(pose, r))) continue commands;
            let contact = false;
            for (const mine of world.mines) {
              if (!onMine(mine, pose)) continue;
              if (!allowContact || mine.active || released || (touched && touched !== mine)) continue commands;
              touched = mine;
              contact = true;
            }
            if (touched && !contact) released++;
            if (released >= 6 && distanceBetween(touched, pose) <= (12 + 8.5 * (released - 5)) * size / 50 &&
                !shieldsHull(touched, pose)) continue commands;
          }
          const bucket = [Math.round(pose.x * 24 / size), Math.round(pose.y * 24 / size),
            Math.round(pose.angle / 15), touched ? world.mines.indexOf(touched) : -1, released].join(',');
          if (seen.has(bucket)) continue;
          seen.add(bucket);
          const steps = candidate.steps.concat(Array(stride).fill(command));
          const distance = distanceBetween(pose, goal) / size;
          if (distance < 0.36 && (!touched || (released && shieldsHull(touched, pose))) &&
              (!dense || !world.mines.some(m => distanceBetween(m, pose) < 0.46 * size))) return { steps, touched };
          const turn = Math.abs(normalizeAngle(angleTo(pose, goal) - pose.angle));
          next.push({ pose, steps, touched, released, score: distance + turn / 540 + (touched ? 0.6 : 0) });
        }
      }
      candidates = next.sort((a, b) => a.score - b.score).slice(0, width);
      if (!candidates.length) break;
      // Reparte la búsqueda entre pasos para que pueda interrumpirla el combate.
      if (precise || depth % 2 === 1) yield;
    }
  }

  // Valora una caja, un flanco, un tiro con rebote o una patrulla bajo cobertura.
  function explore(tank, enemy, rivals, state, blocked) {
    const size = world.maze.scale;
    const previous = world.displayPoses?.get(enemy);
    const predicted = { x: enemy.x, y: enemy.y };
    if (tank.boost && previous) {
      predicted.x += (enemy.x - previous.x) * 8;
      predicted.y += (enemy.y - previous.y) * 8;
    }
    const facing = directionFromAngle(enemy.angle);
    let best;
    for (const c of world.maze.reachable) {
      const pos = center(c);
      if (distanceBetween(tank, pos) < 0.65 * size || blocked.has(key(c)) || rivals.some(r => exposedTo(pos, r))) continue;
      const path = findPath(cell(tank), c, blocked);
      if (path.length < 2 || path.some(node => rivals.some(r => exposedTo(center(node), r)))) continue;
      const crate = tank.weapon === 'bullet' && world.crates.find(item =>
        item.imagesReady && key(cell(item)) === key(c) && tactics.acceptsCrate(tank, item));
      const sight = lineOfSight(pos.x, pos.y, predicted.x, predicted.y);
      const behind = (pos.x - predicted.x) * facing.x + (pos.y - predicted.y) * facing.y < 0;
      let score = 4 - Math.abs(path.length - 4) - distanceBetween(pos, predicted) / (5 * size);
      let label = 'Patrulla';
      if (crate) { score += 8; label = 'Buscar caja'; }
      else if (sight && behind) { score += tank.boost ? 6 : 3; label = tank.boost ? 'Emboscada' : 'Flanqueo'; }
      else if (!sight && tank.weapon === 'bullet' && path.length <= 4 &&
          firingLane({ ...tank, ...pos, angle: angleTo(center(path.at(-2)), pos) }, rivals, 'bullet')) {
        score += 5;
        label = 'Tiro de rebote';
      }
      if (state.visited.has(key(c))) score -= 8;
      score -= 5 * (state.failures.get(key(path[0]) + '>' + key(path[1])) ?? 0);
      if (!best || score > best.score) best = { pos, score, label, crate };
    }
    return best;
  }

  // Si todas las salidas tienen minas, una celda ocupada aún puede dejar
  // espacio junto al muro. Prueba la salida y las esquinas adyacentes por turnos.
  function escapePath(tank, goal, mines, attempt) {
    const here = cell(tank);
    const exits = [];
    for (const c of world.maze.reachable) {
      const distance = Math.abs(c.x - here.x) + Math.abs(c.y - here.y);
      if (!distance || mines.some(m => key(cell(m)) === key(c))) continue;
      const path = findPath(here, c);
      if (path.length < 2) continue;
      // La distancia en línea recta favorecía volver al fondo del callejón.
      const remaining = findPath(c, cell(goal));
      if (remaining.some(node => key(node) === key(here))) continue;
      exits.push({ path, cost: remaining.length });
    }
    exits.sort((a, b) => a.cost - b.cost);
    return exits.length ? exits[attempt % exits.length].path : findPath(here, cell(goal));
  }

  function update(tank, enemy, goal, rivals, waiting) {
    const now = world.simulationStep, size = world.maze.scale;
    const state = tank.recovery ??= {
      x: tank.x, y: tank.y, since: now, avoided: new Map(), visited: new Map(), failures: new Map(), last: now,
    };
    for (const memory of [state.avoided, state.visited]) {
      for (const [id, until] of memory) if (until <= now) memory.delete(id);
    }
    const danger = world.beams.length || world.bullets.some(p => distanceBetween(p, tank) < 4 * size) ||
      world.mines.some(m => m.active && distanceBetween(m, tank) < 3 * size) || rivals.some(r => exposedTo(tank, r));
    const busy = waiting || danger || tank.missile || tank.beam || tank.bomb || tank.brake || tank.spin ||
      tank.mineRun?.steps.length || tank.mineRetreat?.shot || world.roundEndTicks;
    if (busy || now - state.last > 1 || distanceBetween(tank, state) > 0.55 * size) {
      Object.assign(state, { x: tank.x, y: tank.y, since: now, attempts: 0 });
    }
    state.last = now;
    const elapsed = now - state.since;
    const mines = world.mines;
    // Recordar la entrada fallida mientras el campo siga igual.
    if (state.layout?.length !== mines.length || mines.some((m, i) => state.layout[i] !== m)) {
      state.layout = mines.slice();
      state.failures.clear();
      state.avoided.clear();
      state.search = null;
    }
    tank.recoveryInfo = {
      label: busy ? 'Maniobra táctica' : elapsed >= ticks(3000) ? 'Buscar salida' : 'Seguimiento', ms: elapsed * stepMs,
      mines: mines.length, globalMines: true, avoided: state.avoided.size, charges: tank.boost?.charges ?? 0,
    };
    if (busy) {
      state.target = state.search = null;
      return;
    }
    const here = cell(tank);
    const targetCrate = state.target?.crate;
    if (targetCrate && (!world.crates.includes(targetCrate) || !tactics.acceptsCrate(tank, targetCrate))) {
      state.target = null;
    }
    if (state.obstacle && !world.mines.includes(state.obstacle)) {
      state.avoided.delete(key(cell(state.obstacle)));
      state.obstacle = null;
    }
    const blocked = new Set([...state.avoided.keys(), ...world.mines.map(m => key(cell(m)))]);
    if (elapsed === ticks(600)) {
      tank.waypoint = null;
      tank.seekUntil = now + ticks(1400);
      tank.recoveryInfo.label = 'Recalcular ruta';
    }
    // Una mina en la celda de partida puede cortar la persecución y dejar
    // libre la salida opuesta. Comprueba el giro y la reversa antes de cruzar.
    if (elapsed === ticks(320) && !state.target && mines.some(m => key(cell(m)) === key(here))) {
      const exit = explore(tank, enemy, rivals, state, blocked);
      if (exit) {
        state.search = maneuver(tank, findPath(here, cell(exit.pos), blocked), rivals, true);
      }
    }
    if (elapsed === ticks(320) && mines.length && !state.target && !state.search &&
        (!world.advancedCollisions || tank.weapon === 'mine')) {
      const path = findPath(here, cell(goal));
      if (path.length > 1 && mines.some(m => key(cell(m)) === key(path[1]))) {
        state.search = maneuver(tank, path, rivals, true);
      }
    }
    if (elapsed === ticks(1200) && !state.target && !state.search) {
      const path = findPath(here, cell(goal));
      if (path.length > 1) state.search = maneuver(tank, path, rivals);
    }
    if (elapsed >= ticks(3000) && !state.target && !state.search && now >= (state.retry ?? 0)) {
      state.retry = now + ticks(1000);
      const choice = explore(tank, enemy, rivals, state, blocked);
      if (choice && mines.some(m => key(cell(m)) === key(here))) {
        state.search = maneuver(tank, findPath(here, cell(choice.pos), blocked), rivals, true);
      } else if (choice && !mines.some(m => key(cell(m)) === key(here))) {
        state.target = { ...choice, until: now + ticks(5000) };
        state.since = now;
        tank.minePost = tank.mineRetreat = null;
        sound('thinking', 0.5);
      } else if (mines.length) {
        state.attempts ??= 0;
        const path = escapePath(tank, goal, mines, state.attempts++);
        if (path.length > 1) state.search = maneuver(tank, path, rivals, true, state.attempts > 1);
      }
    }
    if (state.search) {
      tank.recoveryInfo.label = 'Cambiar ángulo';
      const result = state.search.next();
      if (!result.done) return {};
      state.search = null;
      if (result.value) {
        tank.mineRun = result.value;
        tank.mineRetreat = tank.minePost = null;
        return;
      }
    }
    if (elapsed === ticks(2000)) {
      const next = findPath(here, cell(state.target?.pos ?? goal))[1];
      if (next) {
        const edge = key(here) + '>' + key(next);
        const count = Math.min(4, (state.failures.get(edge) ?? 0) + 1);
        state.failures.set(edge, count);
        state.avoided.set(key(next), now + ticks(count * (tank.boost ? 8000 : 4000)));
        blocked.add(key(next));
        state.obstacle = mines.find(m => key(cell(m)) === key(next));
      }
      if (state.target) state.visited.set(key(cell(state.target.pos)), now + ticks(6000));
      state.target = null;
    }
    if (state.target && (now >= state.target.until || distanceBetween(tank, state.target.pos) < 0.27 * size)) {
      state.visited.set(key(cell(state.target.pos)), now + ticks(6000));
      state.target = null;
      state.since = now;
      return;
    }

    if (!state.target && !state.avoided.size) return;
    const destination = state.target?.pos ?? goal;
    const path = findPath(here, cell(destination), blocked);
    if (path.length === 1 && key(here) !== key(cell(destination))) {
      state.target = null;
      return;
    }
    const delta = normalizeAngle(angleTo(tank, routeTank(tank, destination, path)) - tank.angle);
    const drive = { left: delta < -5, right: delta > 5, forward: Math.abs(delta) < 20 };
    const ghost = { ...tank };
    moveTank(ghost, drive, true);
    if (world.mines.some(m => onMine(m, ghost)) || rivals.some(r => exposedTo(ghost, r))) return;
    tank.recoveryInfo.label = state.target?.label ?? 'Desvío';
    return drive;
  }
  return update;
}
