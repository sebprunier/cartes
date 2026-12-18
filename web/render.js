// Rendering of the map on a canvas, in the browser: tiles, outline and attribution.

import { layersShapes, legendEntries, legendTitle } from './core/layers.js';
import { placeLegend } from './core/legend.js';
import {
  ATTRIBUTION_BACKGROUND,
  ATTRIBUTION_COLOR,
  OUTLINE_COLOR,
  attributionLayout,
  boundaryPath,
  legendBoxLayout,
  legendLayout,
  legendPoint,
  outlineStrokeWidth,
} from './core/overlays.js';
import { grayscaleRgba } from './core/image.js';
import { isInside } from './core/outside.js';
import { TILE_SIZE } from './core/tiles.js';

/** White canvas of the size of the extent, with its 2D context. */
export function createCanvas(width, height) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error(`Le navigateur refuse une image de ${width} × ${height} px.`);
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  return { canvas, context };
}

/**
 * Whether the browser can really draw an image of this size: canvases have a maximum size, which varies with
 * the browser and the machine, and which is reached silently.
 */
export function canRender(width, height) {
  try {
    const { canvas, context } = createCanvas(width, height);
    context.fillStyle = '#000000';
    context.fillRect(width - 1, height - 1, 1, 1);
    const drawn = context.getImageData(width - 1, height - 1, 1, 1).data;
    canvas.width = canvas.height = 0; // Frees the memory right away.
    return drawn[0] === 0 && drawn[3] === 255;
  } catch {
    return false;
  }
}

/**
 * The tile made gray pixel by pixel, with the coefficients of the Node engine: the filter of the canvas is
 * ignored by Safari, and applies other coefficients elsewhere.
 */
async function grayBitmap(bitmap) {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d');
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  grayscaleRgba(image.data);
  context.putImageData(image, 0, 0);
  return canvas.transferToImageBitmap();
}

/**
 * Draws a downloaded tile at its place in the image, with the opacity of its layer. With `detect`, also tells
 * whether the tile holds anything visible — a layer that draws nothing gets no line in the legend. Reading its
 * pixels back costs a little, and is asked only for the layers that have a legend.
 */
export async function drawTile(
  context,
  extent,
  tile,
  { grayscale = false, opacity = 1, detect = false, scale = 1, clip, inside } = {},
) {
  let bitmap = await createImageBitmap(new Blob([tile.content]));
  if (grayscale) bitmap = await grayBitmap(bitmap);
  context.save();
  if (clip) context.clip(clip, 'evenodd');
  context.globalAlpha = opacity;
  // A tile of a lower zoom level, drawn larger pixel by pixel, as the Node engine does: smoothed, it looked no
  // better and weighed more.
  context.imageSmoothingEnabled = scale === 1;
  const side = TILE_SIZE * scale;
  context.drawImage(bitmap, tile.x * side - extent.xMin, tile.y * side - extent.yMin, side, side);
  context.restore();
  const place = { x: tile.x * side - extent.xMin, y: tile.y * side - extent.yMin, width: side, height: side };
  const visible = detect ? hasVisiblePixel(bitmap, place, inside) : undefined;
  bitmap.close();
  return visible;
}

/** A legend published by a map service, as an entry the legend can draw: the image and its natural size. */
export async function legendImageEntry(content) {
  const bitmap = await createImageBitmap(new Blob([content]));
  return { image: bitmap, width: bitmap.width, height: bitmap.height };
}

/** Draws one image of a WMS layer at its place, scaled when it was asked for at a lower resolution. */
export async function drawWmsBlock(context, block, content, { opacity = 1, clip, inside } = {}) {
  const bitmap = await createImageBitmap(new Blob([content]));
  context.save();
  if (clip) context.clip(clip, 'evenodd');
  context.globalAlpha = opacity;
  context.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, block.x, block.y, block.width, block.height);
  context.restore();
  const visible = hasVisiblePixel(bitmap, block, inside);
  bitmap.close();
  return visible;
}

/**
 * Whether an image holds anything visible, or is all transparent. With `inside` — the layers being cut at the
 * municipality, see outside.js —, only what falls inside it counts, the image being drawn at `place` in the map.
 */
function hasVisiblePixel(bitmap, place, inside) {
  const probe = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
  probe.drawImage(bitmap, 0, 0);
  const { data } = probe.getImageData(0, 0, bitmap.width, bitmap.height);
  const [scaleX, scaleY] = [place.width / bitmap.width, place.height / bitmap.height];
  for (let index = 3; index < data.length; index += 4) {
    if (data[index] === 0) continue;
    if (!inside) return true;
    const pixel = (index - 3) / 4;
    const x = place.x + ((pixel % bitmap.width) + 0.5) * scaleX;
    const y = place.y + (Math.floor(pixel / bitmap.width) + 0.5) * scaleY;
    if (isInside(inside.spans, x, y)) return true;
  }
  return false;
}

