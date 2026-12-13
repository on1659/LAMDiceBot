import * as T from 'three';
import {smooth,clamp,FIRST} from './course.js';
import {CADENCE,STRIDE} from './motion.js';
import {drawMotif} from './motifs.js';
const TAU=2*Math.PI;
const noise=i=>{const n=Math.sin(i*164.819+21.37)*18312.3;return n-Math.floor(n)};
const windows=[[.20,1.15,2.15],[5.9,11.5,1.52],[14.9,17.1,1.48]];

// Each path is immutable. Trigger at the strongest gain in speed in each sector.
function schedule({distance:d}){
 return windows.map(([min,max])=>{
   let peak=min,best=-Infinity;
   for(let s=min;s<=max;s+=.05){
     const gain=d(s+.45)-2*d(s)+d(s-.45);
     if(gain>best){best=gain;peak=s}
   }
   return peak-.12;
 });
}

function hamster(group){
 const trailCount=9, sparkCount=18;
 const flare=new T.Mesh(new T.RingGeometry(.94,1,48),
   new T.MeshBasicMaterial({color:0xfff8ae,transparent:true,depthWrite:false,side:T.DoubleSide}));
 group.add(flare);
 // A hot ivory core with a tangerine edge, transparent at the trailing tip.
 const tex=document.createElement('canvas');
 tex.width=256;tex.height=64;
 const ctx=tex.getContext('2d');
 for(const [width,colour] of [[31,'#ff72163a'],[21,'#ff821bb0'],[14,'#ffcb36'],[7,'#fffbd6']]){
   ctx.fillStyle=colour;ctx.beginPath();ctx.moveTo(0,32);
   ctx.quadraticCurveTo(245,32-width*1.7,255,32);
   ctx.quadraticCurveTo(245,32+width*1.7,0,32);ctx.fill();
 }
 const texture=new T.CanvasTexture(tex);texture.colorSpace=T.SRGBColorSpace;
 const lines=new T.InstancedMesh(new T.PlaneGeometry(1,1),
   new T.MeshBasicMaterial({map:texture,transparent:true,side:T.DoubleSide,depthWrite:false}),trailCount);
 lines.frustumCulled=false;
 group.add(lines);
 const star=new T.Shape();
 for(let i=0;i<8;i++){
   const angle=i*TAU/8,r=i%2?.28:1;
   const x=r*Math.cos(angle),y=r*Math.sin(angle);
   if(i)star.lineTo(x,y);else star.moveTo(x,y);
 }
 const sparks=new T.InstancedMesh(new T.ShapeGeometry(star),
   new T.MeshBasicMaterial({transparent:true,side:T.DoubleSide,depthWrite:false}),sparkCount);
 sparks.frustumCulled=false;
 group.add(sparks);
 const transform=new T.Object3D(),tint=new T.Color();
 for(let i=0;i<sparkCount;i++)sparks.setColorAt(i,tint.setHex([0xffec59,0xff9630,0xfffddd][i%3]));
 return (runner,elapsed,power)=>{
   const pop=clamp(elapsed/.32);
   flare.visible=pop<1;
   flare.scale.setScalar(.32+.47*pop);
   flare.position.set(0,.47,-.22-pop*1.35);
   flare.material.opacity=.88*(1-pop)*power;
   lines.material.opacity=.94*power;
   for(let i=0;i<trailCount;i++){
     const angle=i*TAU/trailCount;
     const length=(1.1+noise(i+83)*1.12+.18*Math.sin(25*elapsed+i))*power;
     transform.position.set(.39*Math.cos(angle),.49+.36*Math.sin(angle),-.1-length*.5);
     transform.rotation.set(angle,-Math.PI/2,0,'YXZ');
     transform.scale.set(length,.09+.12*noise(i+8),1);
     transform.updateMatrix();lines.setMatrixAt(i,transform.matrix);
   }
   lines.instanceMatrix.needsUpdate=true;
   sparks.material.opacity=power;
   for(let i=0;i<sparkCount;i++){
     const f=(elapsed*(1.7+noise(i)) + noise(i+43))%1;
     const side=i%2?1:-1;
     const size=(.045+.067*noise(24+i))*Math.sin(Math.PI*f);
     transform.position.set(side*(.28+f*.38),.14+noise(3+i)*.63+.35*Math.sin(f*Math.PI),-.16-f*2.28*power);
     transform.rotation.set(0,side*.75,side*(f*1.9+i));
     transform.scale.set(size,size*1.38,1);
     transform.updateMatrix();sparks.setMatrixAt(i,transform.matrix);
   }
   sparks.instanceMatrix.needsUpdate=true;
 };
}

