// Conservative time-invariant framing bounds for rigid animated part trees.
// Each animated axis is allowed its full circle independently: a conservative superset
// of the actual correlated trajectory. Static scenes return the existing exact AABB.
// AABB propagation runs from leaf to root (Rx, then Ry, then Rz, followed by translation).
const cache=new WeakMap();
function axisBox(bounds,axis,angle,spinning){
  const [lo,hi]=bounds;
  if(spinning){
    const others=[0,1,2].filter(i=>i!==axis);
    const r=Math.hypot(...others.map(i=>Math.max(Math.abs(lo[i]),Math.abs(hi[i]))));
    const a=lo.slice(),b=hi.slice();
    for(const i of others){a[i]=-r;b[i]=r}
    return [a,b];
  }
  if(angle%360===0)return bounds;
  const d=(angle%360)*Math.PI/180,c=Math.cos(d),s=Math.sin(d);
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let mask=0;mask<8;mask++){
    const [x,y,z]=[0,1,2].map(i=>mask&(1<<i)?hi[i]:lo[i]);
    const p=axis===0?[x,y*c-z*s,y*s+z*c]:axis===1?[x*c+z*s,y,-x*s+z*c]:[x*c-y*s,x*s+y*c,z];
    for(let i=0;i<3;i++){min[i]=Math.min(min[i],p[i]);max[i]=Math.max(max[i],p[i])}
  }
  return [min,max]
}
export function motionBounds(snapshot){
  if(!snapshot.animated)return snapshot.bounds;
  const prior=cache.get(snapshot);if(prior)return prior;
  const min=snapshot.bounds[0].slice(),max=snapshot.bounds[1].slice();
  for(const part of snapshot.parts){
    if(!part.transforms.some(t=>t.spin.some(v=>v!==0)))continue; // initial AABB already covers static parts
    let bounds=part.stats.bounds;
    for(let j=part.transforms.length-1;j>=0;j--){
      const tr=part.transforms[j];
      for(let axis=0;axis<3;axis++)bounds=axisBox(bounds,axis,tr.rotate[axis],tr.spin[axis]!==0);
      bounds=bounds.map(v=>v.map((x,i)=>x+tr.at[i]));
    }
    for(let i=0;i<3;i++){min[i]=Math.min(min[i],bounds[0][i]);max[i]=Math.max(max[i],bounds[1][i])}
  }
  for(let i=0;i<3;i++){
    const margin=Math.max(1,Math.abs(min[i]),Math.abs(max[i]))*1e-10;
    min[i]-=margin;max[i]+=margin;
    if(!Number.isFinite(min[i])||!Number.isFinite(max[i]))throw new Error('Invalid animation envelope');
  }
  const result=Object.freeze([Object.freeze(min),Object.freeze(max)]);
  cache.set(snapshot,result);return result;
}
