// Grades one submission. Usage:
//   node grade.mjs <task-id> <file.solid | file.mjs>
// SOLIDTEXT_ROOT selects the Solidtext implementation (default: the directory above bench).
// The submission runs in a child process; the checks run here.
import {readFile} from 'node:fs/promises';
import {readFileSync,realpathSync,writeSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,resolve,join,extname,basename} from 'node:path';

const here=dirname(fileURLToPath(import.meta.url));
const geoRoot=()=>realpathSync(process.env.SOLIDTEXT_ROOT||join(here,'..'));
// The child receives the resolved path; it may not resolve links itself.
const TIMEOUT_MS=20000, MAX_TRIANGLES=400000;

// ---------------------------------------------------------------- child process
function errorText(e,file){
  if(e&&typeof e==='object'){
    let where='';
    if(Number.isInteger(e.line))where=' line '+e.line+' column '+e.column+':';
    else{
      const name=basename(file).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      const m=new RegExp(name+':(\\d+)(?::(\\d+))?').exec(e.stack||'');
      if(m)where=' line '+m[1]+(m[2]?' column '+m[2]:'')+':';
    }
    return (e.code||e.name||'Error')+where+' '+e.message;
  }
  return 'Error: '+String(e);
}

async function geoRunner(file){
  const root=process.env.SOLIDTEXT_ROOT,load=p=>import(pathToFileURL(join(root,p)));
  const {compile}=await load('compiler/compiler.mjs'),{build,frameAt,transformPoint}=await load('runtime/scene.mjs');
  const source=await readFile(file,'utf8');
  const triangles=text=>{
    const snapshot=build(compile(text));
    return frameAt(snapshot,0).items.map(({part,model})=>({
      positions:part.mesh.positions.flatMap(p=>transformPoint(model,p)),indices:Array.from(part.mesh.indices)}));
  };
  return {
    first(){triangles(source);},
    run(param,value){
      const entry=compile(source).params.find(p=>p.name===param.name);
      if(!entry)return {meshes:triangles(source),missingParam:true};
      const unit={length:'mm',angle:'deg'}[entry.kind]??'';
      const text=source.slice(0,entry.start)+value+unit+source.slice(entry.end);
      return {meshes:triangles(text),declared:entry.value};
    }
  };
}

async function threeRunner(file){
  const THREE=await import('three');
  const module=await import(pathToFileURL(file));
  if(typeof module.build!=='function')throw new Error('The module does not export a function named build.');
  async function meshes(params){
    const root=await module.build(THREE,params);
    if(!root?.isObject3D)throw new Error('build() did not return an Object3D.');
    root.updateMatrixWorld(true);
    const out=[];let total=0;
    root.traverseVisible(o=>{
      if(o.isBatchedMesh)throw new Error('BatchedMesh is not supported by the grader.');
      if(!o.isMesh)return;
      const g=o.geometry,position=g.attributes.position;
      if(!position)return;
      const all=g.index?Array.from(g.index.array):Array.from({length:position.count},(_,i)=>i);
      const start=g.drawRange.start,end=Math.min(all.length,start+g.drawRange.count);
      const indices=all.slice(start,end-(end-start)%3);
      const copies=o.isInstancedMesh?o.count:1;
      total+=copies*indices.length/3;
      if(total>MAX_TRIANGLES)throw new Error('More than '+MAX_TRIANGLES+' triangles.');
      const v=new THREE.Vector3(),instance=new THREE.Matrix4(),world=new THREE.Matrix4();
      for(let c=0;c<copies;c++){
        world.copy(o.matrixWorld);
        if(o.isInstancedMesh){o.getMatrixAt(c,instance);world.multiply(instance);}
        const positions=[];
        for(let i=0;i<position.count;i++){
          v.fromBufferAttribute(position,i).applyMatrix4(world);
          if(!Number.isFinite(v.x+v.y+v.z))throw new Error('A vertex position is not a finite number.');
          positions.push(v.x,v.y,v.z);
        }
        out.push({positions,indices});
      }
    });
    if(!total)throw new Error('The returned object contains no triangles.');
    return out;
  }
  let defaults;
  return {
    async first(param){defaults=await meshes({[param.name]:param.default});},
    async run(param,value,stage){return {meshes:stage==='default'?defaults:await meshes({[param.name]:value})};}
  };
}

