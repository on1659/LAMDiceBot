// Paint each 128 px sprite once. Broad rims keep the silhouette at 14 px.
export function drawMotif(ctx,id){
  const tau=Math.PI*2;
  ctx.save();
  ctx.clearRect(0,0,128,128);
  ctx.translate(64,64);
  ctx.lineJoin=ctx.lineCap='round';
  function gradient(...colors){
    const g=ctx.createLinearGradient(-14,-48,14,48);
    colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));
    return g;
  }
  function paint(path,fill,edge,width=8){
    const p=typeof path==='string'?new Path2D(path):path;
    if(fill){ctx.fillStyle=fill;ctx.fill(p)}
    if(edge){ctx.strokeStyle=edge;ctx.lineWidth=width;ctx.stroke(p)}
  }
  function disc(r,fill,edge,width=8,x=0,y=0){
    const p=new Path2D();
    p.arc(x,y,r,0,tau);
    paint(p,fill,edge,width);
  }
  function radial(count,outer,inner=outer){
    const p=new Path2D();
    for(let i=0;i<count*2;i++){
      const a=i*Math.PI/count,r=i%2?inner:outer;
      p.lineTo(r*Math.sin(a),-r*Math.cos(a));
    }
    p.closePath();
    return p;
  }
  switch(id){
    case 'turtle':
      paint(radial(3,54),gradient('#f6ff76','#81ec28','#06b568'),'#08775a');
      paint(radial(3,34),gradient('#87d716','#0cad4e'),'#eaff8c',7);
      paint('M-17 -9 L0 -19 L17 -9',null,'#caff69',7);
      break;
    case 'penguin':{
      const crystal=new Path2D();
      for(let i=0;i<6;i++){
        const a=tau*i/6;
        crystal.moveTo(0,0);crystal.lineTo(50*Math.sin(a),-50*Math.cos(a));
        for(const d of [-1,1]){
          crystal.moveTo(27*Math.sin(a),-27*Math.cos(a));
          crystal.lineTo(43*Math.sin(a+d*.39),-43*Math.cos(a+d*.39));
        }
      }
      paint(crystal,null,'#0099dc',17);
      paint(crystal,null,'#eaffff',7);
      disc(10,'white');
      break;
    }
    case 'cat':
      paint('M8 -54 L42 -54 L11 -12 L45 -12 L-25 54 L-9 9 L-45 9 Z',
        gradient('#ffddff','#bb74ff','#7738ff'),'#6620c8',9);
      paint('M14 -45 L24 -45 L-7 -4 L5 -4 L-22 0 Z','white');
      break;
    case 'panda':
      paint('M-43 43 Q-63 -4 -33 -53 Q6 -5 -43 43Z',
        gradient('#e6ff64','#83d82d','#008b4e'),'#005e3d');
      paint('M-42 42 Q-18 -26 54 -23 Q33 45 -42 42Z',
        gradient('#f1ff5d','#99ee32','#05ae56'),'#005e3d');
      paint('M-45 50 Q-14 17 26 -4 M-43 40 L-35 -18',null,'#087648',6);
      break;
    case 'ribbonpig':
      paint('M0 51 C-21 35 -56 13 -54 -18 C-52 -49 -21 -57 0 -31 C21 -57 52 -49 54 -18 C56 13 21 35 0 51Z',
        gradient('#ffdfed','#ff7eb5','#ff3068'),'#d91d62');
      paint('M-39 -12 Q-38 -30 -22 -30',null,'white',10);
      break;
    case 'rabbit':{
      const blossom=new Path2D();
      for(let i=0;i<5;i++){
        const a=i*tau/5;
        const petal=new Path2D('M0 5 Q-39 -28 -11 -54 L0 -43 L11 -54 Q39 -28 0 5 Z');
        blossom.addPath(petal,new DOMMatrix().rotate(a*180/Math.PI));
      }
      paint(blossom,null,'#ee6090',9);
      paint(blossom,'#fff3fb');
      disc(18,'#ff93ae');disc(10,'#ffe571');
      break;
    }
    case 'raccoon':
      disc(53,gradient('#fff896','#ffcb19','#ef8623'),'#aa531d');
      disc(40,gradient('#ffbe19','#ffef76'),'#fff6ad',6);
      paint(radial(5,32,16),'#863823');
      paint('M-40 -22 Q-32 -38 -15 -43',null,'white',7);
      break;
    case 'hedgehog':
      paint('M-31 27 L-23 -49 L4 -9 L48 -51 L26 26 L-16 52Z',
        gradient('#fff19b','#ff9421','#ff530b'),'#c63b14');
      paint('M-12 36 L32 -27 L15 21Z','#fff78f');
      paint('M-17 -25 L-20 20 L-7 6Z','white');
      break;
    case 'pufferfish':
      disc(53,gradient('#91ffffaa','#30ccff26','#367cf780'),'#008fda');
      disc(46,null,gradient('#fff','#61fffb','#e6b6ff'),7);
      paint('M-33 -11 Q-28 -28 -11 -32',null,'white',11);
      paint('M7 35 Q25 33 32 14',null,'#9dfffc',7);
      disc(6,'white',null,0,-33,7);
      break;
  }
  ctx.restore();
}
