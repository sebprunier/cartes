import assert from 'node:assert/strict';
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';

import sharp from 'sharp';

import { pointRadius, readLayer } from '../src/core/layers.js';
import { attributionText, legendBoxLayout, legendLayout, legendPoint } from '../src/core/overlays.js';
import { paperFormat, printSizeMm } from '../src/core/print.js';
import { extentFromBbox, lonLatToPixel } from '../src/core/tiles.js';
import {
  assembleTiles,
  attributionLabel,
  boundaryOutline,
  drawMapLayer,
  drawOverlays,
  drawWmsLayer,
  labelOverlays,
  layerOverlays,
  legendImageEntry,
  legendOverlay,
  saveImage,
  vectorOverlays,
} from '../src/node/render.js';

let tempDir;

before(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'cartes-test-'));
});

after(() => rm(tempDir, { recursive: true, force: true }));

function pixelAt(pixels, width, x, y) {
  const offset = (y * width + x) * 3;
  return [...pixels.subarray(offset, offset + 3)];
}

async function solidTile(name, background) {
  const tilePath = path.join(tempDir, `${name}.png`);
  await sharp({ create: { width: 256, height: 256, channels: 4, background } }).png().toFile(tilePath);
  return tilePath;
}

describe('paperFormat', () => {
  it('returns the smallest ISO format the image fits in, in either orientation', () => {
    assert.equal(paperFormat(297, 210), 'A4');
    assert.equal(paperFormat(210, 297), 'A4');
    assert.equal(paperFormat(420, 297), 'A3');
    assert.equal(paperFormat(421, 297), 'A2');
    assert.equal(paperFormat(3000, 3000), '> 4A0');
  });
});

describe('printSizeMm', () => {
  it('converts pixels to millimeters at the given resolution', () => {
    assert.deepEqual(printSizeMm(1500, 300, 150), [254, 50.8]);
  });
});

describe('assembleTiles', () => {
  // Window straddling tiles x = 0 and x = 1 (world pixels 200 to 311), on the first tile row.
  const extent = { zoom: 5, xMin: 200, yMin: 10, xMax: 312, yMax: 20, width: 112, height: 10 };

  it('stitches the tiles at their position and crops them to the extent', async () => {
    const tiles = [
      { x: 0, y: 0, content: await solidTile('red', { r: 255, g: 0, b: 0, alpha: 1 }) },
      { x: 1, y: 0, content: await solidTile('blue', { r: 0, g: 0, b: 255, alpha: 1 }) },
    ];
    const { pixels, missing } = await assembleTiles(extent, tiles);
    assert.equal(pixels.length, 112 * 10 * 3);
    assert.equal(missing, 0);
    assert.deepEqual(pixelAt(pixels, 112, 0, 0), [255, 0, 0]);
    assert.deepEqual(pixelAt(pixels, 112, 55, 9), [255, 0, 0]);
    assert.deepEqual(pixelAt(pixels, 112, 56, 0), [0, 0, 255]);
    assert.deepEqual(pixelAt(pixels, 112, 111, 9), [0, 0, 255]);
  });

  it('leaves missing and transparent tiles white', async () => {
    const tiles = [
      { x: 0, y: 0, content: null },
      { x: 1, y: 0, content: await solidTile('transparent', { r: 0, g: 0, b: 0, alpha: 0 }) },
    ];
    const { pixels, missing } = await assembleTiles(extent, tiles);
    assert.equal(missing, 1);
    assert.ok(pixels.every((value) => value === 255));
  });

  it('converts the tiles to grayscale on three channels', async () => {
    const tiles = [{ x: 0, y: 0, content: await solidTile('red-for-gray', { r: 255, g: 0, b: 0, alpha: 1 }) }];
    const { pixels } = await assembleTiles(extent, tiles, { grayscale: true });
    assert.deepEqual(pixelAt(pixels, 112, 0, 0), [76, 76, 76]);
  });
});

