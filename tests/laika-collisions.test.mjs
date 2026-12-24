import assert from 'node:assert/strict';
import test from 'node:test';
import { createCollisionTactics } from '../src/laika-collisions.mjs';
import { createWeapons } from '../src/weapons.mjs';
import { directionFromAngle } from '../src/geometry.mjs';

// Usa el mismo cañón, barrido, liberación del misil y comprobación del casco que la partida.
function duel(kind = 'bullet', gap = 35) {
  const tank = { x: 0, y: 0, angle: 90, alive: true, boost: { charges: 0, fireAt: 0 }, weapon: 'bullet' };
  const rival = { x: 145, y: 0, angle: -90, alive: true, weapon: kind };
  const incoming = { x: gap, y: 0, angle: -90, heading: -90, speed: 4.5, steps: 7, kind, life: 250, age: 0, owner: rival };
  if (kind === 'remote' || kind === 'homing') rival.missile = incoming;
  const world = {
    advancedCollisions: true, maze: { scale: 50 }, simulationStep: 0, tanks: [tank, rival],
    bullets: [incoming], bulletLimit: 5, mines: [], beams: [], particles: [],
  };
  const common = {
    worldScale: () => 1,
    moveTank(t, command, preview) {
      assert.ok(preview);
      if (command.aim !== undefined) t.angle = command.aim;
      if (command.back) t.x -= 2.5;
    },
  };
  const weapons = createWeapons({
    ...common, getState: () => ({ ...world, options: world }), pointOnWall: (x) => x > (world.wall ?? Infinity),
    sound() {}, syncTurretCollision() {}, puff: () => world.particles.push({}),
    shift(p, length) {
      const d = directionFromAngle(p.angle);
      p.x += d.x * length;
      p.y += d.y * length;
    },
    opaque: (id, x, y) => id === 'body' && x >= 0 && x < 60 && y >= 0 && y < 80,
    chassis: { halfWidth: 30, halfLength: 40 }, turretAnchor: { x: 37.5, y: 75.5 },
    destroy(t) { t.alive = false; }, teammates: () => false,
  });
  const tactics = createCollisionTactics(world, {
    ...common,
    ...weapons,
    cell: p => ({ x: Math.floor(p.x / 50), y: 0 }),
    findPath: (from, to) => Array.from({ length: Math.abs(from.x - to.x) + 1 }),
  });
  const defend = (cmd = {}) => tactics.defend(tank, cmd, [rival]);
  const tick = () => {
    world.simulationStep++;
    weapons.updateAdvancedWeapons();
    world.bullets = world.bullets.filter(b => b.life > 0);
  };
  return { tank, rival, incoming, world, tactics, weapons, defend, tick };
}

test('la defensa respeta el modo, la dificultad, el gatillo, los cupos y el bloqueo posterior al boost', () => {
  const { tank, world, defend } = duel();
  assert.ok(defend()?.fire);
  world.advancedCollisions = false;
  assert.equal(defend(), null);
  world.advancedCollisions = true;
  tank.boost = undefined;
  assert.equal(defend(), null);
  tank.boost = { charges: 4, fireAt: 5 };
  assert.equal(defend(), null);
  world.simulationStep = 5;
  tank.trigger = true;
  assert.equal(defend(), null);
  tank.trigger = false;
  world.bulletLimit = 0;
  assert.equal(defend(), null);
  const reserve = duel('homing', 60);
  reserve.world.bulletLimit = 1;
  assert.equal(reserve.defend(), null);
});

test('intercepta sin cargas y conserva la maniobra sin modificar la partida durante la predicción', () => {
  const { tank, incoming, world, weapons, tactics, defend, tick } = duel('remote', 32);
  const before = structuredClone(world);
  assert.deepEqual(defend({ back: true }), { back: true, fire: true });
  assert.deepEqual(world, before);
  tank.x -= 2.5;
  weapons.shootWeapon(tank);
  tick();
  assert.equal(tactics.counterReady(tank), false);
  tick();
  assert.equal(incoming.life, 0);
  assert.ok(tactics.counterReady(tank));
  assert.ok(tank.alive);
  world.simulationStep += 5;
  assert.equal(tactics.counterReady(tank), false);
});

