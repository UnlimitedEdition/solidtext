// K3/2: CPU snapshot and rigid transforms, with no DOM or GPU ownership.
import { frameAt, pickFrame } from '../../renderer/scene.mjs';
export { frameAt, multiply, pickFrame, pose, transformPoint } from '../../renderer/scene.mjs';
import { createValidatedMesh, validateMesh } from '../geometry/kernel.mjs';

export const limits = Object.freeze({parts:512, vertices:160000, triangles:200000, revision:Number.MAX_SAFE_INTEGER});
// Dialect 0.6 scenes are drawn with GPU instancing, so repeated meshes are cheap.
export const largeLimits = Object.freeze({...limits, parts:20000, triangles:4000000});
export const limitsFor = scene => scene?.scale==='large' ? largeLimits : limits;
const isTriple = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const pointLimit = 100000;

function problem(text, part, code = 'K3_PLAN') {
  return Object.assign(new Error(text), {code, line:part?.line || 1, column:part?.column || 1});
}

function checkPart(part,scene,ids) {
  if (!part || typeof part.id!=='string' || part.id.length>1800 || !part.id.startsWith(scene+'/')
    || !/^[A-Za-z][A-Za-z0-9_]*(?:\/[A-Za-z][A-Za-z0-9_]*(?:\[\d+\])?)+$/.test(part.id)
    || ids.has(part.id)) throw problem('Invalid or duplicate part path.',part);
  ids.add(part.id);
  if(!/^#[0-9a-f]{6}$/i.test(part.color) || !Array.isArray(part.args) || !part.args.every(Number.isFinite)
    || part.args.length>257 || typeof part.op!=='string') throw problem('Invalid operation or color.',part);
  if(part.holes!==undefined&&(!Array.isArray(part.holes)||part.holes.length<1||part.holes.length>64
    ||!part.holes.every(h=>Array.isArray(h)&&h.length===4&&h.every(Number.isFinite)))) throw problem('Invalid hole list.',part);
  if(part.edge!==undefined&&(!Array.isArray(part.edge)||part.edge.length!==2||!part.edge.every(Number.isFinite)
    ||part.holes!==undefined||(part.op!=='box'&&part.op!=='cylinder'))) throw problem('Invalid edge treatment.',part);
  if(part.material!==undefined&&(!Array.isArray(part.material)||![2,3].includes(part.material.length)
    ||!part.material.every(v=>Number.isFinite(v)&&v>=0&&v<=1))) throw problem('Invalid surface material.',part);
  if(part.glow!==undefined&&!(part.glow>=0&&part.glow<=1)) throw problem('Invalid glow.',part);
  if(part.density!==undefined&&!(part.density>0&&part.density<=25000)) throw problem('Invalid density.',part);
  if(!Array.isArray(part.transforms)||!part.transforms.length||part.transforms.length>33)
    throw problem('A part needs a bounded local transform stack.',part);
  for(const t of part.transforms){
    if(!t || !isTriple(t.at)||!isTriple(t.rotate)||!isTriple(t.spin)
      || t.at.some(x=>Math.abs(x)>pointLimit)
      || [...t.rotate,...t.spin].some(x=>Math.abs(x)>1e6))
      throw problem('Transform exceeds the position or angle budget.',part,'K3_RANGE');
  }
}

