import 'server-only'
import PDFDocument from 'pdfkit'
import { groupCommentsByPost, pdfSafe, type ClientCommentRow, type PostCard } from './client-comments-core'

/**
 * THE CLIENTS' COMMENTS, AS A PDF (the owner, 3 Dec 2026: "in post approval add a feature to export comments … a
 * button to export as a PDF … please make it look nice, so we know which post"). The same rows the Comments view
 * lists, GROUPED UNDER THE POST they are about: each post is a card with its picture, its name, the networks it is
 * on, when it goes out, where it stands and a link that opens it; under it, each comment with who said it, when, and
 * what they answered with. pdfkit, as the leads report is (report-pdf.ts); `serverExternalPackages: ['pdfkit']` in
 * next.config.ts is what lets it find its fonts.
 */
const INK = '#0A0A0A', DIM = '#5A5A55', FAINT = '#8A8A85', LINE = '#E2DED3', BLUE = '#0057FF', RED = '#B42318', GREEN = '#067647', CREAM = '#F6F3EA'
const STAGE_WORD: Record<string, string> = { draft: 'Draft', quality_check: 'Quality check', with_client: 'With client', ready: 'Ready to post', booked: 'Booked in', posted: 'Posted', cancelled: 'Cancelled' }
const NETWORK: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', linkedin: 'LinkedIn', youtube: 'YouTube', twitter: 'X', threads: 'Threads', pinterest: 'Pinterest', bluesky: 'Bluesky' }

const when = (iso: string | null | undefined, year = false) => (iso
  ? new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'short', day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), hour: 'numeric', minute: '2-digit' })
  : '')

