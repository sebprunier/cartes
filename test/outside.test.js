import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  OUTSIDE_MODES,
  boundaryRings,
  insideSpans,
  isInside,
  outsideMode,
  outsideSuffix,
  shapeInside,
  veilOutside,
} from '../src/core/outside.js';
import { extentFromBbox } from '../src/core/tiles.js';

const square = (x, y, side) => [
  [x, y],
  [x + side, y],
  [x + side, y + side],
  [x, y + side],
];

describe('outsideMode', () => {
  it('names four modes, keeping everything by default', () => {
    assert.deepEqual(Object.keys(OUTSIDE_MODES), ['garder', 'decouper', 'estomper', 'effacer']);
    assert.equal(outsideMode().name, 'garder');
    assert.deepEqual([outsideMode('garder').clip, outsideMode('garder').veil], [false, 0]);
    assert.deepEqual([outsideMode('decouper').clip, outsideMode('decouper').veil], [true, 0]);
    assert.equal(outsideMode('effacer').veil, 1);
  });

  it('refuses an unknown name, and one every object inherits, with the names possible', () => {
    for (const name of ['estompe', 'constructor', 3]) {
      assert.throws(() => outsideMode(name), /Valeurs possibles : garder, decouper, estomper, effacer\./);
    }
  });

  it('leaves the name of a file as it was by default', () => {
    assert.equal(outsideSuffix('garder'), '');
    assert.equal(outsideSuffix('estomper'), '-estompe');
  });
});

describe('insideSpans', () => {
  it('gives, row by row, the pixels whose centre is inside', () => {
    const spans = insideSpans([square(2, 1, 4)], 10, 7);
    assert.deepEqual(spans, [[], [2, 6], [2, 6], [2, 6], [2, 6], [], []]);
    assert.ok(isInside(spans, 2, 1) && isInside(spans, 5.9, 4.5));
    assert.ok(!isInside(spans, 6, 1) && !isInside(spans, 3, 0) && !isInside(spans, 3, 99));
  });

  it('leaves the holes out, and joins the parts of a municipality in several pieces', () => {
    const spans = insideSpans([square(0, 0, 8), square(2, 2, 2), square(10, 0, 2)], 14, 8);
    assert.deepEqual(spans[1], [0, 8, 10, 12]);
    assert.deepEqual(spans[3], [0, 2, 4, 8]);
    assert.deepEqual(spans[6], [0, 8]);
  });

  it('crops what falls outside the image', () => {
    const spans = insideSpans([square(-5, -5, 8)], 6, 6);
    assert.deepEqual(spans.slice(0, 4), [[0, 3], [0, 3], [0, 3], []]);
  });

  it('follows a slanted edge, on the real boundary of a municipality', () => {
    const boundary = { polygons: [[[[0.42, 46.77], [0.445, 46.77], [0.445, 46.79], [0.42, 46.77]]]] };
    const extent = extentFromBbox([0.42, 46.77, 0.445, 46.79], 15, 0);
    const spans = insideSpans(boundaryRings(boundary, extent), extent.width, extent.height);
    // A right triangle: its rows widen from its top corner to its base, which nearly fills the bottom row — a
    // pixel is inside when its centre is.
    const [start, end] = spans.at(-1);
    assert.ok(start <= 1 && end >= extent.width - 1, `${start}, ${end} sur ${extent.width}`);
    const widths = spans.map((line) => (line.length ? line[1] - line[0] : 0));
    for (let row = 1; row < widths.length; row++) assert.ok(widths[row] >= widths[row - 1], `ligne ${row}`);
  });

  it('answers at once for an image of zoom 19', () => {
    const ring = Array.from({ length: 5000 }, (_, index) => {
      const angle = (2 * Math.PI * index) / 5000;
      return [20000 + 19000 * Math.cos(angle), 15000 + 14000 * Math.sin(angle)];
    });
    const start = performance.now();
    insideSpans([ring], 40000, 30000);
    assert.ok(performance.now() - start < 5000, `${Math.round(performance.now() - start)} ms`);
  });
});

describe('shapeInside', () => {
  const boundary = [square(10, 10, 20)];
  const within = { spans: insideSpans(boundary, 50, 50), boundaryRings: boundary };

  it('keeps a shape with one point inside, and leaves out one entirely outside', () => {
    assert.ok(shapeInside([square(25, 25, 10)], within));
    assert.ok(!shapeInside([square(35, 35, 5)], within));
  });

  it('keeps a surface that holds the whole municipality, without a point inside it', () => {
    assert.ok(shapeInside([square(0, 0, 45)], within));
    // A line around it holds nothing.
    assert.ok(!shapeInside([square(0, 0, 45)], within, { surface: false }));
  });
});

describe('veilOutside', () => {
  it('whitens what is outside, by the opacity of the veil, and leaves the inside as it was', () => {
    const spans = insideSpans([square(1, 0, 2)], 4, 1);
    const pixels = new Uint8Array(4 * 3).fill(55);
    veilOutside(pixels, 4, 1, spans, 0.5);
    assert.deepEqual([...pixels], [155, 155, 155, 55, 55, 55, 55, 55, 55, 155, 155, 155]);
    veilOutside(pixels, 4, 1, spans, 1);
    assert.deepEqual([...pixels.subarray(0, 3)], [255, 255, 255]);
  });
});
