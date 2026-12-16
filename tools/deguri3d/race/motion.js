// Pose from absolute time only, including on a backwards seek. Root supplies
// Blender -> glTF: in the local bone frame +Z is up and -Y is forward.
import * as THREE from 'three';

const {sin, cos, PI} = Math;
const TAU = 2 * PI;
// Strides per unit of `cycles`. Two legs, the pig and the turtle bounce twice a
// stride, so they step slower than the gallopers. Far slower than the ground
// goes by, on purpose: fast steps and a big bounce made viewers queasy (user, 2026-12-16).
export const CADENCE={penguin:.31,panda:.3,cat:.46,ribbonpig:.35,rabbit:.44,hamster:.3,raccoon:.46,hedgehog:.32,turtle:.34,pufferfish:.4};
const BOUNCE=.15;   // share of the trunk's full bounce and swing kept in the run
export const STRIDE=.68;
const fract = x => x - Math.floor(x);
const ease = x => x*x*(3-2*x);

// Crouch, launch, rotate in the air, absorb the landing, then pose.
// Jump duration, height, number of turns and optional rebound height.
const VICTORY={
  penguin:[.72,.31,1,0], cat:[.61,.29,-1,0], panda:[.51,.17,0,0],
  ribbonpig:[.48,.17,0,.115], rabbit:[.85,.41,1,.105],
  hamster:[.56,.225,-1,.126], raccoon:[.75,.32,-1,0],
  hedgehog:[.76,.36,0,0], turtle:[.38,.086,0,0]
};
const ramp=t=>ease(THREE.MathUtils.clamp(t,0,1));
const parabola=t=>Math.max(0,4*t*(1-t));

// Project each rigid foot's actual vertices (including outline) onto its
// sagittal plane. Only the lower convex chain can ever meet the track.
function sole(model, joint, pivot) {
  const points = [];
  model.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    const {position,skinIndex} = mesh.geometry.attributes;
    if (mesh.skeleton.bones[skinIndex.getX(0)] !== joint) return;
    for (let i=0; i<position.count; ++i)
      points.push([-position.getZ(i)-pivot.y, position.getY(i)-pivot.z]);
  });
  points.sort((a,b) => a[0]-b[0] || a[1]-b[1]);
  const hull = [];
  for (const p of points) {
    if (hull.length && hull[hull.length-1][0]===p[0]) continue;
    while (hull.length>1) {
      const a=hull[hull.length-2], b=hull[hull.length-1];
      if ((b[0]-a[0])*(p[1]-a[1]) > (p[0]-a[0])*(b[1]-a[1])) break;
      hull.pop();
    }
    hull.push(p);
  }
  return hull;
}

