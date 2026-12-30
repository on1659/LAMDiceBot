// 당첨 등수 도착과 시상대에서 한 번씩. 절대 재생 시간(초)으로만 그려서 다시 보기·재접속도 같은 모양이다.
import { kit, paint as p } from './derby-props/kit.js';

const END = 2.15, CALM_END = 1.15, TAU = 2*Math.PI;
const HALF = 3.22, MUZZLE = .57, HEIGHT = 1.52, TILT = .53;
const FIN = { offset: -.57, outside: .98 }, POD = { at: 6, inset: 1.2, back: 2.93, scale: .79 };
const SIDES = [-1,1], SEGMENTS = 16, POINTS = 10;
// 가로 거리, 높이, 비행 초, 지연 초, 앞뒷면 색
const STREAMS = [
    [2.42,2.07,1.43,0,0xff9916,0xffe466],
    [1.17,1.42,1.21,.056,0xfe3752,0xff8568],
    [2.62,1.06,1.26,.112,0x00ae9d,0x5ff4dd]
];
const STARS = [[1.47,2.19,1.77,.046,.236],[2.22,1.49,1.57,.182,.16]];
const COLORS = [p.mint,p.yellow,p.pink,p.sky,p.orange];
const CAP = 2 * (STREAMS.length*SEGMENTS*6 + STARS.length*POINTS*6 + COLORS.length*6);
function ease(t) { const x=Math.max(0,Math.min(1,t)); return x*x*(3-2*x); }

function cannon(T) {
    const {part,box,egg,cyl,ring,finish} = kit(T);
    const body=part('party-cannon');
    box(body,p.navy,0,.27,0,.92,.29,.61,.093);
    box(body,p.gold,0,.364,0,.94,.082,.628,.039);
    const tube = (c,h,r,base,length) => {
        cyl(body,c,Math.sin(TILT)*h,.546+Math.cos(TILT)*h,0,r,base,length,20).rotation.z=-TILT;
    };
    tube(p.teal,.424,.37,.242,1.07);
    tube(p.mint,.286,.309,.293,.107);
    tube(p.ivory,.684,.357,.344,.113);
    tube(p.red,.867,.394,.363,.187);
    tube(p.gold,1.001,.424,.426,.152);
    tube(p.ink,1.084,.339,.34,.028);
    tube(0x873334,1.101,.245,.246,.018);
    for (const s of SIDES) {
        cyl(body,p.ink,-.054,.325,s*.344,.323,.323,.124,20).rotation.x=Math.PI/2;
        ring(body,p.red,-.054,.325,s*.407,.218,.057);
        egg(body,p.gold,-.054,.325,s*.414,.15,.15,.055);
        egg(body,p.ivory,-.054,.325,s*.467,.069,.069,.016);
        for (let j=0;j<3;j++) box(body,p.yellow,.053+j*.128,.558+j*.125,s*(.266+.017*j),.099,.099,.033,.016).rotation.z=Math.PI/4;
    }
    finish({body});
    body.children[0].castShadow=false;
    return body;
}

