// Guard for destructive isolated two-agent security harness.
// In Holochain 0.7, 'hc sandbox create network mem' can still produce
// public default bootstrap/relay URLs; it is NOT an offline guarantee.
// An explicitly unreachable loopback endpoint prevents connecting to
// public bootstrap/relay. Guard deliberately rejects custom advanced config.
const KEYS=['bootstrap_url','relay_url'];
const ENDPOINT='http://127.0.0.1:9/';

export function assertOfflineCatalogueTestNetwork(config) {
  if (typeof config!=='string' || !/^network:\s*$/m.test(config)) {
    throw Error('Offline test network guard: network section missing.');
  }
  for (const key of KEYS) {
    const expr=new RegExp('^\\s{2,}'+key+':\\s*(.*?)\\s*(?:#.*)?$', 'gm');
    const matches=[...config.matchAll(expr)];
    if (matches.length!==1) {
      throw Error('Offline test network guard: expected exactly one '+key+'.');
    }
    const raw=matches[0][1].trim().replace(/^['"]|['"]$/g,'');
    let url;
    try { url=new URL(raw); } catch {
      throw Error('Offline test network guard: malformed '+key+'.');
    }
    if (url.href!==ENDPOINT) {
      throw Error('Offline test network guard: '+key+' must use unreachable 127.0.0.1:9; public bootstrap/relay refused.');
    }
  }
  // Reject any advanced transport overrides, which can connect elsewhere
  // even if the top-level endpoints are local. A scalar null is acceptable.
  const advanced=[...config.matchAll(/^\s{2,}advanced:\s*(.*)$/gm)];
  if (advanced.length>1 ||
      (advanced.length===1 && !/^(?:~|null)(?:\s*#.*)?$/.test(advanced[0][1].trim()))) {
    throw Error('Offline test network guard: advanced network overrides are not allowed.');
  }
  return true;
}
