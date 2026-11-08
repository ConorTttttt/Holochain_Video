// Opt-in: CATALOGUE_LIVE_AUTH=<path to a renewed private auth file> with a running conductor.
// Never prints credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseCatalogueAuthFile } from '../src/core/catalogue-auth.js';
import { connectVideoCatalogue, catalogueZomeCall, closeVideoCatalogue } from '../src/core/catalogue-connection.js';

const file=process.env.CATALOGUE_LIVE_AUTH;
test('real auth file imports, connects and signs a zome call', {skip:!file}, async()=>{
  const bundle=parseCatalogueAuthFile(JSON.parse(fs.readFileSync(file,'utf8')));
  const c=await connectVideoCatalogue({port:bundle.port,token:bundle.token,authBundle:bundle});
  try {
    assert.equal(c.appId,'video_catalogue');
    assert.equal((await catalogueZomeCall(c,'my_agent_key',null)).length,39);
  } finally { await closeVideoCatalogue(c); }
});
