import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
import {readFileSync as read, writeFileSync as write, mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const {version}=JSON.parse(read('package.json','utf8'));
const html=read('widget/index.html','utf8'), styles=read('widget/studio.css','utf8');
if(!html.includes('download="bitpont.js"')||!html.includes('Bitpont '+version+'<'))
  throw Error('Widget download or version mismatch.');
mkdirSync('dist',{recursive:true});
await build({
  entryPoints:{bitpont:'widget/component.mjs',studio:'widget/studio.mjs'},
  outdir:'dist', loader:{'.png':'dataurl','.css':'text'}, format:'iife', bundle:true,
  target:['es2022'], minify:true, legalComments:'none', charset:'utf8',
  banner:{js:'/*!\n'+read('LICENSE','utf8').trimEnd().replaceAll('*/','* /')+'\n*/'}
});
write('dist/studio.html',html);
write('dist/studio.css',styles);

// Keep the partner release archive outside the browser assets.
execFileSync('python3',['-I','-B','partner_zip.py'],{stdio:'inherit'});
const names=['bitpont.js','studio.html','studio.css','studio.js'];
write('PUBLIC.sha256',names.map(n=>createHash('sha256').update(read('dist/'+n)).digest('hex')+'  dist/'+n+'\n').join(''));

if (process.argv.includes('--preview')) {
  const samples=JSON.parse(read('tests/recorded.json','utf8'));
  // Display the result obtained locally with the fee patch. Keep old records intact for tests.
  samples['swap-base-usdc-weth']=JSON.parse(read('tests/preview-40bps.json','utf8'));
  const recorded=JSON.stringify(samples).replaceAll('<','\\u003c');
  const js=['globalThis.BITPONT_RECORDED='+recorded,read('dist/bitpont.js','utf8'),read('dist/studio.js','utf8')].join('\n;\n');
  const tags=/<link rel="stylesheet" href="\.\/studio\.css">\s*<script defer src="\.\/bitpont\.js"><\/script>\s*<script defer src="\.\/studio\.js"><\/script>/;
  if (!tags.test(html) || !html.includes('</body>')) throw Error('Cannot inline the studio assets.');
  const demo=html.replace(tags,()=>'<style>'+styles+'</style>')
    .replace('</body>',()=>'<script>'+js.replace(/<\/script/gi,'<\\/script')+'</script></body>');
  write('Bitpont-Widget-Studio-'+version+'.html',demo);
}
