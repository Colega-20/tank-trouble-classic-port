import assert from 'node:assert/strict';
import test from 'node:test';
import { createWeapons } from '../src/weapons.mjs';
import { clashRays, impactTime } from '../src/weapon-collisions.mjs';
import { visibleRayPaths } from '../src/ray-display.mjs';
import { directionFromAngle } from '../src/geometry.mjs';

// Tablero abierto sin tanques en la zona de impacto. Usa los actualizadores reales.
function arena(cooperative = false, onRayStrike) {
  const state = {
    maze: { scale: 50, h: 3, w: 150, b: 150, wallIndex: { walls: [], bands: [], bandHeight: 25, padding: 25 } },
    tanks: [], bullets: [], mines: [], beams: [], particles: [],
    models: { deathRay: [20] },
  };
  const sounds = [];
  const weapons = createWeapons({
    getState: () => state, worldScale: () => 1, pointOnWall: () => false, onRayStrike,
    sound: (name, volume, loop, ownerId) => sounds.push([name, ownerId]),
    syncTurretCollision() {}, randomInt: () => 0,
    shift: (pose, distance) => {
      const direction = directionFromAngle(pose.angle);
      pose.x += direction.x * distance;
      pose.y += direction.y * distance;
    },
    puff: () => state.particles.push({}), teammates: (owner, tank) => cooperative && owner !== tank && !owner.ai && !tank.ai,
    opaque: (id, x, y) => id === 'body' && x >= 0 && x < 60 && y >= 0 && y < 80,
    chassis: { halfWidth: 30, halfLength: 40 }, turretAnchor: { x: 37.5, y: 75.5 },
    destroy: (tank) => { tank.alive = false; },
  });

  function shot(kind, x, y, angle) {
    const owner = { alive: true, weapon: kind };
    const p = { x, y, age: 0, life: 250, speed: 4.5, steps: 7, kind, angle, heading: angle, owner };
    if (kind === 'homing' || kind === 'remote') owner.missile = p;
    if (kind === 'frag') owner.bomb = p;
    if (kind === 'mine') {
      p.age = 24;
      state.mines.push(p);
    } else if (kind === 'laser' || kind === 'deathRay') {
      owner.beam = p;
      p.path = [{ x, y }];
      state.beams.push(p);
    } else state.bullets.push(p);
    return p;
  }
  function beam(x, y, endX, endY) {
    const ray = shot('deathRay', x, y, 90);
    ray.age = weapons.deathRay.charge;
    ray.path.push({ x: endX, y: endY });
    return ray;
  }
  return { ...state, shot, beam, step: weapons.updateAdvancedWeapons, deathRay: weapons.deathRay, weapons, sounds };
}

test('el Death Ray carga 40 pasos completos y sincroniza los sonidos con cada fase', () => {
  const { weapons, step, sounds, beams } = arena();
  const tank = { id: 1, x: 75, y: 75, angle: 90, alive: true, weapon: 'deathRay' };
  weapons.shootWeapon(tank);
  const ray = beams[0];
  assert.deepEqual(sounds, [['deathCharge', 1]]);
  assert.equal(weapons.turret(tank), 20);
  step();
  assert.equal(ray.age, 0);
  for (let i = 1; i < 40; i++) step();
  assert.equal(ray.age, 39);
  assert.equal(ray.path.length, 1);
  assert.deepEqual(sounds, [['deathCharge', 1]]);
  step();
  assert.equal(ray.age, 40);
  assert.equal(weapons.turret(tank), 31);
  assert.ok(ray.path.length > 1);
  assert.deepEqual(sounds, [['deathCharge', 1], ['deathray', 1]]);
  for (let i = 0; i < 36; i++) step();
  assert.equal(ray.life, 0);
  assert.equal(tank.beam, null);
});

