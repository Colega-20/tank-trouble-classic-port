import assert from 'node:assert/strict';
import test from 'node:test';
import { firstWallImpact, findWallContact, indexWalls, wallsNear } from '../src/collision.mjs';
import { angleTo, directionFromAngle, normalizeAngle } from '../src/geometry.mjs';

const walls = [
  [0, 0, 4, 160], [196, 0, 4, 160], [0, 0, 200, 4], [0, 156, 200, 4],
  [100, 36, 3, 92], [40, 60, 62, 4], [20, 132, 40, 4],
];
const index = indexWalls(walls, 25, 160);
const withoutIndex = { ...index, bands: [] };
const chassis = [{
  left: -4, right: 4, top: -6, bottom: 6,
  axes: [{x:1,y:0,min:-4,max:4}, {x:0,y:1,min:-6,max:6}],
}];

test('los ángulos respetan la convención del lienzo y el cruce de 180°', () => {
  assert.deepEqual(directionFromAngle(0), { x: 0, y: -1 });
  assert.equal(angleTo({x:0,y:0}, {x:3,y:0}), 90);
  assert.equal(normalizeAngle(-179 - 179), 2);
});

test('el índice conserva el contacto y el orden de los muros', () => {
  let comparisons = 0;
  let scanned = 0;
  for (let y = -2; y <= 162; y += 2) {
    for (let x = -2; x <= 202; x += 2) {
      assert.deepEqual(findWallContact(index,x,y,chassis), findWallContact(withoutIndex,x,y,chassis));
      scanned += wallsNear(index,y-6,y+6).length;
      comparisons++;
    }
  }
  assert.ok(scanned < comparisons * walls.length);
  const rightOfJunction = (contact) => contact.x > 0;
  assert.deepEqual(
    findWallContact(index,103,62,chassis,rightOfJunction),
    findWallContact(withoutIndex,103,62,chassis,rightOfJunction),
  );
});

test('un fragmento rápido se detiene antes de un muro y del borde exterior', () => {
  assert.equal(firstWallImpact(index,{x:80,y:84},40,0,1), 19/40);
  assert.equal(firstWallImpact(index,{x:192,y:84},15,0,1), 3/15);
  assert.equal(firstWallImpact(index,{x:80,y:17},40,0,1), null);
});

test('detecta la esquina y deja salir un fragmento que nace cerca del muro', () => {
  assert.equal(firstWallImpact(index,{x:90,y:26},20,20,1), 9/20);
  assert.equal(firstWallImpact(index,{x:99.5,y:84},-15,0,1), null);
  assert.equal(firstWallImpact(index,{x:99.5,y:84},15,0,1), .5/15);
});

test('el barrido conserva el resultado en franjas y consultas largas', () => {
  for (let y=7; y<155; y+=7) {
    for (let x=7; x<194; x+=11) {
      for (const [dx,dy] of [[10,0],[-4,8],[9,-15],[-25,-80]]) {
        assert.equal(firstWallImpact(index,{x,y},dx,dy,1), firstWallImpact(withoutIndex,{x,y},dx,dy,1));
      }
    }
  }
});
