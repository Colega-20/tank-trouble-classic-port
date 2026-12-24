import assert from 'node:assert/strict';
import test from 'node:test';
import { createReadyCheck } from '../src/ready-check.mjs';

test('dos jugadores confirman con Q y M', () => {
  const check = createReadyCheck(2);
  assert.equal(check.confirm('Click'), false);
  assert.equal(check.confirm('ShiftLeft'), false);
  assert.equal(check.confirm('KeyQ'), true);
  assert.equal(check.confirm('KeyQ'), false);
  assert.equal(check.complete, false);
  assert.equal(check.confirm('KeyM'), true);
  assert.equal(check.complete, true);
});

test('tres jugadores esperan también al clic', () => {
  const check = createReadyCheck(3);
  check.confirm('KeyM');
  check.confirm('KeyQ');
  assert.equal(check.complete, false);
  check.confirm('Click');
  assert.equal(check.complete, true);
});

test('cualquier jugador abre la espera contra Laika', () => {
  for (const key of ['KeyM', 'KeyQ', 'Click']) {
    const solo = createReadyCheck(1);
    assert.equal(solo.waitingForPartner, false);
    assert.equal(solo.confirm(key), true);
    assert.equal(solo.waitingForPartner, true);
    assert.deepEqual([...solo.ready], [key]);
  }
  const check = createReadyCheck(1);
  assert.equal(check.waitingForPartner, false);
  check.confirm('KeyM');
  assert.equal(check.waitingForPartner, true);
  check.confirm('KeyQ');
  assert.equal(check.complete, false);
  check.confirm('Click');
  assert.equal(check.complete, true);
});