describe('drawOverlays', () => {
  it('draws SVG elements across drawing blocks', async () => {
    // Wider than the 4096 px drawing blocks, so the line crosses a block boundary.
    const extent = { width: 4200, height: 4 };
    const pixels = Buffer.alloc(extent.width * extent.height * 3, 255);
    const line = {
      svg: '<path d="M0,2L4200,2" stroke="rgb(0,0,255)" stroke-width="4"/>',
      box: { x: 0, y: 0, width: 4200, height: 4 },
    };
    await drawOverlays(pixels, extent, [line]);
    for (const x of [0, 4095, 4096, 4199]) {
      assert.deepEqual(pixelAt(pixels, extent.width, x, 1), [0, 0, 255], `pixel (${x}, 1)`);
    }
  });

  it('gives a block only the overlays that fall in it', async () => {
    const extent = { width: 4200, height: 8 };
    const pixels = Buffer.alloc(extent.width * extent.height * 3, 255);
    // Each square is entirely inside one block: neither must be drawn in the other block.
    const square = (x, color) => ({
      svg: `<rect x="${x}" y="2" width="4" height="4" fill="${color}"/>`,
      box: { x, y: 2, width: 4, height: 4 },
    });
    await drawOverlays(pixels, extent, [square(10, 'rgb(255,0,0)'), square(4150, 'rgb(0,0,255)')]);
    assert.deepEqual(pixelAt(pixels, extent.width, 11, 3), [255, 0, 0], 'premier bloc');
    assert.deepEqual(pixelAt(pixels, extent.width, 4151, 3), [0, 0, 255], 'second bloc');
  });

  it('draws inside the municipality only, given the path of its boundary', async () => {
    const extent = { width: 20, height: 10 };
    const pixels = Buffer.alloc(extent.width * extent.height * 3, 255);
    const cover = { svg: '<rect width="20" height="10" fill="rgb(0,0,255)"/>', box: { x: 0, y: 0, width: 20, height: 10 } };
    await drawOverlays(pixels, extent, [cover], { clip: 'M5,0L15,0L15,10L5,10Z' });
    assert.deepEqual(pixelAt(pixels, extent.width, 10, 5), [0, 0, 255]);
    assert.deepEqual(pixelAt(pixels, extent.width, 2, 5), [255, 255, 255]);
    assert.deepEqual(pixelAt(pixels, extent.width, 17, 5), [255, 255, 255]);
  });

  it('leaves a block untouched when nothing falls in it', async () => {
    const extent = { width: 4200, height: 8 };
    const pixels = Buffer.alloc(extent.width * extent.height * 3, 255);
    const mark = { svg: '<rect x="10" y="2" width="4" height="4" fill="rgb(255,0,0)"/>', box: { x: 10, y: 2, width: 4, height: 4 } };
    await drawOverlays(pixels, extent, [mark]);
    assert.deepEqual(pixelAt(pixels, extent.width, 4151, 3), [255, 255, 255]);
  });
});

