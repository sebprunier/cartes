#!/usr/bin/env node
// Builds the site published on GitHub Pages (#64) into one folder, site/ by default:
//   site/            the latest published version, built from its tag: the documentation and the page that
//                    generates the maps describe what can be installed, and what the deployed API does;
//   site/snapshot/   main, as it is checked out, for trying the fixes and changes on their way.
// Pages serves a single folder per repository: every deployment carries both.
//
// Usage: node scripts/build-site.js [folder]. The published version is the highest tag vX.Y.Z, a release
// candidate (vX.Y.Z-rc.N) left aside; CARTES_VERSION_PUBLIEE=vX.Y.Z chooses another one. The tags must be there:
// in a workflow, the checkout fetches them all (fetch-depth: 0).

import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const REPOSITORY = path.join(import.meta.dirname, '..');

/** The latest published version among `tags`: the highest vX.Y.Z, release candidates left aside. */
export function latestRelease(tags) {
  const versions = tags
    .map((tag) => tag.match(/^v(\d+)\.(\d+)\.(\d+)$/))
    .filter(Boolean)
    .map(([tag, ...parts]) => ({ tag, parts: parts.map(Number) }));
  versions.sort(({ parts: one }, { parts: other }) => one[0] - other[0] || one[1] - other[1] || one[2] - other[2]);
  return versions.at(-1)?.tag;
}

function run(command, args, options = {}) {
  return execFileSync(command, args, { cwd: REPOSITORY, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...options });
}

async function buildSite(output) {
  const tags = run('git', ['tag', '--list', 'v*']).split('\n').filter(Boolean);
  const tag = process.env.CARTES_VERSION_PUBLIEE || latestRelease(tags);
  if (!tag) throw new Error('Aucune version publiée (tag vX.Y.Z) : la racine du site ne peut pas être construite.');

  const work = await mkdtemp(path.join(tmpdir(), 'cartes-site-'));
  const release = path.join(work, 'version-publiee');
  try {
    console.log(`Version publiée : ${tag}`);
    run('git', ['worktree', 'add', '--detach', release, tag]);
    // Its own dependencies, those of its tag; the build needs none of their installation scripts — the
    // download of Electron among them.
    run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: release, stdio: 'inherit' });
    run('node', ['scripts/build-web.js'], { cwd: release, stdio: 'inherit' });

    console.log(`Snapshot : main, commit ${run('git', ['rev-parse', '--short=7', 'HEAD']).trim()}`);
    run('node', ['scripts/build-web.js', '--snapshot'], { stdio: 'inherit' });

    await rm(output, { recursive: true, force: true });
    await cp(path.join(release, 'dist'), output, { recursive: true });
    await cp(path.join(REPOSITORY, 'dist'), path.join(output, 'snapshot'), { recursive: true });
    console.log(`Site construit dans ${output}/ : ${tag} à la racine, main sous snapshot/`);
  } finally {
    // Not there if it could not be made: the error that stopped the build is the one to show.
    try {
      run('git', ['worktree', 'remove', '--force', release], { stdio: 'ignore' });
    } catch {}
    await rm(work, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await buildSite(path.resolve(process.argv[2] ?? 'site'));
}