// Height, trail colour, streams, motes and their diameter in track units.
const styles={
 turtle:    [.30,0x19be60,3,8,.216],
 penguin:   [.44,0x29baff,3,10,.205],
 cat:       [.35,0x9252ff,3,6,.215],
 panda:     [.46,0x52ad36,3,11,.237],
 ribbonpig: [.38,0xff4682,2,9,.208],
 rabbit:    [.35,0xff85bd,3,10,.184],
 raccoon:   [.36,0xff9421,3,8,.195],
 hedgehog:  [.39,0xff5a1b,8,12,.19],
 pufferfish:[.42,0x00c9d9,3,13,.22]
};
const segments=24;

// Expand the centre lines in camera space. A single draw contains the
// bright cores, coloured edges and translucent outer glow of all strands.
function ribbons(group,count,color){
 const geo=new T.BufferGeometry(),indices=[];
 const pos=new T.BufferAttribute(new Float32Array(count*(segments+1)*6),3);
 const uv=new T.BufferAttribute(new Float32Array(pos.count*2),2);
 for(let i=0;i<pos.count;i+=2){
   const j=i/2%(segments+1);
   if(j)indices.push(i-2,i-1,i,i,i-1,i+1);
 }
 geo.setAttribute('position',pos);geo.setAttribute('uv',uv);geo.setIndex(indices);
 const mat=new T.ShaderMaterial({
   transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
   uniforms:{ink:{value:new T.Color(color)},strength:{value:0}},
   vertexShader:`
    varying float edge;
    void main(){
      vec4 v=modelViewMatrix*vec4(position,1.);
      vec2 axis=modelViewMatrix[2].xy;
      vec2 normal=vec2(-axis.y,axis.x)/max(.15,length(axis));
      v.xy+=normal*uv.x*uv.y;
      edge=uv.x;
      gl_Position=projectionMatrix*v;
    }`,
   fragmentShader:`
    uniform vec3 ink;
    uniform float strength;
    varying float edge;
    void main(){
      float r=abs(edge);
      vec3 line=mix(vec3(1.,.99,.86),ink,smoothstep(.08,.36,r));
      float glow=.76*(1.-smoothstep(.38,.52,r))+.24*(1.-smoothstep(.48,1.,r));
      gl_FragColor=vec4(line,glow*strength);
      #include <colorspace_fragment>
    }`
 });
 const mesh=new T.Mesh(geo,mat);
 mesh.frustumCulled=false;
 group.add(mesh);
 return {
   point(i,x,y,z,width){
     const k=i*2;
     pos.setXYZ(k,x,y,z);pos.setXYZ(k+1,x,y,z);
     uv.setXY(k,-1,width);uv.setXY(k+1,1,width);
   },
   finish(power){pos.needsUpdate=uv.needsUpdate=true;mat.uniforms.strength.value=power}
 };
}

function motes(group,id,count){
 const tile=document.createElement('canvas');
 tile.width=tile.height=128;
 drawMotif(tile.getContext('2d'),id);
 const map=new T.CanvasTexture(tile);map.colorSpace=T.SRGBColorSpace;
 const mat=new T.ShaderMaterial({
   transparent:true,depthWrite:false,
   uniforms:{icon:{value:map},strength:{value:0}},
   vertexShader:`
     varying vec2 st;
     void main(){
       vec4 v=modelViewMatrix*instanceMatrix[3];
       v.xy+=mat2(instanceMatrix)*position.xy;
       gl_Position=projectionMatrix*v;
       st=uv;
     }`,
   fragmentShader:`
     varying vec2 st;
     uniform sampler2D icon;
     uniform float strength;
     void main(){
       gl_FragColor=texture2D(icon,st);
       gl_FragColor.a*=strength;
       #include <colorspace_fragment>
     }`
 });
 const mesh=new T.InstancedMesh(new T.PlaneGeometry(1,1),mat,count);
 mesh.frustumCulled=false;mesh.renderOrder=1;
 group.add(mesh);
 const matrix=new T.Matrix4();
 return {
   stamp(i,x,y,z,size,angle,aspect){
     const c=size*Math.cos(angle),s=size*Math.sin(angle);
     matrix.set(c*aspect,-s,0,x,s*aspect,c,0,y,0,0,1,z,0,0,0,1);
     mesh.setMatrixAt(i,matrix);
   },
   finish(power){mesh.instanceMatrix.needsUpdate=true;mat.uniforms.strength.value=power}
 };
}

