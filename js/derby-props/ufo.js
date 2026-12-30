import { kit, paint as p } from './kit.js';

export function build(T) {
    const { part, box, cyl, egg, ring, finish } = kit(T);
    const ship = part('ship'), alien = part('alien');
    cyl(ship,p.violet,0,.207,0,.99,.55,.28,24);
    cyl(ship,p.navy,0,.115,0,.568,.409,.18,24);
    cyl(ship,p.mint,0,.03,0,.423,.386,.06,24);
    cyl(ship,p.teal,0,.43,0,.533,.99,.174,24);
    ring(ship,p.gold,0,.352,0,.952,.059).rotation.x = Math.PI/2;
    const bubble = part('canopy',ship,0,.501,0,true,.28);
    egg(bubble,0x249bde,0,0,0,.527,.375,.527);
    ring(ship,p.ivory,0,.526,0,.53,.037).rotation.x = Math.PI/2;
    egg(ship,0xeeffff,-.207,.756,.228,.168,.051,.09).rotation.z = .53;
    for (let i=0;i<12;i++) {
        const a = i*Math.PI/6;
        egg(ship,i%2?p.pink:p.yellow,.863*Math.cos(a),.455,.863*Math.sin(a),.073,.056,.073);
    }
    // 상단이 비행접시 아래와 닿는 원점이다. 흡입광 안에서도 이름표와 몸이 보이게 한다.
    const beam = part('beam',null,0,0,0,true,.225);
    cyl(beam,0x3bffd6,0,-1,0,.333,.976,2,28);
    const hoops = part('lightBands',beam,0,0,0,true,.73);
    for (const d of [.26,1,1.95]) ring(hoops,p.mint,0,-d,0,.33+d*.324,.023).rotation.x = Math.PI/2;
    egg(alien,0x97e953,0,.212,0,.316,.212,.247);
    for (const s of [-1,1]) {
        egg(alien,p.ink,.116*s,.224,.208,.063,.087,.037).rotation.z = -.33*s;
        egg(alien,p.ivory,.108*s,.252,.247,.017,.025,.013);
        cyl(alien,p.teal,.167*s,.418,0,.019,.023,.196,8).rotation.z = -.43*s;
        egg(alien,p.gold,.205*s,.506,0,.057,.057,.057);
    }
    box(alien,p.ink,0,.128,.23,.084,.022,.022,.009);
    return finish({ship,beam,alien});
}