// Los dos emisores usan la creación del arma del juego, con retrasos en pasos de 40 ms.
function counterDuel({ cells, delay, aiSecond = false, secondAngle = -90, advanced = true, spectator = false, behind = false }) {
  const { weapons, step, beams, tanks, maze } = arena();
  maze.w = 500;
  const first = { id: 0, x: 60, y: 75, angle: 90, alive: true, weapon: 'deathRay', ai: !aiSecond };
  const second = { id: 1, x: first.x + cells * maze.scale, y: 75, angle: secondAngle, alive: true, weapon: 'deathRay', ai: aiSecond };
  const third = { id: 2, x: behind ? second.x + 55 : 110, y: 75, angle: 90, alive: true, weapon: 'bullet' };
  tanks.push(first, second);
  if (spectator) tanks.push(third);
  const update = advanced ? step : () => {
    for (const beam of [...beams]) {
      if (!weapons.updateBeam(beam)) beams.splice(beams.indexOf(beam), 1);
    }
  };

  weapons.shootWeapon(first);
  for (let i = 0; i < delay; i++) update();
  weapons.shootWeapon(second);
  for (let i = delay; i <= weapons.deathRay.charge; i++) update();
  return { first, second, third, update, beams };
}

test('la ventana cubre 100 ms a cuatro y siete celdas, con Laika en ambos roles', () => {
  for (const cells of [4, 7]) {
    for (const delay of [2, 3]) {
      for (const aiSecond of [false, true]) {
        const { first, second, third, update } = counterDuel({ cells, delay, aiSecond, spectator: true });
        assert.ok(first.alive && second.alive);
        assert.equal(third.alive, false);
        assert.equal(first.beam.clash, undefined);
        for (let i = 0; i < delay; i++) update();
        assert.ok(first.alive && second.alive);
        assert.ok(first.beam.clash);
        assert.deepEqual(first.beam.clash, second.beam.clash);
      }
    }
  }
});

test('el rayo conserva el daño si el contraataque llega tarde o no alcanza al primer haz', () => {
  const late = counterDuel({ cells: 7, delay: 4 });
  assert.equal(late.second.alive, false);
  const miss = counterDuel({ cells: 4, delay: 3, secondAngle: 0 });
  assert.ok(miss.second.alive);
  for (let i = 0; i < 3; i++) miss.update();
  assert.equal(miss.second.alive, false);
  assert.equal(miss.first.beam.clash, undefined);
  assert.equal(miss.first.beam.guards, undefined);
  assert.deepEqual(visibleRayPaths(miss.first.beam, 0.5), [miss.first.beam.path]);
});

test('el modo clásico no aplica la ventana aunque el rival esté por disparar', () => {
  const duel = counterDuel({ cells: 4, delay: 2, advanced: false });
  assert.equal(duel.second.alive, false);
});

test('la carga tapa el casco durante el margen y la respuesta recorre la curva en dos pasos', () => {
  for (const aiSecond of [true, false]) {
    const { first, second, update } = counterDuel({ cells: 7, delay: 3, aiSecond });
    const a = first.beam, b = second.beam;
    assert.equal(a.guards[0].id, second.id);
    const contact = visibleRayPaths(a, 1)[0].at(-1);
    assert.ok(contact.x < second.x && a.path.at(-1).x > second.x);
    for (let step = 0; step < 3; step++) update();
    const tip = (ray, alpha) => visibleRayPaths(ray, alpha)[0].at(-1).x;
    assert.ok(a.front && b.front);
    assert.equal(tip(a, 0), contact.x);
    assert.equal(tip(b, 0), b.path[0].x);
    for (const ray of [a, b]) {
      assert.ok(tip(ray, 0.1) > tip(ray, 0.5));
      assert.ok(tip(ray, 0.5) > tip(ray, 1));
      assert.deepEqual(visibleRayPaths(JSON.parse(JSON.stringify({
        age: ray.age, path: ray.path, front: ray.front,
      })), 0.75), visibleRayPaths(ray, 0.75));
    }
    const halfway = tip(b, 1);
    update();
    assert.equal(tip(b, 0), halfway);
    assert.equal(tip(b, 1), b.path.at(-1).x);
  }
});

test('el disparo dibuja el tramo que alcanza a otro tanque detrás del defensor', () => {
  const { first, second, third } = counterDuel({ cells: 4, delay: 2, spectator: true, behind: true });
  assert.ok(second.alive && !third.alive);
  const [before, after] = visibleRayPaths(first.beam, 1);
  assert.ok(before.at(-1).x < second.x && after[0].x > second.x);
  assert.ok(after.at(-1).x >= third.x);
});

