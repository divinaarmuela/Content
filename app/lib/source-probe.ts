import 'server-only'
import { encodeKey, table } from '@/lib/db'
import type { SourceProbe } from '@/lib/db-types'
import { factsFromProbe, parseMoov, readBoxHeader, type MovieProbe } from './mp4-probe-core'
import type { ProbedFacts } from './source-safety-core'

/**
 * READ WHAT A STORED VIDEO REALLY IS, ONCE (21 Dec 2026). The I/O half of mp4-probe-core.
 *
 * Ranged GETs against our own storage: walk the top-level boxes (16 bytes each) to find `moov`, then fetch just
 * that box. No download of the picture, no encoder, no ffprobe — a handful of requests and well under a second for
 * a fast host, bounded by `timeoutMs` in any case. The answer is kept in `source_probes` (one row per URL), so the
 * booking and the publish path read the same verdict and the file is only ever probed once.
 *
 * Never throws. No answer → the caller falls back to the rule it had before (name, type, size).
 */

const MAX_MOOV_BYTES = 24 * 1024 * 1024
const MAX_TOP_BOXES = 64

function probeId(url: string): string {
  return encodeKey(url).slice(0, 700)
}

function fromRow(row: SourceProbe | null): MovieProbe | null {
  if (!row || row.error) return null
  return {
    container: row.container === 'mov' ? 'mov' : 'mp4',
    videoCodec: row.video_codec, videoProfile: row.video_profile, pixFmt: row.pix_fmt,
    bitDepth: row.bit_depth, audioCodec: row.audio_codec, extraStreams: row.extra_streams ?? 0,
  }
}

async function range(url: string, from: number, to: number, signal: AbortSignal): Promise<Uint8Array | null> {
  const res = await fetch(url, { headers: { Range: `bytes=${from}-${to}` }, signal })
  // a host that ignores Range would send the whole file: refuse rather than read it
  if (res.status !== 206) { await res.body?.cancel().catch(() => {}); return null }
  return new Uint8Array(await res.arrayBuffer())
}

/** Read the movie header off the file itself. */
export async function readMovieHeader(url: string, timeoutMs = 20_000): Promise<MovieProbe | null> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    let offset = 0
    let brand: string | null = null
    for (let i = 0; i < MAX_TOP_BOXES; i++) {
      const head = await range(url, offset, offset + 31, ctrl.signal)
      if (!head || head.length < 8) return null
      const box = readBoxHeader(head, 0, head.length)
      if (!box) return null
      if (box.type === 'ftyp' && head.length >= 12) brand = String.fromCharCode(head[8], head[9], head[10], head[11])
      if (box.type === 'moov') {
        if (box.size > MAX_MOOV_BYTES) return null
        const moov = await range(url, offset, offset + box.size - 1, ctrl.signal)
        return moov ? parseMoov(moov, brand) : null
      }
      if (box.size <= 0) return null
      offset += box.size
    }
    return null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * The file's codecs: from the row if it was probed before, otherwise read now (bounded) and kept.
 * `timeoutMs` bounds the read; the publish path gives it up to a minute, a booking less.
 */
export async function probeSource(url: string, opts: { timeoutMs?: number } = {}): Promise<MovieProbe | null> {
  if (!url || !/\.(mov|mp4|m4v|qt)(\?|#|$)/i.test(safePath(url))) return null
  const id = probeId(url)
  const probes = table<SourceProbe>('source_probes')
  try {
    const row = await probes.get(id)
    if (row && !row.error) return fromRow(row)
  } catch { /* read failed: probe anyway */ }
  const probe = await readMovieHeader(url, opts.timeoutMs ?? 20_000)
  try {
    await probes.upsert({
      id, source_url: url,
      container: probe?.container ?? null,
      video_codec: probe?.videoCodec ?? null,
      video_profile: probe?.videoProfile ?? null,
      pix_fmt: probe?.pixFmt ?? null,
      bit_depth: probe?.bitDepth ?? null,
      audio_codec: probe?.audioCodec ?? null,
      extra_streams: probe?.extraStreams ?? null,
      error: probe ? null : 'could not read the movie header',
      probed_at: new Date().toISOString(),
    })
  } catch (e) {
    console.warn('[source-probe] could not keep the probe of', url, e instanceof Error ? e.message : e)
  }
  return probe
}

/** The video's length read off its own header (not cached: one small ranged read). Undefined when unknown. */
export async function movieSecondsOf(url: string, timeoutMs = 30_000): Promise<number | undefined> {
  if (!url || !/\.(mov|mp4|m4v|qt)(\?|#|$)/i.test(safePath(url))) return undefined
  const p = await readMovieHeader(url, timeoutMs).catch(() => null)
  return p?.seconds && Number.isFinite(p.seconds) && p.seconds > 0 ? p.seconds : undefined
}

/** The probe as the safety rule reads it — `{}` when nothing could be learned. */
export async function sourceFactsOf(url: string, opts: { timeoutMs?: number } = {}): Promise<ProbedFacts> {
  const probe = await probeSource(url, opts).catch(() => null)
  return factsFromProbe(probe)
}

function safePath(url: string): string {
  try { return new URL(url).pathname } catch { return url.split(/[?#]/)[0] }
}
