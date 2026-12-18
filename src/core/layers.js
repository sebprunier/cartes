// Data layers added to a map: reading the files provided by the municipality (GeoJSON, CSV), and conversion
// of their features into shapes in image pixels, ready to be drawn by the platform.

import { cssColor } from './colors.js';
import { box, boxesOverlap, expandBox, mergeBoxes, pathData } from './overlays.js';
import { lonLatToPixel } from './tiles.js';

// Colors given to the layers that do not carry their own, distinguishable once printed in grayscale.
const PALETTE = ['#0e4777', '#15814f', '#b3261e', '#7b3fb8', '#c2620a'];
const DEFAULT_FILL_OPACITY = 0.35;
// Properties holding the label of a feature, its category, its color, and the coordinates of a CSV row.
const LABEL_KEYS = ['nom', 'name', 'libelle', 'libellé', 'title', 'titre', 'label'];
const CATEGORY_KEYS = ['categorie', 'catégorie', 'category', 'type', 'groupe', 'group'];
const COLOR_KEYS = ['couleur', 'color'];
const LATITUDE_KEYS = ['latitude', 'lat', 'y'];
const LONGITUDE_KEYS = ['longitude', 'lon', 'lng', 'long', 'x'];
// Columns holding a whole address, else its parts, in the order they are written: number, street, postcode, town.
const ADDRESS_KEYS = ['adresse', 'address', 'adresse complète', 'adresse complete', 'adresse_complete', 'adresse postale', 'adresse_postale'];
const ADDRESS_PART_KEYS = [
  ['numéro', 'numero', 'num', 'n°', 'no', 'number', 'housenumber'],
  ['voie', 'rue', 'nom de la voie', 'nom_voie', 'nom voie', 'libellé de la voie', 'libelle_voie', 'street'],
  ['code postal', 'code_postal', 'cp', 'postcode'],
  ['commune', 'ville', 'nom_commune', 'city'],
];

// Columns a geocoded file carries, besides its coordinates, and the statuses of its rows (see geocoding.js).
export const GEOCODING_COLUMNS = {
  status: 'geocodage_statut',
  score: 'geocodage_score',
  found: 'geocodage_adresse_trouvee',
  date: 'geocodage_date',
};
export const GEOCODING_STATUS = { found: 'trouvée', check: 'à vérifier', missing: 'introuvable' };

export class LayerError extends Error {}

// Sizes the points of a layer and their labels can be drawn at, as a factor of the size they have by default,
// which follows the size of the image. On a map printed on A4, computed from zoom 15 for Colombiers and
// Châtellerault: a point of 1.5 mm and a label of 3.5 pt by default, 3 mm and 7 pt for `grande`, 4.4 mm and 10 pt
// for `tres-grande`; a smaller image, held up by the minimums, prints them larger. A factor of 4 made the points of
// a dense layer cover each other, and kept 34 labels out of 81 on a layer of Châtellerault, against 47 for 3.
export const POINT_SIZES = {
  normale: { label: 'Normale', factor: 1 },
  grande: { label: 'Grande', factor: 2 },
  'tres-grande': { label: 'Très grande', factor: 3 },
};
export const DEFAULT_POINT_SIZE = 'normale';

/** A size of points, by its name, or an error that lists the names. */
export function pointSize(name) {
  if (!Object.hasOwn(POINT_SIZES, name)) {
    throw new LayerError(
      `Taille de points inconnue : ${name}. Tailles possibles : ${Object.keys(POINT_SIZES).join(', ')}.`,
    );
  }
  return { name, ...POINT_SIZES[name] };
}

/** A CSV file of addresses without coordinates: it can be drawn once geocoded. */
export class GeocodingNeeded extends LayerError {}

