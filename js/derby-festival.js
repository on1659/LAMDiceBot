// 데리스 장난감 운동회. 서버가 보낸 주자와 시각만 재생한다. 코스와 레인은 m, 서버 시각은 ms.
// 모듈을 평가할 때는 모형을 만들지 않는다. 방에서 고른 종목만 가져와 현재 판에만 소유권을 둔다.
const loadPack = kind => import('./derby-props/' + kind + '.js');
const MS = 1000, EDGE = 200, LATE = 200, TAU = Math.PI * 2;
const DRONE_DECK = .36, BOARD_DECK = .25, CART_DECK = .46;
const CART_SPLIT = .73, WHEEL_SPEED = 11;
const SOUND = {
    ducks: 'pop', seesaw: 'leap', shot: 'hitItem', meteor: 'boulder', cart: 'boost', ufo: 'item',
    magnet: 'skill', banana: 'stumble', fake: 'pop', giant: 'knock', portal: 'jump', reflect: 'hitItem',
    drone: 'boost', skate: 'leap'
};
const unit = v => Math.max(0, Math.min(1, v));
const ease = v => { const x = unit(v); return x*x*(3-2*x); };
const mix = (a,b,f) => a + (b-a)*f;
const arc = v => Math.sin(Math.PI * unit(v));
const ramp = (t, a, b) => ease((t-a)/(b-a));
const pulse = (t,a,b,edge) => ramp(t,a,a+edge) * (1-ramp(t,b-edge,b));

function createPack(T, kind, objects) {
    const root = new T.Group();
    root.name = 'festival-' + kind;
    root.visible = false;
    if (kind === 'ducks') { objects.little = objects.baby.clone(); objects.last = objects.baby.clone(); }
    if (kind === 'banana') objects.second = objects.peel.clone();
    if (kind === 'magnet') { objects.link = objects.bolt.clone(); objects.end = objects.bolt.clone(); }
    for (const m of Object.values(objects)) root.add(m);
    // 관절 검색은 판마다 한 번만 한다. 같은 모양을 복제한 오리는 각자 움직인다.
    const joints = {};
    for (const [key, m] of Object.entries(objects)) {
        const names = joints[key] = {};
        m.traverse(o => { if (o.name) names[o.name] = o; });
    }
    return { root, objects, joints };
}

function freePack({root}) {
    root.removeFromParent();
    const used = new Set();
    root.traverse(o => {
        if (o.geometry) used.add(o.geometry);
        if (o.material) for (const m of [].concat(o.material)) used.add(m);
    });
    for (const resource of used) resource.dispose();
}

