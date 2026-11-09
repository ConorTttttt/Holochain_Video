import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogueGrantScope } from '../scripts/catalogue-grant-scope.mjs';
test('publisher grants allow inspection without review writes or unrestricted functions', () => {
  const scope = catalogueGrantScope();
  assert.equal(scope.type, 'listed');
  assert.equal(scope.value.length, 6);
  assert.ok(scope.value.every(([z]) => z === 'video_catalogue'));
  assert.ok(scope.value.some(([,n]) => n === 'my_reviewer_authority'));
  assert.ok(!scope.value.some(([,n]) => n === 'submit_rights_review'));
  assert.deepEqual(catalogueGrantScope(true).value, [...scope.value, ['video_catalogue','submit_rights_review']]);
});
