#!/usr/bin/env node
import { spawnSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, cpSync, lstatSync, existsSync, rmSync, symlinkSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { homedir, tmpdir, platform, release, arch } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { historicalSource, acceptanceSandboxArgs } from './catalogue-acceptance/isolation.mjs';
import { parseCounts, assess, markdown } from './local-ci/report.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const internal = process.argv[2] === '--isolated-worker';
const acceptance = process.argv.includes('--catalogue-acceptance');
const reportDirectory = acceptance ? 'holochain-acceptance' : 'local-ci';
const quick = process.argv.includes('--quick');
const digest = data => createHash('sha256').update(data).digest('hex');
const capture = (cmd, args, cwd = root) => {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 15000 });
  if (r.status !== 0) throw new Error(`${cmd} unavailable or failed`);
  return r.stdout.trim();
};

async function parent() {
  if (process.argv.slice(2).some(arg => !['--quick','--catalogue-acceptance'].includes(arg))) throw new Error('Usage: npm run ci:local [-- --quick]');
  const startedAt = new Date().toISOString();
  const runId = startedAt.replace(/[:.]/g, '-') + '-' + process.pid;
  const output = join(root, 'test-results', reportDirectory, runId);
  mkdirSync(output, { recursive: true, mode: 0o700 });
  const report = { schema: 'holochain-video.local-ci.v1', runId, mode: acceptance ? 'holochain-acceptance' : quick ? 'quick' : 'full',
    startedAt, status: 'FAIL', complete: false, os: { platform: platform(), release: release(), arch: arch() },
    versions: { node: process.version }, steps: [], manualExclusions: [
      'Real-conductor catalogue authentication test (tests/catalogue-live.test.mjs)',
      'Real-conductor browser test (tests/e2e/catalogue-live.spec.mjs)',
      'Two-agent DHT, host security mutation and platform acceptance require separate authorization.'
    ] };
  if(acceptance) report.manualExclusions=[];
  let temp;
  try {
    report.commit = capture('git', ['rev-parse', 'HEAD']);
    report.branch = capture('git', ['branch', '--show-current']);
    report.dirty = capture('git', ['status', '--porcelain']).length > 0;
    report.sourceDiffSha256 = digest(capture('git', ['diff', 'HEAD', '--binary']));
    report.lockfiles = Object.fromEntries(['package-lock.json', 'dna/video_catalogue/Cargo.lock'].map(p => [p,digest(readFileSync(join(root,p)))]));
    if (platform() !== 'linux') throw new Error('Linux unprivileged user/network/PID namespaces required. Use an isolated Linux VM on other platforms.');
    temp = mkdtempSync(join(tmpdir(), 'holo-local-ci-'));
    const source = join(temp, 'source');
    mkdirSync(source);
    // Only Git-tracked paths, including staged new files; never copy private
    // ignored auth, .env, user media, generated assets or the user's .git config.
    const paths = capture('git', ['ls-files', '-z']).split('\0').filter(Boolean);
    const sourceHash = createHash('sha256');
    for (const path of paths) {
      if (/^(?:\.git|node_modules|test-results)(?:\/|$)/.test(path) || /(^|\/)\.env(?:\.|$)|(^|\/)\.local-catalogue-/.test(path)) continue;
      const from = join(root, path);
      if (!existsSync(from)) continue; // tracked deletion
      if (!lstatSync(from).isFile()) throw new Error('Source snapshot requires ordinary tracked files: ' + path);
      sourceHash.update(path + '\0').update(readFileSync(from));
      const to = join(source, path); mkdirSync(dirname(to), { recursive:true }); cpSync(from,to);
    }
    report.sourceSha256 = sourceHash.digest('hex');
    if(acceptance) historicalSource(root,source);
    const home = join(temp,'home'), cargo = join(temp,'cargo'), npm = join(temp,'npm');
    for (const p of [home,cargo,npm,join(temp,'tmp')]) mkdirSync(p,{recursive:true,mode:0o700});
    // Cache data only; never inherit ~/.cargo/config.toml or credentials.toml,
    // ~/.npmrc, shell startup files or real app authentication environment.
    const registry = join(process.env.CARGO_HOME || join(homedir(),'.cargo'), 'registry');
    if (existsSync(registry)) symlinkSync(registry,join(cargo,'registry'),'dir');
    const cache = capture('npm', ['config','get','cache']);
    if (existsSync(join(cache,'_cacache'))) symlinkSync(join(cache,'_cacache'),join(npm,'_cacache'),'dir');
    const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(),'.cache/ms-playwright');
    const env = { PATH: process.env.PATH, HOME:home, TMPDIR:join(temp,'tmp'), LANG:'C.UTF-8', LC_ALL:'C.UTF-8',
      CI:'1', NO_COLOR:'1', CARGO_HOME:cargo, CARGO_TARGET_DIR:join(temp,'target'), CARGO_BUILD_JOBS:'2',
      RUSTUP_HOME:process.env.RUSTUP_HOME || join(homedir(),'.rustup'), RUSTUP_TOOLCHAIN:'1.99.0', RUSTUP_AUTO_INSTALL:'0',
      NPM_CONFIG_CACHE:npm, NPM_CONFIG_USERCONFIG:'/dev/null', NPM_CONFIG_GLOBALCONFIG:join(temp,'global.npmrc'),
      PLAYWRIGHT_BROWSERS_PATH:browsers, HOLO_VIDEO_UPLOAD_HOME:join(temp,'uploads'),
      LOCAL_CI_REPORT:join(temp,'report.json'), LOCAL_CI_PARENT_NET:capture('readlink',['/proc/self/ns/net']) };
    writeFileSync(env.LOCAL_CI_REPORT, JSON.stringify(report));
    let args = ['--user','--map-root-user','--net','--pid','--fork','--kill-child=KILL',
      process.execPath,join(source,'scripts/local-ci.mjs'),'--isolated-worker',...(quick?['--quick']:[])];
    if(acceptance) args=acceptanceSandboxArgs({temp,source,env,registry,npmCache:cache});
    console.log(`Local CI ${report.mode}: ${report.commit.slice(0,12)}\nReport: ${output}`);
    const code = await new Promise(resolveExit => {
      const child = spawn('unshare',args,{cwd:source,env,stdio:['ignore','pipe','pipe']});
      const onSignal = () => child.kill('SIGTERM');
      process.once('SIGINT',onSignal); process.once('SIGTERM',onSignal);
      // Namespace setup diagnostics only; worker logs contain synthetic tests.
      let diagnostic='';
      child.stdout.on('data',data=>process.stdout.write(data));
      child.stderr.on('data',data=>{ diagnostic += data; });
      child.once('error',()=>{ diagnostic='Unable to start unshare'; });
      child.once('close',code=>{
        process.removeListener('SIGINT',onSignal);process.removeListener('SIGTERM',onSignal);
        if (diagnostic) writeFileSync(join(output,'isolation.log'),diagnostic.slice(0,8192));
        resolveExit(code ?? 1);
      });
    });
    const finished = JSON.parse(readFileSync(env.LOCAL_CI_REPORT,'utf8'));
    Object.assign(report,finished);
    if (code !== 0 || !report.complete) {
      report.status='FAIL';
      report.error ||= report.complete
        ? 'Required checks failed: ' + report.steps.filter(s=>s.status!=='PASS').map(s=>s.id).join(', ')
        : 'Isolation or worker failed; required checks were not completed. See isolation.log if present.';
    }
    const artifacts = join(source,'test-results');
    if (existsSync(artifacts)) cpSync(artifacts,join(output,'artifacts'),{recursive:true});
    const logs = join(source,'local-ci-logs');
    if (existsSync(logs)) cpSync(logs,join(output,'logs'),{recursive:true});
  } catch (error) { report.status='FAIL'; report.error=error.message; }
  finally {
    report.finishedAt ||= new Date().toISOString();
    writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
    writeFileSync(join(output,'summary.md'),markdown(report),{mode:0o600});
    writeFileSync(join(root,'test-results',reportDirectory,'latest.json'),JSON.stringify({runId,status:report.status,report:`${runId}/report.json`,summary:`${runId}/summary.md`},null,2)+'\n');
    if (temp) rmSync(temp,{recursive:true,force:true});
  }
  console.log(`${report.status}: ${output}/summary.md`);
  process.exitCode = report.status === 'PASS' ? 0 : 1;
}

