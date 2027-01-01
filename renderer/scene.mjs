// Poses, world bounds and picking for the viewer.
const isTriple = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const TAU = Math.PI * 2;
function problem(text, part) {
  return Object.assign(new Error(text), {code:'K3_PLAN', line:part?.line || 1, column:part?.column || 1});
}

function rigid(t,time) {
  const radians = (angle,index) => ((angle + time*t.spin[index])%360)*TAU/360;
  const [a,b,c] = t.rotate.map(radians);
  const u=Math.cos(a), v=Math.sin(a), s=Math.cos(b), h=Math.sin(b), f=Math.cos(c), g=Math.sin(c);
  return [f*s,g*s,-h,0, f*h*v-g*u,g*h*v+f*u,s*v,0,
          f*h*u+g*v,g*h*u-f*v,s*u,0, ...t.at,1];
}

export function multiply(a,b) {
  const m = new Array(16);
  for (let j=0;j<16;j+=4) {
    for (let i=0;i<4;i++)
      m[j+i] = a[i]*b[j] + a[4+i]*b[j+1] + a[8+i]*b[j+2] + a[12+i]*b[j+3];
  }
  return m;
}

export function transformPoint(m,p) {
  const [x,y,z] = p;
  return [m[0]*x + m[4]*y + m[8]*z + m[12],
          m[1]*x + m[5]*y + m[9]*z + m[13],
          m[2]*x + m[6]*y + m[10]*z + m[14]];
}

export function pose(part,time=0) {
  if (!Number.isFinite(time) || Math.abs(time)>1e9) throw problem('Time outside the supported range.',part);
  let m=null;
  for (const tr of part.transforms) {
    const next=rigid(tr,time);
    m=m ? multiply(m,next) : next;
  }
  return m;
}

function extents(bounds,m) {
  const [l,h]=bounds;
  const c=transformPoint(m,l.map((x,i)=>(x+h[i])/2));
  const half=l.map((x,i)=>(h[i]-x)/2);
  const radius=c.map((_,i)=>Math.abs(m[i])*half[0] + Math.abs(m[i+4])*half[1] + Math.abs(m[i+8])*half[2]);
  return [c.map((x,i)=>x-radius[i]), c.map((x,i)=>x+radius[i])];
}

export function frameAt(snapshot,time=0) {
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  const items=snapshot.parts.map(part=>{
    const model=pose(part,time);
    const bounds=extents(part.stats.bounds,model);
    for(let i=0;i<3;i++){
      min[i]=Math.min(min[i],bounds[0][i]);
      max[i]=Math.max(max[i],bounds[1][i]);
    }
    return {part,model,bounds};
  });
  return {items,time,bounds:[min,max]};
}

// Transform the ray into each part's local coordinates. The transpose of the
// rotational block is its inverse; no scale or shear is part of a transform.
function transposeVector(m,[x,y,z]){
  return [m[0]*x+m[1]*y+m[2]*z, m[4]*x+m[5]*y+m[6]*z, m[8]*x+m[9]*y+m[10]*z];
}
function slab([lo,hi],o,d,far) {
  let near=0;
  for(let k=0;k<3;k++){
    if (Math.abs(d[k])<1e-14) {
      if(o[k]<lo[k]-1e-10||o[k]>hi[k]+1e-10)return false;
      continue;
    }
    const a=(lo[k]-o[k])/d[k], b=(hi[k]-o[k])/d[k];
    near=Math.max(near,Math.min(a,b));far=Math.min(far,Math.max(a,b));
    if(near>far+1e-9)return false;
  }
  return true;
}

function hit(a,b,c,o,d) {
  const ax=b[0]-a[0],ay=b[1]-a[1],az=b[2]-a[2],bx=c[0]-a[0],by=c[1]-a[1],bz=c[2]-a[2];
  const px=d[1]*bz-d[2]*by,py=d[2]*bx-d[0]*bz,pz=d[0]*by-d[1]*bx;
  const det=ax*px+ay*py+az*pz;
  if(det<=1e-13*Math.hypot(ax,ay,az)*Math.hypot(bx,by,bz))return Infinity;
  const tx=o[0]-a[0],ty=o[1]-a[1],tz=o[2]-a[2];
  const u=(tx*px+ty*py+tz*pz)/det;
  if(u < -1e-10 || u>1+1e-10)return Infinity;
  const qx=ty*az-tz*ay,qy=tz*ax-tx*az,qz=tx*ay-ty*ax;
  const v=(d[0]*qx+d[1]*qy+d[2]*qz)/det;
  if(v < -1e-10 || u+v>1+1e-10)return Infinity;
  const depth=(bx*qx+by*qy+bz*qz)/det;
  return depth>=0?depth:Infinity;
}

export function pickFrame(frame,origin,direction) {
  if(!isTriple(origin)||!isTriple(direction)||Math.hypot(...direction)===0)
    throw new Error('A finite ray with a nonzero direction is required.');
  const length=Math.hypot(...direction);
  const ray=direction.map(x=>x/length);
  let best=Infinity,id=null;
  for(const {part,model:m,bounds} of frame.items){
    if(!slab(bounds,origin,ray,best))continue;
    const o=transposeVector(m,origin.map((v,i)=>v-m[12+i])), d=transposeVector(m,ray);
    const {positions:p,indices:q}=part.mesh;
    for(let i=0;i<q.length;i+=3){
      const t=hit(p[q[i]],p[q[i+1]],p[q[i+2]],o,d);
      if(t<best-1e-8 || (Math.abs(t-best)<=1e-8 && part.id<id)){
        best=t;id=part.id;
      }
    }
  }
  return id;
}
