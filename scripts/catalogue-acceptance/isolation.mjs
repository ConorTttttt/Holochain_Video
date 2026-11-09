import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
export const SPRINT6_REVISION='a018f085c3f3db48faf07c3fb53f85a523d27b3f';
export function historicalSource(root,source) {
  const files=['Cargo.toml','integrity/Cargo.toml','integrity/src/lib.rs','coordinator/Cargo.toml','coordinator/src/lib.rs'];
  for(const path of files) {
    const r=spawnSync('git',['show',`${SPRINT6_REVISION}:dna/video_catalogue/${path}`],{cwd:root,encoding:'utf8'});
    if(r.status!==0)throw Error('Original Sprint 6 source revision unavailable; fetch repository history.');
    const dest=join(source,'acceptance-sprint6',path);mkdirSync(dirname(dest),{recursive:true});writeFileSync(dest,r.stdout);
  }
  writeFileSync(join(source,'acceptance-sprint6/Cargo.lock'),readFileSync(join(root,'dna/video_catalogue/Cargo.lock')));
}
export function acceptanceSandboxArgs({temp,source,env,registry,npmCache}) {
  const args=['--unshare-user','--unshare-pid','--unshare-net','--unshare-ipc','--die-with-parent','--new-session','--as-pid-1'];
  for(const path of ['/usr','/bin','/sbin','/lib','/lib64','/etc/alternatives']) if(existsSync(path)) args.push('--ro-bind',path,path);
  args.push('--proc','/proc','--dev','/dev','--tmpfs','/tmp','--bind',temp,temp);
  // Deliberately expose tools/cache data only, not /home, /mnt or host /tmp.
  for(const path of [dirname(dirname(process.execPath)),env.RUSTUP_HOME,dirname(spawnSync('sh',['-c','command -v rustup'],{encoding:'utf8'}).stdout.trim()),registry,join(npmCache,'_cacache')]) {
    if(!path || !existsSync(path))throw Error('Prepared tool/cache path unavailable');
    args.push('--ro-bind',path,path);
  }
  args.push('--chdir',source,process.execPath,join(source,'scripts/local-ci.mjs'),'--isolated-worker','--catalogue-acceptance');
  return args;
}
