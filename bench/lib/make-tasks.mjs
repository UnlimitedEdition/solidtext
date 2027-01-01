// Writes tasks.json. Each task is described a second time, independently of both
// tools, as analytic solids: union of bodies, each minus its cuts. Probe points
// are sampled near every face of every solid and kept only when unambiguous.
import {writeFile} from 'node:fs/promises';

const box=(x0,x1,y0,y1,z0,z1)=>({k:'box',lo:[x0,y0,z0],hi:[x1,y1,z1]});
const rod=(p0,p1,r)=>({k:'rod',p0,p1,r});
const vrod=(x,z,y0,y1,r)=>rod([x,y0,z],[x,y1,z],r);
const prism=(pts,z0,z1)=>({k:'prism',pts,z0,z1});
const body=(solid,...cuts)=>({solid,cuts});

const sub=(a,b)=>a.map((v,i)=>v-b[i]), add=(a,b)=>a.map((v,i)=>v+b[i]), mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2], len=a=>Math.sqrt(dot(a,a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

function inside(s,p){
  if(s.k==='box')return p.every((v,i)=>v>s.lo[i]&&v<s.hi[i]);
  if(s.k==='rod'){
    const axis=sub(s.p1,s.p0),h=len(axis),u=mul(axis,1/h),d=sub(p,s.p0),t=dot(d,u);
    return t>0&&t<h&&len(sub(d,mul(u,t)))<s.r;
  }
  if(p[2]<=s.z0||p[2]>=s.z1)return false;
  let odd=false;
  for(let i=0,j=s.pts.length-1;i<s.pts.length;j=i++){
    const [ax,ay]=s.pts[i],[bx,by]=s.pts[j];
    if((ay>p[1])!==(by>p[1])&&p[0]<ax+(p[1]-ay)/(by-ay)*(bx-ax))odd=!odd;
  }
  return odd;
}
const solidAt=(bodies,p)=>bodies.some(b=>inside(b.solid,p)&&!b.cuts.some(c=>inside(c,p)));

function extent(s){
  if(s.k==='box')return [s.lo,s.hi];
  if(s.k==='prism'){
    const x=s.pts.map(p=>p[0]),y=s.pts.map(p=>p[1]);
    return [[Math.min(...x),Math.min(...y),s.z0],[Math.max(...x),Math.max(...y),s.z1]];
  }
  const u=mul(sub(s.p1,s.p0),1/len(sub(s.p1,s.p0)));
  const e=u.map(v=>s.r*Math.sqrt(Math.max(0,1-v*v)));
  return [s.p0.map((v,i)=>Math.min(v,s.p1[i])-e[i]),s.p0.map((v,i)=>Math.max(v,s.p1[i])+e[i])];
}
function boundsOf(list){
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const s of list){const [a,b]=extent(s);for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],a[i]);hi[i]=Math.max(hi[i],b[i]);}}
  return [lo,hi];
}

function candidates(s,m,out){
  const both=(p,n)=>{out.push(add(p,mul(n,m)),sub(p,mul(n,m)));};
  if(s.k==='box'){
    const along=i=>[s.lo[i]+m+1,(s.lo[i]+s.hi[i])/2,s.hi[i]-m-1];
    out.push([0,1,2].map(i=>(s.lo[i]+s.hi[i])/2));
    for(let a=0;a<3;a++){
      const [b,c]=[0,1,2].filter(i=>i!==a);
      for(const face of [s.lo[a],s.hi[a]])for(const u of along(b))for(const v of along(c)){
        const p=[];p[a]=face;p[b]=u;p[c]=v;const n=[0,0,0];n[a]=1;both(p,n);
      }
    }
  }else if(s.k==='rod'){
    const axis=sub(s.p1,s.p0),h=len(axis),u=mul(axis,1/h);
    let v=cross(u,Math.abs(u[0])<0.9?[1,0,0]:[0,1,0]);v=mul(v,1/len(v));const w=cross(u,v);
    const radial=Math.max(m,0.008*s.r);
    for(const t of [m+1,h/2,h-m-1]){
      const c=add(s.p0,mul(u,t));out.push(c);
      for(let k=0;k<8;k++){
        const a=k*Math.PI/4+0.06,n=add(mul(v,Math.cos(a)),mul(w,Math.sin(a)));
        for(const r of [s.r-radial,s.r+radial])out.push(add(c,mul(n,r)));
      }
    }
    for(const end of [s.p0,s.p1])for(const q of [end,add(end,mul(v,s.r/2)),add(end,mul(w,-s.r/2))])both(q,u);
  }else{
    const zs=[s.z0+m+1,(s.z0+s.z1)/2,s.z1-m-1];
    s.pts.forEach((a,i)=>{
      const b=s.pts[(i+1)%s.pts.length],d=[b[0]-a[0],b[1]-a[1]],l=Math.hypot(...d),n=[d[1]/l,-d[0]/l,0];
      for(const t of [0.04,0.25,0.5,0.75,0.96])for(const z of zs)both([a[0]+d[0]*t,a[1]+d[1]*t,z],n);
    });
    const [lo,hi]=extent(s);
    for(let i=1;i<8;i++)for(let j=1;j<8;j++)for(const z of [s.z0,s.z1])both([lo[0]+(hi[0]-lo[0])*i/8,lo[1]+(hi[1]-lo[1])*j/8,z],[0,0,1]);
  }
}

