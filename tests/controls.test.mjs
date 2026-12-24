import assert from 'node:assert/strict';
import test from 'node:test';
import { createControls } from '../src/controls.mjs';

test('asigna movimiento y disparo según el jugador y consume pulsaciones breves', () => {
  const state = { mode: 2, mouseVsLaika: false, mouseTankId: 2, arrowsVsLaika: false, maze: { ox: 10, oy: 20 }, replayActive: false };
  const controls = createControls({
    canvas: {}, panel: { open: false }, canvasWidth: 712, canvasHeight: 484,
    worldScale: () => 1, wallContact: () => false, getState: () => state,
    getLaikaInput: () => ({ forward: true, fire: true }), onReadyClick: () => {},
  });
  const press = (code) => controls.keyDown({ code, repeat: false, preventDefault() {} });
  press('KeyE');
  press('KeyQ');
  press('ArrowLeft');
  press('KeyM');
  assert.deepEqual(controls.control({ id: 0 }), { left: false, right: false, forward: true, back: false, fire: true });
  assert.deepEqual(controls.control({ id: 1 }), { left: true, right: false, forward: false, back: false, fire: true });
  controls.keyUp({ code: 'KeyQ' });
  assert.equal(controls.control({ id: 0 }).fire, true);
  controls.clearTaps();
  assert.equal(controls.control({ id: 0 }).fire, false);
  state.mode = 1;
  state.arrowsVsLaika = true;
  assert.equal(controls.control({ id: 0 }).left, true);
  assert.deepEqual(controls.control({ id: 1, ai: true }), { forward: true, fire: true });
});

test('el puntero dirige al tanque azul y al misil remoto', () => {
  const state = { mode: 3, mouseVsLaika: false, mouseTankId: 2, arrowsVsLaika: false, maze: { ox: 10, oy: 20 }, replayActive: false };
  const controls = createControls({
    canvas: {}, panel: { open: false }, canvasWidth: 712, canvasHeight: 484,
    worldScale: () => 1, wallContact: () => false, getState: () => state,
    getLaikaInput: () => ({}), onReadyClick: () => {},
  });
  controls.mouse.x = 110;
  controls.mouse.y = 120;
  controls.mouse.active = true;
  controls.mouse.down = true;
  assert.deepEqual(controls.control({ id: 2 }), { target: { x: 100, y: 100 }, fire: true });
  const missile = { x: 100, y: 40 };
  const result = controls.control({ id: 2, weapon: 'remote', missile });
  assert.equal(result.aim, 180);
  assert.equal(result.fire, true);
});