export function makeMotion(model,id,index=0) {
  const rabbit=id==='rabbit', hamster=id==='hamster';
  const fish=id==='pufferfish', tiny=id==='hedgehog', raccoon=id==='raccoon';
  const shell=id==='turtle';
  const penguin=id==='penguin', cat=id==='cat';
  const pig=id==='ribbonpig', quad=pig||cat||rabbit||raccoon||shell;
  const biped=!quad&&!fish, gallop=cat||raccoon;
  const joints={};
  model.traverse(o => { if (o.isBone) joints[o.name]=o; });
  const {Body : body, Head : head, Tail : tail}=joints;
  const origin=body.position.clone();
  const bunny=rabbit && joints.Torso && {
    head:head.position.clone(), tail:tail.position.clone(),
    bow:joints.slot_neck.position.clone()
  };
  const legs=[], arms=[];
  for (const side of [-1,1]) {
    const suffix=side<0?'_L':'_R';
    for (const front of [false,true]) {
      if(fish&&!front)continue;
      const bone=joints[(front?'Arm':'Leg')+suffix];
      if (front && !quad) {
        arms.push({side,bone});
      } else {
        const pivot=bone.position.clone().add(origin);
        legs.push({side,front,bone,pivot,hull : sole(model,bone,pivot)});
      }
    }
  }
  // Share one expression across the four lane-specific pose functions.
  let brows=head.getObjectByName('SprintBrows');
  if(hamster && !brows){
    brows=new THREE.Group();
    brows.name='SprintBrows';
    brows.visible=false;
    const ink=new THREE.MeshBasicMaterial({color:0x38180d});
    const line=new THREE.SphereGeometry(1,16,10);
    for(const side of [-1,1]){
      const brow=new THREE.Mesh(line,ink);
      brow.position.set(side*.127,-.157,.307);
      brow.scale.set(.049,.012,.010);
      brow.rotation.set(0,-side*.36,side*.44,'ZYX');
      brows.add(brow);
    }
    head.add(brows);
  }
  const neck=hamster && head.position.clone();
  const inverse=new THREE.Quaternion(), angle=new THREE.Euler();
  const start=index*2.39996;

  // Solve in the track frame first, then undo the parent bounce and lean.
  // The supporting foot moves backwards at constant speed through stance.
  function plant(leg, reach, lift, pitch, width=1) {
    const {bone,pivot,hull}=leg;
    const c=cos(pitch), s=sin(pitch);
    let floor=Infinity;
    for (let i=0; i<hull.length; ++i)
      floor=Math.min(floor, s*hull[i][0]+c*hull[i][1]);
    bone.position.set(pivot.x*width, pivot.y-reach-pivot.z*s, lift-floor)
      .sub(body.position).applyQuaternion(inverse);
    bone.quaternion.setFromEuler(angle.set(pitch,0,0)).premultiply(inverse);
  }

  // calm (0..1) scales the trunk's bounce and swing while running; the lean stays.
  return function pose(mode,time,cycles,intensity,load=intensity,calm=1) {
    calm*=BOUNCE;
    const effort=THREE.MathUtils.clamp(intensity,0,1);
    const running=mode==='run', ready=mode==='ready', tired=mode==='rest', win=mode==='win';
    const breath=time*(tired ? 8.4 : ready ? 10 : 3.8)+start;
    const wave=sin(breath);
    const phase=cycles*CADENCE[id]+start/TAU;
    const a=TAU*phase;
    const sway=cos(a), pulse=sin(a)**2;
    // Keep the round hull on course. The fan sweeps sideways while the
    // pectorals open on recovery and feather back on the power stroke.
    if(fish){
      const stroke=running?a:time*(win?9:ready?7:tired?4:3.6)+start;
      const glide=running?time*3.1+start:time*2.6+start;
      const power=running?.72+.28*effort:win?.69:.36;
      // As speed builds, tuck the fins and let the tail drive a steady dive.
      const tuck=running?THREE.MathUtils.smoothstep(effort,.34,.87):0;
      const drift=1-tuck;
      const fan=sin(stroke-.9);
      const salute=win?ease(THREE.MathUtils.clamp(time/.42,0,1)):0;
      const leap=win?sin(PI*Math.min(1,time/.78))**2:0;
      const bank=win?.13*sin(time*3.2)+.32*leap:.057*power*sin(stroke-.42);
      body.position.copy(origin);
      body.position.x+=.024*power*sin(stroke)*drift;
      body.position.z+=.102-.055*tuck+.037*sin(glide)*drift+.086*salute+.185*leap;
      body.rotation.set(.32*tuck-.032*cos(glide)*drift-.14*salute-.12*leap,bank*drift,
        .061*power*sin(stroke)*drift+.19*salute*sin(time*2.4),'ZXY');
      head.rotation.set(0,0,0);
      tail.rotation.set(.12*cos(stroke-.65)*drift-.17*tuck,.15*power*cos(stroke)*drift,
        (.94-.49*tuck)*power*fan);
      for(const {side,bone} of arms){
        const paddle=stroke+side*.38;
        const sweep=(-.13+.38*power*sin(paddle))*drift+.31*tuck;
        const lift=.31+.62*power*cos(paddle-.22)*drift;
        bone.scale.setScalar(1+.09*power+.28*salute-.06*tuck);
        bone.rotation.set(.35*power*sin(paddle+.48)*drift,
          -side*(lift*(1-salute)+salute*(1.27+.17*sin(paddle))),
          side*(sweep*(1-salute)-.43*salute),'ZYX');
      }
      return;
    }
    let jump=0, sink=0, up=0, firstHop=0, rebound=0, poseHold=0;
    const root=joints.Root;
    root.rotation.set(-PI/2,0,0);
    root.position.set(0,0,0);
    if(win){
      const [duration,height,turns,bounce]=VICTORY[id];
      const u=(time-.21)/duration, landed=time-.21-duration;
      firstHop=parabola(u);
      rebound=bounce?parabola((landed-.14)/.39):0;
      jump=firstHop+rebound;
      up=height*firstHop+bounce*rebound;
      sink=parabola(time/.21)+parabola(landed/.14)+(bounce?.6*parabola((landed-.53)/.17):0);
      poseHold=ramp((landed-(bounce?.53:0))/.29);
      const turn=TAU*ramp(u);
      // Land at a slight angle to show the raccoon's striped tail.
      root.rotation.z=turns*turn+(raccoon?.62*ramp(u):0);
      if(tiny){
        // Rotate about the centre of the curled hedgehog, not its soles.
        const radius=.38+up;
        root.rotation.x+=turn;
        root.position.set(0,radius*(1-cos(turn)),-radius*sin(turn));
      }
    }
    let x=0, z=0, pitch=0, roll=0, yaw=0;
    let nod=0, tilt=0, look=0, wag=time*5+start, spread=0, pump=0;
    // Hind feet push off, the spine extends, then the front feet catch the landing.
    const hop=rabbit && running ? Math.max(0,(fract(phase)-.29)/.71) : 0;
    const arc=4*hop*(1-hop)*calm;
    const stretch=arc*(.78+.22*effort);
    // One flight per gallop, two short flights per alternating stride.
    const bound=gallop ? Math.max(0, (.35-sway)/1.35) : 0;
    const air=biped ? Math.max(0,1-((fract(phase*2)-.5)/.31)**2) : 0;
    const spring=hamster?1:penguin?.72:tiny?.78:.85;
    const rise=calm*(biped ? air*spring*(.075+.042*effort) : bound*(.101+.044*effort));
    if(hamster){
      brows.visible=ready || (running && load>.4);
      const extension=running ? calm*(.075*air-.055*(1-pulse))*(.65+.35*effort) : ready ? -.07 : 0;
      head.position.copy(neck);
      head.position.z+=extension*.45;
      head.position.y-=running ? .04*load+.031*calm*air : 0;
      head.scale.set(1-extension*.50,1+extension*.35,1+extension*.65);
    }
    if(bunny){
      const sweep=running ? .47+.17*load+.14*sin(TAU*hop-.7) : ready ? .30 : 0;
      joints.Ear_L.rotation.y=joints.Ear_R.rotation.y=0;
      joints.Ear_L.rotation.x=-sweep;
      joints.Ear_R.rotation.x=-sweep*(running?1.09:1);
      joints.Torso.scale.set(1,1+.29*stretch,1-.09*stretch);
      head.position.copy(bunny.head);
      head.position.y-=.089*stretch;
      head.position.z-=.056*stretch;
      tail.position.copy(bunny.tail);
      tail.position.y+=.078*stretch;
      tail.position.z+=.055*stretch;
      joints.slot_neck.position.copy(bunny.bow);
      joints.slot_neck.position.y-=.078*stretch;
    }
    if (running) {
      const drive=.72+.28*effort;
      // Pitch the trunk about the hip. The feet are solved independently below.
      // The neck counters only part of the dive so the eyes still lead the run.
      const lean=load*(shell?.093:rabbit?.06:gallop?(cat?.135:.094):tiny?.215:hamster?.39:penguin?.335:biped?.31:.173);
      if(rabbit){
        z=-.019+.168*arc*drive;
        pitch=-.235*sin(TAU*hop)+.014*stretch;
        nod=-.68*pitch+.04*sin(a);
      }else if(shell){
        // Short diagonal pushes with a small rebound under the shell.
        x=-.016*sway;
        z=-.003+.037*calm*pulse*drive;
        pitch=.018+.041*sin(2*a-.55);
        roll=-.052*cos(a+.18);
        yaw=.073*sin(a-.3);
        nod=.058*sin(2*a-.85)-pitch-.046*load;
      }else if(gallop){
        // Hind-foot push tips the chest up, then the shoulders lead down.
        x=.008*sin(a);
        z=-.021+.044*calm*(1-sway)*.5+rise;
        pitch=.04-.165*drive*sin(a);
        roll=.034*sin(a-.33);
        yaw=.041*sin(a+.6);
        nod=-.66*pitch+.038*cos(a-.35);
      } else if (pig) {
        x=.012*sway;
        z=-.005+(.031+.013*effort)*calm*pulse;
        pitch=.038+.044*sin(2*a-.8);
        roll=.057*sway;
        yaw=.056*sin(a);
        nod=-.015*sin(2*a);
      } else {
        // Fast alternating strides. Keep the flippers open and let the
        // heavier heads counter the forward pitch without losing eye line.
        x=-(penguin?.026:.015)*sway;
        z=.006+.034*calm*pulse*spring+rise;
        pitch=(hamster?.19:tiny?.112:.135)+.069*spring*cos(2*a-.55);
        roll=(penguin?.094:tiny?.037:.051)*sway;
        yaw=.10*sin(a-.24);
        spread=(penguin?.54:.16)+.045*pulse;
        pump=-(hamster?.64:penguin?.74:.59)*drive*sin(a-.16);
        nod=-.69*pitch+.045*sin(2*a-.7);
      }
      x*=calm; pitch*=calm; roll*=calm; yaw*=calm; nod*=calm;
      pitch+=lean;
      nod-=lean*(penguin ? .34 : hamster ? .66 : biped ? .43 : cat ? .62 : .10);
      // Keep the chest clear of the track as the hip rolls forward.
      z+=load*(cat ? -.021 : pig ? -.009 : penguin ? .077 : tiny ? .016 : biped ? -.006 : 0);
      if(penguin){
        // Sweep both flippers back into the slipstream between beats.
        spread-=.34*load;
        pump*=1-.24*load;
      }else if(biped){
        pump*=1+.29*load;
      }
      tilt=-roll*(penguin ? .44 : .55);
      look=-yaw*.61;
      wag=a+(pig ? 2*a : 0);
    } else if (win) {
      const cheer=sin(time*5.6), wavePaw=sin(time*12);
      z=up-(penguin?.012:.024)*sink+.006*poseHold*cheer;
      pitch=.11*sink-.09*jump;
      nod=-.08*jump+.03*cheer;
      wag=time*12;
      if(penguin){
        spread=.46+1.05*jump+poseHold*(.85+.34*wavePaw);
        roll=.12*poseHold*cheer;
        tilt=-roll*.5;
      }else if(cat){
        // Land on three paws and beckon with the right one.
        roll=-.075*poseHold;
        tilt=.19*poseHold;
        look=.12*cheer;
        wag=time*4;
      }else if(id==='panda'){
        spread=.22+.61*jump+poseHold*(.38+.16*cheer);
        roll=.085*poseHold*cheer;
        nod-=.095*poseHold;
      }else if(pig){
        roll=.21*(firstHop-rebound);
        yaw=.155*poseHold*cheer;
        pitch-=.105*poseHold;
        wag=time*21;
      }else if(rabbit){
        joints.Ear_L.rotation.x=-.77*jump+.18*sink+.12*poseHold*cheer;
        joints.Ear_R.rotation.x=-.56*jump+.24*sink-.09*poseHold*cheer;
        joints.Ear_L.rotation.y=-.23*jump;
        joints.Ear_R.rotation.y=.23*jump;
        tilt=.14*poseHold;
        nod-=.1*poseHold;
      }else if(hamster){
        spread=.24+.32*jump+.20*poseHold;
        pump=.42*poseHold*wavePaw;
        roll=.09*poseHold*cheer;
        tilt=-.14*poseHold*cheer;
      }else if(raccoon){
        roll=.15*jump;
        yaw=.035*poseHold;
        look=-.53*poseHold;
        tilt=.13*poseHold;
      }else if(tiny){
        spread=.14+.29*poseHold;
        nod=.29*jump-.14*poseHold;
        tilt=.12*poseHold;
      }else if(shell){
        const bow=poseHold*(1-ramp((time-1.05)/.54));
        nod=.51*bow-.24*poseHold;
        tilt=.15*poseHold*sin(time*3);
        pitch=.09*bow-.035*poseHold;
        look=.21*poseHold*sin(time*3);
      }
    } else {
      // Shift weight, glance around, or brace low for the start signal.
      const glance=sin(time*1.69+start);
      const shift=sin(time*2.3+start);
      x=shift*(ready ? .008 : .013);
      z=(ready ? (penguin?-.007:-.023) : tired ? (penguin?-.001:-.009) : .003)
        +wave*(tired ? .009 : ready ? .004 : .006);
      pitch=ready ? (shell ? .065 : penguin ? .117 : .149)+.012*wave : tired ? .077+.027*wave : .013*wave;
      roll=shift*(ready ? .023 : .039);
      yaw=.027*glance;
      nod=ready ? -.104 : tired ? .101+.051*sin(breath-.8) : -.018+.032*wave;
      tilt=.056*shift;
      look=glance*(ready ? .036 : tired ? .062 : .175);
      spread=ready ? .33+.035*wave : tired ? .055+.045*wave : .083+.065*wave;
      pump=ready ? .22 : .065*shift;
      wag=breath*(ready ? 1.45 : .91);
    }
    if(hamster && ready){
      pitch=.32+.024*wave;
      nod=-.24;
      pump=.51;
      z=-.032;
    }
    body.position.copy(origin);
    body.position.x+=x;
    body.position.z+=z;
    body.rotation.set(pitch,roll,yaw,'ZXY');
    inverse.copy(body.quaternion).invert();
    head.rotation.set(nod,tilt,look,'ZXY');
    tail.rotation.set((cat ? .25 : .12)*sin(wag+.8),.09*cos(wag), (cat ? .38 : .23)*sin(wag));
    if(running&&raccoon)tail.rotation.set(-.37-.23*bound+.17*sin(a-.54),.07*sway,.23*sin(a-.45));
    if(win && raccoon)tail.rotation.set(-.44-.21*jump,0,.36+.35*sin(time*6));
    if(win && cat)tail.rotation.x-=.67;
    if(cat && running){
      tail.rotation.x-=.71*load;
      tail.rotation.z-=.32*load;
    }
    for (const {side,bone} of arms) {
      const raise=biped && !penguin && win ? -.18-.39*jump-poseHold*(id==="panda"?.95:hamster?.59:.22) : ready ? -.21 :
        running && penguin ? .58*load : 0;
      bone.rotation.set(side*pump+raise,-side*spread,side*spread*.15,'YXZ');
    }
    for (const leg of legs) {
      const {side,front,pivot}=leg;
      if(win && front && (cat||rabbit||raccoon)){
        const salute=cat&&side>0?poseHold:0;
        const lift=.066*jump+salute*(.128+.027*sin(time*12));
        const reach=(rabbit?.097:.061)*jump+.079*salute;
        plant(leg,reach,up+lift,-.42*jump-.68*salute);
        continue;
      }
      if (!running) {
        const kick=jump*(quad?(front ? .055:-.055) : side*.042);
        plant(leg,kick,up+jump*(quad ? .022 : .013),-kick*2.5);
        continue;
      }
      if(rabbit){
        // Pull the paired paws in under the belly between bounds.
        const gather=1-stretch;
        const reach=(front?.146:-.237)*stretch+(front?-.032:.044)*gather-.021*sin(a-.8);
        const lift=.168*arc*(.72+.28*effort)+(front?0:.036*stretch**4)+.03*Math.max(0,(front?1:-1)*sin(a));
        const kick=(front?-.41:2.22)*stretch;
        plant(leg,reach,lift,kick,.83+.055*stretch);
        continue;
      }
      if(shell){
        const t=fract(phase+(side<0?.5:0)-(front?.45:0)+.26);
        const stance=.55-.066*effort;
        const swing=Math.max(0,(t-stance)/(1-stance));
        const lift=sin(PI*swing)**2;
        const reach=(.082+.024*effort)*(1-2*(t-ease(swing))/stance);
        plant(leg,reach,(.056+.021*effort)*lift,-.22*reach/.106+.12*sin(TAU*swing));
        continue;
      }
      if(gallop){
        // A staggered catch, followed by the hind pair. Pitch each shank
        // around its shoulder so the paw unfurls without detaching.
        const beat=a+(front?.60:-.60)+side*.11;
        const reach=-(.144+.055*effort)*sin(beat);
        const fold=Math.max(0,.49-.51*cos(beat));
        const lift=rise+fold*(front?.054:.095);
        plant(leg,reach,lift,-.95*reach/pivot.z);
        continue;
      }
      if(biped){
        // Paw reaches forward, sweeps under the hip and kicks back.
        const step=-side*sin(a);
        const recovery=Math.max(0,-side*sway);
        const stride=hamster?1:penguin?.97:tiny?.90:.91;
        const reach=(penguin?.045:.018)+(.145+.044*effort)*step*stride;
        plant(leg,reach,rise+(penguin?.052:.099)*stride*recovery*recovery,(-.69*step+.42*recovery)*stride);
        continue;
      }
      // Pig trots in diagonal pairs.
      const stance=.405-.045*effort;
      const t=fract(phase+((side>0)!==front?.5:0)+stance*.5);
      const swing=Math.max(0,(t-stance)/(1-stance));
      const drive=.74+.26*effort;
      const reach=.056*drive*(1+.37*load)*(1-2*(t-ease(swing))/stance);
      plant(leg,reach,.061*drive*sin(PI*swing)**2,-.93*reach/pivot.z);
    }
  };
}
