import { BRAND_BLUE, INK, LOGO_URL, SENDER, SITE, escapeHtml, personalise, safeUrl, type Personal } from './client-email-core'

/**
 * AN EMAIL'S DESIGN (the owner, 21 Dec 2026: "the AI builder is actually the template" — the AI designs the whole
 * email, and any design can be kept as a template). Pure, shared by the page (preview, editor) and the server (send).
 *
 * The AI never writes HTML. It returns a DESIGN: a theme from fixed choices and an ordered list of blocks from a fixed
 * set. sanitizeDesign() is the only door in — unknown blocks are dropped, colours must be hex and readable (WCAG AA,
 * fixed automatically), links http(s), images https, every text capped — and renderDesignHtml() draws it with
 * email-safe HTML: 600px tables, inline styles, web-safe fonts, a hidden preheader, bulletproof buttons. The
 * compliance footer (company, ABN, address, contact, unsubscribe — Spam Act 2003) is always appended by the renderer
 * and is not part of the design, so neither the AI nor a person can remove or change it.
 */

// ---- the fixed choices ------------------------------------------------------------------------------------------

export const FONTS = {
  sans: { label: 'Modern sans', stack: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" },
  serif: { label: 'Classic serif', stack: "Georgia, 'Times New Roman', Times, serif" },
  humanist: { label: 'Friendly', stack: "Verdana, Geneva, Tahoma, sans-serif" },
  trebuchet: { label: 'Rounded', stack: "'Trebuchet MS', 'Lucida Grande', Arial, sans-serif" },
} as const
export type FontId = keyof typeof FONTS
export const CORNERS = { square: 0, soft: 8, round: 16 } as const
export type CornerId = keyof typeof CORNERS

export interface Theme {
  accent: string
  /** the page around the card */
  page: string
  /** the card the email sits on */
  background: string
  text: string
  font: FontId
  corners: CornerId
}

export interface Img {
  url: string
  alt: string
  link?: string
  /** a photo search for this slot (the AI's suggestion, or the person's last search) — never shown in the email */
  query?: string
  /** where a stock photo came from, kept for our records — never shown in the email */
  credit?: { photographer: string; page: string }
}
export interface Side { heading: string; text: string; image?: Img | null }

export type Block =
  | { type: 'header'; style: 'dark' | 'brand' }
  | { type: 'hero'; heading: string; subheading: string; image?: Img | null; bg: string; align: 'left' | 'center' }
  | { type: 'text'; text: string }
  | { type: 'image'; image: Img }
  | { type: 'button'; label: string; url: string; style: 'solid' | 'outline'; align: 'left' | 'center' }
  | { type: 'columns'; left: Side; right: Side }
  | { type: 'callout'; heading: string; text: string; bg: string }
  | { type: 'list'; items: string[] }
  | { type: 'quote'; text: string; cite: string }
  | { type: 'divider' }
  | { type: 'spacer'; size: 's' | 'm' | 'l' }
  | { type: 'signoff'; text: string }

export type BlockType = Block['type']
export const BLOCK_TYPES: { type: BlockType; label: string }[] = [
  { type: 'header', label: 'Logo bar' },
  { type: 'hero', label: 'Big heading' },
  { type: 'text', label: 'Text' },
  { type: 'image', label: 'Picture' },
  { type: 'button', label: 'Button' },
  { type: 'columns', label: 'Two columns' },
  { type: 'callout', label: 'Highlight box' },
  { type: 'list', label: 'Bullet list' },
  { type: 'quote', label: 'Quote' },
  { type: 'divider', label: 'Line' },
  { type: 'spacer', label: 'Space' },
  { type: 'signoff', label: 'Sign-off' },
]

export interface Design { theme: Theme; blocks: Block[] }
export interface EmailDoc { subject: string; preheader: string; design: Design }

export const MAX_BLOCKS = 20
export const DEFAULT_THEME: Theme = { accent: BRAND_BLUE, page: '#f3f4f8', background: '#ffffff', text: '#1f2430', font: 'sans', corners: 'soft' }

// ---- colour -----------------------------------------------------------------------------------------------------

export function isHex(c: unknown): c is string {
  return typeof c === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c.trim())
}
export function normHex(c: string): string {
  const h = c.trim().toLowerCase()
  return h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h
}
function luminance(hex: string): number {
  const h = normHex(hex)
  const ch = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}
