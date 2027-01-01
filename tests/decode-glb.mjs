// Independent structural/semantic decoder for the deliberately narrow exporter profile.
// Not a replacement for the official glTF validator or a general-purpose glTF importer.
import assert from 'node:assert/strict';
export function decode(bytes){
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  assert.equal(d.getUint32(0,true),0x46546c67);assert.equal(d.getUint32(4,true),2);assert.equal(d.getUint32(8,true),bytes.length);
  const js=d.getUint32(12,true);assert.equal(js%4,0);assert.equal(d.getUint32(16,true),0x4e4f534a);
  const g=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(20,20+js)));
  assert.equal(g.asset.version,'2.0');assert.equal(g.buffers.length,1);assert.equal(g.buffers[0].uri,undefined);
  const base=20+js,bl=d.getUint32(base,true);assert.equal(bl%4,0);assert.equal(d.getUint32(base+4,true),0x004e4942);assert.equal(base+8+bl,bytes.length);assert.equal(bl,g.buffers[0].byteLength);
  const bin=base+8,access=(index)=>{const a=g.accessors[index],v=g.bufferViews[a.bufferView];assert.equal(v.buffer,0);assert.equal(v.byteOffset%4,0);assert.ok(v.byteOffset+v.byteLength<=bl);const pos=v.byteOffset+bin;const values=[];
    if(a.type==='VEC3'){assert.equal(a.componentType,5126);assert.equal(v.target,34962);assert.equal(v.byteLength,a.count*12);for(let i=0;i<a.count;i++)values.push([0,1,2].map(k=>d.getFloat32(pos+i*12+k*4,true)));for(let k=0;k<3;k++){assert.equal(a.min[k],Math.min(...values.map(p=>p[k])));assert.equal(a.max[k],Math.max(...values.map(p=>p[k])))}}
    else {assert.equal(a.type,'SCALAR');assert.equal(a.componentType,5123);assert.equal(v.target,34963);assert.equal(v.byteLength,a.count*2);for(let i=0;i<a.count;i++)values.push(d.getUint16(pos+i*2,true))}
    return values;};
  const views=g.bufferViews.slice().sort((a,b)=>a.byteOffset-b.byteOffset);
  for(let i=0;i<views.length-1;i++)assert.ok(views[i].byteOffset+views[i].byteLength<=views[i+1].byteOffset);
  assert.deepEqual(g.scenes[g.scene].nodes,g.nodes.map((_,i)=>i));
  let triangles=0, ids=new Set();
  for(const n of g.nodes){assert.equal(n.name,n.extras.solidtextPartId);assert.ok(!ids.has(n.name));ids.add(n.name);assert.equal(n.matrix.length,16);assert.ok(n.matrix.every(Number.isFinite));const p=g.meshes[n.mesh].primitives[0];assert.equal(p.mode,4);const verts=access(p.attributes.POSITION),ix=access(p.indices);assert.equal(ix.length%3,0);assert.ok(ix.every(i=>i<verts.length));assert.ok(verts.flat().every(Number.isFinite));assert.ok(g.materials[p.material].pbrMetallicRoughness.baseColorFactor.every(v=>v>=0&&v<=1));triangles+=ix.length/3;}
  return {g,access,triangles};
}