describe('boundaryOutline', () => {
  it('draws each ring in pixel coordinates relative to the extent', () => {
    const boundary = {
      polygons: [
        [
          [
            [0.4, 46.8],
            [0.5, 46.8],
            [0.5, 46.7],
            [0.4, 46.8],
          ],
        ],
        [
          [
            [0.6, 46.8],
            [0.7, 46.8],
            [0.6, 46.7],
            [0.6, 46.8],
          ],
        ],
      ],
    };
    const [x, y] = lonLatToPixel(0.4, 46.8, 12);
    const extent = { zoom: 12, xMin: Math.floor(x) - 10, yMin: Math.floor(y) - 20, width: 1000, height: 1000 };
    const { svg: outline, box } = boundaryOutline(boundary, extent);
    assert.match(outline, /^<path d="M/);
    assert.equal(outline.match(/M/g).length, 2);
    assert.ok(outline.includes(`M${(x - extent.xMin).toFixed(1)},${(y - extent.yMin).toFixed(1)}L`));
    // The box holds the drawn rings, widened by the stroke.
    assert.ok(box.x <= x - extent.xMin && box.x + box.width >= x - extent.xMin);
    assert.ok(box.y <= y - extent.yMin && box.y + box.height >= y - extent.yMin);
  });
});

describe('layerOverlays', () => {
  const extent = extentFromBbox([0.42, 46.77, 0.445, 46.79], 16, 0);
  const layer = readLayer(
    JSON.stringify({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { nom: 'Déchèterie & cie' }, geometry: { type: 'Point', coordinates: [0.43, 46.78] } },
        {
          type: 'Feature',
          properties: {},
          geometry: { type: 'Polygon', coordinates: [[[0.425, 46.775], [0.44, 46.775], [0.44, 46.785], [0.425, 46.775]]] },
        },
      ],
    }),
    { fileName: 'collecte.geojson', color: '#b3261e' },
  );

  it('draws the shapes, the labels, and escapes the text', () => {
    const overlays = layerOverlays([layer], extent);
    const svg = overlays.map(({ svg: element }) => element).join('');
    assert.match(svg, /<path d="M[\d.,]+L/);
    assert.match(svg, /<circle /);
    assert.match(svg, /Déchèterie &amp; cie/);
    assert.ok(svg.includes('#b3261e'));
  });

  it('gives each shape the area it covers, and the label its own', () => {
    const overlays = layerOverlays([layer], extent);
    assert.equal(overlays.length, 2); // Un polygone et un point.
    for (const { box } of overlays) {
      assert.ok(box.width > 0 && box.height > 0);
    }
    const point = overlays.find(({ svg }) => svg.includes('<circle'));
    // The box of the point holds its label, which is written beside it.
    assert.ok(point.box.width > 40, `largeur ${point.box.width}`);
  });

  it('really draws on the image, through the rendering engine', async () => {
    const pixels = Buffer.alloc(extent.width * extent.height * 3, 255);
    await drawOverlays(pixels, extent, layerOverlays([layer], extent));
    let colored = 0;
    for (let index = 0; index < pixels.length; index += 3) {
      if (pixels[index] > 100 && pixels[index + 1] < 100 && pixels[index + 2] < 100) colored++;
    }
    assert.ok(colored > 50, `pixels de la couche : ${colored}`);
  });
});

describe('colors in the overlays', () => {
  const extent = extentFromBbox([0.42, 46.77, 0.445, 46.79], 16, 0);
  // The colors are checked when they are read: this is for one that would come another way.
  const color = 'red"/><rect width="9999" height="9999" fill="#00c800';
  const area = { x: 0, y: 0, width: 10, height: 10 };

  it('never close the attribute they are written in', async () => {
    const shape = { path: 'M0,0L9,9Z', box: area, color, strokeWidth: 2, fill: color, fillOpacity: 1 };
    const layer = {
      name: 'Points',
      color,
      features: [{ shape: 'point', position: [0.43, 46.78], label: 'Mairie', style: {} }],
    };
    const overlays = [
      ...vectorOverlays([shape]),
      ...labelOverlays([{ text: 'Ub', x: 5, y: 5, fontSize: 12, color, box: area }]),
      ...layerOverlays([layer], extent),
    ];
    for (const { svg } of overlays) assert.ok(!svg.includes('<rect'), svg);
    const { svg } = await legendOverlay([layer], extent);
    assert.equal(svg.match(/<rect/g).length, 1); // Its own box.
  });
});

describe('legendOverlay', () => {
  const extent = extentFromBbox([0.42, 46.77, 0.445, 46.79], 16, 0);
  const layer = readLayer(
    JSON.stringify({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [0.43, 46.78] } }],
    }),
    { fileName: 'points-de-collecte.geojson', color: '#b3261e' },
  );

  it('draws a box with one line per layer', async () => {
    const { svg, box } = await legendOverlay([layer], extent);
    assert.match(svg, /^<rect /);
    assert.match(svg, /<circle [^>]*fill="#b3261e"/);
    assert.match(svg, /<image [^>]*href="data:image\/png;base64,/);
    // The legend sits in the bottom left corner, and its box says so.
    assert.ok(box.x < extent.width / 2);
    assert.ok(box.y + box.height <= extent.height);
  });

  it('draws nothing when no layer shows on the map', async () => {
    assert.equal(await legendOverlay([], extent), undefined);
  });

  it('draws the points of a larger size as big as on the map', async () => {
    const larger = readLayer(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [0.43, 46.78] } }],
      }),
      { fileName: 'points-de-collecte.geojson', color: '#b3261e', pointSize: 'tres-grande' },
    );
    const { svg } = await legendOverlay([larger], extent);
    const radius = Number(svg.match(/<circle [^>]*r="([\d.]+)"/)[1]);
    assert.equal(radius, pointRadius(extent, 3));
    const { svg: usual } = await legendOverlay([layer], extent);
    assert.ok(radius > Number(usual.match(/<circle [^>]*r="([\d.]+)"/)[1]));
  });
});

