// Preview of the map before generating it. It is drawn with the same code as the map itself, so that what the
// preview shows is what the file will contain: the whole municipality reduced to a miniature, and a window of
// its center at real size, which tells whether the labels will still be readable once printed.

import { BASEMAPS } from './core/basemaps.js';
import { layersShapes, layersSource } from './core/layers.js';
import {
  chooseMapLayers,
  drawnAtZoom,
  isTileLayer,
  resolveMapLayers,
  isUrbanismLayer,
  isVectorLayer,
  isWmsLayer,
  mapLayerLegendEntries,
  vectorStyleOf,
} from './core/maplayers.js';
import { extentBbox, readUrbanPlan, urbanPlanDrawing } from './core/urbanism.js';
import { fetchWmsImages, wmsLegendEntries, wmsRequests } from './core/wms.js';
import { categoriesInTiles, readVectorLayer, vectorTileShapes } from './core/vectortiles.js';
import { withUpdateDates } from './core/metadata.js';
import { BOUNDARY_SOURCE } from './core/municipalities.js';
import { attributionText, boundaryPath } from './core/overlays.js';
import { boundaryRings, insideSpans, outsideMode } from './core/outside.js';
import { downloadTiles, extentFromBbox, extentWindow, fetchTile, layerTiles, tilesInExtent } from './core/tiles.js';
import { engine } from './engine.js';
import {
  clipped,
  createCanvas,
  drawAttribution,
  drawBoundary,
  drawLayers,
  drawLabels,
  drawLegend,
  drawPaths,
  drawTile,
  drawVeil,
  drawWmsBlock,
  legendImageEntry,
  legendPlacement,
} from './render.js';

// Sizes in pixels of the two views, chosen to stay readable on a page without downloading many tiles.
const OVERVIEW_SIDE = 700;
const DETAIL_WIDTH = 700;
const DETAIL_HEIGHT = 420;
const CONCURRENCY = 6;

// The zoning and the prescriptions of the municipality previewed, read once: the miniature and every move of the
// detail draw them again.
const urbanPlansRead = new Map();

function urbanPlanOf(layer, boundary, extent) {
  const key = `${boundary.inseeCode} ${layer.content ?? 'zones'}`;
  if (!urbanPlansRead.has(key)) {
    // One municipality at a time: the plans of the previous one are of no use any more.
    for (const other of urbanPlansRead.keys()) if (!other.startsWith(`${boundary.inseeCode} `)) urbanPlansRead.delete(other);
    const plan = readUrbanPlan(boundary.inseeCode, extentBbox(extent), { content: layer.content });
    // A failed read is not kept: the next preview tries again.
    plan.catch(() => urbanPlansRead.delete(key));
    urbanPlansRead.set(key, plan);
  }
  return urbanPlansRead.get(key);
}

/**
 * Draws the two views of a map request: the miniature of the whole municipality, and the detail at the point
 * given as a fraction of the map, its center by default.
 */
export async function renderPreview(request, center) {
  const { basemapId, boundary, bbox, zoom, margin, grayscale, outline, outside, mapLayers = [], layers, legend } = request;
  const basemap = BASEMAPS[basemapId];
  // A layer published by vintage gets the most recent one the municipality has, as on the map.
  const { layers: chosen } = await resolveMapLayers(chooseMapLayers(mapLayers), centerOf(bbox));
  const extent = extentFromBbox(bbox, overviewZoom(bbox, margin), margin);
  const urbanSources = [];
  for (const layer of chosen.filter(isUrbanismLayer)) {
    const plan = await urbanPlanOf(layer, boundary, extent);
    urbanSources.push({ layer, source: urbanPlanDrawing(layer, plan, extent, boundary.name).source });
  }
  // The dates of the data are asked for while the tiles download, and waited for only to write the attribution:
  // the catalog can take longer than the whole preview.
  const attribution = withUpdateDates([
    basemap,
    ...chosen.flatMap((layer) =>
      isUrbanismLayer(layer) ? (urbanSources.find((each) => each.layer === layer).source ?? []) : [layer],
    ),
    ...(outline ? [BOUNDARY_SOURCE] : []),
  ]).then((sources) => {
    const added = layersSource(layers);
    return attributionText({ sources: added ? [...sources, added] : sources });
  });

  const [overview, detail] = await Promise.all([
    paint({
      basemap,
      mapLayers: chosen,
      area: extent,
      sizedFor: extent,
      grayscale,
      boundary: outline ? boundary : undefined,
      municipality: boundary,
      outside,
      layers,
      legend,
      legendFor: extentFromBbox(bbox, zoom, margin),
      attribution,
    }),
    renderDetail(request, center),
  ]);
  return { overview, ...detail, overviewZoom: extent.zoom };
}