test('Experta intercepta un remoto en el pasillo y devuelve el control al jugador', () => {
  const { tank, rival, incoming, world, tactics, weapons, tick } = duel('remote', 95);
  tank.angle = 85;
  incoming.heading = 90;
  assert.equal(tactics.defendPassage(tank, [rival]), null);
  incoming.heading = -90;
  const before = structuredClone(world);
  const input = tactics.defendPassage(tank, [rival]);
  assert.ok(input?.fire);
  assert.deepEqual(world, before);
  tank.angle = input.aim;
  weapons.shootWeapon(tank);
  for (let i = 0; incoming.life > 0 && i < 20; i++) tick();
  assert.equal(incoming.life, 0);
  assert.equal(incoming.interceptedBy, tank);
  assert.equal(rival.missile, null);
  assert.ok(tank.alive);
});

test('sin intercepción propia no adelanta el contraataque', () => {
  const { defend, tactics, tank, incoming } = duel();
  assert.ok(defend()?.fire);
  incoming.life = 0;
  incoming.interceptedBy = {};
  assert.equal(tactics.counterReady(tank), false);
});

test('descarta tiros oblicuos, explosivos, paredes y amenazas simultáneas', () => {
  const { defend, tank, world, incoming } = duel();
  tank.angle = 106;
  assert.equal(defend(), null);
  tank.angle = 90;
  world.wall = 22;
  assert.equal(defend(), null);
  delete world.wall;
  world.mines.push({ x: 50, y: 0 });
  assert.equal(defend(), null);
  world.mines = [];
  world.bullets.push({ ...incoming, y: 12 });
  assert.equal(defend(), null);
  assert.equal(duel('frag').defend(), null);
});

test('con láser exige atravesar la amenaza y alcanzar al rival', () => {
  const { tank, rival, weapons, defend, tick } = duel('remote', 66);
  tank.weapon = 'laser';
  rival.y = 30;
  assert.equal(defend(), null);
  rival.y = 0;
  assert.ok(defend()?.fire);
  weapons.shootWeapon(tank);
  tick();
  assert.equal(rival.missile, null);
  tick();
  assert.ok(tank.alive && !rival.alive);
});

test('el bloqueo de disparos respeta la carga y la longitud visible del rayo', () => {
  const { tank, world, tactics, weapons } = duel();
  const ray = { kind: 'deathRay', age: 0, owner: { alive: true }, path: [{ x: 19, y: -40 }, { x: 19, y: 40 }] };
  world.beams.push(ray);
  assert.equal(tactics.blockedByRay(tank, 'bullet'), false);
  ray.age = weapons.deathRay.charge;
  assert.equal(tactics.blockedByRay(tank, 'bullet'), true);
  ray.fullPath = ray.path;
  ray.path = [ray.path[0], { x: 19, y: -10 }];
  assert.equal(tactics.blockedByRay(tank, 'bullet'), false);
});

test('una mina sin armar intercepta una bala o un remoto durante la retirada', () => {
  for (const kind of ['bullet', 'remote']) {
    const { tank, incoming, world, tactics, weapons, tick } = duel(kind, 35);
    tank.weapon = 'mine';
    tank.ammo = 3;
    tank.angle = -90;
    world.advancedCollisions = false;
    assert.equal(tactics.mineShield(tank, { forward: true }), null);
    world.advancedCollisions = true;
    assert.deepEqual(tactics.mineShield(tank, { forward: true }), { forward: true, fire: true });
    weapons.shootWeapon(tank);
    for (let i = 0; i < 8 && incoming.life > 0; i++) tick();
    assert.equal(incoming.interceptedBy, tank);
    assert.ok(tank.alive);
  }
});