describe('legendBoxLayout', () => {
  const labelWidths = [50, 60, 70];
  const entriesOf = (radius) => [
    { label: 'Verre', color: '#2e9e44', shape: 'point', radius },
    { label: 'Chemin', color: '#1f6fd1', shape: 'line' },
    { label: 'Zone', color: '#b3261e', shape: 'polygon' },
  ];

  it('keeps the symbols of the legend as they were when the points are drawn at their usual size', () => {
    // From a small map to a very big one: the legend before the setting existed, to the pixel.
    for (let side = 200; side <= 80000; side += 97) {
      const at = { width: side, height: Math.round(side * 0.7), zoom: 16 };
      const layout = legendLayout(at);
      const entries = entriesOf(pointRadius(at));
      assert.equal(legendPoint(entries[0], layout.symbolSize).radius, layout.symbolSize / 2.4, `côté ${side}`);
      const { rows, symbolWidth } = legendBoxLayout({ entries, titleWidth: 40, labelWidths, layout, extent: at });
      assert.equal(symbolWidth, layout.symbolSize, `côté ${side}`);
      assert.ok(rows.every(({ height }) => height === layout.lineHeight), `côté ${side}`);
    }
  });

  it('widens the column of the symbols and the line of a bigger point, so that the labels stay aligned', () => {
    const at = { width: 1300, height: 1000, zoom: 14 };
    const layout = legendLayout(at);
    const { rows, symbolWidth } = legendBoxLayout({ entries: entriesOf(12), titleWidth: 40, labelWidths, layout, extent: at });
    assert.equal(symbolWidth, 24);
    assert.ok(rows[0].height >= 24 && rows[0].height > layout.lineHeight);
    assert.equal(rows[1].height, layout.lineHeight);
    // Every line leaves the same room for its symbol.
    rows.forEach(({ width }, index) => assert.equal(width, symbolWidth + layout.padding + labelWidths[index]));
  });

  it('draws a bigger point with the white outline it has on the map', () => {
    assert.deepEqual(legendPoint({ radius: 12 }, 13), { radius: 12, strokeWidth: 4 });
    assert.deepEqual(legendPoint({}, 13), { radius: 13 / 2.4, strokeWidth: 2 });
  });
});

describe('attributionText', () => {
  const date = new Date(2026, 8, 17);

  it('credits each source with the date of its most recent update, and the generation date', () => {
    const sources = [
      { attribution: '© IGN – Plan IGN', updateDate: '2026-08-05' },
      { attribution: '© IGN – ADMIN EXPRESS', updateDate: '2026-08-27' },
    ];
    assert.equal(
      attributionText({ sources, date }),
      'Sources : © IGN – Plan IGN (mise à jour du 05/08/2026) ; © IGN – ADMIN EXPRESS (mise à jour du 27/08/2026)' +
        ' · Carte générée le 17/09/2026',
    );
  });

  it('credits a source without its update date when it is unknown', () => {
    assert.equal(
      attributionText({ sources: [{ attribution: '© IGN – BD ORTHO' }], date }),
      'Sources : © IGN – BD ORTHO · Carte générée le 17/09/2026',
    );
  });
});

