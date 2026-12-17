import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { HttpError } from '../src/core/http.js';
import { MAP_LAYERS } from '../src/core/maplayers.js';
import { extentFromBbox } from '../src/core/tiles.js';
import { fetchWmsImages, wmsLegendEntries, wmsRequests } from '../src/core/wms.js';

const CHATELLERAULT_BBOX = [0.5, 46.78, 0.59, 46.85];
const layer = { url: 'https://example.org/wxs', wmsLayers: 'PPRN_ZONE_INOND', dataMaxZoom: 16 };
const parameters = (url) => Object.fromEntries(new URL(url).searchParams);

describe('wmsRequests', () => {
  it('asks for one image when the map fits in it', () => {
    const extent = extentFromBbox(CHATELLERAULT_BBOX, 15, 0.03);
    const [request, ...others] = wmsRequests(layer, extent);
    assert.equal(others.length, 0);
    assert.deepEqual([request.x, request.y], [0, 0]);
    assert.deepEqual([request.width, request.height], [extent.width, extent.height]);
    assert.deepEqual([request.pixelWidth, request.pixelHeight], [extent.width, extent.height]);
  });

  it('cuts the map into blocks the service accepts, which cover it exactly', () => {
    const extent = extentFromBbox(CHATELLERAULT_BBOX, 16, 0.03);
    const requests = wmsRequests(layer, extent, { maxSide: 1024 });
    for (const request of requests) assert.ok(request.pixelWidth <= 1024 && request.pixelHeight <= 1024);
    const covered = requests.reduce((total, { width, height }) => total + width * height, 0);
    assert.equal(covered, extent.width * extent.height);
  });

  it('asks for smaller blocks of a layer whose service is slow to draw them', () => {
    const extent = extentFromBbox(CHATELLERAULT_BBOX, 16, 0.03);
    const requests = wmsRequests({ ...layer, maxSide: 1024 }, extent);
    assert.ok(requests.length > wmsRequests(layer, extent).length);
    for (const request of requests) assert.ok(request.pixelWidth <= 1024 && request.pixelHeight <= 1024);
  });

  it('stops asking for more pixels than the data holds, and draws them larger', () => {
    const extent = extentFromBbox(CHATELLERAULT_BBOX, 18, 0.03);
    const requests = wmsRequests(layer, extent);
    // Four times the zoom of the data means four times fewer pixels asked for on each side.
    for (const request of requests) {
      assert.equal(request.pixelWidth, Math.round(request.width / 4));
      assert.equal(request.pixelHeight, Math.round(request.height / 4));
    }
  });

  it('writes a GetMap request in Web Mercator, on a transparent background', () => {
    const extent = extentFromBbox(CHATELLERAULT_BBOX, 15, 0.03);
    const asked = parameters(wmsRequests(layer, extent)[0].url);
    assert.equal(asked.REQUEST, 'GetMap');
    assert.equal(asked.VERSION, '1.3.0');
    assert.equal(asked.LAYERS, 'PPRN_ZONE_INOND');
    assert.equal(asked.CRS, 'EPSG:3857');
    assert.equal(asked.TRANSPARENT, 'TRUE');
    assert.equal(asked.FORMAT, 'image/png');

    const [minX, minY, maxX, maxY] = asked.BBOX.split(',').map(Number);
    assert.ok(minX < maxX && minY < maxY, asked.BBOX);
    // Châtellerault sits just east of the Greenwich meridian, and well north of the equator.
    assert.ok(minX > 0 && minX < 100_000, `${minX}`);
    assert.ok(minY > 5_800_000 && maxY < 6_000_000, asked.BBOX);
  });
});

