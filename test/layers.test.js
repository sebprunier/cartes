import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  GeocodingNeeded,
  LayerError,
  addressColumns,
  applyProperties,
  decodeText,
  LARGE_LAYER_FEATURES,
  labelFontSize,
  layerShapes,
  layerWarning,
  layersShapes,
  legendEntries,
  layersSource,
  legendTitle,
  readLayer,
} from '../src/core/layers.js';
import { boxesOverlap } from '../src/core/overlays.js';
import { extentFromBbox } from '../src/core/tiles.js';

const COLOMBIERS_BBOX = [0.38344088, 46.75332418, 0.48673916, 46.80743244];
const extent = extentFromBbox(COLOMBIERS_BBOX, 14, 0.03);

const geoJson = (features) => JSON.stringify({ type: 'FeatureCollection', features });
const feature = (geometry, properties = {}) => ({ type: 'Feature', geometry, properties });
const read = (text, fileName = 'points.geojson') => readLayer(text, { fileName });

describe('readLayer, GeoJSON', () => {
  it('reads points, lines and polygons, and names the layer after the file', () => {
    const layer = read(
      geoJson([
        feature({ type: 'Point', coordinates: [0.43, 46.78] }, { nom: 'Mairie' }),
        feature({ type: 'LineString', coordinates: [[0.4, 46.76], [0.45, 46.79]] }),
        feature({ type: 'Polygon', coordinates: [[[0.4, 46.76], [0.45, 46.76], [0.45, 46.79], [0.4, 46.76]]] }),
      ]),
      'points-de-collecte.geojson',
    );
    assert.equal(layer.name, 'Points de collecte');
    assert.deepEqual(
      layer.features.map((f) => f.shape),
      ['point', 'line', 'polygon'],
    );
    assert.equal(layer.features[0].label, 'Mairie');
  });

  it('splits multiple geometries and reads a bare geometry', () => {
    const multi = read(geoJson([feature({ type: 'MultiPoint', coordinates: [[0.4, 46.76], [0.45, 46.79]] })]));
    assert.equal(multi.features.length, 2);
    const bare = read(JSON.stringify({ type: 'Point', coordinates: [0.43, 46.78] }));
    assert.equal(bare.features[0].shape, 'point');
  });

  it('reads the labels and the styles of uMap and geojson.io', () => {
    const layer = read(
      geoJson([
        feature(
          { type: 'Point', coordinates: [0.43, 46.78] },
          { name: 'Déchèterie', 'marker-color': '#ff0000', 'marker-size': 'large' },
        ),
        feature(
          { type: 'Polygon', coordinates: [[[0.4, 46.76], [0.45, 46.76], [0.45, 46.79], [0.4, 46.76]]] },
          { libelle: 'Zone', fill: '#00ff00', 'fill-opacity': 0.5, 'stroke-width': 8 },
        ),
      ]),
    );
    assert.deepEqual(
      layer.features.map((f) => [f.label, f.style.color ?? f.style.fill]),
      [
        ['Déchèterie', '#ff0000'],
        ['Zone', '#00ff00'],
      ],
    );
    assert.equal(layer.features[0].style.size, 'large');
    assert.equal(layer.features[1].style.fillOpacity, 0.5);
    assert.equal(layer.features[1].style.strokeWidth, 8);
  });

  it('names the layer after the file, or after the name given', () => {
    const point = geoJson([feature({ type: 'Point', coordinates: [0.43, 46.78] })]);
    assert.equal(readLayer(point, { fileName: 'apport-volontaire.geojson' }).name, 'Apport volontaire');
    assert.equal(readLayer(point, { fileName: 'a.geojson', name: "Points d'apport" }).name, "Points d'apport");
    assert.equal(readLayer(point, { fileName: 'a.geojson', name: '  ' }).name, 'A');
  });

  it('gives a color from the palette to each layer', () => {
    const point = geoJson([feature({ type: 'Point', coordinates: [0.43, 46.78] })]);
    const first = readLayer(point, { fileName: 'a.geojson', index: 0 });
    const second = readLayer(point, { fileName: 'b.geojson', index: 1 });
    assert.notEqual(first.color, second.color);
    assert.equal(readLayer(point, { fileName: 'c.geojson', color: '#123456' }).color, '#123456');
  });

  it('explains projected coordinates rather than drawing them anywhere', () => {
    const lambert93 = geoJson([feature({ type: 'Point', coordinates: [504316.74, 6633914.03] })]);
    assert.throws(() => read(lambert93), (error) => {
      assert.ok(error instanceof LayerError);
      assert.match(error.message, /Lambert 93/);
      return true;
    });
  });

  it('rejects unreadable or empty files', () => {
    assert.throws(() => read('{ pas du json'), /illisible/);
    assert.throws(() => read(geoJson([])), /Aucune donnée/);
    assert.throws(() => read(geoJson([feature({ type: 'Sphere', coordinates: [] })])), /non gérée/);
  });
});

