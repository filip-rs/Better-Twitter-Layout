// Bundles the extension into dist/. Usage: node build.mjs [--watch]
import * as esbuild from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const watch = process.argv.includes('--watch');
const outdir = 'dist';

const statics = [
  ['src/manifest.json', 'manifest.json'],
  ['src/icon.svg', 'icon.svg'],
  ['src/options/options.html', 'options.html'],
];

async function copyStatics() {
  await mkdir(outdir, { recursive: true });
  await Promise.all(statics.map(([from, to]) => cp(from, `${outdir}/${to}`)));
  // layout.css (top window) + embed.css (inline thread frames) → one injected stylesheet.
  const css = await Promise.all(['src/content/layout.css', 'src/content/embed/embed.css'].map((f) => readFile(f, 'utf8')));
  await writeFile(`${outdir}/layout.css`, css.join('\n'));
}

/** Re-copies static files whenever esbuild finishes a (re)build. */
const staticsPlugin = {
  name: 'statics',
  setup(build) {
    build.onEnd(async (result) => {
      if (result.errors.length === 0) await copyStatics();
      console.log(`[build] ${new Date().toLocaleTimeString()} ${result.errors.length ? 'failed' : 'ok'}`);
    });
  },
};

const options = {
  entryPoints: {
    background: 'src/background.ts',
    'main-world': 'src/main-world/intercept.ts',
    content: 'src/content/index.tsx',
    options: 'src/options/options.ts',
  },
  outdir,
  bundle: true,
  format: 'iife',
  target: 'firefox128',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  loader: { '.css': 'text' },
  sourcemap: watch ? 'inline' : false,
  minify: false,
  logLevel: 'warning',
  plugins: [staticsPlugin],
};

await rm(outdir, { recursive: true, force: true });
if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  console.log('[build] watching…');
} else {
  await esbuild.build(options);
}
