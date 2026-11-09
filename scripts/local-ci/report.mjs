export function parseCounts(output,kind) {
  if(kind==='node') {
    const number=key=>{const m=output.match(new RegExp('^# '+key+' (\\d+)$','m'));return m?Number(m[1]):null;};
    if(number('tests')===null) return null;
    return {total:number('tests'),passed:number('pass'),failed:number('fail'),skipped:number('skipped'),cancelled:number('cancelled')};
  }
  if(kind==='rust') {
    const matches=[...output.matchAll(/test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored;/g)];
    if(!matches.length)return null;
    return matches.reduce((a,m)=>({passed:a.passed+ +m[1],failed:a.failed+ +m[2],skipped:a.skipped+ +m[3]}),{passed:0,failed:0,skipped:0});
  }
  if(kind==='playwright') {
    const number=key=>Number(output.match(new RegExp('(\\d+) '+key+'(?:[ \\(\\r\\n]|$)'))?.[1]||0);
    const passed=number('passed'),failed=number('failed'),skipped=number('skipped');
    return passed+failed+skipped ? {passed,failed,skipped}:null;
  }
  return null;
}
export function assess(step,kind,expectedSkips=0) {
  if(step.exitCode!==0||step.timedOut)return 'FAIL';
  if(['node','rust','playwright'].includes(kind)) {
    const c=step.counts;
    if(!c||c.passed<1||c.failed!==0||(c.cancelled||0)!==0||c.skipped!==expectedSkips)return 'FAIL';
  }
  return 'PASS';
}
export function markdown(r) {
  const lines=[`# Local CI: ${r.status}`, '', `Mode: **${r.mode}**${r.mode==='quick'?' (not full release acceptance)':''}`,
    `Commit: ${r.commit||'unknown'} · Branch: ${r.branch||'unknown'} · Dirty: ${r.dirty??'unknown'}`,
    `Started: ${r.startedAt} · Finished: ${r.finishedAt}`, `OS: ${JSON.stringify(r.os)}`,
    `Tools: ${JSON.stringify(r.versions)}`,`Source SHA-256: ${r.sourceSha256||'unavailable'}`, '',
    'Isolation: '+JSON.stringify(r.isolation||'NOT ESTABLISHED'),'',
    '| Command | Result | Counts | Log |','| --- | --- | --- | --- |'];
  for(const s of r.steps) lines.push(`| ${s.command} | ${s.status} (exit ${s.exitCode??'none'}) | ${JSON.stringify(s.counts)} | [log](${s.log}) |`);
  if(r.error)lines.push('',`Failure: ${r.error}`);
  lines.push('','## Separate manual acceptance','',...r.manualExclusions.map(x=>'- '+x),'',
    'PASS requires every command in this mode to execute successfully. Quick PASS is not full acceptance. Only the two named opt-in live tests may be excluded; unexpected skips fail the run.',
    'Local evidence does not change GitHub check results or branch protections. Maintainer approval is required for an alternative acceptance process.','');
  return lines.join('\n');
}
