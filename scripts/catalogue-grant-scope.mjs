// Explicit cell-scoped grants. DNA governance independently enforces review authority.
export function catalogueGrantScope(reviewer = false) {
  const names = ['my_agent_key', 'my_video_proposals', 'submit_video_proposal',
    'get_video_proposal', 'my_reviewer_authority', 'get_rights_reviews'];
  if (reviewer) names.push('submit_rights_review');
  return { type: 'listed', value: names.map(name => ['video_catalogue', name]) };
}
