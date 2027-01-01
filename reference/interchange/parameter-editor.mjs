// Source-preserving edit of explicitly declared global parameters.
import {compile} from '../compiler/compiler.mjs';
const literal=/^[-+]?\d+(?:\.\d+)?(?:mm|cm|m|deg|rad)?$/;
export function patchParameters(source,changes){
 const before=compile(source),known=new Map(before.params.map(p=>[p.name,p])),entries=Object.entries(changes);
 if(!entries.length)return {source,plan:before};
 const replacements=[];
 for(const [name,value] of entries){const p=known.get(name);if(!p)throw Error('Unknown parameter: '+name);if(source.slice(p.start,p.end)!==p.raw)throw Error('The parameter range does not match the source.');const text=p.kind==='bool'&&typeof value==='boolean'?String(value):value;if(text===p.raw)continue;if(p.raw.includes('//')||/[\r\n]/.test(p.raw))throw Error('Edit a parameter with a comment or line break directly in the code: '+name);if(p.kind==='bool'){if(text!=='true'&&text!=='false')throw Error('Enter true or false for '+name+'.');}else if(typeof text!=='string'||text.length>80||!literal.test(text)||text.trim()!==text)throw Error('Enter one number with the right unit for '+name+'.');replacements.push({start:p.start,end:p.end,value:text});}
 let candidate=source;for(const r of replacements.sort((a,b)=>b.start-a.start))candidate=candidate.slice(0,r.start)+r.value+candidate.slice(r.end);
 const plan=compile(candidate);if(plan.params.length!==before.params.length||plan.params.some((p,i)=>p.name!==before.params[i].name||p.kind!==before.params[i].kind))throw Error('The kind of a parameter cannot change.');
 return {source:candidate,plan};
}
function signature(p){return JSON.stringify([p.op,p.args,p.color,p.transforms,p.holes,p.material,p.edge,p.glow,p.density])}
export function affectedParts(before,after){const a=new Map(before.parts.map(p=>[p.id,signature(p)])),b=new Map(after.parts.map(p=>[p.id,signature(p)]));let added=0,removed=0,changed=0;for(const [id,s] of b){if(!a.has(id))added++;else if(a.get(id)!==s)changed++;}for(const id of a.keys())if(!b.has(id))removed++;return {added,removed,changed,unchanged:b.size-added-changed};}