const buildCaches=new WeakMap(), immutableCollections=new WeakSet();
function freezeMesh(mesh){for(const row of mesh.positions)Object.freeze(row);Object.freeze(mesh.positions);Object.freeze(mesh.indices);return Object.freeze(mesh)}
function freezeStats(stats){for(const row of stats.bounds)Object.freeze(row);Object.freeze(stats.bounds);return Object.freeze(stats)}
export function freezeAssetCollection(assets){if(!Array.isArray(assets)||assets.length>512)throw problem('Invalid owned asset collection.');for(const mesh of assets)freezeMesh(mesh);Object.freeze(assets);immutableCollections.add(assets);return assets}
export function build(plan, assetMesh=null, edit=null, assetCollection=null, previous=null) {
  if (plan?.version!==2 || !/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(plan.scene)
    || !Array.isArray(plan.parts) || plan.parts.length<1 || plan.parts.length>limitsFor(plan).parts
    || (plan.scale!==undefined&&plan.scale!=='large'))
    throw problem('Expected a nonempty, bounded Solidtext plan.');
  const cap=limitsFor(plan);
  const ids=new Set(), cache=new Map();
  const old=previous&&buildCaches.get(previous);
  const reusable=old&&old.assetMesh===assetMesh&&old.edit===edit&&old.assetCollection===assetCollection&&!assetMesh&&(!assetCollection||immutableCollections.has(assetCollection))?old.cache:null;
  let vertices=0,triangles=0,uniqueTriangles=0,animated=false;
  const parts=plan.parts.map(part=>{
    checkPart(part,plan.scene,ids);
    const signature=JSON.stringify(part.edge?[part.op,part.args,null,part.edge]
      :part.holes?[part.op,part.args,part.holes]:[part.op,part.args]);
    let result=cache.get(signature);
    if(!result){
      result=reusable?.get(signature);
      if(!result)try {
        if(part.op==='assetPart'){
          const [index,taper,twist]=part.args;
          if(part.args.length!==3||!Array.isArray(assetCollection)||assetCollection.length>512||!Number.isSafeInteger(index)||index<0||index>=assetCollection.length||typeof edit!=='function') throw problem('Load a verified local assembly and use a valid resource index.',part,'K3_ASSET');
          const mesh=edit(assetCollection[index],taper,twist);
          result={mesh,stats:validateMesh(mesh)};
        } else if(part.op==='asset'){
          if(!assetMesh || typeof edit!=='function') throw problem('Load a verified local asset first.',part,'K3_ASSET');
          const mesh=edit(assetMesh,...part.args);
          result={mesh,stats:validateMesh(mesh)};
        } else {
          result=createValidatedMesh(part.op,part.args,part.holes??null,part.edge??null);
        }
      } catch(e) {throw Object.assign(problem(e.message,part,e.code || 'K3_GEOMETRY'),e.hint?{hint:e.hint}:{},e.fit?{fit:e.fit}:{});}
      vertices+=result.mesh.positions.length;
      uniqueTriangles+=result.mesh.indices.length/3;
      if(vertices>cap.vertices || uniqueTriangles>limits.triangles)
        throw problem('Distinct geometry budget exceeded.',part,'K3_LIMIT');
      freezeMesh(result.mesh);freezeStats(result.stats);Object.freeze(result);
      cache.set(signature,result);
    }
    triangles+=result.mesh.indices.length/3;
    if(triangles>cap.triangles) throw problem('Drawn triangle budget exceeded.',part,'K3_LIMIT');
    animated ||= part.transforms.some(t=>t.spin.some(x=>x!==0));
    return {...part,mesh:result.mesh,stats:result.stats};
  });
  const snapshot={version:2,scene:plan.scene,parts,vertices,triangles,uniqueTriangles,
    meshCount:cache.size,animated};
  if(plan.scale)snapshot.scale=plan.scale;
  snapshot.bounds=frameAt(snapshot).bounds;
  buildCaches.set(snapshot,{assetMesh,edit,assetCollection,cache});
  return snapshot;
}

export function pick(snapshot,time,origin,direction) {
  return pickFrame(frameAt(snapshot,time),origin,direction);
}

export class Revision {
  constructor(initial=0) {
    if(!Number.isSafeInteger(initial)||initial<0)throw new RangeError('Invalid initial revision.');
    this.requested=initial;this.current=null;this.selection=null;
  }
  request() {
    if(this.requested>=limits.revision)throw new RangeError('Revision exhausted. Start a new workspace.');
    return ++this.requested;
  }
  commit(ticket,next) {
    if(ticket!==this.requested || ticket<1 || this.current?.ticket===ticket)return false;
    if(!next?.snapshot?.parts?.length)throw new Error('No staged snapshot.');
    if(!next.snapshot.parts.some(p=>p.id===this.selection))this.selection=null;
    this.current={...next,ticket};
    return true;
  }
}