export function makeFestival({T, scene, show, course, timing, dirt, cue, load = loadPack, from = 0, to = Infinity}) {
    const events = show.tl.events.filter(e => e.k === 'festival' && Object.hasOwn(actions, e.kind) &&
        e.t + e.dur > from * MS && e.t < to * MS);
    const packs = new Map();
    let closed = false, visible = null, lastMs = -Infinity;
    // 전광판·다음 방으로 넘어간 뒤 끝난 import는 모델을 만들지 않는다. 지연돼도 벽시계를 멈추지 않는다.
    const ready = Promise.all([...new Set(events.map(e => e.kind))].map(async kind => {
        try {
            const mod = await load(kind);
            if (closed) return;
            const pack = createPack(T, kind, mod.build(T));
            packs.set(kind, pack);
            scene.add(pack.root);
        } catch (err) { console.warn('[데리스] 소품을 건너뜁니다', kind, err); }
    }));
    function at(i, ms, lead = 0) {
        const pos = timing.posAt(show.tl, i, ms / MS);
        const path = course.path(show.start + pos.d - show.byIdx[i].nose + lead, pos.lane);
        return { x:path.x, y:dirt + pos.y, z:path.z, yaw:Math.atan2(path.tx,path.tz) };
    }
    const cards = events.map(e => {
        const t = e.t + e.hit, reflect = e.kind === 'reflect';
        const card = { e, land:at(e.i,t), dirt, width:course.trackW(show.NL) };
        card.land.y = dirt;
        if (e.kind === 'shot' || reflect) {
            card.fire = at(reflect ? e.i : e.j, e.t + e.fire);
            card.target = at(e.i, t);
            card.target.y += show.byIdx[e.i].top * .52;
            if (e.miss) {
                // 공이 머리 위를 넘어가 뒤쪽 흙길에 떨어진다.
                card.target.y += show.byIdx[e.i].top * .84;
                card.missEnd = at(e.i, t, 4);
                card.missEnd.y = dirt + .2;
            }
            if (reflect) {
                card.bounce = at(e.j, e.t + (e.fire+e.hit)*.5);
                card.bounce.y += .69;
            }
        }
        if (e.kind === 'banana') card.second = at(e.j,t + e.chain);
        if (e.kind === 'portal') card.exit = at(e.i,t + e.span);
        if (e.kind === 'cart') {
            const split = t + e.span*CART_SPLIT;
            // 길어진 주행에서 빠진 바퀴도 굽이를 따라간다.
            card.wheelAt = seconds => at(e.i,split,seconds*WHEEL_SPEED);
        }
        return card;
    });
    function tick(rt) {
        if (closed) return;
        const ms = rt * MS;
        const card = cards.find(({e}) => ms >= e.t && ms < e.t + e.dur);
        const pack = card && packs.get(card.e.kind);
        if (visible && visible !== pack) visible.root.visible = false;
        visible = pack;
        if (card) {
            const e = card.e, t = ms - e.t;
            const crossed = off => lastMs < e.t + off && t >= off && t - off < LATE;
            if (crossed(0)) cue(e,'start','item');
            if ((e.kind === 'shot' || e.kind === 'reflect') && crossed(e.fire)) cue(e,'fire','throw');
            if (crossed(e.hit)) cue(e,'impact',e.miss ? 'dodge' : SOUND[e.kind]);
            if (e.kind === 'cart' && crossed(e.hit + e.span*CART_SPLIT)) cue(e,'wheel','pop');
            if (e.kind === 'banana' && crossed(e.hit + e.chain)) cue(e,'chain','stumble');
            if (pack) {
                pack.root.visible = true;
                const A = show.byIdx[e.i], B = show.byIdx[e.j];
                actions[e.kind](pack.objects, card, t, A, B, pack.joints);
            }
        }
        lastMs = ms;
    }
    function dispose() {
        closed = true;
        for (const pack of packs.values()) freePack(pack);
        packs.clear();
        visible = null;
    }
    return { tick, ready, dispose };
}