const DARK_TEXT = '#111827'
/** `fg` if it reads on `bg` at `min`:1, else whichever of near-black or white reads better. */
export function readable(fg: string, bg: string, min = 4.5): string {
  if (isHex(fg) && contrast(fg, bg) >= min) return normHex(fg)
  return contrast(DARK_TEXT, bg) >= contrast('#ffffff', bg) ? DARK_TEXT : '#ffffff'
}
const colour = (c: unknown, fallback: string) => (isHex(c) ? normHex(c) : isHex(fallback) ? normHex(fallback) : fallback)

// ---- sanitising: the only way in --------------------------------------------------------------------------------

const cap = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').slice(0, n) : '')
const pick = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d)
/** An image: https only. A missing or unsafe address leaves the slot EMPTY — a placeholder that blocks sending. */
function img(v: unknown): Img {
  const o = (v ?? {}) as Record<string, unknown>
  const u = safeUrl(cap(o.url, 1000))
  const link = safeUrl(cap(o.link, 1000))
  const query = cap(o.query ?? o.photo_query, 100).replace(/\n/g, ' ').trim()
  const c = (o.credit ?? null) as Record<string, unknown> | null
  const page = c ? safeUrl(cap(c.page, 500)) : null
  return {
    url: u && u.startsWith('https://') ? u : '', alt: cap(o.alt, 200), ...(link ? { link } : {}),
    ...(query ? { query } : {}),
    ...(c && page ? { credit: { photographer: cap(c.photographer, 120), page } } : {}),
  }
}
const optImg = (v: unknown): Img | null => (v && typeof v === 'object' ? img(v) : null)
function side(v: unknown): Side {
  const o = (v ?? {}) as Record<string, unknown>
  return { heading: cap(o.heading, 120), text: cap(o.text, 1200), image: optImg(o.image) }
}

export function sanitizeTheme(v: unknown): Theme {
  const o = (v ?? {}) as Record<string, unknown>
  const background = colour(o.background, DEFAULT_THEME.background)
  return {
    accent: colour(o.accent, DEFAULT_THEME.accent),
    page: colour(o.page, DEFAULT_THEME.page),
    background,
    text: readable(colour(o.text, DEFAULT_THEME.text), background),
    font: pick(o.font, Object.keys(FONTS) as FontId[], 'sans'),
    corners: pick(o.corners, Object.keys(CORNERS) as CornerId[], 'soft'),
  }
}

export function sanitizeBlock(v: unknown): Block | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  switch (o.type) {
    case 'header': return { type: 'header', style: o.style === 'brand' || o.style === 'light' ? 'brand' : 'dark' }
    case 'hero': return {
      type: 'hero', heading: cap(o.heading, 150), subheading: cap(o.subheading, 300), image: optImg(o.image),
      bg: colour(o.bg, ''), align: pick(o.align, ['left', 'center'] as const, 'left'),
    }
    case 'text': return { type: 'text', text: cap(o.text, 3000) }
    case 'image': return { type: 'image', image: img(o.image ?? o) }
    case 'button': return {
      type: 'button', label: cap(o.label, 60), url: safeUrl(cap(o.url, 1000)) ?? '',
      style: pick(o.style, ['solid', 'outline'] as const, 'solid'), align: pick(o.align, ['left', 'center'] as const, 'left'),
    }
    case 'columns': return { type: 'columns', left: side(o.left), right: side(o.right) }
    case 'callout': return { type: 'callout', heading: cap(o.heading, 120), text: cap(o.text, 1500), bg: colour(o.bg, '') }
    case 'list': return { type: 'list', items: (Array.isArray(o.items) ? o.items : []).map(x => cap(x, 300)).filter(x => x.trim()).slice(0, 12) }
    case 'quote': return { type: 'quote', text: cap(o.text, 600), cite: cap(o.cite, 120) }
    case 'divider': return { type: 'divider' }
    case 'spacer': return { type: 'spacer', size: pick(o.size, ['s', 'm', 'l'] as const, 'm') }
    case 'signoff': return { type: 'signoff', text: cap(o.text, 300) }
    default: return null
  }
}

export function sanitizeDesign(v: unknown): Design {
  const o = (v ?? {}) as Record<string, unknown>
  const blocks = (Array.isArray(o.blocks) ? o.blocks : []).map(sanitizeBlock).filter((b): b is Block => !!b).slice(0, MAX_BLOCKS)
  return { theme: sanitizeTheme(o.theme), blocks }
}

