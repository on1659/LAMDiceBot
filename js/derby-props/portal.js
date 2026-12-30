import { kit, paint as p } from './kit.js';

export function build(T) {
    const { part, egg, ring, box, shape, finish } = kit(T);
    function gate(out) {
        const root = part(out?'exit':'entry'), band = part('halo',root,0,1.115,0,true);
        const dark = out?p.teal:p.violet, bright = out?p.mint:p.pink;
        ring(root,dark,0,1.115,0,.96,.112,32);
        ring(band,bright,0,0,0,.856,.033,32);
        for (const s of [-1,1]) {
            ring(band,p.ivory,0,0,.111*s,.961,.021,32);
            box(root,dark,.376*s,.094,0,.327,.188,.438,.046);
        }
        // 안쪽으로 모이는 분홍 화살표, 바깥으로 흩어지는 민트 보석
        for(let i=0;i<8;i++){
            const a=i*Math.PI/4, x=Math.sin(a), y=Math.cos(a);
            if(out) {
                shape(band,p.yellow,new T.OctahedronGeometry(.109),x*.979,y*.979,0,1,1.22,1.76).rotation.z = -a;
            } else {
                for (const s of [-1,1]) {
                    box(band,bright,x*.979+s*.062*y,y*.979-s*.062*x,0,.074,.222,.272,.034).rotation.z = -.742*s-a;
                }
            }
        }
        return root;
    }
    const shards = part('shards',null,0,0,0,true);
    for (let j=0;j<10;j++) {
        const a = j*Math.PI/5, r=j%2 ? .64 : .451;
        const x=r*Math.sin(a), y=.762+r*Math.cos(a), z=.21*Math.sin(3*a);
        if(j%2) shape(shards,p.mint,new T.OctahedronGeometry(.103),x,y,z,.76,1.18,.79).rotation.z = -a;
        else egg(shards,p.pink,x,y,z,.056,.142,.056).rotation.z = -a;
    }
    return finish({entry:gate(false),exit:gate(true),shards});
}
