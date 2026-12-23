// Runtime for a single racer. Inputs are parsed GLTFLoader results, safe to reuse.
import {AnimationMixer,Box3,Vector3,Sphere,BufferGeometry,BufferAttribute,MeshBasicMaterial,SRGBColorSpace,ClampToEdgeWrapping,Color} from 'three';
import {headwear,XMAS} from './derby-headwear.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Share the original textures across outfits. Compare coat swatches in sRGB
// and replace before sunlight so the ink, eyes and blush keep their own color.
// veil = 이 동물이 보이는 정도(1 = 그대로, 0 = 안 보임): 반투명이 아니라 화면 점무늬(4×4)로 덜 그려 겹쳐 비치지 않는다. 처음부터 셰이더에 넣어 두어 경주 중에는 값만 바뀐다
const VEIL=`#include <clipping_planes_fragment>
          if(veil<1.){
            vec2 c=mod(floor(gl_FragCoord.xy),4.),h=floor(c/2.),l=c-2.*h;
            float b=4.*mod(2.*l.x+3.*l.y,4.)+mod(2.*h.x+3.*h.y,4.);
            if((b+.5)/16.>=veil)discard;
          }`;
// 합친 몸(bodyOf)은 무늬 그림이 여러 장이다: 정점마다 적힌 번호(pic.z — 0 은 그림 없음)로 골라 읽는다. 그림을 합치지 않아 원본과 똑같이 나온다.
// 개수는 가장 많은 종(고양이 10장)에 맞춰 모두 같은 셰이더 하나를 쓴다. 갈래 안에서 읽어서 기울기(dFdx·dFdy)는 밖에서 구해 넘긴다
const PICS=10;
const PIC=`#include <map_fragment>
          vec2 du=dFdx(vPic.xy),dv=dFdy(vPic.xy);int k=int(vPic.z+.5);
          ${Array.from({length:PICS},(_,k)=>`if(k==${k+1})diffuseColor*=textureGrad(pics[${k}],vPic.xy,du,dv);`).join('else ')}`;
function surfaces(root,quality,veil,light){
  const colors={value:Array.from({length:3},()=>new Vector3(-1,-1,-1))};
  const dyes={value:Array.from({length:3},()=>new Color())};
  const crisp=t=>{if(t.anisotropy!==quality||t.wrapT!==ClampToEdgeWrapping){t.anisotropy=quality;t.wrapT=ClampToEdgeWrapping;t.needsUpdate=true;}};
  function plain(m){
    if(m.map)crisp(m.map);
    return new MeshBasicMaterial({color:m.color,map:m.map,side:m.side,vertexColors:m.vertexColors,
      transparent:m.transparent,opacity:m.opacity,alphaTest:m.alphaTest,depthWrite:m.depthWrite});
  }
  root.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const prepare=m=>{
      const mat=plain(m);
      const cover=shader=>{
        shader.uniforms.veil=veil;
        shader.fragmentShader='uniform float veil;\n'+shader.fragmentShader.replace('#include <clipping_planes_fragment>',VEIL);
      };
      if(!mesh.isSkinnedMesh||/_ink/i.test(mesh.name)){mat.onBeforeCompile=cover;return mat;}
      const {pics,at}=mesh.geometry.userData;
      if(pics){pics.forEach(crisp);mat.userData={pics:Array.from({length:PICS},(_,k)=>pics[k]||null),at};}   // 그림 목록은 몸마다 따로 — 표정이 갈아 끼운다(derby-face.js). 남는 자리도 채운다(빈 그림) — 비우면 앞서 그린 칸을 가리킨다
      mat.onBeforeCompile=shader=>{
        cover(shader);
        shader.uniforms.coatFrom=colors;
        shader.uniforms.coatTo=dyes;
        shader.fragmentShader='uniform vec3 coatFrom[3],coatTo[3];\n'+shader.fragmentShader.replace('#include <color_fragment>',`
          #include <color_fragment>
          vec3 swatch=sRGBTransferOETF(diffuseColor).rgb;
          for(int k=0;k<3;k++){
            if(all(lessThanEqual(abs(swatch-coatFrom[k]),vec3(3.5/255.0)))){
              diffuseColor.rgb=coatTo[k];
              break;
            }
          }
        `);
        if(pics){
          shader.uniforms.pics={value:mat.userData.pics};
          shader.vertexShader='attribute vec3 pic;varying vec3 vPic;\n'+shader.vertexShader.replace('#include <color_vertex>','#include <color_vertex>\nvPic=pic;');
          shader.fragmentShader=`uniform sampler2D pics[${PICS}];varying vec3 vPic;\n`+shader.fragmentShader.replace('#include <map_fragment>',PIC);
        }
        if(light)light(shader);
      };
      return mat;
    };
    mesh.material=Array.isArray(mesh.material)?mesh.material.map(prepare):prepare(mesh.material);
  });
  return palette=>{
    colors.value.forEach((v,i)=>{
      v.setScalar(-1);
      if(!palette[i])return;
      const [src,dst]=palette[i];
      const rgb=new Color(src).convertLinearToSRGB();
      v.set(rgb.r,rgb.g,rgb.b);
      dyes.value[i].set(dst);
    });
  };
}