async function worker() {
  const location = process.env.LOCAL_CI_REPORT;
  if (!location) throw new Error('Worker requires parent-generated report');
  const report = JSON.parse(readFileSync(location,'utf8'));
  const save = () => writeFileSync(location,JSON.stringify(report));
  const logs = join(root,'local-ci-logs'); mkdirSync(logs);
  const execute = async (id,command,args,kind='command', expectedSkips=0,extraEnv={}) => {
    const step = {id,command:[command,...args].join(' '),status:'NOT_STARTED',startedAt:new Date().toISOString(),expectedSkips};
    report.steps.push(step);save();
    let output=''; let timedOut=false;
    const exitCode = await new Promise(resolveExit=>{
      const child=spawn(command,args,{cwd:root,env:{...process.env,...extraEnv},stdio:['ignore','pipe','pipe'],detached:true});
      const kill = signal => {try {process.kill(-child.pid,signal);} catch {}};
      const timer=setTimeout(()=>{timedOut=true;kill('SIGKILL');},30*60*1000);
      child.stdout.on('data',d=>{output+=d;if(acceptance)process.stdout.write(d);});child.stderr.on('data',d=>{output+=d;});
      child.once('error',e=>{output+=e.code || 'spawn failed';});
      child.once('close',code=>{clearTimeout(timer);kill('SIGKILL');resolveExit(code??1);});
    });
    writeFileSync(join(logs,id+'.log'),output,{mode:0o600});
    Object.assign(step,{exitCode,timedOut,finishedAt:new Date().toISOString(),log:'logs/'+id+'.log',counts:parseCounts(output,kind)});
    step.status=assess(step,kind,expectedSkips);save();
    console.log(`${step.status} ${id}${step.counts ? ' '+JSON.stringify(step.counts) : ''}`);
    return step.status==='PASS';
  };
  try {
    const net=capture('readlink',['/proc/self/ns/net']);
    if(process.pid!==1) throw new Error('Worker must be PID 1 in a new PID namespace');
    if(net===process.env.LOCAL_CI_PARENT_NET) throw new Error('Network namespace was not isolated');
    if(!acceptance) capture('ip',['link','set','lo','up']);
    const links=JSON.parse(capture('ip',['-j','link','show']));
    if(links.length!==1 || links[0].ifname!=='lo' || !links[0].flags.includes('UP') || capture('ip',['route','show'])!=='' || capture('ip',['-6','route','show','default'])!=='') throw new Error('Unexpected network interface or external route');
    if(process.env.CATALOGUE_LIVE_AUTH || process.env.CATALOGUE_LIVE_SUBMIT || process.env.NODE_OPTIONS) throw new Error('Unsafe inherited environment');
    const ports=[5173,4785,4480,65000,65001];
    for(const port of ports) await new Promise((ok,fail)=>{
      const server=createServer();server.once('error',fail);
      server.listen(port,'127.0.0.1',()=>server.close(ok));
    });
    if(acceptance && !/^CapEff:\s+0*400$/m.test(readFileSync('/proc/self/status','utf8'))) throw new Error('Acceptance sandbox must retain only namespace NET_BIND_SERVICE capability');
    report.isolation={namespaceCapabilities:acceptance?['NET_BIND_SERVICE']:undefined,filesystem:acceptance?'minimal-mount-namespace-root-tools-and-temp-only':'trusted-source-temporary-home',hostServicePortsAvailable:ports,type:'unprivileged-user-network-pid-namespace',network:net,interfaces:['lo'],externalRoutes:0,temporaryHome:true,trackedSourceSnapshot:true};save();
    report.versions.npm=capture('npm',['--version']);
    report.versions.rust=capture('rustc',['--version']);
    report.versions.cargo=capture('cargo',['--version']);
    report.versions.rustTargets=capture('rustup',['target','list','--installed']).split('\n');
    report.versions.ffmpeg=capture('ffmpeg',['-version']).split('\n')[0];
    report.versions.ffprobe=capture('ffprobe',['-version']).split('\n')[0];save();
    const npm = async (name,kind='node',skips=0) => execute(name.replaceAll(':','-'),'npm',['run',name],kind,skips);
    let checks = [
      ()=>execute('dependencies','npm',['ci','--offline','--ignore-scripts','--no-audit','--no-fund']),
      ()=>npm('test:local-ci','node'),
      ()=>npm('test','node'),
      ()=>npm('test:catalogue','node',1),
      ()=>npm('test:review','node'),
      ()=>npm('test:viewer','node'),
      ()=>npm('build','command'),
    ];
    if(!quick) checks.splice(1,0,()=>npm('demo:vod','command'),()=>npm('test:fixtures'),()=>npm('test:vod'),()=>npm('test:creator'),()=>npm('test:ingest'));
    if(!quick) checks.push(
      ()=>execute('test-browser','npm',['run','test:browser','--','--reporter=list'],'playwright',1),
      ()=>execute('test-live-ui','npm',['run','test:live-ui','--','--reporter=list'],'playwright'),
      ()=>execute('test-upload-ui','npm',['run','test:upload-ui','--','--reporter=list'],'playwright'),
      ()=>execute('rust-test','cargo',['test','--locked','--offline','--manifest-path','dna/video_catalogue/Cargo.toml'],'rust'),
      ()=>execute('wasm-build','cargo',['build','--locked','--offline','--manifest-path','dna/video_catalogue/Cargo.toml','--release','--target','wasm32-unknown-unknown'],'command',0,
        {RUSTFLAGS:'--cfg getrandom_backend="unsupported" -C link-arg=--allow-undefined'})
    );
    if(acceptance) checks=[
      ()=>execute('dependencies','npm',['ci','--offline','--ignore-scripts','--no-audit','--no-fund']),
      ()=>execute('real-holochain-authority',process.execPath,['scripts/catalogue-acceptance/run.mjs'],'node')
    ];
    report.expectedSteps=checks.length;save();
    // Run every independent required check even when an earlier one fails.
    for(const check of checks) await check();
    report.complete=report.steps.length===report.expectedSteps;
    report.status=report.complete && report.steps.every(s=>s.status==='PASS') ? 'PASS':'FAIL';
  } catch(error) {report.error=error.message;report.status='FAIL';}
  report.finishedAt=new Date().toISOString();save();
  process.exitCode=report.status==='PASS'?0:1;
}

if(internal) await worker(); else await parent();