export function sanitizeDoc(v: unknown): EmailDoc {
  const o = (v ?? {}) as Record<string, unknown>
  return {
    subject: cap(o.subject, 150).replace(/\n/g, ' '),
    preheader: cap(o.preheader, 200).replace(/\n/g, ' '),
    design: sanitizeDesign(o.design),
  }
}

// ---- what still needs doing before it can go ---------------------------------------------------------------------

/** Every empty picture slot, in words: "Picture in block 3". */
export function missingImages(d: Design): string[] {
  const out: string[] = []
  d.blocks.forEach((b, i) => {
    const n = `block ${i + 1}`
    if (b.type === 'image' && !b.image.url) out.push(`Picture in ${n}`)
    if (b.type === 'hero' && b.image && !b.image.url) out.push(`Picture in the heading (${n})`)
    if (b.type === 'columns') {
      if (b.left.image && !b.left.image.url) out.push(`Left picture in ${n}`)
      if (b.right.image && !b.right.image.url) out.push(`Right picture in ${n}`)
    }
  })
  return out
}

/** One plain sentence on what stops sending, or null when it can go. */
export function docProblem(doc: EmailDoc): string | null {
  if (!doc.subject.trim()) return 'Add a subject line.'
  if (!doc.design.blocks.some(b => b.type === 'text' || b.type === 'hero' || b.type === 'callout')) return 'Add some words to the email.'
  const missing = missingImages(doc.design)
  if (missing.length) return `Add or remove the empty picture: ${missing.join(', ')}.`
  const badButton = doc.design.blocks.findIndex(b => b.type === 'button' && (!b.label.trim() || !b.url))
  if (badButton >= 0) return `The button in block ${badButton + 1} needs text and a link starting with https://`
  return null
}

// ---- rendering ----------------------------------------------------------------------------------------------------

