// Runtime for a single racer. Inputs are parsed GLTFLoader results, safe to reuse.
import {AnimationMixer,Box3,Vector3,MeshBasicMaterial,SRGBColorSpace,ClampToEdgeWrapping,Color} from 'three';
import {headwear} from './headwear.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';

// Share the original textures across outfits. Compare coat swatches in sRGB
// and replace before sunlight so the ink, eyes and blush keep their own color.
function surfaces(root,quality,light){
  const colors={value:Array.from({length:3},()=>new Vector3(-1,-1,-1))};
  const dyes={value:Array.from({length:3},()=>new Color())};
  function plain(m){
    if(m.map){m.map.anisotropy=quality;m.map.wrapT=ClampToEdgeWrapping;m.map.needsUpdate=true;}
    return new MeshBasicMaterial({color:m.color,map:m.map,side:m.side,vertexColors:m.vertexColors,
      transparent:m.transparent,opacity:m.opacity,alphaTest:m.alphaTest,depthWrite:m.depthWrite});
  }
  root.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const prepare=m=>{
      const mat=plain(m);
      if(!mesh.isSkinnedMesh||/_ink/i.test(mesh.name))return mat;
      mat.onBeforeCompile=shader=>{
        shader.uniforms.coatFrom=colors;
        shader.uniforms.coatTo=dyes;
        shader.fragmentShader='uniform vec3 coatFrom[3],coatTo[3];\n'+shader.fragmentShader.replace('#include <map_fragment>',`
          #include <map_fragment>
          vec3 swatch=sRGBTransferOETF(diffuseColor).rgb;
          for(int k=0;k<3;k++){
            if(all(lessThanEqual(abs(swatch-coatFrom[k]),vec3(3.5/255.0)))){
              diffuseColor.rgb=coatTo[k];
              break;
            }
          }
        `);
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
  ribbonpig: {sprout:[.026,.036,.93],bloom:[.025,.028,1],royal:[.018,.022,.97],hat:[.014,.023,1]},
  hedgehog:  {sprout:[.017,.025,1.07],bloom:[.023,.028,1.13],royal:[.016,.025,1.07],hat:[.020,.025,1.09]},
  raccoon:   {sprout:[.014,.032,.87],bloom:[.014,.022,.94]},
  hamster:   {sprout:[.011,.025,.9]}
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

export function createCharacter(file,spec,{hat,bow},quality=4,light) {
  const model=clone(file.scene);
  const recolor=surfaces(model,quality,light);
  model.updateMatrixWorld(true);
  const bodyBounds=new Box3().setFromObject(model,true);
  const fit=FIT[spec.id]||{};
  const top=mount(model,hat,'slot_hat',spec.hat,0,fit.hat);
  const neck=mount(model,bow,'slot_neck',spec.bow,spec.bowPitch);
  for(const piece of [top,neck]) surfaces(piece,quality);
  const extras=(spec.styles||[]).map(style=>({
    ...style,piece:mount(model,headwear(style.id,spec.id),'slot_hat',spec.hat,0,fit[style.id])
  }));
  const dressedBounds=new Box3().setFromObject(model,true);
  const mixer=new AnimationMixer(model);
  const action=mixer.clipAction(file.animations.find(a=>a.name==='Walk'));
  function setSkin(id='base',items={}) {
    const extra=extras.find(s=>s.id===id);
    if(!extra&&!['base','gentleman',spec.skin].includes(id)) throw Error('Unknown skin '+spec.id+'/'+id);
    top.visible=items.hat ?? (id==='gentleman');
    neck.visible=items.bow ?? (id==='gentleman');
    for(const style of extras)style.piece.visible=style===extra&&!top.visible;
    recolor(id===spec.skin?spec.palette:extra?.palette||[]);
  }
  setSkin();
  return {model,bodyBounds,dressedBounds,spec,mixer,action,setSkin};
}
