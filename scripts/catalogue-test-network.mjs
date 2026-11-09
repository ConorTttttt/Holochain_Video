import { readlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
// Narrow literal subset of generated conductor YAML. No aliases, merges,
// duplicate keys, arbitrary transport objects or URL normalization is allowed.
const ENDPOINT='http://127.0.0.1:9/';
const advancedError=()=>Error('Offline test network guard: advanced network overrides are not allowed except the exact loopback plaintext opt-in.');
export function assertOfflineCatalogueTestNetwork(config) {
  if(typeof config!=='string')throw Error('Offline test network guard: network section missing.');
  const lines=config.split(/\r?\n/);
  const roots=lines.map((line,index)=>/^network:/.test(line)?index:-1).filter(i=>i>=0);
  if(roots.length!==1||!/^network:[ \t]*(?:#.*)?$/.test(lines[roots[0]]))throw Error('Offline test network guard: network section missing or duplicated.');
  const start=roots[0]+1;
  let end=start;
  while(end<lines.length && (/^\s/.test(lines[end])||!lines[end].trim()||/^#/.test(lines[end])))end++;
  const network=lines.slice(start,end);
  if(network.some(line=>/\t|<<:|:\s*[&*]/.test(line)))throw advancedError();
  for(const key of ['bootstrap_url','relay_url']) {
    const matches=network.filter(line=>new RegExp('^\\s+'+key+':').test(line));
    if(matches.length!==1||!matches[0].startsWith('  '+key+':'))throw Error('Offline test network guard: expected exactly one '+key+'.');
    const value=matches[0].slice(('  '+key+':').length).trim().replace(/[ \t]+#.*$/,'');
    if(![ENDPOINT,"'"+ENDPOINT+"'",'"'+ENDPOINT+'"'].includes(value))throw Error('Offline test network guard: '+key+' must use pinned 127.0.0.1:9; public bootstrap/relay refused.');
  }
  const indices=network.map((line,index)=>/^\s+advanced:/.test(line)?index:-1).filter(i=>i>=0);
  if(indices.length===0)return true; // unset is the conductor's default None
  if(indices.length!==1||!/^  advanced:/.test(network[indices[0]]))throw advancedError();
  const index=indices[0];let stop=index+1;
  while(stop<network.length && (/^ {3,}\S/.test(network[stop])||!network[stop].trim()||/^\s*#/.test(network[stop])))stop++;
  const block=network.slice(index,stop).filter(line=>line.trim()&&!/^\s*#/.test(line)).join('\n');
  if(/^  advanced:[ \t]*(?:null|~)[ \t]*(?:#.*)?$/.test(block))return true;
  // Exact JSON/YAML flow object, or the equivalent generated block object.
  const flow=/^  advanced:[ \t]*\{[ \t]*(?:irohTransport|"irohTransport"|'irohTransport')[ \t]*:[ \t]*\{[ \t]*(?:relayAllowPlainText|"relayAllowPlainText"|'relayAllowPlainText')[ \t]*:[ \t]*true[ \t]*\}[ \t]*\}[ \t]*(?:#.*)?$/;
  const nested=/^  advanced:[ \t]*\n    irohTransport:[ \t]*\n      relayAllowPlainText:[ \t]*true[ \t]*(?:#.*)?$/;
  if(!flow.test(block)&&!nested.test(block))throw advancedError();
  return true;
}

// Pure predicate shared by the real namespace checks and regression tests.
export function assertLoopbackNamespace({network,parentNetwork,interfaces,routesV4,routesV6}) {
  if(!/^net:\[\d+\]$/.test(network||'')||!/^net:\[\d+\]$/.test(parentNetwork||'')||network===parentNetwork ||
    !Array.isArray(interfaces)||interfaces.length!==1||interfaces[0].ifname!=='lo'||!interfaces[0].flags?.includes('UP')||
    routesV4.trim()!==''||routesV6.trim()!=='')throw Error('Verified distinct loopback-only network namespace is required.');
  return true;
}

export function assertIsolatedCatalogueTestNamespace() {
  const ip=args=>execFileSync('ip',args,{encoding:'utf8',timeout:5000});
  return assertLoopbackNamespace({network:readlinkSync('/proc/self/ns/net'),parentNetwork:process.env.LOCAL_CI_PARENT_NET,
    interfaces:JSON.parse(ip(['-j','link','show'])),routesV4:ip(['route','show']),routesV6:ip(['-6','route','show','default'])});
}
