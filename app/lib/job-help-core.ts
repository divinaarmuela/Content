/**
 * WHAT EACH BUTTON ON THE JOB PAGE DOES, IN ONE LINE (the owner, 24 Dec 2026: "can you put an explainer what it does …
 * always be there for each button so they know"). Shown under the button at all times, never only on hover, so it works
 * on a phone. Pure words: every line says what the press really does, so change the line when the press changes.
 */
export const JOB_HELP = {
  editor: 'Who is making it. Pick another name to hand it over.',
  send_to_client: 'You checked it. It goes on the client’s portal. No email is sent.',
  approve_no_client: 'You checked it. This client does not need to approve, so it is ready to post.',
  send_for_review: 'Finished editing? This asks the team to check it first.',
  send_back: 'Something needs fixing. Say what, and the editor is told.',
  log_approval: 'The client said yes by message or phone. This marks it approved.',
  hand_part: 'Send the approved videos to the person who posts them.',
  resend: 'Nothing to change. It goes back on the client’s portal.',
  copy_portal: 'Copies the link so you can send it to the client yourself.',
  notify_client: 'Pick who gets an email with the link to this job.',
  hand_to: 'Approved. Pick who posts it.',
  client_view: 'Opens the client’s portal, just as they see it.',
  on_it: 'Tells the team you have started.',
  footage: 'Opens the raw files to edit from.',
  details: 'The brief, due date, settings and history.',
  brand: 'The client’s logos, colours and fonts.',
  other_link: 'Wrong files? Paste a new link to replace these videos.',
  new_version_link: 'Fixed them all? Paste the new link. Or press the dots on one video.',
  comment_team: 'Only the team can read this.',
  comment_client: 'The client reads this on their portal.',
  compare: 'Pick videos and watch them side by side.',
  replace: 'Upload a new version. The old one is kept.',
  versions: 'Watch the old and new versions side by side.',
  tag: 'Add a label the team can see.',
  delete: 'Takes this video off the job.',
} as const
export type JobHelpKey = keyof typeof JOB_HELP

/** the line under a manager's button, by where the press takes the job; null when there is nothing true to say */
export function actionHelp(action: { kind: string; to?: string | null }, from: string): string | null {
  if (action.kind === 'send_back' || action.to === 'revision_required') return JOB_HELP.send_back
  if (action.to === 'client_review') return from === 'client_changes_requested' ? JOB_HELP.resend : JOB_HELP.send_to_client
  if (action.to === 'approved_for_scheduling') return from === 'client_review' ? JOB_HELP.log_approval : JOB_HELP.approve_no_client
  if (action.to === 'quality_check') return JOB_HELP.send_for_review
  return null
}