/** Plain text → HTML with only **bold** and [label](https://link) allowed; everything else escaped. */
export function inline(raw: string, linkColour: string): string {
  const re = /\*\*([^*]+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g
  let out = ''
  let last = 0
  for (let m = re.exec(raw); m; m = re.exec(raw)) {
    out += escapeHtml(raw.slice(last, m.index))
    if (m[1] != null) out += `<strong>${escapeHtml(m[1])}</strong>`
    else {
      const u = safeUrl(m[3])
      out += u ? `<a href="${escapeHtml(u)}" target="_blank" style="color:${linkColour};text-decoration:underline;">${escapeHtml(m[2])}</a>` : escapeHtml(m[0])
    }
    last = m.index + m[0].length
  }
  return (out + escapeHtml(raw.slice(last))).replace(/\n/g, '<br>')
}

export interface RenderOpts extends Personal {
  subject: string
  preheader: string
  unsubscribeUrl: string
  /** the editor's preview: empty picture slots show as labelled boxes. Never true for a send. */
  preview?: boolean
}

export function renderDesignHtml(design: Design, o: RenderOpts): string {
  const d = sanitizeDesign(design)
  const th = d.theme
  const font = FONTS[th.font].stack
  const r = CORNERS[th.corners]
  const t = (s: string) => personalise(s, o)
  const link = readable(th.accent, th.background, 4.5)
  const P = (px = 16, lh = 26, colourHex = th.text) => `font-family:${font};font-size:${px}px;line-height:${lh}px;color:${colourHex};`
  const paras = (s: string, colourHex = th.text, linkHex = link, center = false) => t(s).split(/\n{2,}/).map(x => x.trim()).filter(Boolean)
    .map(x => `<p style="margin:0 0 16px 0;${P(16, 26, colourHex)}${center ? 'text-align:center;' : ''}">${inline(x, linkHex)}</p>`).join('\n')
  const row = (inner: string, pad = '0 40px', extra = '') => `<tr><td style="padding:${pad};${extra}">${inner}</td></tr>`

  const picture = (im: Img | null | undefined, width: number, radius = r): string => {
    if (!im) return ''
    if (!im.url) {
      return o.preview
        ? `<div style="border:2px dashed #f59e0b;background:#fffbeb;color:#92400e;${P(14, 20, '#92400e')}text-align:center;padding:36px 12px;border-radius:${radius}px;">Picture needed${im.alt ? ` — ${escapeHtml(t(im.alt))}` : ''}<br><span style="font-size:12px;">Add one or remove this block. Nothing is sent until you do.</span></div>`
        : ''
    }
    const tag = `<img src="${escapeHtml(im.url)}" width="${width}" alt="${escapeHtml(t(im.alt))}" style="display:block;width:100%;max-width:${width}px;height:auto;border:0;outline:none;text-decoration:none;border-radius:${radius}px;">`
    return im.link ? `<a href="${escapeHtml(im.link)}" target="_blank">${tag}</a>` : tag
  }

  const parts = d.blocks.map((b): string => {
    switch (b.type) {
      case 'header': {
        // the logo is white with a blue stroke (never inverted): on the dark bar always; on the brand colour only
        // when white reads on it — otherwise the dark bar
        const bg = b.style === 'brand' && contrast('#ffffff', th.accent) >= 3 ? th.accent : INK
        return `<tr><td bgcolor="${bg}" style="background:${bg};padding:22px 40px;"><img src="${LOGO_URL}" width="132" alt="MD Media" style="display:block;width:132px;max-width:132px;height:auto;border:0;outline:none;text-decoration:none;"></td></tr>`
      }
      case 'hero': {
        const bg = b.bg || th.background
        const fg = readable(th.text, bg)
        const center = b.align === 'center'
        const inner = `${b.image ? `<div style="margin:0 0 20px 0;">${picture(b.image, 520)}</div>` : ''}<h1 style="margin:0 0 ${b.subheading ? 12 : 0}px 0;font-family:${font};font-size:30px;line-height:38px;font-weight:bold;color:${fg};${center ? 'text-align:center;' : ''}">${escapeHtml(t(b.heading))}</h1>${b.subheading ? `<p style="margin:0;${P(18, 28, fg)}${center ? 'text-align:center;' : ''}">${inline(t(b.subheading), readable(th.accent, bg))}</p>` : ''}`
        return b.bg
          ? `<tr><td bgcolor="${bg}" style="background:${bg};padding:36px 40px;">${inner}</td></tr>`
          : row(inner, '32px 40px 8px 40px')
      }
      case 'text': return row(paras(b.text), '16px 40px 0 40px')
      case 'image': return row(picture(b.image, 520), '16px 40px')
      case 'button': {
        if (!b.label.trim() || !b.url) return ''
        const solid = b.style === 'solid'
        const fg = solid ? readable('#ffffff', th.accent) : readable(th.accent, th.background, 3)
        const cell = solid ? `bgcolor="${th.accent}" style="border-radius:${r}px;background:${th.accent};"` : `style="border-radius:${r}px;border:2px solid ${fg};"`
        const btn = `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="${b.align === 'center' ? 'margin:0 auto;' : ''}"><tr><td align="center" ${cell}><a href="${escapeHtml(b.url)}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${font};font-size:16px;font-weight:bold;line-height:20px;color:${fg};text-decoration:none;border-radius:${r}px;">${escapeHtml(t(b.label))}</a></td></tr></table>`
        return row(btn, '12px 40px 20px 40px')
      }
      case 'columns': {
        const col = (s: Side) => `${s.image ? `<div style="margin:0 0 12px 0;">${picture(s.image, 236)}</div>` : ''}${s.heading ? `<h3 style="margin:0 0 8px 0;font-family:${font};font-size:18px;line-height:24px;font-weight:bold;color:${th.text};">${escapeHtml(t(s.heading))}</h3>` : ''}${paras(s.text)}`
        // two cells that sit side by side at 600px and stack on a phone: inline-block divs capped at 236px ("fluid hybrid")
        const cell = (s: Side) => `<div style="display:inline-block;width:100%;max-width:236px;vertical-align:top;margin:0 6px;">${col(s)}</div>`
        return `<tr><td style="padding:16px 34px 0 34px;font-size:0;text-align:left;">
<!--[if mso]><table role="presentation" width="100%"><tr><td width="50%" valign="top"><![endif]-->${cell(b.left)}<!--[if mso]></td><td width="50%" valign="top"><![endif]-->${cell(b.right)}<!--[if mso]></td></tr></table><![endif]-->
</td></tr>`
      }
      case 'callout': {
        const bg = b.bg || mix(th.accent, th.background, 0.1)
        const fg = readable(th.text, bg)
        return row(`<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="${bg}" style="background:${bg};border-left:4px solid ${th.accent};border-radius:${r}px;padding:20px 24px;">${b.heading ? `<p style="margin:0 0 8px 0;${P(17, 24, fg)}font-weight:bold;">${escapeHtml(t(b.heading))}</p>` : ''}${paras(b.text, fg, readable(th.accent, bg)).replace(/margin:0 0 16px 0;(?![\s\S]*margin:0 0 16px 0;)/, 'margin:0;')}</td></tr></table>`, '16px 40px')
      }
      case 'list': return b.items.length ? row(`<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">${b.items.map(it => `<tr><td valign="top" style="width:22px;${P(16, 26, th.accent)}font-weight:bold;">&bull;</td><td style="${P()}padding:0 0 8px 0;">${inline(t(it), link)}</td></tr>`).join('')}</table>`, '20px 40px 8px 40px') : ''
      case 'quote': return row(`<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="border-left:3px solid ${th.accent};padding:4px 0 4px 20px;"><p style="margin:0;font-family:${FONTS.serif.stack};font-size:20px;line-height:30px;font-style:italic;color:${th.text};">“${escapeHtml(t(b.text))}”</p>${b.cite ? `<p style="margin:8px 0 0 0;${P(14, 20, th.text)}opacity:0.75;">— ${escapeHtml(t(b.cite))}</p>` : ''}</td></tr></table>`, '16px 40px')
      case 'divider': return row(`<div style="border-top:1px solid ${mix(th.text, th.background, 0.15)};height:1px;line-height:1px;font-size:1px;">&nbsp;</div>`, '20px 40px')
      case 'spacer': { const h = { s: 12, m: 24, l: 44 }[b.size]; return `<tr><td style="height:${h}px;line-height:${h}px;font-size:${h}px;">&nbsp;</td></tr>` }
      case 'signoff': return row(`<p style="margin:0;${P()}">${inline(t(b.text), link)}</p>`, '16px 40px 0 40px')
    }
  })

  const muted = readable('#6b7080', th.page)
  const biz = (o.business ?? '').trim() || 'your business'
  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(t(o.subject))}</title>
</head>
<body style="margin:0;padding:0;width:100%;background:${th.page};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(t(o.preheader))}${'&nbsp;&zwnj;'.repeat(40)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${th.page}" style="background:${th.page};">
<tr><td align="center" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${th.background}" style="max-width:600px;background:${th.background};border-radius:${r}px;overflow:hidden;">
${parts.filter(Boolean).join('\n')}
<tr><td style="height:36px;line-height:36px;font-size:36px;">&nbsp;</td></tr>
</table>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;">
<tr><td style="padding:20px 40px;font-family:${FONTS.sans.stack};font-size:12px;line-height:18px;color:${muted};text-align:center;">
<strong>MD Media</strong> &middot; ${escapeHtml(SENDER.company)} &middot; ABN ${SENDER.abn}<br>
${escapeHtml(SENDER.address)}<br>
<a href="mailto:${SENDER.email}" style="color:${muted};text-decoration:underline;">${SENDER.email}</a> &middot; ${SENDER.phone} &middot; <a href="${SITE}" style="color:${muted};text-decoration:underline;">mdmmarketing.com.au</a><br><br>
You’re getting this because ${escapeHtml(biz)} works with MD Media.<br>
<a href="${escapeHtml(o.unsubscribeUrl)}" style="color:${muted};text-decoration:underline;">Unsubscribe</a> from these emails.
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`
}

/** `a` laid over `b` at `amount` (0–1) — the tint for a highlight box or a line. */
export function mix(a: string, b: string, amount: number): string {
  const x = normHex(a), y = normHex(b)
  const ch = (i: number) => Math.round(parseInt(x.slice(i, i + 2), 16) * amount + parseInt(y.slice(i, i + 2), 16) * (1 - amount))
  return `#${[1, 3, 5].map(i => ch(i).toString(16).padStart(2, '0')).join('')}`
}