async function worker(file,param){
  const warnings=[];
  for(const k of ['log','info','debug'])console[k]=()=>{};
  for(const k of ['warn','error'])console[k]=(...a)=>{if(warnings.length<10)warnings.push(a.map(String).join(' ').slice(0,300));};
  const out={warnings,stages:{}};
  let runner;
  try{
    runner=extname(file)==='.solid'?await geoRunner(file):await threeRunner(file);
    await runner.first(param);
  }catch(e){out.toolError=errorText(e,file);}
  if(!out.toolError)for(const stage of ['default','changed']){
    try{out.stages[stage]=await runner.run(param,param[stage],stage);}
    catch(e){
      out.stages[stage]={error:errorText(e,file)};
      if(stage==='default')out.toolError=out.stages[stage].error;
    }
  }
  writeSync(3,JSON.stringify(out));
}

// ---------------------------------------------------------------------- checks
const DIRECTIONS=[[0.5377,0.7071,0.4590],[-0.6713,0.3119,-0.6724],[0.2233,-0.5831,0.7811]];

function prepare(mesh){
  const p=mesh.positions,tris=[],lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<mesh.indices.length;i+=3){
    const [a,b,c]=[0,1,2].map(k=>{const j=3*mesh.indices[i+k];return [p[j],p[j+1],p[j+2]];});
    for(const q of [a,b,c])for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],q[k]);hi[k]=Math.max(hi[k],q[k]);}
    tris.push([a,b.map((v,k)=>v-a[k]),c.map((v,k)=>v-a[k])]);
  }
  return {tris,lo,hi};
}

function crossings(tris,o,d){
  let n=0;
  for(const [a,e,f] of tris){
    const px=d[1]*f[2]-d[2]*f[1],py=d[2]*f[0]-d[0]*f[2],pz=d[0]*f[1]-d[1]*f[0];
    const det=e[0]*px+e[1]*py+e[2]*pz;
    if(Math.abs(det)<1e-12)continue;
    const tx=o[0]-a[0],ty=o[1]-a[1],tz=o[2]-a[2];
    const u=(tx*px+ty*py+tz*pz)/det;
    if(u<0||u>1)continue;
    const qx=ty*e[2]-tz*e[1],qy=tz*e[0]-tx*e[2],qz=tx*e[1]-ty*e[0];
    const v=(d[0]*qx+d[1]*qy+d[2]*qz)/det;
    if(v<0||u+v>1)continue;
    if((f[0]*qx+f[1]*qy+f[2]*qz)/det>0)n++;
  }
  return n;
}

// Inside if inside any one mesh, by ray parity (majority of three rays).
const material=(meshes,p)=>meshes.some(m=>p.every((v,k)=>v>=m.lo[k]&&v<=m.hi[k])
  && DIRECTIONS.filter(d=>crossings(m.tris,p,d)&1).length>=2);

function openMeshes(meshes){
  let open=0;
  for(const {positions:p,indices:q} of meshes){
    const ids=new Map(),weld=i=>{
      const key=[0,1,2].map(k=>Math.round(p[3*i+k]*100)).join();
      if(!ids.has(key))ids.set(key,ids.size);return ids.get(key);
    };
    const edges=new Map();
    for(let i=0;i<q.length;i+=3){
      const t=[weld(q[i]),weld(q[i+1]),weld(q[i+2])];
      if(new Set(t).size<3)continue;
      for(let k=0;k<3;k++){
        const a=t[k],b=t[(k+1)%3],key=a<b?a+':'+b:b+':'+a;
        edges.set(key,(edges.get(key)||0)+(a<b?1:-1));
      }
    }
    if([...edges.values()].some(v=>v!==0))open++;
  }
  return open;
}

const fmt=p=>'('+p.map(v=>Math.round(v*100)/100).join(', ')+')';