describe('readLayer, CSV', () => {
  it('reads the coordinates and the label, whatever the column names', () => {
    const layer = read('nom;latitude;longitude\nMairie;46,78;0,43\nÉcole;46.79;0.44\n', 'collecte.csv');
    assert.equal(layer.name, 'Collecte');
    assert.equal(layer.features.length, 2);
    assert.deepEqual(layer.features[0].position, [0.43, 46.78]);
    assert.deepEqual(
      layer.features.map((f) => f.label),
      ['Mairie', 'École'],
    );
  });

  it('accepts commas as separator and quoted fields', () => {
    const layer = read('name,lat,lon\n"Place du marché, centre",46.78,0.43\n', 'places.csv');
    assert.equal(layer.features[0].label, 'Place du marché, centre');
  });

  it('ignores the rows without usable coordinates', () => {
    const layer = read('nom;lat;lon\nSans;;\nAvec;46.78;0.43\n', 'points.csv');
    assert.equal(layer.features.length, 1);
  });

  it('says which columns are missing', () => {
    assert.throws(() => read('nom;commentaire\nMairie;ouverte le lundi\n', 'points.csv'), /Colonnes de coordonnées/);
  });

  it('recognizes a file of addresses without coordinates, that geocoding can place', () => {
    assert.throws(() => read('nom;adresse\nMairie;1 rue des Écoles\n', 'points.csv'), GeocodingNeeded);
    assert.throws(() => read('nom;numero;voie;commune\nMairie;1;rue des Écoles;Colombiers\n', 'points.csv'), GeocodingNeeded);
  });
});

describe('geocoded CSV', () => {
  const geocoded =
    'nom;adresse;latitude;longitude;geocodage_statut;geocodage_score;geocodage_adresse_trouvee;geocodage_date\n' +
    'Mairie;Place de Manderen;46,772229;0,425837;trouvée;0,95;Place de Manderen 86490 Colombiers;2026-09-23\n' +
    'École;12 route de Châtellerault;46,77;0,43;à vérifier;0,88;Route de Châtellerault 86490 Colombiers;2026-09-23\n' +
    'Stade;Stade;;;introuvable;0,68;Colombiers;2026-09-23\n';

  it('offers neither the coordinates nor the geocoding as properties to give a legend or a color by', () => {
    assert.deepEqual(read(geocoded, 'lieux.csv').properties, ['nom', 'adresse']);
  });

  it('draws the addresses found, and those to check only when asked to', () => {
    assert.deepEqual(read(geocoded, 'lieux.csv').features.map((f) => f.label), ['Mairie']);
    const all = readLayer(geocoded, { fileName: 'lieux.csv', unverified: true });
    assert.deepEqual(all.features.map((f) => f.label), ['Mairie', 'École']);
  });

  it('credits the Base Adresse Nationale, and the day of the geocoding, for the positions', () => {
    const layer = read(geocoded, 'lieux-geocode.csv');
    assert.equal(layer.name, 'Lieux', 'le suffixe du fichier géocodé ne fait pas partie du nom des données');
    assert.equal(layer.geocodedOn, '2026-09-23');
    assert.equal(
      layersSource([layer, read(geoJson([feature({ type: 'Point', coordinates: [0.43, 46.78] })]), 'autres.geojson')]).attribution,
      'Données ajoutées : Lieux (géocodage : Base Adresse Nationale, 23/09/2026), Autres',
    );
  });
});

describe('addressColumns', () => {
  it('finds a whole address, else its parts in the order they are written', () => {
    assert.deepEqual(addressColumns(['nom', 'adresse', 'type']), [1]);
    assert.deepEqual(addressColumns(['commune', 'nom', 'voie', 'numéro', 'code postal']), [3, 2, 4, 0]);
    assert.equal(addressColumns(['nom', 'type', 'commune']), undefined); // Without a street, no address.
  });
});

