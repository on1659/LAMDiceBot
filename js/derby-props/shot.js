import { kit, paint as p } from './kit.js';

// 두 경주 사건은 같은 장난감 발사기를 쓴다. 반사판과 튕긴 불꽃은 reflect에서만 만든다.
export function toys({part, box, egg, cyl, ring}) {
    const gun = part('gun'), ball = part('ball'), pop = part('pop', null,0,0,0,true);
    const barrel = part('barrel', gun,0,.51,0);
    function tube(parent, color, y, z, r, length) {
        cyl(parent,color,0,y,z,r,r,length,20).rotation.x = Math.PI/2;
    }
    box(gun,p.navy,0,.246,0,.216,.438,.22,.062).rotation.x = .26;
    box(gun,p.sky,0,.05,-.056,.245,.1,.26,.042);
    for (const y of [.162,.242]) box(gun,p.blue,0,y,(y-.246)*.26,.228,.042,.238,.018).rotation.x = .26;
    egg(gun,p.orange,0,.287,.154,.068,.091,.074);
    box(gun,p.blue,0,.507,.245,.455,.448,.864,.129);
    box(gun,p.sky,0,.343,.49,.371,.15,.359,.066);
    box(gun,p.navy,0,.701,.138,.236,.103,.405,.047);
    box(gun,p.gold,0,.806,.136,.294,.246,.633,.119);
    tube(gun,p.orange,.806,-.165,.112,.088);
    tube(gun,p.red,.806,-.199,.099,.043);
    for (const s of [-1,1]) {
        egg(gun,p.navy,.222*s,.507,.026,.026,.129,.129);
        egg(gun,p.sky,.239*s,.507,.026,.023,.103,.103);
        egg(gun,p.ivory,.259*s,.545,-.004,.007,.029,.039);
        for (let j=0;j<2;j++) for (const k of [-1,1]) {
            box(gun,j?p.gold:p.ivory,.229*s,.507+k*.048,.293+j*.158,.023,.161,.066,.009).rotation.x = -k*.7;
        }
    }
    tube(barrel,p.navy,0,.746,.181,.368);
    for (const z of [.718,.811]) tube(barrel,p.sky,0,z,.198,.043);
    tube(barrel,p.red,0,.926,.252,.087);
    tube(barrel,p.orange,0,1.001,.265,.123);
    tube(barrel,p.gold,0,.966,.269,.037);
    tube(barrel,p.ink,0,1.064,.211,.009);
    ring(barrel,p.orange,0,0,1.061,.231,.039);
    ring(barrel,p.gold,0,0,1.079,.203,.012);
    egg(ball,0xff1c2c,0,.20,0,.20,.20,.20);
    cyl(ball,p.ivory,0,.2,0,.201,.201,.044,24).rotation.x = -.43;
    for (const y of [-.027,.027]) ring(ball,p.gold,0,.2+y*.91,-y*.417,.195,.008).rotation.x = Math.PI/2-.43;
    for (const s of [-1,1]) egg(ball,p.ivory,s*.152,.324,-.045,.021,.03,.048);
    // 발사 때 짧게 커지는 별꽃 모양 장난감 바람 고리
    ring(pop,p.gold,0,.417,0,.253,.045);
    for (let j=0;j<10;j++) {
        const a = j*Math.PI/5;
        egg(pop,j%2?p.orange:p.ivory,.337*Math.sin(a),.417+.337*Math.cos(a),0,.049,j%2 ? .08 : .135,.057).rotation.z = -a;
    }
    return {gun,ball,pop};
}

export function build(T) {
    const k = kit(T);
    return k.finish(toys(k));
}
