import {build} from 'esbuild';
import {mkdirSync, writeFileSync} from 'node:fs';
const result = await build({entryPoints:['app.mjs'], bundle:true, outfile:'dist/app.js', platform:'browser',
  target:'es2022', format:'esm', minify:true, legalComments:'inline', metafile:true});
const packages = new Set();
for (const [file, info] of Object.entries(result.metafile.outputs['dist/app.js'].inputs)) {
  if (!info.bytesInOutput || !file.startsWith('node_modules/')) continue;
  const bits = file.split('/').slice(1);
  packages.add(bits.slice(0, bits[0].startsWith('@') ? 2 : 1).join('/'));
}
mkdirSync('dist', {recursive:true});
writeFileSync('dist/packages.json', JSON.stringify([...packages].sort()));
console.log('Bundled libraries:', [...packages].sort().join(', '));