function checks({bodies,ghosts=[],m=3}){
  const [lo,hi]=boundsOf(bodies.map(b=>b.solid));
  const points=[];
  for(const b of bodies){candidates(b.solid,m,points);for(const c of b.cuts)candidates(c,m,points);}
  for(const g of ghosts)candidates(g,m,points);
  for(let i=0;i<7;i++)for(let j=0;j<7;j++)for(let k=0;k<7;k++)
    points.push([i,j,k].map((n,a)=>lo[a]+(hi[a]-lo[a])*(n+0.5+0.013*(a+1))/7));
  const seen=new Set(),result={bounds:[lo,hi].map(r=>r.map(v=>Math.round(v*1000)/1000+0)),inside:[],empty:[]};
  for(const raw of points){
    const p=raw.map(v=>Math.round(v*100)/100+0),key=p.join();
    if(seen.has(key))continue;seen.add(key);
    const here=solidAt(bodies,p);
    const clear=[0,1,2].every(a=>[-1,1].every(d=>{const q=[...p];q[a]+=d*0.7*m;return solidAt(bodies,q)===here;}));
    if(clear)result[here?'inside':'empty'].push(p);
  }
  return result;
}

const range=n=>Array.from({length:n},(_,i)=>i);
const ringAt=(n,radius)=>range(n).map(i=>[radius*Math.cos(2*Math.PI*i/n),radius*Math.sin(2*Math.PI*i/n)]);
const L=(name,value,changed)=>({name,kind:'length',default:value,changed});
const N=(name,value,changed)=>({name,kind:'count',default:value,changed});
const tasks=[];
const task=(id,tags,param,text,solid)=>tasks.push({id,tags,param,text,
  checks:{default:checks(solid(param.default)),changed:checks(solid(param.changed))}});

task('t01-wall-shelf',[],L('width',800,1100),
`A single flat shelf board. It is "width" long along X, 20 mm thick along Y and 250 mm deep along Z. The origin is at the centre of the bottom face. The parameter "width" (default 800 mm) changes the length along X only.`,
w=>({bodies:[body(box(-w/2,w/2,0,20,-125,125))]}));

task('t02-table',[],L('length',1200,1600),
`A table. The rectangular top is "length" long along X, 700 mm along Z and 30 mm thick, and its upper surface is 750 mm above the floor. Four square legs, 50 x 50 mm, run from the floor to the underside of the top. Each leg is set in so that its two outer faces are 40 mm inside the two nearest edges of the top. The origin is on the floor under the centre of the top. The parameter "length" (default 1200 mm) changes the length of the top; the legs stay 40 mm inside its edges.`,
w=>({bodies:[body(box(-w/2,w/2,720,750,-350,350)),
  ...[-1,1].flatMap(sx=>[-1,1].map(sz=>body(box(...[sx*(w/2-40),sx*(w/2-90)].sort((a,b)=>a-b),0,720,...[sz*310,sz*260].sort((a,b)=>a-b)))))]}));