test('un tercer y cuarto haz se incorporan al choque entre aliados o rivales', () => {
  for (const cooperative of [true, false]) {
    const { beam, step, tanks } = arena(cooperative);
    const rays = [];
    function join(x, y, endX, endY, ai) {
      const ray = beam(x, y, endX, endY);
      Object.assign(ray.owner, { x, y, ai, angle: ray.angle, id: rays.length });
      tanks.push(ray.owner);
      rays.push(ray);
      step();
      assert.ok(rays.every(p => p.owner.alive));
      if (rays.length > 1) {
        assert.ok(ray.front);
        assert.ok(rays.every(p => p.clash && Math.hypot(p.clash.x - 75, p.clash.y - 75) < 0.001));
      }
    }
    // Se añaden los dos primeros antes del primer paso para que ninguno elimine al otro.
    const a = beam(15, 75, 145, 75);
    Object.assign(a.owner, { x: 15, y: 75, ai: false, angle: 90, id: 0 });
    rays.push(a);
    tanks.push(a.owner);
    join(135, 75, 5, 75, true);
    join(75, 15, 75, 145, false);
    join(75, 135, 75, 5, false);
    step();
    step();
    assert.ok(rays.every(ray => !ray.front));
  }
});

test('el último paso de un haz desbloqueado deja una estela en el punto de la baja', () => {
  const strikes = [];
  const { tanks, beams, beam, step, deathRay } = arena(false, strike => strikes.push(strike));
  const emitter = beam(10, 60, 130, 60);
  emitter.owner.gun = '#0000ff';
  emitter.path = Array.from({ length: 61 }, (_, i) => ({ x: 10 + i * 2, y: 60 }));
  emitter.age = deathRay.charge + deathRay.duration - 2;
  beam(55, 35, 55, 95);
  const target = { x: 100, y: 60, angle: 0, alive: true };
  tanks.push(target);
  step();
  assert.ok(emitter.clash && target.alive);
  assert.equal(strikes.length, 0);
  beams.pop();
  step();
  assert.equal(emitter.life, 0);
  assert.equal(target.alive, false);
  assert.equal(strikes.length, 1);
  assert.equal(strikes[0].color, '#0000ff');
  assert.ok(strikes[0].path[0].x <= 55 && strikes[0].path.at(-1).x > 85);
  assert.ok(strikes[0].path.at(-1).x <= target.x);
});

test('el buscador compensa la deriva al cruzar una entrada y prioriza al rival a dos celdas de diferencia', () => {
  const owner = { id: 0, x: 25, y: 25, alive: true };
  const rival = { id: 1, x: 125, y: 25, alive: true };
  const weapons = createWeapons({
    getState: () => ({ tanks: [owner, rival] }),
    worldScale: () => 1,
    cell: p => ({ x: Math.floor(p.x / 50), y: 0 }),
    center: c => ({ x: c.x * 50 + 25, y: 25 }),
    findPath: (a, b) => Array.from({ length: Math.abs(b.x - a.x) + 1 }, (_, i) =>
      ({ x: a.x + Math.sign(b.x - a.x) * i, y: 0 })),
    teammates: () => false,
    pointOnWall: (x, y) => y < 3 || y > 47,
  });
  const missile = { x: 25, y: 9, angle: 60, speed: 4.5, kind: 'homing', owner };
  assert.equal(weapons.homingRoute(missile).target, rival);
  rival.x = 175;
  assert.equal(weapons.homingRoute(missile).target, owner);
  rival.x = 125;
  for (let tick = 0; tick < 25 && missile.x < 50; tick++) {
    const { point } = weapons.homingRoute(missile);
    for (let i = 0; i < 5; i++) {
      weapons.advanceProjectile(missile, missile.speed / 5);
      weapons.steerHoming(missile, point);
    }
  }
  assert.ok(missile.x >= 50 && missile.y > 3 && missile.y < 47);
});

test('el barrido exige coincidir en espacio y tiempo', () => {
  const a = { x: 0, y: 0, p: { x: 20, y: 0 } };
  const b = { x: 10, y: -10, p: { x: 10, y: 10 } };
  assert.ok(impactTime(a, b, 1) < 0.5);
  b.x = b.p.x = 2;
  assert.equal(impactTime(a, b, 1), null);
});

