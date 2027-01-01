// Solidtext static-pose GLB export. glTF 2.0, Y-up, metres, no external buffers.
import { limitsFor, pose } from '../runtime/scene.mjs';
import { cornerNormals } from '../../renderer/normals.mjs';
import { validateMesh } from '../geometry/kernel.mjs';
const MAX=16*1024*1024, align=n=>Math.ceil(n/4)*4;
const MAGIC=0x46546c67, JSON_CHUNK=0x4e4f534a, BIN_CHUNK=0x004e4942;
function fail(m){throw new Error('GLB: '+m)}
function srgb(x){return x<=.04045?x/12.92:((x+.055)/1.055)**2.4}
export function exportGLB(snapshot,time=0,provenance=null,{normals=false}={}){
  if(snapshot?.version!==2 || typeof snapshot.scene!=='string' || !/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(snapshot.scene) ||
    !Array.isArray(snapshot.parts)||!snapshot.parts.length||snapshot.parts.length>limitsFor(snapshot).parts||!Number.isFinite(time)||Math.abs(time)>1e9)fail('Invalid snapshot or time.');
  const gltf={asset:{version:'2.0',generator:'Solidtext'},scene:0,scenes:[{name:snapshot.scene,nodes:[],extras:{solidtextStaticTimeSeconds:time}}],nodes:[],meshes:[],materials:[],accessors:[],bufferViews:[],buffers:[]};
  const chunks=[],geometry=new Map(),meshByMaterial=new Map(),materials=new Map(),ids=new Set();
  let offset=0,logicalVertices=0,renderVertices=0,drawnTriangles=0;
  function append(bytes,target){
    if(offset+align(bytes.length)>MAX)fail('Binary budget exceeded.');
    const index=gltf.bufferViews.length;
    gltf.bufferViews.push({buffer:0,byteOffset:offset,byteLength:bytes.length,target});
    chunks.push({offset,bytes});offset+=align(bytes.length);return index;
  }
  function geometryFor(mesh){
    if(geometry.has(mesh))return geometry.get(mesh);
    validateMesh(mesh);
    logicalVertices+=mesh.positions.length;
    if(logicalVertices>160000)fail('Vertex budget exceeded.');
    const positions=mesh.positions.map(p=>p.map(v=>Math.fround(v/1000)));
    // Recheck the exact values written as FLOAT metres, not just the input millimetres.
    validateMesh({positions,indices:mesh.indices});
    if(normals)return splitGeometry(mesh,positions);
    const pbytes=new Uint8Array(positions.length*12),pd=new DataView(pbytes.buffer);
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    for(let i=0;i<positions.length;i++)for(let k=0;k<3;k++){const v=positions[i][k];pd.setFloat32(12*i+4*k,v,true);min[k]=Math.min(min[k],v);max[k]=Math.max(max[k],v);}
    const ibytes=new Uint8Array(mesh.indices.length*2),idv=new DataView(ibytes.buffer);
    for(let i=0;i<mesh.indices.length;i++){const v=mesh.indices[i];if(!Number.isInteger(v)||v<0||v>=positions.length||v>65535)fail('Index out of range.');idv.setUint16(2*i,v,true)}
    const pi=gltf.accessors.length;gltf.accessors.push({bufferView:append(pbytes,34962),componentType:5126,count:positions.length,type:'VEC3',min,max});
    const ii=gltf.accessors.length;gltf.accessors.push({bufferView:append(ibytes,34963),componentType:5123,count:mesh.indices.length,type:'SCALAR'});
    const value={pi,ii};geometry.set(mesh,value);return value;
  }
  // Corners that share a vertex but not a normal become separate render vertices.
  function splitGeometry(mesh,positions){
    const corner=cornerNormals(mesh),rows=[],slots=new Map(),indices=mesh.indices.map((vertex,i)=>{
      const n=corner[i].map(Math.fround),key=vertex+':'+n.map(x=>Math.round(x*1e5)).join();
      if(!slots.has(key)){slots.set(key,rows.length);rows.push([positions[vertex],n])}
      return slots.get(key);
    });
    renderVertices+=rows.length;if(renderVertices>600000)fail('Render vertex budget exceeded.');
    const vec=column=>{const bytes=new Uint8Array(rows.length*12),view=new DataView(bytes.buffer);rows.forEach((row,i)=>row[column].forEach((v,k)=>view.setFloat32(12*i+4*k,v,true)));return append(bytes,34962)};
    const min=[0,1,2].map(k=>rows.reduce((v,[p])=>Math.min(v,p[k]),Infinity)),max=[0,1,2].map(k=>rows.reduce((v,[p])=>Math.max(v,p[k]),-Infinity));
    const pi=gltf.accessors.push({bufferView:vec(0),componentType:5126,count:rows.length,type:'VEC3',min,max})-1;
    const wide=rows.length>65535,size=wide?4:2,bytes=new Uint8Array(indices.length*size),view=new DataView(bytes.buffer);
    indices.forEach((v,i)=>wide?view.setUint32(4*i,v,true):view.setUint16(2*i,v,true));
    const ii=gltf.accessors.push({bufferView:append(bytes,34963),componentType:wide?5125:5123,count:indices.length,type:'SCALAR'})-1;
    const ni=gltf.accessors.push({bufferView:vec(1),componentType:5126,count:rows.length,type:'VEC3'})-1;
    const value={pi,ii,ni};geometry.set(mesh,value);return value;
  }
  function materialFor(color,surface,glow=0){
    if(!/^#[0-9a-fA-F]{6}$/.test(color))fail('Invalid color.');
    if(surface!==undefined&&(!Array.isArray(surface)||![2,3].includes(surface.length)||!surface.every(v=>Number.isFinite(v)&&v>=0&&v<=1)))fail('Invalid surface material.');
    const [metallicFactor,roughnessFactor,opacity=1]=surface??[0,.65];
    if(!(glow>=0&&glow<=1))fail('Invalid glow.');
    const key=color.toLowerCase()+(surface?' metal '+metallicFactor+' rough '+roughnessFactor:'')+(opacity<1?' opacity '+opacity:'')+(glow?' glow '+glow:'');if(materials.has(key))return materials.get(key);
    const rgb=[1,3,5].map(i=>srgb(parseInt(color.slice(i,i+2),16)/255));
    const index=gltf.materials.length;
    gltf.materials.push({name:key,pbrMetallicRoughness:{baseColorFactor:[...rgb,opacity],metallicFactor,roughnessFactor},
      ...(opacity<1?{alphaMode:'BLEND'}:{}),...(glow?{emissiveFactor:rgb.map(v=>v*glow)}:{})});
    materials.set(key,index);return index;
  }
  for(const part of snapshot.parts){
    if(typeof part.id!=='string'||part.id.length>1800||!part.id.startsWith(snapshot.scene+'/')||ids.has(part.id))fail('Invalid or duplicate part ID.');
    ids.add(part.id);
    drawnTriangles+=part.mesh?.indices?.length/3;
    if(!Number.isFinite(drawnTriangles)||drawnTriangles>limitsFor(snapshot).triangles)fail('Triangle budget exceeded.');
    const geo=geometryFor(part.mesh),mat=materialFor(part.color,part.material,part.glow),key=geo.pi+':'+mat;
    let mi=meshByMaterial.get(key);
    if(mi===undefined){mi=gltf.meshes.length;gltf.meshes.push({primitives:[{attributes:{POSITION:geo.pi,...(geo.ni===undefined?{}:{NORMAL:geo.ni})},indices:geo.ii,material:mat,mode:4}]});meshByMaterial.set(key,mi)}
    const matrix=pose(part,time).slice();
    if(matrix.length!==16||!matrix.every(Number.isFinite))fail('Invalid pose.');
    for(let i=12;i<=14;i++)matrix[i]/=1000;
    const ni=gltf.nodes.length;
    const extras={solidtextPartId:part.id};
    const origin=provenance?.get(part.id);
    if(origin){for(const [key,value] of [['solidtextOriginalName',origin.originalName],['solidtextOriginalId',origin.originalId]]){if(value===undefined&&key==='solidtextOriginalId')continue;if(typeof value!=='string'||value.length>1800||!value.isWellFormed())fail('Invalid original part metadata.');extras[key]=value;}}
    gltf.nodes.push({name:part.id,mesh:mi,matrix,extras});
    gltf.scenes[0].nodes.push(ni);
  }
  gltf.buffers.push({byteLength:offset});
  const json=new TextEncoder().encode(JSON.stringify(gltf));
  const jsize=align(json.length),total=12+8+jsize+8+offset;
  if(total>MAX)fail('GLB budget exceeded.');
  const out=new Uint8Array(total),d=new DataView(out.buffer);
  d.setUint32(0,MAGIC,true);d.setUint32(4,2,true);d.setUint32(8,total,true);
  d.setUint32(12,jsize,true);d.setUint32(16,JSON_CHUNK,true);
  out.fill(0x20,20,20+jsize);out.set(json,20);
  const bhead=20+jsize;d.setUint32(bhead,offset,true);d.setUint32(bhead+4,BIN_CHUNK,true);
  for(const c of chunks)out.set(c.bytes,bhead+8+c.offset);
  return out;
}