describe('decodeText', () => {
  it('reads UTF-8, and the Windows-1252 that many spreadsheets write', () => {
    assert.equal(decodeText(new TextEncoder().encode('Église;Châtellerault')), 'Église;Châtellerault');
    assert.equal(decodeText(new Uint8Array([0xc9, 0x67, 0x6c, 0x69, 0x73, 0x65])), 'Église');
  });
});

describe('categories and colors', () => {
  const points = (categories, key = 'categorie') =>
    geoJson(
      categories.map((category, index) =>
        feature({ type: 'Point', coordinates: [0.43 + index / 1000, 46.78] }, { [key]: category }),
      ),
    );

  it('groups the features by the usual category property, with one color per category', () => {
    const layer = read(points(['Verre', 'Textile', 'Verre']));
    assert.equal(layer.categoryProperty, 'categorie');
    assert.deepEqual(
      layer.categories.map(({ name }) => name),
      ['Verre', 'Textile'],
    );
    const [verre, textile] = layer.categories;
    assert.notEqual(verre.color, textile.color);
    assert.deepEqual(
      layer.features.map((f) => f.color),
      [verre.color, textile.color, verre.color],
    );
  });

  it('uses the property asked for, and says when the file does not have it', () => {
    const layer = readLayer(points(['Verre', 'Textile'], 'dechets'), {
      fileName: 'points.geojson',
      categoryProperty: 'dechets',
    });
    assert.equal(layer.categories.length, 2);
    assert.throws(
      () => readLayer(points(['Verre']), { fileName: 'points.geojson', categoryProperty: 'absente' }),
      /Propriété de catégorie introuvable : absente\. Propriétés disponibles : categorie\./,
    );
  });

  it('takes the color from a property, and keeps the styles written in the file', () => {
    const layer = readLayer(
      geoJson([
        feature({ type: 'Point', coordinates: [0.43, 46.78] }, { categorie: 'Verre', couleur: '#123456' }),
        feature({ type: 'Point', coordinates: [0.44, 46.78] }, { categorie: 'Textile', 'marker-color': '#abcdef' }),
      ]),
      { fileName: 'points.geojson' },
    );
    assert.equal(layer.colorProperty, 'couleur');
    assert.deepEqual(
      layer.features.map((f) => f.color),
      ['#123456', '#abcdef'],
    );
  });

  it('gives a color of the palette in place of what is not one, and keeps what was refused', () => {
    const injected = 'red"/><rect width="10000" height="10000" fill="#00c800';
    const layer = readLayer(
      geoJson([
        feature({ type: 'Point', coordinates: [0.43, 46.78] }, { 'marker-color': injected }),
        feature({ type: 'Point', coordinates: [0.44, 46.78] }, { couleur: 'rouge', 'marker-color': '#abcdef' }),
        feature(
          { type: 'Polygon', coordinates: [[[0.4, 46.76], [0.45, 46.76], [0.45, 46.79], [0.4, 46.76]]] },
          { fill: injected, stroke: 'DarkBlue' },
        ),
      ]),
      { fileName: 'points.geojson' },
    );
    assert.deepEqual(
      layer.features.map((f) => f.color),
      [layer.color, '#abcdef', 'DarkBlue'],
    );
    assert.equal(layer.features[2].style.fill, undefined);
    assert.deepEqual(layer.refusedColors, [injected, 'rouge']);
    // Read again with other properties, the layer forgets what it refused of the former ones, not of its styles.
    assert.deepEqual(applyProperties({ ...layer, colorProperty: undefined }).refusedColors, [injected]);
  });

  it('applies another choice of properties to an already read layer', () => {
    const layer = read(points(['Verre', 'Textile']));
    const without = applyProperties({ ...layer, categoryProperty: undefined });
    assert.deepEqual(without.categories, []);
    assert.deepEqual(
      without.features.map((f) => f.color),
      [layer.color, layer.color],
    );
  });
});