function species(group,id){
 const [height,color,count,n,size]=styles[id];
 const trails=ribbons(group,count,color),icons=motes(group,id,n);
 const flash=new T.Mesh(new T.RingGeometry(.87,1,id==='turtle'?6:40),
   new T.MeshBasicMaterial({color,transparent:true,depthWrite:false,side:T.DoubleSide}));
 group.add(flash);
 return (runner,t,power)=>{
   const phase=TAU*runner.distance*STRIDE*CADENCE[id]+runner.i*2.39996;
   const pop=clamp(t/.36);
   flash.visible=pop<1;
   flash.position.set(0,height,-.22-pop*1.2);
   flash.scale.setScalar(.25+.49*pop);
   flash.material.opacity=power*(1-pop);
   for(let i=0;i<count;i++){
     const side=i%2?1:-1;
     const length=power*(1.45+.52*noise(i+24)+.09*Math.sin(phase+i));
     for(let j=0;j<=segments;j++){
       const u=j/segments,d=u*length;
       let x=side*.26,y=height,z=-.24-d,width=.076;
       const wave=phase-u*6;
       switch(id){
         case 'turtle': // Shell rails follow each side of the low, wide shell.
           x=(i-1)*(.39+.12*u);
           y=i===1?.46-.36*u:.105+.035*Math.cos(wave*2);
           width=i===1?.075:.12;break;
         case 'penguin': // Two skate marks carve outward under the ice spray.
           x=i===2?.09*Math.sin(wave):side*(.17+.35*u);
           y=i===2?.23+.49*u*u:.045+.06*u;
           width=i===2?.062:.115;break;
         case 'cat': // Angular forks, with the arc of a pounce.
           x=(i-1)*.28;
           y=.16+.18*i+.09*Math.cos(wave*2)+.11*(j%4===2?1:j%4===0?-1:0);
           z-=.11*i;width=.065;break;
         case 'panda': // Broad bamboo-green crescents lift off from the feet.
           x=(i-1)*(.32+.11*Math.sin(u*Math.PI));
           y=.08+(.53+.16*i)*u*u+.06*Math.sin(wave);
           width=.12-.018*i;break;
         case 'ribbonpig': // Twin ribbons wind like the pig's curled tail.
           x=side*.30*Math.cos(8*u-phase*.45);
           y=.38+side*.24*Math.sin(8*u-phase*.45);
           width=.102;break;
         case 'rabbit': { // Trace the actual previous hop at each point.
           const stride=(phase/TAU-d*STRIDE*CADENCE[id]+10)%1;
           const hop=Math.max(0,(stride-.29)/.71);
           y=.10+.11*i+.26*4*hop*(1-hop)+u*u*.19;
           x=(i-1)*.20;width=.085-i*.013;break;
         }
         case 'raccoon': // Braided bands behind the swinging striped tail.
           x=.28*Math.sin(wave*.83+i*2.1);
           y=.46+.18*Math.cos(wave*.83+i*2.1)+.16*u;
           z-=.35;width=.088;break;
         case 'hedgehog': { // Radial volleys of short, straight quills.
           const theta=TAU*i/count;
           const radius=.31+u*.33;
           x=radius*Math.cos(theta);y=.43+radius*.61*Math.sin(theta);
           z=-.24-d*(.51+.36*noise(31+i))-.24*((t*3+noise(i))%1);
           width=.057;break;
         }
         case 'pufferfish':
           x=.26*Math.cos(wave+i*2.1);
           y=.46+.13*Math.sin(wave+i*2.1)+u*u*.23;
           z-=.25;width=.09;break;
       }
       const taper=Math.min(1,u*9)*(1-u*u)*(1-u*.56);
       trails.point(i*(segments+1)+j,x,y,z,width*taper);
     }
   }
   trails.finish(power);
   for(let i=0;i<n;i++){
     const side=i%2?1:-1,q=noise(i+46),r=noise(i+13);
     const f=(t*(1.09+.61*r)+noise(i+81))%1;
     const lift=4*f*(1-f);
     let x=side*(.22+f*.34),y=height+.37*q,z=-.32-f*2.05*power;
     let rotation=side*(q+f*2),aspect=1;
     switch(id){
       case 'turtle':y=.15+.26*q+.18*lift;rotation=0;break;
       case 'penguin':y=.11+(.24+.46*q)*lift;rotation+=f*3;break;
       case 'cat':y=.23+q*.57;rotation=-.67;break;
       case 'panda':y=.13+f*(.49+.48*q);rotation+=side*f*3;break;
       case 'ribbonpig':y=.32+f*(.28+.53*q);rotation=.37*Math.sin(8*f+i);break;
       case 'rabbit':y=.14+.84*lift*q;rotation+=4*f;break;
       case 'raccoon':y=.30+lift*(.31+.42*q);aspect=.28+.72*Math.abs(Math.cos(9*f));rotation=.22*side;break;
       case 'hedgehog':y=.39+(q-.37)*(.51+.68*f);rotation=1.57+(q-.5)*.68;break;
       case 'pufferfish':y=.21+q*.31+f*f*.62;rotation=0;x*=.76;break;
     }
     icons.stamp(i,x,y,z,size*(.66+.54*r)*Math.min(1,lift*1.5),rotation,aspect);
   }
   icons.finish(power);
 };
}

