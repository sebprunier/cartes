// Where the legend goes on the map: in the corner where it hides the least of what the map is made to show.

import { box, boxesOverlap } from './overlays.js';
import { boundaryRings, insideSpans, pointInRings } from './outside.js';

// The corners the legend can take, the one it always had first: the bottom right one holds the attribution.
export const LEGEND_CORNERS = ['bas-gauche', 'haut-gauche', 'haut-droite'];

/** The box of a legend of `width` × `height` in a corner of the map, `padding` away from its edges. */
export function legendBoxAt(corner, { width, height }, extent, padding) {
  const x = corner.endsWith('droite') ? extent.width - width - padding : padding;
  const y = corner.startsWith('haut') ? padding : extent.height - height - padding;
  return box(x, y, width, height);
}

/**
 * The corner of the legend, and its box: the one where it hides the fewest objects of the data added, then
 * touches the fewest labels, lines and polygons, then covers the least of the municipality. A corner is given
 * up for another only for a clear gain of surface, so that the legend does not jump from corner to corner for
 * a few pixels. `corner` forces one, as for a miniature that shows the legend where the map will have it.
 */
export function placeLegend(size, extent, padding, { shapes = [], boundary, corner } = {}) {
  const rings = boundary ? boundaryRings(boundary, extent) : [];
  const candidates = (corner ? [corner] : LEGEND_CORNERS).map((name) => {
    const area = legendBoxAt(name, size, extent, padding);
    return { corner: name, box: area, ...coverage(area, shapes), surface: surfaceUnder(area, rings) };
  });
  return candidates.reduce((best, candidate) => (better(candidate, best) ? candidate : best));
}

// Share of the box that another corner must spare of the municipality to be preferred.
const SURFACE_GAIN = 0.1;

function better(candidate, best) {
  if (candidate.hidden !== best.hidden) return candidate.hidden < best.hidden;
  if (candidate.touched !== best.touched) return candidate.touched < best.touched;
  return candidate.surface < best.surface - SURFACE_GAIN;
}

/**
 * What the legend would hide in `area`: the points whose symbol it covers, and the lines or polygons it covers
 * whole, are hidden; the labels it covers, and the lines or polygons it crosses, are touched.
 */
function coverage(area, shapes) {
  let hidden = 0;
  let touched = 0;
  for (const { points, paths } of shapes) {
    for (const point of points) {
      if (boxesOverlap(point.box, area)) hidden++;
      else if (point.label && point.labelBox && boxesOverlap(point.labelBox, area)) touched++;
    }
    for (const path of paths) {
      if (!boxesOverlap(path.box, area)) continue;
      const vertices = path.rings.flat();
      if (vertices.every(([x, y]) => within(area, x, y))) hidden++;
      else if (crosses(path, area)) touched++;
    }
  }
  return { hidden, touched };
}

/** Whether a line or a polygon has a part in `area`: a vertex, a segment through it, or, for a polygon, its inside. */
function crosses({ rings, fill }, area) {
  for (const ring of rings) {
    for (let index = 0; index < ring.length; index++) {
      if (within(area, ...ring[index])) return true;
      const next = ring[index + 1] ?? (fill ? ring[0] : undefined);
      if (next && segmentCrossesBox(ring[index], next, area)) return true;
    }
  }
  return Boolean(fill) && pointInRings(rings, area.x + area.width / 2, area.y + area.height / 2);
}

function within({ x, y, width, height }, px, py) {
  return px >= x && px <= x + width && py >= y && py <= y + height;
}

/** Whether a segment meets one of the sides of a box (its ends being outside of it). */
function segmentCrossesBox(start, end, { x, y, width, height }) {
  const corners = [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
  return corners.some((corner, index) => segmentsCross(start, end, corner, corners[(index + 1) % 4]));
}

function segmentsCross([ax, ay], [bx, by], [cx, cy], [dx, dy]) {
  const side = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return side(ax, ay, bx, by, cx, cy) !== side(ax, ay, bx, by, dx, dy) && side(cx, cy, dx, dy, ax, ay) !== side(cx, cy, dx, dy, bx, by);
}

/** Share of `area` inside the municipality, from 0 to 1: its pixels are counted row by row. */
function surfaceUnder(area, rings) {
  if (rings.length === 0) return 0;
  const width = Math.max(1, Math.round(area.width));
  const height = Math.max(1, Math.round(area.height));
  const shifted = rings.map((ring) => ring.map(([x, y]) => [x - area.x, y - area.y]));
  let inside = 0;
  for (const line of insideSpans(shifted, width, height)) {
    for (let index = 0; index < line.length; index += 2) inside += line[index + 1] - line[index];
  }
  return inside / (width * height);
}

/** What the map says when the legend hides objects of the data added wherever it goes. */
export function legendWarning(hidden) {
  const objects = hidden > 1 ? `${hidden} objets` : '1 objet';
  return (
    `La légende cache ${objects} des données ajoutées, dans chacun des coins où elle peut aller : ` +
    `retirez-la pour ${hidden > 1 ? 'les' : 'le'} voir.`
  );
}