describe('legendEntries', () => {
  const points = geoJson([
    feature({ type: 'Point', coordinates: [0.43, 46.78] }),
    feature({ type: 'Point', coordinates: [0.44, 46.79] }),
    feature({ type: 'Polygon', coordinates: [[[0.4, 46.76], [0.45, 46.76], [0.45, 46.79], [0.4, 46.76]]] }),
  ]);

  it('gives one entry per layer, with the shape of most of its features', () => {
    const layer = read(points, 'points-de-collecte.geojson');
    assert.deepEqual(legendEntries([layer], extent), [
      { label: 'Points de collecte', color: layer.color, shape: 'point', radius: 4 },
    ]);
  });

  it('gives a point the radius of the points of its layer, for the legend to draw it as big', () => {
    const layer = readLayer(points, { fileName: 'points-de-collecte.geojson', pointSize: 'tres-grande' });
    const [entry] = legendEntries([layer], extent);
    assert.equal(entry.radius, layerShapes(layer, extent).radius);
    assert.equal(entry.radius, 12);
  });

  it('gives one entry per category visible on the map, with its color and its shape', () => {
    const layer = read(
      geoJson([
        feature({ type: 'Point', coordinates: [0.43, 46.78] }, { categorie: 'Verre' }),
        feature({ type: 'Point', coordinates: [2.35, 48.85] }, { categorie: 'Ailleurs' }), // Hors de l'emprise.
        feature(
          { type: 'Polygon', coordinates: [[[0.4, 46.76], [0.45, 46.76], [0.45, 46.79], [0.4, 46.76]]] },
          { categorie: 'Zone' },
        ),
      ]),
    );
    assert.deepEqual(legendEntries([layer], extent), [
      { label: 'Verre', color: layer.categories[0].color, shape: 'point', radius: 4 },
      { label: 'Zone', color: layer.categories[2].color, shape: 'polygon' },
    ]);
  });

  it('leaves out the layers with nothing to show on the map', () => {
    const elsewhere = read(geoJson([feature({ type: 'Point', coordinates: [2.35, 48.85] })]), 'paris.geojson');
    assert.deepEqual(legendEntries([elsewhere], extent), []);
  });
});

describe('layerWarning', () => {
  const layerOf = (count) =>
    read(
      geoJson(
        Array.from({ length: count }, (_, index) =>
          feature({ type: 'Point', coordinates: [0.43 + index / 100000, 46.78] }),
        ),
      ),
      'parcelles.geojson',
    );

  it('stays quiet for a file of ordinary size', () => {
    assert.equal(layerWarning(layerOf(LARGE_LAYER_FEATURES - 1)), undefined);
  });

  it('quotes the colors it could not read, without writing all of them', () => {
    const colored = (...colors) =>
      read(geoJson(colors.map((couleur) => feature({ type: 'Point', coordinates: [0.43, 46.78] }, { couleur }))));
    assert.equal(layerWarning(colored('#b3261e', 'red')), undefined);
    assert.match(layerWarning(colored('rouge', 'rouge')), /^Couleurs non reconnues, .* : « rouge »\. Attendu un code/);
    assert.match(layerWarning(colored('a1', 'a2', 'a3', 'a4')), /« a1 », « a2 », « a3 » et 1 autre\./);
    assert.match(layerWarning(colored('a1', 'a2', 'a3', 'a4', 'a5')), /« a3 » et 2 autres\./);
    assert.ok(layerWarning(colored('x'.repeat(5000))).length < 250);
  });

  it('warns about a heavy file, with its number of features', () => {
    const warning = layerWarning(layerOf(LARGE_LAYER_FEATURES));
    assert.match(warning, /objets/);
    assert.match(warning, /étiquettes/);
  });
});

describe('legendTitle', () => {
  const withCategories = geoJson([feature({ type: 'Point', coordinates: [0.43, 46.78] }, { categorie: 'Verre' })]);

  it('titles the legend with the file name when a single file carries categories', () => {
    assert.equal(legendTitle([read(withCategories, 'points-de-collecte.geojson')]), 'Points de collecte');
  });

  it('falls back to a plain title without categories, or with several files', () => {
    const plain = read(geoJson([feature({ type: 'Point', coordinates: [0.43, 46.78] })]), 'collecte.geojson');
    assert.equal(legendTitle([plain]), 'Légende');
    assert.equal(legendTitle([read(withCategories, 'a.geojson'), plain]), 'Légende');
    assert.equal(legendTitle([]), 'Légende');
  });
});