task('t03-stool',[],L('height',450,600),
`A stool. The seat is a round disc, diameter 360 mm and 40 mm thick, whose upper surface is "height" above the floor. Four round legs, diameter 40 mm, stand vertically from the floor to the underside of the seat, with their axes at X = +/-100 mm and Z = +/-100 mm. The origin is on the floor under the centre of the seat. The parameter "height" (default 450 mm) changes the height of the upper surface of the seat.`,
h=>({bodies:[body(vrod(0,0,h-40,h,180)),...[-100,100].flatMap(x=>[-100,100].map(z=>body(vrod(x,z,0,h-40,20))))]}));

task('t04-mounting-plate',['holes'],L('width',200,300),
`A horizontal rectangular mounting plate, "width" along X, 120 mm along Z and 8 mm thick, with its bottom face on Y = 0 and centred on X and Z. Four round through holes of diameter 10 mm go vertically through it, one near each corner, each hole centre 15 mm from each of the two nearest edges. The origin is at the centre of the bottom face. The parameter "width" (default 200 mm) changes the size along X; the holes keep their distance from the edges.`,
w=>({bodies:[body(box(-w/2,w/2,0,8,-60,60),...[-1,1].flatMap(x=>[-1,1].map(z=>vrod(x*(w/2-15),z*45,-9,17,5))))]}));

task('t05-disc-with-bore',['holes'],L('diameter',160,220),
`A flat horizontal disc of outer diameter "diameter" and thickness 12 mm, with one central round through hole of diameter 60 mm along the Y axis. The origin is at the centre of the bottom face. The parameter "diameter" (default 160 mm) changes the outer diameter only.`,
d=>({bodies:[body(vrod(0,0,0,12,d/2),vrod(0,0,-10,22,30))]}));

task('t06-u-channel',[],L('length',1000,1500),
`A straight U-shaped channel running along X, "length" long, open at the top. Its flat bottom is 120 mm wide along Z and 6 mm thick. A 6 mm thick side wall stands along each long edge, flush with the outside of the bottom, reaching a total height of 60 mm measured from the underside of the bottom. The ends are open. The origin is at the centre of the underside. The parameter "length" (default 1000 mm) changes the length.`,
w=>({m:2.5,bodies:[body(box(-w/2,w/2,0,6,-60,60)),body(box(-w/2,w/2,0,60,-60,-54)),body(box(-w/2,w/2,0,60,54,60))]}));

task('t07-stairs',['count'],N('steps',5,8),
`A straight solid staircase with "steps" steps climbing towards +X. Every step rises 180 mm, is 280 mm long along X and 900 mm wide along Z. Each step is solid all the way down to the floor. The origin is on the floor, at the front face of the first step, centred across the width. The parameter "steps" (default 5) changes the number of steps.`,
n=>({bodies:range(n).map(i=>body(box(i*280,(i+1)*280,0,(i+1)*180,-450,450))),ghosts:[box(n*280,(n+1)*280,0,(n+1)*180,-450,450)]}));

task('t08-shelving',['count'],N('shelves',5,4),
`An open shelving unit, 800 mm wide overall along X (centred), 1800 mm high and 300 mm deep along Z (centred). It has two side panels 18 mm thick, full height and full depth, and "shelves" horizontal boards 18 mm thick and full depth that fit between the side panels. The lowest board rests on the floor, the upper face of the highest board is 1800 mm above the floor, and the gaps between neighbouring boards are all equal. There is no back panel. The origin is on the floor at the centre of the footprint. The parameter "shelves" (default 5) changes the number of boards.`,
n=>({bodies:[body(box(-400,-382,0,1800,-150,150)),body(box(382,400,0,1800,-150,150)),
  ...range(n).map(i=>body(box(-382,382,i*1782/(n-1),i*1782/(n-1)+18,-150,150)))]}));

task('t09-fence',['count'],N('posts',4,6),
`A straight fence running towards +X. It has "posts" square posts, 80 x 80 mm and 1200 mm high, whose axes are 1500 mm apart; the axis of the first post is at X = 0, Z = 0. Two horizontal rails run from the axis of the first post to the axis of the last post. Each rail is 100 mm high and 40 mm thick along Z, and is fixed against the +Z faces of the posts. The rail centres are 300 mm and 900 mm above the floor. The origin is on the floor at the axis of the first post. The parameter "posts" (default 4) changes the number of posts, and the rails follow.`,
n=>({bodies:[...range(n).map(i=>body(box(i*1500-40,i*1500+40,0,1200,-40,40))),
  ...[300,900].map(y=>body(box(0,(n-1)*1500,y-50,y+50,40,80)))]}));