// Height, forward shift and size in neutral model space. Keep the brim
// anchored against the fur while lifting leaves and petals clear of ears.
const FIT = {
  cat:       {sprout:[.006,.033,.82],bloom:[.012,.018,.91],royal:[.015,.025,.94]},
  rabbit:    {sprout:[.004,.016,1.14],bloom:[.015,.013,1.13],royal:[.013,.014,1.07],hat:[.009,.009,1.07]},
  ribbonpig: {sprout:[.026,.036,.93],bloom:[.025,.028,1],royal:[.018,.022,.97],hat:[.014,.023,1],xmas:[-.02,.01,1.4]},
  hedgehog:  {sprout:[.017,.025,1.07],bloom:[.023,.028,1.13],royal:[.016,.025,1.07],hat:[.020,.025,1.09]},
  raccoon:   {sprout:[.014,.032,.87],bloom:[.014,.022,.94]},
  hamster:   {sprout:[.011,.025,.9]},
  penguin:   {xmas:[-.035,.01,1.4]}
};

// Attach before starting Walk so an asset's axes match the neutral model.
export function mount(model,source,boneName,scale=1,pitch=0,[up,forward,size]=[0,0,1]) {
  const gear=source.scene.clone();
  const bone=model.getObjectByName(boneName);
  if(!bone) throw Error('Missing joint '+boneName);
  gear.position.copy(bone.getWorldPosition(new Vector3()));
  gear.position.y+=up;
  gear.position.z+=forward;
  gear.rotation.x=pitch;
  gear.scale.setScalar(scale*size);
  gear.updateMatrixWorld(true);
  bone.attach(gear);
  return gear;
}

