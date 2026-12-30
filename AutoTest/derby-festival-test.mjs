// Node 22+ · npm install --prefix AutoTest --no-save --package-lock=false three@0.187.0
// 실제 방 출발 함수와 Three 장면으로 검증. 포트나 DB, WebGL은 필요하지 않다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as T from 'three';
import { makeFestival } from '../js/derby-festival.js';
import course from '../js/derby-course.js';
import timing from '../js/derby-timing.js';
import server from '../socket/derby.js';
import sim from '../socket/derby-sim.js';
import rules from '../socket/derby-events.js';
import highlight from '../js/derby-highlight.js';

const lineup = ['panda','penguin','rabbit','cat'];
const RIDES = { drone:'drone', cart:'cart', skate:'board' };
const kinds = new Set(), phases = new Set();
const window = {};
runInNewContext(readFileSync(new URL('../js/derby-text.js',import.meta.url),'utf8'),{ window });
const getPack = k => import('../js/derby-props/' + k + '.js');

function start(mode) {
    const names = lineup.map((id,i) => 'P'+i);
    const room = {roomId:'test',roomName:'test',gameType:'derby'};
    const derby = {picks:Object.fromEntries(names.map((n,i)=>[n,lineup[i]])),votes:{P0:2},round:0,phase:'idle',lineup,mode};
    const state = {users:names.map(name=>({name})),readyUsers:names,everPlayedUsers:[],chatHistory:[],derby};
    const participants = [[],[]];
    const io = {to(id) { assert.equal(id,room.roomId); return {emit(k,v) {
        if (k==='derby:reveal') for (const p of participants) p.push(JSON.parse(JSON.stringify(v)));
    }}; }};
    try { server.start(room,state,io,{updateRoomsList(){}}); }
    finally { clearTimeout(derby.endTimeout); }
    const tl = participants[0][0];
    assert.ok(tl);
    assert.deepEqual(participants[0],participants[1]);
    assert.equal(tl.mode, mode);
    assert.ok(!('seed' in tl));
    assert.deepEqual(tl,JSON.parse(JSON.stringify(derby.timeline)));
    assert.equal(timing.plan(tl).totalMs,tl.durationMs);
    assert.equal(tl.result.targetRank,2);
    assert.equal(tl.result.rankings.find(r=>r.rank===2).idx,tl.finishOrder[1]);
    return tl;
}

function cardFor(tl) {
    const start = course.startOf(course.COURSES[tl.course]);
    const scene = new T.Scene();
    const byIdx = tl.finishOrder.map(() => ({
        g:new T.Group(), model:new T.Group(), piv:new T.Group(), pose(){},
        nose:.35, crown:1.05, top:1.2
    }));
    const show = {tl,NL:tl.laneCount,start,byIdx};
    const cues = [];
    const cue = (e,b,s) => {
        assert.ok(s);
        let key = b==='wheel' ? b : e.kind;
        if (b==='impact' && e.bad) key='missedPortal';
        if (b==='impact' && e.miss) key='miss';
        if (b==='impact' && e.intended!=null) key='intercept';
        if (b==='start'||b==='impact'||b==='wheel') {
            const name = 'derby.festival.' + (b==='start'?'approach':'contact') + '.' + key;
            const phrase = window.DeguriI18n.t(name,{name:'A',other:'B'});
            assert.ok(!/[{}]/.test(phrase) && phrase!==name);
        }
        phases.add(b);
        cues.push([e.kind,b]);
    };
    function place(ms) {
        byIdx.forEach((a,i) => {
            const p = timing.posAt(tl,i,ms/1000);
            const u = course.path(start + p.d - a.nose,p.lane);
            a.g.position.set(u.x,p.y,u.z);
            a.g.rotation.set(0,Math.atan2(u.tx,u.tz),0);
            a.model.scale.setScalar(1);
            a.piv.position.set(0,.4,0);
            a.piv.rotation.set(0,0,0);
        });
    }
    return {opts:{T,scene,show,course,timing,dirt:0,cue},cues,place};
}