/** Draws what `draw` draws inside the municipality only, when `clip` — its Path2D — is given. */
export function clipped(context, clip, draw) {
  context.save();
  if (clip) context.clip(clip, 'evenodd');
  draw();
  context.restore();
}

/**
 * Lays the white veil over what is outside the municipality: `area` is the rectangle of the image to cover, and
 * `boundary` the path data of the boundary, in the same coordinates. `opacity` 1 erases what is outside.
 */
export function drawVeil(context, area, boundary, opacity) {
  if (opacity <= 0) return;
  context.save();
  context.fillStyle = `rgba(255, 255, 255, ${opacity})`;
  context.fill(new Path2D(`M${area.x},${area.y}h${area.width}v${area.height}h${-area.width}Z${boundary}`), 'evenodd');
  context.restore();
}

/** Draws the municipality boundary, from the same path as the one used by the command line. */
export function drawBoundary(context, boundary, extent) {
  context.save();
  context.strokeStyle = OUTLINE_COLOR;
  context.lineWidth = outlineStrokeWidth(extent);
  context.lineJoin = 'round';
  context.stroke(new Path2D(boundaryPath(boundary, extent).path));
  context.restore();
}

/**
 * Draws the data layers, from their shapes (`layersShapes`): zones and lines, then points and their labels. They
 * are shaped together, so that the labels of two layers do not write over each other.
 */
export function drawLayers(context, shapes) {
  for (const layer of shapes) drawShapes(context, layer);
}

/** Draws filled and stroked paths, shared by the data layers and the layers drawn from vector tiles. */
export function drawPaths(context, paths) {
  context.save();
  context.lineJoin = 'round';
  context.lineCap = 'round';
  for (const { path, color, strokeWidth, fill, fillOpacity, fillRule = 'nonzero', dash } of paths) {
    const shape = new Path2D(path);
    if (fill) {
      context.globalAlpha = fillOpacity;
      context.fillStyle = fill;
      context.fill(shape, fillRule);
      context.globalAlpha = 1;
    }
    if (color && strokeWidth > 0) {
      context.strokeStyle = color;
      context.lineWidth = strokeWidth;
      context.setLineDash(dash ?? []);
      context.stroke(shape);
    }
  }
  context.restore();
}

/** Writes labels centred on their point, in bold over a white halo: the codes of the zones of a PLU. */
export function drawLabels(context, labels) {
  context.save();
  context.lineJoin = 'round';
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  for (const { text, x, y, fontSize, color } of labels) {
    context.font = `bold ${fontSize}px sans-serif`;
    context.strokeStyle = '#ffffff';
    context.lineWidth = Math.max(2, Math.round(fontSize / 4));
    context.strokeText(text, x, y);
    context.fillStyle = color;
    context.fillText(text, x, y);
  }
  context.restore();
}

function drawShapes(context, { points, paths, fontSize }) {
  drawPaths(context, paths);
  context.save();
  context.lineJoin = 'round';
  context.lineCap = 'round';

  context.font = `${fontSize}px sans-serif`;
  context.textBaseline = 'alphabetic';
  for (const point of points) {
    context.beginPath();
    context.arc(point.x, point.y, point.radius, 0, 2 * Math.PI);
    context.fillStyle = point.color;
    context.fill();
    context.strokeStyle = '#ffffff';
    context.lineWidth = Math.max(1, Math.round(point.radius / 3));
    context.stroke();
    if (!point.label) continue;
    // The white outline keeps the label readable over a busy map.
    context.textAlign = { start: 'left', end: 'right', middle: 'center' }[point.labelAlign];
    context.strokeStyle = '#ffffff';
    context.lineWidth = Math.max(2, Math.round(fontSize / 4));
    context.strokeText(point.label, point.labelX, point.labelY);
    context.fillStyle = point.color;
    context.fillText(point.label, point.labelX, point.labelY);
  }
  context.restore();
}

/**
 * The legend of the data layers, measured with the fonts of `context`, and its place: the corner where it hides
 * the least of them (see legend.js), `shapes` being those of the data layers and `boundary` the municipality;
 * `corner` forces a corner. Undefined when there is nothing to show.
 */