describe('label placement', () => {
  const at = (positions) =>
    read(
      geoJson(
        positions.map(([lon, lat], index) =>
          feature({ type: 'Point', coordinates: [lon, lat] }, { nom: `Point de collecte ${index + 1}` }),
        ),
      ),
    );

  // Two points 0.0004° apart, 4.7 px at zoom 14: close enough for their labels to collide, too far apart for
  // a same place, which would set them side by side.
  it('moves a label to the other side rather than writing it over its neighbour', () => {
    const [{ points }] = layersShapes([at([[0.43, 46.78], [0.4304, 46.78]])], extent);
    assert.equal(points.filter(({ label }) => label).length, 2);
    assert.notEqual(points[0].labelAlign, points[1].labelAlign);
  });

  it('places the labels of every layer in a single pass, in the order of the files', () => {
    const first = at([[0.43, 46.78]]);
    const second = at([[0.4304, 46.78]]);
    const [one, other] = layersShapes([first, second], extent);
    assert.ok(one.points[0].label && other.points[0].label);
    assert.notEqual(one.points[0].labelAlign, other.points[0].labelAlign);
    // Drawn on its own, the first layer keeps the most readable position, to the right of its point.
    const [alone] = layersShapes([first], extent);
    assert.equal(alone.points[0].labelAlign, 'start');
  });

  it('drops the labels that find no free place, and keeps their points', () => {
    const crowded = at([
      [0.43, 46.78],
      [0.4304, 46.78],
      [0.4308, 46.78],
      [0.4312, 46.78],
      [0.4316, 46.78],
    ]);
    const [{ points }] = layersShapes([crowded], extent);
    assert.equal(points.length, 5);
    const written = points.filter(({ label }) => label);
    assert.ok(written.length > 0 && written.length < 5);
    assert.ok(written.every(({ labelX, labelY }) => Number.isFinite(labelX) && Number.isFinite(labelY)));
  });
});

