import { kit, paint as p } from './kit.js';

export function build(T) {
    const { part, egg, ring, cyl, box, finish } = kit(T);
    const arch = part('arch'), ribbon = part('ribbon'), cup = part('cup');
    box(arch,p.pink,0,2.57,0,8,.47,.254,.122);
    for (const s of [-1,1]) {
        const x = 3.84*s;
        cyl(arch,p.violet,x,.125,0,.27,.37,.25);
        cyl(arch,p.pink,x,1.37,0,.142,.142,2.42);
        for (let i=0;i<4;i++) cyl(arch,p.ivory,x,.537+.505*i,0,.145,.145,.15);
        egg(arch,p.gold,x,2.61,0,.271,.271,.271);
        for (const j of [-1,0,1]) egg(arch,[p.sky,p.yellow,p.red][j+1],x+j*.206,j===0?3.224:3,j*.12,.199,.267,.196);
    }
    for (let i=0;i<15;i++) {
        const x = (i-7)*.464;
        box(arch,i%2?p.ivory:p.violet,x,2.57,0,.22,.308,.268).rotation.z = -.29;
        cyl(arch,i%2?p.teal:p.gold,x,2.202,0,.219,0,.333,4).rotation.y = Math.PI/4;
    }
    box(ribbon,p.ivory,0,.125,0,8,.25,.024);
    for (let i=0;i<40;i++) {
        box(ribbon,p.pink,(i-19.5)*.2,i%2 ? .1875 : .0625,0,.2,.125,.035);
    }
    box(cup,p.navy,0,.054,0,.49,.108,.382,.034);
    cyl(cup,p.gold,0,.16,0,.052,.154,.115);
    cyl(cup,p.gold,0,.286,0,.114,.057,.187);
    cyl(cup,p.gold,0,.507,0,.303,.108,.342,24);
    ring(cup,p.yellow,0,.688,0,.3,.037).rotation.x = Math.PI/2;
    cyl(cup,0xb85f1c,0,.679,0,.261,.264,.011);
    for (const s of [-1,1]) {
        ring(cup,p.gold,.268*s,.506,0,.135,.035);
        egg(cup,p.red,0,.531,.236*s,.065,.079,.036);
    }
    return finish({arch,ribbon,cup});
}
