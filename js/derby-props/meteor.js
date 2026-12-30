import { kit, paint as p } from './kit.js';

export function build(T) {
    const { part, shape, egg, faces, finish } = kit(T);
    const rock = part('rock'), tail = part('tail',null,0,0,0,true), crater = part('crater');
    const spin = part('coreSpin',rock,0,.812,0);
    const hot = part('core',spin,0,0,0,true);
    const slate = [0x414461,0x31304c,0x535572,0x3a344a];
    shape(hot,p.orange,new T.IcosahedronGeometry(.751,1),0,0,0);
    const tri = new T.IcosahedronGeometry(1,0).attributes.position;
    // 판마다 가장자리를 비스듬히 깎아 안쪽 불빛이 틈을 따라 보인다.
    for (let i=0; i<tri.count; i+=3) {
        const vs = [0,1,2].map(j=>new T.Vector3().fromBufferAttribute(tri,i+j));
        const center = vs[0].clone().add(vs[1]).add(vs[2]).normalize();
        const rim = (t,r)=>vs.map(v=>v.clone().lerp(center,t).setLength(r));
        const crown = center.clone().multiplyScalar(.85+.019*Math.sin(i));
        const top = rim(.32,.841), edge = rim(.145,.822), foot = rim(.16,.68);
        const coords = [], push = (a,b,c)=>coords.push(...a.toArray(),...b.toArray(),...c.toArray());
        for (let j=0;j<3;j++) {
            const n = (j+1)%3;
            push(crown,top[j],top[n]);
            for (const [a,b] of [[top,edge],[edge,foot]]) {
                push(a[j],b[j],b[n]); push(a[j],b[n],a[n]);
            }
        }
        faces(spin,slate[(i/3)%4],coords);
    }
    for (const [x,y,z] of [[.29,.19,.73],[-.42,.52,.49],[-.69,-.25,.35],[.72,-.3,.29],[.28,.1,-.74]]) {
        shape(spin,p.gold,new T.OctahedronGeometry(.107),x,y,z).rotation.set(.15,x,.35);
    }
    function blaze(color,x,z,h,r) {
        const profile = [[0,0],[r,.24],[r*.74,h*.52],[0,h]].map(([a,b])=>new T.Vector2(a,b));
        shape(tail,color,new T.LatheGeometry(profile,10),x,0,z).rotation.set(z*.44,0,-x*.44);
    }
    blaze(0xff4814,0,0,2.11,.73);
    for (let i=0;i<7;i++) {
        const a=i*2*Math.PI/7, x=Math.sin(a), z=Math.cos(a), h=1.46+.33*Math.cos(i*2.2);
        blaze(i%2?p.orange:0xff9512,.49*x,.49*z,h,.36);
        blaze(p.yellow,.664*x,.664*z,h*.63,.208);
    }
    for (const [x,y,z] of [[-.39,2,.15],[.75,1.85,.1],[.16,1.82,.36],[-.89,1.36,-.08]]) {
        shape(tail,p.yellow,new T.OctahedronGeometry(.074),x,y,z,1,1.7,1);
    }
    const polar = (a,r,y)=>[Math.sin(a)*r,y,Math.cos(a)*r];
    for (const [j,c] of [0x66332b,p.orange,0x442733].entries()) {
        const y = .009+j*.006, coords = [];
        const at = i=>polar((i%32)*Math.PI/16,((i%2)? .86:1.04+.18*Math.cos((i%32)*2.1))*(1-j*.16),y);
        for(let i=0;i<32;i++) coords.push(0,y,0,...at(i),...at(i+1));
        faces(crater,c,coords);
    }
    for (let i=0;i<7;i++) {
        const a = i*2*Math.PI/7+.3;
        egg(crater,slate[i%4],...polar(a,.96,.064),.12,.064,.11).rotation.y = a;
    }
    return finish({rock,tail,crater});
}