/**
 * Reads a layer from the content of a file. The format comes from the file name (.geojson, .json, .csv), and
 * its name from `name`, else from the file name: it titles the legend and appears in the sources mention.
 * Features are grouped by their category property, which gives one legend entry and one color per category;
 * `categoryProperty` and `colorProperty` choose these properties, otherwise the usual names are looked up.
 */
export function readLayer(
  text,
  { fileName, name, color, index = 0, categoryProperty, colorProperty, pointSize: size, unverified = false } = {},
) {
  const sized = pointSize(size ?? DEFAULT_POINT_SIZE).name;
  const { features, geocodedOn, technical = [] } = /\.csv$/i.test(fileName)
    ? readCsv(text, { unverified })
    : { features: readGeoJson(text) };
  if (features.length === 0) throw new LayerError(`Aucune donnée trouvée dans ${fileName}.`);

  // The coordinates and the geocoding of a CSV row are not properties to give a legend or a color by.
  const properties = [...new Set(features.flatMap((feature) => Object.keys(feature.properties)))].filter(
    (property) => !technical.includes(property),
  );
  const layer = {
    name: name?.trim() || layerName(fileName),
    color: color ?? PALETTE[index % PALETTE.length],
    features,
    properties,
    categoryProperty: choose(categoryProperty, properties, CATEGORY_KEYS, 'de catégorie'),
    colorProperty: choose(colorProperty, properties, COLOR_KEYS, 'de couleur'),
    pointSize: sized,
    geocodedOn,
  };
  return applyProperties(layer, index);
}

/** The property asked for, if the file has it, else the first usual name found among the properties. */
function choose(asked, properties, usualNames, what) {
  if (!asked) return properties.find((property) => usualNames.includes(property.toLowerCase()));
  const found = properties.find((property) => property.toLowerCase() === asked.toLowerCase());
  if (!found) {
    throw new LayerError(
      `Propriété ${what} introuvable : ${asked}. ` +
        `Propriétés disponibles : ${properties.length === 0 ? 'aucune' : properties.join(', ')}.`,
    );
  }
  return found;
}

/**
 * Gives each feature its category and its color: the one written in the file when there is one, otherwise a
 * color of the palette per category, so that a legend entry and its features always match.
 */
export function applyProperties(layer, index = 0) {
  const categories = [];
  for (const feature of layer.features) {
    const category = layer.categoryProperty ? text(feature.properties[layer.categoryProperty]) : undefined;
    feature.category = category;
    if (category && !categories.includes(category)) categories.push(category);
  }

  // What the file gives for a color and is not one: the palette takes its place, and `layerWarning` says so.
  const refusedColors = new Set(layer.features.flatMap((feature) => feature.style.refusedColors));
  const offset = index % PALETTE.length;
  const colors = new Map(
    categories.map((category, position) => [category, PALETTE[(offset + position) % PALETTE.length]]),
  );
  for (const feature of layer.features) {
    // A color written in the file, whatever the convention, is kept: the palette only fills the gaps.
    const written = layer.colorProperty ? text(feature.properties[layer.colorProperty]) : undefined;
    const color = cssColor(written);
    if (written && !color) refusedColors.add(written);
    feature.color = color ?? feature.style.color ?? feature.style.fill ?? colors.get(feature.category) ?? layer.color;
  }
  // The legend shows, for each category, the color of its features, whether it is written or taken from the palette.
  return {
    ...layer,
    refusedColors: [...refusedColors],
    categories: categories.map((category) => ({
      name: category,
      color: layer.features.find((feature) => feature.category === category).color,
    })),
  };
}

function text(value) {
  return value === undefined || value === null || value === '' ? undefined : String(value).trim() || undefined;
}

/**
 * Readable name of a layer, from its file name: « points-de-collecte.geojson » becomes « Points de collecte ». The
 * suffix that the geocoding gives to the file it writes is left out: it is not part of the name of the data.
 */
function layerName(fileName) {
  const withoutExtension = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]geocode$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return withoutExtension.charAt(0).toUpperCase() + withoutExtension.slice(1);
}