export function legendPlacement(context, layers, extent, extra = [], { shapes, boundary, corner } = {}) {
  const entries = legendEntries(layers, extent, extra);
  if (entries.length === 0) return undefined;

  const layout = legendLayout(extent);
  const title = legendTitle(layers, extra);
  context.save();
  context.font = `bold ${layout.fontSize}px sans-serif`;
  const titleWidth = context.measureText(title).width;
  context.font = `${layout.fontSize}px sans-serif`;
  const labelWidths = entries.map((entry) => (entry.image ? 0 : context.measureText(entry.label).width));
  context.restore();
  const sized = legendBoxLayout({ entries, titleWidth, labelWidths, layout, extent });
  const placed = placeLegend({ width: sized.boxWidth, height: sized.boxHeight }, extent, layout.padding, {
    shapes: shapes ?? layersShapes(layers, extent),
    boundary,
    corner,
  });
  return { ...sized, ...placed, title, layout };
}

/** Draws the legend placed by `legendPlacement`. */
export function drawLegend(context, legend) {
  const { title, layout, rows, symbolWidth, boxWidth, boxHeight } = legend;
  const { fontSize, padding, symbolSize, lineHeight } = layout;
  const { x, y } = legend.box;
  context.save();
  context.textBaseline = 'middle';
  context.textAlign = 'left';
  context.fillStyle = ATTRIBUTION_BACKGROUND;
  context.fillRect(x, y, boxWidth, boxHeight);

  context.font = `bold ${fontSize}px sans-serif`;
  context.fillStyle = ATTRIBUTION_COLOR;
  context.fillText(title, x + padding, y + padding + lineHeight / 2);

  context.font = `${fontSize}px sans-serif`;
  let top = y + padding + lineHeight;
  rows.forEach(({ entry, height, scale }) => {
    if (entry.image) {
      context.drawImage(entry.image, x + padding, top, entry.width * scale, entry.height * scale);
    } else {
      const middle = top + height / 2;
      drawLegendSymbol(context, entry, x + padding, middle, symbolSize, symbolWidth);
      context.fillStyle = ATTRIBUTION_COLOR;
      context.fillText(entry.label, x + 2 * padding + symbolWidth, middle);
    }
    top += height;
  });
  context.restore();
}

/** The symbol of a legend line, centred in the column of the symbols, `width` wide. */
function drawLegendSymbol(context, entry, left, middle, size, width) {
  const { shape, color } = entry;
  context.fillStyle = color;
  context.strokeStyle = color;
  context.lineWidth = Math.max(2, Math.round(size / 5));
  if (shape === 'point') {
    const { radius, strokeWidth } = legendPoint(entry, size);
    context.beginPath();
    context.arc(left + width / 2, middle, radius, 0, 2 * Math.PI);
    context.fill();
    context.strokeStyle = '#ffffff';
    context.lineWidth = strokeWidth;
    context.stroke();
    return;
  }
  const x = left + (width - size) / 2;
  if (shape === 'line') {
    context.beginPath();
    context.moveTo(x, middle);
    context.lineTo(x + size, middle);
    context.stroke();
    return;
  }
  context.globalAlpha = 0.35;
  context.fillRect(x, middle - size / 2, size, size);
  context.globalAlpha = 1;
  context.lineWidth = Math.max(1, Math.round(size / 8));
  context.strokeRect(x, middle - size / 2, size, size);
}

/** Draws the attribution of the data sources in the bottom right corner, on a light background. */
export function drawAttribution(context, text, extent) {
  const { fontSize, padding, maxWidth } = attributionLayout(extent);
  context.save();
  context.font = `${fontSize}px sans-serif`;
  context.textBaseline = 'top';

  const lines = wrapText(context, text, maxWidth);
  const lineHeight = Math.round(fontSize * 1.25);
  const textWidth = Math.max(...lines.map((line) => context.measureText(line).width));
  const boxWidth = Math.ceil(textWidth) + 2 * padding;
  const boxHeight = lines.length * lineHeight + 2 * padding;
  const x = extent.width - boxWidth - padding;
  const y = extent.height - boxHeight - padding;

  context.fillStyle = ATTRIBUTION_BACKGROUND;
  context.fillRect(x, y, boxWidth, boxHeight);
  context.fillStyle = ATTRIBUTION_COLOR;
  lines.forEach((line, index) => context.fillText(line, x + padding, y + padding + index * lineHeight));
  context.restore();
}

/** Splits the text into lines no wider than maxWidth, at word boundaries. */
function wrapText(context, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Encodes the canvas in the requested format (png or jpg). */
export function toBlob(canvas, format) {
  return canvas.convertToBlob(format === 'jpg' ? { type: 'image/jpeg', quality: 0.92 } : { type: 'image/png' });
}