describe('attributionLabel', () => {
  const extent = { width: 3000, height: 1500 };
  const text = 'Sources : © IGN – Plan IGN & <données>';

  function labelBox({ svg }) {
    const [, x, y, width, height] = svg.match(/<rect x="(-?\d+)" y="(-?\d+)" width="(\d+)" height="(\d+)"/).map(Number);
    return { x, y, width, height };
  }

  it('places the label in the bottom right corner', async () => {
    const label = await attributionLabel(text, extent);
    const box = labelBox(label);
    const padding = 10; // Half of the font size, which is the largest image side divided by 150.
    assert.equal(box.x + box.width + padding, extent.width);
    assert.equal(box.y + box.height + padding, extent.height);
    assert.ok(box.width > 2 * padding && box.height > 2 * padding);
    assert.match(label.svg, /<image [^>]*href="data:image\/png;base64,/);
    assert.deepEqual(label.box, box);
  });

  it('wraps long texts at 60 % of the image width', async () => {
    const shortLabel = labelBox(await attributionLabel('Sources : © IGN', extent));
    const longLabel = labelBox(await attributionLabel('© IGN – Plan IGN ; © IGN – ADMIN EXPRESS ; '.repeat(10), extent));
    assert.ok(longLabel.width <= extent.width * 0.6 + 20, `width ${longLabel.width}`);
    assert.ok(longLabel.height > 2 * shortLabel.height, `height ${longLabel.height}`);
  });

  it('draws a readable text on a light background', async () => {
    const pixels = Buffer.alloc(extent.width * extent.height * 3, 0);
    const label = await attributionLabel(text, extent);
    const box = labelBox(label);
    await drawOverlays(pixels, extent, [label]);

    assert.ok(pixelAt(pixels, extent.width, box.x + 1, box.y + 1).every((value) => value > 200), 'background');
    assert.deepEqual(pixelAt(pixels, extent.width, box.x - 1, box.y - 1), [0, 0, 0], 'outside the label');
    let darkPixels = 0;
    for (let y = box.y; y < box.y + box.height; y++) {
      for (let x = box.x; x < box.x + box.width; x++) {
        if (pixelAt(pixels, extent.width, x, y)[0] < 100) darkPixels++;
      }
    }
    assert.ok(darkPixels > 100, 'text');
  });
});

describe('saveImage', () => {
  const extent = { width: 20, height: 10 };
  const pixels = Buffer.alloc(20 * 10 * 3, 128);

  it('writes the image with the requested resolution', async () => {
    const outputPath = path.join(tempDir, 'sorties', 'carte.png');
    await saveImage(pixels, extent, outputPath, { dpi: 300 });
    const metadata = await sharp(outputPath).metadata();
    assert.equal(metadata.width, 20);
    assert.equal(metadata.height, 10);
    assert.equal(metadata.channels, 3);
    assert.equal(metadata.density, 300);
  });

  it('rejects unsupported formats', async () => {
    await assert.rejects(saveImage(pixels, extent, path.join(tempDir, 'carte.gif'), { dpi: 150 }), /non géré/);
  });
});

describe('drawMapLayer, with tiles of a lower zoom', () => {
  it('draws each tile larger, pixel by pixel, at the place of the tiles of the map it covers', async () => {
    const extent = extentFromBbox([0.42, 46.77, 0.43, 46.78], 14, 0);
    const pixels = new Uint8Array(extent.width * extent.height * 3).fill(255);
    // The tile of zoom 13 that holds the corner of the map, drawn twice larger.
    const [x, y] = [Math.floor(extent.xMin / 512), Math.floor(extent.yMin / 512)];
    const red = await solidTile('rouge', { r: 255, g: 0, b: 0, alpha: 1 });
    await drawMapLayer(pixels, extent, [{ x, y, content: red }], { scale: 2 });
    // The tile covers 512 × 512 pixels from (x × 512, y × 512): the first pixel of the map is in it.
    assert.deepEqual(pixelAt(pixels, extent.width, 0, 0), [255, 0, 0]);
    const right = x * 512 + 512 - extent.xMin;
    if (right < extent.width) assert.deepEqual(pixelAt(pixels, extent.width, right, 0), [255, 255, 255]);
  });
});

describe('drawMapLayer', () => {
  it('tells whether the layer drew anything, for its line in the legend', async () => {
    const extent = extentFromBbox([0.42, 46.77, 0.43, 46.78], 14, 0);
    const [x, y] = [Math.floor(extent.xMin / 256), Math.floor(extent.yMin / 256)];
    const pixels = new Uint8Array(extent.width * extent.height * 3).fill(255);

    // A layer with nothing on this map: its tiles are entirely transparent, as the BCAE of most municipalities.
    const empty = await solidTile('vide', { r: 128, g: 187, b: 218, alpha: 0 });
    assert.deepEqual(await drawMapLayer(pixels, extent, [{ x, y, content: empty }]), { missing: 0, drawn: false });

    const line = await solidTile('trait', { r: 128, g: 187, b: 218, alpha: 1 });
    assert.deepEqual(await drawMapLayer(pixels, extent, [{ x, y, content: line }, { x: x + 1, y, content: null }]), {
      missing: 1,
      drawn: true,
    });
  });
  it('leaves out a tile that claims more pixels than any map service sends', async () => {
    const extent = extentFromBbox([0.42, 46.77, 0.43, 46.78], 14, 0);
    const [x, y] = [Math.floor(extent.xMin / 256), Math.floor(extent.yMin / 256)];
    const pixels = new Uint8Array(extent.width * extent.height * 3).fill(255);
    const huge = path.join(tempDir, 'immense.png');
    await sharp({ create: { width: 5000, height: 5000, channels: 4, background: '#ff0000' } }).png().toFile(huge);
    assert.deepEqual(await drawMapLayer(pixels, extent, [{ x, y, content: huge }]), { missing: 1, drawn: false });
    assert.deepEqual(pixelAt(pixels, extent.width, 0, 0), [255, 255, 255]);
  });
});

describe('downloaded images', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256"/></svg>';
  const extent = extentFromBbox([0.42, 46.77, 0.43, 46.78], 14, 0);
  const [x, y] = [Math.floor(extent.xMin / 256), Math.floor(extent.yMin / 256)];
  const white = () => new Uint8Array(extent.width * extent.height * 3).fill(255);

  it('are never interpreted as SVG, whatever the service says it sends', async () => {
    for (const [index, content] of [svg, `\n<!-- -->${svg}`, `\ufeff${svg}`, gzipSync(svg)].entries()) {
      const bytes = Buffer.from(content);
      const cached = path.join(tempDir, `svg-${index}.tile`);

      await writeFile(cached, bytes);
      const pixels = white();
      assert.deepEqual(await drawMapLayer(pixels, extent, [{ x, y, content: cached }]), { missing: 1, drawn: false });
      assert.ok(pixels.every((value) => value === 255));
      await assert.rejects(access(cached), 'la tuile reste en cache');

      await writeFile(cached, bytes);
      assert.equal((await assembleTiles(extent, [{ x, y, content: cached }])).missing, 1);

      const block = { x: 0, y: 0, width: 256, height: 256, pixelWidth: 256, pixelHeight: 256, content: bytes };
      assert.deepEqual(await drawWmsLayer(white(), extent, [block]), { missing: 1, drawn: false });
      assert.equal(await legendImageEntry(bytes), undefined);
    }
  });

  it('are drawn in every format of image a service may send', async () => {
    for (const format of ['png', 'jpeg', 'webp', 'gif', 'avif', 'tiff']) {
      const content = path.join(tempDir, `tuile-${format}`);
      const image = sharp({ create: { width: 256, height: 256, channels: 3, background: '#c81e5a' } });
      const bytes = await image.toFormat(format).toBuffer();
      await writeFile(content, bytes);
      assert.deepEqual(await drawMapLayer(white(), extent, [{ x, y, content }]), { missing: 0, drawn: true }, format);
      assert.equal((await legendImageEntry(bytes)).width, 256, format);
    }
  });
});

describe('drawWmsLayer', () => {
  it('tells whether the service drew anything, for its line in the legend', async () => {
    const extent = extentFromBbox([0.42, 46.77, 0.43, 46.78], 14, 0);
    const pixels = new Uint8Array(extent.width * extent.height * 3).fill(255);
    const image = (alpha) =>
      sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 240, g: 190, b: 60, alpha } } })
        .png()
        .toBuffer();
    const block = { x: 0, y: 0, width: 64, height: 64, pixelWidth: 64, pixelHeight: 64 };

    // A municipality without polluted soils: the service answers an image entirely transparent.
    const empty = { ...block, content: await image(0) };
    assert.deepEqual(await drawWmsLayer(pixels, extent, [empty]), { missing: 0, drawn: false });

    const sector = { ...block, content: await image(1) };
    assert.deepEqual(await drawWmsLayer(pixels, extent, [sector, { ...block, content: null }]), { missing: 1, drawn: true });
  });
});
