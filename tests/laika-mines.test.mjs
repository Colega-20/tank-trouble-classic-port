import test from 'node:test';
import assert from 'node:assert/strict';
import { createLaika } from '../src/laika.mjs';

for (const [width, height, limit] of [[6, 6, 0], [6, 7, 3], [8, 8, 3], [9, 8, 6]]) {
  test(`Laika respeta el cupo global de ${limit} minas en ${width} × ${height}`, () => {
    const world = { maze: { width, height, scale: 40 }, mines: [] };
    const ai = createLaika(world, {}, 40);
    const tank = { x: 20, y: 20 };
    const box = { type: 'mine' };
    for (let count = 0; count <= limit + 1; count++) {
      assert.equal(ai.acceptsCrate(tank, box), count < limit);
      assert.equal(ai.acceptsCrate(tank, { type: 'laser' }), true);
      assert.equal(ai.acceptsCrate(tank, { ...box, droppedBy: tank }), false);
      world.mines.push({ x: 210, y: 210, owner: count % 2 ? tank : {}, age: count });
    }
    world.mines.length = 0;
    assert.equal(ai.acceptsCrate(tank, box), limit > 0);
  });
}