/** Features of a GeoJSON file: FeatureCollection, Feature, or a bare geometry. */
function readGeoJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new LayerError(`Fichier GeoJSON illisible : ${error.message}`);
  }
  const collection =
    parsed.type === 'FeatureCollection'
      ? parsed.features
      : [parsed.type === 'Feature' ? parsed : { type: 'Feature', geometry: parsed, properties: {} }];
  if (!Array.isArray(collection)) throw new LayerError('Fichier GeoJSON sans liste d’objets.');

  return collection.flatMap((feature) => {
    const properties = feature?.properties ?? {};
    return geometries(feature?.geometry).map((geometry) => ({
      ...geometry,
      properties,
      label: label(properties),
      style: style(properties),
    }));
  });
}

/** Normalized geometries of a GeoJSON geometry: points, lines and rings, in longitude/latitude. */
function geometries(geometry) {
  if (!geometry) return [];
  const { type, coordinates } = geometry;
  switch (type) {
    case 'Point':
      return [{ shape: 'point', position: position(coordinates) }];
    case 'MultiPoint':
      return coordinates.map((point) => ({ shape: 'point', position: position(point) }));
    case 'LineString':
      return [{ shape: 'line', rings: [coordinates.map(position)] }];
    case 'MultiLineString':
      return coordinates.map((line) => ({ shape: 'line', rings: [line.map(position)] }));
    case 'Polygon':
      return [{ shape: 'polygon', rings: coordinates.map((ring) => ring.map(position)) }];
    case 'MultiPolygon':
      return coordinates.map((polygon) => ({ shape: 'polygon', rings: polygon.map((ring) => ring.map(position)) }));
    case 'GeometryCollection':
      return (geometry.geometries ?? []).flatMap(geometries);
    default:
      throw new LayerError(`Géométrie non gérée : ${type}.`);
  }
}

/** Checks a [longitude, latitude] pair, and explains the most common mistake. */
function position(coordinates) {
  const [lon, lat] = coordinates ?? [];
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) throw new LayerError('Coordonnées manquantes ou illisibles.');
  if (Math.abs(lon) > 180 || Math.abs(lat) > 90) {
    throw new LayerError(
      `Coordonnées hors des bornes attendues (${lon}, ${lat}) : le fichier est probablement projeté, ` +
        'par exemple en Lambert 93. Convertissez-le en longitude/latitude (WGS 84).',
    );
  }
  return [lon, lat];
}

/**
 * Points of a CSV file, from its latitude and longitude columns. A geocoded file only gives the addresses found,
 * and those to check when `unverified` is set: an address placed wrongly looks right, which is worse than none.
 */
function readCsv(text, { unverified = false } = {}) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new LayerError('Fichier CSV vide ou sans ligne de données.');

  const headers = rows[0].map((header) => header.trim().toLowerCase());
  const latitudeColumn = headers.findIndex((header) => LATITUDE_KEYS.includes(header));
  const longitudeColumn = headers.findIndex((header) => LONGITUDE_KEYS.includes(header));
  if (latitudeColumn === -1 || longitudeColumn === -1) {
    if (addressColumns(headers)) {
      throw new GeocodingNeeded(
        'Ce fichier contient des adresses, mais pas de coordonnées : il faut d’abord le géocoder, pour placer ' +
          'chaque adresse sur la carte.',
      );
    }
    throw new LayerError(
      `Colonnes de coordonnées introuvables dans le CSV : une colonne ${LATITUDE_KEYS.join(', ')} ` +
        `et une colonne ${LONGITUDE_KEYS.join(', ')} sont attendues, ou une colonne d’adresse à géocoder.`,
    );
  }
  const labelColumn = headers.findIndex((header) => LABEL_KEYS.includes(header));
  const statusColumn = headers.indexOf(GEOCODING_COLUMNS.status);
  const dateColumn = headers.indexOf(GEOCODING_COLUMNS.date);
  const drawn = [GEOCODING_STATUS.found, ...(unverified ? [GEOCODING_STATUS.check] : [])];
  const geocodedOn = dateColumn === -1 ? undefined : rows.slice(1).map((row) => row[dateColumn]?.trim()).find(Boolean);

  const features = rows.slice(1).flatMap((row) => {
    if (row.every((value) => value.trim() === '')) return [];
    if (statusColumn !== -1 && !drawn.includes(row[statusColumn]?.trim())) return [];
    const lon = decimal(row[longitudeColumn]);
    const lat = decimal(row[latitudeColumn]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return [];
    const properties = Object.fromEntries(headers.map((header, column) => [header, row[column]]));
    return [
      {
        shape: 'point',
        position: position([lon, lat]),
        properties,
        label: labelColumn === -1 ? undefined : row[labelColumn]?.trim() || undefined,
        style: style(properties),
      },
    ];
  });
  const technical = [headers[latitudeColumn], headers[longitudeColumn], ...Object.values(GEOCODING_COLUMNS)];
  return { features, geocodedOn, technical };
}