task('t10-bolt-flange',['holes','count'],N('bolts',6,10),
`A horizontal flange disc of outer diameter 240 mm and thickness 18 mm, with a central through hole of diameter 90 mm along the Y axis. "bolts" through holes of diameter 16 mm, parallel to Y, are equally spaced on a circle of diameter 180 mm around the axis; the first one has its centre on the +X axis. The origin is at the centre of the bottom face. The parameter "bolts" (default 6) changes the number of bolt holes.`,
n=>({bodies:[body(vrod(0,0,0,18,120),vrod(0,0,-10,28,45),...ringAt(n,90).map(([x,z])=>vrod(x,z,-10,28,8)))]}));

task('t11-l-bracket',['holes'],L('width',80,120),
`An L-shaped bracket made of two 8 mm thick plates, both "width" wide along Z and centred on Z = 0. The base plate lies flat, covering X from 0 to 100 mm and Y from 0 to 8 mm. The upright plate covers X from 0 to 8 mm and Y from 0 to 120 mm. The base plate has two vertical through holes of diameter 9 mm with centres at X = 70 mm. The upright plate has two horizontal through holes of diameter 9 mm, running along X, with centres at Y = 90 mm. In both plates the hole centres are 20 mm in from each side edge measured along Z. The origin is at the outer corner of the L, on the floor, halfway across the width. The parameter "width" (default 80 mm) changes the width; the holes stay 20 mm from the side edges.`,
w=>({bodies:[body(box(0,100,0,8,-w/2,w/2),...[-1,1].map(s=>vrod(70,s*(w/2-20),-9,17,4.5)),rod([-9,90,-(w/2-20)],[17,90,-(w/2-20)],4.5),rod([-9,90,w/2-20],[17,90,w/2-20],4.5)),
  body(box(0,8,0,120,-w/2,w/2),...[-1,1].flatMap(s=>[vrod(70,s*(w/2-20),-9,17,4.5),rod([-9,90,s*(w/2-20)],[17,90,s*(w/2-20)],4.5)]))],m:2.4}));

task('t12-perforated-panel',['holes','count'],N('columns',6,10),
`A vertical perforated panel standing in the X-Y plane, 6 mm thick along Z (centred on Z = 0) and 230 mm high from Y = 0. It has round through holes of diameter 12 mm running along Z, arranged in 4 rows at heights Y = 40, 90, 140 and 190 mm and in "columns" columns spaced 50 mm apart. The panel is centred on X = 0, and its width is such that the centres of the outermost columns are 40 mm from the side edges. The origin is at the middle of the bottom edge. The parameter "columns" (default 6) changes the number of columns, and with it the width.`,
n=>{const w=80+50*(n-1);return {m:2,bodies:[body(box(-w/2,w/2,0,230,-3,3),...range(n).flatMap(i=>[40,90,140,190].map(y=>rod([-w/2+40+50*i,y,-9],[-w/2+40+50*i,y,9],6))))]};});

task('t13-pipe-rack',['count','holes'],N('pipes',5,3),
`A pipe rack carrying pipes. Two vertical square posts, 60 x 60 mm and 1000 mm high, have their axes at X = -570 mm and X = +570 mm, Z = 0. A beam 60 x 60 mm in section rests on top of the posts and runs along X from -600 to +600 mm. On the beam lie "pipes" horizontal pipes running along Z, each 800 mm long and centred on Z = 0, with outer diameter 100 mm and inner diameter 84 mm, hollow with open ends. Each pipe rests on the top of the beam. Neighbouring pipe axes are 180 mm apart, and the row of pipes is centred on X = 0. The origin is on the floor midway between the posts. The parameter "pipes" (default 5) changes the number of pipes.`,
n=>({m:2.5,bodies:[...[-570,570].map(x=>body(box(x-30,x+30,0,1000,-30,30))),body(box(-600,600,1000,1060,-30,30)),
  ...range(n).map(i=>{const x=(i-(n-1)/2)*180;return body(rod([x,1110,-400],[x,1110,400],50),rod([x,1110,-420],[x,1110,420],42));})]}));