async function run(tl) {
    const events = tl.events.filter(e=>e.k==='festival' && rules.KINDS.includes(e.kind));
    const {opts,cues,place} = cardFor(tl);
    const {scene} = opts;
    const requested = [];
    const film = makeFestival({...opts,load:k=>{requested.push(k);return getPack(k);}});
    await film.ready;
    assert.deepEqual(requested,events.map(e=>e.kind));
    assert.ok(requested.length < rules.KINDS.length);
    assert.equal(scene.children.length,requested.length);
    const pl = timing.plan(tl);
    let count = 0;
    for (const e of events) {
        kinds.add(e.kind);
        for (const cut of pl.cuts) {
            const a = timing.raceAt(pl,cut.at)*1000, b = timing.raceAt(pl,cut.at+timing.T.cutin)*1000;
            assert.ok(a >= e.t+e.dur || b <= e.t,'cut overlapped '+e.kind);
        }
        for (let t = 0; t <= e.dur; t+=50) {
            place(e.t+t); film.tick((e.t+t)/1000); scene.updateMatrixWorld(true);
            const visible = scene.children.filter(o=>o.visible);
            if (t>0 && t<e.dur) {
                assert.equal(visible.length,1);
                assert.equal(visible[0].name,'festival-'+e.kind);
                if (RIDES[e.kind] && t >= e.hit && t <= e.hit+e.span) {
                    const vehicle = visible[0].getObjectByName(RIDES[e.kind]);
                    const rider = opts.show.byIdx[e.i].g;
                    assert.ok(vehicle.visible && vehicle.scale.x > .9, e.kind+' 탑승 중 모델 소실');
                    assert.ok(vehicle.position.distanceTo(rider.position) < 1.1, e.kind+' 탑승자 이탈');
                }
                visible[0].traverse(o => assert.ok(o.matrixWorld.elements.every(Number.isFinite)));
            }
        }
        count++;
    }
    assert.equal(cues.filter(c=>c[1]==='impact').length,count);
    assert.equal(cues.filter(c=>c[1]==='start').length,count);
    assert.ok(highlight.pick(tl).scenes.some(x=>x.kind==='finish'));
    film.dispose(); film.dispose();
    assert.equal(scene.children.length,0);
    const last = events.at(-1);
    if (last) {
        const clip = makeFestival({...opts,from:last.t/1000,to:(last.t+last.dur)/1000});
        await clip.ready;
        assert.deepEqual(scene.children.map(o=>o.name),['festival-'+last.kind]);
        const n=cues.length;
        const time = (last.t+last.hit+260)/1000;
        place(time*1000); clip.tick(time);
        assert.ok(scene.children[0].visible);
        assert.equal(cues.length,n);
        clip.dispose();
    }
}

for (const mode of ['short','long']) await run(start(mode));
for (const [size,seed] of [[2,3],[6,96]]) await run(sim.simulate(Array.from({length:size},(_,gate)=>({gate})),seed,'long'));
for (let seed=1;seed<=80 && kinds.size<rules.KINDS.length;seed++) await run(sim.simulate(lineup,seed,'long'));
assert.deepEqual([...kinds].sort(),[...rules.KINDS].sort());
assert.deepEqual([...phases].sort(),['chain','fire','impact','start','wheel']);
const legacy = sim.simulate(lineup,11,'short');
const first = legacy.events.find(e=>e.k==='festival');
legacy.events = [{...first,kind:'../bad'}];
await run(legacy);
legacy.events = [first];
const {opts} = cardFor(legacy);
const warn=console.warn;
try {
    let warnings=0;
    console.warn=()=>warnings++;
    const failed = makeFestival({...opts,load:async()=>{throw Error('offline');}});
    await failed.ready;
    failed.tick((first.t+first.hit)/1000);
    failed.dispose();
    assert.equal(warnings,1);
} finally { console.warn=warn; }
let resolve;
const slow = makeFestival({...opts,load:()=>new Promise(r=>{resolve=r;})});
slow.dispose();
let built = false;
resolve({build(){built=true;return {};}});
await slow.ready;
assert.equal(built,false);
assert.equal(opts.scene.children.length,0);
console.log('PASS',kinds.size,'events: room payload, timing, animated joints, clips, delayed imports, failure, release');