/**
 * Draws the detail alone, at the real size of the map. Returns its canvas, and whether it already shows the
 * whole map, in which case there is nothing else to look at.
 */
export async function renderDetail(request, center) {
  const { basemapId, boundary, bbox, zoom, margin, grayscale, outline, outside, mapLayers = [], layers } = request;
  const basemap = BASEMAPS[basemapId];
  const mapExtent = extentFromBbox(bbox, zoom, margin);
  const area = extentWindow(mapExtent, DETAIL_WIDTH, DETAIL_HEIGHT, center);
  const detail = await paint({
    basemap,
    mapLayers: (await resolveMapLayers(chooseMapLayers(mapLayers), centerOf(bbox))).layers,
    area,
    sizedFor: mapExtent,
    grayscale,
    boundary: outline ? boundary : undefined,
    municipality: boundary,
    outside,
    layers,
  });
  return { detail, wholeMap: area.width === mapExtent.width && area.height === mapExtent.height };
}

/** The centre [lon, lat] of a bbox, where the vintage of a layer is looked for. */
function centerOf([lonMin, latMin, lonMax, latMax]) {
  return [(lonMin + lonMax) / 2, (latMin + latMax) / 2];
}

/** Largest zoom level whose image fits in the miniature: a handful of tiles, and the shape of the municipality. */
function overviewZoom(bbox, margin) {
  for (let zoom = 19; zoom > 0; zoom--) {
    const extent = extentFromBbox(bbox, zoom, margin);
    if (Math.max(extent.width, extent.height) <= OVERVIEW_SIDE) return zoom;
  }
  return 1;
}

/**
 * Draws the tiles of `area`, then the overlays as they would be drawn on the whole map of `sizedFor`, shifted
 * so that the window falls in the canvas: symbols and labels then keep the size they will have on the map.
 */
