#!/usr/bin/env bun
/**
 * Build script: bundles src/main.ts into dist/app.js, copies the static
 * files alongside it, and stamps a unique cache version into sw.js so the
 * service worker busts the cache on every new deployment.
 *
 *   bun run build           one-off production build
 *   bun run build --watch   rebuild on every change under src/
 */
import { cpSync, existsSync, readFileSync, rmSync, watch, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = import.meta.dir;
const DIST = join(ROOT, 'dist');

// Static files/dirs copied as-is. app.js is produced by the bundler.
const STATIC = [
  'index.html',
  'styles.css',
  'manifest.json',
  'sw.js',
  'icons',
];

async function build(): Promise<boolean> {
  const version = `v${Date.now()}`;
  console.log(`Building... cache version: ${version}`);

  rmSync(DIST, { recursive: true, force: true });

  const result = await Bun.build({
    entrypoints: [join(ROOT, 'src/main.ts')],
    outdir: DIST,
    naming: 'app.js',
    target: 'browser',
    format: 'esm',
    minify: true,
    sourcemap: 'linked',
  });

  if (!result.success) {
    for (const log of result.logs) console.error(log);
    return false;
  }
  console.log('  Bundled: src/main.ts -> app.js');

  for (const item of STATIC) {
    const src = join(ROOT, item);
    if (!existsSync(src)) {
      console.warn(`  SKIP (not found): ${item}`);
      continue;
    }
    cpSync(src, join(DIST, item), { recursive: true });
    console.log(`  Copied: ${item}`);
  }

  // Stamp cache version into dist/sw.js
  const swPath = join(DIST, 'sw.js');
  const swContent = readFileSync(swPath, 'utf8').replace(
    /const CACHE_NAME = 'soccer-score-tracker-[^']*'/,
    `const CACHE_NAME = 'soccer-score-tracker-${version}'`,
  );
  writeFileSync(swPath, swContent);
  console.log('  Stamped cache version in sw.js');

  console.log('\nBuild complete -> dist/');
  return true;
}

if (process.argv.includes('--watch')) {
  await build();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const rebuild = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void build(), 50);
  };
  for (const path of ['src', ...STATIC]) {
    if (existsSync(join(ROOT, path))) watch(join(ROOT, path), { recursive: true }, rebuild);
  }
  console.log('Watching for changes...');
} else if (!(await build())) {
  process.exit(1);
}
