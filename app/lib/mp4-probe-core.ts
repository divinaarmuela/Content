import type { ProbedFacts } from './source-safety-core'

/**
 * WHAT IS REALLY INSIDE THIS .MOV / .MP4 (21 Dec 2026). Pure, no I/O — source-probe.ts fetches the bytes.
 *
 * Instagram refused Alia's ProRes master twice and would have been sent Anthony's HEVC Main10 .mov raw, because
 * nothing in the app knew a file's codecs: only its name and size. Every .mov / .mp4 says what it holds in its
 * movie header (`moov`): each track's handler (`vide`, `soun`, `tmcd`…) and its sample description (`avc1`,
 * `hvc1`, `apcn`, `mp4a`, `lpcm`…), with the H.264 / HEVC profile and bit depth in `avcC` / `hvcC`. That header is
 * a few hundred KB at most, so reading it is a couple of ranged GETs — no download, no ffprobe, no encoder.
 *
 * The answer is ffprobe's vocabulary (`h264`, `hevc`, `prores`, `aac`, `pcm_s16le`, `yuv420p10le`) so the safety
 * rule (source-safety-core) reads it exactly as it would read ffprobe.
 */
export type MovieProbe = {
  container: 'mov' | 'mp4'
  videoCodec: string | null
  videoProfile: string | null
  pixFmt: string | null
  bitDepth: number | null
  audioCodec: string | null
  /** timecode / data tracks — not the picture, not the sound, not Apple's camera metadata (`meta`) */
  extraStreams: number
  /** the movie's length from `mvhd` (22 Dec 2026) — null when the header does not say */
  seconds?: number | null
}

type Box = { type: string; start: number; headerSize: number; size: number }

function u32(b: Uint8Array, o: number): number {
  return ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]
}
function fourcc(b: Uint8Array, o: number): string {
  return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3])
}

/** One box header at `o`, or null when it does not fit. Sizes: 0 = to the end, 1 = 64-bit size follows. */
export function readBoxHeader(b: Uint8Array, o: number, end = b.length): Box | null {
  if (o + 8 > end) return null
  let size = u32(b, o)
  const type = fourcc(b, o + 4)
  let headerSize = 8
  if (size === 1) {
    if (o + 16 > end) return null
    size = u32(b, o + 8) * 2 ** 32 + u32(b, o + 12)
    headerSize = 16
  } else if (size === 0) {
    size = end - o
  }
  if (size < headerSize) return null
  return { type, start: o, headerSize, size }
}

function children(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = []
  let o = from
  while (o + 8 <= to) {
    const box = readBoxHeader(b, o, to)
    if (!box) break
    out.push(box)
    o += box.size
  }
  return out
}

function child(b: Uint8Array, parent: Box, type: string): Box | null {
  return children(b, parent.start + parent.headerSize, Math.min(parent.start + parent.size, b.length))
    .find(c => c.type === type) ?? null
}

const PRORES = new Set(['apcn', 'apch', 'apcs', 'apco', 'ap4h', 'ap4x'])
const PCM: Record<string, string> = {
  lpcm: 'pcm_s16le', sowt: 'pcm_s16le', twos: 'pcm_s16be', in24: 'pcm_s24le', in32: 'pcm_s32le',
  fl32: 'pcm_f32le', fl64: 'pcm_f64le', ipcm: 'pcm_s16le', raw: 'pcm_u8', 'raw ': 'pcm_u8', NONE: 'pcm_s16be',
}

const AVC_PROFILES: Record<number, string> = {
  66: 'Baseline', 77: 'Main', 88: 'Extended', 100: 'High', 110: 'High 10', 122: 'High 4:2:2', 244: 'High 4:4:4',
}

function pixFmtOf(chroma: number, depth: number): string {
  const base = chroma === 3 ? 'yuv444p' : chroma === 2 ? 'yuv422p' : chroma === 0 ? 'gray' : 'yuv420p'
  return depth > 8 ? `${base}${depth}le` : base
}