/**
 * Columns holding the address of a CSV row, as indices into its lowercased headers: a single address column,
 * else its parts — at least the street — in the order an address is written. Undefined when there is none.
 */
export function addressColumns(headers) {
  const whole = headers.findIndex((header) => ADDRESS_KEYS.includes(header));
  if (whole !== -1) return [whole];
  const parts = ADDRESS_PART_KEYS.map((keys) => headers.findIndex((header) => keys.includes(header)));
  return parts[1] === -1 ? undefined : parts.filter((column) => column !== -1);
}

/** Separator of a CSV file, guessed from its first line: a semicolon for a French spreadsheet, else a comma. */
export function csvSeparator(text) {
  const content = text.replace(/^\uFEFF/, '');
  const firstLine = content.slice(0, content.indexOf('\n') + 1 || undefined);
  return [';', '\t', ','].find((candidate) => firstLine.includes(candidate)) ?? ',';
}

/**
 * Text of a file, in UTF-8 or else in Windows-1252 — the encoding of the CSV files many spreadsheets write,
 * where an accented letter is not valid UTF-8.
 */
export function decodeText(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Rows of a CSV file, with the separator guessed from its first line, and quoted fields supported. */
export function parseCsv(text) {
  const content = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const separator = csvSeparator(content);

  const rows = [[]];
  let value = '';
  let quoted = false;
  for (let index = 0; index < content.length; index++) {
    const character = content[index];
    if (quoted) {
      if (character !== '"') value += character;
      else if (content[index + 1] === '"') value += content[index++];
      else quoted = false;
    } else if (character === '"') quoted = true;
    else if (character === separator) {
      rows.at(-1).push(value);
      value = '';
    } else if (character === '\n') {
      rows.at(-1).push(value);
      rows.push([]);
      value = '';
    } else value += character;
  }
  rows.at(-1).push(value);
  return rows.at(-1).every((last) => last === '') && rows.length > 1 ? rows.slice(0, -1) : rows;
}

/** Number written with a dot or a comma as decimal separator; an empty cell is not a zero. */
function decimal(value) {
  const text = String(value ?? '')
    .trim()
    .replace(',', '.');
  return text === '' ? Number.NaN : Number(text);
}

function label(properties) {
  const key = Object.keys(properties).find((property) => LABEL_KEYS.includes(property.toLowerCase()));
  const value = key === undefined ? undefined : properties[key];
  return value === undefined || value === null || value === '' ? undefined : String(value);
}

/** Style of a feature, following the convention used by uMap and geojson.io. */
function style(properties) {
  const color = text(properties['marker-color']) ?? text(properties.stroke);
  const fill = text(properties.fill);
  return {
    color: cssColor(color),
    fill: cssColor(fill),
    refusedColors: [color, fill].filter((written) => written && !cssColor(written)),
    fillOpacity: Number.isFinite(Number(properties['fill-opacity'])) ? Number(properties['fill-opacity']) : undefined,
    strokeWidth: Number.isFinite(Number(properties['stroke-width'])) ? Number(properties['stroke-width']) : undefined,
    size: properties['marker-size'] ?? undefined,
  };
}

// Above this number of features, a layer is worth a warning. Measured on a layer of points, at zoom 17: the
// drawing itself stays around three seconds whatever the count, each shape being drawn only in the block of
// the image where it falls, but the labels are another matter — of 10 000 points, barely fifty keep theirs.
export const LARGE_LAYER_FEATURES = 5000;

/** What is worth a word about a layer — colors that are not, a file heavy to draw —, or undefined. */
export function layerWarning(layer) {
  return [colorsWarning(layer), sizeWarning(layer)].filter(Boolean).join(' ') || undefined;
}

// Colors quoted in the warning, and how much of each: a property that holds no color at all, chosen by mistake,
// has as many values as the layer has features.
const QUOTED_COLORS = 3;
const QUOTED_LENGTH = 30;

function colorsWarning({ refusedColors = [] }) {
  if (refusedColors.length === 0) return undefined;
  const quoted = refusedColors
    .slice(0, QUOTED_COLORS)
    .map((color) => `« ${color.length > QUOTED_LENGTH ? `${color.slice(0, QUOTED_LENGTH)}…` : color} »`);
  const others = refusedColors.length - quoted.length;
  return (
    `Couleurs non reconnues, remplacées par celles de l’outil : ${quoted.join(', ')}` +
    `${others > 0 ? ` et ${others} autre${others > 1 ? 's' : ''}` : ''}. Attendu un code, comme #b3261e, ou un nom ` +
    'de couleur en anglais, comme red.'
  );
}

function sizeWarning(layer) {
  const count = layer.features.length;
  if (count < LARGE_LAYER_FEATURES) return undefined;
  return (
    `${count.toLocaleString('fr-FR')} objets : le dessin demandera quelques secondes de plus, et beaucoup ` +
    'd’étiquettes ne seront pas écrites, faute de place autour de leur point.'
  );
}

/**
 * Data source describing the layers added by the user, for the attribution of the map. A geocoded layer owes its
 * positions to the Base Adresse Nationale, whose licence asks for its name and the date of the data.
 */
export function layersSource(layers) {
  if (layers.length === 0) return undefined;
  const names = layers.map(({ name, geocodedOn }) => {
    if (!geocodedOn) return name;
    const [year, month, day] = geocodedOn.split('-');
    return `${name} (géocodage : Base Adresse Nationale, ${day}/${month}/${year})`;
  });
  return { attribution: `Données ajoutées : ${names.join(', ')}` };
}

/**
 * Legend entries of the layers: one per category when the features carry one, otherwise one per layer, with
 * the color drawn for it and the shape that represents it best. What is outside the extent is left out, as
 * nothing is drawn for it.
 */
export function legendEntries(layers, extent, extra = []) {
  return layers.flatMap((layer) => {
    const { features: drawn, radius } = layerShapes(layer, extent);
    if (drawn.length === 0) return [];
    // A point keeps the size of the points of its layer, which the legend draws as big when they are bigger.
    const entry = (label, color, shape) => ({ label, color, shape, ...(shape === 'point' && { radius }) });
    if ((layer.categories ?? []).length === 0) return [entry(layer.name, layer.color, dominantShape(drawn))];
    return layer.categories.flatMap(({ name, color }) => {
      const features = drawn.filter((feature) => feature.category === name);
      return features.length === 0 ? [] : [entry(name, color, dominantShape(features))];
    });
  }).concat(extra);
}

/**
 * Title of the legend: the name of the layer when a single file is added and its entries are its categories,
 * otherwise a plain word, as the entries then come from several files.
 */
export function legendTitle(layers, extra = []) {
  const [layer, ...others] = layers;
  const alone = others.length === 0 && extra.length === 0;
  return alone && (layer?.categories ?? []).length > 0 ? layer.name : 'Légende';
}

function dominantShape(features) {
  const counts = { point: 0, line: 0, polygon: 0 };
  for (const feature of features) counts[feature.shape]++;
  return Object.entries(counts).sort(([, a], [, b]) => b - a)[0][0];
}

/**
 * Shapes of several layers, with the labels of all of them placed in a single pass: two files drawn on the
 * same map must not write over each other. The order of the layers gives the priority. No label is written
 * over the boxes of `avoid`, such as the legend.
 */
export function layersShapes(layers, extent, { avoid = [] } = {}) {
  const shapes = layers.map((layer) => layerShapes(layer, extent));
  placeLabels(shapes.flatMap(({ points }) => points), extent, avoid);
  return shapes;
}

/**
 * Shapes of a layer in image pixels: points with their label, and paths as SVG path data, usable by an SVG
 * overlay as well as by a canvas (Path2D). Features outside the extent are left out. The labels are placed by
 * `layersShapes`, which sees every layer at once.
 */
export function layerShapes(layer, extent) {
  const scale = Math.max(extent.width, extent.height);
  const strokeWidth = Math.max(2, Math.round(scale / 1200));
  const factor = pointSizeFactor(layer.pointSize);
  const radius = pointRadius(extent, factor);
  const fontSize = labelFontSize(extent, factor);
  const points = [];
  const paths = [];
  const drawn = [];
  // Each shape carries the area it covers, so that the platform can draw it only where it falls.
  const boxOf = (rings, width) =>
    expandBox(
      rings.flat().reduce((current, [x, y]) => mergeBoxes(current, box(x, y, 0, 0)), undefined),
      width / 2 + 1,
    );

  for (const feature of layer.features) {
    const color = feature.color ?? layer.color;
    if (feature.shape === 'point') {
      const [x, y] = pixel(feature.position, extent);
      if (!inside(x, y, extent, radius)) continue;
      const featureRadius = radius * sizeFactor(feature.style.size);
      points.push({
        x,
        y,
        radius: featureRadius,
        color,
        label: feature.label,
        fontSize,
        box: box(x - featureRadius, y - featureRadius, 2 * featureRadius, 2 * featureRadius),
      });
      drawn.push(feature);
      continue;
    }
    const rings = feature.rings.map((ring) => ring.map((lonLat) => pixel(lonLat, extent)));
    if (!rings.some((ring) => ring.some(([x, y]) => inside(x, y, extent, scale / 10)))) continue;
    paths.push({
      path: pathData(rings, feature.shape === 'polygon'),
      rings,
      box: boxOf(rings, feature.style.strokeWidth ?? strokeWidth),
      color,
      strokeWidth: feature.style.strokeWidth ?? strokeWidth,
      fill: feature.shape === 'polygon' ? (feature.style.fill ?? color) : undefined,
      fillOpacity: feature.style.fillOpacity ?? DEFAULT_FILL_OPACITY,
    });
    drawn.push(feature);
  }
  return { points, paths, features: drawn, radius, strokeWidth, fontSize };
}

/**
 * Radius of a point, which follows the size of the image, with a minimum for the small ones; the size chosen
 * multiplies it, minimum included, so that a level enlarges the points of a small map as much as those of a big one.
 */
export function pointRadius(extent, factor = 1) {
  return Math.round(factor * Math.max(4, Math.max(extent.width, extent.height) / 400));
}

/** Size of the labels, which follows the size of the points, as the symbols and the attribution do. */
export function labelFontSize(extent, factor = 1) {
  return Math.max(11, Math.round(pointRadius(extent, factor) * 1.6));
}

/**
 * Places the label of each point beside its symbol, trying a few positions around it, and drops the labels
 * that would overlap another label or symbol: two labels written on top of each other are unreadable, while
 * a point without its label stays understandable thanks to the legend.
 */
function placeLabels(points, extent, avoid = []) {
  // The symbols are obstacles from the start: a label never covers a point.
  const taken = [...avoid, ...points.map(({ x, y, radius }) => box(x - radius, y - radius, 2 * radius, 2 * radius))];

  for (const point of points) {
    if (!point.label) continue;
    // Each layer has the size of its own points, and its labels follow it.
    const { fontSize } = point;
    const gap = Math.max(2, Math.round(fontSize / 5));
    const width = textWidth(point.label, fontSize);
    const placement = placements(point, width, fontSize, gap).find(
      (candidate) => within(candidate.box, extent) && !taken.some((other) => boxesOverlap(candidate.box, other)),
    );
    if (!placement) {
      point.label = undefined;
      continue;
    }
    point.labelX = placement.x;
    point.labelY = placement.y;
    point.labelAlign = placement.align;
    point.labelBox = placement.box;
    taken.push(placement.box);
  }
}

/** Positions tried for a label, from the most readable to the least: beside the point, then above or below. */
function placements({ x, y, radius }, width, fontSize, gap) {
  const beside = radius * 1.5;
  const baseline = fontSize / 3;
  return [
    { x: x + beside, y: y + baseline, align: 'start' },
    { x: x - beside, y: y + baseline, align: 'end' },
    { x, y: y - radius - gap, align: 'middle' },
    { x, y: y + radius + gap + fontSize * 0.8, align: 'middle' },
    { x: x + beside, y: y - radius - gap, align: 'start' },
    { x: x - beside, y: y + radius + gap + fontSize * 0.8, align: 'end' },
  ].map((placement) => ({ ...placement, box: labelBox(placement, width, fontSize, gap) }));
}

/** Area covered by a label drawn at a baseline, widened by the gap kept between two labels. */
function labelBox({ x, y, align }, width, fontSize, gap) {
  const left = align === 'start' ? x : align === 'end' ? x - width : x - width / 2;
  return box(left - gap, y - fontSize * 0.8 - gap / 2, width + 2 * gap, fontSize * 1.05 + gap);
}

function within({ x, y, width, height }, extent) {
  return x >= 0 && y >= 0 && x + width <= extent.width && y + height <= extent.height;
}

// Width of a character, as a fraction of the font size: enough to keep labels apart, whatever the font used.
const NARROW_CHARACTERS = 'ijltfI.,:;!|\'’"()[]{}-–';
const WIDE_CHARACTERS = 'mwMW@%';

/** Estimated width of a text, the platforms measuring it differently once the map is drawn. */
function textWidth(text, fontSize) {
  let width = 0;
  for (const character of text) {
    if (character === ' ') width += 0.28;
    else if (NARROW_CHARACTERS.includes(character)) width += 0.34;
    else if (WIDE_CHARACTERS.includes(character)) width += 0.92;
    else if (/\p{Lu}/u.test(character)) width += 0.68;
    else width += 0.55;
  }
  return width * fontSize;
}

function pixel([lon, lat], extent) {
  const [x, y] = lonLatToPixel(lon, lat, extent.zoom);
  return [x - extent.xMin, y - extent.yMin];
}

/** Whether a point is in the image, with a margin to keep what is drawn across the border. */
function inside(x, y, extent, margin) {
  return x >= -margin && y >= -margin && x <= extent.width + margin && y <= extent.height + margin;
}

/** Factor of the size chosen for the points of a layer, and their labels. */
function pointSizeFactor(name = DEFAULT_POINT_SIZE) {
  return pointSize(name).factor;
}

function sizeFactor(size) {
  return { small: 0.7, medium: 1, large: 1.5 }[size] ?? 1;
}

