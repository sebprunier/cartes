import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import {
  DOCUMENTATION_PAGES,
  GENERATOR_PATH,
  REDIRECTIONS,
  buildDocs,
  imagesOf,
  SITE_URL,
  markSnapshot,
  pendingCaptures,
  render,
  snapshotGenerator,
} from '../scripts/build-docs.js';
import { latestRelease } from '../scripts/build-site.js';
import { FRENCH_COMMANDS } from '../src/node/command-line.js';

const SOURCE = 'docs';

describe('documentation', () => {
  it('lists pages that all exist', async () => {
    const available = await readdir(SOURCE);
    for (const { file } of DOCUMENTATION_PAGES) assert.ok(available.includes(file), file);
  });

  it('publishes every page written, so that none is forgotten in the menu', async () => {
    const listed = new Set(DOCUMENTATION_PAGES.map(({ file }) => file));
    const written = (await readdir(SOURCE)).filter((name) => name.endsWith('.md'));
    for (const file of written) assert.ok(listed.has(file), `${file} n’est dans aucune page du menu`);
  });

  it('links only to pages that exist, inside the documentation as well as in the repository', async () => {
    const available = new Set(await readdir(SOURCE));
    for (const { file } of DOCUMENTATION_PAGES) {
      const markdown = await readFile(path.join(SOURCE, file), 'utf8');
      for (const [, target] of markdown.matchAll(/\]\(([^)#]+\.md)\)/g)) {
        assert.ok(available.has(path.basename(target)), `${file} → ${target}`);
      }
    }
  });

  // A missing image is a screenshot to come, and only screenshots may be missing: anything else is a mistake.
  it('shows only images that exist, apart from screenshots still to take', async () => {
    for (const { file } of DOCUMENTATION_PAGES) {
      const markdown = await readFile(path.join(SOURCE, file), 'utf8');
      for (const image of imagesOf(markdown)) {
        if (image.startsWith('images/captures/')) continue;
        await assert.doesNotReject(readFile(path.join(SOURCE, image)), `${file} → ${image}`);
      }
    }
  });

  it('describes each screenshot to take, under a single name whichever pages show it', async () => {
    for (const { file, description, pages } of await pendingCaptures()) {
      assert.match(file, /^images\/captures\/[a-z0-9-]+\.png$/, file);
      assert.ok(description.length > 40, `${file} : décrivez ce que la capture doit montrer`);
      assert.ok(pages.length > 0, file);
    }
  });

  it('finds the images of a page, and not its links', () => {
    const markdown = 'Voir [la page](donnees.md).\n\n![Le dialogue](images/dialogue.png)\n';
    assert.deepEqual(imagesOf(markdown), ['images/dialogue.png']);
  });

  // A command added to the tool and forgotten in its page is a command nobody discovers.
  it('shows every command of the tool on the command line page', async () => {
    const markdown = await readFile(path.join(SOURCE, 'ligne-de-commande.md'), 'utf8');
    const names = new Map();
    for (const [french, english] of Object.entries(FRENCH_COMMANDS)) {
      names.set(english, [...(names.get(english) ?? []), french]);
    }
    for (const [english, french] of names) {
      const shown = french.some((name) => markdown.includes(`cartes ${name}`));
      assert.ok(shown, `la commande ${english} (${french.join(', ')}) n’est pas dans ligne-de-commande.md`);
    }
  });

  it('gives every page a title, which the template writes', async () => {
    for (const { file, title } of DOCUMENTATION_PAGES) {
      assert.ok(title, file);
      const markdown = await readFile(path.join(SOURCE, file), 'utf8');
      assert.match(markdown, /^# .+/, file);
    }
  });
});

describe('documentation site', () => {
  let output;

  before(async () => {
    output = await mkdtemp(path.join(tmpdir(), 'cartes-docs-'));
    await buildDocs(output, { version: '9.9.9', date: new Date('2026-09-23') });
  });

  after(() => rm(output, { recursive: true, force: true }));

  it('writes the home page and every page of the menu', () => {
    for (const { page } of DOCUMENTATION_PAGES) assert.ok(existsSync(path.join(output, page)), page);
    assert.ok(existsSync(path.join(output, '404.html')));
  });

  // Links of the pages lead to a page, an image or the stylesheet of the site — or to the page that generates
  // the maps, built next to them.
  it('links its pages only to files the site has', async () => {
    for (const { page } of DOCUMENTATION_PAGES) {
      const html = await readFile(path.join(output, page), 'utf8');
      for (const [, target] of html.matchAll(/(?:href|src)="(?!https?:|mailto:|#)([^"#]+)/g)) {
        // The page that generates the maps, and the scripts it serves to others — the state of the services.
        if (target.startsWith(GENERATOR_PATH)) continue;
        assert.ok(existsSync(path.join(output, target)), `${page} → ${target}`);
      }
    }
  });

  // The video of presentation opens the home page, in place of its image, and nowhere else on it.
  it('opens the home page with its presentation video', async () => {
    const html = await readFile(path.join(output, 'index.html'), 'utf8');
    const hero = html.match(/<section class="hero">[\s\S]*?<\/section>/)[0];
    assert.match(hero, /<video [^>]*poster="videos\/[^"]+"/);
    assert.doesNotMatch(html.replace(hero, ''), /<video|images\/exemple-colombiers/);
  });

  // A video is made to be shared: its address must work even when no page shows it.
  it('publishes every video of the documentation', async () => {
    for (const video of await readdir(path.join(SOURCE, 'videos'))) {
      assert.ok(existsSync(path.join(output, 'videos', video)), video);
    }
  });

  it('leads each former address of the documentation to where its page lives now', async () => {
    for (const [from, to] of Object.entries(REDIRECTIONS)) {
      const html = await readFile(path.join(output, from), 'utf8');
      const target = html.match(/url=([^"]+)"/)[1];
      const reached = path.posix.join(path.posix.dirname(from), target);
      assert.equal(reached.replace(/\/$/, ''), to.replace(/\/$/, ''), from);
      if (to !== GENERATOR_PATH) assert.ok(existsSync(path.join(output, to)), to);
    }
    for (const page of ['index.html', 'donnees.html', 'api.html', 'zoom-et-impression.html']) {
      assert.ok(`documentation/${page}` in REDIRECTIONS, page);
    }
  });

  it('shows what a screenshot still to take should hold, in its place', () => {
    const { html } = render('![La fenêtre de départ, vide](images/captures/pas-encore-prise.png)\n', { title: 'Essai' });
    assert.match(html, /class="capture-pending"[\s\S]*La fenêtre de départ, vide[\s\S]*<code>images\/captures\/pas-encore-prise\.png<\/code>/);
  });

  // A screenshot at twice the resolution says so by its density, and is shown at the size of the interface: half
  // of its pixels, whatever they are once `npm run captures` has taken it again.
  it('shows a screenshot at the size the interface has on the screen', async () => {
    const double = render('![Réglages](images/captures/generer-2-reglages.png)\n', { title: 'Essai' }).html;
    const png = await readFile(path.join(SOURCE, 'images', 'captures', 'generer-2-reglages.png'));
    assert.match(double, new RegExp(`width="${png.readUInt32BE(16) / 2}" height="${png.readUInt32BE(20) / 2}"`));
    const windows = render('![SmartScreen](images/captures/windows-smartscreen-1.png)\n', { title: 'Essai' }).html;
    assert.match(windows, /width="536" height="508"/);
  });

  // The site of the published version is the one search engines show: only its missing page stays out of them.
  it('publishes its pages without the banner of the snapshot, open to search engines', async () => {
    for (const { page } of DOCUMENTATION_PAGES) {
      const html = await readFile(path.join(output, page), 'utf8');
      assert.doesNotMatch(html, /snapshot-banner|name="robots"/, page);
    }
  });
});

// Main, published under snapshot/ next to the published version (#64).
describe('snapshot of the site', () => {
  const snapshot = { sha: 'abc1234def5678abc1234def5678abc1234def56', commit: 'abc1234' };
  let output;

  before(async () => {
    output = await mkdtemp(path.join(tmpdir(), 'cartes-snapshot-'));
    await buildDocs(output, { version: '9.9.9', date: new Date('2026-12-22'), snapshot });
  });

  after(() => rm(output, { recursive: true, force: true }));

  it('says on each page, first thing after the link to the content, which commit it shows', async () => {
    for (const { page, home } of DOCUMENTATION_PAGES) {
      const html = await readFile(path.join(output, page), 'utf8');
      const banner = html.match(/<a class="skip" href="#contenu">Aller au contenu<\/a>\s*<div class="snapshot-banner">([\s\S]*?)<\/div>/);
      assert.ok(banner, page);
      assert.match(banner[1], /href="https:\/\/github\.com\/sebprunier\/cartes\/commit\/abc1234def5678abc1234def5678abc1234def56">abc1234<\/a>/);
      // Its link leads to the same page of the published version, the reference of the page for search engines.
      const published = `${SITE_URL}${home ? '' : page}`;
      assert.ok(banner[1].includes(`<a href="${published}">Aller à la version publiée</a>`), page);
      assert.ok(html.includes(`<link rel="canonical" href="${published}" />`), page);
      assert.equal(html.match(/<meta name="robots" content="noindex" \/>/g)?.length, 1, page);
    }
  });

  it('names the commit in its version, on top of the version it builds on', async () => {
    const html = await readFile(path.join(output, 'donnees.html'), 'utf8');
    assert.match(html, />v9\.9\.9\+abc1234<\/a>/);
    assert.match(html, /Version 9\.9\.9\+abc1234, documentation/);
  });

  it('keeps one robots tag on its missing page, already out of search engines', async () => {
    const html = await readFile(path.join(output, '404.html'), 'utf8');
    assert.equal(html.match(/name="robots"/g).length, 1);
    assert.match(html, /snapshot-banner/);
  });

  // The page that generates the maps writes its links in full, for the desktop application that shares it.
  it('keeps the links of its page that generates the maps inside the snapshot', async () => {
    const html = snapshotGenerator(await readFile('web/index.html', 'utf8'), snapshot);
    assert.doesNotMatch(html, new RegExp(`href="${SITE_URL}(?!${GENERATOR_PATH}")`));
    assert.match(html, /<a href="\.\.\/prise-en-main\.html"/);
    assert.ok(html.includes(`<a href="${SITE_URL}${GENERATOR_PATH}">Aller à la version publiée</a>`));
    assert.match(html, /<meta name="robots" content="noindex" \/>\s*<\/head>/);
  });

  it('refuses a page without a link to its content, where its banner would have no place', () => {
    assert.throws(() => markSnapshot('<html><head></head><body></body></html>', { ...snapshot, published: SITE_URL }), /Aller au contenu/);
  });

  it('publishes at the root the highest version, a release candidate left aside', () => {
    const tags = ['v0.9.0', 'v1.0.0-rc.1', 'v1.0.0', 'v0.10.0', 'v1.1.0', 'v1.1.0-rc.1', 'v1.2.0-rc.1', 'essai'];
    assert.equal(latestRelease(tags), 'v1.1.0');
    assert.equal(latestRelease(['v1.9.0', 'v1.10.0']), 'v1.10.0');
    assert.equal(latestRelease(['v2.0.0-rc.1']), undefined);
  });
});