/** The video sample entry (`avc1`, `hvc1`, `apcn`…) → codec, profile, picture format, bit depth. */
function judgeVideoEntry(b: Uint8Array, entry: Box): Pick<MovieProbe, 'videoCodec' | 'videoProfile' | 'pixFmt' | 'bitDepth'> {
  const t = entry.type
  // a VisualSampleEntry carries 78 bytes of fields before its own child boxes
  const kids = children(b, entry.start + entry.headerSize + 78, Math.min(entry.start + entry.size, b.length))
  if (t === 'avc1' || t === 'avc3') {
    const avcC = kids.find(k => k.type === 'avcC')
    if (!avcC) return { videoCodec: 'h264', videoProfile: null, pixFmt: null, bitDepth: null }
    const d = avcC.start + avcC.headerSize
    const profileIdc = b[d + 1]
    let chroma = 1
    let depth = 8
    // High-family profiles append chroma format and bit depth after the SPS / PPS lists
    if ([100, 110, 122, 144, 244].includes(profileIdc)) {
      let o = d + 5
      const nSps = b[o] & 0x1f; o += 1
      for (let i = 0; i < nSps && o + 2 <= b.length; i++) o += 2 + ((b[o] << 8) | b[o + 1])
      const nPps = b[o]; o += 1
      for (let i = 0; i < nPps && o + 2 <= b.length; i++) o += 2 + ((b[o] << 8) | b[o + 1])
      if (o + 3 <= avcC.start + avcC.size) {
        chroma = b[o] & 0x03
        depth = (b[o + 1] & 0x07) + 8
      } else if (profileIdc === 110) depth = 10
      else if (profileIdc === 122) { chroma = 2; depth = 10 }
    }
    return { videoCodec: 'h264', videoProfile: AVC_PROFILES[profileIdc] ?? String(profileIdc), pixFmt: pixFmtOf(chroma, depth), bitDepth: depth }
  }
  if (t === 'hvc1' || t === 'hev1' || t === 'dvh1' || t === 'dvhe') {
    const hvcC = kids.find(k => k.type === 'hvcC')
    if (!hvcC || hvcC.size < hvcC.headerSize + 23) return { videoCodec: 'hevc', videoProfile: null, pixFmt: null, bitDepth: null }
    const d = hvcC.start + hvcC.headerSize
    const profileIdc = b[d + 1] & 0x1f
    const chroma = b[d + 16] & 0x03
    const depth = (b[d + 17] & 0x07) + 8
    const profile = profileIdc === 1 ? 'Main' : profileIdc === 2 ? 'Main 10' : profileIdc === 4 ? 'Rext' : String(profileIdc)
    return { videoCodec: 'hevc', videoProfile: profile, pixFmt: pixFmtOf(chroma, depth), bitDepth: depth }
  }
  if (PRORES.has(t)) {
    const is444 = t === 'ap4h' || t === 'ap4x'
    return { videoCodec: 'prores', videoProfile: t, pixFmt: is444 ? 'yuva444p10le' : 'yuv422p10le', bitDepth: 10 }
  }
  if (t === 'AVdh' || t === 'AVdn') return { videoCodec: 'dnxhd', videoProfile: t, pixFmt: null, bitDepth: null }
  if (t === 'av01') return { videoCodec: 'av1', videoProfile: null, pixFmt: null, bitDepth: null }
  if (t === 'vp09') return { videoCodec: 'vp9', videoProfile: null, pixFmt: null, bitDepth: null }
  if (t === 'mp4v') return { videoCodec: 'mpeg4', videoProfile: null, pixFmt: null, bitDepth: null }
  if (t === 'jpeg' || t === 'mjpa' || t === 'mjpb') return { videoCodec: 'mjpeg', videoProfile: null, pixFmt: null, bitDepth: null }
  return { videoCodec: t.trim().toLowerCase() || 'unknown', videoProfile: null, pixFmt: null, bitDepth: null }
}

