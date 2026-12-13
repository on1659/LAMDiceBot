import {makeMotion} from '../../race/motion.js';
import {createCharacter} from './character.js';
import {WebGLRenderer,OrthographicCamera,Scene,Vector3,Mesh,MeshBasicMaterial,CircleGeometry,SRGBColorSpace,NoToneMapping,MathUtils} from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

const $ = id=>document.getElementById(id);
const canvas = document.querySelector('#stage canvas');
const zoom = $('zoom'), output = document.querySelector('output');
const presets = [...document.querySelectorAll('[data-angle]')];
const RAD=Math.PI/180, START=27, ELEVATION=7, DISTANCE=4, STEP=5, THUMB=240;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const loader = new GLTFLoader();
function load(data) {
  return loader.parseAsync(Uint8Array.from(atob(data), c=>c.charCodeAt(0)).buffer,'');
}
function tile(id,label,image,click) {
  const button=document.createElement('button');
  button.id=id;
  button.append(image,label);
  button.onclick=click;
  return button;
}
const press=(button,value)=>button.setAttribute('aria-pressed',String(value));

async function start(){
  const pack=JSON.parse($('pack').textContent);
  $('pack').remove();
  const renderer=new WebGLRenderer({canvas,alpha:true,antialias:true});
  renderer.outputColorSpace=SRGBColorSpace;
  renderer.toneMapping=NoToneMapping;
  const quality=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const scene=new Scene(), camera=new OrthographicCamera(-1,1,1,-1,.01,20);
  const shadow=new Mesh(new CircleGeometry(1,96),new MeshBasicMaterial({color:0x193d35,transparent:true,opacity:.1,depthWrite:false}));
  shadow.rotation.x=-Math.PI/2;
  const [hat,bow,...files]=await Promise.all([load(pack.hat),load(pack.bow),...pack.animals.map(a=>load(a.glb))]);
  function thumbnail(model,bounds,angle){
    const target=document.createElement('canvas');
    target.width=target.height=THUMB;
    target.setAttribute('aria-hidden','true');
    const center=bounds.getCenter(new Vector3());
    const size=bounds.getSize(new Vector3());
    const half=Math.max(size.x,size.y,size.z)*.57;
    const lens=new OrthographicCamera(-half,half,half,-half,.01,20);
    lens.position.setFromSphericalCoords(DISTANCE,84*RAD,-angle*RAD).add(center);
    lens.lookAt(center);
    renderer.render(model,lens);
    target.getContext('2d').drawImage(canvas,0,0);
    return target;
  }
  renderer.setSize(THUMB,THUMB,false);
  const animals=files.map((file,index)=>{
    const spec=pack.animals[index];
    const character=createCharacter(file,spec,{hat,bow},quality);
    const {model,bodyBounds,dressedBounds,setSkin}=character;
    const rest=[];
    model.traverse(o=>{if(o.isBone)rest.push([o,o.position.clone(),o.quaternion.clone(),o.scale.clone()])});
    character.resetPose=()=>{
      character.action.stop();
      const brows=model.getObjectByName('SprintBrows');
      if(brows)brows.visible=false;
      for(const [o,pos,rot,scale] of rest){o.position.copy(pos);o.quaternion.copy(rot);o.scale.copy(scale)}
    };
    character.racePose=makeMotion(model,spec.id);
    Object.assign(character,{skin:'base',hat:false,bow:false});
    const styles=[
      {id:'base',name:'기본'}, {id:'gentleman',name:'신사'},
      {id:'alt',name:spec.skinName}, ...spec.styles
    ];
    character.tiles=styles.map(({id,name})=>{
      const skin=id==='alt'?spec.skin:id;
      const formal=id==='gentleman';
      const dressed=formal||spec.styles.some(style=>style.id===id);
      setSkin(skin);
      return tile(id,name,thumbnail(model,dressed?dressedBounds:bodyBounds,24),()=>{
        character.skin=formal?'base':skin;
        character.hat=character.bow=formal;
        outfit();
      });
    });
    setSkin();
    character.button=tile(spec.id,spec.name,thumbnail(model,bodyBounds,0),()=>select(character));
    $('animals').append(character.button);
    return character;
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,2.5));
  scene.add(shadow);
  const controls = new OrbitControls(camera,canvas);
  controls.enablePan=false;
  controls.minZoom=zoom.min/100;
  controls.maxZoom=zoom.max/100;
  controls.minPolarAngle=RAD;
  controls.maxPolarAngle=Math.PI-RAD;
  const center=new Vector3(),size=new Vector3();
  let mode='walk',elapsed=0;
  let current, state=reduced.matches?'stand':'play',frame,last;
  function select(character){
    if(current){current.resetPose();scene.remove(current.model)}
    walk.textContent=character.spec.id==='pufferfish'?'유영':'걷기';
    run.textContent=character.spec.id==='pufferfish'?'질주':'달리기';
    current=character;
    scene.add(current.model);
    canvas.setAttribute('aria-label',current.spec.name+' 3D 모형');
    $('styles').replaceChildren(...current.tiles);
    for(const a of animals)press(a.button,a===current);
    outfit();
    pose(state);
  }
  function outfit(){
    const c=current;
    c.setSkin(c.skin,{hat:c.hat,bow:c.bow});
    press($('hat'),c.hat);
    press($('bow'),c.bow);
    const selected=c.skin==='base'&&c.hat&&c.bow?'gentleman':c.skin===c.spec.skin?'alt':c.skin;
    for(const button of c.tiles)press(button,button.id===selected);
    const dressed=c.hat||c.spec.styles.some(style=>style.id===c.skin);
    const bounds=dressed?c.dressedBounds:c.bodyBounds;
    camera.position.sub(center);
    bounds.getCenter(center);
    bounds.getSize(size);
    camera.position.add(center);
    controls.target.copy(center);
    controls.update();
    shadow.position.set(center.x,-.002,center.z);
    shadow.scale.setScalar(size.x*.46);
    resize();
  }
  for(const item of ['hat','bow'])$(item).onclick=()=>{current[item]=!current[item];outfit()};
  function draw() {
    const azimuth = Math.abs(controls.getAzimuthalAngle() / RAD);
    for (const button of presets) {
      const selected = Math.abs(azimuth - Number(button.dataset.angle)) < 5 &&
        Math.abs(controls.getPolarAngle() / RAD - 90) < 10;
      button.setAttribute('aria-pressed', String(selected));
    }
    zoom.value = Math.round(camera.zoom * 100);
    output.value = zoom.value + '%';
    zoom.setAttribute('aria-valuetext', output.value);
    renderer.render(scene, camera);
  }

  function resize() {
    const {clientWidth:w, clientHeight:h} = canvas;
    if (!w || !h) return;
    const margin=mode==='run'&&state!=='stand'?1.53:1.32;
    const scale = margin*Math.max(size.y/h, Math.max(size.x,size.z,size.y*.88)/w);
    renderer.setSize(w, h, false);
    camera.left = -(camera.right = w * scale / 2);
    camera.bottom = -(camera.top = h * scale / 2);
    camera.updateProjectionMatrix();
    draw();
  }

  function view(angle, elevation=0) {
    // A +Z-facing character points to screen right from the -X side.
    camera.position.setFromSphericalCoords(DISTANCE, (90-elevation)*RAD, -angle*RAD).add(center);
    controls.update();
  }
  function magnify(value) {
    camera.zoom = MathUtils.clamp(value, controls.minZoom, controls.maxZoom);
    camera.updateProjectionMatrix();
    draw();
  }
  function reset() {
    view(START, ELEVATION);
    magnify(1);
  }
  view(START, ELEVATION);
  new ResizeObserver(resize).observe(canvas);
  controls.addEventListener('change', draw);
  document.querySelector('#reset').onclick = reset;
  for (const button of presets) button.onclick = () => view(+button.dataset.angle);
  zoom.oninput = () => magnify(+zoom.value / 100);
  canvas.addEventListener('keydown', event => {
    const a = -controls.getAzimuthalAngle() / RAD;
    const b = 90 - controls.getPolarAngle() / RAD;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    switch(event.key) {
      case 'ArrowLeft': view(a - STEP, b); break;
      case 'ArrowRight': view(a + STEP, b); break;
      case 'ArrowUp': view(a, Math.min(89,b + STEP)); break;
      case 'ArrowDown': view(a, Math.max(-89,b - STEP)); break;
      case '=': case '+': magnify(camera.zoom + .1); break;
      case '-': magnify(camera.zoom - .1); break;
      case 'Home': reset(); break;
      default: return;
    }
    event.preventDefault();
  });
  const play=$("play"), stand=$("stand"), walk=$("walk"),run=$("run");
  function animate(now) {
    const dt=Math.min((now-last)/1000,.1);
    elapsed+=dt;
    if(mode==='run')current.racePose('run',elapsed,elapsed*2.8,1,1);
    else current.mixer.update(dt);
    last = now;
    renderer.render(scene, camera);
    frame = requestAnimationFrame(animate);
  }
  function pose(next) {
    cancelAnimationFrame(frame);
    state = next;
    if (state === 'stand') {
      current.resetPose();
    } else if (state === 'play') {
      if(mode==='walk')current.action.play();
      last = performance.now();
      frame = requestAnimationFrame(animate);
    }
    // Pausing keeps the current transform. Stopping restores the GLB rest pose.
    const running = state === 'play';
    stand.setAttribute('aria-pressed', String(state === 'stand'));
    press(walk,mode==='walk'&&state!=='stand');
    press(run,mode==='run'&&state!=='stand');
    play.setAttribute('aria-label', running ? '일시 정지' : '동작 재생');
    play.title = play.getAttribute('aria-label') + ' (스페이스)';
    play.dataset.running = String(running);
    resize();
  }
  stand.onclick = () => pose('stand');
  for(const button of [walk,run])button.onclick=()=>{
    current.resetPose();
    mode=button.id;
    elapsed=0;
    pose('play');
  };
  play.onclick = () => pose(state === 'play' ? 'pause' : 'play');
  document.addEventListener('keydown', e => {
    if (e.code !== 'Space' || e.altKey || e.ctrlKey || e.metaKey || e.target.closest('button, input')) return;
    e.preventDefault();
    if (!e.repeat) play.click();
  });
  reduced.addEventListener('change', () => {
    if (reduced.matches && state === 'play') pose('pause');
  });
  select(animals.find(a=>a.spec.id==='hamster')||animals[0]);
  $("motion").hidden=false;
  $('status').hidden=true;
}
start().catch(err=>{
  console.error(err);
  $('status').textContent='옷장을 열 수 없어요. WebGL 2 지원 여부를 확인해 주세요.';
});