// +Z가 앞쪽이다. 코스 진행 거리는 서버 프레임에서만 읽는다.
function runner(R) {
    const p = R.g.position;
    return { x:p.x, y:p.y, z:p.z, yaw:R.g.rotation.y };
}
function offset(p, f, h, side) {
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
    return { x:p.x + f*s + side*c, y:p.y + h, z:p.z + f*c - side*s, yaw:p.yaw };
}
function between(a,b,t) {
    return { x:mix(a.x,b.x,t), y:mix(a.y,b.y,t), z:mix(a.z,b.z,t), yaw:Math.atan2(b.x-a.x,b.z-a.z) };
}
function place(m,p,f=0,h=0,side=0,size=1) {
    const v = offset(p,f,h,side);
    m.visible = size > .001;
    m.position.set(v.x,v.y,v.z);
    m.rotation.set(0,v.yaw,0);
    m.scale.setScalar(Math.max(.001,size));
    return m;
}
function lean(R, x, z=0) {
    R.piv.rotation.x += x;
    R.piv.rotation.z += z;
}
function brace(R, t, w) {
    if (w > .01) {
        R.pose('ready',t / MS,0,0);
        R.model.scale.y *= 1 - .08*w;
    }
}
function tumble(R, t) {
    const s = pulse(t,0,990,180);
    lean(R,-1.18*s,.29*s);
    R.piv.position.y -= R.top*.13*s;
}
function ride(R,t,w) {
    brace(R,t,w);
    lean(R,.16*w,.08*w*Math.sin(t*.009));
}
function ducks(m,{land,e},t,A,B,j) {
    const size = pulse(t,0,e.dur,EDGE), dt = t - e.hit;
    const across = (t-e.hit)*.0024;
    for (const [k,lag] of [['mama',0],['baby',1],['little',2],['last',3]]) {
        const phase = t*.019-lag;
        const side = across + .75 - lag*.73;
        place(m[k],land,1.05+.12*Math.cos(phase),.08*Math.abs(Math.sin(phase)),side,size);
        m[k].rotation.y += Math.PI/2;
        m[k].rotation.z = Math.sin(phase)*.12;
        j[k].footL.rotation.x = Math.sin(phase)*.6;
        j[k].footR.rotation.x = -Math.sin(phase)*.6;
        j[k].wingL.rotation.x = j[k].wingR.rotation.x = Math.cos(phase)*.3;
        j[k].head.rotation.y = -.28*Math.cos(phase*.5);
    }
    place(m.sign,land,1.3,0,-1.85,size).rotation.y += 2.55;
    lean(A,-.42*pulse(dt,-90,740,170));
}
function seesaw(m,{land,e},t,A) {
    const dt = t - e.hit, size = pulse(t,0,e.dur,EDGE);
    const tilt = .22 - .61*ramp(dt,-120,120) + .39*ramp(dt,240,820);
    const pivot = offset(land,-1.24,.53,0);
    place(m.base,land,-1.24,0,0,size);
    place(m.beam,pivot,0,0,0,size).rotation.x = tilt;
    const fall = ramp(dt,-e.hit,0);
    place(m.die,pivot,-1.24,.11+Math.sin(tilt)*1.24+3.1*(1-fall)+.64*arc(dt/490),0,size);
    m.die.rotation.x = tilt - (1-fall)*Math.PI;
    m.die.rotation.z = (1-fall)*1.35;
    A.g.position.y += (.63-1.24*Math.sin(tilt))*pulse(dt,-310,330,260);
    lean(A,-.3*arc(dt/e.span));
}
function shoot(m,{e,fire,target,bounce,missEnd},t,A,B,j) {
    const reflect = e.kind === 'reflect', S = reflect ? A : B;
    const dt = t - e.hit, draw = pulse(t,30,e.fire+310,215);
    const aim = bounce || target;
    const yaw = Math.atan2(aim.x-fire.x,aim.z-fire.z);
    const base = runner(S);
    const turn = Math.atan2(Math.sin(yaw-base.yaw), Math.cos(yaw-base.yaw));
    S.g.rotation.y += turn*draw;
    brace(S,t,draw);
    lean(S,-.22*arc((t-e.fire)/290));
    base.yaw = yaw;
    place(m.gun,base,S.nose*.56,.16,.28,.79*draw);
    j.gun.barrel.position.z = -.16*arc((t-e.fire)/215);
    const muzzle = offset({...fire,yaw},S.nose*.56+.87,.56,.28);
    const v = unit((t-e.fire)/(e.hit-e.fire));
    const p = !reflect ? between(muzzle,target,v) : v < .5 ? between(muzzle,bounce,2*v) : between(bounce,target,2*v-1);
    place(m.ball,p,0,-.2+.23*arc(reflect ? (v*2)%1 : v),0,t >= e.fire && dt < 0 ? 1 : 0);
    if (missEnd && dt >= 0) {
        const k = unit(dt/370);
        place(m.ball,between(target,missEnd,k),0,-.2+.23*arc(k),0,1-ramp(k,.86,1));
    }
    if (reflect) {
        const shield = runner(B);
        shield.yaw = yaw + Math.PI;
        place(m.mirror,shield,0,0,0,pulse(t,e.fire-160,e.hit+180,155));
        if (m.glint) place(m.glint,bounce,0,0,0,arc((v-.45)/.36));
    }
    if (missEnd) {
        place(m.pop,missEnd,0,-.15,0,.68*arc((dt-340)/270));
        lean(A,.34*arc((dt+170)/430));
    } else {
        place(m.pop,target,0,-.32,0,1.3*arc((dt+30)/410));
        tumble(A,dt);
    }
}
function meteor(m,{e,land},t,A,B,j) {
    const dt = t-e.hit, v = unit(t/e.hit), rem = 1-v*v;
    const size = ramp(t,0,260)*(1-ramp(dt,0,220));
    const y = 3.5*rem;
    place(m.rock,land,1.9*rem,y,0,size);
    j.rock.coreSpin.rotation.z = TAU*v;
    place(m.tail,land,1.9*rem,y+1.03,0,size*(.94+.06*Math.cos(t*.047))).rotation.x = .47;
    const ground = place(m.crater,land,0,.016,0,pulse(t,0,e.dur,EDGE)*(.48+.52*v+.21*arc(dt/470)));
    ground.scale.y *= .04+.96*ramp(dt,0,105);
    tumble(A,dt);
}
function cart(m,{e,land,wheelAt},t,A,B,j) {
    const dt = t-e.hit, w = pulse(dt,-160,e.span,240), split = dt-e.span*CART_SPLIT;
    const body = runner(A);
    const p = between(land,body,ramp(dt,-180,0));
    const dir = dt<0 ? 0 : ramp(split,0,550);
    p.yaw = body.yaw;
    const size = pulse(t,0,e.hit+e.span+240,230);
    place(m.cart,p,dir*.6,0,0,size).rotation.z = -.23*dir;
    j.cart.looseWheel.visible = split < 0;
    for (const k of ['looseWheel','wheel0','wheel1','wheel2']) j.cart[k].rotation.x = dt > 0 ? dt*.027 : 0;
    place(m.flame,p,-1.11,.694,0,w*(.91+.09*Math.cos(t*.066)));
    const roll = Math.max(0,split)/MS;
    place(m.wheel,wheelAt(roll),.535,.14*Math.abs(Math.sin(roll*17)),.531+roll*.56,split >= 0 ? 1-ramp(t,e.dur-EDGE,e.dur) : 0);
    j.wheel.hub.rotation.x = roll*36;
    A.g.position.y += CART_DECK*w;
    ride(A,t,w);
    lean(A,0,-.21*dir*w);
}