// 리본·별·색종이는 한 장의 양면 메시. 미리 만든 버퍼의 필요한 삼각형만 다시 쓴다.
function paper(T) {
    const geo=new T.BufferGeometry(), ink=new T.Color();
    const attribute=()=>new T.BufferAttribute(new Float32Array(CAP*3),3).setUsage(T.DynamicDrawUsage);
    const pos=attribute(), rgb=attribute();
    geo.setAttribute('position',pos);
    geo.setAttribute('color',rgb);
    const mat=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,depthWrite:false});
    mat.forceSinglePass=true;
    const mesh=new T.Mesh(geo,mat);
    mesh.name='finish-streamers';
    mesh.frustumCulled=false;
    let n=0;
    function vertex(x,y,z) {
        pos.setXYZ(n,x,y,z);
        rgb.setXYZ(n++,ink.r,ink.g,ink.b);
    }
    function streamer(s,t,[reach,rise,life,delay,front,back]) {
        const u=(t-delay)/life, head=Math.min(1,u), tail=Math.max(0,u-.39);
        if (head<=tail) return;
        let lx,ly,lz,rx,ry,rz;
        for (let i=0;i<=SEGMENTS;i++) {
            // 뒤쪽은 조금 전의 포물선을 따른다. 떨어질수록 폭이 줄고 끝이 말린다.
            const f=i/SEGMENTS, v=tail+(head-tail)*f, twist=TAU*(v*1.92+t*.49)+s*.53;
            const curl=.081*Math.sin(v*Math.PI)*Math.sin(twist*1.56);
            const x=s*(-HALF+MUZZLE+reach*v*(1.41-.41*v)+curl);
            const y=HEIGHT+4*rise*v*(1-v)-.57*v*v+.04*Math.cos(twist*2)*v;
            const z=.18*Math.sin(twist)+delay;
            const vy=rise*4*(1-2*v)-1.14*v, vx=s*reach*(1.41-.82*v);
            const w=.099*(.52+.48*f)*ease((1.39-u)/.39);
            const k=w*Math.cos(twist)/Math.sqrt(vy*vy+vx*vx);
            const dx=-vy*k, dy=vx*k, dz=w*Math.sin(twist);
            if (i) {
                ink.setHex(Math.cos(twist)>.02 ? front : back);
                vertex(lx,ly,lz); vertex(rx,ry,rz); vertex(x+dx,y+dy,z+dz);
                vertex(rx,ry,rz); vertex(x-dx,y-dy,z-dz); vertex(x+dx,y+dy,z+dz);
            }
            lx=x+dx; ly=y+dy; lz=z+dz; rx=x-dx; ry=y-dy; rz=z-dz;
        }
    }
    function star(x,y,r,rotation,s) {
        for (let j=0;j<2;j++) {
            ink.setHex(j ? 0xffeb68 : 0xf48214);
            const size=r*(j ? .73 : 1), z=j ? -.29 : -.28;
            let a=rotation, px=x+size*Math.cos(a), py=y+size*Math.sin(a);
            for (let i=1;i<=POINTS;i++) {
                a+=TAU/POINTS;
                const rr=i%2 ? size*.5 : size;
                const qx=x+rr*Math.cos(a), qy=y+rr*Math.sin(a);
                vertex(x,y,z); vertex(px,py,z+s*(px-x)*.12); vertex(qx,qy,z+s*(qx-x)*.12);
                px=qx; py=qy;
            }
        }
    }
    function flakes(s,t) {
        for (let i=0;i<COLORS.length;i++) {
            const u=(t-.034*i)/(1.08+.126*i);
            if (u<=0 || u>=1) continue;
            const phase=i*2.34+s, spin=phase+s*u*8;
            const x=s*(-HALF+MUZZLE+(.91+.35*i)*u+.13*Math.sin(spin)*u);
            const y=HEIGHT+4*(.98+.194*i)*u*(1-u)-.94*u*u;
            const d=.115*ease((1-u)*3), z=.23*Math.sin(phase);
            const a=d*Math.sin(spin), b=d*Math.cos(spin), k=.46*Math.sin(1.25*spin);
            ink.setHex(COLORS[i]);
            vertex(x+a,y+b,z); vertex(x-b*k,y+a*k,z+d*.4); vertex(x-a,y-b,z);
            vertex(x+a,y+b,z); vertex(x+b*k,y-a*k,z-d*.4); vertex(x-a,y-b,z);
        }
    }
    function paint(t,calm) {
        n=0;
        for (const s of SIDES) {
            if (calm) {
                star(s*2.48,2.03,.263,Math.PI/2,s);
                star(s*2.08,2.31,.137,Math.PI/2,s);
                continue;
            }
            for (const stream of STREAMS) streamer(s,t,stream);
            flakes(s,t);
            for (const [reach,rise,life,delay,r] of STARS) {
                const u=(t-delay)/life;
                if (u<=0 || u>=1) continue;
                const x=s*(-HALF+MUZZLE+reach*u), y=HEIGHT+4*rise*u*(1-u)-.61*u*u;
                star(x,y,r*ease(u*8)*ease((1-u)*3),s*(1.42+u*3.15),s);
            }
        }
        mat.opacity=calm ? ease(t/.14)*ease((CALM_END-t)/.27) : ease((END-t)/.54);
        geo.setDrawRange(0,n);
        pos.needsUpdate=rgb.needsUpdate=true;
    }
    return {mesh,paint};
}

export function makeFinishFX(T,scene,course,NL,dirt,podium={}) {
    const root=new T.Group(), tw=course.trackW(NL);
    root.name='derby-finish-fx';
    root.visible=false;
    const a=cannon(T), b=a.clone(), stream=paper(T);
    root.add(a,b,stream.mesh);
    scene.add(root);
    const line=course.path(course.FIN+FIN.offset,tw+FIN.outside);
    const stage=course.path(course.FIN+(podium.at ?? POD.at)-POD.back,podium.lane ?? tw*.5-POD.inset);
    let disposed=false;
    function tick(t,calm=false,onPodium=false) {
        if (disposed) return;
        root.visible=t>=0 && t<(calm ? CALM_END : END);
        if (!root.visible) return;
        // +X는 결승 직선, +Z는 먼 난간 쪽. 시상대는 카메라가 앞에서 바라보므로 90도 돌린다.
        const point=onPodium ? stage : line;
        root.position.set(point.x,dirt,point.z);
        root.rotation.y=-Math.atan2(point.tz,point.tx)-(onPodium ? Math.PI/2 : 0);
        root.scale.setScalar(onPodium ? POD.scale : 1);
        const size=(.94+.06*ease(t/.118))*ease((END-t)/.34);
        a.visible=b.visible=!calm;
        a.position.x=-HALF; b.position.x=HALF;
        a.scale.setScalar(size);
        b.scale.set(-size,size,size);
        stream.paint(t,calm);
    }
    function dispose() {
        if (disposed) return;
        disposed=true;
        root.removeFromParent();
        // 두 발사대는 같은 지오메트리와 재질을 공유한다.
        for (const mesh of [a.children[0],stream.mesh]) {
            mesh.geometry.dispose();
            mesh.material.dispose();
        }
    }
    return {tick,dispose};
}
