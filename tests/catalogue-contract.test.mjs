ERROR 'blob_sha' is a required property

Failed validating 'required' in schema:
    {'properties': {'repository_full_name': {'description': 'Repository in '
                                                            '`owner/name` '
                                                            'form, such as '
                                                            '`openai/openai`. '
                                                            'This maps to '
                                                            'GitHub REST '
                                                            '`owner` and '
                                                            '`repo` path '
                                                            'parameters: '
                                                            'https://docs.github.com/en/rest/repos/repos#get-a-repository',
                                             'title': 'Repository Full '
                                                      'Name',
                                             'type': 'string'},
                    'blob_sha': {'description': 'Blob SHA returned by '
                                                'GitHub.',
                                 'title': 'Blob Sha',
                                 'type': 'string'}},
     'required': ['repository_full_name', 'blob_sha'],
     'title': 'fetch_blob_input',
     'type': 'object'}

On instance:
    {'repository_full_name': 'ConorTttttt/Holochain_Video'}
test('rights review is author-bound to immutable DNA governance and grants no playable state',()=>{
  const integrity=readFileSync('dna/video_catalogue/integrity/src/lib.rs','utf8');
  const coordinator=readFileSync('dna/video_catalogue/coordinator/src/lib.rs','utf8');
  const manifest=readFileSync('dna/video_catalogue/workdir/dna.yaml','utf8');
  assert.match(manifest,/reviewer_agents: \[\]/);
  assert.match(integrity,/\#\[dna_properties\]/);
  assert.match(integrity,/reviewer_allowed\(author\)/);
  assert.match(integrity,/proposal\.publisher==author\.to_string\(\)/);
  assert.match(integrity,/d\.grants_playback \|\| d\.grants_export/);
  assert.match(coordinator,/fn submit_rights_review/);
  assert.match(coordinator,/reviewer_allowed\(&me\)/);
  assert.doesNotMatch(coordinator,/pub fn publish_video/);
});