test('las balas de frente se anulan y el choque oblicuo conserva energía y momento', () => {
  const front = arena();
  const a = front.shot('bullet', 0, 0, 90);
  const b = front.shot('bullet', 10, 0, -90);
  front.step();
  assert.deepEqual([a.life, b.life], [0, 0]);

  const side = arena();
  const one = side.shot('bullet', 0, 0, 90);
  const two = side.shot('bullet', 6, -4, 225);
  function totals() {
    const sum = [0, 0, 0];
    for (const p of [one, two]) {
      const v = directionFromAngle(p.angle);
      sum[0] += v.x * p.speed;
      sum[1] += v.y * p.speed;
      sum[2] += p.speed ** 2;
    }
    return sum;
  }
  const original = totals();
  side.step();
  assert.ok(one.life && two.life && one.angle !== 90 && two.angle !== 225);
  totals().forEach((value, i) => assert.ok(Math.abs(value - original[i]) < 1e-6));
});

test('cada bala desaparece solo si pierde más del 60 % de su velocidad de lanzamiento', () => {
  for (const remaining of [0.39, 0.40, 0.41]) {
    const { shot, step, sounds } = arena();
    const slow = shot('bullet', 50, 50, 90);
    slow.launchSpeed = 4.5;
    slow.speed = 3.6; // Ya se había desviado en otro choque.
    const fast = shot('bullet', 54, 50, Math.asin(remaining) * 180 / Math.PI);
    step();
    assert.equal(slow.life > 0, remaining >= 0.40);
    assert.ok(fast.life > 0);
    assert.equal(sounds.filter(([name]) => name === 'poof').length, Number(remaining < 0.40));
  }
});

test('intercepciones entre munición ligera y misiles liberan cada mando', () => {
  for (const a of ['bullet', 'remote', 'homing', 'gatling', 'fragment']) {
    for (const b of ['remote', 'homing', 'gatling', 'fragment']) {
      const { shot, step } = arena();
      const left = shot(a, 0, 0, 90), right = shot(b, 9, 0, -90);
      step();
      assert.deepEqual([left.life, right.life], [0, 0], a + ' con ' + b);
      for (const p of [left, right]) assert.ok(!p.owner.missile);
    }
  }
});

test('una explosión conserva sus fragmentos y una mina sin armar se desactiva', () => {
  for (const kind of ['mine', 'frag']) {
    const { shot, step, bullets } = arena();
    const bomb = shot(kind, 8, 0, -90);
    shot('bullet', 0, 0, 90);
    step();
    assert.equal(bomb.life, 0);
    assert.ok(!bomb.owner.bomb);
    const fragments = bullets.filter(p => p.kind === 'fragment');
    assert.equal(fragments.length, 46);
    bullets.splice(0, bullets.length, ...fragments);
    step();
    assert.ok(fragments.every(p => p.life === 39));
  }
  const { shot, step, bullets } = arena();
  shot('mine', 7, 0, -90).age = 0;
  shot('bullet', 0, 0, 90);
  step();
  assert.equal(bullets.length, 1);
});

test('el rayo activo consume todas las armas sin detonar explosivos', () => {
  for (const kind of ['bullet', 'gatling', 'fragment', 'mine', 'frag', 'homing', 'remote', 'laser']) {
    const { shot, beam, step, bullets } = arena();
    const ray = beam(0, -15, 0, 15);
    const other = shot(kind, kind === 'mine' ? -2 : -6, 0, 90);
    step();
    assert.equal(other.life, 0, kind);
    assert.ok(ray.life && !other.owner.missile && !other.owner.bomb && !other.owner.beam);
    assert.ok(!bullets.some(p => p.life > 0));
  }
});

test('el láser intercepta proyectiles, se anula con otro láser y libera las torretas', () => {
  const { shot, step } = arena();
  const laser = shot('laser', 0, 0, 90);
  const bullet = shot('bullet', 10, 0, -90);
  const counter = shot('laser', 60, 0, -90);
  step();
  assert.deepEqual([laser.life, bullet.life, counter.life], [0, 0, 0]);
  assert.ok(!laser.owner.beam && !counter.owner.beam);
});

