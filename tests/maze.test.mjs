import assert from 'node:assert/strict';
import test from 'node:test';
import { createMazeTools } from '../src/maze.mjs';

test('las consultas usan el mapa actual tras cambiar de ronda', () => {
  const previousPath2D = globalThis.Path2D;
  globalThis.Path2D = class { rect() {} };
  try {
    let current;
    const tools = createMazeTools(() => current, () => 1);
    const grid = [
      [[1, 0, 0], [1, 0, 0]],
      [[1, 0, 0], [1, 0, 0]],
    ];
    assert.equal(tools.calcReachable(grid, 0, 0).length, 4);

    current = tools.buildBoard(grid, 2, 2, []);
    assert.deepEqual(tools.findPath({ x: 0, y: 0 }, { x: 1, y: 1 })[0], { x: 0, y: 0 });
    assert.equal(current.walls.length, 4);
    assert.equal(tools.pointOnWall(...Object.values(tools.center({ x: 0, y: 0 }))), false);
    assert.deepEqual(tools.cell(tools.center({ x: 1, y: 1 })), { x: 1, y: 1 });
    const formerScale = tools.worldScale();
    current = tools.buildBoard([[[1, 0, 0]]], 1, 1, []);
    assert.notEqual(tools.worldScale(), formerScale);
    assert.deepEqual(tools.cell(tools.center({ x: 0, y: 0 })), { x: 0, y: 0 });
    assert.equal(tools.pointOnWall(-1, 0), true);
  } finally {
    globalThis.Path2D = previousPath2D;
  }
});
