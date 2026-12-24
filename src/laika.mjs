import { RADIANS_PER_DEGREE, clamp, normalizeAngle, distanceBetween, angleTo, directionFromAngle } from './geometry.mjs';
import { createCollisionTactics } from './laika-collisions.mjs';
import { createRecovery } from './laika-recovery.mjs';
import { CONTACT_EPSILON, firstWallImpact } from './collision.mjs';
import { RADII, touchesPath } from './weapon-collisions.mjs';

// La partida aporta su estado actual y las mismas físicas que usan los jugadores.
export function createLaika(world, physics, simulationStepMs) {
  const {
    worldScale,
    cell,
    center,
    findPath,
    pointOnWall,
    moveTank,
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
  } = physics;

  const collisions = createCollisionTactics(world, physics);
  const recover = createRecovery(world, physics, simulationStepMs, {
    routeTank, exposedTo, shieldsHull, lineOfSight, firingLane, acceptsCrate,
  });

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
    if (!p.waypoint || distanceBetween(p, p.waypoint) < 0.09 * world.maze.scale) {
      const here = center(current);
      const next = center(path[1]);
      const offset = next.x === here.x ? Math.abs(p.x - here.x) : Math.abs(p.y - here.y);
      p.waypoint = offset > 0.1 * world.maze.scale ? here : next;
    }
    return p.waypoint;
  }

  function routeTank(tank, goal, path = findPath(cell(tank), cell(goal))) {
    const current = cell(tank);
    if (path.length === 1) return goal;
    const next = center(path[1]);
    const afterward = path[2] ? center(path[2]) : next;
    // Apunta hacia la siguiente abertura en cuanto haya espacio para el casco.
    // La esquina pierde el paso diagonal si el margen toca un muro.
    const opening = { x: (next.x + afterward.x) / 2, y: (next.y + afterward.y) / 2 };
    const clear = (target) => firstWallImpact(world.maze.wallIndex, tank, target.x - tank.x, target.y - tank.y, 0.32 * world.maze.scale) === null;
    if (clear(opening)) return opening;
    if (clear(next)) return next;
    return center(current);
  }

  function easeIntoTurn(tank, input, delta) {
    const turn = Math.abs(delta);
    if (turn >= 80) return;
    const throttle = Math.max(0.35, Math.cos(turn * RADIANS_PER_DEGREE));
    // Experta prueba un arco más lento si el primero roza la pared.
    for (const speed of tank.boost ? [throttle, throttle / 2] : [throttle]) {
      const moving = { ...input, forward: true, throttle: speed };
      const preview = { ...tank, stuck: 0 };
      let clear = true;
      for (let step = 0; step < 3; step++) {
        moveTank(preview, moving, true);
        if (preview.turnBlocked || preview.stuck || world.mines.some(mine => onMine(mine, preview))) {
          clear = false;
          break;
        }
      }
      if (clear) {
        input.forward = true;
        input.throttle = speed;
        return;
      }
    }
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
    const scale = worldScale() / p.steps;
    for (let i = 0; i < Math.min(horizon, p.life); i++) {
      for (let j = 0; j < p.steps; j++) {
        advanceProjectile(p, p.speed * scale);
      }
      trajectory.push({ x: p.x, y: p.y });
    }
    return trajectory;
  }

  function isGuidedMissile(projectile) {
    return projectile.owner?.missile === projectile;
  }

  // Cada maniobra recibe sus propias copias de los misiles. El buscador usa
  // la misma ruta por celdas que en partida, con la pose futura de Laika.
  function missileForecast(tank, missiles) {
    const routes = new Map();
    const scale = worldScale();
    return () => {
      const groups = missiles.map((missile) => (missile.kind === 'remote' ? [null, 0, -15, 15] : [null]).map((turn) => ({ ...missile, turn, hit: false })));
      return (pose, tick, proximity = false) => {
        let hits = 0;
        let pressure = 0;
        for (const variants of groups) {
          if (variants[0].hit || tick >= variants[0].life) continue;
          let gap = Infinity;
          for (const missile of variants) {
            missile.age++;
            let seekPoint;
            if (missile.kind === 'remote') {
              if (missile.turn === null || (missile.turn && tick >= 4)) {
                const turn = normalizeAngle(angleTo(missile, pose) - missile.heading);
                missile.heading += clamp(turn, -15, 15);
              } else if (tick < 4) {
                missile.heading += missile.turn;
              }
              steerRemote(missile);
            } else if (missile.age > 50) {
              seekPoint = homingRoute(missile, { ...pose, id: tank.id }, routes).point;
            }
            for (let i = 0; i < missile.steps; i++) {
              advanceProjectile(missile, (missile.speed * scale) / missile.steps);
              if (seekPoint) steerHoming(missile, seekPoint);
            }
            if (projectileHitsTank(missile, pose)) {
              variants[0].hit = true;
              hits++;
              break;
            }
            if (proximity) gap = Math.min(gap, distanceBetween(missile, pose));
          }
          if (proximity) pressure += Math.max(0, 1.4 - gap / world.maze.scale);
        }
        return proximity ? hits * 70 + pressure : hits;
      };
    };
  }

  // El láser y el rayo de muerte se actualizan aparte de las balas.
  function forecastEnemyBeams(tank) {
    const forecasts = [];
    for (const beam of world.beams) {
      if (beam.owner === tank || teammates(beam.owner, tank)) continue;
      if (beam.kind === 'deathRay') {
        if (!beam.owner.alive) continue;
        forecasts.push({
          beam,
          start: Math.max(0, deathRay.charge - beam.age - 1),
          end: deathRay.charge + deathRay.duration - beam.age,
          path: beam.age >= deathRay.charge ? beam.path : null,
        });
      } else if (!beam.retract) {
        const tip = { ...beam };
        const frames = [];
        for (let age = beam.age; age < 8; age++) {
          const points = [];
          for (let step = 0; step < 70; step++) {
            advanceProjectile(tip, worldScale());
            if (beam.path.length + (age - beam.age) * 70 + step + 1 > 7) points.push({ x: tip.x, y: tip.y });
          }
          frames.push(points);
        }
        forecasts.push({ frames, start: 0, end: frames.length });
      }
    }
    return forecasts;
  }

  // Cada maniobra fija la curva desde la pose que tendría Laika al terminar la carga.
  // Los demás tanques se conservan en sus posiciones actuales y se reevalúan en el próximo paso.
  function beamRiskFor(forecasts, tank) {
    const paths = new Map();
    const impacts = new Set();
    return (pose, tick) => {
      let risk = 0;
      for (const forecast of forecasts) {
        if (tick < forecast.start || tick >= forecast.end || impacts.has(forecast)) continue;
        if (forecast.frames) {
          if (!forecast.frames[tick].some((point) => projectileHitsTank(point, pose))) continue;
        } else {
          if (!paths.has(forecast)) {
            paths.set(
              forecast,
              forecast.path ??
                traceDeathRay(
                  forecast.beam,
                  world.tanks.map((other) => (other.id === tank.id ? pose : other)),
                ),
            );
          }
          if (!deathRayHits(paths.get(forecast), pose)) continue;
        }
        // Un impacto acaba con el tanque. No cuentes el mismo rayo otra vez cada paso.
        impacts.add(forecast);
        risk += 100 / (1 + tick);
      }
      return risk;
    };
  }

  // Compara la maniobra prevista con varias alternativas y penaliza más los impactos cercanos en el tiempo.
  function dodgeInput(tank, intended, blocked = null) {
    const nearby = world.bullets.filter((b) => !blocked?.has(b) && distanceBetween(b, tank) <= world.maze.scale * (b.kind === 'fragment' || b.kind === 'gatling' ? 3 : 4));
    const armedMines = world.mines.filter((m) => m.age >= 20 && distanceBetween(m, tank) < world.maze.scale * 1.8);
    const rays = forecastEnemyBeams(tank);
    if (!nearby.length && !armedMines.length && !rays.length) return intended;
    const paths = nearby.filter((b) => !isGuidedMissile(b)).map((b) => forecastBullet(b, b.kind === 'fragment' ? 50 : 75));
    const missiles = nearby.filter(isGuidedMissile);
    const missilePaths = missileForecast(tank, missiles);
    // Durante el vuelo libre del misil propio, conserva la retirada prevista.
    // Las maniobras contra guiado entran en juego al adquirir un blanco.
    const pursuitRisk = missiles.some(m => m.owner !== tank || m.kind !== 'homing' || m.age >= 50);
    const withoutBoost = !tank.boost?.charges || world.simulationStep < tank.boost.readyAt;
    const movementHorizon = missiles.length ? 32 : 24;
    const grenades = nearby.filter((b) => b.kind === 'frag' && b.owner !== tank).map((b) => forecastBullet(b, 18));
    const margin = 15 * worldScale();
    function danger(command, turnTicks = 5, maneuver = null) {
      const ghost = { ...tank };
      const poses = [];
      const missileHits = missilePaths();
      let mineRisk = 0;
      let projectileRisk = 0;
      for (let i = 0; i < 75; i++) {
        if (i < movementHorizon) {
          let controls = i < turnTicks ? command : { forward: command.forward, back: command.back, throttle: command.throttle };
          if (maneuver) {
            controls = maneuver(ghost, i);
            if (i === 0) command = controls;
          }
          moveTank(ghost, controls, true);
          // Evita activar una mina al maniobrar y busca cobertura si ya está armada la espoleta.
          for (const mine of armedMines) {
            if (onMine(mine, ghost)) mineRisk += 8 / (1 + i);
            if (mine.active && lineOfSight(mine.x, mine.y, ghost.x, ghost.y)) {
              mineRisk += Math.max(0, 1.8 - distanceBetween(mine, ghost) / world.maze.scale) / (1 + i);
            }
          }
        }
        for (const path of paths) {
          const p = path[i];
          if (!p) continue;
          const gap = distanceBetween(ghost, p);
          if (gap > margin * 1.45) continue;
          const weight = 1 / (1 + i * 0.09);
          projectileRisk += weight * (1.45 - gap / margin);
          if (gap < margin * 1.25 && projectileHitsTank(p, ghost)) projectileRisk += 70 * weight;
        }
        if (missiles.length && i < movementHorizon) {
          const missileRisk = missileHits(ghost, i, true);
          // Una retirada larga en reversa cede terreno a un misil más rápido.
          const reverseRisk = command.back && missileRisk > 0 ? 0.5 : 0;
          projectileRisk += (missileRisk + reverseRisk) / (1 + i * 0.09);
        }
        if (i < 18) {
          // La detonación manual es impredecible. Penaliza acercarse a la
          // posible explosión cuando falta un muro que intercepte la metralla.
          for (const grenade of grenades) {
            const point = grenade[i];
            if (!point) continue;
            const radius = distanceBetween(point, ghost) / world.maze.scale;
            if (radius < 1.25 && lineOfSight(point.x, point.y, ghost.x, ghost.y)) projectileRisk += (1.25 - radius) / (1 + i);
          }
        }
        if (rays.length && i < movementHorizon) poses.push({ ...ghost });
      }
      return { command, mineRisk, projectileRisk, poses, groundRisk: mineRisk + projectileRisk };
    }
    const planned = danger(intended);
    if (planned.groundRisk < 0.2 && !rays.length) return intended;
    const alternatives = [
      {},
      { forward: true },
      { back: true },
      { forward: true, left: true },
      { forward: true, right: true },
      { back: true, left: true },
      { back: true, right: true },
    ];
    const candidates = [planned];
    let best = planned;
    for (const steering of alternatives) {
      if (!best.groundRisk && !rays.length) break;
      const candidate = danger(steering);
      candidates.push(candidate);
      if (planned.groundRisk >= 0.2 && candidate.groundRisk + 0.05 < best.groundRisk) {
        best = candidate;
      }
    }
    // Si un giro sencillo aún cruza fuego, prueba un quiebro y una frenada.
    // Sin impulso, ensaya además un viraje más largo contra el guiado del misil.
    if (best.projectileRisk >= 0.2 && (paths.length || missiles.length)) {
      const longTurn = pursuitRisk && withoutBoost;
      for (const side of ['left', 'right']) {
        const opposite = side === 'left' ? 'right' : 'left';
        for (const drive of ['forward', 'back']) {
          const first = { [drive]: true, [side]: true };
          const counter = { [drive]: true, [opposite]: true };
          const straight = { [drive]: true };
          for (const brake of [false, true]) {
            const turn = longTurn ? 8 : 3;
            const candidate = danger(first, 0, (_, tick) => {
              if (tick < turn) return first;
              if (tick < turn + 4) return brake ? {} : counter;
              return straight;
            });
            candidates.push(candidate);
            if (candidate.mineRisk <= best.mineRisk && candidate.projectileRisk + 0.05 < best.projectileRisk) best = candidate;
          }
        }
      }
    }
    if (missiles.length && best.groundRisk >= 0.2) {
      if (pursuitRisk && withoutBoost) {
        // Cruza la dirección de llegada por el costado que deje libre el siguiente rebote.
        const incoming = missiles.reduce((near, m) => distanceBetween(tank, m) < distanceBetween(tank, near) ? m : near);
        for (const side of [-90, 90]) {
          const heading = normalizeAngle(incoming.angle + side);
          const reverse = Math.abs(normalizeAngle(heading - tank.angle)) > 90;
          const candidate = danger({}, 0, pose => {
            const turn = normalizeAngle(heading + (reverse ? 180 : 0) - pose.angle);
            const drive = Math.abs(turn) < 65;
            return { left: turn < -5, right: turn > 5, forward: drive && !reverse, back: drive && reverse };
          });
          candidates.push(candidate);
          if (candidate.mineRisk <= best.mineRisk && candidate.projectileRisk + 0.05 < best.projectileRisk) best = candidate;
        }
      }
      // Contra un misil que vuelve a apuntar, una curva sostenida también
      // puede ser una salida. Solo se ejecuta el primer paso antes de revisar.
      for (const steering of [
        { forward: true, left: true },
        { forward: true, right: true },
      ]) {
        const candidate = danger(steering, 10);
        candidates.push(candidate);
        if (candidate.groundRisk + 0.05 < best.groundRisk) best = candidate;
      }
      const seeker = missiles.find((m) => m.kind === 'homing' && (m.target === tank || !m.target));
      const pursuit = seeker || missiles.find(m => m.kind === 'remote');
      if (pursuit) {
        const here = cell(tank);
        const { grid, width, height } = world.maze;
        const { x, y } = here;
        const exits = [];
        if (y > 0 && !grid[x][y - 1][1]) exits.push({ x, y: y - 1 });
        if (y + 1 < height && !grid[x][y][1]) exits.push({ x, y: y + 1 });
        if (x > 0 && !grid[x][y][2]) exits.push({ x: x - 1, y });
        if (x + 1 < width && !grid[x + 1][y][2]) exits.push({ x: x + 1, y });
        const openings = exits.length === 1 || (pursuitRisk && withoutBoost && exits.length === 2) ? exits : [];
        for (const opening of openings) {
          const exit = center(opening);
          const middle = center(here);
          const outward = directionFromAngle(angleTo(middle, exit));
          const scale = world.maze.scale;
          const door = { x: (exit.x + middle.x) / 2, y: (exit.y + middle.y) / 2 };
          const wait = clamp(Math.floor((distanceBetween(pursuit, door) - 0.4 * scale) / (4.5 * worldScale())), 0, 12);
          // Ensaya ambos costados y ambas marchas. El giro inicial se hace
          // sobre el eje. Reevalúa la espera cuando cambia la posición del misil.
          for (const side of [-1, 1])
            for (const reverse of [false, true]) {
              const lane = { x: exit.x - outward.y * side * scale * 0.19, y: exit.y + outward.x * side * scale * 0.19 };
              const candidate = danger({}, 0, (pose, tick) => {
                const heading = angleTo(pose, lane) + (reverse ? 180 : 0);
                const delta = normalizeAngle(heading - pose.angle);
                const drive = tick >= wait && Math.abs(delta) <= 20;
                return { left: delta < -5, right: delta > 5, forward: drive && !reverse, back: drive && reverse };
              });
              candidates.push(candidate);
              if (candidate.groundRisk + 0.05 < best.groundRisk) best = candidate;
            }
        }
      }
    }
    // Entre varias trayectorias, un desplazamiento corto puede dejar pasar
    // la segunda ráfaga sin entrar en la primera ni pisar una mina.
    if (tank.boost && nearby.length >= 2 && best.projectileRisk >= 0.2) {
      for (const drive of [{ forward: true }, { back: true }]) {
        for (const ticks of [2, 5, 9]) {
          const candidate = danger(drive, 0, (_, tick) => tick < ticks ? drive : {});
          candidates.push(candidate);
          if (candidate.mineRisk <= best.mineRisk && candidate.projectileRisk + 0.05 < best.projectileRisk) best = candidate;
        }
      }
    }
    if (!rays.length) return best.command;

    // Un rayo puede cambiar la decisión solo si la salida conserva el margen
    // que tenía Laika frente a las minas y a los proyectiles por separado.
    const rayHorizon = Math.max(...rays.map((ray) => ray.end));
    function rayRisk(candidate) {
      const beamRisk = beamRiskFor(rays, tank);
      let risk = 0;
      for (let tick = 0; tick < rayHorizon; tick++) {
        risk += beamRisk(candidate.poses[Math.min(tick, candidate.poses.length - 1)], tick);
      }
      return risk;
    }
    let safest = best;
    let leastRayRisk = rayRisk(best);
    for (const candidate of candidates) {
      if (!leastRayRisk) break;
      if (candidate === best || candidate.mineRisk > best.mineRisk || candidate.projectileRisk > best.projectileRisk) continue;
      const risk = rayRisk(candidate);
      if (risk < leastRayRisk) {
        safest = candidate;
        leastRayRisk = risk;
      }
    }
    return safest.command;
  }

  // Comprueba si la trayectoria llega al rival. Los rebotes se simulan incluso al apuntar a un blanco fuera de la línea directa.
  function safeFragmentDistance(origin, tank) {
    // Con un muro interpuesto, los fragmentos que avanzan hacia el centro se detienen.
    return distanceBetween(origin, tank) > 80 * worldScale() || !lineOfSight(origin.x, origin.y, tank.x, tank.y);
  }

  function firingLane(tank, rivals, kind) {
    const p = muzzle(tank);
    const horizon = kind === 'laser' ? 125 : 65;
    const speed = kind === 'laser' ? 4 : kind === 'gatling' ? 5.5 : 4.5;
    const path = forecastBullet({ ...p, kind, speed, steps: 7, life: horizon }, horizon);
    let firstEnemy = -1;
    for (let i = 0; i < path.length; i++) {
      if (projectileHitsTank(path[i], tank) && (firstEnemy < 0 || i < 10)) return false;
      if (
        firstEnemy < 0 &&
        rivals.some(
          (enemy) =>
            projectileHitsTank(path[i], enemy) ||
            (kind === 'frag' &&
              distanceBetween(path[i], enemy) < 32 * worldScale() &&
              distanceBetween(path[i], tank) > 68 * worldScale() &&
              lineOfSight(path[i].x, path[i].y, enemy.x, enemy.y)),
        )
      )
        firstEnemy = i;
      if (firstEnemy >= 0 && i >= 10) return true;
    }
    return firstEnemy >= 0;
  }

  function expertBulletShot(tank, firingPose, rivals) {
    const active = world.bullets.filter(bullet => bullet.owner === tank && bullet.kind === 'bullet');
    const available = world.bulletLimit - active.length;
    if (available <= 0) return false;

    // Guarda el último hueco para una oportunidad cercana y directa.
    const reserve = available === 1 && active.length > 0;
    const horizon = reserve ? 8 : world.tanks.length > 3 ? 32 : 40;
    const shot = { ...muzzle(firingPose), kind: 'bullet', speed: 4.5, steps: 7, life: horizon };
    const path = forecastBullet(shot, horizon);
    for (const [tick, point] of path.entries()) {
      if (projectileHitsTank(point, firingPose)) return false;
      const target = rivals.find(rival => projectileHitsTank(point, rival));
      if (!target) continue;
      if (reserve && !lineOfSight(shot.x, shot.y, target.x, target.y)) return false;

      // Otra bala propia que ya cubre el blanco puede llegar antes.
      return !active.some(bullet => forecastBullet(bullet, tick + 1).some(p => projectileHitsTank(p, target)));
    }
    return false;
  }

  // Orden de decisión de Laika. Elige un destino, comprueba si necesita esquivar y solo entonces decide si dispara.
  // Una embestida usa pasos normales de colisión. Se corta al primer roce
  // que frene o desvíe el tanque, incluso si aún le queda recorrido.
  const boostDistanceCells = 2.1;
  const boostSpeed = 3;
  const boostStepDistance = 4 * boostSpeed;
  const boostDistance = boostDistanceCells * 50;
  const boostTicks = Math.ceil(boostDistance / boostStepDistance);
  const boostTurnLimit = 45;
  const boostTurnStep = 20;
  const boostDistanceAt = (tick) => Math.min(boostStepDistance, boostDistance - tick * boostStepDistance);
  // Pasos rectos, pasos de giro y giro por paso. Las curvas largas rodean una punta de muro.
  const coverTurns = [
    [2, 5, 18],
    [4, 4, 22.5],
    [1, 6, 25],
    [1, 8, 22.5],
  ];

  function boostStep(t, heading, tick, poses) {
    const moved = advanceBoostPose(t, heading, tick, poses);
    // El avance real trae sus propias poses para interpolar la estela.
    if (moved && !poses) physics.projections?.sample(t, true);
    return moved;
  }

  function advanceBoostPose(t, heading, tick, poses) {
    // Recto puede salir de lado. En una curva el casco acompaña la trayectoria,
    // hacia delante o en reversa, según la orientación con la que entró.
    if (tick === 0 || t.boostHeading === undefined) {
      t.boostCurving = false;
      t.boostReverse = Math.abs(normalizeAngle(heading - t.angle)) > 90;
    } else if (Math.abs(normalizeAngle(heading - t.boostHeading)) > 0.1) {
      t.boostCurving = true;
    }
    const turn = normalizeAngle(heading - (tick === 0 ? heading : (t.boostHeading ?? heading)));
    t.boostHeading = heading;
    if (Math.abs(turn) > 0.1) {
      // Si no cabe la curva completa, prueba un arco más cerrado antes de
      // recurrir al desplazamiento recto con el ángulo seguro.
      for (const portion of [1, 0.65, 0.35]) {
        if (tryBoostArc(t, heading, turn * portion, tick, poses)) return true;
      }
    }
    const target = heading + (t.boostReverse ? 180 : 0);
    const direction = directionFromAngle(heading);
    let remaining = boostDistanceAt(tick);
    const scale = worldScale();
    while (remaining > 0) {
      const segment = Math.min(4, remaining);
      const x = t.x + direction.x * segment * scale;
      const y = t.y + direction.y * segment * scale;
      const delta = t.boostCurving ? clamp(normalizeAngle(target - t.angle), -6, 6) : 0;
      let angle = t.angle;
      // Comprueba el arco en incrementos de hasta 2 grados y conserva el
      // último ángulo seguro si el muro impide completar el giro.
      const turnSteps = Math.ceil(Math.abs(delta) / 2);
      for (let i = 1; i <= turnSteps; i++) {
        const next = normalizeAngle(t.angle + delta * i / turnSteps);
        const hull = tankHull(t.wallFrame, next);
        if (wallContact(t.x, t.y, hull) || wallContact(x, y, hull)) break;
        angle = next;
      }
      if (wallContact(x, y, tankHull(t.wallFrame, angle))) return false;
      t.angle = angle;
      t.x = x;
      t.y = y;
      remaining -= segment;
    }
    return true;
  }

  // Prueba la curva completa antes de comprometer la pose. Si se estrecha
  // junto a un muro, boostStep conserva la maniobra anterior.
  function tryBoostArc(t, heading, turn, tick, poses) {
    const distance = boostDistanceAt(tick) * worldScale();
    const segments = 12;
    const offset = t.boostReverse ? 180 : 0;
    let { x, y, angle } = t;
    const arc = poses && [{ x, y, angle }];
    for (let i = 0; i < segments; i++) {
      const tangent = heading - turn * (1 - (i + .5) / segments);
      const direction = directionFromAngle(tangent);
      const nextAngle = normalizeAngle(angle + clamp(normalizeAngle(tangent + offset - angle), -2, 2));
      const hull = tankHull(t.wallFrame, nextAngle);
      if (wallContact(x, y, hull)) return false;
      x += direction.x * distance / segments;
      y += direction.y * distance / segments;
      if (wallContact(x, y, hull)) return false;
      angle = nextAngle;
      arc?.push({ x, y, angle });
    }
    if (arc) poses.push(...arc);
    Object.assign(t, { x, y, angle });
    return true;
  }

  // Compara seguir, corregir y frenar desde la pose real de este paso.
  // El coste de cada giro se descuenta incluso si luego se gira al otro lado.
  function adjustBoost(t, tick) {
    const boost = t.boost;
    const rays = forecastEnemyBeams(t);
    const horizon = Math.max(boost.remaining + 3, ...rays.map((ray) => ray.start + 3));
    const nearby = world.bullets.filter((b) => distanceBetween(t, b) < world.maze.scale * 4);
    const paths = nearby.filter((b) => !isGuidedMissile(b)).map((b) => forecastBullet(b, horizon));
    const missilePaths = missileForecast(t, nearby.filter(isGuidedMissile));
    const rivals = world.tanks.filter((other) => other !== t && other.alive);
    const turn = Math.min(boostTurnStep, boost.turnLeft);
    const choices = turn > 0 ? [0, turn, -turn, null] : [0, null];
    const route = boost.route;
    if (route) choices.unshift(route);
    let best = 0;
    let lowestRisk = Infinity;
    for (const correction of choices) {
      const ghost = { ...t };
      const beamRisk = beamRiskFor(rays, t);
      const missileHits = missilePaths();
      const braking = correction === null;
      const following = correction === route;
      const heading = following || braking ? boost.heading : boost.heading + correction;
      let risk = braking ? 2 : following ? 0 : Math.abs(correction) * 0.025;
      let moving = !braking;
      for (let i = 0; i < horizon; i++) {
        if (moving && i < boost.remaining && !boostStep(ghost, following ? route[tick + i] : heading, tick + i)) {
          moving = false;
          // Si el muro aún está lejos, aprovecha el espacio para salir del peligro.
          risk += 4 / (1 + i);
        }
        for (const path of paths) {
          const point = path[i];
          if (!point) continue;
          if (projectileHitsTank(point, ghost)) risk += 100 / (1 + i);
          else risk += Math.max(0, 0.52 - distanceBetween(point, ghost) / world.maze.scale);
        }
        for (const mine of world.mines) {
          const gap = distanceBetween(mine, ghost);
          // La excepción solo se aplica a las minas del cruce simulado.
          if (following && route && t.crossingMines?.has(mine)) continue;
          if (onMine(mine, ghost) && gap <= distanceBetween(mine, t)) risk += 80;
          if (mine.active) {
            risk += Math.max(0, 1.5 - gap / world.maze.scale);
            if (route && (mine.fuse ?? 0) + i === 5 && !safeFragmentDistance(mine, ghost)) risk += 30;
          }
        }
        if (rivals.some((rival) => distanceBetween(ghost, rival) < world.maze.scale * 0.45)) risk += 15;
        if (rays.length) risk += beamRisk(ghost, i);
        risk += (missileHits(ghost, i) * 100) / (1 + i);
        if (risk >= lowestRisk) break;
      }
      if (rivals.some((rival) => exposedTo(ghost, rival))) risk += 5;
      if (risk < lowestRisk) {
        lowestRisk = risk;
        best = correction;
      }
      if (!lowestRisk) break;
    }
    if (best === null) return false;
    if (best === route) {
      boost.heading = route[tick];
    } else {
      boost.route = undefined;
      boost.heading = normalizeAngle(boost.heading + best);
      boost.turnLeft -= Math.abs(best);
    }
    return true;
  }

  function advanceBoost(t) {
    const boost = t.boost;
    const tick = boostTicks - boost.remaining;
    // Un impulso anterior a la última baja puede frenar sin liberar la espoleta.
    const holdingMine = !t.crossingMines && !world.tanks.some(other => other !== t && other.alive) &&
      world.mines.some(m => m.age >= 20 && !m.fuse && !teammates(m.owner, t) && onMine(m, t));
    const moving = !holdingMine && (tick === 0 || adjustBoost(t, tick));
    if (moving) {
      boost.trail.push({ x: t.x, y: t.y, angle: t.angle, frame: t.wallFrame, at: world.simulationStep });
      boost.remaining--;
    }
    const poses = [];
    const moved = moving && boostStep(t, boost.heading, tick, poses);
    boost.motion = poses.length ? { at: world.simulationStep, poses } : undefined;
    if (!moved || !boost.remaining) {
      boost.remaining = 0;
      t.crossingMines = null;
      boost.route = undefined;
      boost.fireAt = world.simulationStep + Math.ceil(1000 / simulationStepMs);
      boost.readyAt = world.simulationStep + Math.ceil(2000 / simulationStepMs);
    }
  }

  function exposedTo(t, rival) {
    return distanceBetween(t, rival) < world.maze.scale * 1.8 && Math.abs(normalizeAngle(angleTo(rival, t) - rival.angle)) < 25 && lineOfSight(rival.x, rival.y, t.x, t.y);
  }

  function chooseBoost(t, rivals, attack, movement, canShoot) {
    const state = t.boost;
    if (!state?.charges || world.simulationStep < state.readyAt || world.roundEndTicks || t.beam || t.missile) return null;

    // Prever también los rebotes propios y unos pasos después de frenar.
    const rays = forecastEnemyBeams(t);
    const horizon = Math.max(boostTicks + 4, ...rays.map((ray) => ray.start + 3));
    const nearby = world.bullets.filter((b) => distanceBetween(t, b) < world.maze.scale * (isGuidedMissile(b) ? 4 : 3));
    const threatened = rivals.some((rival) => exposedTo(t, rival));
    // Detecta la mina antes de pisarla y también mientras espera para estallar.
    const nearbyMines = world.mines.filter((m) => distanceBetween(m, t) < world.maze.scale * 3);
    if (!nearby.length && !nearbyMines.length && !rays.length && !threatened && !attack) return null;
    const paths = nearby.filter((b) => !isGuidedMissile(b)).map((b) => forecastBullet(b, horizon));
    const missilePaths = missileForecast(t, nearby.filter(isGuidedMissile));
    const hazards = nearbyMines.filter((m) => (m.active && distanceBetween(m, t) < world.maze.scale * 2.2 && lineOfSight(m.x, m.y, t.x, t.y)) || onMine(m, t));
    const ordinary = { ...t };
    const ordinaryBeamRisk = beamRiskFor(rays, t);
    const ordinaryMissileHits = missilePaths();
    let emergency = false;
    for (let tick = 0; tick < horizon; tick++) {
      const controls = tick < 5 ? movement : { forward: movement.forward, back: movement.back, throttle: movement.throttle };
      moveTank(ordinary, controls, true);
      if (
        paths.some((path) => path[tick] && projectileHitsTank(path[tick], ordinary)) ||
        ordinaryMissileHits(ordinary, tick) ||
        (rays.length && ordinaryBeamRisk(ordinary, tick) > 0)
      ) {
        emergency = true;
        break;
      }
      for (const mine of nearbyMines) {
        if (mine.age + tick < 19 || !onMine(mine, ordinary)) continue;
        if (!hazards.includes(mine)) hazards.push(mine);
        if (!onMine(mine, t) || distanceBetween(mine, ordinary) <= distanceBetween(mine, t)) emergency = true;
      }
    }
    if (hazards.some((mine) => onMine(mine, ordinary) || (mine.active && !safeFragmentDistance(mine, ordinary)))) emergency = true;
    if (canShoot && !emergency) return null;
    // La evasión normal ya encontró espacio. Mantén la carga si tampoco hace
    // falta un impulso para salir de la mira de un rival.
    if (!emergency && hazards.length) return null;
    if (!emergency && threatened && !attack && !rivals.some((rival) => exposedTo(ordinary, rival))) return null;
    if (!emergency && ((!threatened && !attack) || t.spin || t.brake || t.bomb)) return null;
    if (!emergency) {
      const stationaryBeamRisk = beamRiskFor(rays, t);
      const stationaryMissileHits = missilePaths();
      for (let tick = 0; tick < horizon; tick++) {
        if (paths.some((path) => path[tick] && projectileHitsTank(path[tick], t)) || stationaryMissileHits(t, tick) || (rays.length && stationaryBeamRisk(t, tick) > 0))
          return null;
      }
    }

    const nearest = (pose) => Math.min(...rivals.map((rival) => distanceBetween(pose, rival))) / world.maze.scale;
    const initialGap = nearest(t);
    let best = null;
    let bestScore = -Infinity;
    const defensive = emergency || threatened;
    const offsets = defensive ? [90, -90, 180, 0, 135, -135, 45, -45] : [0];
    const shooters = defensive ? rivals.filter((rival) =>
      distanceBetween(rival, t) < world.maze.scale * 3 && lineOfSight(rival.x, rival.y, t.x, t.y)
    ) : [];
    const inCover = (pose) => shooters.length > 0 && shooters.every((rival) =>
      !lineOfSight(rival.x, rival.y, pose.x, pose.y)
    );

    function evaluate(heading, route) {
      const ghost = { ...t };
      const beamRisk = beamRiskFor(rays, t);
      const missileHits = missilePaths();
      let safe = true;
      let moving = true;
      for (let tick = 0; tick < horizon; tick++) {
        if (moving && tick < boostTicks) moving = boostStep(ghost, route ? route[tick] : heading, tick);
        if (
          (!moving && (route || !emergency || distanceBetween(t, ghost) < 0.65 * world.maze.scale)) ||
          nearest(ghost) < 0.45 ||
          nearbyMines.some((m) => onMine(m, ghost) && !(onMine(m, t) && distanceBetween(m, ghost) > distanceBetween(m, t))) ||
          (route && nearbyMines.some((m) => m.active && (m.fuse ?? 0) + tick >= 5 && !safeFragmentDistance(m, ghost))) ||
          paths.some((path) => path[tick] && projectileHitsTank(path[tick], ghost)) ||
          missileHits(ghost, tick) ||
          (rays.length && beamRisk(ghost, tick) > 0)
        ) {
          safe = false;
          break;
        }
      }
      if (!safe || nearbyMines.some((m) => onMine(m, ghost))) return null;
      const exposed = rivals.some((rival) => exposedTo(ghost, rival));
      if ((!emergency || route) && exposed) return null;
      const gap = nearest(ghost);
      if (threatened && !emergency && gap < initialGap) return null;
      // Una pared entre la mina y el destino detiene sus fragmentos.
      const clearance = hazards.length ? Math.min(...hazards.map((m) => distanceBetween(m, ghost) / world.maze.scale + (lineOfSight(m.x, m.y, ghost.x, ghost.y) ? 0 : 3))) : 0;
      const score = Math.min(gap, 4) + 3 * clearance - (exposed ? 5 : 0);
      return { score, clearance, covered: inCover(ghost) };
    }

    let bestDirect;
    for (const offset of offsets) {
      const heading = t.angle + offset;
      const result = evaluate(heading);
      if (result && result.score > bestScore) {
        bestScore = result.score;
        bestDirect = result;
        best = { dash: true, heading, defensive };
      }
    }
    // Conserva la decisión habitual si ya da cobertura o si no hay tiradores a la vista.
    if (!shooters.length || bestDirect?.covered) return best;
    const originCell = cell(t);
    const scale = worldScale();
    let bestCurve = -Infinity;
    for (const offset of offsets) {
      const heading = t.angle + offset;
      for (const [straight, turns, turnStep] of coverTurns) {
        for (const side of [-1, 1]) {
          const route = [];
          const destination = { x: t.x, y: t.y };
          for (let tick = 0; tick < boostTicks; tick++) {
            route.push(normalizeAngle(heading + side * turnStep * clamp(tick - straight + 1, 0, turns)));
            const direction = directionFromAngle(route[tick]);
            const length = boostDistanceAt(tick) * scale;
            destination.x += direction.x * length;
            destination.y += direction.y * length;
          }
          // El destino geométrico descarta curvas antes de simular muros o proyectiles.
          const destinationCell = cell(destination);
          if ((destinationCell.x === originCell.x && destinationCell.y === originCell.y) || !inCover(destination)) continue;
          if (nearbyMines.some((mine) => mine.active && !safeFragmentDistance(mine, destination))) continue;
          const result = evaluate(route[0], route);
          if (!result?.covered || (bestDirect && result.clearance < bestDirect.clearance)) continue;
          const score = result.score - turns * turnStep * 0.003;
          if (score > bestCurve) {
            bestCurve = score;
            best = { dash: true, heading: route[0], route, defensive: true };
          }
        }
      }
    }
    return best;
  }

  function retreatFromRemote(t, rivals, movement, canShoot) {
    const boost = t.boost;
    if (!boost?.charges || world.simulationStep < boost.readyAt || world.roundEndTicks || canShoot ||
        t.beam || t.missile || t.spin || t.brake || t.bomb || world.beams.length || world.mines.length) return null;

    const scale = world.maze.scale;
    const nearby = world.bullets.filter((p) => distanceBetween(p, t) < 4 * scale);
    if (nearby.length !== 1) return null;
    const [missile] = nearby;
    if (missile.kind !== 'remote' || !isGuidedMissile(missile) || missile.owner === t ||
        distanceBetween(missile, t) > 2.7 * scale) return null;

    // Anticipa la entrada al pasillo antes de que el choque sea inmediato.
    const horizon = Math.min(22, missile.life);
    const predict = missileForecast(t, [missile]);
    const ordinary = { ...t };
    const hitsOrdinary = predict();
    let danger = false;
    for (let tick = 0; tick < horizon; tick++) {
      moveTank(ordinary, tick < 5 ? movement : { forward: movement.forward, back: movement.back, throttle: movement.throttle }, true);
      if (hitsOrdinary(ordinary, tick, true) > 0.7) {
        danger = true;
        break;
      }
    }
    if (!danger) return null;

    const path = forecastBullet(missile, horizon);
    let best = null;
    let bestScore = -Infinity;
    for (let offset = 0; offset < 360; offset += 15) {
      const heading = normalizeAngle(t.angle + offset);
      for (const turn of [0, 20, -20, 25, -25]) {
        const route = Array.from({ length: boostTicks }, (_, i) => normalizeAngle(heading + turn * clamp(i - 1, 0, 6)));
        const ghost = { ...t };
        const hits = predict();
        let safe = true;
        let covered = false;
        let gap = Infinity;
        for (let tick = 0; tick < horizon; tick++) {
          if ((tick < boostTicks && !boostStep(ghost, route[tick], tick)) ||
              rivals.some((rival) => distanceBetween(ghost, rival) < .45 * scale) ||
              hits(ghost, tick)) {
            safe = false;
            break;
          }
          if (tick >= boostTicks - 1 && path[tick]) {
            const point = path[tick];
            if (!lineOfSight(point.x, point.y, ghost.x, ghost.y)) covered = true;
            gap = Math.min(gap, distanceBetween(ghost, point) / scale);
          }
        }
        if (!safe || !covered || rivals.some((rival) => exposedTo(ghost, rival))) continue;
        if (gap > bestScore) {
          bestScore = gap;
          best = { dash: true, heading, route, defensive: true };
        }
      }
    }
    return best;
  }

  const ambushWaitTicks = Math.ceil(580 / simulationStepMs);

  // Durante el bloqueo, compara maniobras cortas con las mismas físicas
  // que usa el jugador. Solo ejecuta el primer paso y vuelve a observar.
  function followRear(t, enemy, rivals) {
    const previous = world.displayPoses.get(enemy) ?? enemy;
    const horizon = Math.min(6, t.boost.fireAt - world.simulationStep);
    const rotation = normalizeAngle(enemy.angle - previous.angle);
    const predicted = {
      x: enemy.x + (enemy.x - previous.x) * horizon,
      y: enemy.y + (enemy.y - previous.y) * horizon,
      angle: enemy.angle + clamp(rotation * horizon, -50, 50),
    };
    if (!lineOfSight(enemy.x, enemy.y, predicted.x, predicted.y)) {
      predicted.x = enemy.x;
      predicted.y = enemy.y;
    }
    const rear = { ...predicted };
    shift(rear, -0.62 * world.maze.scale);
    const aimWeight = t.boost.fireAt - world.simulationStep <= 7 ? 0.85 : 0.12;
    let best = {};
    let lowestCost = Infinity;
    for (const drive of [{}, { forward: true }, { back: true }]) {
      for (const turn of [{}, { left: true }, { right: true }]) {
        const command = { ...drive, ...turn };
        const ghost = { ...t };
        let cost = 0;
        for (let i = 0; i < horizon; i++) {
          moveTank(ghost, command, true);
          if (world.mines.some((mine) => onMine(mine, ghost))) cost += 10;
          if (rivals.some((rival) => distanceBetween(ghost, rival) < world.maze.scale * 0.45)) cost += 2;
        }
        cost += distanceBetween(ghost, rear) / world.maze.scale;
        cost += (aimWeight * Math.abs(normalizeAngle(angleTo(ghost, predicted) - ghost.angle))) / 180;
        if (rivals.some((rival) => exposedTo(ghost, rival))) cost += 2;
        if (!lineOfSight(ghost.x, ghost.y, enemy.x, enemy.y)) cost += 1;
        if (cost < lowestCost) {
          lowestCost = cost;
          best = command;
        }
      }
    }
    return best;
  }

  function expertApproach(t, enemy, visible, goal, seek) {
    const state = t.boost;
    const gap = distanceBetween(t, enemy) / world.maze.scale;
    const facing = Math.abs(normalizeAngle(angleTo(enemy, t) - enemy.angle));
    const behind = facing > 125;
    if (!visible || gap > 3.6 || state.target !== enemy.id) {
      state.target = enemy.id;
      state.observedAt = null;
      state.ambushAt = null;
    }
    if (!visible || gap > 3.6 || t.reverse > 0 || t.stuck > 2) return { goal, seek };
    state.observedAt ??= world.simulationStep;
    const elapsed = world.simulationStep - state.observedAt;
    if (behind && gap < 1.55) {
      // La espera tiene un límite aunque el rival gire varias veces.
      state.ambushAt ??= world.simulationStep;
      return { goal: enemy, seek: false, hold: true, wait: world.simulationStep - state.ambushAt < ambushWaitTicks };
    }
    if (elapsed < 6) return { goal: enemy, seek: false, hold: true, wait: true };
    if (elapsed > 48) return { goal: enemy, seek: false };

    // Buscar primero la espalda. Si el camino cruza al rival, bordearlo.
    const side = normalizeAngle(angleTo(enemy, t) - enemy.angle) >= 0 ? 1 : -1;
    const offsets = behind ? [180] : [180, side * 105, -side * 105];
    // En pasillos largos puede acortar la distancia sin cruzar al rival.
    if (gap > 2.2) offsets.unshift(null);
    for (const offset of offsets) {
      const flank = { x: enemy.x, y: enemy.y, angle: enemy.angle + offset };
      if (offset !== null) shift(flank, world.maze.scale * 0.92);
      if (distanceBetween(t, flank) < world.maze.scale * 0.25 || !lineOfSight(t.x, t.y, flank.x, flank.y) || !lineOfSight(enemy.x, enemy.y, flank.x, flank.y)) continue;
      const turn = normalizeAngle(angleTo(t, flank) - t.angle);
      if (Math.abs(turn) <= 10 && state.charges && world.simulationStep >= state.readyAt && distanceBetween(t, flank) > 0.8 * world.maze.scale && !world.roundEndTicks) {
        return { goal: flank, seek: true, dash: true };
      }
      if (offset === null || (offset === 180 && facing < 65)) continue;
      return { goal: flank, seek: true, wait: facing > 50 };
    }
    return { goal: enemy, seek: false };
  }

  // Rechaza un lanzamiento recto que volvería contra el piloto inmóvil.
  function safeRemoteLaunch(pose, rivals) {
    const launch = { ...muzzle(pose), kind: 'remote', heading: pose.angle, speed: 4.5, steps: 5 };
    for (let i = 0; i < 24; i++) {
      steerRemote(launch);
      for (let j = 0; j < launch.steps; j++) advanceProjectile(launch, launch.speed * worldScale() / launch.steps);
      if (projectileHitsTank(launch, pose)) return false;
      if (rivals.some(rival => projectileHitsTank(launch, rival))) return true;
    }
    return true;
  }

  // Evalúa el progreso por los pasillos desde el misil, incluso tras rebotar.
  function guideRemote(tank, rivals, enemy, limit = 15) {
    const missile = tank.missile;
    const size = world.maze.scale;
    const goal = cell(enemy);
    const routes = new Map();
    function distanceLeft(p) {
      if (lineOfSight(p.x, p.y, enemy.x, enemy.y)) return distanceBetween(p, enemy) / size;
      const start = cell(p);
      const key = start.x + start.y * world.maze.width;
      if (!routes.has(key)) routes.set(key, findPath(start, goal));
      const path = routes.get(key);
      if (!path[1]) return distanceBetween(p, enemy) / size;
      return path.length - 2 + distanceBetween(p, center(path[1])) / size;
    }
    let best = Infinity, aim = missile.heading;
    for (const turn of [0, -limit, limit, -limit / 2, limit / 2]) {
      const ghost = { ...missile };
      let cost = 0;
      for (let i = 0; i < Math.min(16, ghost.life); i++) {
        if (i < 5) ghost.heading += turn;
        steerRemote(ghost);
        for (let j = 0; j < ghost.steps; j++) {
          if (advanceProjectile(ghost, ghost.speed * worldScale() / ghost.steps)) cost += 0.35;
        }
        if (projectileHitsTank(ghost, tank)) { cost = 10000 - i; break; }
        if (rivals.some(rival => projectileHitsTank(ghost, rival))) { cost = i - 100; break; }
        cost += distanceLeft(ghost);
      }
      if (cost < best) {
        best = cost;
        aim = missile.heading + turn;
      }
    }
    return { aim };
  }

  // Evalúa el recorrido libre y exige margen frente a un posible cambio de blanco.
  function safeSeekerLaunch(pose, rivals, margin = 2) {
    const launch = { ...muzzle(pose), kind: 'homing', speed: 4.5, steps: 5, life: 50 };
    const path = forecastBullet(launch, 50);
    for (const [tick, point] of path.entries()) {
      if (projectileHitsTank(point, pose)) return false;
      if (tick < 6 && rivals.some(rival => projectileHitsTank(point, rival))) return true;
    }
    const origin = cell(path.at(-1));
    const own = findPath(origin, cell(pose)).length;
    // Durante dos segundos el rival puede salir de la línea de tiro.
    // Pide margen antes de arriesgar un rebote largo cerca del lanzador.
    return rivals.some(rival => findPath(origin, cell(rival)).length + margin <= own);
  }

  // Baby mantiene su cadencia y solo ensaya evasiones a corta distancia.
  function practiceMissiles(tank, input) {
    const rivals = world.tanks.filter(other => other !== tank && other.alive);
    if (tank.weapon === 'remote' && tank.missile && rivals.length) {
      const closest = rivals.reduce((a, b) => distanceBetween(tank.missile, a) < distanceBetween(tank.missile, b) ? a : b);
      return guideRemote(tank, rivals, closest, 6);
    }
    if (world.bullets.some(p => isGuidedMissile(p) && distanceBetween(tank, p) < 2 * world.maze.scale)) {
      const escape = dodgeInput(tank, input);
      if (escape !== input) return escape;
    }
    if (input.fire && ['homing', 'remote'].includes(tank.weapon)) {
      const pose = { ...tank };
      moveTank(pose, input, true);
      input.fire = tank.weapon === 'remote' ? safeRemoteLaunch(pose, rivals) : safeSeekerLaunch(pose, rivals, 0);
    }
    return input;
  }

  function shouldDetonate(t, next, rivals) {
    const bomb = t.bomb;
    if (!safeFragmentDistance(bomb, next)) return false;
    const scale = worldScale();
    return rivals.some((rival) => {
      const gap = distanceBetween(bomb, rival) / scale;
      if (!lineOfSight(bomb.x, bomb.y, rival.x, rival.y)) return false;
      if (!t.boost || gap < 55) return gap < 55;
      // Aprovecha la última ventana antes de que la granada se aleje o pierda visibilidad.
      if (gap > 75 || lineOfSight(bomb.x, bomb.y, next.x, next.y)) return false;
      const future = { ...bomb };
      for (let i = 0; i < bomb.steps; i++) advanceProjectile(future, bomb.speed * scale / bomb.steps);
      return distanceBetween(future, rival) > gap * scale || !lineOfSight(future.x, future.y, rival.x, rival.y);
    });
  }

  // Conduce hasta el refugio por el lado que necesita menos giro, incluso en reversa.
  function towardShelter(tank, shelter) {
    if (distanceBetween(tank, shelter) < 0.12 * world.maze.scale) return {};
    const heading = angleTo(tank, routeTank(tank, shelter));
    let delta = normalizeAngle(heading - tank.angle);
    const reverse = Math.abs(delta) > 95;
    if (reverse) delta = normalizeAngle(delta + 180);
    return { left: delta < -5, right: delta > 5, forward: !reverse && Math.abs(delta) < 55, back: reverse && Math.abs(delta) < 55 };
  }

  // Exige que el muro oculte también los flancos del tanque desde la explosión.
  function shieldsHull(mine, tank) {
    const d = directionFromAngle(angleTo(mine, tank));
    const margin = 0.24 * world.maze.scale;
    return [-margin, 0, margin].every(offset =>
      !lineOfSight(mine.x, mine.y, tank.x - d.y * offset, tank.y + d.x * offset));
  }

  // Verifica la retirada desde la orientación de disparo antes de provocar la explosión.
  function canReachShelter(tank, mine, shelter, impactTick, lockedTicks) {
    const ghost = { ...tank };
    const scale = worldScale();
    for (let tick = 1; tick <= impactTick + 40; tick++) {
      if (tick > lockedTicks) moveTank(ghost, towardShelter(ghost, shelter), true);
      if (world.mines.some(other => onMine(other, ghost))) return false;
      if (shieldsHull(mine, ghost) && distanceBetween(ghost, shelter) < 0.18 * world.maze.scale) return true;
      if (tick >= impactTick && distanceBetween(mine, ghost) <= (12 + 8.5 * (tick - impactTick + 1)) * scale &&
          !shieldsHull(mine, ghost)) return false;
    }
    return false;
  }

  // La explosión al interceptar un buscador debe quedar al otro lado del muro.
  function fragmentCover(pose, impact, ticks) {
    return world.maze.reachable.map(center).find(c =>
      distanceBetween(c, pose) < 2 * world.maze.scale && shieldsHull(impact, c) &&
      canReachShelter(pose, impact, c, ticks, 0));
  }

  // Ensaya el cruce completo. La espoleta necesita seis pasos después de soltar la mina.
  function mineCrossing(tank, mine, rivals, threat = null) {
    if (!tank.boost?.charges || world.simulationStep < tank.boost.readyAt) return null;
    const heading = angleTo(tank, mine);
    let best = null;
    for (const bend of [0, 18, -18, 24, -24, 30, -30, 40, -40]) {
      for (const start of [2, 1, 3, 4]) {
        const route = [], ghost = { ...tank };
        const crossed = new Set(), lastContact = new Map();
        for (let tick = 0; tick < boostTicks; tick++) {
          const turn = Math.min(90, Math.abs(bend) * Math.max(0, tick - start));
          const angle = normalizeAngle(heading + Math.sign(bend) * turn);
          route.push(angle);
          if (!boostStep(ghost, angle, tick) || rivals.some(rival => (rival !== threat && exposedTo(ghost, rival)) ||
              distanceBetween(ghost, rival) < 0.5 * world.maze.scale)) break;
          for (const other of world.mines) {
            if (!onMine(other, ghost)) continue;
            crossed.add(other);
            if (tick - (lastContact.get(other) ?? tick) <= 1) lastContact.set(other, tick);
          }
          if ([...crossed].some(m => m.active || (tick - lastContact.get(m) >= 6 && !shieldsHull(m, ghost)))) break;
          if (tick !== boostTicks - 1 || !crossed.has(mine)) continue;
          if ([...crossed].some(m => onMine(m, ghost) ||
              (!shieldsHull(m, ghost) && !(threat && distanceBetween(m, ghost) > world.maze.scale)))) continue;
          const clearance = Math.min(...Array.from(crossed, m => distanceBetween(m, ghost)));
          if (clearance <= (best?.clearance ?? 0)) continue;
          best = { route, crossed, clearance };
        }
      }
    }
    if (!best) return null;
    tank.crossingMines = best.crossed;
    return { dash: true, heading: best.route[0], route: best.route, defensive: true };
  }

  // Explora arcos cortos con el casco real. Los ángulos se recalculan en cada
  // tramo, de modo que una salida puede cambiar de lado entre dos minas.
  function weaveThroughMines(tank, path, rivals, threat = null) {
    if (path.length < 2) return null;
    const size = world.maze.scale;
    const first = center(path[0]), next = center(path[1]);
    const axis = angleTo(first, next), dir = directionFromAngle(axis);
    const along = p => ((p.x - first.x) * dir.x + (p.y - first.y) * dir.y) / size;
    const across = p => ((p.y - first.y) * dir.x - (p.x - first.x) * dir.y) / size;
    const start = along(tank);
    let limit = 1.24;
    for (const node of path.slice(2, 4)) {
      const point = center(node);
      if (Math.abs(across(point)) > 0.1) break;
      limit = along(point) + 0.24;
    }
    const mines = world.mines.filter(m => distanceBetween(m, tank) < 4 * size);
    const lineMines = mines.filter(m => along(m) >= start - 0.28 && along(m) < limit && Math.abs(across(m)) < 0.52);
    if (!lineMines.length) return null;
    const end = Math.min(limit, Math.max(0.83, ...lineMines.map(m => along(m) + 0.35)));
    if (end <= start + 0.25) return null;
    let candidates = [{ pose: tank, steps: [], score: 0 }];
    for (let depth = 0; depth < 20; depth++) {
      const poses = new Map();
      for (const candidate of candidates) for (const angle of [0, -23, 23, -48, 48, -70, 70]) {
        const pose = { ...candidate.pose };
        physics.projections?.fork(candidate.pose, pose);
        const steps = [];
        let score = candidate.score;
        for (let i = 0; i < 3; i++) {
          const turn = clamp(normalizeAngle(axis + angle - pose.angle), -8, 8);
          const remaining = Math.abs(normalizeAngle(axis + angle - pose.angle));
          const input = { aim: pose.angle + turn, forward: remaining < 70,
            throttle: Math.max(0.4, Math.cos(remaining * RADIANS_PER_DEGREE)) };
          moveTank(pose, input, true);
          if (mines.some(m => onMine(m, pose)) || rivals.some(r => r !== threat && exposedTo(pose, r))) break;
          steps.push(input);
          score += Math.abs(turn) * 0.0015 + (pose.turnBlocked || pose.stuck ? 0.06 : 0);
        }
        if (steps.length !== 3 || Math.abs(across(pose)) > 0.62) continue;
        const progress = along(pose);
        const cost = score + Math.abs(across(pose)) * 0.14 + Math.abs(normalizeAngle(axis - pose.angle)) / 400 - progress;
        const result = { pose, steps: candidate.steps.concat(steps), score, cost };
        const key = [Math.round(progress * 20), Math.round(across(pose) * 24), Math.round(pose.angle / 14)].join(',');
        if (!poses.has(key) || cost < poses.get(key).cost) poses.set(key, result);
      }
      candidates = [...poses.values()].sort((a, b) => a.cost - b.cost).slice(0, 12);
      const winner = candidates.find(({ pose }) => along(pose) >= end &&
        (!threat || distanceBetween(pose, threat) > distanceBetween(tank, threat)));
      if (winner) {
        tank.mineRun = { steps: winner.steps, threat };
        return tank.mineRun.steps.shift();
      }
      if (!candidates.length) break;
    }
    return null;
  }

  // Ensaya una trayectoria lateral completa. A pie solo se admite una
  // activación si el casco llega a cubierto antes de la primera esquirla.
  function passageOnFoot(tank, mine, path, rivals, allowContact = false, threat = null) {
    const size = world.maze.scale;
    const destination = center(path[Math.min(3, path.length - 1)]);
    const heading = angleTo(tank, mine);
    const d = directionFromAngle(heading);
    let best;
    for (const side of [-0.43, 0.43, -0.57, 0.57, -0.32, 0.32, -0.2, 0.2, 0]) {
      const ghost = { ...tank }, steps = [];
      let touched, released = 0;
      for (let i = 0; i < 42; i++) {
        const along = ((ghost.x - mine.x) * d.x + (ghost.y - mine.y) * d.y) / size;
        const forward = Math.max(0.38, -along - 0.32);
        const target = along > 0.28 ? routeTank(ghost, destination) : {
          x: mine.x + size * ((along + forward) * d.x - side * d.y),
          y: mine.y + size * ((along + forward) * d.y + side * d.x),
        };
        const delta = normalizeAngle(angleTo(ghost, target) - ghost.angle);
        const input = { left: delta < -5, right: delta > 5, forward: Math.abs(delta) < 26 };
        moveTank(ghost, input, true);
        if (rivals.some(r => r !== threat && exposedTo(ghost, r))) break;
        const contacts = world.mines.filter(m => onMine(m, ghost));
        if (contacts.length > (allowContact ? 1 : 0) || contacts.some(m => m !== mine || m.active || released)) break;
        if (contacts.length) touched = mine;
        else if (touched) released++;
        steps.push(input);
        if (touched && released >= 6 && !shieldsHull(mine, ghost) &&
            distanceBetween(mine, ghost) <= (12 + 8.5 * (released - 5)) * worldScale()) break;
        if (along < 0.38 || (threat && distanceBetween(ghost, threat) <= distanceBetween(tank, threat))) continue;
        if (touched && (!released || (!shieldsHull(mine, ghost) && !(threat && released >= 5)))) continue;
        const exposed = touched && !shieldsHull(mine, ghost);
        const score = steps.length + (touched ? 60 : 0) + distanceBetween(ghost, destination) / size +
          (exposed ? 45 - 4 * distanceBetween(mine, ghost) / size : 0);
        if (!best || score < best.score) best = { steps, score, touched, threat };
        break;
      }
    }
    if (!best) return null;
    tank.mineRun = best;
    return best.steps.shift();
  }

  // Ambos planes de despeje comprueban primero si el casco puede pasar por
  // el borde sin tocar la mina. Comparten el resultado durante unos pasos.
  function tryMineGap(tank, mine, path, rivals) {
    if (path.length < 2 || (tank.mineGap?.mine === mine &&
        world.simulationStep < tank.mineGap.until &&
        distanceBetween(tank, tank.mineGap) < 0.16 * world.maze.scale &&
        Math.abs(normalizeAngle(tank.angle - tank.mineGap.angle)) < 18)) return null;
    tank.mineGap = { mine, x: tank.x, y: tank.y, angle: tank.angle, until: world.simulationStep + 14 };
    return weaveThroughMines(tank, path, rivals) || passageOnFoot(tank, mine, path, rivals);
  }

  // Caminar de ida y vuelta reinicia el detector de inmovilidad. Mide también
  // el mejor número de celdas pendientes hasta la primera mina del recorrido.
  function breakMineLoop(tank, enemy, rivals) {
    const tick = world.simulationStep, size = world.maze.scale;
    if (!world.advancedCollisions || tank.weapon !== 'bullet' || !world.mines.length ||
        world.roundEndTicks || tank.mineRetreat?.shot || tank.mineRun?.steps.length ||
        world.beams.length || world.bullets.some(p => distanceBetween(p, tank) < 4 * size) ||
        rivals.some(r => exposedTo(tank, r)) || world.mines.some(m => m.active && distanceBetween(m, tank) < 3 * size)) {
      tank.clearance = null;
      return null;
    }
    const path = findPath(cell(tank), cell(enemy));
    let mine, index;
    for (let i = 0; i < path.length; i++) {
      mine = world.mines.find(m => {
        const c = cell(m);
        return m.age >= 20 && !m.active && c.x === path[i].x && c.y === path[i].y;
      });
      if (mine) { index = i; break; }
    }
    if (!mine) { tank.clearance = null; return null; }
    let plan = tank.clearance;
    if (plan?.mine !== mine || (!plan.post && index < plan.best) || tick > plan.until) {
      plan = tank.clearance = { mine, best: index, since: tick, until: tick + 210 };
    }
    if (tick - plan.since < 65 || tick < tank.boost?.fireAt ||
        world.bullets.filter(p => p.owner === tank && p.kind === 'bullet').length >= world.bulletLimit) return null;
    if (!plan.post) {
      const gap = tryMineGap(tank, mine, path, rivals);
      if (gap) {
        tank.clearance = null;
        return gap;
      }
      // Solo se consideran posiciones accesibles antes de cruzar el campo minado.
      for (const c of path.slice(0, index)) {
        const pos = center(c);
        const gap = distanceBetween(pos, mine);
        if (gap < 0.95 * size || gap > 4 * size || !lineOfSight(pos.x, pos.y, mine.x, mine.y)) continue;
        if (world.mines.some(m => m !== mine && touchesPath(m, [pos, mine], 0.15 * size))) continue;
        plan.post = pos;
        break;
      }
      if (!plan.post) return null;
      tank.mineRun = tank.minePost = tank.mineRetreat = null;
      if (tank.recovery) tank.recovery.search = tank.recovery.target = null;
    }
    if (distanceBetween(tank, plan.post) > 0.13 * size) {
      const delta = normalizeAngle(angleTo(tank, routeTank(tank, plan.post)) - tank.angle);
      const drive = { left: delta < -5, right: delta > 5, forward: Math.abs(delta) < 18 };
      const ghost = { ...tank };
      moveTank(ghost, drive, true);
      if (world.mines.some(m => onMine(m, ghost))) return null;
      return drive;
    }
    const delta = normalizeAngle(angleTo(tank, mine) - tank.angle);
    const aim = { aim: tank.angle + clamp(delta, -10, 10) };
    if (Math.abs(delta) > 10 || tank.trigger) return aim;
    const pose = { ...tank };
    moveTank(pose, aim, true);
    const nose = muzzle(pose);
    if (Math.abs(normalizeAngle(angleTo(nose, mine) - pose.angle)) > 2 ||
        !lineOfSight(nose.x, nose.y, mine.x, mine.y)) return null;
    const flight = Math.floor((distanceBetween(nose, mine) / worldScale() - 6) / 4.5);
    const shelter = fragmentCover(pose, mine, flight);
    if (shelter) {
      tank.mineRetreat = { shelter, until: tick + flight + 40, shot: true };
    } else {
      const escape = fragmentEscape(pose, mine, flight, rivals);
      if (!escape) return null;
      tank.mineRetreat = { escape, until: tick + escape.length, shot: true };
    }
    tank.clearance = null;
    return { ...aim, fire: true };
  }

  // Gana distancia durante el vuelo y vira para salir de la línea radial.
  // Una vez visibles las esquirlas, dodgeInput corrige la maniobra en vivo.
  function fragmentEscape(pose, mine, flight, rivals) {
    let best, score = 0;
    const size = world.maze.scale;
    for (const side of ['left', 'right']) {
      for (const turnAt of [0, 3, Math.floor(flight / 2), flight]) {
        const ghost = { ...pose }, steps = [];
        for (let i = 0; i < flight + 12; i++) {
          const command = { back: true, [side]: i >= turnAt && i < turnAt + 7 };
          moveTank(ghost, command, true);
          if (world.mines.some(m => onMine(m, ghost)) || rivals.some(r => exposedTo(ghost, r))) break;
          steps.push(command);
          const gap = distanceBetween(ghost, mine);
          // También sirve la protección parcial del recodo si el casco completo
          // queda oculto antes del impacto, aunque no llegue al centro de la celda.
          if (shieldsHull(mine, ghost)) {
            while (steps.length < flight + 40) steps.push({});
            return steps;
          }
          if (i < flight || gap > (12 + 8.5 * (i - flight + 1)) * worldScale()) continue;
          const lateral = Math.abs(Math.sin(normalizeAngle(angleTo(mine, ghost) - angleTo(mine, pose)) * RADIANS_PER_DEGREE)) * gap;
          const value = gap + lateral;
          if (gap > size && lateral > 0.15 * size && value > score) {
            best = steps;
            score = value;
          }
          break;
        }
      }
    }
    return best;
  }

  // Si nos acorralan, busca primero un pasillo libre que aumente la separación.
  function escapePressure(tank, rivals) {
    const size = world.maze.scale;
    if (!world.mines.length || tank.mineRun || world.simulationStep < tank.fleeUntil || tank.mineRetreat?.shot || tank.beam || tank.missile ||
        tank.brake || world.roundEndTicks || world.beams.length || world.bullets.some(p => distanceBetween(p, tank) < 2 * size)) return;
    const threat = rivals.find(r => {
      const prev = world.displayPoses?.get(r);
      return exposedTo(tank, r) || (prev && distanceBetween(tank, r) < 2.5 * size &&
        distanceBetween(tank, prev) > distanceBetween(tank, r) && lineOfSight(tank.x, tank.y, r.x, r.y));
    });
    if (!threat || !world.mines.some(m => distanceBetween(m, tank) < 1.8 * size)) return;
    const here = cell(tank);
    const exits = world.maze.reachable.filter(c => Math.abs(c.x - here.x) + Math.abs(c.y - here.y) === 1)
      .map(center).filter(p => lineOfSight(tank.x, tank.y, p.x, p.y) && distanceBetween(p, threat) > distanceBetween(tank, threat))
      .sort((a, b) => distanceBetween(b, threat) - distanceBetween(a, threat));
    const choices = [];
    for (const exit of exits) {
      const mine = world.mines.filter(m => touchesPath(m, [tank, exit], 0.43 * size))
        .sort((a, b) => distanceBetween(a, tank) - distanceBetween(b, tank))[0];
      if (!mine) {
        // Verifica también el giro hasta la salida sin minas. Una esquina
        // visible desde el centro puede frenar el cañón al girar.
        const ghost = { ...tank }, steps = [];
        for (let i = 0; i < 30; i++) {
          const input = towardShelter(ghost, exit);
          moveTank(ghost, input, true);
          if (world.mines.some(m => onMine(m, ghost)) || rivals.some(r => r !== threat && exposedTo(ghost, r))) break;
          steps.push(input);
          if (distanceBetween(ghost, exit) < 0.2 * size && distanceBetween(ghost, threat) > distanceBetween(tank, threat) + size * 0.2) {
            tank.mineRun = { steps, threat };
            return steps.shift();
          }
        }
        continue;
      }
      if (mine.active) continue;
      const path = [here, cell(exit)];
      const gap = weaveThroughMines(tank, path, rivals, threat) || passageOnFoot(tank, mine, path, rivals, false, threat);
      if (gap) return gap;
      choices.push({ mine, path });
    }
    for (const { mine, path } of choices) {
      const run = mineCrossing(tank, mine, rivals, threat) || passageOnFoot(tank, mine, path, rivals, true, threat);
      if (run) return run;
    }
  }

  // En un callejón, llegar al centro de la siguiente celda puede obligar
  // a pasar por la mina. Además de rebasarla en línea recta, busca
  // las aberturas laterales de la celda de salida.
  function* searchPocket(tank, mine, here, exit) {
    const size = world.maze.scale;
    const origin = center(here), opening = center(exit);
    const axis = directionFromAngle(angleTo(origin, opening));
    const forward = p => ((p.x - origin.x) * axis.x + (p.y - origin.y) * axis.y) / size;
    const lateral = p => ((p.y - origin.y) * axis.x - (p.x - origin.x) * axis.y) / size;
    const goal = Math.max(0.82, forward(mine) + 0.37);
    const commands = [{ left: true }, { right: true }];
    for (const drive of ['forward', 'back']) {
      commands.push({ [drive]: true }, { [drive]: true, left: true }, { [drive]: true, right: true });
    }
    const sideOpenings = world.maze.reachable.filter(c =>
      Math.abs(c.x - exit.x) + Math.abs(c.y - exit.y) === 1 &&
      Math.abs(lateral(center(c))) > 0.5 && findPath(exit, c).length === 2);
    let sides = [-1, 1].map(sign => {
      const opening = sideOpenings.find(c => lateral(center(c)) * sign > 0);
      return { sign, opening, candidates: [{ pose: tank, steps: [] }], seen: new Set() };
    });
    for (let depth = 0; depth < 26; depth++) {
      const exits = [];
      for (const side of sides) {
        const next = [];
        for (const { pose, steps } of side.candidates) for (const input of commands) {
          const ghost = { ...pose };
          physics.projections?.fork(pose, ghost);
          moveTank(ghost, input, true);
          if (world.mines.some(m => onMine(m, ghost))) continue;
          moveTank(ghost, input, true);
          const progress = forward(ghost), edge = lateral(ghost);
          if (world.mines.some(m => onMine(m, ghost)) || progress < -0.62) continue;
          const at = cell(ghost);
          const throughOpening = at.x === side.opening?.x && at.y === side.opening.y;
          if (Math.abs(edge) > 0.62 && !throughOpening) continue;
          const key = [Math.round(progress * 36), Math.round(edge * 36), Math.round(normalizeAngle(ghost.angle) / 10)].join(',');
          if (side.seen.has(key)) continue;
          side.seen.add(key);
          const route = steps.concat(input, input);
          const cost = side.opening
            ? Math.hypot(1 - progress, 0.72 - edge * side.sign)
            : -progress + Math.abs(edge - side.sign * 0.29) * 0.8;
          if (progress >= goal || (throughOpening && edge * side.sign >= 0.72)) exits.push({ steps: route, cost });
          else next.push({ pose: ghost, steps: route, cost });
        }
        side.candidates = next.sort((a, b) => a.cost - b.cost).slice(0, 14);
      }
      if (exits.length) return exits.sort((a, b) => a.cost - b.cost)[0].steps;
      sides = sides.filter(side => side.candidates.length);
      if (!sides.length) return null;
      yield;
    }
    return null;
  }

  // Proyecta distancias cortas dentro del callejón. Prefiere un muro entre
  // el casco y la mina, incluso antes de que el rival llegue a dispararle.
  function pocketShelter(tank, mine, rivals) {
    const size = world.maze.scale, here = cell(tank);
    const score = pose => distanceBetween(pose, mine) / size +
      (shieldsHull(mine, pose) ? 4 : 0) -
      rivals.filter(rival => exposedTo(pose, rival)).length * 3;
    let best = { pose: tank, score: score(tank), steps: [] };
    for (let offset = 0; offset < 360; offset += 30) {
      const heading = tank.angle + offset, pose = { ...tank }, steps = [];
      for (let tick = 0; tick < 16; tick++) {
        let turn = normalizeAngle(heading - pose.angle);
        const back = Math.abs(turn) > 95;
        if (back) turn = normalizeAngle(turn + 180);
        const input = { aim: pose.angle + clamp(turn, -8, 8),
          back: back && Math.abs(turn) < 42, forward: !back && Math.abs(turn) < 42 };
        moveTank(pose, input, true);
        const cellAt = cell(pose);
        if (cellAt.x !== here.x || cellAt.y !== here.y || world.mines.some(m => onMine(m, pose))) break;
        steps.push(input);
        const value = score(pose) - steps.length * 0.003;
        if (value > best.score + 0.015) best = { pose: { ...pose }, score: value, steps: steps.slice() };
      }
    }
    return best;
  }

  // Una bala que golpeará la mina antes que el tanque ya no sigue en línea
  // recta por el callejón. La respuesta inmediata es alejarse de la explosión.
  function shotsIntoPocketMine(tank, mine) {
    const blocked = new Set();
    if (!world.advancedCollisions) return blocked;
    const scale = worldScale();
    for (const shot of world.bullets) {
      if (shot.stuck || isGuidedMissile(shot) || !['bullet', 'gatling'].includes(shot.kind) ||
          distanceBetween(shot, mine) > 100 * scale) continue;
      const ghost = { ...shot }, radius = (RADII.mine + RADII[shot.kind]) * scale;
      for (let i = 0; i < Math.min(shot.life, 14) * 7; i++) {
        if (advanceProjectile(ghost, shot.speed * scale / 7) || projectileHitsTank(ghost, tank)) break;
        if (distanceBetween(ghost, mine) <= radius) {
          blocked.add(shot);
          break;
        }
      }
    }
    return blocked;
  }

  // Tras la detonación ya conocemos la dirección de las esquirlas.
  // Evalúa también giros sin desplazamiento cuando queda poco margen lateral.
  function escapePocketFragments(tank, origin) {
    const horizon = 10, size = world.maze.scale;
    const paths = world.bullets.filter(p => !p.stuck && distanceBetween(p, tank) < 2.5 * size)
      .map(p => forecastBullet(p, horizon));
    if (!paths.length) return {};
    const actions = [{}, { left: true }, { right: true }];
    for (const drive of ['forward', 'back']) actions.push({ [drive]: true },
      { [drive]: true, left: true }, { [drive]: true, right: true });
    let candidates = [{ pose: tank, input: {}, cost: 0 }];
    for (let i = 0; i < horizon; i++) {
      const poses = new Map();
      for (const candidate of candidates) for (const action of actions) {
        const pose = { ...candidate.pose };
        moveTank(pose, action, true);
        if (world.mines.some(m => onMine(m, pose))) continue;
        let cost = candidate.cost;
        for (const path of paths) {
          const point = path[i];
          if (!point) continue;
          if (projectileHitsTank(point, pose)) cost += 30 / (1 + i * 0.15);
          cost += Math.max(0, 0.36 - distanceBetween(point, pose) / size) / (1 + i);
        }
        const key = [Math.round(pose.x * 48 / size), Math.round(pose.y * 48 / size),
          Math.round(normalizeAngle(pose.angle) / 6)].join(',');
        if (cost < (poses.get(key)?.cost ?? Infinity)) poses.set(key, { pose, cost, input: i ? candidate.input : action });
      }
      if (!poses.size) break;
      candidates = [...poses.values()].sort((a, b) => {
        const risk = value => value.cost + Math.max(0, distanceBetween(tank, origin) - distanceBetween(value.pose, origin)) / size * 0.15;
        return risk(a) - risk(b);
      }).slice(0, 24);
    }
    return candidates[0].input;
  }

  function defendPocket(tank, enemy, rivals) {
    const tick = world.simulationStep, size = world.maze.scale;
    const former = tank.minePocket;
    if (former?.danger && !world.mines.includes(former.mine) && !former.finishedAt) former.finishedAt = tick + 18;
    if (former?.finishedAt > tick && !tank.beam && !tank.missile && !world.roundEndTicks) {
      return escapePocketFragments(tank, former.mine);
    }
    if (!world.mines.length || tank.beam || tank.missile || tank.bomb || tank.brake || world.roundEndTicks ||
        tank.mineRun || tank.mineRetreat?.shot) {
      tank.minePocket = null;
      return null;
    }
    const here = cell(tank);
    const exits = world.maze.reachable.filter(c => Math.abs(c.x - here.x) + Math.abs(c.y - here.y) === 1 &&
      findPath(here, c).length === 2);
    const exit = exits.length === 1 && exits[0];
    const mine = exit && world.mines.find(m => m.age >= 20 && distanceBetween(tank, m) < 1.55 * size &&
      touchesPath(m, [center(here), center(exit)], 0.36 * size));
    if (!mine || (cell(enemy).x === here.x && cell(enemy).y === here.y)) {
      tank.minePocket = null;
      return null;
    }
    let plan = tank.minePocket;
    if (plan?.mine !== mine || plan.x !== here.x || plan.y !== here.y) {
      plan = tank.minePocket = { mine, x: here.x, y: here.y, search: searchPocket(tank, mine, here, exit) };
    }
    const blockedShots = shotsIntoPocketMine(tank, mine);
    const danger = mine.active || blockedShots.size || world.beams.length || world.bullets.some(p => !p.stuck &&
      distanceBetween(p, tank) < 2.8 * size);
    const label = name => {
      tank.recoveryInfo = { label: name, ms: 0, charges: tank.boost?.charges ?? 0,
        mines: world.mines.length, globalMines: true };
    };
    if (!danger && plan.search) {
      const result = plan.search.next();
      if (result.done) {
        plan.search = null;
        if (result.value) {
          tank.mineRun = { steps: result.value };
          label('Salir por el borde');
          return tank.mineRun.steps.shift();
        }
      } else {
        label('Probar ambos lados');
        return {};
      }
    }

    if (!danger && world.advancedCollisions && tank.weapon === 'mine') {
      const drop = leaveCharges(tank, enemy);
      if (drop) {
        tank.leaveMineUntil = 0;
        tank.mineExit = tank.minePost = null;
        label('Recuperar cañón para despejar');
        return drop;
      }
    }

    if (tick >= (plan.shelterAt ?? 0) || !plan.shelter || (danger && !plan.danger)) {
      plan.shelter = pocketShelter(tank, mine, rivals);
      plan.shelterAt = tick + 16;
    }
    plan.danger = danger;
    if (!danger && world.advancedCollisions && tank.weapon === 'bullet' && tick >= (tank.boost?.fireAt ?? 0) &&
        shieldsHull(mine, plan.shelter.pose) && lineOfSight(tank.x, tank.y, mine.x, mine.y) &&
        world.bullets.filter(p => p.owner === tank && p.kind === 'bullet').length < world.bulletLimit) {
      const aim = { aim: tank.angle + clamp(normalizeAngle(angleTo(tank, mine) - tank.angle), -8, 8) };
      const pose = { ...tank };
      moveTank(pose, aim, true);
      const nose = muzzle(pose), dir = directionFromAngle(pose.angle);
      const gap = distanceBetween(nose, mine);
      const flight = Math.max(0, Math.floor((gap / worldScale() - 6) / 4.5));
      if (!world.mines.some(m => onMine(m, pose)) &&
          canReachShelter(pose, mine, plan.shelter.pose, flight, 0)) {
        label('Despejar desde cobertura');
        if (!tank.trigger && lineOfSight(nose.x, nose.y, mine.x, mine.y) &&
            touchesPath(mine, [nose, { x: nose.x + gap * dir.x, y: nose.y + gap * dir.y }], 5 * worldScale())) {
          tank.mineRetreat = { shelter: plan.shelter.pose, until: tick + flight + 40, shot: true };
          return { ...aim, fire: true };
        }
        if (Math.abs(normalizeAngle(pose.angle - tank.angle)) > 0.1 || tank.trigger) return aim;
      }
    }

    const retreat = plan.shelter.steps[0] ?? {};
    const incoming = world.beams.length || world.bullets.some(p => !p.stuck && !blockedShots.has(p) &&
      distanceBetween(p, tank) < 2.8 * size);
    const safe = incoming ? dodgeInput(tank, retreat, blockedShots) : retreat;
    const ghost = { ...tank };
    moveTank(ghost, safe, true);
    label('Defender callejón minado');
    if (world.mines.some(m => onMine(m, ghost)) || (safe !== retreat && distanceBetween(ghost, mine) < 0.42 * size)) return {};
    if (safe === retreat) plan.shelter.steps.shift();
    else {
      plan.shelterAt = tick;
    }
    if (plan.search && (distanceBetween(ghost, tank) > 0.03 * size ||
        Math.abs(normalizeAngle(ghost.angle - tank.angle)) > 0.1)) plan.search = searchPocket(ghost, mine, here, exit);
    return safe;
  }

  // Interrumpe el plan si cambia el peligro o aparece una mina nueva.
  function clearMinedPassage(tank, goal, rivals) {
    const tick = world.simulationStep;
    if (tank.mineRun) {
      const { steps, touched, threat } = tank.mineRun;
      if (steps.length && !world.beams.length && !world.bullets.some(p => distanceBetween(p, tank) < 2 * world.maze.scale)) {
        const ghost = { ...tank };
        moveTank(ghost, steps[0], true);
        if (!world.mines.some(m => m !== touched && onMine(m, ghost)) &&
            !rivals.some(r => r !== threat && exposedTo(ghost, r))) return steps.shift();
      }
      tank.mineRun = null;
      // Tras liberar la espoleta, mantener la velocidad hasta ver la metralla.
      // Recalcular cada paso para poder virar en cuanto se conozca su dirección.
      if (threat && touched?.active) {
        tank.fleeUntil = tick + 12;
        return dodgeInput(tank, { forward: true });
      }
    }
    if (tank.mineRetreat) {
      if (tick <= tank.mineRetreat.until) {
        const retreat = tank.mineRetreat;
        const escape = dodgeInput(tank, retreat.escape ? retreat.escape.shift() : towardShelter(tank, retreat.shelter));
        return chooseBoost(tank, rivals, null, escape, false) || escape;
      }
      tank.mineRetreat = null;
    }
    if (!world.mines.length || tank.beam || tank.missile || tank.bomb || tank.brake || world.roundEndTicks) return null;
    const size = world.maze.scale;
    if (world.beams.length || world.bullets.some(p => distanceBetween(p, tank) < 3 * size) ||
        rivals.some(rival => exposedTo(tank, rival))) return null;
    if (tank.minePost) {
      const { pos, mine, until } = tank.minePost;
      if (tick < until && world.mines.includes(mine) && distanceBetween(tank, pos) > 0.13 * size &&
          !world.mines.some(m => touchesPath(m, [tank, pos], 0.38 * size))) return towardShelter(tank, pos);
      tank.minePost = null;
      tank.mineWatch = { mine, x: tank.x, y: tank.y, at: tick - 8 };
    }
    const here = cell(tank), end = cell(goal);
    const path = findPath(here, end);
    const armed = world.mines.filter(m => m.age >= 20 && !m.active);
    const mine = armed.filter(m => {
      if (distanceBetween(m, tank) > 2.5 * size) return false;
      const blocked = cell(m);
      const index = path.findIndex(c => c.x === blocked.x && c.y === blocked.y);
      if (index < 0 || index > 3) return false;
      const next = path[1] ? center(path[1]) : goal;
      return index > 0 || touchesPath(m, [tank, next], 0.45 * size);
    }).sort((a, b) => {
      // Una mina pegada a la esquina puede quedar detrás del borde del muro.
      const cost = m => distanceBetween(tank, m) + (lineOfSight(tank.x, tank.y, m.x, m.y) ? 0 : size);
      return cost(a) - cost(b);
    })[0];
    const detour = () => {
      const blocked = new Set(armed.map(m => {
        const c = cell(m);
        return c.x + ',' + c.y;
      }));
      const bypass = findPath(here, end, blocked);
      tank.mineDetour = bypass.length > 1 && path.slice(1).some(c => blocked.has(c.x + ',' + c.y));
      if (tank.mineDetour) {
        const delta = normalizeAngle(angleTo(tank, routeTank(tank, goal, bypass)) - tank.angle);
        const drive = { left: delta < -5, right: delta > 5, forward: Math.abs(delta) < 12 };
        // La ruta gira antes de la mina. Proyectar 24 pasos en línea recta
        // aquí hacía que Laika frenara antes de llegar a la bifurcación.
        const ghost = { ...tank };
        moveTank(ghost, drive, true);
        if (!world.mines.some(m => m.active || onMine(m, ghost)) &&
            !world.bullets.some(p => distanceBetween(p, tank) < 4 * size)) return drive;
        const safe = dodgeInput(tank, drive);
        if (safe.forward || safe.left || safe.right || safe.back || !mine) return safe;
      }
      return null;
    };
    if (!mine && tank.mineDetour) return detour();
    if (!mine) { tank.mineWatch = null; return null; }
    const watch = tank.mineWatch;
    if (watch?.mine !== mine || distanceBetween(watch, tank) > 0.20 * size) {
      tank.mineWatch = { mine, x: tank.x, y: tank.y, at: tick };
      return null;
    }
    const gap = tryMineGap(tank, mine, path, rivals);
    if (gap) return gap;
    if (tick - watch.at < 8 && world.advancedCollisions) return null;
    const visibleMine = lineOfSight(tank.x, tank.y, mine.x, mine.y);
    const shelters = world.maze.reachable.map(center)
      .filter(c => distanceBetween(c, tank) < 2.6 * size && shieldsHull(mine, c) &&
        !world.mines.some(other => distanceBetween(other, c) < 0.48 * size))
      .sort((a, b) => distanceBetween(a, tank) - distanceBetween(b, tank));
    const vaporize = tank.weapon === 'deathRay';
    const canShoot = world.advancedCollisions && !(tick < tank.boost?.fireAt) && (vaporize || ['bullet', 'homing', 'remote', 'frag'].includes(tank.weapon)) &&
      !(tank.weapon === 'bullet' && world.bullets.filter(p => p.owner === tank && p.kind === 'bullet').length >= world.bulletLimit);
    if (canShoot && visibleMine) {
      const delta = normalizeAngle(angleTo(tank, mine) - tank.angle);
      const aim = { aim: normalizeAngle(tank.angle + clamp(delta, -10, 10)) };
      const pose = { ...tank };
      moveTank(pose, aim, true);
      const nose = muzzle(pose, vaporize), direction = directionFromAngle(pose.angle);
      const gap = distanceBetween(nose, mine);
      const ray = vaporize ? traceDeathRay({ ...nose, owner: tank }) :
        [nose, { x: nose.x + direction.x * (gap + size / 4), y: nose.y + direction.y * (gap + size / 4) }];
      if (touchesPath(mine, ray, (vaporize ? 6.5 : 5) * worldScale())) {
        if (tank.trigger) return aim;
        if (vaporize) return { ...aim, fire: true };
        const flight = Math.floor(Math.max(0, gap - 7 * worldScale()) / (4.5 * worldScale()));
        const lock = tank.weapon === 'remote' ? flight + 2 : 0;
        const shelter = shelters.find(c => canReachShelter(pose, mine, c, flight, lock));
        if (shelter) {
          tank.mineRetreat = { shelter, until: tick + flight + 40, shot: true };
          return { ...aim, fire: true };
        }
      } else if (Math.abs(delta) > 1 && Math.abs(normalizeAngle(pose.angle - tank.angle)) > 0.1) {
        return aim;
      }
    }
    // Busca un puesto de tiro con margen de retirada antes de tocar una mina.
    if (canShoot && !vaporize && shelters.length && tick >= (tank.retryShotAt || 0)) {
      tank.retryShotAt = tick + 16;
      for (const offset of [0, 12, -12, 25, -25, 50, -50, 75, -75]) {
        const dir = directionFromAngle(angleTo(mine, tank) + offset);
        for (const length of [1.6, 2.1, 2.5]) {
          const pos = { x: mine.x + size * length * dir.x, y: mine.y + size * length * dir.y };
          if (distanceBetween(pos, tank) < 0.25 * size || distanceBetween(pos, tank) > 2 * size ||
              firstWallImpact(world.maze.wallIndex, tank, pos.x - tank.x, pos.y - tank.y, 0.26 * size) !== null ||
              !lineOfSight(pos.x, pos.y, mine.x, mine.y) ||
              world.mines.some(m => touchesPath(m, [tank, pos], 0.42 * size))) continue;
          const pose = { ...tank, ...pos, angle: angleTo(pos, mine) };
          const gap = distanceBetween(muzzle(pose), mine);
          const flight = Math.floor((gap / worldScale() - 7) / 4.5);
          if (!shelters.some(c => canReachShelter(pose, mine, c, flight, tank.weapon === 'remote' ? flight + 2 : 0))) continue;
          tank.minePost = { pos, mine, until: tick + 50 };
          return towardShelter(tank, pos);
        }
      }
    }
    const bypass = detour();
    if (bypass) return bypass;
    if (visibleMine) {
      const cross = mineCrossing(tank, mine, rivals);
      if (cross) return cross;
      const walk = passageOnFoot(tank, mine, path, rivals, true);
      if (walk) return walk;
    }
    // Si el pasillo no deja margen, retrocede para tomar otro ángulo de tiro
    // o terminar de colocar las cargas disponibles lejos del atasco.
    const fallback = world.maze.reachable.map(center).filter(c =>
      distanceBetween(c, tank) > 0.45 * size && distanceBetween(c, tank) < 1.6 * size &&
      distanceBetween(c, mine) > distanceBetween(tank, mine) + 0.2 * size &&
      lineOfSight(tank.x, tank.y, c.x, c.y) && !world.mines.some(m => touchesPath(m, [tank, c], 0.4 * size)) &&
      !rivals.some(r => exposedTo(c, r))).sort((a, b) => distanceBetween(a, tank) - distanceBetween(b, tank))[0];
    if (fallback) {
      tank.mineRetreat = { shelter: fallback, until: tick + 15 };
      if (tank.weapon === 'mine') tank.mineExit = fallback;
      return towardShelter(tank, fallback);
    }
    return null;
  }

  // El buscador recorre 50 pasos libres. Calcula desde dónde elegirá
  // blanco y busca salidas que aumenten la distancia por pasillos.
  function seekerRetreat(tank, rivals) {
    const missile = tank.missile;
    if (missile?.kind !== 'homing') return null;
    const remaining = Math.max(0, 50 - missile.age);
    if (!remaining && missile.target !== tank) return null;
    if (world.beams.length || world.bullets.some(p => p !== missile && distanceBetween(p, tank) < 4 * world.maze.scale)) return null;
    const origin = cell(remaining ? forecastBullet(missile, remaining).at(-1) : missile);
    const here = cell(tank);
    const route = findPath(origin, here);
    const enemyDistance = Math.min(...rivals.map(rival => findPath(origin, cell(rival)).length));
    // Reserva margen para el desplazamiento del jugador durante el vuelo.
    if (!missile.launchSite) missile.launchSite = { x: tank.x, y: tank.y };
    const traveled = distanceBetween(tank, missile.launchSite) / world.maze.scale;
    if (route.length >= enemyDistance + 1 && (traveled >= 0.8 || missile.age > 14)) return null;
    const size = world.maze.scale;
    let best = null, score = -Infinity;
    for (const c of world.maze.reachable) {
      if (Math.abs(c.x - here.x) + Math.abs(c.y - here.y) !== 1) continue;
      const exit = center(c);
      if (findPath(here, c).length !== 2 || findPath(origin, c).length < route.length) continue;
      if (world.mines.some(m => distanceBetween(m, exit) < size * 0.5)) continue;
      if (rivals.some(rival => exposedTo(exit, rival))) continue;
      const turn = Math.abs(normalizeAngle(angleTo(tank, exit) - tank.angle));
      const cover = rivals.every(rival => !lineOfSight(exit.x, exit.y, rival.x, rival.y));
      const value = distanceBetween(exit, missile.launchSite) / size + (cover ? 0.5 : 0) - Math.min(turn, 180 - turn) / 90;
      if (value > score) {
        best = exit;
        score = value;
      }
    }
    return best && towardShelter(tank, best);
  }

  // El cupo cuenta las minas de todos los jugadores desde el lanzamiento.
  function crowded() {
    const area = world.maze.width * world.maze.height;
    const limit = area <= 36 ? 0 : area <= 64 ? 3 : 6;
    return world.mines.length >= limit;
  }

  function acceptsCrate(tank, crate) {
    return crate.type !== 'mine' || (!crowded() && crate.droppedBy !== tank);
  }

  // Devuelve las cargas a una caja en la esquina libre más apartada de la salida.
  function leaveCharges(tank, enemy) {
    const size = world.maze.scale;
    const here = cell(tank), middle = center(here);
    const next = findPath(here, cell(enemy))[1];
    const exit = next ? center(next) : enemy;
    let best, score = -Infinity;
    for (const dx of [-0.27, 0.27]) for (const dy of [-0.27, 0.27]) {
      const spot = { x: middle.x + dx * size, y: middle.y + dy * size };
      if ([...world.mines, ...world.crates].some(m => distanceBetween(m, spot) < 0.35 * size)) continue;
      const value = distanceBetween(exit, spot) + distanceBetween(tank, spot);
      if (value > score) { score = value; best = spot; }
    }
    if (best) return { dropMines: best };
    return null;
  }

  // Deja la mina en el recorrido que el rival ya está siguiendo y conserva
  // la retirada. La predicción usa el tiempo de armado y el rebote reales.
  function mineForPursuer(tank, rivals) {
    const prior = tank.pursuitSample;
    const now = world.simulationStep;
    tank.pursuitSample = { tick: now, positions: new Map(rivals.map(r => [r, { x: r.x, y: r.y }])) };
    const tracking = prior?.tick === now - 1;
    const size = world.maze.scale;
    const pursuer = rivals.find(rival => {
      const previous = tracking ? prior.positions.get(rival) : null;
      const gap = distanceBetween(tank, rival);
      return gap > 1.7 * size && gap < 3.25 * size &&
        (!tracking || (previous && distanceBetween(tank, previous) > gap + 0.1 * worldScale())) &&
        Math.abs(normalizeAngle(angleTo(rival, tank) - rival.angle)) < 20 &&
        Math.abs(normalizeAngle(angleTo(tank, rival) + 180 - tank.angle)) < 24 &&
        lineOfSight(tank.x, tank.y, rival.x, rival.y);
    });
    if (!pursuer || tank.trigger) return null;
    const retreat = dodgeInput(tank, { forward: true });
    if (!retreat.forward || retreat.back) return null;
    if (!tracking) return retreat;
    const pose = { ...tank };
    moveTank(pose, retreat, true);
    const mine = { x: pose.x, y: pose.y, angle: pose.angle + 180 };
    let speed = 5.5 * worldScale();
    for (let i = 0; i < 20; i++, speed *= 0.75) {
      for (let sub = 0; sub < 7; sub++) if (advanceProjectile(mine, speed / 7)) return null;
    }
    if (world.mines.some(m => distanceBetween(m, mine) < 0.65 * size) ||
        Math.abs(normalizeAngle(angleTo(pursuer, mine) - pursuer.angle)) > 9) return null;
    const pace = Math.min(4 * worldScale(), distanceBetween(pursuer, prior.positions.get(pursuer)));
    if (distanceBetween(pursuer, mine) < 20 * pace + size * 0.3 ||
        !lineOfSight(pursuer.x, pursuer.y, mine.x, mine.y)) return null;
    for (let i = 0; i < 8; i++) {
      moveTank(pose, retreat, true);
      if (world.mines.some(m => onMine(m, pose))) return null;
    }
    if (distanceBetween(pose, tank) < 0.42 * size) return null;
    return { ...retreat, fire: true };
  }

  // Tras la última baja, la espoleta solo empieza a contar al perder contacto.
  // Evalúa movimientos cortos con el mismo casco que comprueba ese contacto.
  function surviveEndMine(tank) {
    const mines = world.mines.filter(m => m.age >= 20 && !teammates(m.owner, tank));
    const held = mines.filter(m => !m.fuse && onMine(m, tank));
    const burning = mines.filter(m => m.fuse && distanceBetween(m, tank) < 3 * world.maze.scale);
    if (!held.length && !burning.length) return dodgeInput(tank, {});
    const scale = worldScale(), size = world.maze.scale, horizon = 16;
    const nearby = world.bullets.filter(p => !p.stuck && distanceBetween(p, tank) < 4 * size);
    const paths = nearby.filter(p => !isGuidedMissile(p)).map(p => forecastBullet(p, horizon));
    const guided = missileForecast(tank, nearby.filter(isGuidedMissile));
    const rays = forecastEnemyBeams(tank);
    const headings = Array.from({ length: 12 }, (_, i) => tank.angle + i * 30);
    const motions = [{}, { left: true }, { right: true }, { forward: true }, { back: true }];
    for (const side of ['left', 'right']) {
      motions.push({ forward: true, [side]: true }, { back: true, [side]: true });
    }

    function evaluate(steer, heading, stay) {
      const ghost = { ...tank }, released = new Map(burning.map(m => [m, m.fuse]));
      const missiles = guided(), beamRisk = beamRiskFor(rays, tank);
      let cost = 0, first, route = [];
      for (let tick = 0; tick < horizon; tick++) {
        if (heading != null && tick < boostTicks) {
          if (!boostStep(ghost, heading, tick)) return null;
          route.push(heading);
        } else if (steer) {
          const input = steer(ghost, tick);
          first ??= input;
          moveTank(ghost, input, true);
        }
        for (const mine of mines) {
          const contact = onMine(mine, ghost);
          if (contact && !held.includes(mine) && !burning.includes(mine)) return null;
          if (held.includes(mine) && !contact && !released.has(mine)) {
            if (stay) return null;
            released.set(mine, 0);
          }
        }
        for (const [mine, elapsed] of released) {
          released.set(mine, elapsed + 1);
          if (elapsed < 5 || shieldsHull(mine, ghost)) continue;
          const gap = distanceBetween(mine, ghost) / scale;
          // Penaliza quedar dentro del frente posible de la metralla.
          cost += gap <= 12 + 8.5 * (elapsed - 5) ? 24 / (1 + tick * 0.1) : 1 / (1 + gap);
        }
        for (const path of paths) {
          const point = path[tick];
          if (point && projectileHitsTank(point, ghost)) cost += 65 / (1 + tick * 0.1);
        }
        cost += missiles(ghost, tick) * 90;
        if (rays.length) cost += beamRisk(ghost, tick);
      }
      if (heading != null) return { cost, route };
      return { cost, input: first, leavesMine: released.size > burning.length };
    }

    const idle = evaluate(() => ({}), null, true);
    let best = idle;
    if (!best || best.cost > 0) {
      // Después del desplazamiento inicial puede dejar de avanzar y quedarse
      // sobre la mina en la nueva pose, incluso tras girar sobre su eje.
      for (const motion of motions.slice(1)) for (const length of [1, 2, 4, 7]) {
        const choice = evaluate((_, tick) => tick < length ? motion : {}, null, true);
        if (choice && (!best || choice.cost < best.cost)) best = choice;
      }
    }
    if (!best || best.cost > 0) {
      for (const angle of headings) {
        const walk = evaluate(pose => {
          let turn = normalizeAngle(angle - pose.angle);
          const reverse = Math.abs(turn) > 95;
          if (reverse) turn = normalizeAngle(turn + 180);
          return { aim: pose.angle + clamp(turn, -8, 8),
            forward: !reverse && Math.abs(turn) < 40, back: reverse && Math.abs(turn) < 40 };
        }, null, false);
        if (walk && (!best || walk.cost < best.cost)) best = walk;
        if (!tank.boost?.charges || world.simulationStep < tank.boost.readyAt ||
            Math.abs(normalizeAngle(angle - tank.angle)) > 85) continue;
        const dash = evaluate(null, angle, false);
        if (dash && (!best || dash.cost + 0.1 < best.cost)) best = { ...dash, cost: dash.cost + 0.1 };
      }
    }
    const label = best?.route || best?.leavesMine || burning.length ? 'Escapar de la mina' : 'Esquivar sobre la mina';
    tank.recoveryInfo = { label: best === idle && !burning.length ? 'Mantener pisada la mina' : label,
      ms: 0, charges: tank.boost?.charges ?? 0, mines: world.mines.length, globalMines: true };
    if (!best?.route) return best?.input ?? {};
    tank.crossingMines = new Set([...held, ...burning]);
    return { dash: true, heading: best.route[0], route: best.route, defensive: true };
  }

  function laika(t) {
    const p = (t.weapon === 'remote' && t.missile) || t;
    const rivals = world.tanks.filter((tank) => tank !== t && tank.alive);
    let enemy,
      visible,
      bestCost = Infinity;
    for (const rival of rivals) {
      const clear = lineOfSight(p.x, p.y, rival.x, rival.y);
      // Un rival accesible y delante del cañón suele requerir menos tiempo.
      // El pequeño margen evita alternar entre dos blancos casi equivalentes.
      const turn = Math.abs(normalizeAngle(angleTo(p, rival) - (p === t ? t.angle : p.heading)));
      const cover = clear || t.weapon === 'deathRay' ? 0 : 2;
      const mousePriority = t.boost && world.tanks.length >= 3 && rival.mouseControlled && clear ? 0.8 : 0;
      const cost = distanceBetween(p, rival) / world.maze.scale + cover + turn / 180 - (t.focusId === rival.id ? 0.45 : 0) - mousePriority;
      if (cost < bestCost) {
        bestCost = cost;
        enemy = rival;
        visible = clear;
      }
    }
    if (!enemy) return p === t ? surviveEndMine(t) : {};
    if (t.focusId !== enemy.id) p.waypoint = null;
    t.focusId = enemy.id;
    if (p !== t) {
      // Conserva el rumbo hacia la mina durante el corto vuelo del misil de despeje.
      if (t.mineRetreat && world.mines.includes(t.mineWatch?.mine)) return { aim: angleTo(p, t.mineWatch.mine) };
      return guideRemote(t, rivals, enemy);
    }
    const pocket = defendPocket(t, enemy, rivals);
    if (pocket) return pocket;
    const d = distanceBetween(p, enemy) / worldScale();
    const crate =
      t.weapon === 'bullet' &&
      world.crates.filter((c) => c.imagesReady && acceptsCrate(t, c) &&
        (!visible || distanceBetween(c, p) < distanceBetween(enemy, p)))
        .sort((a, b) => distanceBetween(p, a) - distanceBetween(p, b))[0];
    if (p === t && (!t.check || world.simulationStep - t.check.at >= 40)) {
      if (t.check && distanceBetween(t, t.check) < 0.18 * world.maze.scale) {
        t.seekUntil = world.simulationStep + 45;
        t.waypoint = center(cell(t));
      }
      t.check = { x: t.x, y: t.y, at: world.simulationStep };
    }
    let seek = !!crate || (t.weapon !== 'deathRay' && (world.simulationStep < t.seekUntil || !visible));
    const routeGoal = seek ? (p === t && !t.reverse ? routeTank(t, crate || enemy) : route(p, crate || enemy)) : null;
    let goal = routeGoal || enemy;
    let plan;
    const pressing = t.boost && rivals.some(rival => exposedTo(t, rival) || (world.tanks.length >= 3 && rival.mouseControlled && lineOfSight(t.x, t.y, rival.x, rival.y)));
    if (t.boost && !pressing && t.weapon === 'bullet' && !t.beam && !world.roundEndTicks) {
      plan = expertApproach(t, enemy, visible, goal, seek);
      ({ goal, seek } = plan);
    }
    // Con minas busca un pasillo de salida antes de soltar la carga por detrás.
    const holdMines = t.weapon === 'mine' && crowded();
    if (holdMines && !t.mineRun && !(world.simulationStep < t.fleeUntil)) {
      const drop = leaveCharges(t, enemy);
      if (drop) {
        t.mineExit = t.mineRun = t.minePost = t.mineRetreat = null;
        t.leaveMineUntil = 0;
        return drop;
      }
    }
    if (t.weapon === 'mine' && !holdMines && !t.beam && !world.roundEndTicks &&
        !(world.simulationStep < t.boost?.fireAt)) {
      if (!t.trigger && world.advancedCollisions && world.bullets.some(p => distanceBetween(p, t) < 58 * worldScale())) {
        const shield = collisions.mineShield(t, dodgeInput(t, { forward: true }));
        if (shield) {
          t.recoveryInfo = { label: 'Interceptar con mina', ms: 0, mines: world.mines.length, globalMines: true, charges: t.boost?.charges ?? 0 };
          return shield;
        }
      }
      if (!world.bullets.some(p => distanceBetween(p, t) < 3 * world.maze.scale)) {
        const trap = mineForPursuer(t, rivals);
        if (trap) {
          if (!trap.fire) return trap;
          t.leaveMineUntil = world.simulationStep + 20;
          t.recoveryInfo = { label: 'Minar la retirada', ms: 0, mines: world.mines.length, globalMines: true, charges: t.boost?.charges ?? 0 };
          return trap;
        }
      }
    }
    const layingMine = t.weapon === 'mine' && !holdMines && d < 150;
    if (layingMine || world.simulationStep < t.leaveMineUntil) {
      if (!t.mineExit || distanceBetween(t, t.mineExit) < 0.15 * world.maze.scale) {
        const here = cell(t);
        const exits = world.maze.reachable
          .filter((c) => Math.abs(c.x - here.x) + Math.abs(c.y - here.y) === 1)
          .map(center)
          .filter((q) => lineOfSight(t.x, t.y, q.x, q.y));
        // Escapar exige tiempo para girar. Evita ofrecer el costado varios pasos
        // solo para ganar una pequeña ventaja de distancia.
        const exitScore = (exit) => {
          const gap = Math.min(...rivals.map((rival) => distanceBetween(exit, rival))) / world.maze.scale;
          const turn = Math.abs(normalizeAngle(angleTo(t, exit) - t.angle)) / 180;
          const danger = world.mines.some((mine) => distanceBetween(mine, exit) < 0.5 * world.maze.scale);
          return gap - turn - (danger ? 2 : 0);
        };
        t.mineExit = exits.sort((a, b) => exitScore(b) - exitScore(a))[0];
      }
      if (t.mineExit) goal = t.mineExit;
    } else t.mineExit = null;
    if (!seek) p.waypoint = null;
    let delta = normalizeAngle(angleTo(p, goal) - (p === t ? p.angle : p.heading));
    let forward = (seek || d > 100 || layingMine || world.simulationStep < t.leaveMineUntil) && Math.abs(delta) < (seek ? 11 : 35),
      back = false;
    if (p === t) {
      if (t.stuck > 3 || t.turnStall > 5 || t.turnBlocked > 6) {
        t.reverse = 4;
        t.stuck = t.turnStall = t.turnBlocked = 0;
        t.seekUntil = world.simulationStep + 55;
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
    const followingRoute = seek && p === t && goal === routeGoal;
    const leavingMine = layingMine || world.simulationStep < t.leaveMineUntil;
    if (followingRoute && !back && !plan?.hold && !leavingMine && Math.abs(delta) >= 11) {
      easeIntoTurn(t, input, delta);
    }
    if (plan?.hold) input.forward = false;

    if (world.simulationStep < t.boost?.fireAt && visible && !world.roundEndTicks && distanceBetween(t, enemy) < 1.8 * world.maze.scale && !t.reverse && !back) {
      return dodgeInput(t, followRear(t, enemy, rivals));
    }
    const flight = escapePressure(t, rivals);
    if (flight) {
      t.recoveryInfo = { label: 'Escapar del cerco', ms: 0, charges: t.boost?.charges ?? 0,
        mines: world.mines.length, globalMines: true };
      return flight;
    }
    if (world.simulationStep < t.fleeUntil) return dodgeInput(t, { forward: true });
    const clearing = breakMineLoop(t, enemy, rivals);
    if (clearing) {
      t.recoveryInfo = { ...t.recoveryInfo, label: t.mineRun && !t.mineRun.touched ? 'Rodear minas' : 'Despejar ruta',
        ms: 0, charges: t.boost?.charges ?? 0,
        mines: world.mines.length, globalMines: true };
      return clearing;
    }
    const recovery = recover(t, enemy, crate || enemy, rivals, plan?.hold && plan.wait);
    if (recovery) return recovery;
    const interception = !holdMines && collisions.defendPassage(t, rivals, fragmentCover);
    if (interception) {
      t.recoveryInfo.label = 'Interceptar misil';
      return interception;
    }
    const passage = clearMinedPassage(t, crate || enemy, rivals);
    if (passage) {
      if (t.mineRun && !t.mineRun.touched) t.recoveryInfo.label = 'Rodear minas';
      return passage;
    }
    const retreat = seekerRetreat(t, rivals);
    const safe = dodgeInput(t, retreat || input);
    // El modo experto se identifica por el estado de impulso, incluso sin cargas.
    const advanced = t.boost && world.advancedCollisions;
    const counter = t.boost && collisions.counterReady(t);
    if (advanced) {
      const defense = collisions.defend(t, safe, rivals);
      if (defense) return defense;
    }
    // Puede disparar desde la pose de evasión. Reserva la pausa teatral para
    // una emboscada aislada y cancélala si otro rival tiene línea de fuego.
    const ambush = plan?.hold && plan.wait && !pressing && !rivals.some(rival => rival !== enemy && lineOfSight(t.x, t.y, rival.x, rival.y));
    let canShoot = false;
    if (t.boost && t.weapon === 'bullet' && (!ambush || counter) && !t.trigger && world.simulationStep >= t.boost.fireAt) {
      const firingPose = { ...t };
      moveTank(firingPose, safe, true);
      canShoot = expertBulletShot(t, firingPose, rivals) &&
        !(advanced && collisions.blockedByRay(firingPose, 'bullet'));
    }
    const boost = chooseBoost(t, rivals, plan?.dash, safe, canShoot) ||
      retreatFromRemote(t, rivals, safe, canShoot);
    if (boost) return boost;
    if (canShoot) return { ...safe, fire: true };
    if (safe !== input && !(t.weapon === 'gatling' && t.spin)) return safe;
    if (plan?.wait || world.simulationStep < t.boost?.fireAt) return safe;
    // Decide con la orientación que tendrá al disparar después del movimiento.
    const next = { ...t };
    moveTank(next, safe, true);
    const distance = distanceBetween(next, enemy) / worldScale();
    if (t.bomb) {
      input.fire = shouldDetonate(t, next, rivals);
    } else if (t.weapon === 'mine') {
      input.fire = layingMine && !!t.mineExit && Math.abs(delta) < 18 &&
        !world.mines.some((m) => distanceBetween(m, next) < world.maze.scale);
      if (input.fire) t.leaveMineUntil = world.simulationStep + 20;
    } else if (t.weapon === 'deathRay') {
      if (!t.beam && world.simulationStep % 3 === 0) {
        const ray = { ...muzzle(next, true), owner: t };
        const path = traceDeathRay(ray);
        input.fire = rivals.some((rival) => deathRayHits(path, rival));
      }
    } else if (t.weapon === 'homing' || t.weapon === 'remote') {
      const nose = muzzle(next);
      const toward = directionFromAngle(next.angle);
      const clearance = { x: nose.x + toward.x * 25 * worldScale(), y: nose.y + toward.y * 25 * worldScale() };
      input.fire = !t.missile && distance > 48 && Math.abs(delta) < 15 && lineOfSight(nose.x, nose.y, clearance.x, clearance.y);
      if (input.fire && t.weapon === 'remote') {
        input.fire = safeRemoteLaunch(next, rivals);
      }
      if (input.fire && t.weapon === 'homing') {
        input.fire = safeSeekerLaunch(next, rivals);
      }
    } else if (t.weapon === 'gatling') {
      if (t.brake) return safe;
      const aligned = (t.spin || world.simulationStep % 3 === 0) && firingLane(next, rivals, 'gatling');
      if (aligned) t.gatlingHoldUntil = Math.max(t.spin ? (t.gatlingHoldUntil ?? 0) : 0, world.simulationStep + (t.spin ? 6 : 15));
      safe.fire = Boolean(aligned);
      if (!aligned && t.spin && world.simulationStep <= t.gatlingHoldUntil) {
        const shot = { ...muzzle(next), kind: 'gatling', speed: 5.5, steps: 7, life: 12 };
        safe.fire = !forecastBullet(shot, 12).some((point) => projectileHitsTank(point, next));
      }
      return safe;
    } else if (!(t.boost && t.weapon === 'bullet') && !t.trigger && world.simulationStep % 8 === 0) {
      input.fire = firingLane(next, rivals, t.weapon);
    }
    if (advanced && input.fire && !t.bomb && ['laser', 'homing', 'remote', 'frag'].includes(t.weapon) &&
        collisions.blockedByRay(next, t.weapon)) input.fire = false;
    if (input.fire && ['laser', 'deathRay', 'remote'].includes(t.weapon)) {
      const hold = {};
      input.fire = dodgeInput(next, hold) === hold;
    }
    return input;
  }
  function createBoostState() {
    return { charges: 4, remaining: 0, readyAt: 0, fireAt: 0, trail: [], spent: [] };
  }

  function startBoost(tank, heading, route) {
    const boost = tank.boost;
    boost.heading = heading;
    boost.route = route;
    boost.turnLeft = boostTurnLimit;
    tank.waypoint = null;
    boost.charges--;
    boost.spent.push(world.simulationStep);
    boost.remaining = boostTicks;
    advanceBoost(tank);
  }

  return { inputFor: laika, practiceMissiles, createBoostState, startBoost, advanceBoost, acceptsCrate };
}