// One reusable effect per species, independent of chosen lane or outfit.
export function makeBoosts(scene){
 const cache=new Map();
 return (actors,t,reduced)=>{
   for(const entry of cache.values())entry.group.visible=false;
   if(reduced||t<=0||t>=FIRST)return;
   for(const runner of actors){
     const id=runner.spec.id;
     let entry=cache.get(id);
     if(!entry){
       const group=new T.Group();
       group.name='Boost-'+id;
       group.visible=false; scene.add(group);
       entry={group,update:id==='hamster'?hamster(group):species(group,id)};
       cache.set(id,entry);
     }
     if(entry.path!==runner.path){
       entry.path=runner.path;
       entry.starts=schedule(runner.path);
     }
     const slot=entry.starts.findIndex((s,i)=>t>=s&&t<s+windows[i][2]);
     if(slot<0)continue;
     const elapsed=t-entry.starts[slot],u=elapsed/windows[slot][2];
     const power=smooth(0,.085,u)*(1-smooth(.62,1,u))*(1-smooth(17.62,FIRST,t));
     entry.group.visible=true;
     entry.group.position.set(runner.x,0,runner.z);
     entry.update(runner,elapsed,power);
   }
 };
}

// Timed trigger for multiplayer replays. Each actor carries its own boosts
// [{t,dur}] in seconds and an optional heading `yaw`; effects are cached per
// runner index so two of the same species can boost at once.
export function makeBoostsAt(scene){
 const cache=new Map();
 return (actors,now,reduced)=>{
   for(const entry of cache.values())entry.group.visible=false;
   for(const runner of actors){
     const id=runner.spec.id;
     let entry=cache.get(runner.i);
     if(!entry||entry.id!==id){
       if(entry)scene.remove(entry.group);
       const group=new T.Group();
       group.name='Boost-'+runner.i;
       group.visible=false; scene.add(group);
       entry={id,group,update:id==='hamster'?hamster(group):species(group,id)};
       cache.set(runner.i,entry);
     }
     if(reduced)continue;
     const boost=(runner.boosts||[]).find(b=>now>=b.t&&now<b.t+b.dur);
     if(!boost)continue;
     const elapsed=now-boost.t,u=elapsed/boost.dur;
     const power=smooth(0,.085,u)*(1-smooth(.62,1,u));
     entry.group.visible=true;
     entry.group.position.set(runner.x,0,runner.z);
     entry.group.rotation.y=runner.yaw||0;
     entry.update(runner,elapsed,power);
   }
 };
}
