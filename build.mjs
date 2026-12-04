// Builds extension.js at the repository root, next to README.md and CHANGELOG.md. It is committed, so
// Roam Depot's developer mode can load the repository by URL (see README "Development").
// The decoder worker (src/worker.ts: libheif for HEIC, UTIF for TIFF) is built first and goes into
// extension.js as a string, which decode.ts starts as a worker only when a HEIC or TIFF file is drawn.
import * as esbuild from 'esbuild';
import fs from 'node:fs';

const worker = await esbuild.build({
  bundle: true, minify: false, target: 'es2022', legalComments: 'inline', logLevel: 'warning', write: false,
  entryPoints: ['src/worker.ts'], format: 'iife', platform: 'browser',
  // UTIF only inflates (Deflate-compressed TIFFs): pako's inflate half is enough
  alias: { pako: 'pako/dist/pako_inflate.js' },
});
const workerCode = worker.outputFiles[0].text;

await esbuild.build({
  bundle: true, minify: false, target: 'es2022', legalComments: 'none', logLevel: 'warning',
  entryPoints: ['src/index.ts'], format: 'esm', outfile: 'extension.js',
  plugins: [{
    name: 'decode-worker',
    setup(b) {
      b.onResolve({ filter: /^decode-worker$/ }, () => ({ path: 'decode-worker', namespace: 'decode-worker' }));
      b.onLoad({ filter: /.*/, namespace: 'decode-worker' }, () => ({ contents: workerCode, loader: 'text' }));
    },
  }],
});
console.log('built extension.js', fs.statSync('extension.js').size, 'bytes, of which the decoder worker', workerCode.length);