test('las entradas laterales mantienen el contacto original y todas las puntas conectadas', () => {
  const { beam } = arena();
  const a = beam(0, 0, 100, 0), b = beam(100, 0, 0, 0);
  clashRays([a, b]);
  const previous = new Map([a, b].map(ray => [ray, { clash: ray.clash }]));
  const c = beam(25, -100, 25, 30), d = beam(80, 100, 80, -30);
  for (const order of [[a, b, c, d], [d, c, b, a]]) {
    clashRays(order, 1, previous);
    assert.deepEqual(a.clash, { x: 50, y: 0 });
    assert.deepEqual(b.clash, a.clash);
    assert.deepEqual(c.path.at(-1), { x: 25, y: 0 });
    assert.deepEqual(d.path.at(-1), { x: 80, y: 0 });
    assert.deepEqual(a.path.at(-1), b.path.at(-1));
  }
  clashRays([a, c], 1, previous);
  assert.deepEqual(a.clash, c.clash);
  assert.equal(a.clash.x, 25);
});

test('dos rayos opuestos se bloquean en medio y un tercero comparte el choque', () => {
  const { beam } = arena();
  const a = beam(0, 0, 100, 0), b = beam(100, 0, 0, 0), c = beam(50, -40, 50, 40);
  clashRays([c, b, a]);
  for (const ray of [a, b, c]) assert.deepEqual(ray.path.at(-1), { x: 50, y: 0 });
  clashRays([a]);
  assert.deepEqual(a.path.at(-1), { x: 100, y: 0 });
});

test('los contornos enfrentados se tocan según la escala y el destello queda entre las puntas', () => {
  const { beam } = arena();
  const a = beam(0, 0, 100, 0), b = beam(100, 4, 0, 4);
  clashRays([a, b], 0.75);
  assert.equal(a.clash, undefined);
  assert.equal(b.clash, undefined);

  clashRays([a, b], 1);
  assert.deepEqual(a.clash, { x: 50, y: 2 });
  assert.deepEqual(b.clash, a.clash);
  assert.equal(a.path.at(-1).y, 0);
  assert.equal(b.path.at(-1).y, 4);
  assert.ok(a.path.at(-1).x < 50 && b.path.at(-1).x > 50);
});

test('un tercer Death Ray toca el extremo activo de un choque entre contornos', () => {
  const { beam } = arena();
  const a = beam(0, 0, 100, 0), b = beam(100, 4, 0, 4);
  const c = beam(50, 120, 50, 2);
  clashRays([a, b, c]);
  assert.deepEqual(a.clash, { x: 50, y: 2 });
  assert.deepEqual(b.clash, a.clash);
  assert.ok(c.clash);
  assert.deepEqual(c.path.at(-1), { x: 50, y: 4 });
});

test('el daño y las intercepciones terminan en el cruce hasta que expira el bloqueador', () => {
  const { beam, shot, step, beams, tanks, deathRay } = arena();
  const a = beam(0, 0, 100, 0), b = beam(40, -20, 40, 25);
  b.age = deathRay.charge + deathRay.duration - 1;
  const target = { x: 100, y: 0, alive: true, angle: 0 };
  tanks.push(target);
  const p = shot('bullet', 70, -6, 180);
  step();
  assert.equal(b.life, 0);
  assert.equal(a.path.at(-1).x, 40);
  assert.ok(target.alive && p.life > 0);
  beams.pop();
  step();
  assert.equal(a.path.at(-1).x, 100);
  assert.equal(target.alive, false);
  assert.equal(p.life, 0);
});

test('un tercer rayo encuentra el tramo visible y los cruces se recalculan al retirarlo', () => {
  const { beam } = arena();
  const a = beam(0, 0, 100, 0), b = beam(80, -20, 80, 30), c = beam(20, -100, 20, 10);
  clashRays([a, b, c]);
  assert.deepEqual(a.clash, { x: 20, y: 0 });
  assert.deepEqual(c.clash, a.clash);
  assert.equal(b.clash, undefined);
  clashRays([a, b]);
  assert.deepEqual(a.clash, { x: 80, y: 0 });
  assert.deepEqual(b.clash, a.clash);
});
