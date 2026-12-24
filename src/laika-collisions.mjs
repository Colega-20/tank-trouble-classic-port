import { angleTo, directionFromAngle, distanceBetween, normalizeAngle } from './geometry.mjs';
import { impactTime, headOn, RADII, touchesPath, DEATH_RAY_RADIUS } from './weapon-collisions.mjs';

// Solo elige tiros rectos de corto plazo. Si hay que adivinar un rebote,
// un segundo peligro o una detonación, decide la evasión habitual.
export function createCollisionTactics(world, physics) {
  const { worldScale, moveTank, muzzle, advanceProjectile, projectileHitsTank, steerRemote, deathRay } = physics;
  const pending = new WeakMap();

  // El disparo puede tardar varios pasos en llegar. La ventana para responder
  // empieza al desaparecer la amenaza y no da permiso para saltarse la puntería.
  function counterReady(tank) {
    const plan = pending.get(tank);
    if (!plan) return false;
    if (world.simulationStep > plan.until || !world.advancedCollisions) {
      pending.delete(tank);
      return false;
    }
    return plan.incoming.interceptedBy === tank && !tank.trigger;
  }

  // Comprueba la salida del cañón contra el tramo activo, incluso si el rayo
  // está bloqueado por otro. Durante la carga todavía se puede atravesar.
  function blockedByRay(pose, kind) {
    const rays = world.beams.filter((b) => b.kind === 'deathRay' && b.age >= deathRay.charge && b.owner.alive);
    if (!rays.length) return false;
    const p = muzzle(pose);
    const scale = worldScale();
    const radius = ((RADII[kind] ?? 1) + DEATH_RAY_RADIUS) * scale;
    const steps = kind === 'laser' ? 70 : 7;
    const stride = kind === 'laser' ? scale : (4.5 * scale) / steps;
    for (let i = 0; i <= steps; i++) {
      if (rays.some((b) => b.age < deathRay.charge + deathRay.duration && touchesPath(p, b.path, radius))) return true;
      if (i < steps && advanceProjectile(p, stride)) break;
    }
    return false;
  }

  // La punta del láser debe eliminar la amenaza en el primer paso y alcanzar
  // directamente a un rival en tres como máximo, sin regresar hacia Laika.
  function laserLane(pose, incoming, rivals, scale) {
    const tip = muzzle(pose);
    const threat = { ...incoming };
    let cleared = false;
    for (let i = 1; i <= 210; i++) {
      if (advanceProjectile(tip, scale)) return false;
      // En cada subpaso primero avanza el proyectil y luego diez muestras del láser.
      if (!cleared && i <= 70) {
        if (i % 10 === 1 && advanceProjectile(threat, (threat.speed * scale) / 7)) return false;
        if (distanceBetween(tip, threat) <= RADII[threat.kind] * scale) cleared = true;
      }
      if (i > 6 && rivals.some((r) => projectileHitsTank(tip, r))) return cleared;
    }
    return false;
  }

  // Resuelve el primer contacto en coordenadas relativas, igual que el juego.
  // Un remoto puede corregir el rumbo, por eso solo se acepta a dos pasos.
  function interceptTime(pose, incoming, scale) {
    const shot = muzzle(pose);
    const limit = incoming.kind === 'remote' ? 2 : 6;
    const end = (p, speed) => {
      const v = directionFromAngle(p.angle);
      return { ...p, p: { x: p.x + v.x * speed * scale * limit, y: p.y + v.y * speed * scale * limit } };
    };
    if (incoming.kind === 'bullet' && !headOn(shot.angle, incoming.angle)) return null;
    const contact = impactTime(end(shot, 4.5), end(incoming, incoming.speed), (RADII.bullet + RADII[incoming.kind]) * scale);
    if (contact === null || contact * limit >= incoming.life) return null;
    const ticks = Math.max(1, Math.ceil(contact * limit));
    if (incoming.kind === 'homing' && incoming.age + ticks > 50 && ticks > 1) return null;
    if (incoming.kind === 'remote' && Math.abs(normalizeAngle(incoming.heading - incoming.angle)) > 15) return null;
    // Un cañón pegado a la pared puede disparar directamente hacia su propio tanque.
    const distance = contact * limit * 4.5;
    for (let i = 0; i < distance; i++) {
      if (advanceProjectile(shot, Math.min(1, distance - i) * scale) || projectileHitsTank(shot, pose)) return null;
    }
    return ticks;
  }

  // Conserva el movimiento que eligió dodgeInput. No frena para apuntar
  // ni cambia de arma. El último hueco queda reservado para peligro inmediato.
  function defend(tank, safe, rivals) {
    if (
      !world.advancedCollisions ||
      !tank.boost ||
      tank.trigger ||
      tank.beam ||
      tank.missile ||
      tank.bomb ||
      world.roundEndTicks ||
      world.simulationStep < tank.boost.fireAt ||
      !['bullet', 'laser'].includes(tank.weapon) ||
      world.beams.length ||
      !world.bullets.length
    )
      return null;
    const scale = worldScale();
    const near = world.bullets.filter((p) => !p.stuck && p.life > 0 && distanceBetween(tank, p) <= 110 * scale);
    if (near.length !== 1) return null;
    const [incoming] = near;
    if (
      incoming.owner === tank ||
      incoming.kind === 'frag' ||
      distanceBetween(tank, incoming) > 70 * scale ||
      Math.abs(normalizeAngle(angleTo(incoming, tank) - incoming.angle)) > 12 ||
      world.mines.some((m) => distanceBetween(tank, m) < (tank.weapon === 'laser' ? 230 : 110) * scale)
    )
      return null;
    const pose = { ...tank };
    moveTank(pose, safe, true);
    const projectile = { ...incoming };
    if (projectile.kind === 'remote') steerRemote(projectile);
    const threat = { ...projectile };
    let dangerous = false;
    for (let i = 0; i < Math.min(incoming.life, 16); i++) {
      for (let sub = 0; sub < 7; sub++) {
        if (advanceProjectile(threat, (threat.speed * scale) / 7)) return null;
      }
      if (projectileHitsTank(threat, pose)) {
        dangerous = true;
        break;
      }
    }
    if (!dangerous) return null;
    if (tank.weapon === 'laser') {
      if (world.bullets.some((p) => p !== incoming && !p.stuck && distanceBetween(p, tank) < 240 * scale)) return null;
      return laserLane(pose, projectile, rivals, scale) ? { ...safe, fire: true } : null;
    }
    const available = world.bulletLimit - world.bullets.filter((p) => p.owner === tank && p.kind === 'bullet').length;
    if (available <= 0) return null;
    const ticks = interceptTime(pose, projectile, scale);
    if (!ticks || (available === 1 && ticks > 2)) return null;
    pending.set(tank, { incoming, until: world.simulationStep + ticks + 4 });
    return { ...safe, fire: true };
  }

  // Predice el buscador en un tramo recto y el remoto con el rumbo actual del jugador.
  // Ensaya el giro y el tiro con el mismo orden que las colisiones avanzadas.
  function defendPassage(tank, rivals, findCover) {
    if (
      !world.advancedCollisions ||
      !tank.boost ||
      tank.boost.charges ||
      tank.beam ||
      tank.missile ||
      tank.bomb ||
      tank.brake ||
      world.roundEndTicks ||
      world.beams.length ||
      !world.bullets.length
    )
      return null;
    const size = world.maze.scale;
    const kind = tank.weapon;
    if (!['bullet', 'gatling', 'laser', 'remote', 'homing', 'mine', 'frag', 'deathRay'].includes(kind)) return null;
    if (kind === 'bullet' && world.bullets.filter((p) => p.owner === tank && p.kind === 'bullet').length >= world.bulletLimit) return null;
    const incoming = world.bullets.find(p => {
      if (p.life <= 0 || distanceBetween(tank, p) >= 5 * size) return false;
      if (p.kind === 'homing') return p.age >= 50 && physics.homingRoute(p).target === tank;
      return p.kind === 'remote' && p.owner !== tank && p.owner.missile === p &&
        Math.abs(normalizeAngle(angleTo(p, tank) - p.heading)) < 35;
    });
    if (
      !incoming ||
      world.bullets.some((p) => p !== incoming && !p.stuck && distanceBetween(p, tank) < 3 * size) ||
      world.mines.some((m) => (m.active || physics.onMine(m, tank)) && distanceBetween(m, tank) < 3 * size)
    )
      return null;
    const from = physics.cell(tank),
      to = physics.cell(incoming);
    if (from.x !== to.x && from.y !== to.y) return null;
    const cells = Math.abs(from.x - to.x) + Math.abs(from.y - to.y);
    if (physics.findPath(from, to).length !== cells + 1 || Math.abs(normalizeAngle(angleTo(incoming, tank) - incoming.angle)) > 35) return null;

    return simulateInterception(tank, incoming, rivals, findCover);
  }

  function simulateInterception(tank, incoming, rivals, findCover) {
    const kind = tank.weapon;
    const scale = worldScale();
    const threat = { ...incoming },
      pose = { ...tank };
    const routes = new Map();
    let first,
      shot,
      launch,
      laserHit = false;
    const mine = kind === 'mine',
      laser = kind === 'laser',
      gatling = kind === 'gatling';
    const cooldown = Math.max(0, tank.boost.fireAt - world.simulationStep);
    const windup = gatling ? cooldown + Math.max(0, 11 - tank.spin) : Math.max(cooldown, Number(!!tank.trigger));
    const threatRadius = RADII[incoming.kind];
    const remote = incoming.kind === 'remote';
    const radius = ((RADII[kind] ?? 1) + threatRadius) * scale;
    for (let tick = 0; tick < Math.min(incoming.life, 48); tick++) {
      if (!shot) {
        const desired = angleTo(pose, threat) + (mine ? 180 : 0);
        const delta = normalizeAngle(desired - pose.angle);
        const aim = pose.angle + Math.max(-10, Math.min(10, delta));
        const command = { aim, fire: gatling && tick >= cooldown };
        first ??= command;
        moveTank(pose, command, true);
        if (world.mines.some((m) => physics.onMine(m, pose))) return null;
        if (tick >= windup && Math.abs(normalizeAngle(desired - pose.angle)) < 2) {
          command.fire = true;
          launch = tick;
          shot = mine ? { x: pose.x, y: pose.y, angle: pose.angle + 180 } : muzzle(pose, kind === 'deathRay');
        }
      }
      const seek = remote ? null : physics.homingRoute(threat, pose, routes);
      if (remote) steerRemote(threat);
      else if (seek.target !== tank) return null;
      if (shot && kind === 'deathRay' && tick - launch === deathRay.charge) {
        const path = physics.traceDeathRay({ ...shot, owner: tank });
        return touchesPath(threat, path, (DEATH_RAY_RADIUS + threatRadius) * scale) ? first : null;
      }
      for (let sub = 0; sub < 7; sub++) {
        const before = { x: threat.x, y: threat.y, p: threat };
        if (advanceProjectile(threat, (threat.speed * scale) / 7)) return null;
        if (seek && Math.floor(((sub + 1) * threat.steps) / 7) > Math.floor((sub * threat.steps) / 7)) {
          physics.steerHoming(threat, seek.point);
        }
        if (!shot || kind === 'deathRay') continue;
        if (laser) {
          for (let j = 0; j < 10; j++) {
            advanceProjectile(shot, scale);
            if (world.mines.some((m) => distanceBetween(m, shot) < 5 * scale)) return null;
            if (distanceBetween(shot, threat) <= radius) laserHit = true;
            if ((tick > launch || sub > 0 || j >= 6) && projectileHitsTank(shot, pose)) return null;
            if (rivals.some((r) => projectileHitsTank(shot, r))) return laserHit ? first : null;
          }
          continue;
        }
        const previous = { x: shot.x, y: shot.y, p: shot };
        const speed = mine ? 5.5 * 0.75 ** (tick - launch) : gatling ? 5.5 : 2.5;
        if (advanceProjectile(shot, (speed * scale) / 7) || world.mines.some((m) => distanceBetween(m, shot) < (2.5 + RADII[kind]) * scale)) return null;
        if (impactTime(previous, before, radius) !== null) {
          if (mine && tick - launch >= 20) return null;
          // Una granada interceptada también se fragmenta. Reserva su retirada.
          if (kind === 'frag') {
            const cover = findCover(pose, shot, tick - launch);
            if (!cover) return null;
            if (first.fire) tank.mineRetreat = { shelter: cover, until: world.simulationStep + tick + 40, shot: true };
          }
          if (first.fire && !gatling) pending.set(tank, { incoming, until: world.simulationStep + tick + 4 });
          return first;
        }
      }
      if (laserHit) {
        // El láser continúa después de interceptar. Evita un rebote contra el propio casco.
        for (let i = (tick - launch + 1) * 70; i < 560; i++) {
          advanceProjectile(shot, scale);
          if (projectileHitsTank(shot, pose) || world.mines.some((m) => distanceBetween(m, shot) < 5 * scale)) return null;
          if (rivals.some((r) => projectileHitsTank(shot, r))) break;
        }
        return first;
      }
      if (projectileHitsTank(threat, pose) || (laser && shot && tick - launch >= 7)) return null;
    }
    return null;
  }

  // La mina nace detrás del movimiento del casco. Solo se lanza si su
  // recorrido coincide con el del proyectil antes de armarse.
  function mineShield(tank, movement) {
    if (!world.advancedCollisions || world.beams.length) return null;
    const scale = worldScale();
    const near = world.bullets.filter(p => p.owner !== tank && p.life > 0 && !p.stuck &&
      ['bullet', 'gatling', 'remote', 'homing'].includes(p.kind) &&
      distanceBetween(p, tank) < 58 * scale && Math.abs(normalizeAngle(angleTo(p, tank) - p.angle)) < 25);
    if (near.length !== 1) return null;
    const [incoming] = near;
    const pose = { ...tank };
    moveTank(pose, movement, true);
    const mine = { x: pose.x, y: pose.y, angle: pose.angle + 180 };
    if (Math.abs(normalizeAngle(angleTo(mine, incoming) - mine.angle)) > 38 ||
        world.mines.some(m => distanceBetween(m, mine) < 15 * scale)) return null;
    const shot = { ...incoming }, routes = new Map();
    let speed = 5.5;
    for (let tick = 0; tick < Math.min(8, incoming.life); tick++) {
      if (shot.kind === 'remote') steerRemote(shot);
      const seek = shot.kind === 'homing' && shot.age + tick >= 50 ? physics.homingRoute(shot, pose, routes) : null;
      for (let sub = 0; sub < 7; sub++) {
        const fromMine = { x: mine.x, y: mine.y, p: mine };
        const fromShot = { x: shot.x, y: shot.y, p: shot };
        if (advanceProjectile(mine, speed * scale / 7) || advanceProjectile(shot, shot.speed * scale / 7)) return null;
        if (impactTime(fromMine, fromShot, (RADII.mine + RADII[shot.kind]) * scale) !== null) {
          if (world.mines.some(m => distanceBetween(m, mine) < 13 * scale)) return null;
          pending.set(tank, { incoming, until: world.simulationStep + tick + 4 });
          return { ...movement, fire: true };
        }
        if (seek?.point && Math.floor((sub + 1) * shot.steps / 7) > Math.floor(sub * shot.steps / 7)) {
          physics.steerHoming(shot, seek.point);
        }
      }
      if (projectileHitsTank(shot, pose)) return null;
      speed *= 0.75;
      moveTank(pose, { forward: movement.forward, back: movement.back, throttle: movement.throttle }, true);
    }
    return null;
  }

  return { defend, defendPassage, mineShield, counterReady, blockedByRay };
}
