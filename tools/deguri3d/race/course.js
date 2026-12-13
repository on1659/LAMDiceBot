// Offline exhibition. Distances are authored samples, never a game result generator.
export const LENGTH=72, FIRST=18, CLOSE=20.1, COUNT=2.4;
const SAMPLES=[
 [0,0,0,0,0],
 [1.6,4.4,5.2,4.0,4.8],
 [3.6,12.1,14.6,12.8,11.7],
 [5.8,20.8,22.6,23.7,20.3],
 [8.3,31.2,30.4,32.6,33.9],
 [11.0,43.4,43,41.3,42.2],
 [13.2,51.2,52.8,52.3,50.5],
 [15.3,58.4,60.7,59.2,61.5],
 [16.8,65.9,66.8,64.6,65.1],
 [17.6,69.85,70.0,68.45,68.7],
 [18,72,71.64,70.39,70.78]
];
const HEATS=[[0,1,2,3],[2,3,1,0],[1,2,0,3],[3,0,1,2]];
const SPEED=[5.375,4.1,4.85,5.2];
export const clamp=v=>Math.min(1,Math.max(0,v));
export function smooth(a,b,t){const u=clamp((t-a)/(b-a));return u*u*(3-2*u)}
export function buildHeat(round){
 return HEATS[round%HEATS.length].map((role,i)=>{
  const col=role+1, velocity=SPEED[role], finish=FIRST+(LENGTH-SAMPLES.at(-1)[col])/velocity;
  const path=SAMPLES.map(([t],j,rows)=>{
    const a=rows[j-1],b=rows[j+1];
    const slope=!j?0:!b?velocity:(b[col]-a[col])/(b[0]-a[0]);
    return [t,rows[j][col],slope];
  });
  function distance(t){
    if(t<=0)return 0;
    if(t>=finish){
      const stop=role===0?1.51:1.12,dt=Math.min(stop,t-finish);
      return LENGTH+velocity*dt*(1-.5*dt/stop);
    }
    if(t>=FIRST)return LENGTH+velocity*(t-finish);
    const k=path.findIndex(row=>row[0]>t);
    const [t0,p0,v0]=path[k-1],[t1,p1,v1]=path[k];
    const dt=t1-t0,u=(t-t0)/dt;
    return p0+(p1-p0)*u*u*(3-2*u)+dt*u*(1-u)*(v0*(1-u)-v1*u);
  }
  return {finish,distance,lane:(i-1.5)*1.4};
 });
}
