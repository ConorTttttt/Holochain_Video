#!/usr/bin/env node
// Audits the five accidentally created synthetic ingest uploads reported
// Nov 8 2026 18:57 UTC. No deletion by default. --apply moves EXACT selected
// receipt/raw/metadata files into private recoverable trash after hash checks.
import { promises as fs, createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { connect as connectTcp } from 'node:net';
import { pathToFileURL } from 'node:url';

const ID=/^[0-9a-f]{32}$/;
const START=Date.parse('2026-11-08T18:50:00Z');
const END=Date.parse('2026-11-08T19:05:00Z');
const SIZE=1209900;
const TITLE='Synthetic video test';
const STORE=join(homedir(),'.local','share','holochain-video','creator-uploads');

export function isAccidentalSyntheticReceipt(x,id) {
  const when=Date.parse(x?.processedAt);
  return ID.test(id) && x?.schema==='holochain-video.ingest-receipt.v1' &&
    x.id===id && x.state==='quarantined' && x.title===TITLE &&
    x.bytes===SIZE && Number.isFinite(when) && when>=START && when<=END &&
    x.published===false && x.rightsVerified===false && x.transcodeStarted===false &&
    typeof x.sha256==='string' && /^[0-9a-f]{64}$/.test(x.sha256);
}

const sha256=async path=>{
  const h=createHash('sha256');
  for await(const data of createReadStream(path))h.update(data);
  return h.digest('hex');
};
const isFile=async path=>{
  const s=await fs.lstat(path);
  if(!s.isFile()||s.isSymbolicLink())throw Error('Unexpected symlink or non-file: '+path);
  return s;
};
async function ingesterListening(){
  return await new Promise(resolveBusy=>{
    const sock=connectTcp({host:'127.0.0.1',port:4785});
    sock.once('connect',()=>{sock.destroy();resolveBusy(true);});
    sock.once('error',()=>resolveBusy(false));
    sock.setTimeout(750,()=>{sock.destroy();resolveBusy(true);});
  });
}
export async function auditCandidates(store=STORE) {
  const base=resolve(store);
  const receipts=join(base,'receipts'),raw=join(base,'raw');
  const entries=await fs.readdir(receipts);
  const candidates=[];
  for(const name of entries){
    if(!/^[0-9a-f]{32}\.json$/.test(name))continue;
    const id=name.slice(0,-5),receiptPath=join(receipts,name);
    let receipt;
    try { await isFile(receiptPath); receipt=JSON.parse(await fs.readFile(receiptPath,'utf8')); }
    catch { continue; }
    if(!isAccidentalSyntheticReceipt(receipt,id)) continue;
    const path=join(raw,id),info=join(raw,id+'.info');
    const stats=await isFile(path);
    if(stats.size!==SIZE || (await sha256(path))!==receipt.sha256)
      throw Error('Candidate failed raw size/SHA-256 verification: '+id);
    const meta=await fs.lstat(info).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
    if(meta && (!meta.isFile()||meta.isSymbolicLink()))throw Error('Unsafe tus metadata path: '+info);
    candidates.push({id,processedAt:receipt.processedAt,bytes:SIZE,paths:[receiptPath,path,...(meta?[info]:[])]});
  }
  return candidates.sort((a,b)=>a.id.localeCompare(b.id));
}

export async function quarantineConfirmed({store=STORE,ids}) {
  if(await ingesterListening()) throw Error('Stop dev:ingest on 4785 before moving uploaded files.');
  const candidates=await auditCandidates(store);
  if(candidates.length!==5||!Array.isArray(ids)||ids.length!==5||
      new Set(ids).size!==5||!ids.every(id=>ID.test(id))||
      !ids.every(id=>candidates.some(c=>c.id===id))) {
    throw Error('Refusing move: require exactly FIVE matching candidates and the exact five IDs from dry-run audit.');
  }
  const base=resolve(store);
  const dest=join(base,'.synthetic-audit-trash',new Date().toISOString().replace(/[:.]/g,'-'));
  await fs.mkdir(dest,{recursive:true,mode:0o700});
  const moved=[];
  try{
    for(const c of candidates){
      const slot=join(dest,c.id);
      await fs.mkdir(slot,{mode:0o700});
      // Rename preserves files for recovery, no irreversible deletion.
      for(const path of c.paths) {
        const newPath=join(slot,path.split('/').at(-2)+'-'+path.split('/').at(-1));
        await fs.rename(path,newPath);
        moved.push([path,newPath]);
      }
    }
  }catch(error){
    // Restore everything that was moved if a later file fails.
    for(const [before,after] of moved.reverse()){
      await fs.rename(after,before).catch(()=>{});
    }
    throw new Error('Move aborted; attempted rollback. Inspect private store.');
  }
  return {count:moved.length,uploads:candidates.length,trash:dest};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  (async()=>{
    const args=process.argv.slice(2);
    const opts={}; let apply=false;
    for(let i=0;i<args.length;i++){
      const k=args[i];if(k==='--apply'){apply=true;continue;}
      if(!['--store','--ids'].includes(k)||!args[i+1]||opts[k])throw Error('Usage: npm run catalogue:uploads-audit -- [--store PATH] [--ids id1,id2,id3,id4,id5 --apply]');
      opts[k]=args[++i];
    }
    const store=resolve(opts['--store']||STORE);
    const candidates=await auditCandidates(store);
    console.log('Matching synthetic upload candidates:',candidates.length);
    for(const c of candidates)console.log('ID:',c.id,'UTC:',c.processedAt,'bytes:',c.bytes,'hash OK');
    if(!apply){console.log('DRY RUN. No uploaded data was moved or deleted.');return;}
    const ids=(opts['--ids']||'').split(',');
    const result=await quarantineConfirmed({store,ids});
    console.log('Moved',result.uploads,'verified synthetic uploads to recoverable private trash:',result.trash);
    console.log('No files permanently deleted; manually review before clearing trash.');
  })().catch(e=>{console.error('Upload audit failed:',e.message);process.exitCode=1;});
}
