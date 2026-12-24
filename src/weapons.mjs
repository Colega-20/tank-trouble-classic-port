import { RADIANS_PER_DEGREE, clamp, normalizeAngle, distanceBetween, angleTo, directionFromAngle } from './geometry.mjs';
import { firstWallImpact } from './collision.mjs';
import { advanceWeapons, DEATH_RAY_RADIUS } from './weapon-collisions.mjs';
import { isBabyLaika } from './tank-colors.mjs';

export const DEATH_RAY_CHARGE_MS = 1600;

// Las entidades se reemplazan en cada ronda y en las repeticiones; consulta el estado vigente.
export function createWeapons({ getState, getLaikaAI, syncTurretCollision, worldScale, pointOnWall,
  opaque, chassis, turretAnchor, shift, puff, randomInt, randomChoice, sound, silence,
  teammates, destroy, control, moveTank, cell, center, findPath, stopRaySound,
  simulationStepMs = 40, onRayStrike }) {
  // El origen de todas las torretas es el centro del anillo, incluso durante el retroceso.
  function turret(t) {
    const { models, simulationStep } = getState();
    const frames = models[t.weapon];
    if (t.weapon === 'gatling' && (t.spin || t.brake)) return 13 + (simulationStep % 3);
    if (t.missile) return frames[1];
    if (t.beam && t.weapon === 'deathRay') {
      const progress = clamp(t.beam.age / deathRay.charge, 0, 1);
      return 20 + Math.min(11, Math.floor(progress * 12));
    }
    return frames[t.recoil > 0 ? frames.length - t.recoil : 0];
  }
  function equip(t, weapon) {

    t.weapon = weapon;
    t.recoil = 0;
    t.spin = 0;
    t.brake = 0;
    t.ammo = weapon === 'mine' ? 3 : 20;
    t.bomb = t.beam = t.missile = null;
    syncTurretCollision(t);
  }
  function steerMissile(p, accelerationX, accelerationY) {

    const direction = directionFromAngle(p.angle);
    const vx = p.speed * direction.x + accelerationX;
    const vy = p.speed * direction.y + accelerationY;
    p.angle = Math.atan2(vx, -vy) / RADIANS_PER_DEGREE;
    p.speed = Math.min(4.5, Math.hypot(vx, vy));
  }

  function steerRemote(p) {

    const direction = directionFromAngle(p.heading);
    steerMissile(p, 0.35 * 4.5 * direction.x, 0.35 * 4.5 * direction.y);
  }

  function steerHoming(p, target) {

    const force = 0.12 / worldScale();
    if (target.passage) {
      // Compensa la velocidad lateral al aproximarse a la abertura.
      const v = directionFromAngle(p.angle);
      const toward = directionFromAngle(angleTo(p, target));
      const ax = 4.5 * toward.x - p.speed * v.x;
      const ay = 4.5 * toward.y - p.speed * v.y;
      const factor = Math.min(1, force * 1.30 / (Math.hypot(ax, ay) || 1));
      steerMissile(p, ax * factor, ay * factor);
      return;
    }
    steerMissile(p, force * Math.sign(target.x - p.x), force * Math.sign(target.y - p.y));
  }

  // Comprueba el punto en las coordenadas locales del tanque y consulta la transparencia del fotograma que se ve en pantalla.
  function projectileHitsTank(p, t) {
    const { maze } = getState();
    if (!t.alive) return false;
    const a = t.angle * RADIANS_PER_DEGREE,
      k = maze.scale * 0.0055;
    const x = (p.x - t.x) / k,
      y = (p.y - t.y) / k;
    const side = x * Math.cos(a) + y * Math.sin(a),
      rear = y * Math.cos(a) - x * Math.sin(a);
    return opaque('body', side + chassis.halfWidth, rear + chassis.halfLength) || opaque('t' + t.wallFrame, side + turretAnchor.x, rear + turretAnchor.y);
  }
  // Comprueba si el casco toca una mina.
  function onMine(p, t) {
    const { maze } = getState();
    if (!t.alive) return false;
    const a = t.angle * RADIANS_PER_DEGREE,
      x = p.x - t.x,
      y = p.y - t.y;
    const dx = Math.abs(x * Math.cos(a) + y * Math.sin(a)) - 30.5 * 0.0055 * maze.scale;
    const dy = Math.abs(y * Math.cos(a) - x * Math.sin(a)) - 40.5 * 0.0055 * maze.scale;
    return Math.hypot(Math.max(0, dx), Math.max(0, dy)) <= 6.25 * worldScale();
  }
  function muzzle(t, throughWall = false) {
    const { maze } = getState();
    const p = { x: t.x, y: t.y, angle: t.angle };
    const length = (maze.scale * 4.5) / 16;
    const steps = Math.ceil(length * 2);
    for (let i = 0; i < steps; i++) {
      const next = { ...p };
      shift(next, length / steps);
      if (!throughWall && pointOnWall(next.x, next.y)) break;
      Object.assign(p, next);
    }
    return p;
  }
  // El mapa de colisión es binario y se comparte con la guía del láser.
  function advanceProjectile(projectile, speed) {

    const direction = directionFromAngle(projectile.angle);
    let dx = direction.x * speed,
      dy = direction.y * speed;
    if (!pointOnWall(projectile.x + dx, projectile.y + dy)) {
      projectile.x += dx;
      projectile.y += dy;
      return false;
    }
    const blockedWithXFlipped = pointOnWall(projectile.x - dx, projectile.y + dy);
    const blockedWithYFlipped = pointOnWall(projectile.x + dx, projectile.y - dy);
    if (blockedWithXFlipped && !blockedWithYFlipped) {
      dy = -dy;
      if (projectile.kind === 'remote') projectile.heading = 180 - projectile.heading;
    } else if (blockedWithYFlipped && !blockedWithXFlipped) {
      dx = -dx;
      if (projectile.kind === 'remote') projectile.heading = -projectile.heading;
    } else {
      dx = -dx;
      dy = -dy;
      if (projectile.kind === 'remote') projectile.heading += 180;
    }
    projectile.angle = Math.atan2(dx, -dy) / RADIANS_PER_DEGREE;
    if (!pointOnWall(projectile.x + dx, projectile.y + dy)) {
      projectile.x += dx;
      projectile.y += dy;
    }
    return true;
  }
  // El tramo se recorta en el primer muro y la posición queda fija hasta expirar.
  function moveFragment(fragment, fractionOfStep = 1) {
    const { maze } = getState();
    if (pointOnWall(fragment.x, fragment.y)) return true;

    const direction = directionFromAngle(fragment.angle);
    const scale = worldScale();
    const dx = direction.x * fragment.speed * scale * fractionOfStep;
    const dy = direction.y * fragment.speed * scale * fractionOfStep;
    const impact = firstWallImpact(maze.wallIndex, fragment, dx, dy, 1.5 * scale);
    const fraction = impact === null ? 1 : Math.max(0, impact - 1e-5);
    fragment.x += dx * fraction;
    fragment.y += dy * fraction;
    return impact !== null;
  }

  // Carga y duración en pasos de simulación. El radio se expresa en píxeles para una celda de 50 y se escala con el mapa.
  // La curvatura es el inverso del radio. Dividirlo por 1.05 permite curvar un 5% más.
  const deathRay = {
    charge: Math.ceil(DEATH_RAY_CHARGE_MS / simulationStepMs),
    duration: Math.ceil(1440 / simulationStepMs),
    counterWindow: Math.ceil(120 / simulationStepMs),
    radius: 650 / (1.05 * 1.15),
  };
  const deathRayAimAssist = { angle: 25, maxCurvatureMultiplier: 2 };

  // Traza desde el cañón hasta el límite exterior. Al rebasar un blanco, busca el siguiente por delante de la dirección actual.
  function traceDeathRay(beam, targets = getState().tanks, allied = teammates) {
    const { maze } = getState();
    const h = maze.h;
    const tip = { x: clamp(beam.x, h, maze.w - h), y: clamp(beam.y, h, maze.b - h) };
    let angle = beam.angle * RADIANS_PER_DEGREE;
    let target = null;
    let curvature = 0;
    const passed = new Set([beam.owner]);
    const path = [{ ...tip }];
    const pitch = maze.scale / 16;
    const maxSteps = Math.ceil((4 * (maze.w + maze.b)) / pitch);
    for (let i = 0; i < maxSteps; i++) {
      const vx = Math.sin(angle),
        vy = -Math.cos(angle);
      if (target && (target.x - tip.x) * vx + (target.y - tip.y) * vy <= 0) {
        passed.add(target);
        target = null;
      }
      if (!target) {
        let nearest = Infinity;
        curvature = 0;
        for (const tank of targets) {
          if (!tank.alive || passed.has(tank) || allied(beam.owner, tank)) continue;
          const dx = tank.x - tip.x,
            dy = tank.y - tip.y;
          const squared = dx * dx + dy * dy;
          if (dx * vx + dy * vy <= 0 || squared >= nearest) continue;
          nearest = squared;
          target = tank;
          // Permite cerrar más la curva solo si el cañón ya apunta cerca del blanco.
          const gap = Math.abs(normalizeAngle(angleTo(tip, tank) - angle / RADIANS_PER_DEGREE));
          const assist = gap <= deathRayAimAssist.angle ? deathRayAimAssist.maxCurvatureMultiplier : 1;
          const limit = assist / (deathRay.radius * worldScale());
          curvature = clamp((2 * (dx * -vy + dy * vx)) / squared, -limit, limit);
        }
      }
      const halfTurn = (curvature * pitch) / 2;
      const stepX = Math.sin(angle + halfTurn);
      const stepY = -Math.cos(angle + halfTurn);
      let travel = pitch;
      if (stepX > 0) travel = Math.min(travel, (maze.w - h - tip.x) / stepX);
      if (stepX < 0) travel = Math.min(travel, (h - tip.x) / stepX);
      if (stepY > 0) travel = Math.min(travel, (maze.b - h - tip.y) / stepY);
      if (stepY < 0) travel = Math.min(travel, (h - tip.y) / stepY);
      tip.x += stepX * travel;
      tip.y += stepY * travel;
      path.push({ ...tip });
      if (travel < pitch) break;
      angle += curvature * pitch;
    }
    return path;
  }

  // Detecta contacto del rayo curvo con la silueta del tanque.
  function rayContact(path, tank, findExit = false) {
    let contact;
    const { maze } = getState();
    const radius = DEATH_RAY_RADIUS * worldScale();
    for (let i = 1; i < path.length; i++) {
      const p = path[i],
        prev = path[i - 1];
      if (Math.abs(p.x - tank.x) > 0.45 * maze.scale || Math.abs(p.y - tank.y) > 0.45 * maze.scale) continue;
      const length = distanceBetween(prev, p) || 1;
      const nx = ((prev.y - p.y) * radius) / length,
        ny = ((p.x - prev.x) * radius) / length;
      if (projectileHitsTank(p, tank) || projectileHitsTank({ x: p.x + nx, y: p.y + ny }, tank) ||
          projectileHitsTank({ x: p.x - nx, y: p.y - ny }, tank)) {
        contact ??= { entry: i - 1 };
        if (!findExit) break;
        contact.exit = i + 1;
      }
    }
    return contact;
  }

  function deathRayHits(path, tank) {
    return Boolean(rayContact(path, tank));
  }

  const fragmentFlightTicks = 40;
  const fragmentCount = 46;
  const fragmentWallTicks = 3;

  function finishFragment(fragment) {
    const { tanks } = getState();
    if (fragment.stuck) {
      fragment.life = Math.min(fragment.life, fragmentWallTicks);
    } else {
      const target = tanks.find((tank) => !teammates(fragment.owner, tank) && projectileHitsTank(fragment, tank));
      if (target) {
        destroy(target, fragment.owner);
        fragment.life = 0;
      }
    }
    fragment.life--;
  }

  function spawnFragments(explosive) {
    const { bullets } = getState();
    puff(explosive, 6, 2, 4, 20);
    const burst = {}; // Identidad compartida solo por los fragmentos de esta explosión.
    for (let i = 0; i < fragmentCount; i++)
      bullets.push({
        x: explosive.x,
        y: explosive.y,
        angle: randomInt(360),
        kind: 'fragment',
        burst,
        speed: 4 + Math.random() * 4.5,
        life: fragmentFlightTicks,
        steps: 6,
        age: 0,
        owner: explosive.owner,
      });
  }
  // Inicializa el arma equipada. Los movimientos y efectos posteriores se procesan en los pasos de la partida.
  function shootWeapon(t) {
    const { bullets, beams, mines, options } = getState();
    const kind = t.weapon;
    if (t.missile || t.beam || t.bomb || (kind === 'gatling' && t.brake)) return;
    if (kind === 'bullet' && bullets.filter((b) => b.owner === t && b.kind === kind).length >= options.bulletLimit) return;
    const p = { ...muzzle(t, kind === 'deathRay'), owner: t, kind, age: 0, life: 250, speed: 4.5, steps: 7 };
    switch (kind) {
      case 'bullet':
        p.launchSpeed = p.speed;
        sound('shot');
        t.recoil = 2;
        break;
      case 'frag':
        sound('fragment');
        t.recoil = 4;
        t.bomb = p;
        break;
      case 'gatling':
        p.angle += Math.random() * 11 - 5.5;
        p.speed = 5.5;
        p.life = 125;
        sound('gatling', 0.35);
        t.ammo--;
        break;
      case 'homing':
      case 'remote':
        t.missile = p;
        p.steps = 5;
        if (kind === 'remote') p.heading = p.angle;
        sound(kind === 'remote' ? 'remote' : 'homingFire');
        puff(t, 6, 3, 4, 22);
        break;
      case 'laser':
      case 'deathRay':
        if (kind === 'deathRay') {
          // El actualizador también pasa por el haz en el paso que lo crea.
          p.age = -1;
          p.chargeTicks = deathRay.charge;
          p.durationTicks = deathRay.duration;
          sound('deathCharge', 0.5, false, t.id);
        } else {
          sound('laser');
        }
        p.path = [{ x: p.x, y: p.y }];
        t.beam = p;
        beams.push(p);
        return;
      case 'mine':
        sound('mineLand');
        mines.push({ ...p, x: t.x, y: t.y, angle: t.angle + 180, speed: 5.5 });
        if (--t.ammo === 0) equip(t, 'bullet');
        return;
    }
    bullets.push(p);
  }
  function stopGatling(t) {

    silence(t.engine);
    t.brake = 35 + Math.min(10, t.spin);
    t.spin = 0;
    sound('gatlingStop');
  }

  function playBoostArrival(tank) {
    const boost = tank.boost;
    if (boost.remaining || !boost.offensiveAudioPending) return;
    boost.offensiveAudioPending = false;
    const { tanks, maze } = getState();
    const audible = tanks.some(player => !player.ai && player.alive &&
      distanceBetween(tank, player) <= 2 * maze.scale &&
      firstWallImpact(maze.wallIndex, tank, player.x - tank.x, player.y - tank.y, 0) === null);
    sound(audible ? 'Faah sound effect' : 'Dash Sound EffeDt');
  }

  function driveTank(t) {
    const laikaAI = getLaikaAI();
    if (!t.alive) return;
    if (t.boost?.remaining) {
      laikaAI.advanceBoost(t);
      playBoostArrival(t);
      return;
    }
    const input = control(t);
    if (input.dropMines && t.ai && t.weapon === 'mine') {
      getState().crates.push({ ...input.dropMines, type: 'mine', remaining: t.ammo, droppedBy: t,
        size: 0.015, angle: 45, imagesReady: true });
      equip(t, 'bullet');
      sound('crateLand');
    }
    const pressed = input.fire && !t.trigger;
    t.trigger = input.fire;
    if (input.dash) {
      if (t.spin) stopGatling(t);
      t.boost.offensiveAudioPending = !input.defensive;
      if (input.defensive) sound('Dash Sound EffeDt');
      laikaAI.startBoost(t, input.heading, input.route);
      playBoostArrival(t);
      return;
    }
    if (t.recoil) t.recoil--;
    syncTurretCollision(t);
    if (t.beam) return;
    if (t.missile && t.weapon === 'remote') {
      t.missile.heading = input.aim ?? t.missile.heading + 15 * (Number(!!input.right) - Number(!!input.left));
      return;
    }
    moveTank(t, input);
    if (t.weapon === 'gatling') {
      if (t.brake) {
        if (--t.brake === 0) equip(t, 'bullet');
      } else if (input.fire && t.ammo) {
        if (!t.spin) sound('gatlingStart');
        // motor.mp3 corresponde a 14_soundGatlingMotor.mp3 en la extracción.
        if (t.spin === 9) t.engine = sound('motor', 0.25, true);
        if (++t.spin >= 12 && t.spin % 3 === 0) shootWeapon(t);
      } else if (t.spin) {
        stopGatling(t);
      }
    } else if (pressed) {
      if (t.bomb) t.bomb.life = 0;
      else shootWeapon(t);
    }
    syncTurretCollision(t);
  }

  function homingRoute(projectile, predictedTank, routes) {
    const { tanks } = getState();
    const start = cell(projectile);
    let best = Infinity, distance = Infinity;
    let target, point;
    for (const tank of tanks) {
      const owner = projectile.owner;
      if (!tank.alive || teammates(owner, tank)) continue;
      const pose = predictedTank?.id === tank.id ? predictedTank : tank;
      const goal = cell(pose);
      const key = routes && `${start.x},${start.y}:${goal.x},${goal.y}`;
      let path = routes?.get(key);
      if (!path) {
        path = findPath(start, goal);
        routes?.set(key, path);
      }
      const sameCell = start.x === goal.x && start.y === goal.y;
      if (path.length === 1 && !sameCell) continue;
      // Un rival a distancia parecida conserva la prioridad. El lanzador
      // todavía puede atraer al buscador si queda claramente más cerca.
      const cost = path.length + (tank === owner ? 2 : 0);
      if (cost < best || (cost === best && tank !== owner)) {
        best = cost;
        distance = path.length;
        if (sameCell) point = pose;
        else {
          const here = center(start), next = center(path[1]);
          point = { x: here.x + (next.x - here.x) * 0.68, y: here.y + (next.y - here.y) * 0.68, passage: true };
        }
        target = tank;
      }
    }
    return { target, point, distance };
  }

  function prepareProjectile(projectile) {
    const { particles } = getState();
    const owner = projectile.owner,
      missile = owner.missile === projectile;
    projectile.age++;
    let seekPoint;
    if (missile) {
      if (projectile.kind === 'remote') {
        steerRemote(projectile);
      } else if (projectile.age > 50) {
        const route = homingRoute(projectile);
        seekPoint = route.point;
        if (route.target) projectile.target = route.target;
        if (projectile.target !== projectile.previous) {
          sound('homing', 0.3);
          projectile.previous = projectile.target;
        }
        if (projectile.age % (4 * route.distance) === 0) sound('homingB', 0.24);
      }
      const smoke = { ...projectile };
      shift(smoke, -8 * worldScale());
      puff(smoke, 1, 1, 2.5, 24);
      const cloud = particles[particles.length - 1];
      // El buscador señala a quién persigue. Sin blanco, Baby usa su propio color.
      if (projectile.kind === 'homing' && seekPoint) {
        const target = projectile.target;
        cloud.color = target.ai && !isBabyLaika(target) ? '#151515' : target.color;
        cloud.opacity = 0.55;
      } else {
        if (isBabyLaika(owner)) cloud.color = owner.color;
        cloud.opacity = 0.26;
      }
    }
    if (owner.bomb === projectile && !owner.alive) projectile.life = 0;
    return seekPoint;
  }

  function updateProjectile(projectile) {
    if (projectile.kind === 'fragment') {
      if (!projectile.stuck && moveFragment(projectile)) projectile.stuck = true;
      finishFragment(projectile);
      return;
    }
    const seekPoint = prepareProjectile(projectile);
    for (let i = 0; i < projectile.steps && projectile.life > 0; i++) {
      if (advanceProjectile(projectile, (projectile.speed * worldScale()) / projectile.steps)) {
        sound(randomChoice(['bounce1', 'bounce2']), 0.28);
        puff(projectile, 2, 1, 1.3, 7, '#444');
      }
      if (seekPoint) steerHoming(projectile, seekPoint);
    }
    finishProjectile(projectile);
  }

  function finishProjectile(projectile) {
    if (projectile.kind === 'fragment') return finishFragment(projectile);
    const { tanks } = getState();
    const owner = projectile.owner;
    const missile = owner.missile === projectile;
    if (projectile.life > 0 && (projectile.kind !== 'gatling' || projectile.age > 2)) {
      const target = tanks.find((tank) => !teammates(owner, tank) && projectileHitsTank(projectile, tank));
      if (target) {
        destroy(target, owner);
        projectile.life = 0;
      }
    }
    if (--projectile.life > 0) return;
    if (projectile.life === 0 && projectile.kind === 'bullet') sound('poof', 0.35);
    if (owner.bomb === projectile) {
      sound('fragbomb');
      spawnFragments(projectile);
      equip(owner, 'bullet');
    }
    if (missile) {
      sound('explode2');
      puff(projectile, 8, 3, 6, 25);
      equip(owner, 'bullet');
    }
  }
  function updateMine(p) {
    if (++p.age <= 20) {
      for (let i = 0; i < 4; i++) advanceProjectile(p, (p.speed * worldScale()) / 4);
    }
    return finishMine(p);
  }

  function finishMine(p) {
    const { tanks } = getState();
    if (p.age <= 20) {
      p.speed *= 0.75;
      if (p.age === 20) sound('mineArm', 0.28);
    } else if (tanks.some((t) => !teammates(p.owner, t) && onMine(p, t)) && !p.fuse) {
      if (!p.active) sound('mineActivate');
      p.active = true;
    } else if (p.active && (p.fuse = (p.fuse || 0) + 1) >= 6) {
      sound('mineDetonate');
      sound('fragment');
      spawnFragments(p);
      return false;
    }
    return true;
  }
  // La carga fija la trayectoria original. Las colisiones pueden recortarla
  // temporalmente y el modo clásico recupera la trayectoria al desactivarlas.
  function prepareBeam(p) {
    p.age++;
    if (p.kind === 'laser') {
      if (p.retract) p.path.splice(0, 70);
      return p.path.length > 0;
    }
    if (!p.owner.alive) return false;
    if (p.age === deathRay.charge) {
      sound('deathray', 0.5, false, p.owner.id);
      p.path = traceDeathRay(p);
    }
    if (p.fullPath) p.path = p.fullPath;
    p.clash = undefined;
    return true;
  }

  function laserTarget(p) {
    return p.path.length > 7 && getState().tanks.find((q) => !teammates(p.owner, q) && projectileHitsTank(p, q));
  }

  // Guarda el tramo que acaba de alcanzar la silueta, incluso si el haz expira en este paso.
  function rayStrike(beam, target, previous, hit = rayContact(beam.path, target)) {
    if (!hit) return;
    const start = previous?.clash ? Math.min(previous.path.length - 1, hit.entry) : hit.entry;
    const path = beam.path.slice(Math.max(0, start - 8), hit.entry + 2);
    return { path, color: beam.owner.gun };
  }

  function damageRay(p, allowCounter = false, previous) {
    const t = p.owner;
    const guards = [];
    let lastHit = -1;
    if (p.age >= deathRay.charge) {
      for (const tank of getState().tanks) {
        if (tank === t || !tank.alive || teammates(t, tank)) continue;
        // El choque se resuelve al salir el segundo haz. Hasta entonces solo
        // el tanque a punto de disparar puede aguantar el daño de este rayo.
        const pending = tank.beam;
        const remaining = deathRay.charge - (pending?.age ?? 0);
        const guarded = allowCounter && pending?.kind === 'deathRay' && pending.life > 0 &&
          remaining > 0 && remaining <= deathRay.counterWindow;
        const hit = rayContact(p.path, tank, guarded);
        if (!hit) continue;
        lastHit = Math.max(lastHit, hit.entry);
        if (guarded) guards.push({ ...hit, color: tank.gun, id: tank.id });
        else {
          if (allowCounter) onRayStrike?.(rayStrike(p, tank, previous, hit));
          destroy(tank, t);
        }
      }
    }
    p.guards = guards.length ? guards.sort((a, b) => a.entry - b.entry) : undefined;
    for (const guard of guards) guard.showAfter = lastHit >= guard.exit;
    if (p.age >= deathRay.charge + deathRay.duration) {
      stopRaySound?.(t.id);
      if (t.beam === p) equip(t, 'bullet');
      p.life = 0;
      return false;
    }
    return true;
  }

  function updateBeam(p) {
    p.guards = p.front = undefined;
    if (!prepareBeam(p)) return false;
    if (p.kind !== 'laser') return damageRay(p);
    if (p.retract) return true;
    for (let i = 0; i < 70; i++) {
      advanceProjectile(p, worldScale());
      p.path.push({ x: p.x, y: p.y });
      const target = laserTarget(p);
      if (target) {
        destroy(target, p.owner);
        p.retract = true;
        break;
      }
    }
    if (p.age >= 8) p.retract = true;
    if (p.retract) equip(p.owner, 'bullet');
    return true;
  }

  const interactions = {
    worldScale, deathRay, prepareProjectile, finishProjectile, moveFragment, advanceProjectile,
    steerHoming, finishMine, prepareBeam, damageRay, laserTarget, destroy, equip, spawnFragments,
    sound, puff, pointOnWall,
  };

  function updateAdvancedWeapons() {
    advanceWeapons(getState(), interactions);
  }

  return { turret, equip, steerRemote, steerHoming, projectileHitsTank, onMine, muzzle, advanceProjectile, moveFragment, traceDeathRay, deathRayHits, rayStrike, shootWeapon, stopGatling, driveTank, homingRoute, updateProjectile, updateMine, updateBeam, updateAdvancedWeapons, deathRay };
}
