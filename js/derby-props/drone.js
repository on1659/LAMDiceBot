import { kit, paint as p } from './kit.js';

export function build(T) {
    const { part, box, egg, cyl, ring, finish } = kit(T);
    const drone = part('drone'), remote = part('remote'), parcel = part('parcel');
    box(drone,p.ivory,0,.222,0,.94,.245,1.07,.109);
    box(drone,p.teal,0,.327,0,.753,.066,.866,.031);
    box(drone,p.ink,0,.195,.505,.675,.165,.124,.056);
    for (const s of [-1,1]) {
        box(drone,p.gold,.155*s,.359,0,.089,.005,.606).rotation.y = s*.367;
        box(drone,p.navy,.304*s,.049,0,.089,.098,.842,.039);
        egg(drone,p.sky,.177*s,.2,.564,.059,.05,.029);
        box(drone,p.ink,0,.182,0,.115,.139,2.465,.049).rotation.y = Math.PI/4*s;
    }
    for (let i=0;i<4;i++) {
        const x=i%2 ? .848 : -.848, z=i<2?-.848:.848;
        cyl(drone,p.blue,x,.181,z,.147,.137,.217);
        ring(drone,p.sky,x,.271,z,.388,.037).rotation.x = Math.PI/2;
        const rotor=part('rotor'+i,drone,x,.29,z);
        egg(rotor,p.navy,0,0,0,.354,.031,.082);
        egg(rotor,p.gold,0,.03,0,.084,.064,.084);
        for (const s of [-1,1]) egg(rotor,p.ivory,.29*s,0,0,.056,.028,.05);
    }
    box(remote,p.navy,0,.166,0,.604,.332,.147,.073);
    box(remote,p.ivory,0,.181,.056,.489,.225,.073,.036);
    for (const s of [-1,1]) {
        egg(remote,p.ink,.148*s,.176,.103,.079,.079,.033);
        egg(remote,s<0?p.red:p.sky,.143*s,.18,.145,.055,.055,.039);
        cyl(remote,p.navy,.196*s,.399,0,.018,.023,.273,8).rotation.z = -.259*s;
        egg(remote,p.gold,.228*s,.53,0,.046,.046,.046);
    }
    box(parcel,0xe79c49,0,.253,0,.612,.494,.558,.041);
    box(parcel,p.ivory,0,.253,0,.117,.506,.564);
    box(parcel,p.red,0,.253,0,.62,.506,.075);
    for (const s of [-1,1]) ring(parcel,p.red,.08*s,.552,0,.068,.023,12);
    return finish({drone,remote,parcel});
}
