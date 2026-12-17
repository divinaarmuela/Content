/**
 * WHERE THE COVER PICKER READS A VIDEO FROM, IN WHAT ORDER. Pure.
 *
 * Karly, 17 Dec 2026: "the dashboard gets a bit laggy and had trouble loading when I'm changing the media or the
 * cover image/frame. It freezes so much sometimes I need to refresh." Timed in the live page that day, the same
 * 78 MB encoder copy, eight stills:
 *
 *   straight from the bucket (crossOrigin)    2.4 s   about 0.3 s a still
 *   through /api/assets/stream               ~17 s   about 2 s a still
 *
 * and the 323 MB original, which the picker reads until the copy is made — so straight after the media is changed —
 * gave eight stills in 6 s from the bucket and stalled on the second through our server.
 *
 * The server route was added on 22 Sep 2026 because Chrome refused the bucket's file read across origins. It read
 * fine on 17 Dec, so the bucket goes first and our server stays as the second try for a browser that is refused.
 */

/** how long one move of the hidden player may take before the picker says so and lets go */
export const FRAME_WAIT_MS = 15_000

/** the addresses to try, in order, without repeats: the file itself, then the same file through our own server */
export function frameSources(direct: string, throughServer: string): string[] {
  const out: string[] = []
  for (const u of [direct, throughServer]) if (u && !out.includes(u)) out.push(u)
  return out
}
