import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * A CARD'S OWN PAGE ON THE EDITOR SIDE (the owner, 15 Sep 2026: "make the
 * editor card, when clicked, open a new page displaying the videos'
 * thumbnails so I can view from there" — "not a slider anymore").
 */
const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

describe('the Editor page opens a card as a page', () => {
  const board = src('app/dashboard/editor/page.tsx')
  it('a press goes to /dashboard/editor/<id>; no slide-in is drawn', () => {
    expect(readFileSync('app/dashboard/editor/JobList.tsx', 'utf8')).toContain('href={`/dashboard/editor/${card.id}`}')
    expect(board).not.toContain('<CardSheet')
    expect(board).not.toContain('useCardSheet')
  })
  it('an email or bell link (?card=) still lands on the board and goes on to the page', () => {
    expect(board).toContain("const cardParam = search?.get('card') ?? null") // read from the router (6 Nov 2026: going back bounced into the card)
    expect(board).toContain('if (id) router.replace(`/dashboard/editor/${id}`)')
  })
})

describe('the card’s page', () => {
  const page = ((src('app/dashboard/editor/[id]/page.tsx') + src('app/dashboard/editor/[id]/classic/page.tsx')) + src('app/dashboard/board/CardAnswers.tsx'))
  it('Select mode ticks files across every tab and opens them side by side, two across, each with its comments (16 Sep 2026)', async () => {
    const box = src('app/dashboard/board/FilesToWorkFrom.tsx')
    expect(box).toContain("{selecting ? 'Done picking' : 'Select'}")
    expect(box).toContain('router.push(`/dashboard/editor/${item.id}/compare?f=${encodeURIComponent([...picked.values()].map(p => `${p.id}@${p.round}`).join(\',\'))}`)')
    expect(box).toContain('selected={selecting ? pickedKeys : undefined} onSelect={selecting ? pick : undefined}')
    const tiles = src('app/dashboard/board/DriveFolderFiles.tsx')
    expect(tiles).toContain('onChange={e => onSelect(t, pickKeyRound ?? shownRound, e.target.checked)}')
    // the folder to work from keys its picks apart from the versions, even for the same file (16 Sep 2026)
    expect(src('app/dashboard/board/FilesToWorkFrom.tsx')).toContain('noRounds pickRound={0} />')
    const { parsePicks } = await import('../app/dashboard/editor/[id]/compare/page')
    expect(parsePicks('a@1,b@2, c ,d@x,e@0')).toEqual([{ id: 'a', round: 1 }, { id: 'b', round: 2 }, { id: 'c', round: null }, { id: 'd', round: null }, { id: 'e', round: 0 }])
    // a pick from the folder to work from is shown as that, never as a version (16 Sep 2026)
    expect(src('app/dashboard/editor/[id]/compare/page.tsx')).toContain("{fromFolder ? 'Folder to work from' : labelOf(fileRound(file))}")
    const cmp = src('app/dashboard/editor/[id]/compare/page.tsx')
    expect(cmp).toContain("grid gap-4 ${one ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-2'}")
    expect(cmp).toContain('commentsOnClip(visible as never, f.id)')
    expect(cmp).toContain('<PageTitle title={`${item.title} — side by side`}')
  })

  it('draws the folder’s files wide, and the card beside them', () => {
    // one block, said once (15 Sep 2026): the files box carries the heading, the folder and the wide tiles
    expect(page).toContain('fallbackFolder={from.footage} wideFiles')
    // a press on a clip opens its review page (15 Sep 2026)
    expect(page).toContain('reviewHref={t => reviewPath(id, t.id, t.name)} />')
    expect(page).not.toContain('Footage folder: ')
    expect(page).toContain('lg:grid-cols-[minmax(0,1fr)_minmax(360px,560px)]')
    expect(page).toContain('<PageTitle')
    expect(page).toContain('href="/dashboard/editor"')
  })
  it('chooses the same three cards the drawer did: the post’s, the maker’s, the manager’s', () => {
    expect(page).toContain('const maker = usesMakerDrawer(me, item)')
    expect(page).toContain('? <PostApprovalDetail key={id} id={id} onClose={back} />')
    // one card for everyone on the team (15 Sep 2026): the brief, with a
    // manager's or checker's own buttons above it — never the lined table
    expect(page).toContain('<EditorCardDrawer key={id} id={id} onClose={back} hideFolderFiles />')
    expect(page).not.toContain('<CardDetail')
    expect(page).toContain("{!maker && me && me.role !== 'client' && (")
    // the board's own buttons — said as "all N" when the client approved only some (3 Oct 2026)
    expect(page).toContain('const actions = cardActions(card, viewer)')
    expect(page).toContain('const more = actions.more.map(a => plain(sayAll(a)))')
  })
  it('the maker’s drawer leaves the folder’s files to the page, so they are not drawn twice', () => {
    const drawer = src('app/dashboard/board/EditorCardDrawer.tsx')
    expect(drawer).toContain('{!hideFolderFiles && <DriveFolderFiles url={from.footage} />}')
    const tiles = src('app/dashboard/board/DriveFolderFiles.tsx')
    expect(tiles).toContain("wide ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'")
  })
})

// the owner, 22 Oct 2026: "an AM or anyone super admin editor can go in the video click and leave comments for team …
// but client portal shouldnt see our comments there"
describe('comments on a video, side by side', () => {
  it('are the team’s: sent without a client visibility, and said so on the box', async () => {
    const { readFileSync } = await import('node:fs')
    const page = readFileSync('app/dashboard/editor/[id]/compare/page.tsx', 'utf8')
    expect(page).toContain("body: JSON.stringify({ body, video_file_id: file.id, video_file_name: file.name,")
    expect(page).not.toMatch(/visibility:\s*'client'/)
    expect(page).toContain('Team only — the client never sees this')
    for (const f of ['app/lib/editing-portal.ts', 'app/lib/portal-thread.ts', 'app/lib/portal-data.ts']) {
      expect(readFileSync(f, 'utf8')).toMatch(/visibility === 'client'/)
    }
  })
})