// ---- the starting templates (the three looks the page had first) ---------------------------------------------------

const SAMPLE_SIGNOFF = 'Warm regards,\nThe MD Media team'
export const BUILT_IN_TEMPLATES: { id: string; name: string; design: Design }[] = [
  {
    id: 'builtin-clean', name: 'Clean',
    design: { theme: DEFAULT_THEME, blocks: [
      { type: 'header', style: 'dark' },
      { type: 'hero', heading: 'Your heading', subheading: '', image: null, bg: '', align: 'left' },
      { type: 'text', text: 'Hi {first_name},\n\nWrite your message here.' },
      { type: 'signoff', text: SAMPLE_SIGNOFF },
    ] },
  },
  {
    id: 'builtin-bold', name: 'Bold header',
    design: { theme: DEFAULT_THEME, blocks: [
      { type: 'header', style: 'dark' },
      { type: 'hero', heading: 'Your heading', subheading: 'A line that sets it up', image: null, bg: BRAND_BLUE, align: 'left' },
      { type: 'text', text: 'Hi {first_name},\n\nWrite your message here.' },
      { type: 'button', label: 'Find out more', url: SITE, style: 'solid', align: 'left' },
      { type: 'signoff', text: SAMPLE_SIGNOFF },
    ] },
  },
  {
    id: 'builtin-announcement', name: 'Announcement',
    design: { theme: { ...DEFAULT_THEME, corners: 'round' }, blocks: [
      { type: 'header', style: 'dark' },
      { type: 'hero', heading: 'Big news', subheading: 'One line on what it is', image: null, bg: '', align: 'center' },
      { type: 'callout', heading: 'What it means for {business}', text: 'Say it in two sentences.', bg: '' },
      { type: 'text', text: 'Hi {first_name},\n\nThe detail goes here.' },
      { type: 'button', label: 'Read more', url: SITE, style: 'solid', align: 'center' },
      { type: 'signoff', text: SAMPLE_SIGNOFF },
    ] },
  },
]

