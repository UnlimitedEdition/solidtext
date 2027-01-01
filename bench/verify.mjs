// Runs every reference (must pass) and every wrong variant (must fail).
import {readdir,readFile} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import {gradeSubmission} from './grade.mjs';

const root=resolve(process.env.SOLIDTEXT_ROOT||fileURLToPath(new URL('..',import.meta.url)));
const {compile}=await import(pathToFileURL(join(root,'compiler/compiler.mjs')));
let has05=true;
try{compile('solidtext 0.5; scene S { part a = box(1mm,1mm,1mm) color #000000; }');}catch{has05=false;}

const dir=name=>new URL(name+'/',import.meta.url);
const tally={};let unexpected=0;
for(const [folder,shouldPass] of [['reference',true],['wrong',false]]){
  for(const file of (await readdir(dir(folder))).sort()){
    const path=new URL(file,dir(folder)),id=file.replace(/\.(solid|mjs)$/,'');
    const source=await readFile(path,'utf8'),r=await gradeSubmission(id,path.pathname);
    // A 0.5 source is pending only while the compiler does not accept dialect 0.5.
    const pending=!has05&&r.tool==='solidtext'&&source.startsWith('solidtext 0.5;');
    const key=folder+' '+r.tool;
    const t=tally[key]??={ok:0,bad:0,pending:[]};
    if(pending){t.pending.push(id);continue;}
    const ok=r.pass===shouldPass&&(shouldPass||!r.toolError);
    ok?t.ok++:(t.bad++,unexpected++);
    const failed=r.checks.filter(c=>!c.pass);
    if(!ok||process.argv.includes('--verbose'))console.log(ok?'ok  ':'UNEXPECTED',folder,file,r.toolError??'',
      failed.slice(0,3).map(c=>c.stage+' '+c.id+': '+c.reason).join(' | '));
    if(shouldPass&&!r.toolError){
      const open=Object.values(r.info.closedSurfaces).reduce((n,v)=>n+v.open,0);
      if(open)console.log('note',folder,file,'open surfaces:',JSON.stringify(r.info.closedSurfaces));
      if(r.toolWarnings.length)console.log('note',folder,file,r.toolWarnings[0]);
    }
  }
}
for(const [k,t] of Object.entries(tally))console.log(k+': '+t.ok+' as expected, '+t.bad+' unexpected, '+t.pending.length+' pending '+t.pending.join(' '));
process.exitCode=unexpected?1:0;