describe('points of a same place', () => {
  const points = (places, { pointSize, fileName = 'points.geojson' } = {}) =>
    readLayer(
      geoJson(places.map(([lon, lat, nom]) => feature({ type: 'Point', coordinates: [lon, lat] }, nom ? { nom } : {}))),
      { fileName, pointSize },
    );
  const distance = (one, other) => Math.hypot(one.x - other.x, one.y - other.y);
  const mean = (drawn) => [drawn.reduce((sum, { x }) => sum + x, 0) / drawn.length, drawn.reduce((sum, { y }) => sum + y, 0) / drawn.length];
  const where = (lon, lat) => {
    const [{ points: [alone] }] = layersShapes([points([[lon, lat]])], extent);
    return alone;
  };
  // Every pair of symbols touches at most, by a rounding error.
  const apart = (drawn) =>
    drawn.every((one, index) => drawn.slice(index + 1).every((other) => distance(one, other) >= one.radius + other.radius - 1e-9));

  it('sets two points of the same place side by side, touching, around where they are', () => {
    const [{ points: drawn }] = layersShapes([points([[0.43, 46.78, 'Cimetière'], [0.43, 46.78, 'Cimetière']])], extent);
    const { x, y } = where(0.43, 46.78);
    assert.equal(distance(drawn[0], drawn[1]), drawn[0].radius + drawn[1].radius);
    assert.deepEqual(mean(drawn), [x, y]);
    assert.equal(drawn[0].y, y);
    // In the order of the file, the first on the left.
    assert.ok(drawn[0].x < drawn[1].x);
    assert.deepEqual(drawn[0].box, { x: drawn[0].x - drawn[0].radius, y: y - drawn[0].radius, width: 2 * drawn[0].radius, height: 2 * drawn[0].radius });
  });

  it('writes a name shared by the points of a place once, beside the whole group', () => {
    const [{ points: drawn }] = layersShapes([points([[0.43, 46.78, 'Cimetière'], [0.43, 46.78, 'Cimetière'], [0.43, 46.78]])], extent);
    const written = drawn.filter(({ label }) => label);
    assert.equal(written.length, 1);
    const right = Math.max(...drawn.map(({ x, radius }) => x + radius));
    assert.ok(written[0].labelX > right, `${written[0].labelX} > ${right}`);
    assert.ok(drawn.every(({ box }) => !boxesOverlap(box, written[0].labelBox)));
  });

  it('keeps the different names of a place, each beside its own point', () => {
    const [{ points: drawn }] = layersShapes([points([[0.43, 46.78, 'Verre'], [0.43, 46.78, 'Papier']])], extent);
    assert.deepEqual(drawn.map(({ label }) => label), ['Verre', 'Papier']);
    assert.deepEqual(drawn.map(({ labelAlign }) => labelAlign), ['end', 'start']);
  });

  it('groups the points of several files, one per kind of container', () => {
    const glass = points([[0.43, 46.78, 'Cimetière']], { fileName: 'verre.geojson' });
    const paper = points([[0.43, 46.78, 'Cimetière']], { fileName: 'papier.geojson' });
    const [one, other] = layersShapes([glass, paper], extent);
    assert.equal(distance(one.points[0], other.points[0]), one.points[0].radius + other.points[0].radius);
    assert.equal([one.points[0].label, other.points[0].label].filter(Boolean).length, 1);
  });

  it('keeps the side of each point, and lines up the points of a place along the way they spread', () => {
    // 0.00005° is 0.6 px at zoom 14: the eastern point stays on the right, the northern one on top.
    const [{ points: row }] = layersShapes([points([[0.43005, 46.78], [0.43, 46.78]])], extent);
    assert.ok(row[0].x > row[1].x && row[0].y === row[1].y);
    const [{ points: column }] = layersShapes([points([[0.43, 46.78], [0.43, 46.78005]])], extent);
    assert.ok(column[1].y < column[0].y && column[0].x === column[1].x);
  });

  it('leaves where they are the points too far apart to hide each other', () => {
    // 4.7 px apart, while the points have a radius of 4 px: they overlap, without one covering the other.
    const [{ points: drawn }] = layersShapes([points([[0.43, 46.78], [0.4304, 46.78]])], extent);
    assert.deepEqual([drawn[0].x, drawn[1].x], [where(0.43, 46.78).x, where(0.4304, 46.78).x]);
    assert.ok(drawn.every(({ around }) => around === undefined));
  });

  it('groups farther apart the bigger points, which hide more', () => {
    const [{ points: drawn }] = layersShapes([points([[0.43, 46.78], [0.4304, 46.78]], { pointSize: 'grande' })], extent);
    assert.equal(distance(drawn[0], drawn[1]), 2 * drawn[0].radius);
  });

  it('sets four to eight points around a circle, and more on rings around a central one', () => {
    for (const count of [3, 4, 6, 8, 9, 30]) {
      const [{ points: drawn }] = layersShapes([points(Array.from({ length: count }, () => [0.43, 46.78]))], extent);
      const centre = mean(drawn);
      const { x, y, radius } = where(0.43, 46.78);
      assert.ok(apart(drawn), `${count} points`);
      assert.ok(Math.hypot(centre[0] - x, centre[1] - y) < (count > 8 ? 2 * radius : 1e-9), `${count} points`);
      const farthest = Math.max(...drawn.map((point) => Math.hypot(point.x - x, point.y - y)));
      // Up to eight on a circle whose chords are a diameter; beyond, rings one diameter apart around a central
      // point, six on the first: nine fill two of them, thirty three.
      const limit = { 3: 2, 4: 1.42, 6: 2, 8: 2.62, 9: 4, 30: 6 }[count] * radius;
      if (count === 9) assert.equal(drawn.filter((point) => Math.abs(Math.hypot(point.x - x, point.y - y) - 2 * radius) < 1e-9).length, 6);
      assert.ok(farthest <= limit + 1e-9, `${count} points : ${farthest} > ${limit}`);
    }
  });
});