export function blankBlock(type: BlockType): Block {
  const base: Record<BlockType, unknown> = {
    header: { type, style: 'dark' },
    hero: { type, heading: 'A heading', subheading: '', image: null, bg: '', align: 'left' },
    text: { type, text: 'Write here. Use **bold** or [a link](https://www.mdmmarketing.com.au).' },
    image: { type, image: { url: '', alt: '' } },
    button: { type, label: 'Find out more', url: SITE, style: 'solid', align: 'left' },
    columns: { type, left: { heading: 'Left', text: 'A few words.', image: null }, right: { heading: 'Right', text: 'A few words.', image: null } },
    callout: { type, heading: 'Worth knowing', text: 'The one thing to remember.', bg: '' },
    list: { type, items: ['First point', 'Second point'] },
    quote: { type, text: 'A kind word from a client.', cite: 'Their name' },
    divider: { type },
    spacer: { type, size: 'm' },
    signoff: { type, text: SAMPLE_SIGNOFF },
  }
  return sanitizeBlock(base[type])!
}

// ---- templates: save and load -------------------------------------------------------------------------------------

export interface TemplateRecord { name: string; design: Design }
/** What is stored for a template: only the sanitised design, so a bad row can never reach the renderer. */
export function toTemplate(name: string, design: Design): TemplateRecord {
  const n = name.trim().slice(0, 80)
  if (!n) throw new Error('Give the template a name.')
  return { name: n, design: sanitizeDesign(design) }
}
export function fromTemplate(row: { design?: unknown } | null | undefined): Design {
  return sanitizeDesign(row?.design)
}

// ---- the words in a design, for "Write the words with AI" (keeps the layout) ----------------------------------------

type Words = Record<string, unknown>
/** Each block's words only — no colours, links or pictures — for the AI to rewrite in place. */
export function designWords(d: Design): Words[] {
  return d.blocks.map(b => {
    switch (b.type) {
      case 'hero': return { type: b.type, heading: b.heading, subheading: b.subheading }
      case 'text': case 'signoff': return { type: b.type, text: b.text }
      case 'image': return { type: b.type, alt: b.image.alt }
      case 'button': return { type: b.type, label: b.label }
      case 'columns': return { type: b.type, left: { heading: b.left.heading, text: b.left.text }, right: { heading: b.right.heading, text: b.right.text } }
      case 'callout': return { type: b.type, heading: b.heading, text: b.text }
      case 'list': return { type: b.type, items: b.items }
      case 'quote': return { type: b.type, text: b.text, cite: b.cite }
      default: return { type: b.type }
    }
  })
}

/** The AI's new words laid into the SAME blocks: block i keeps its type, colours, links and pictures; only text that
 *  came back for a block of the same type replaces the old. Anything extra the AI sent is ignored. */