function grade(task,stage,result,tolerance){
  const want=task.checks[stage],value=task.param[stage],checks=[];
  const add=(id,pass,reason)=>checks.push({id,stage,pass,reason});
  const ids=['parameter','bounds','material','empty'];
  if(!result||result.error){
    for(const id of ids)add(id,false,'No geometry: '+(result?.error??'the run failed.'));
    return {checks};
  }
  add('parameter',!result.missingParam,result.missingParam
    ?'No parameter named "'+task.param.name+'" is declared.':'Set '+task.param.name+' = '+value+'.');
  const meshes=result.meshes.map(prepare);
  const lo=[0,1,2].map(k=>Math.min(...meshes.map(m=>m.lo[k]))),hi=[0,1,2].map(k=>Math.max(...meshes.map(m=>m.hi[k])));
  const off=[lo,hi].some((row,i)=>row.some((v,k)=>Math.abs(v-want.bounds[i][k])>tolerance));
  add('bounds',!off,(off?'Got ':'Matches: ')+fmt(lo)+' to '+fmt(hi)+(off?', expected '+fmt(want.bounds[0])+' to '+fmt(want.bounds[1])+'.':'.'));
  for(const [id,list,expected] of [['material',want.inside,true],['empty',want.empty,false]]){
    const bad=list.filter(p=>material(meshes,p)!==expected);
    add(id,!bad.length,bad.length
      ?bad.length+' of '+list.length+' points should be '+(expected?'in material':'empty')+', e.g. '+bad.slice(0,3).map(fmt).join(' ')+'.'
      :'All '+list.length+' points are correct.');
  }
  return {checks,closed:{meshes:result.meshes.length,open:openMeshes(result.meshes)}};
}

export async function gradeSubmission(taskId,file){
  const data=JSON.parse(await readFile(process.env.BENCH_TASKS||join(here,'tasks.json'),'utf8'));
  const task=data.tasks.find(t=>t.id===taskId);
  if(!task)throw new Error('Unknown task '+taskId);
  const path=realpathSync(resolve(file));
  const tool=extname(path)==='.solid'?'solidtext':'three';
  const permissions=[join(here,'*'),path,...(tool==='solidtext'?[join(geoRoot(),'*')]:[])].map(p=>'--allow-fs-read='+p);
  const child=spawnSync(process.execPath,['--experimental-permission','--disable-warning=ExperimentalWarning',
    '--max-old-space-size=1024',...permissions,fileURLToPath(import.meta.url),'--worker',path,JSON.stringify(task.param)],
    {timeout:TIMEOUT_MS,killSignal:'SIGKILL',maxBuffer:256*1024*1024,stdio:['ignore','pipe','pipe','pipe'],
     env:{SOLIDTEXT_ROOT:tool==='solidtext'?geoRoot():''}});
  let run;
  try{run=JSON.parse(child.output[3].toString());}
  catch{
    run={warnings:[],stages:{},toolError:child.error?.code==='ETIMEDOUT'?'Timeout: the run took longer than 20 s.'
      :'Crash: '+(child.stderr?.toString().slice(-600)||child.error?.message||'no output')};
  }
  const checks=[],closed={};
  for(const stage of ['default','changed']){
    const result=run.toolError&&!run.stages[stage]?{error:run.toolError}:run.stages[stage];
    const graded=grade(task,stage,result,data.tolerance.bounds_mm);
    checks.push(...graded.checks);
    if(graded.closed)closed[stage]=graded.closed;
  }
  return {task:taskId,tool,pass:!run.toolError&&checks.every(c=>c.pass),
    toolError:run.toolError??null,toolWarnings:run.warnings,checks,
    info:{outputCharacters:readFileSync(path,'utf8').length,closedSurfaces:closed,
      declaredDefault:run.stages.default?.declared??null}};
}

if(process.argv[2]==='--worker'){
  await worker(process.argv[3],JSON.parse(process.argv[4]));
  process.exit(0);
}else if(process.argv[1]&&realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url))){
  const [taskId,file]=process.argv.slice(2);
  if(!file){console.error('Usage: node grade.mjs <task-id> <file.solid|file.mjs>');process.exit(2);}
  const report=await gradeSubmission(taskId,file);
  console.log(JSON.stringify(report,null,2));
  process.exitCode=report.pass?0:1;
}
