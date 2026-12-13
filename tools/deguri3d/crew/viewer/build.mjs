import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const modules = resolve(existsSync('node_modules/esbuild') ? 'node_modules' : '../../viewer/node_modules');
const { build } = createRequire(import.meta.url)(modules+'/esbuild');
const {animals} = JSON.parse(await readFile('../catalog.json','utf8'));
async function glb(file) {
  const bytes = await readFile('../'+file+'.glb');
  if(bytes.toString('ascii',0,4)!=='glTF' || bytes.readUInt32LE(8)!==bytes.length) throw Error(file);
  return bytes.toString('base64');
}
const pack = { animals:[], hat:await glb('gear/hat'), bow:await glb('gear/bow') };
for(const entry of animals) pack.animals.push({...entry, glb:await glb('models/'+entry.id)});
const [template,license,bundle] = await Promise.all([
  readFile('closet.html','utf8'), readFile(modules+'/three/LICENSE','utf8'),
  build({ entryPoints:['app.js'], alias:{three:'three'},nodePaths:[modules], bundle:true, write:false, target:'es2021', minify:true, legalComments:'inline' })
]);
const script = bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const json = JSON.stringify(pack).replace(/</g,'\\u003c');
await writeFile('../Closet.html', template.replace('<!-- PACK -->', () =>
  '<!--\n'+license+'\n-->\n<script id="pack" type="application/json">'+json+'</script>\n<script>'+script+'</script>'));
console.log('Closet.html', pack.animals.map(a=>a.id).join(', '));