// 부품 여럿을 한 메시로(그리기 한 번): 색은 정점 색(실수라 반올림 없음), 무늬는 pic = [u, v, 그림 번호]. 외곽선(…_ink)은 다 같은 색이라 재질 색 그대로.
// 부품마다 [첫 정점, 수]를 남긴다(parts) — 발·바닥을 재는 곳(derby-motion.js)은 부품을 갈라 본다. at = 부품 이름 → 그림 차례
function weld(parts,name){
  const [mesh,...rest]=parts,ink=/_ink$/.test(name),pics=[],at={},from=[];
  let n=0;
  const geo=mergeGeometries(parts.map(({name:id,geometry:g,material:m})=>{
    const one=new BufferGeometry().setIndex(g.index),{position,uv}=g.attributes,c=position.count;
    from.push([n,c]);n+=c;
    for(const k of ['position','skinIndex','skinWeight'])one.setAttribute(k,g.attributes[k]);
    if(ink)return one;
    if(m.map)at[id]=pics.push(m.map)-1;
    const tint=new Float32Array(c*3),pic=new Float32Array(c*3);
    for(let i=0;i<c;i++){m.color.toArray(tint,i*3);if(m.map)pic.set([uv.getX(i),uv.getY(i),pics.length],i*3);}
    one.setAttribute('color',new BufferAttribute(tint,3));one.setAttribute('pic',new BufferAttribute(pic,3));
    return one;
  }));
  geo.userData=ink?{parts:from}:{parts:from,pics,at};
  mesh.name=name;mesh.geometry=geo;
  if(!ink)mesh.material=new MeshBasicMaterial({vertexColors:true});
  for(const p of rest)p.removeFromParent();
}
// 종마다 한 번 만들어 같은 종끼리 나눠 쓰는 몸(늘 처음 자세 — 장식 자리와 몸 크기도 여기서 잰다): 살 하나(Skin) + 외곽선 하나(Skin_ink). 햄스터 눈만 따로 둔다(표정을 지을 때 감춘다).
// 모자·리본·머리 장식은 떼어 두었다가 입을 때만 뼈에 붙인다(안 보여도 뼈에 달려 있으면 장면마다 행렬을 계산한다)
const bodies=new WeakMap();
function bodyOf(file,spec,hat,bow){
  if(bodies.has(file))return bodies.get(file);
  const model=clone(file.scene),skin=[],ink=[];
  model.traverse(o=>{
    if(!o.isSkinnedMesh)return;
    o.boundingSphere=new Sphere(new Vector3(),Infinity);   // 화면 밖 판정은 안 쓴다(derby-3d-crowd.js cullBodies) — 비워 두면 처음 그릴 때 정점마다 뼈를 곱해 잰다
    if(!/^eye/.test(o.name))(/_ink$/.test(o.name)?ink:skin).push(o);
  });
  weld(skin,'Skin');weld(ink,'Skin_ink');
  model.updateMatrixWorld(true);
  const bodyBounds=new Box3().setFromObject(model,true),fit=FIT[spec.id]||{},gear={
    hat:mount(model,hat,'slot_hat',spec.hat,0,fit.hat),
    bow:mount(model,bow,'slot_neck',spec.bow,spec.bowPitch)
  };
  for(const {id} of spec.styles||[])gear[id]=mount(model,headwear(id,spec.id),'slot_hat',spec.hat,0,fit[id]);
  const body={model,bodyBounds,gear,dressedBounds:new Box3().setFromObject(model,true)};
  if(XMAS[spec.id]){   // 크리스마스 차림 — 평소 키(dressedBounds)에는 안 들어가게 따로 잰다
    gear.xmas=mount(model,headwear(XMAS[spec.id],spec.id),'slot_hat',spec.hat,0,fit.xmas);
    body.xmasTop=new Box3().setFromObject(gear.xmas,true).max.y;
  }
  for(const id in gear)gear[id].removeFromParent();
  bodies.set(file,body);
  return body;
}

// 몸을 치울 때: 몸마다 따로 만든 것(뼈 그림, 햄스터 달리기 눈썹)만 버린다 — 나머지는 같은 종끼리 나눠 쓴다. 안 버리면 판마다 쌓인다
export function freeBody(model){model.traverse(o=>{if(o.isSkinnedMesh)o.skeleton.dispose();else if(o.parent?.name==='SprintBrows')o.geometry.dispose();});}

export function createCharacter(file,spec,{hat,bow},quality=4,light) {
  const {model:body,bodyBounds,dressedBounds,gear,xmasTop}=bodyOf(file,spec,hat,bow);
  const model=clone(body),worn={},styles=spec.styles||[];
  let bones=null;
  model.traverse(o=>{if(o.isSkinnedMesh)o.skeleton=bones||(bones=o.skeleton);});   // 뼈대 하나를 모든 메시가 같이 쓴다(clone 은 메시마다 하나씩 만든다)
  const veil={value:1},recolor=surfaces(model,quality,veil,light);
  function wear(id,on){
    if(on&&!worn[id]){worn[id]=gear[id].clone();if(id==='hat'||id==='bow'||id==='xmas')surfaces(worn[id],quality,veil);}
    if(on)model.getObjectByName(id==='bow'?'slot_neck':'slot_hat').add(worn[id]);
    else worn[id]?.removeFromParent();
  }
  const mixer=new AnimationMixer(model);
  const action=mixer.clipAction(file.animations.find(a=>a.name==='Walk'));
  function setSkin(id='base',items={}) {
    const extra=styles.find(s=>s.id===id),top=items.hat ?? (id==='gentleman');
    if(!extra&&!['base','gentleman',spec.skin,gear.xmas&&'xmas'].includes(id)) throw Error('Unknown skin '+spec.id+'/'+id);
    wear('hat',top);
    wear('bow',items.bow ?? (id==='gentleman'));
    if(gear.xmas)wear('xmas',id==='xmas');
    for(const style of styles)wear(style.id,style===extra&&!top);
    recolor(id===spec.skin?spec.palette:extra?.palette||[]);
  }
  setSkin();
  return {model,bodyBounds,dressedBounds,xmasTop,spec,mixer,action,setSkin,veil};
}
