// Builds extension.js at the repository root, next to README.md and CHANGELOG.md. It is committed, so
// Roam Depot's developer mode can load the repository by URL (see README "Development").
import * as esbuild from 'esbuild';
import fs from 'node:fs';

await esbuild.build({
  bundle: true, minify: false, target: 'es2022', legalComments: 'none', logLevel: 'warning',
  entryPoints: ['src/index.ts'], format: 'esm', outfile: 'extension.js',
});
console.log('built extension.js', fs.statSync('extension.js').size, 'bytes');
