import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { cssColor } from '../src/core/colors.js';

describe('cssColor', () => {
  it('keeps the colors a file may carry, as they are written', () => {
    for (const color of [
      '#abc',
      '#abcd',
      '#B3261E',
      '#b3261e80',
      'red',
      'DarkBlue',
      'transparent',
      'none',
      'rgb(200, 30, 90)',
      'rgba(200,30,90,.5)',
      'rgb(78% 12% 35% / 50%)',
      'hsl(120deg 100% 25%)',
    ]) {
      assert.equal(cssColor(color), color);
    }
    assert.equal(cssColor('  #abc '), '#abc');
  });

  it('refuses everything else', () => {
    for (const value of [
      undefined,
      null,
      '',
      12,
      {},
      'rouge',
      'constructor',
      '#12345',
      'b3261e',
      'url(#a)',
      'rgb(0,0,0)"/><rect',
      'red"/><rect width="100" height="100" fill="green',
      "red' onload='",
      'red\n"',
    ]) {
      assert.equal(cssColor(value), undefined, String(value));
    }
  });

  it('answers at once, whatever the length of what it is given', () => {
    const start = performance.now();
    assert.equal(cssColor(`rgb(${'1 '.repeat(500000)}`), undefined);
    assert.ok(performance.now() - start < 1000);
  });
});