async function paint({
  basemap,
  mapLayers = [],
  area,
  sizedFor,
  grayscale,
  boundary,
  municipality,
  outside,
  layers,
  legend,
  legendFor,
  attribution,
}) {
  const { canvas, context } = createCanvas(area.width, area.height);
  // What is outside the municipality, as on the map. The tiles and the images are drawn in the coordinates of the
  // area shown, the shapes in those of the whole map, shifted: each has its path of the boundary, and its spans.
  const mode = outsideMode(outside);
  const insideOf = (extent) => {
    const rings = boundaryRings(municipality, extent);
    return { spans: insideSpans(rings, extent.width, extent.height), boundaryRings: rings };
  };
  const inside = mode.clip ? insideOf(sizedFor) : undefined;
  const insideArea = mode.clip ? (area === sizedFor ? inside : insideOf(area)) : undefined;
  const clipArea = mode.clip ? new Path2D(boundaryPath(municipality, area).path) : undefined;
  const boundaryData = mode.name === 'garder' ? undefined : boundaryPath(municipality, sizedFor).path;
  const clip = mode.clip ? new Path2D(boundaryData) : undefined;
  const tiles = [...tilesInExtent(area)];
  // As on the map: a layer whose service publishes nothing at this zoom is left out.
  mapLayers = mapLayers.filter((layer) => drawnAtZoom(layer, sizedFor.zoom));
  // Layers drawn from vector tiles are read once from their archive, not downloaded tile by tile.
  const legendExtra = [];
  const vectors = [];
  const zonings = [];
  const placedLabels = [];
  for (const layer of mapLayers.filter(isUrbanismLayer)) {
    const plan = await urbanPlanOf(layer, municipality, sizedFor);
    const drawing = urbanPlanDrawing(layer, plan, sizedFor, municipality.name, { avoid: placedLabels, inside });
    placedLabels.push(...drawing.labels.map(({ box }) => box));
    zonings.push(drawing);
    legendExtra.push(...drawing.legend);
  }
  for (const layer of mapLayers.filter(isVectorLayer)) {
    const tiles = await readVectorLayer(layer, sizedFor);
    vectors.push({ layer, tiles });
    legendExtra.push(...mapLayerLegendEntries(layer, categoriesInTiles(layer, tiles, { extent: sizedFor, inside })));
  }

  // The basemap first, then the image layers laid over it, in the order of the catalog.
  for (const source of [basemap, ...mapLayers.filter(isTileLayer)]) {
    let drawn = false;
    // Above the last zoom its service publishes, a layer is downloaded at that zoom, and drawn larger.
    const wanted = layerTiles(source, area, tiles);
    // Each vintage of a layer has tiles of its own, and a place of its own in the cache of the application.
    const cacheId = source.vintage ? `${source.id}-${source.vintage}` : source.id;
    await downloadTiles(source, wanted.zoom, wanted.tiles, {
      loadTile: async (url, tile) => {
        // The desktop engine passes the tile through the main process, which caches it on disk; in a browser,
        // the page downloads it itself.
        const load = engine.loadTile ?? ((tileUrl) => fetchTile(tileUrl));
        const content = await load(url, { basemapId: cacheId, zoom: wanted.zoom, x: tile.x, y: tile.y });
        // Only the basemap goes gray: a layer laid over it keeps its colors, as the boundary does.
        const isBasemap = source === basemap;
        if (content) {
          const detect = Boolean(source.legend) && !drawn;
          const options = { grayscale: grayscale && isBasemap, opacity: source.opacity, detect, scale: wanted.scale };
          // The layers are cut at the municipality, not the basemap.
          if (!isBasemap) Object.assign(options, { clip: clipArea, inside: insideArea });
          // Drawn first, then counted: with ||=, the tiles after the first visible one were not drawn at all.
          const visible = await drawTile(context, area, { ...tile, content }, options);
          if (visible) drawn = true;
        }
        return content ? true : null;
      },
      concurrency: CONCURRENCY,
    });
    // As on the map: a layer of tiles shows its legend when it drew something.
    if (drawn) legendExtra.push(...source.legend);
  }

  // A WMS draws the area asked for: the preview asks only for what it shows.
  for (const layer of mapLayers.filter(isWmsLayer)) {
    const blocks = wmsRequests(layer, area);
    const load = engine.loadTile ?? ((url) => fetchTile(url));
    const images = await fetchWmsImages(layer, blocks, {
      load: (url, block) => load(url, { basemapId: layer.id, zoom: area.zoom, x: block.x, y: block.y }),
    });
    let drawn = false;
    for (const [index, block] of blocks.entries()) {
      const options = { opacity: layer.opacity, clip: clipArea, inside: insideArea };
      if (images[index] && (await drawWmsBlock(context, block, images[index], options))) drawn = true;
    }
    // As on the map: its legend when it drew something on what the preview shows.
    if (drawn) legendExtra.push(...(await wmsLegendEntries(layer, legendImageEntry)));
  }

  context.save();
  context.translate(sizedFor.xMin - area.xMin, sizedFor.yMin - area.yMin);
  clipped(context, clip, () => {
    for (const { layer, tiles } of vectors) {
      drawPaths(context, vectorTileShapes(tiles, sizedFor, { styleOf: vectorStyleOf(layer) }));
    }
    for (const { paths } of zonings) drawPaths(context, paths);
    if (mode.name !== 'garder') for (const { labels } of zonings) drawLabels(context, labels);
  });
  // The veil over what is outside, in the coordinates of the whole map: what follows stays whole.
  const shown = { x: area.xMin - sizedFor.xMin, y: area.yMin - sizedFor.yMin, width: area.width, height: area.height };
  if (mode.veil > 0) drawVeil(context, shown, boundaryData, mode.veil);
  if (boundary) drawBoundary(context, boundary, sizedFor);
  if (mode.name === 'garder') for (const { labels } of zonings) drawLabels(context, labels);
  // As on the map, the legend goes where it hides the least of the data, and the labels make way for it. The
  // miniature shows it in the corner the map will have it in: `legendFor` is the extent of the map.
  let shapes = layersShapes(layers, sizedFor);
  let placed;
  if (legend) {
    const corner = legendFor
      ? legendPlacement(context, layers, legendFor, legendExtra, { boundary: municipality })?.corner
      : undefined;
    placed = legendPlacement(context, layers, sizedFor, legendExtra, { shapes, boundary: municipality, corner });
  }
  if (placed?.touched > 0) shapes = layersShapes(layers, sizedFor, { avoid: [placed.box] });
  drawLayers(context, shapes);
  if (placed) drawLegend(context, placed);
  if (attribution) drawAttribution(context, await attribution, sizedFor);
  context.restore();
  return canvas;
}
