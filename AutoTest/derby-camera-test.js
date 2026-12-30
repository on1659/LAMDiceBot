// node AutoTest/derby-camera-test.js — 실제 타임라인의 카메라 궤적과 투영. WebGL·웹서버 없이 실행한다.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const C = require('../js/derby-course'), TM = require('../js/derby-timing');
const sim = require('../socket/derby-sim'), { KINDS } = require('../socket/derby-events');
const source = fs.readFileSync(require.resolve('../js/derby-camera.js'), 'utf8');
// --full 은 5명 / 16번 장거리의 운석→거인 사이 큰 격차와 12명 / 4번의 양끝 레인 반사도 포함한다.
const FULL = process.argv.includes('--full');
const FPS = 30, SEEDS = FULL ? 80 : 32;
const SIZES = FULL ? [2,3,4,5,6,10,12] : [2,4,6];
const VIEWS = [[16/9,[.15,.07]], [390/700,[.24,.1]]];
if (FULL) VIEWS.push([1.1,[.21,.07]], [390/844,[.24,.1]]);
const HEIGHT = 1.5, SAMPLE_MS = 200, PREVIEW_MS = 1200;
const LAND = new Set(['ducks','seesaw','meteor','cart','banana','fake','giant','portal','drone','skate']);
const MAX_TURN = 18.01, MAX_LIFT = 6.01, MIN_SHOT = 1.86;
const RIDES = new Set(['drone','cart','skate']);

