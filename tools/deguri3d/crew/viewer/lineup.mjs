// Render all ten independent rigs together using the same public runtime as the closet.
import {createRequire} from 'node:module';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const modules=resolve(existsSync('node_modules/esbuild')?'node_modules':'../../viewer/node_modules');
const {build}=createRequire(import.meta.url)(modules+'/esbuild');
const {chromium}=createRequire(import.meta.url)(modules+'/playwright');
const race=process.argv.includes('--run');
const frames=race?'../qa/sprint':'../qa/frames';
const pack=JSON.parse(readFileSync('../Closet.html','utf8').split('<script id="pack" type="application/json">')[1].split('</script>')[0]);
const code=await build({stdin:{resolveDir:process.cwd(),contents:`
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createCharacter} from './character.js';
import {makeMotion,CADENCE} from '../../race/motion.js';
window.setup=async ({pack,race})=>{
 const loader=new GLTFLoader();
 const load=s=>loader.parseAsync(Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer,'');
 const [hat,bow,...files]=await Promise.all([load(pack.hat),load(pack.bow),...pack.animals.map(a=>load(a.glb))]);
 const scene=new T.Scene(),cam=new T.OrthographicCamera(-3.36,3.36,1.47,-1.47,.01,20);
 const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
 renderer.setSize(1536,672);
 renderer.setClearColor(0xfaf9f6);
 cam.position.set(0,1.04,4);cam.lookAt(0,.50,0);
 const actors=files.map((file,i)=>{
    const a=createCharacter(file,pack.animals[i],{hat,bow});
    if(race)a.pose=makeMotion(a.model,a.spec.id,i);
    else a.action.play();
    scene.add(a.model);
    const pos=(i%5-2)*1.28;
    a.model.position.set(pos,i<5?.735:-.735,0);
    a.model.scale.setScalar([1.13,.99,1.04,1.14,1.11,1.0,1.07,.95,1.05,1.02][i]);
    const shadow=new T.Mesh(new T.CircleGeometry(.36,60),new T.MeshBasicMaterial({color:0x123523,transparent:true,opacity:.11,depthWrite:false}));
    shadow.rotation.x=-Math.PI/2;
    shadow.position.set(pos,a.model.position.y-.002,0);
    scene.add(shadow);
    return a;
 });
 window.frame=n=>{
  actors.forEach((a,i)=>{
   if(race){
     const cadence=CADENCE[a.spec.id];
     const cycles=n/60*Math.round(5*cadence)/cadence;
     a.model.rotation.y=1.14;
     a.pose('run',n/30,cycles,1,1);
     return;
   }
   const preset=Math.floor(n/32);
   if(n%32===0)a.setSkin(['base',a.spec.skin,'bloom','sprout','royal','gentleman'][preset]);
   a.model.rotation.y=.59+.49*Math.sin(n*Math.PI/32);
   a.mixer.setTime((n+i*7)/30);
  });
  renderer.render(scene,cam);
  return renderer.domElement.toDataURL('image/png').split(',')[1];
 };
};`},alias:{three:'three'},nodePaths:[modules],bundle:true,write:false,minify:true});
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage({offline:true});
 await page.addScriptTag({content:code.outputFiles[0].text});
 await page.evaluate(p=>window.setup(p),{pack,race});
 mkdirSync(frames,{recursive:true});
 for(let n=0;n<(race?60:192);n++){
    const data=await page.evaluate(n=>window.frame(n),n);
    writeFileSync(frames+'/'+String(n).padStart(3,'0')+'.png',Buffer.from(data,'base64'));
 }
}finally{await browser.close()}
