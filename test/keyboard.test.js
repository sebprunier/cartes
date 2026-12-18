import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { comboboxKey, movedCenter } from '../web/keyboard.js';

describe('comboboxKey', () => {
  const listed = (active, count = 3) => ({ active, count, expanded: true });

  it('goes from the field into the list with the arrows, and round it', () => {
    assert.deepEqual(comboboxKey('ArrowDown', listed(-1)), { active: 0, expanded: true, handled: true });
    assert.deepEqual(comboboxKey('ArrowUp', listed(-1)), { active: 2, expanded: true, handled: true });
    assert.equal(comboboxKey('ArrowDown', listed(1)).active, 2);
    assert.equal(comboboxKey('ArrowDown', listed(2)).active, 0);
    assert.equal(comboboxKey('ArrowUp', listed(0)).active, 2);
  });

  it('opens the list again from the field, once closed', () => {
    assert.deepEqual(comboboxKey('ArrowDown', { active: -1, count: 3, expanded: false }), {
      active: 0,
      expanded: true,
      handled: true,
    });
  });

  it('chooses the option highlighted with Enter, and closes the list with Escape', () => {
    assert.deepEqual(comboboxKey('Enter', listed(1)), { active: 1, expanded: false, choose: 1, handled: true });
    assert.deepEqual(comboboxKey('Escape', listed(1)), { active: -1, expanded: false, handled: true });
  });

  it('leaves to the field the keys it has nothing to do with', () => {
    // Enter without a highlight, Escape with no list, arrows with no option: the field does as it always does.
    assert.equal(comboboxKey('Enter', listed(-1)).handled, false);
    assert.equal(comboboxKey('Escape', { active: -1, count: 3, expanded: false }).handled, false);
    assert.equal(comboboxKey('ArrowDown', { active: -1, count: 0, expanded: false }).handled, false);
    for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'a', 'Tab']) {
      assert.deepEqual(comboboxKey(key, listed(1)), { active: 1, expanded: true, handled: false }, key);
    }
  });
});

describe('movedCenter', () => {
  const share = { x: 0.2, y: 0.25 };

  it('moves the extract by half of what it shows, in the direction of the arrow', () => {
    assert.deepEqual(movedCenter('ArrowRight', { x: 0.5, y: 0.5 }, share), { x: 0.6, y: 0.5 });
    assert.deepEqual(movedCenter('ArrowUp', { x: 0.5, y: 0.5 }, share), { x: 0.5, y: 0.375 });
  });

  it('stops where the extract reaches the edge of the map', () => {
    assert.deepEqual(movedCenter('ArrowLeft', { x: 0.15, y: 0.5 }, share), { x: 0.1, y: 0.5 });
    assert.deepEqual(movedCenter('ArrowLeft', { x: 0.1, y: 0.5 }, share), { x: 0.1, y: 0.5 });
    assert.deepEqual(movedCenter('ArrowDown', { x: 0.5, y: 0.875 }, share), { x: 0.5, y: 0.875 });
  });

  it('stays in the middle of a map the extract shows whole, in that direction', () => {
    assert.deepEqual(movedCenter('ArrowRight', { x: 0.5, y: 0.5 }, { x: 1, y: 0.25 }), { x: 0.5, y: 0.5 });
  });

  it('ignores the other keys', () => {
    assert.equal(movedCenter('Enter', { x: 0.5, y: 0.5 }, share), undefined);
  });
});