function projection(s, point, h, aspect, clear) {
    // lookAt(roll=0) 기준 오른쪽·위·앞. 카메라 코드의 fit과 별도 계산한다.
    const x = point.x-s.x-s.dx, z = point.z-s.z-s.dz, y = h-s.y-s.dy;
    const len = Math.hypot(s.dx,s.dz);
    const right = (x*s.dz-z*s.dx)/len;
    const up = (y*len-(x*s.dx+z*s.dz)*s.dy/len)/s.dist;
    const depth = -(x*s.dx+z*s.dz+y*s.dy)/s.dist;
    const half = Math.tan(s.fov*Math.PI/360)*depth;
    const edge = half<=0 ? Infinity : Math.max(Math.abs(right)/(half*aspect*(1-clear[0])), Math.abs(up)/(half*(1-clear[1])));
    return {edge, y:up/(2*half)};
}
async function main() {
    const { planSubjects, makeRaceRail, railAt } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    const seen = new Set();
    const heights = VIEWS.map(()=>({ride:[],pair:[]}));
    let plans=0, hits=0, missed=0, head=0, prop=0, peak=0, zoom=0, at=0;
    let widest=0, transfers=0, previews=0, outside=0, shortest=Infinity, cuts=0, moving=0, actions=0;
    assert.equal(TM.DIR.pace,1.5);
    for (const mode of ['long','short']) for (const N of SIZES) for (let seed=1;seed<=SEEDS;seed++) {
        const tl = sim.simulate(Array.from({length:N},(_,idx)=>({idx,owner:'p'+idx,creature:'cat'})),seed*7919+N,mode);
        const target = [1,Math.ceil(N/2),N][seed%3];
        const pl = TM.plan({...tl,result:{targetRank:target}});
        const sh = {tl,pl,target,N,L:tl.L,NL:tl.laneCount,start:C.startOf(C.COURSES[tl.course]),place:[],
            cutQ:new Set(pl.cuts.map(c=>c.q)),rocks:tl.events.filter(e=>e.k==='boulder').map(e=>({...e,t0:e.t/1000}))};
        tl.finishOrder.forEach((i,k)=>sh.place[i]=k+1);
        pl.segs = planSubjects(TM,sh);
        assert.ok(pl.finishAt>0 && pl.finishAt<pl.raceS);
        for (const [v, [aspect, clear]] of VIEWS.entries()) for (const calm of [false,true]) {
            plans++;
            const rail = makeRaceRail(C,TM,sh,aspect,clear,aspect<1 ? seed%N : -1,calm);
            const sample = t=>railAt(C,rail,t);
            let prev=sample(0), lastCut=0;
            for(let k=1;k<pl.finishAt*FPS;k++){
                const s=sample(k/FPS);
                assert.ok(Number.isFinite(s.dist+s.d+s.lane));
                if (s.take===prev.take) {
                    assert.ok(s.d>=prev.d-1e-7 && (s.d-prev.d)*FPS<=13.001);
                    assert.ok(Math.abs(s.lane-prev.lane)*FPS<=3.201);
                } else {
                    assert.equal(s.take,prev.take+1);
                    assert.ok(s.event && s.event!==prev.event && TM.raceAt(pl,k/FPS)*1000<s.event.t);
                    transfers++;
                }
                assert.equal(s.y,prev.y);
                assert.equal(s.fov,prev.fov);
                if(calm) {
                    assert.equal(s.dist,prev.dist);
                    assert.equal(s.yaw,prev.yaw);
                    assert.equal(s.pitch,prev.pitch);
                }
                if (prev.view===s.view && prev.take===s.take) {
                    assert.ok(Math.abs(s.yaw-prev.yaw)*FPS<MAX_TURN);
                    assert.ok(Math.abs(s.pitch-prev.pitch)*FPS<MAX_LIFT);
                } else {
                    assert.ok((!calm || s.take!==prev.take) && (!s.event || s.event!==prev.event),'사건 중간에 다른 시점으로 전환');
                    shortest=Math.min(shortest,k/FPS-lastCut);
                    lastCut=k/FPS;
                    cuts++;
                }
                zoom=Math.max(zoom,Math.abs(s.dist-prev.dist)*FPS);
                widest=Math.max(widest,s.dist);
                prev=s;
            }
            const mid=sample(pl.finishAt/2);
            sample(pl.finishAt); sample(0);
            assert.deepEqual(sample(pl.finishAt/2),mid);
            for (const e of tl.events.filter(e=>e.k==='festival')) {
                seen.add(e.kind);
                const checks = new Set([e.hit-PREVIEW_MS,e.hit-450,e.hit,e.hit+650,e.hit+e.span]);
                const angles=[];
                if (e.fire) checks.add(e.fire);
                if (e.chain) checks.add(e.hit+e.chain);
                for (let dt=SAMPLE_MS;dt<e.span;dt+=SAMPLE_MS) checks.add(e.hit+dt);
                let frame=0;
                for (const dt of [...checks].sort((a,b)=>a-b)) {
                    const t=(e.t+dt)/1000;
                    while (frame<pl.race.length && pl.race[frame]<t) frame++;
                    const rd=frame*pl.H, s=sample(rd);
                    if(s.event!==e || rd>=pl.finishAt) {missed++; continue;}
                    if (!calm) angles.push(s.yaw);
                    if (dt===e.hit-PREVIEW_MS && LAND.has(e.kind)) {
                        const r=TM.posAt(tl,e.i,(e.t+e.hit)/1000);
                        const pt=C.path(sh.start+r.d-.35,r.lane);
                        previews++;
                        if (projection(s,pt,0,aspect,clear).edge>1) outside++;
                    }
                    for (const i of [e.i,e.j].filter(i=>i!=null)) {
                        assert.ok(s.who.includes(i));
                        const r=TM.posAt(tl,i,t), pos=C.path(sh.start+r.d-.35,r.lane);
                        const feet=projection(s,pos,r.y,aspect,clear), top=projection(s,pos,r.y+HEIGHT,aspect,clear);
                        const x = Math.max(feet.edge,top.edge);
                        hits++; if (x>1)head++;
                        if (x>1 && dt===e.hit) at++;
                        if (projection(s,pos,4.2,aspect,clear).edge>1)prop++;
                        if (!calm && dt>=e.hit && RIDES.has(e.kind)) heights[v].ride.push(top.y-feet.y);
                        if (!calm && dt===e.hit && e.j!=null) heights[v].pair.push(top.y-feet.y);
                        peak=Math.max(peak,x);
                    }
                }
                if (!calm) {
                    actions++;
                    if (Math.max(...angles)-Math.min(...angles)>5) moving++;
                }
            }
        }
    }
    assert.equal(seen.size,KINDS.length);
    assert.ok(cuts>0 && shortest>=MIN_SHOT,'시점이 너무 자주 바뀜');
    assert.ok(moving>actions*.90,'사건 중 추적 앵글 변화 부족');
    assert.ok(previews>0 && outside===0,'접촉 전 소품 위치가 화면 밖');
    assert.equal(missed,0,'사건 도중 구도가 풀림');
    assert.equal(at,0,'접촉 순간에 주자가 화면 밖');
    assert.equal(head,0,'발 또는 머리가 화면 밖');
    assert.equal(prop,0,'머리 위 4.2m 소품 공간 부족');
    assert.ok(zoom<=2.101,'카메라 거리 변화가 너무 빠름');
    assert.ok(widest<=34.001,'구도가 지나치게 벌어짐');
    // 화면 높이에서 1.5m 주자가 차지하는 비율. 탑승 중과 두 주자가 부딪히는 순간을 따로 본다.
    const median = values=>values.sort((a,b)=>a-b)[values.length>>1];
    const size = heights.map(({ride,pair},v)=>{
        const aspect=VIEWS[v][0], r=median(ride), p=median(pair);
        assert.ok(r>=(aspect>1 ? .12 : .08),'탑승한 주자가 너무 작음');
        assert.ok(p>=(aspect>1 ? .10 : .06),'접촉 순간에 두 주자가 너무 작음');
        return {aspect,ride:r,pair:p};
    });
    console.log('PASS', {plans,hits,missed,head,prop,at,peak,zoom,widest,size,previews,outside,cuts,shortest,transfers,moving,actions});
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