task('t14-spoked-wheel',['holes','count'],N('spokes',6,8),
`A spoked wheel standing in the X-Y plane with its axle direction along Z. The rim is a ring of outer diameter 600 mm and inner diameter 540 mm, 40 mm thick along Z. The hub is a round piece of diameter 100 mm, 60 mm long along Z, with a central through hole (bore) of diameter 30 mm. "spokes" round rods of diameter 20 mm lie in the middle plane of the wheel, point radially, are equally spaced, and each runs from radius 40 mm to radius 280 mm; the first one points towards +X. The rim, the hub and the spokes are all centred on the plane Z = 0. The origin is at the centre of the wheel. The parameter "spokes" (default 6) changes the number of spokes.`,
n=>({m:3,bodies:[body(rod([0,0,-20],[0,0,20],300),rod([0,0,-40],[0,0,40],270)),body(rod([0,0,-30],[0,0,30],50),rod([0,0,-45],[0,0,45],15)),
  ...ringAt(n,1).map(([c,s])=>body(rod([40*c,40*s,0],[280*c,280*s,0],10)))]}));

task('t15-pipe-spool',['holes'],L('length',500,800),
`A vertical pipe spool with a flange at each end, "length" high overall. The pipe has outer diameter 114 mm and inner diameter 102 mm. Each flange is a disc of outer diameter 220 mm and thickness 18 mm with a central through hole of diameter 102 mm and 8 bolt holes of diameter 18 mm equally spaced on a circle of diameter 180 mm, the first bolt hole centred on the +X side. One flange occupies the bottom 18 mm and the other the top 18 mm of the overall height; the pipe runs between them, and the inside is open from end to end. The origin is at the centre of the bottom face of the lower flange. The parameter "length" (default 500 mm) changes the overall height.`,
h=>{const bolt=(y)=>ringAt(8,90).map(([x,z])=>vrod(x,z,y-10,y+28,9));return {m:2.4,bodies:[
  ...[0,h-18].map(y=>body(vrod(0,0,y,y+18,110),vrod(0,0,y-10,y+28,51),...bolt(y))),body(vrod(0,0,18,h-18,57),vrod(0,0,0,h,51))]};});

task('t16-cabinet',['condition'],L('width',600,400),
`A floor cabinet, "width" wide along X (centred), 720 mm high, with a carcass 500 mm deep along Z (from Z = -250 to Z = +250). The carcass has two side panels 18 mm thick, full height and full depth; a bottom panel and a top panel 18 mm thick and full depth that fit between the sides, the bottom one on the floor and the top one ending at 720 mm; and a back panel 6 mm thick, flush with the rear, filling the space between the sides and between bottom and top. A door is fitted only if "width" is at least 500 mm: a single 18 mm thick panel covering the whole front, as wide as the cabinet and 720 mm high, mounted in front of the carcass (from Z = +250 to Z = +268). Below 500 mm there is no door and the front is open. The origin is on the floor at the centre of the carcass footprint. The parameter "width" (default 600 mm) changes the width.`,
w=>{const door=box(-w/2,w/2,0,720,250,268);return {m:2.4,bodies:[body(box(-w/2,-w/2+18,0,720,-250,250)),body(box(w/2-18,w/2,0,720,-250,250)),
  body(box(-w/2+18,w/2-18,0,18,-250,250)),body(box(-w/2+18,w/2-18,702,720,-250,250)),body(box(-w/2+18,w/2-18,18,702,-250,-244)),...(w>=500?[body(door)]:[])],ghosts:[door]};});