function audioCodecOf(t: string): string {
  if (t === 'mp4a') return 'aac'
  if (PCM[t]) return PCM[t]
  if (t === 'ac-3') return 'ac3'
  if (t === 'ec-3') return 'eac3'
  if (t === 'Opus') return 'opus'
  if (t === 'alac') return 'alac'
  if (t === '.mp3') return 'mp3'
  return t.trim().toLowerCase() || 'unknown'
}

/**
 * Read a `moov` box (the bytes of the box itself, header included). `ftypBrand` is the file's major brand
 * (`qt  ` = QuickTime .mov), when known. Null when the bytes are not a movie header.
 */
export function parseMoov(moov: Uint8Array, ftypBrand?: string | null): MovieProbe | null {
  const root = readBoxHeader(moov, 0)
  if (!root || root.type !== 'moov') return null
  const out: MovieProbe = {
    container: ftypBrand?.startsWith('qt') ? 'mov' : 'mp4',
    videoCodec: null, videoProfile: null, pixFmt: null, bitDepth: null, audioCodec: null, extraStreams: 0,
  }
  // LENGTH (22 Dec 2026, Justin's VIDEO 03 v3): a replaced video had no measured length, so LinkedIn's copy was
  // budgeted for 30 minutes and refused. mvhd: version(1) flags(3), then v0 u32 times / v1 u64 times.
  const mvhd = child(moov, root, 'mvhd')
  if (mvhd) {
    const o = mvhd.start + mvhd.headerSize
    const v = moov[o]
    const scale = v === 1 ? u32(moov, o + 20) : u32(moov, o + 12)
    const dur = v === 1 ? u32(moov, o + 24) * 2 ** 32 + u32(moov, o + 28) : u32(moov, o + 16)
    if (scale > 0 && dur > 0 && dur !== 0xffffffff) out.seconds = dur / scale
  }
  let sawVideo = false
  let sawAudio = false
  for (const trak of children(moov, root.headerSize, Math.min(root.size, moov.length)).filter(c => c.type === 'trak')) {
    const mdia = child(moov, trak, 'mdia')
    if (!mdia) continue
    const hdlr = child(moov, mdia, 'hdlr')
    // hdlr: version/flags (4), pre_defined / component type (4), handler subtype (4)
    const handler = hdlr ? fourcc(moov, hdlr.start + hdlr.headerSize + 8) : ''
    const minf = child(moov, mdia, 'minf')
    const stbl = minf ? child(moov, minf, 'stbl') : null
    const stsd = stbl ? child(moov, stbl, 'stsd') : null
    // stsd: version/flags (4), entry count (4), then the entries
    const entry = stsd ? readBoxHeader(moov, stsd.start + stsd.headerSize + 8, Math.min(stsd.start + stsd.size, moov.length)) : null
    if (handler === 'vide' && !sawVideo) {
      sawVideo = true
      if (entry) Object.assign(out, judgeVideoEntry(moov, entry))
    } else if (handler === 'soun' && !sawAudio) {
      sawAudio = true
      if (entry) out.audioCodec = audioCodecOf(entry.type)
    } else if (handler === 'tmcd' || handler === 'data' || handler === 'text' || handler === 'sbtl') {
      out.extraStreams++
    } else if (handler === 'vide' || handler === 'soun') {
      // a second picture or sound track (an alternate angle, a stem) — not what a phone writes
      out.extraStreams++
    }
    // 'meta' (Apple's mebx camera metadata) is on ordinary iPhone .movs Instagram takes every day: not counted
  }
  return out
}

/** The probe as the safety rule reads it. */
export function factsFromProbe(p: MovieProbe | null | undefined): ProbedFacts {
  if (!p) return {}
  return {
    container: p.container,
    ...(p.videoCodec ? { videoCodec: p.videoCodec } : {}),
    ...(p.pixFmt ? { pixFmt: p.pixFmt } : {}),
    ...(p.bitDepth != null ? { bitDepth: p.bitDepth } : {}),
    ...(p.audioCodec ? { audioCodec: p.audioCodec } : {}),
    extraStreams: p.extraStreams,
  }
}
