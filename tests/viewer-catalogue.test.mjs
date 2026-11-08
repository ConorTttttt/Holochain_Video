import test from 'node:test';
import assert from 'node:assert/strict';
import { listViewerFixtures, findViewerFixture, browseViewerFixtures,
  playableViewerSource, formatViewerDuration } from '../src/core/viewer-catalogue.js';
import { parseViewerHash, viewerHash } from '../src/core/viewer-navigation.js';

test('demo collection is local, finite, labelled and has no approved creator media', () => {
  const fixtures = listViewerFixtures();
  assert.equal(fixtures.length, 3);
  assert.equal(new Set(fixtures.map(x=>x.id)).size,3);
  for (const item of fixtures) {
    assert.equal(item.status,'synthetic_demo');
    assert.equal(item.published,false);
    assert.equal(findViewerFixture(item.id),item);
    const source=playableViewerSource(item);
    assert.ok(source);
    assert.equal(source.origin,'demo');
    assert.ok(source.url.startsWith('./'));
    assert.doesNotMatch(JSON.stringify(item),/https?:\/\/|uhCkk|licenceRef|privateKey/);
  }
});

test('a fake Holochain reviewed proposal or cloned fixture cannot become playable', () => {
  assert.equal(playableViewerSource({status:'awaiting_review',rights_verified:true,publicly_playable:true,fixture:'vod'}),null);
  assert.equal(playableViewerSource({...findViewerFixture('adaptive-test'),published:true}),null);
  assert.equal(playableViewerSource({...findViewerFixture('adaptive-test')}),null);
  assert.equal(playableViewerSource(null),null);
});

test('category and search filters handle no matches and reject unrecognised filters', () => {
  assert.equal(browseViewerFixtures({filter:'MP4'}).length,1);
  assert.equal(browseViewerFixtures({query:'caption'}).length,1);
  assert.equal(browseViewerFixtures({query:'does-not-exist'}).length,0);
  assert.equal(browseViewerFixtures({query:'HLS'}).length,2);
  assert.throws(()=>browseViewerFixtures({filter:'Unverified uploads'}),/category/);
  assert.equal(formatViewerDuration(12),'12 sec');
  assert.equal(formatViewerDuration(182),'3:02');
});

test('only known viewer routes resolve; hash cannot request an arbitrary URL or upload', () => {
  assert.deepEqual(parseViewerHash('#/home'),{page:'home',id:null});
  assert.deepEqual(parseViewerHash('#/explore'),{page:'explore',id:null});
  assert.deepEqual(parseViewerHash('#/video/adaptive-test'),{page:'detail',id:'adaptive-test'});
  assert.deepEqual(parseViewerHash('#/watch/motion-test'),{page:'watch',id:'motion-test'});
  assert.deepEqual(parseViewerHash('#/watch/../../secret'),{page:'home',id:null});
  assert.deepEqual(parseViewerHash('#/video/unknown'),{page:'home',id:null});
  assert.equal(viewerHash('detail','caption-test'),'#/video/caption-test');
  assert.throws(()=>viewerHash('watch','../bad'),/Invalid/);
});
