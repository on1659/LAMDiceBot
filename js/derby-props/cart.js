import { kit, paint as p } from './kit.js';

export function build(T) {
    const { part, box, egg, cyl, ring, finish } = kit(T);
    const cart = part('cart'), tire = 0x392634, cherry = 0xb11e18;
    box(cart,p.ink,0,.305,0,.82,.115,1.42,.045);
    box(cart,cherry,0,.375,0,.95,.14,1.54,.05);
    box(cart,0xf29a45,0,.435,0,.86,.05,1.44,.018);
    for (const s of [-1,1]) {
        box(cart,p.red,.427*s,.531,0,.1,.288,1.5,.042);
        box(cart,p.gold,.43*s,.669,0,.112,.067,1.56,.027);
        box(cart,p.ivory,.481*s,.526,0,.024,.194,.46);
        for (let k=-2;k<=2;k++) box(cart,p.ink,.496*s,.526+(k%2 ? .043 : -.043),k*.086,.01,.086,.086);
        for (const z of [-.661,.661]) {
            box(cart,p.teal,.486*s,.565,z,.028,.21,.08);
            egg(cart,p.ivory,.502*s,.624,z,.011,.023,.023);
        }
        egg(cart,p.gold,.3*s,.54,.788,.107,.107,.057);
        egg(cart,p.ivory,.3*s,.54,.818,.079,.079,.052);
    }
    box(cart,p.red,0,.57,-.683,.89,.36,.136,.045);
    box(cart,p.red,0,.496,.661,.916,.302,.253,.083);
    box(cart,p.gold,0,.331,.783,1,.118,.167,.052);
    box(cart,p.ink,0,.48,.792,.32,.102,.038,.016);
    function roll(hub,s,y,detached=false) {
        const axle = (c,x,r,d) => { cyl(hub,c,x*s,y,0,r,r,d,20).rotation.z = Math.PI/2; };
        axle(tire,0,.29,.15);
        ring(hub,tire,.068*s,y,0,.248,.042).rotation.y = Math.PI/2;
        axle(p.ink,.078,.225,.04);
        axle(p.gold,.101,.177,.027);
        ring(hub,p.yellow,.119*s,y,0,.156,.019).rotation.y = Math.PI/2;
        for (let j=0;j<3;j++) {
            const a = j*2*Math.PI/3;
            egg(hub,cherry,.114*s,y+.102*Math.cos(a),.102*Math.sin(a),.009,.031,.031);
        }
        egg(hub,p.teal,.126*s,y,0,.04,.077,.077);
        egg(hub,p.ivory,.156*s,y,0,.019,.04,.04);
        if (detached) {
            // 빠진 바퀴는 반대편에서도 안쪽 허브가 보인다.
            axle(p.gold,-.081,.164,.031);
            ring(hub,p.ink,-.1,y,0,.115,.025).rotation.y = Math.PI/2;
            egg(hub,p.teal,-.106,y,0,.034,.075,.075);
            egg(hub,p.ivory,-.128,y,.039,.016,.025,.025);
        }
    }
    let i=0;
    for (const z of [-.535,.535]) for (const s of [-1,1]) {
        roll(part(i===3?'looseWheel':'wheel'+i,cart,s*.531,.29,z),s,0);
        i++;
    }
    const wheel = part('wheel'), flame = part('flame',null,0,0,0,true);
    roll(part('hub',wheel,0,.29,0),1,0,true);
    const jet = (c,z,r,d) => { cyl(cart,c,0,.694,z,r,r,d).rotation.x = Math.PI/2; };
    jet(p.red,-.77,.2,.33);
    jet(p.gold,-.84,.213,.071);
    jet(p.ink,-.96,.189,.177);
    jet(p.teal,-1.05,.235,.073);
    jet(p.ink,-1.09,.185,.018);
    jet(p.yellow,-1.101,.128,.018);
    cyl(flame,p.orange,0,0,-.4,0,.18,.8).rotation.x = -Math.PI/2;
    for (const s of [-1,1]) cyl(flame,p.yellow,.112*s,0,-.242,0,.092,.484).rotation.x = -Math.PI/2;
    return finish({cart,wheel,flame});
}
