import {Group,Mesh,MeshBasicMaterial,SphereGeometry,BackSide,CylinderGeometry,TorusGeometry,BufferAttribute,Color} from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const ball=new SphereGeometry(1,24,16);
const ink=new MeshBasicMaterial({color:0x231925,side:BackSide});
const tau=Math.PI*2;
// 크리스마스 이벤트에 달리는 네 마리의 차림 — socket/derby.js XMAS_LINEUP 과 같은 동물, 둥둥라이더 그림(assets/…/{동물}-xmas)과 같은 배정
export const XMAS={penguin:'santa',ribbonpig:'santa',panda:'rudolph',hamster:'rudolph'};
// 루돌프 코: 모자 자리에서 [아래, 앞], 크기
const NOSE={panda:[-.35,.325,.058],hamster:[-.415,.335,.072]};
// 여러 조각을 살 하나·외곽선 하나로 — 경주 내내 쓰고 있어 그리기 횟수를 아낀다
function weld(scene){
  const out=new Group(),lots=[[],[]];
  for(const m of scene.children){
    m.updateMatrix();
    const g=m.geometry.clone().applyMatrix4(m.matrix),n=g.attributes.position.count,c=new Float32Array(n*3);
    g.deleteAttribute('uv');
    for(let i=0;i<n;i++)m.material.color.toArray(c,i*3);
    g.setAttribute('color',new BufferAttribute(c,3));
    lots[m.material===ink?1:0].push(g);
  }
  lots.forEach((l,i)=>out.add(new Mesh(mergeGeometries(l),new MeshBasicMaterial({vertexColors:true,side:i?BackSide:0}))));
  return {scene:out};
}
export function headwear(id,species){
  const scene=new Group();
  function part(shape,color,x,y,z,w,h,d,angle=0,line=.007){
    const mesh=new Mesh(shape,new MeshBasicMaterial({color}));
    mesh.position.set(x,y,z);
    mesh.rotation.z=angle;
    mesh.scale.set(w,h,d);
    scene.add(mesh);
    if(line){
      const edge=new Mesh(shape,ink);
      edge.position.copy(mesh.position);
      edge.rotation.copy(mesh.rotation);
      edge.scale.copy(mesh.scale).addScalar(line);
      scene.add(edge);
    }
    return mesh;
  }
  if(id==='bloom'){
    for(let i=0;i<5;i++){
      const a=tau*i/5;
      part(ball,0xff91af,.064*Math.sin(a),.062+.064*Math.cos(a), .043,.048,.060,.058,-a);
    }
    part(ball,0xffd449,0,.062,.10,.046,.046,.024);
    part(ball,0xfff6b3,-.012,.077,.123,.012,.01,.004,0,0);
    for(const s of [-1,1])part(ball,0x89cd64,s*.091,.015,0,.078,.032,.047,s*.42);
  }else if(id==='sprout'){
    const stem=species==='cat'?.12:0;
    part(ball,0x579c48,0,.044+stem/2,0,.014,.069+stem/2,.014);
    for(const s of [-1,1]){
      part(ball,s<0?0x85d84f:0xb6eb56,s*.082,.125+stem,s*.043,.106,.048,.078,s*.49);
      part(ball,0x579c48,s*.062,.106+stem,.073+s*.043,.053,.006,.005,s*.49,0);
    }
  }else if(id==='royal'){
    part(new CylinderGeometry(1,.84,2,32),0xffb622,0,.042,0,.126,.056,.126);
    for(let i=0;i<6;i++){
      const a=tau*i/6,x=Math.sin(a),z=Math.cos(a);
      const peak=part(new CylinderGeometry(.08,1,2,12),0xffd54a,.098*x,.129,.098*z,.055,.067,.055);
      peak.rotation.y=a;
      part(ball,0xffe678,.098*x,.193,.098*z,.022,.022,.022,0,.005);
    }
    part(new TorusGeometry(1,.115,8,40),0xffe883,0,.024,0,.114,.114,.114,0,0).rotation.x=Math.PI/2;
    part(ball,0xeb4262,0,.064,.156,.034,.039,.018);
    part(ball,0xffeff0,-.009,.076,.174,.008,.009,.004,0,0);
  }
  if(id==='santa'){
    const red=0xd8262f,fur=0xfffaf0;
    part(new TorusGeometry(1,.32,12,40).rotateX(Math.PI/2),fur,0,.03,0,.125,.125,.125);
    // 원뿔 몸통이 한쪽으로 접혀 내려온다
    for(const [x,y,r] of [[0,.055,.128],[.004,.095,.116],[.012,.135,.1],[.028,.172,.083],[.052,.2,.067],[.08,.214,.053],[.108,.212,.042]])part(ball,red,x,y,0,r,r*.8,r);
    part(ball,fur,.142,.196,0,.05,.05,.05);
  }else if(id==='rudolph'){
    const horn=0x8a5a34,tip=0xa9764a;
    const k=1.25,bar=(x,y,w,h,a,c)=>part(ball,c,x*k,y*k,0,w*k,h*k,w*k,a);
    for(const s of [-1,1]){
      bar(s*.105,.085,.022,.1,-s*.5,horn);
      bar(s*.165,.19,.02,.075,-s*.22,horn);
      bar(s*.2,.115,.017,.055,-s*1.15,tip);
      bar(s*.13,.215,.016,.05,s*.42,tip);
    }
    const [y,z,r]=NOSE[species];
    part(ball,0xe8202c,0,y,z,r,r*.9,r);
    part(ball,0xffb3ae,-r*.3,y+r*.35,z+r*.78,r*.24,r*.2,r*.14,0,0);
  }
  return XMAS[species]&&(id==='santa'||id==='rudolph')?weld(scene):{scene};
}
