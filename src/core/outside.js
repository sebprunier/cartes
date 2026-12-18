// What a map shows outside the municipality (#50, #51): everything the basemap gives, as by default, or less —
// its layers cut at the boundary, the outside faded under a white veil, or erased. And which pixels of the image
// are inside the boundary, computed once and shared by every platform: the Node engine blends and veils pixel by
// pixel, a canvas clips with a Path2D but asks here what its legend may name.

import { lonLatToPixel } from './tiles.js';

// How much of the white veil lies over what is outside, when it is faded. A name in black outside the municipality
// then stands at 2.9:1 against white: still read, and second to the municipality. Compared on Colombiers at zoom 15
// on 18 December 2026, in color and in gray: 4:1 at 0.5, where the outside competed, and 2:1 at 0.7, where its
// names faded away.
export const FADE_OPACITY = 0.6;

// The modes, by the name the tools give them. `clip` cuts the layers at the boundary, `veil` lays white over the
// outside, `suffix` ends the name of the file. The data added stay whole: a collection point just across the
// limit is used by the inhabitants. So do the outline, the legend and the attribution.
export const OUTSIDE_MODES = {
  garder: { label: 'Tout garder', clip: false, veil: 0 },
  decouper: { label: 'Couches limitées à la commune', clip: true, veil: 0, suffix: 'decoupe' },
  estomper: { label: 'Estomper l’extérieur', clip: false, veil: FADE_OPACITY, suffix: 'estompe' },
  effacer: { label: 'Effacer l’extérieur', clip: true, veil: 1, suffix: 'efface' },
};
export const DEFAULT_OUTSIDE = 'garder';

export class OutsideError extends Error {}

/** The mode named, or the default one when none is; an unknown name is refused, with the names possible. */
export function outsideMode(name = DEFAULT_OUTSIDE) {
  if (typeof name === 'string' && Object.hasOwn(OUTSIDE_MODES, name)) return { name, ...OUTSIDE_MODES[name] };
  throw new OutsideError(
    `Valeur inconnue pour ce qui est hors de la commune : ${name}. ` +
      `Valeurs possibles : ${Object.keys(OUTSIDE_MODES).join(', ')}.`,
  );
}

/** The rings of the boundary, its holes included, in pixels of the image of `extent`. */
export function boundaryRings(boundary, extent) {
  return boundary.polygons.flat().map((ring) =>
    ring.map(([lon, lat]) => {
      const [x, y] = lonLatToPixel(lon, lat, extent.zoom);
      return [x - extent.xMin, y - extent.yMin];
    }),
  );
}

/**
 * For each row of an image of `width` × `height` pixels, the spans of the pixels inside the rings — those whose
 * centre is —, as [start, end) pairs in increasing order. The rings follow the even-odd rule: a hole of a polygon
 * is outside, and so is what lies between the polygons of a municipality in several parts.
 * A row is computed from the edges that cross it, kept sorted by the row they start at: the whole image of a
 * municipality at zoom 19 — 31,000 rows, thousands of edges — takes a fraction of a second.
 */
export function insideSpans(rings, width, height) {
  const edges = [];
  for (const ring of rings) {
    for (let index = 0; index < ring.length; index++) {
      const [x0, y0] = ring[index];
      const [x1, y1] = ring[(index + 1) % ring.length];
      if (y0 === y1) continue;
      const [top, bottom] = y0 < y1 ? [[x0, y0], [x1, y1]] : [[x1, y1], [x0, y0]];
      // The rows whose centre, at row + 0.5, falls between the ends of the edge, the lower one left out.
      const first = Math.max(0, Math.ceil(top[1] - 0.5));
      const last = Math.min(height - 1, Math.ceil(bottom[1] - 0.5) - 1);
      if (first > last) continue;
      edges.push({ first, last, x: top[0], y: top[1], slope: (bottom[0] - top[0]) / (bottom[1] - top[1]) });
    }
  }
  edges.sort((one, other) => one.first - other.first);

  const spans = new Array(height);
  let active = [];
  let next = 0;
  for (let row = 0; row < height; row++) {
    while (next < edges.length && edges[next].first === row) active.push(edges[next++]);
    active = active.filter((edge) => edge.last >= row);
    const centre = row + 0.5;
    const crossings = active.map((edge) => edge.x + (centre - edge.y) * edge.slope).sort((a, b) => a - b);
    const line = [];
    for (let index = 0; index + 1 < crossings.length; index += 2) {
      // The pixels whose centre, at x + 0.5, lies between two crossings.
      const start = Math.max(0, Math.ceil(crossings[index] - 0.5));
      const end = Math.min(width, Math.ceil(crossings[index + 1] - 0.5));
      if (end > start) line.push(start, end);
    }
    spans[row] = line;
  }
  return spans;
}

/** Whether the pixel at (x, y) is inside, according to the spans of its row. */
export function isInside(spans, x, y) {
  const line = spans[Math.floor(y)];
  if (!line) return false;
  for (let index = 0; index < line.length; index += 2) {
    if (x < line[index]) return false;
    if (x < line[index + 1]) return true;
  }
  return false;
}

/**
 * Whether a shape of a layer, given by its rings in pixels of the image, is at least partly inside: one of its
 * points is, or — for a surface that holds the whole municipality, or a part of it, without a point inside — one
 * point of the boundary is inside the surface. Two outlines crossing without either holding a point of the
 * other are not seen: thin as they would both have to be, that is rare, and costs at most a line of legend.
 */
export function shapeInside(rings, { spans, boundaryRings: boundary }, { surface = true } = {}) {
  for (const ring of rings) for (const [x, y] of ring) if (isInside(spans, x, y)) return true;
  if (!surface) return false;
  let [xMin, yMin, xMax, yMax] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of rings) {
    for (const [x, y] of ring) {
      xMin = Math.min(xMin, x);
      yMin = Math.min(yMin, y);
      xMax = Math.max(xMax, x);
      yMax = Math.max(yMax, y);
    }
  }
  for (const ring of boundary) {
    for (const [x, y] of ring) {
      if (x >= xMin && x <= xMax && y >= yMin && y <= yMax && pointInRings(rings, x, y)) return true;
    }
  }
  return false;
}

/** Even-odd test of a point against rings. */
export function pointInRings(rings, x, y) {
  let inside = false;
  for (const ring of rings) {
    for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
      const [xi, yi] = ring[index];
      const [xj, yj] = ring[previous];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/**
 * Lays the white veil over what is outside, in raw pixels of `channels` channels: `opacity` 1 erases it. What
 * the veil covers was drawn before it — the basemap and the layers —, what comes after stays as drawn.
 */
export function veilOutside(pixels, width, height, spans, opacity, channels = 3) {
  if (opacity <= 0) return;
  const veil = (from, to, row) => {
    for (let index = (row * width + from) * channels; index < (row * width + to) * channels; index++) {
      pixels[index] = Math.round(pixels[index] + (255 - pixels[index]) * opacity);
    }
  };
  for (let row = 0; row < height; row++) {
    const line = spans[row] ?? [];
    let from = 0;
    for (let index = 0; index < line.length; index += 2) {
      veil(from, line[index], row);
      from = line[index + 1];
    }
    veil(from, width, row);
  }
}

/** The suffix of the name of a file made with this mode, empty by default: names guaranteed since 1.0.0 stay. */
export function outsideSuffix(name) {
  const { suffix } = outsideMode(name);
  return suffix ? `-${suffix}` : '';
}
