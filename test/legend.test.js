import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { layersShapes, readLayer } from '../src/core/layers.js';
import { LEGEND_CORNERS, legendBoxAt, legendWarning, placeLegend } from '../src/core/legend.js';
import { box } from '../src/core/overlays.js';

const extent = { width: 1000, height: 800, zoom: 14 };
const size = { width: 200, height: 100 };
const PADDING = 10;

/** Shapes of the data, written in pixels: a point, a line or a polygon, with what the platform needs. */
const point = (x, y, { radius = 5, labelBox } = {}) => ({
  points: [{ x, y, radius, box: box(x - radius, y - radius, 2 * radius, 2 * radius), label: labelBox && 'Mairie', labelBox }],
  paths: [],
});
const path = (rings, { fill } = {}) => {
  const vertices = rings.flat();
  const xs = vertices.map(([x]) => x);
  const ys = vertices.map(([, y]) => y);
  const area = box(Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  return { points: [], paths: [{ rings, box: area, fill }] };
};

describe('legendBoxAt', () => {
  it('puts the legend in a corner, away from the edges, and never in the bottom right one of the attribution', () => {
    assert.deepEqual(LEGEND_CORNERS, ['bas-gauche', 'haut-gauche', 'haut-droite']);
    assert.deepEqual(legendBoxAt('bas-gauche', size, extent, PADDING), box(10, 690, 200, 100));
    assert.deepEqual(legendBoxAt('haut-gauche', size, extent, PADDING), box(10, 10, 200, 100));
    assert.deepEqual(legendBoxAt('haut-droite', size, extent, PADDING), box(790, 10, 200, 100));
  });
});

describe('placeLegend', () => {
  it('keeps the bottom left corner, where the legend always was, when nothing tells the corners apart', () => {
    const placed = placeLegend(size, extent, PADDING);
    assert.equal(placed.corner, 'bas-gauche');
    assert.deepEqual([placed.hidden, placed.touched], [0, 0]);
  });

  it('leaves a corner where it would hide a point of the data', () => {
    const placed = placeLegend(size, extent, PADDING, { shapes: [point(50, 750)] });
    assert.equal(placed.corner, 'haut-gauche');
    assert.equal(placed.hidden, 0);
  });

  it('leaves a corner where it would cover the label of a point, the point being outside it', () => {
    const shapes = [point(220, 750, { labelBox: box(160, 740, 50, 14) })];
    assert.equal(placeLegend(size, extent, PADDING, { shapes }).corner, 'haut-gauche');
  });

  it('counts a line or a polygon it covers whole as hidden, and one it crosses as touched', () => {
    const inBottomLeft = path([[[30, 720], [80, 720], [80, 760], [30, 720]]], { fill: '#b3261e' });
    const throughTopLeft = path([[[0, 50], [600, 50]]]);
    const placed = placeLegend(size, extent, PADDING, { shapes: [inBottomLeft, throughTopLeft] });
    assert.equal(placed.corner, 'haut-droite');
    // Forced into the other corners: what each one costs.
    const at = (corner) => placeLegend(size, extent, PADDING, { shapes: [inBottomLeft, throughTopLeft], corner });
    assert.deepEqual([at('bas-gauche').hidden, at('bas-gauche').touched], [1, 0]);
    assert.deepEqual([at('haut-gauche').hidden, at('haut-gauche').touched], [0, 1]);
  });

  it('sees a polygon that holds the whole legend, without a vertex inside it', () => {
    const everywhere = path([[[-50, -50], [1050, -50], [1050, 850], [-50, 850]]], { fill: '#b3261e' });
    const placed = placeLegend(size, extent, PADDING, { shapes: [everywhere], corner: 'haut-gauche' });
    assert.deepEqual([placed.hidden, placed.touched], [0, 1]);
  });

  it('prefers hiding nothing to touching anything, wherever it is', () => {
    // A point hidden in the bottom left corner, a label touched in the top left one: the top right one is free.
    const shapes = [point(50, 750), point(300, 60, { labelBox: box(150, 50, 80, 14) })];
    assert.equal(placeLegend(size, extent, PADDING, { shapes }).corner, 'haut-droite');
  });

  it('then covers the least of the municipality, but only for a clear gain', () => {
    // A map at zoom 3, from the corner of the world: its pixels are those of the world.
    const world = { ...extent, zoom: 3, xMin: 0, yMin: 0 };
    // The municipality fills the map below the row `top`.
    const below = (top) => ({
      polygons: [[[[0, top], [1000, top], [1000, 800], [0, 800]].map(([x, y]) => unproject(x, y, world.zoom))]],
    });
    const half = placeLegend(size, world, PADDING, { boundary: below(400) });
    assert.equal(half.corner, 'haut-gauche');
    assert.equal(half.surface, 0);
    // A sliver of 5 rows of the 100 of the bottom left box: not worth leaving the usual corner.
    assert.equal(placeLegend(size, world, PADDING, { boundary: below(785) }).corner, 'bas-gauche');
  });

  it('takes the corner it is told to, such as the one of the map for its miniature', () => {
    const placed = placeLegend(size, extent, PADDING, { shapes: [point(50, 750)], corner: 'bas-gauche' });
    assert.equal(placed.corner, 'bas-gauche');
    assert.equal(placed.hidden, 1);
  });
});

describe('labels and the legend', () => {
  it('moves a label out of the box of the legend, or drops it', () => {
    const layer = readLayer(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', properties: { nom: 'Mairie' }, geometry: { type: 'Point', coordinates: [0, 0] } }],
      }),
      { fileName: 'points.geojson' },
    );
    const at = { width: 512, height: 512, zoom: 1, xMin: 0, yMin: 0 };
    const [{ points: free }] = layersShapes([layer], at);
    assert.equal(free[0].labelAlign, 'start');
    // The legend over the place to the right of the point: the label goes elsewhere.
    const [{ points: moved }] = layersShapes([layer], at, { avoid: [free[0].labelBox] });
    assert.ok(moved[0].label);
    assert.notEqual(moved[0].labelAlign, 'start');
  });
});

describe('legendWarning', () => {
  it('says how many objects the legend hides, and what to do', () => {
    assert.equal(
      legendWarning(1),
      'La légende cache 1 objet des données ajoutées, dans chacun des coins où elle peut aller : retirez-la pour le voir.',
    );
    assert.match(legendWarning(3), /^La légende cache 3 objets .* retirez-la pour les voir\.$/);
  });
});

/** Longitude and latitude of a pixel of the world at `zoom`. */
function unproject(x, y, zoom) {
  const side = 256 * 2 ** zoom;
  const lon = (x / side) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / side))) * 180) / Math.PI;
  return [lon, lat];
}