export function clientCommentsPdf(rows: readonly ClientCommentRow[], opts: {
  clientName: string | null; madeAt: string
  /** what is known about each post beyond the comment row: its words, its networks, a small JPEG of its picture */
  posts?: ReadonlyMap<string, PostCard>
  /** the dashboard's address, so each post's link opens it */
  origin?: string | null
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const M = 44
    const doc = new PDFDocument({ size: 'A4', margin: M, bufferPages: true, info: { Title: opts.clientName ? `Client comments: ${opts.clientName}` : 'Client comments', Author: 'MD Media' } })
    const chunks: Buffer[] = []
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
    const W = doc.page.width - M * 2
    const bottom = () => doc.page.height - M - 4
    const groups = groupCommentsByPost(rows)

    // ── the heading: a dark band, the client, the count ──
    doc.rect(0, 0, doc.page.width, 118).fill(INK)
    doc.rect(0, 118, doc.page.width, 3).fill(BLUE)
    doc.fillColor('#B9B5AB').font('Courier').fontSize(8).text('MD MEDIA  ·  POST APPROVAL', M, 34, { characterSpacing: 1.2 })
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(22).text(pdfSafe(opts.clientName ?? 'Client comments'), M, 52, { width: W, lineBreak: false, ellipsis: true })
    doc.fillColor('#B9B5AB').font('Helvetica').fontSize(10)
      .text(`${opts.clientName ? 'Client comments  ·  ' : ''}${rows.length === 1 ? '1 comment' : `${rows.length} comments`} on ${groups.length === 1 ? '1 post' : `${groups.length} posts`}  ·  made ${when(opts.madeAt, true)}, Melbourne time`, M, 86, { width: W })
    doc.y = 144

    if (rows.length === 0) doc.fillColor(DIM).font('Helvetica').fontSize(11).text('No client comments.', M, doc.y)

    for (const g of groups) {
      const first = g.comments[0]
      const info = opts.posts?.get(g.post_id)
      const THUMB_W = 62, THUMB_H = 78, PAD = 12
      const textX = M + PAD + (info?.thumb ? THUMB_W + PAD : 0)
      const textW = W - (textX - M) - PAD

      // the card's height is its text, or its picture when that is taller
      const title = pdfSafe(opts.clientName ? first.title || 'A post' : `${first.client}  ·  ${first.title || 'A post'}`)
      const facts = [
        first.scheduled_for ? `${first.stage === 'posted' ? 'Went out' : first.stage === 'booked' ? 'Goes out' : 'Planned for'} ${when(first.scheduled_for)}` : null,
        info?.platforms.length ? info.platforms.map(p => NETWORK[p] ?? p).join(', ') : null,
        first.stage ? STAGE_WORD[first.stage] ?? first.stage : null,
      ].filter(Boolean).join('   ·   ')
      const words = pdfSafe(info?.caption ?? '').replace(/\n+/g, ' ').slice(0, 170)
      doc.font('Helvetica-Bold').fontSize(12)
      const hTitle = doc.heightOfString(title, { width: textW })
      doc.font('Helvetica').fontSize(9)
      const hFacts = facts ? doc.heightOfString(facts, { width: textW }) + 4 : 0
      const hWords = words ? Math.min(doc.heightOfString(words, { width: textW }), 24) + 4 : 0
      const cardH = Math.max(PAD * 2 + hTitle + hFacts + hWords + 14, info?.thumb ? THUMB_H + PAD * 2 : 0)

      // a post's card stays with at least its first comment
      if (doc.y + cardH + 56 > bottom()) doc.addPage()
      const top = doc.y
      doc.roundedRect(M, top, W, cardH, 8).fill(CREAM)
      if (info?.thumb) {
        try {
          doc.save(); doc.roundedRect(M + PAD, top + PAD, THUMB_W, THUMB_H, 5).clip()
          doc.image(info.thumb, M + PAD, top + PAD, { cover: [THUMB_W, THUMB_H], align: 'center', valign: 'center' })
          doc.restore()
        } catch { doc.restore() /* a picture pdfkit cannot read: the card goes without it */ }
      }
      let y = top + PAD
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text(title, textX, y, { width: textW }); y += hTitle + 3
      if (facts) { doc.fillColor(DIM).font('Helvetica').fontSize(9).text(facts, textX, y, { width: textW }); y += hFacts }
      if (words) { doc.fillColor(FAINT).font('Helvetica-Oblique').fontSize(9).text(words, textX, y, { width: textW, height: 24, ellipsis: true }); y += hWords }
      if (opts.origin) {
        const href = `${opts.origin}/dashboard/scheduler?post=${encodeURIComponent(g.post_id)}`
        // the link is its own clickable area: pdfkit's `link` option on a one-line text writes a broken box (NaN)
        doc.fillColor(BLUE).font('Helvetica-Bold').fontSize(9)
        const lw = doc.widthOfString('Open this post')
        doc.text('Open this post', textX, y, { width: textW, underline: true })
        doc.link(textX, y, lw, 11, href)
      }
      doc.y = top + cardH + 10

      // ── its comments ──
      for (const r of g.comments) {
        const body = pdfSafe(r.body)
        const colour = r.answer === 'not_approved' ? RED : r.answer === 'approved' ? GREEN : FAINT
        const tag = [r.answer === 'not_approved' ? 'NOT APPROVED' : r.answer === 'approved' ? 'APPROVED, WITH A COMMENT' : 'COMMENT', r.earlier_version ? 'ON AN EARLIER VERSION' : null].filter(Boolean).join('  ·  ')
        const inX = M + 16, inW = W - 16
        doc.font('Helvetica').fontSize(11)
        const hBody = doc.heightOfString(body, { width: inW, lineGap: 2 })
        const blockH = 13 + hBody + 16
        if (doc.y + Math.min(blockH, 110) > bottom()) doc.addPage()
        const cTop = doc.y
        doc.fillColor(colour).font('Helvetica-Bold').fontSize(7.5).text(tag, inX, cTop, { characterSpacing: 0.6 })
        doc.fillColor(INK).font('Helvetica').fontSize(11).text(body, inX, cTop + 13, { width: inW, lineGap: 2 })
        const afterBody = doc.y
        doc.fillColor(DIM).font('Helvetica').fontSize(8.5).text(pdfSafe(`${r.author}  ·  ${when(r.at, true)}`), inX, afterBody + 3, { width: inW })
        // the coloured bar down the comment's left edge, on the page it ended on (a long comment may have run over)
        const cBottom = doc.y
        if (cBottom > cTop) doc.rect(M + 4, cTop, 3, cBottom - cTop).fill(colour)
        doc.y = cBottom + 12
      }
      doc.moveTo(M, doc.y).lineTo(M + W, doc.y).lineWidth(0.5).strokeColor(LINE).stroke()
      doc.y += 14
    }

    // page numbers, once the page count is known
    const pages = doc.bufferedPageRange()
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(pages.start + i)
      // the footer sits BELOW the bottom margin; with the margin left on, pdfkit starts a new page for each line of
      // it (the first export came out at twice its length, every other page blank)
      doc.page.margins.bottom = 0
      doc.fillColor(FAINT).font('Courier').fontSize(7.5)
        .text(pdfSafe(`MD MEDIA  ·  ${opts.clientName ?? 'Client comments'}`), M, doc.page.height - M + 6, { width: W / 2, lineBreak: false })
      doc.text(`Page ${i + 1} of ${pages.count}`, M + W / 2, doc.page.height - M + 6, { width: W / 2, align: 'right', lineBreak: false })
    }
    doc.end()
  })
}