export function mergeWords(original: Design, words: unknown): Design {
  const list = Array.isArray(words) ? words : []
  const s = (v: unknown, old: string, n: number) => (typeof v === 'string' && v.trim() ? v.replace(/\r\n/g, '\n').slice(0, n) : old)
  const blocks = original.blocks.map((b, i): Block => {
    const w = (list[i] ?? {}) as Record<string, unknown>
    if (w.type !== b.type) return b
    switch (b.type) {
      case 'hero': return { ...b, heading: s(w.heading, b.heading, 150), subheading: typeof w.subheading === 'string' ? w.subheading.slice(0, 300) : b.subheading }
      case 'text': return { ...b, text: s(w.text, b.text, 3000) }
      case 'signoff': return { ...b, text: s(w.text, b.text, 300) }
      case 'image': return { ...b, image: { ...b.image, alt: s(w.alt, b.image.alt, 200) } }
      case 'button': return { ...b, label: s(w.label, b.label, 60) }
      case 'columns': {
        const l = (w.left ?? {}) as Record<string, unknown>, r = (w.right ?? {}) as Record<string, unknown>
        return { ...b, left: { ...b.left, heading: s(l.heading, b.left.heading, 120), text: s(l.text, b.left.text, 1200) }, right: { ...b.right, heading: s(r.heading, b.right.heading, 120), text: s(r.text, b.right.text, 1200) } }
      }
      case 'callout': return { ...b, heading: s(w.heading, b.heading, 120), text: s(w.text, b.text, 1500) }
      case 'list': return { ...b, items: Array.isArray(w.items) && w.items.length ? w.items.map(x => String(x ?? '').slice(0, 300)).filter(Boolean).slice(0, 12) : b.items }
      case 'quote': return { ...b, text: s(w.text, b.text, 600), cite: typeof w.cite === 'string' ? w.cite.slice(0, 120) : b.cite }
      default: return b
    }
  })
  return sanitizeDesign({ theme: original.theme, blocks })
}

// ---- the AI's answers --------------------------------------------------------------------------------------------

function firstJson(text: string): Record<string, unknown> | null {
  const raw = String(text ?? '')
  const a = raw.indexOf('{'), b = raw.lastIndexOf('}')
  if (a < 0 || b <= a) return null
  try {
    const j = JSON.parse(raw.slice(a, b + 1))
    return j && typeof j === 'object' && !Array.isArray(j) ? j : null
  } catch { return null }
}

/** Strip every tag: the renderer escapes anyway, but the AI was told words only. */
function noTags(v: unknown): unknown {
  if (typeof v === 'string') return v.replace(/<[^>]*>/g, '')
  if (Array.isArray(v)) return v.map(noTags)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, noTags(x)]))
  return v
}

/** Every picture address the AI gave is dropped unless the person put that exact address in the brief: the AI must not
 *  invent images. A dropped one becomes an empty slot (placeholder) the person fills or removes. */
function keepOnlyGivenImages(d: Design, allowed: Set<string>): Design {
  const fix = (im: Img | null | undefined): Img | null | undefined => {
    if (!im || !im.url || allowed.has(im.url)) return im
    const { credit: _c, ...rest } = im
    return { ...rest, url: '' }
  }
  return {
    ...d,
    blocks: d.blocks.map(b => {
      if (b.type === 'image') return { ...b, image: fix(b.image)! }
      if (b.type === 'hero') return { ...b, image: fix(b.image) ?? null }
      if (b.type === 'columns') return { ...b, left: { ...b.left, image: fix(b.left.image) ?? null }, right: { ...b.right, image: fix(b.right.image) ?? null } }
      return b
    }),
  }
}