describe('fetchWmsImages', () => {
  const layer = { name: 'PPR mouvements de terrain', provider: 'Géorisques' };
  const blocks = [{ url: 'https://exemple.fr/wms?a' }, { url: 'https://exemple.fr/wms?b' }];

  it('downloads the image of each request, in order, and counts them', async () => {
    const counted = [];
    const images = await fetchWmsImages(layer, blocks, {
      load: async (url) => new TextEncoder().encode(url),
      onImage: (done, total) => counted.push([done, total]),
    });
    assert.deepEqual(images.map((bytes) => new TextDecoder().decode(bytes)), blocks.map(({ url }) => url));
    assert.deepEqual(counted, [
      [1, 2],
      [2, 2],
    ]);
  });

  it('names the layer and its service when the service answers an error page, rather than an address', async () => {
    const load = async (url) => {
      throw new Error(`La réponse n'est pas une image : ${url}`);
    };
    await assert.rejects(fetchWmsImages(layer, blocks, { load }), (error) => {
      assert.equal(
        error.message,
        'Géorisques ne répond pas pour la couche « PPR mouvements de terrain » (il renvoie une page d’erreur au ' +
          'lieu d’une image). C’est une panne du service, en général passagère : relancez la génération plus tard, ' +
          'ou retirez cette couche. État des services : https://sebprunier.github.io/cartes/etat-des-services.html',
      );
      return true;
    });
  });

  it('gives the status of a service that refuses', async () => {
    const load = async (url) => {
      throw new HttpError(url, 503);
    };
    await assert.rejects(fetchWmsImages(layer, blocks, { load }), /^Error: Géorisques ne répond pas .* \(erreur 503\)\./);
  });
});

describe('wmsLegendEntries', () => {
  const toEntry = async (image) => ({ image, width: 10, height: 10 });

  it('takes the legend the catalog declares, without asking the service for one', async (t) => {
    const fetched = t.mock.method(globalThis, 'fetch', async () => assert.fail('le service ne doit pas être appelé'));
    const { legend } = MAP_LAYERS.debroussaillement;
    assert.deepEqual(await wmsLegendEntries(MAP_LAYERS.debroussaillement, toEntry), legend);
    assert.equal(fetched.mock.callCount(), 0);
  });

  it('takes the image of the service otherwise, and nothing when it cannot be read', async (t) => {
    const bytes = new Uint8Array([1, 2, 3]);
    t.mock.method(globalThis, 'fetch', async () => new Response(bytes, { headers: { 'content-type': 'image/png' } }));
    const [entry] = await wmsLegendEntries(layer, toEntry);
    assert.deepEqual(entry.image, bytes);
    assert.deepEqual(await wmsLegendEntries(layer, async () => undefined), []);
  });
});

// Measured on 17 December 2026: the images of the service take seconds each, and its tiles answer 404 where they
// have nothing to draw.
describe('obligations légales de débroussaillement', () => {
  it('are asked for in a few small images, whatever the zoom of the map', () => {
    const layer = MAP_LAYERS.debroussaillement;
    const colombiers = [0.38344088, 46.75332418, 0.48673916, 46.80743244];
    const counts = [13, 15, 17, 19].map((zoom) => wmsRequests(layer, extentFromBbox(colombiers, zoom, 0.03)).length);
    assert.deepEqual(counts, [1, 2, 2, 2]);
  });
});

// Measured on Châtellerault on 26 September 2026: the service draws the sectors at every scale, their labels at a
// fixed size in pixels, as the basemap does its own. Asked for at a lower zoom and enlarged, they would outgrow it.
describe('secteurs d’information sur les sols', () => {
  it('are asked for to the official service of Géorisques, at the resolution of the map at every zoom', () => {
    const layer = MAP_LAYERS['sols-pollues'];
    assert.match(layer.url, /^https:\/\/www\.georisques\.gouv\.fr\//);
    for (const zoom of [13, 16, 19]) {
      for (const block of wmsRequests(layer, extentFromBbox([0.535, 46.815, 0.56, 46.83], zoom))) {
        assert.equal(block.pixelWidth, block.width, `zoom ${zoom}`);
      }
    }
  });
});