describe('layerShapes', () => {
  const layer = read(
    geoJson([
      feature({ type: 'Point', coordinates: [0.43, 46.78] }, { nom: 'Mairie' }),
      feature({ type: 'Point', coordinates: [2.35, 48.85] }), // Paris : hors de la commune.
      feature({ type: 'Polygon', coordinates: [[[0.4, 46.76], [0.45, 46.76], [0.45, 46.79], [0.4, 46.76]]] }),
    ]),
  );

  it('places the points in the image and leaves out what is outside', () => {
    const { points, radius } = layerShapes(layer, extent);
    assert.equal(points.length, 1);
    assert.equal(points[0].label, 'Mairie');
    assert.ok(points[0].x > 0 && points[0].x < extent.width);
    assert.ok(points[0].y > 0 && points[0].y < extent.height);
    assert.equal(points[0].radius, radius);
  });

  it('draws the polygons as closed path data, filled with the color of the layer', () => {
    const { paths } = layerShapes(layer, extent);
    assert.equal(paths.length, 1);
    assert.match(paths[0].path, /^M[\d.,]+L.*Z$/);
    assert.equal(paths[0].fill, layer.color);
    assert.ok(paths[0].fillOpacity > 0 && paths[0].fillOpacity < 1);
  });

  it('scales the symbols with the image, as the outline and the attribution do', () => {
    const small = layerShapes(layer, extentFromBbox(COLOMBIERS_BBOX, 13, 0.03));
    const large = layerShapes(layer, extentFromBbox(COLOMBIERS_BBOX, 17, 0.03));
    assert.ok(large.radius > small.radius);
    assert.ok(large.strokeWidth > small.strokeWidth);
  });
});

describe('point sizes', () => {
  const points = (pointSize, coordinates = [0.43, 46.78]) =>
    readLayer(geoJson([feature({ type: 'Point', coordinates }, { nom: 'Mairie' })]), {
      fileName: 'points.geojson',
      pointSize,
    });

  it('draws the points and their labels at their usual size unless asked otherwise', () => {
    assert.equal(points().pointSize, 'normale');
    // The sizes measured before the setting existed: a small map is held up by the minimums.
    assert.deepEqual(pick(layerShapes(points(), extent)), { radius: 4, fontSize: 11 });
    assert.deepEqual(pick(layerShapes(points(), extentFromBbox(COLOMBIERS_BBOX, 16, 0.03))), { radius: 13, fontSize: 21 });
    // The labels of the zones of a PLU keep the usual size, whatever the size of the points.
    assert.equal(labelFontSize(extent), 11);
  });

  it('doubles or triples the points, and enlarges their labels, on a small map as on a big one', () => {
    for (const zoom of [14, 16]) {
      const at = extentFromBbox(COLOMBIERS_BBOX, zoom, 0.03);
      const [normal, large, larger] = ['normale', 'grande', 'tres-grande'].map((size) => layerShapes(points(size), at));
      assert.ok(Math.abs(large.radius - 2 * normal.radius) <= 1, `zoom ${zoom} : ${large.radius}`);
      assert.ok(Math.abs(larger.radius - 3 * normal.radius) <= 1, `zoom ${zoom} : ${larger.radius}`);
      assert.ok(normal.fontSize < large.fontSize && large.fontSize < larger.fontSize, `zoom ${zoom}`);
      assert.equal(larger.points[0].radius, larger.radius);
    }
  });

  it('keeps the size of marker-size written in the file, in proportion to the size chosen', () => {
    const large = readLayer(geoJson([feature({ type: 'Point', coordinates: [0.43, 46.78] }, { 'marker-size': 'large' })]), {
      fileName: 'points.geojson',
      pointSize: 'grande',
    });
    const { points: drawn, radius } = layerShapes(large, extent);
    assert.equal(drawn[0].radius, radius * 1.5);
  });

  it('writes the labels of each layer at the size of its own points', () => {
    const [normal, larger] = layersShapes([points('normale'), points('tres-grande', [0.44, 46.78])], extent);
    assert.equal(normal.points[0].fontSize, normal.fontSize);
    assert.equal(larger.points[0].fontSize, larger.fontSize);
    assert.ok(larger.fontSize > normal.fontSize);
    assert.ok(normal.points[0].label && larger.points[0].label);
  });

  it('keeps the size when the properties of the layer are chosen again', () => {
    assert.equal(applyProperties({ ...points('grande'), categoryProperty: 'nom' }).pointSize, 'grande');
  });

  it('refuses a size it does not know, and names those it knows', () => {
    assert.throws(
      () => points('énorme'),
      (error) =>
        error instanceof LayerError &&
        error.message === 'Taille de points inconnue : énorme. Tailles possibles : normale, grande, tres-grande.',
    );
    // A name every object inherits is no size either.
    assert.throws(() => points('constructor'), LayerError);
  });

  const pick = ({ radius, fontSize }) => ({ radius, fontSize });
});
