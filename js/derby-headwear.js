import {Group,Mesh,MeshBasicMaterial,SphereGeometry,BackSide,CylinderGeometry,TorusGeometry} from 'three';

const ball=new SphereGeometry(1,24,16);
const ink=new MeshBasicMaterial({color:0x231925,side:BackSide});
const tau=Math.PI*2;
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
  return {scene};
}