task('t17-workbench',['condition'],L('length',1500,2400),
`A workbench. The top is "length" long along X, 700 mm along Z and 40 mm thick, with its upper surface 900 mm above the floor. Four square legs, 60 x 60 mm, run from the floor to the underside of the top, flush with the ends and the long edges of the top. If "length" is more than 1800 mm, two further legs of the same kind are added halfway along the bench (centred on X = 0), also flush with the long edges. The origin is on the floor under the centre of the top. The parameter "length" (default 1500 mm) changes the length of the bench.`,
w=>{const mid=[-1,1].map(s=>box(-30,30,0,860,...[s*350,s*290].sort((a,b)=>a-b)));return {bodies:[body(box(-w/2,w/2,860,900,-350,350)),
  ...[-1,1].flatMap(x=>[-1,1].map(z=>body(box(...[x*w/2,x*(w/2-60)].sort((a,b)=>a-b),0,860,...[z*350,z*290].sort((a,b)=>a-b))))),
  ...(w>1800?mid.map(s=>body(s)):[])],ghosts:mid};});

task('t18-platform',['condition'],L('height',600,1200),
`A working platform. The deck is 1500 mm along X, 1000 mm along Z and 40 mm thick, and its upper surface is "height" above the floor. Four square legs, 60 x 60 mm, run from the floor to the underside of the deck, flush with its corners. If "height" is 1000 mm or more, a guard rail is added along the long edge on the -Z side: three square uprights 40 x 40 mm standing on the deck and rising 1000 mm above its upper surface, flush with that edge, with their axes at X = -730, 0 and +730 mm, and a square rail 40 x 40 mm lying on top of the uprights, running from X = -750 to X = +750 mm, also flush with that edge. The origin is on the floor under the centre of the deck. The parameter "height" (default 600 mm) changes the height of the deck surface.`,
h=>{const rail=[...[-730,0,730].map(x=>box(x-20,x+20,h,h+1000,-500,-460)),box(-750,750,h+1000,h+1040,-500,-460)];return {bodies:[body(box(-750,750,h-40,h,-500,500)),
  ...[-750,690].flatMap(x=>[-500,440].map(z=>body(box(x,x+60,0,h-40,z,z+60)))),...(h>=1000?rail.map(s=>body(s)):[])],ghosts:rail};});

task('t19-gable-wall',[],L('rise',800,1200),
`A flat gable end wall standing in the X-Y plane, 100 mm thick along Z (centred on Z = 0). It is 3000 mm wide along X (centred). Both side edges are 2000 mm high, and from their tops two straight sloping edges meet in a point above the middle, at a height of 2000 mm plus "rise". A rectangular doorway 900 mm wide and 1800 mm high, centred on X = 0 and starting at floor level, is cut right through the wall. The origin is on the floor at the middle of the wall. The parameter "rise" (default 800 mm) changes the height of the point above the side edges.`,
r=>({bodies:[body(prism([[-1500,0],[-450,0],[-450,1800],[450,1800],[450,0],[1500,0],[1500,2000],[0,2000+r],[-1500,2000]],-50,50))]}));

task('t20-hall-frame',['count'],N('bays',3,5),
`The bare steel frame of a hall that extends towards +Z. It has "bays" + 1 identical cross frames spaced 4000 mm apart along Z, the first centred on Z = 0. Each cross frame has two vertical columns of 200 x 200 mm section, 3000 mm high, with their axes at X = -3900 and X = +3900 mm, and a beam on top of them that is 200 mm thick along Z, 300 mm high, and runs from X = -4000 to X = +4000 mm. Two longitudinal beams of 100 x 100 mm section rest on top of the cross beams, with their axes at X = -3900 and X = +3900 mm, running from Z = 0 to the Z position of the last cross frame. The origin is on the floor, midway between the columns of the first frame. The parameter "bays" (default 3) changes the number of bays.`,
n=>({bodies:[...range(n+1).flatMap(i=>[body(box(-4000,-3800,0,3000,i*4000-100,i*4000+100)),body(box(3800,4000,0,3000,i*4000-100,i*4000+100)),body(box(-4000,4000,3000,3300,i*4000-100,i*4000+100))]),
  ...[-3900,3900].map(x=>body(box(x-50,x+50,3300,3400,0,n*4000)))],m:3}));

const rows=tasks.map(t=>JSON.stringify(t));
await writeFile(new URL('../tasks.json',import.meta.url),
  '{"version":1,"units":"mm","tolerance":{"bounds_mm":1},"tasks":[\n'+rows.join(',\n')+'\n]}\n');
for(const t of tasks)console.log(t.id,...['default','changed'].map(s=>t.checks[s].inside.length+'/'+t.checks[s].empty.length));