function ufo(m,{e,dirt},t,A) {
    const dt = t-e.hit, p = runner(A);
    const fly = 1-ramp(t,0,e.hit*.82), away = ramp(dt,e.span*.75,e.span+510);
    const hull = offset(p,2.5*(fly+away),1.98+(p.y-dirt)*.5+1.15*(fly+away),0);
    const size = pulse(t,0,e.dur,EDGE);
    place(m.ship,hull,0,0,0,size).rotation.y += t*.003;
    place(m.alien,hull,0,.47,0,size).rotation.y += Math.sin(t*.006)*.5;
    const light = place(m.beam,hull,0,0,0,pulse(dt,-260,e.span+100,280));
    light.scale.y *= (hull.y-dirt)/2;
    lean(A,-.36*arc(dt/e.span),.19*Math.sin(dt*.008)*arc(dt/e.span));
}
function magnet(m,{e},t,A,B) {
    const dt = t-e.hit, size = pulse(t,0,e.dur,EDGE);
    const a = runner(A), b = runner(B);
    const from = between(a,b,0), end = between(a,b,1);
    place(m.magnet,from,.42,.25,0,size);
    place(m.sparks,end,-.32,.36,0,pulse(dt,-280,e.span,270)*(.93+.07*Math.cos(t*.043)));
    for (const [key,lag] of [['bolt',0],['link',1],['end',2]]) {
        const v = 1-((t/490+lag/3)%1);
        const p = between(from,end,v);
        place(m[key],p,0,.51+.25*arc(v),0,size*arc(v)*.81).rotation.z = TAU*v;
    }
    lean(A,.33*arc(dt/e.span));
}
function banana(m,{land,e,second},t,A,B) {
    const dt = t-e.hit, size = pulse(t,0,e.dur,EDGE);
    place(m.bunch,land,0,0,-1.26,size);
    place(m.cone,land,1.36,0,-1.26,size);
    place(m.peel,land,.18,.01,0,size).rotation.y += .8;
    const k = unit(dt/e.chain);
    const p = between(land,second,k);
    place(m.second,p,0,.74*arc(k),0,dt>=0?size:0).rotation.z = k*TAU;
    tumble(A,dt);
    tumble(B,dt-e.chain);
}
function fake(m,{e,land,width},t,A) {
    const dt = t-e.hit;
    const size = pulse(t,0,e.hit+1020,230);
    // 1개 레인을 중심으로 놓아 실제 결승 막과 구분. 리본이 풀리고 트로피가 튀어 나온다.
    const x = Math.min(.81,width/8);
    const gate = place(m.arch,land,0,0,0,size);
    gate.scale.x *= x;
    const ribbon = place(m.ribbon,land,0,.52*(1-ramp(dt,0,490)),0,size);
    ribbon.scale.x *= x*(1-ramp(dt,0,430));
    ribbon.rotation.z = .17*ramp(dt,0,350);
    place(m.cup,runner(A),.13,A.top+.19+.27*arc((dt+80)/710),0,pulse(dt,-120,e.span,230)).rotation.z = Math.sin(dt*.009)*.18;
}
function giant(m,{land,e},t,A,B) {
    const dt = t-e.hit, w = pulse(dt,-95,e.span,315);
    place(m.mushroom,land,0,.12+.09*Math.sin(t*.009),0,pulse(dt,-e.hit,140,210)).rotation.y += t*.003;
    A.model.scale.multiplyScalar(1+.84*w);
    A.propTop = A.crown*(1+.84*w)+.56*w;
    place(m.crown,runner(A),0,A.crown*(1+.84*w)+.08,0,w*1.35);
    const v = unit((dt-e.chain+120)/540);
    const shock = place(m.shock,runner(B),0,.02,0,v > 0 ? .24+1.44*v : 0);
    shock.scale.multiplyScalar(1-ramp(v,.78,1));
    lean(B,-.41*arc((dt-e.chain)/670),.37*arc((dt-e.chain)/630));
}
function portal(m,{e,land,exit},t,A) {
    const dt = t-e.hit, v = unit(dt/e.span);
    const n = pulse(dt,-e.hit,e.span*.44,310), f = pulse(dt,0,e.dur-e.hit,430);
    place(m.entry,land,0,0,0,n);
    place(m.exit,exit,0,0,0,f);
    const swirl = place(m.shards,runner(A),0,0,0,.98*arc(v));
    swirl.rotation.y += TAU*v;
    // 입구를 지날 때 몸을 접고 출구에서 원래 크기로. 경주 위치와 이름표는 계속 따라간다.
    A.model.scale.multiplyScalar(1-.84*pulse(v,0,1,.21));
}
function drone(m,{e,land,dirt},t,A,B,j) {
    const dt = t-e.hit, before = 1-ramp(t,0,e.hit), after = ramp(dt,e.span,e.span+530);
    const size = pulse(t,0,e.dur,EDGE);
    const p = dt < 0 ? land : runner(A);
    p.y = Math.max(p.y,dirt);
    const dock = offset(p,2.15*(before+after),2.66*(before+after),-.8*before+.62*after);
    place(m.drone,dock,0,0,0,size);
    for (let k=0;k<4;k++) j.drone['rotor'+k].rotation.y = t*.037*(k%2 ? 1 : -1);
    place(m.parcel,land,0,0,-1.29,size);
    place(m.remote,land,0,.74+.09*Math.cos(t*.008),-1.29,size).rotation.x = -.32;
    const w = pulse(dt,-210,e.span+150,240);
    A.g.position.y += DRONE_DECK*w;
    ride(A,t,w);
}
function skate(m,{e,land},t,A,B,j) {
    const dt = t-e.hit, w = pulse(dt,-170,e.span+130,230);
    const p = dt < 0 ? land : runner(A);
    const size = pulse(t,0,e.hit+e.span+200,240);
    const rise = .52*ramp(dt,-290,0)*(1-ramp(dt,0,540))+.32*arc(dt/560);
    place(m.ramp,land,-.91,0,0,pulse(t,0,e.hit+500,225));
    place(m.board,p,0,rise,0,size).rotation.x = -.23*arc((dt+300)/620);
    j.board.frontAxle.rotation.x = j.board.rearAxle.rotation.x = Math.max(0,dt)*.073;
    const cap = runner(A);
    A.g.position.y += BOARD_DECK*w+rise;
    A.propTop = A.crown+.32*w;
    place(m.helmet,cap,0,A.crown*.89+BOARD_DECK*w+rise,0,w);
    ride(A,t,w);
    lean(A,0,.21*w*Math.sin(dt*.006));
}
const actions = { ducks, seesaw, shot:shoot, meteor, cart, ufo, magnet, banana, fake, giant, portal, reflect:shoot, drone, skate };
