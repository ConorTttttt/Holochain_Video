import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCounts, assess, markdown } from '../scripts/local-ci/report.mjs';

test('a successful process cannot conceal missing, cancelled or skipped required tests',()=>{
  const base={exitCode:0,counts:{passed:4,failed:0,skipped:0}};
  assert.equal(assess(base,'node'),'PASS');
  assert.equal(assess({...base,exitCode:1},'node'),'FAIL');
  assert.equal(assess({...base,counts:null},'node'),'FAIL');
  for(const change of [{passed:0},{failed:1},{skipped:1},{cancelled:1}]) {
    assert.equal(assess({...base,counts:{...base.counts,...change}},'node'),'FAIL');
  }
  const live={...base,counts:{...base.counts,skipped:1}};
  assert.equal(assess(live,'node',1),'PASS');
  assert.equal(assess(base,'node',1),'FAIL');
  assert.equal(assess({...base,timedOut:true},'command'),'FAIL');
});
test('counts distinguish Node, browser and Rust results without claiming empty tests passed',()=>{
  assert.deepEqual(parseCounts('# tests 5\n# pass 4\n# fail 0\n# skipped 1\n# cancelled 0\n','node'),
    {total:5,passed:4,failed:0,skipped:1,cancelled:0});
  assert.deepEqual(parseCounts('1 skipped\n31 passed (17.7s)\n','playwright'),{passed:31,failed:0,skipped:1});
  assert.deepEqual(parseCounts('test result: ok. 4 passed; 0 failed; 0 ignored;\ntest result: ok. 0 passed; 0 failed; 0 ignored;','rust'),{passed:4,failed:0,skipped:0});
  assert.equal(parseCounts('did not run','node'),null);
  assert.equal(parseCounts('did not run','playwright'),null);
});
test('quick evidence explicitly separates development success from full acceptance',()=>{
  const report=markdown({status:'PASS',mode:'quick',steps:[],manualExclusions:[],versions:{}});
  assert.match(report,/not full release acceptance/);
  assert.match(report,/does not change GitHub check results or branch protections/);
});