export function urlsIn(text: string): Set<string> {
  return new Set((String(text ?? '').match(/https:\/\/[^\s<>"')]+/g) ?? []).map(u => safeUrl(u)).filter((u): u is string => !!u))
}

/** `alsoAllowed`: picture addresses already in the design being changed (an edit may keep them). */
export function parseAiDesign(text: string, brief: string, alsoAllowed: Iterable<string> = []): { ok: true; doc: EmailDoc } | { ok: false; error: string } {
  const j = firstJson(text)
  if (!j) return { ok: false, error: 'The AI’s answer was cut off or garbled. Try again.' }
  const doc = sanitizeDoc(noTags({ subject: j.subject, preheader: j.preheader, design: { theme: j.theme, blocks: j.blocks } }))
  doc.design = keepOnlyGivenImages(doc.design, new Set([...urlsIn(brief), ...alsoAllowed]))
  if (!doc.subject.trim() || doc.design.blocks.length < 2) return { ok: false, error: 'The AI left out the subject or the body. Try again.' }
  return { ok: true, doc }
}

export function parseAiWords(text: string, original: Design): { ok: true; subject: string; preheader: string; design: Design } | { ok: false; error: string } {
  const j = firstJson(text)
  if (!j || !Array.isArray(j.blocks)) return { ok: false, error: 'The AI’s answer was cut off or garbled. Try again.' }
  const clean = noTags(j) as Record<string, unknown>
  const subject = cap(clean.subject, 150).replace(/\n/g, ' ')
  if (!subject.trim()) return { ok: false, error: 'The AI left out the subject. Try again.' }
  return { ok: true, subject, preheader: cap(clean.preheader, 200).replace(/\n/g, ' '), design: mergeWords(original, clean.blocks) }
}

const VOICE = `You write for MD Media, a Melbourne social media and content marketing agency, emailing the businesses it looks after (its clients). Australian English; warm, plain, professional; no emojis; no jargon.
You may use {first_name} (the reader's first name) and {business} (their business name); a greeting is normally "Hi {first_name},".`

export const DESIGN_SYSTEM = `${VOICE}

You DESIGN the whole email as JSON — never HTML, never markdown fences, nothing outside the JSON object.
Shape:
{"subject": "under 60 chars", "preheader": "inbox preview line, under 100 chars",
 "theme": {"accent": "#hex", "page": "#hex", "background": "#hex", "text": "#hex", "font": "sans|serif|humanist|trebuchet", "corners": "square|soft|round"},
 "blocks": [ ...3 to 14 blocks... ]}
Blocks (use only these; every field shown is required for that block):
{"type":"header","style":"dark|brand"}  — the MD Media logo bar; usually first
{"type":"hero","heading":"","subheading":"","bg":"#hex or empty","align":"left|center","image":null or {"url":"","alt":"what the picture shows","photo_query":"stock photo search"}}
{"type":"text","text":"paragraphs separated by a blank line; **bold** and [label](https://link) allowed, nothing else"}
{"type":"image","image":{"url":"","alt":"what the picture shows","photo_query":"stock photo search"}}
{"type":"button","label":"","url":"https://…","style":"solid|outline","align":"left|center"}
{"type":"columns","left":{"heading":"","text":"","image":null},"right":{"heading":"","text":"","image":null}}
{"type":"callout","heading":"","text":"","bg":"#hex or empty"}
{"type":"list","items":["",""]}
{"type":"quote","text":"","cite":""}
{"type":"divider"}  {"type":"spacer","size":"s|m|l"}  {"type":"signoff","text":"Warm regards,\\nThe MD Media team"}
Design rules:
- Fit the layout to the purpose: a newsletter has sections (columns, dividers, lists); an announcement leads with a bold centred hero and one callout; an offer has a strong hero, the deal in a callout and one clear button; an event invite has the when/where in a callout or list and an RSVP button. Do not reuse the same layout every time.
- COLOURS FOLLOW THE OCCASION AND MOOD of the brief — choose the whole theme (accent, page, card, text, hero and highlight backgrounds) for it: Christmas → deep reds, pine greens, gold, warm cream; New Year → black, gold, champagne; Easter → soft pastels; Valentine's → rose and blush; EOFY or a sale → bold, energetic contrast; spring/summer → fresh, bright; an event → festive but tidy; condolence, an apology or serious news → muted, calm neutrals. Use MD Media's blue #1838E0 with ink #0b1020 ONLY when the brief has no occasion or mood. Keep every text readable on its background.
- NEVER write a picture address yourself. Only use an image URL that appears in the brief. Where a picture would help, give the slot a stock-photo search instead: {"url":"","alt":"<what it shows>","photo_query":"<3–6 words for a stock photo search, e.g. 'christmas table candles gold'>"} — the app finds a licensed photo for it.
- Button links: only links from the brief, or https://www.mdmmarketing.com.au when none was given.
- Keep it short: a busy business owner reads it in under a minute.
- You may search the web first for current email-design inspiration for this kind of email (e.g. Really Good Emails, Milled, Dribbble) and for any facts the brief needs. Then answer with the JSON only.`

export const WORDS_SYSTEM = `${VOICE}

You are given an email's layout as a list of blocks with their current words. Rewrite ONLY the words for the new brief, keeping exactly the same number of blocks, in the same order, with the same "type" each. Return ONLY JSON, no HTML, no fences:
{"subject": "under 60 chars", "preheader": "under 100 chars", "blocks": [ same blocks, same types, new words ]}
In text fields you may use **bold** and [label](https://link) only.`
