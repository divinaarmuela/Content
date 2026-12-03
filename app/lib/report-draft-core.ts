/**
 * A REPORT'S UNSAVED EDITS ARE KEPT (the owner, 3 Dec 2026: "can you make it autosave"). On 3 Dec Renee edited
 * Intersign's November report for two hours behind a Save button that would not light; everything she had typed
 * lived only in her browser tab, where nobody else could reach it and one refresh would have ended it.
 *
 * While a report is open for editing, what is on the screen is sent to the server a few seconds after each change
 * and kept on the report as a DRAFT — beside the saved text, never in place of it:
 *   - the client's portal, the PDF and Share read `body`, so a half-written sentence never reaches a client;
 *   - a draft makes no "Earlier version" (those are for real saves) and does not move the report's saved time;
 *   - Save turns the draft into the saved text and clears it; Cancel and Build again clear it;
 *   - opening the report with a draft waiting brings it back, saying whose it is and from when.
 */
export type ReportDraft = { body: string; body_doc: string | null; at: string; by: string | null }

/** how long after the last change the draft is sent */
export const DRAFT_AFTER_MS = 3000
const BODY_MAX = 200_000
const DOC_MAX = 900_000

/** What the server keeps from what it was sent — null when there is nothing worth keeping. */
export function cleanDraft(input: unknown, by: string | null, now: string): ReportDraft | null {
  if (!input || typeof input !== 'object') return null
  const d = input as { body?: unknown; body_doc?: unknown }
  if (typeof d.body !== 'string') return null
  const doc = typeof d.body_doc === 'string' && d.body_doc.length <= DOC_MAX ? d.body_doc : null
  // an empty page with no pictures or figures on it is not a draft: it is somebody having selected all and deleted
  if (!d.body.trim() && !/"type":"(image|reportFigure)"/.test(doc ?? '')) return null
  return { body: d.body.slice(0, BODY_MAX), body_doc: doc, at: now, by }
}

/** The draft waiting on a report, read safely. */
export function readDraft(report: { draft?: unknown } | null | undefined): ReportDraft | null {
  const d = report?.draft as Partial<ReportDraft> | null | undefined
  if (!d || typeof d !== 'object' || typeof d.body !== 'string' || typeof d.at !== 'string') return null
  return { body: d.body, body_doc: typeof d.body_doc === 'string' ? d.body_doc : null, at: d.at, by: typeof d.by === 'string' ? d.by : null }
}

/** Is the draft different from what is saved? One equal to the saved text is nothing to bring back. */
export function draftDiffers(draft: ReportDraft | null, saved: { body?: string | null; body_doc?: string | null }): boolean {
  if (!draft) return false
  return draft.body !== (saved.body ?? '') || (draft.body_doc ?? '') !== (saved.body_doc ?? '')
}

/** "unsaved edits by Renée YY, kept at 3:41 pm" — the day too, when it was not today. */
export function draftWords(draft: ReportDraft, people: Record<string, string>, viewerId: string | null, now: number, tz = 'Australia/Melbourne'): string {
  const at = new Date(draft.at)
  const sameDay = at.toLocaleDateString('en-CA', { timeZone: tz }) === new Date(now).toLocaleDateString('en-CA', { timeZone: tz })
  const time = at.toLocaleTimeString('en-AU', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).replace(/[  ]/g, ' ')
  const day = sameDay ? '' : ` on ${at.toLocaleDateString('en-AU', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')}`
  const who = draft.by && draft.by === viewerId ? 'Your unsaved edits' : `Unsaved edits by ${draft.by ? people[draft.by] ?? 'someone on the team' : 'someone on the team'}`
  return `${who}, kept at ${time}${day}`
}
