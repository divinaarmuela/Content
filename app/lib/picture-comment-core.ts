/**
 * A COMMENT ON ONE PICTURE OF A POST — the rules (pure; tests/picture-comment-core.test.ts).
 *
 * The owner, 30 Nov 2026: "client can leave comments on each carousel … like each card … and reflect in post
 * approval". The portal's Scheduling sheet took a comment on the whole post only, so "fix the price" on a
 * seven-picture carousel did not say which picture. A comment may now name the picture it is about. It is stored
 * exactly as the review page's per-file notes already are (`post_comments.file_url` + `slide_index`), so the post
 * window's Notes tab files it under that picture with nothing new to build there.
 */

type PostFile = { url: string; type?: string | null }

export type CommentTarget = { ok: true; file_url: string | null; slide_index: number | null } | { ok: false }

/**
 * What a comment is about. Nothing named = the whole post. A named picture must be one of the post's own files:
 * the address comes from a page with no login, so anything else is refused, never stored.
 */
export function commentTarget(asked: unknown, files: readonly PostFile[]): CommentTarget {
  if (asked == null || asked === '') return { ok: true, file_url: null, slide_index: null }
  if (typeof asked !== 'string') return { ok: false }
  const at = files.findIndex(f => f.url === asked)
  return at < 0 ? { ok: false } : { ok: true, file_url: asked, slide_index: at }
}

/** "picture" or "video" — the word for one file of a post, as the client would say it */
export function pictureWord(file: PostFile | null | undefined): 'picture' | 'video' {
  return file?.type === 'video' ? 'video' : 'picture'
}

/** What a comment in the thread says it is about: "Picture 3", "Video 2"; null for the whole post. */
export function pictureLabel(fileUrl: string | null | undefined, files: readonly PostFile[]): string | null {
  if (!fileUrl) return null
  const at = files.findIndex(f => f.url === fileUrl)
  if (at < 0) return 'A picture since replaced'
  return `${pictureWord(files[at]) === 'video' ? 'Video' : 'Picture'} ${at + 1}`
}
