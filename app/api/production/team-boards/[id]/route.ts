import { NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import type { Client, TeamBoard } from '@/lib/db-types'
import { requireRole, authzErrorResponse } from '../../../../lib/authz'
import { applyCanvasOp, canvasCardPaths, canvasCardsForStorage, sanitiseCanvasCards } from '../../../../lib/batch-brief-core'
import { binAfter, cardsToRestore } from '../../../../lib/canvas-bin-core'
import { cleanBoardName, cleanClientId, mayEditTeamBoard, mayManageTeamBoards } from '../../../../lib/team-board-core'
import { mayShareTeamBoard } from '../../../../lib/team-board-comments-core'

/**
 * ONE TEAM BOARD (the owner, 21 Sep 2026). Reading it and working on it —
 * adding, moving, deleting cards — is anyone's on the team. Renaming and
 * deleting it, and saying which client it is for, is a manager's.
 *
 * NO STAGES (the owner, 22 Oct 2026: "I don't think we need quality check
 * and inspo or changes asked for boards — this is just internal for us to
 * work"). The route no longer takes a `status`: a board is not sent in,
 * approved or sent back, and working on one no longer moves it anywhere.
 * What a board already has stored under `status` is left alone.
 *
 * A canvas edit arrives as a per-card op and is merged INSIDE a claim, on
 * the row as it is at that instant: two people moving different cards both
 * win, and neither write is built on a copy the other has already changed
 * (trap 11 — never check-then-write).
 */
export const dynamic = 'force-dynamic'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestCache(async () => {
    try {
      await requireRole('scheduler') // any team role; excludes `client`
      const { id } = await params
      const board = await table<TeamBoard>('team_boards').get(id)
      if (!board) return NextResponse.json({ error: 'Board not found' }, { status: 404 })
      return NextResponse.json({ board })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestCache(async () => {
    try {
      const user = await requireRole('scheduler')
      if (!mayEditTeamBoard(user)) return NextResponse.json({ error: 'Boards are the team’s' }, { status: 403 })
      const { id } = await params
      const body = await req.json().catch(() => ({})) as { name?: unknown; client_id?: unknown; canvas_op?: unknown; shared_with_client?: unknown }

      let name: string | null = null
      if ('name' in body) {
        if (!mayManageTeamBoards(user)) {
          return NextResponse.json({ error: 'Only an account manager or a super admin renames a board' }, { status: 403 })
        }
        name = cleanBoardName(body.name)
        if (!name) return NextResponse.json({ error: 'A board needs a name' }, { status: 422 })
      }
      // which client the board is for — null clears it (the team's own board)
      let clientChange: { client_id: string | null } | null = null
      if ('client_id' in body) {
        if (!mayManageTeamBoards(user)) {
          return NextResponse.json({ error: 'Only an account manager or a super admin says which client a board is for' }, { status: 403 })
        }
        const client_id = cleanClientId(body.client_id)
        if (body.client_id != null && body.client_id !== '' && body.client_id !== 'none' && !client_id) {
          return NextResponse.json({ error: 'That is not a client' }, { status: 422 })
        }
        if (client_id && !(await table<Client>('clients').get(client_id))) {
          return NextResponse.json({ error: 'That client could not be found' }, { status: 422 })
        }
        clientChange = { client_id }
      }
      // SHOWN TO THE CLIENT (22 Sep 2026): a manager's switch, decided against the board as it stands inside the claim
      const share = 'shared_with_client' in body ? body.shared_with_client === true : null
      const op = body.canvas_op && typeof body.canvas_op === 'object'
        ? { upsert: (body.canvas_op as { upsert?: unknown }).upsert, remove: (body.canvas_op as { remove?: unknown }).remove, restore: (body.canvas_op as { restore?: unknown }).restore }
        : null
      if (!name && !clientChange && !op && share === null) return NextResponse.json({ error: 'Nothing to change' }, { status: 400 })

      const now = new Date().toISOString()

      // CARD BY CARD (29 Dec 2026, "the board is laggy when we upload pictures"): a board already stored keyed
      // by card writes only the cards this op changed, in one multi-path PATCH. The whole board (Park Noire:
      // 1,500 cards, half a megabyte) used to be read, rebuilt, written back and sent to every open copy for
      // each picture, and several pictures at once raced each other into "Board not found". Two people on
      // different cards both win; on the same card the later write wins, as in Figma or Miro.
      if (op && !name && !clientChange && share === null) {
        const cur = await table<TeamBoard>('team_boards').get(id, { fresh: true })
        if (!cur) return NextResponse.json({ error: 'Board not found' }, { status: 404 })
        const stored = (cur as { canvas_cards?: unknown }).canvas_cards
        if (!Array.isArray(stored)) {
          const kept = (cur as { canvas_removed?: unknown }).canvas_removed
          const before = sanitiseCanvasCards(stored)
          const back = Array.isArray(op.restore) ? cardsToRestore(kept, op.restore.slice(0, 200).map(x => String(x ?? '')), before) : null
          const after = applyCanvasOp(stored, back ? { upsert: back } : { upsert: op.upsert, remove: op.remove })
          const paths: Record<string, unknown> = canvasCardPaths(before, after)
          if (Object.keys(paths).length === 0) return NextResponse.json({ ok: true, changed: 0 })
          const gone = Object.values(paths).some(v => v === null)
          if (gone || back) paths.canvas_removed = binAfter(kept, before, after, { id: user.id, name: user.name ?? null }, now)
          paths.updated_at = now
          paths.updated_by = user.id
          await table<TeamBoard>('team_boards').patchPaths(id, paths)
          return NextResponse.json({ ok: true, changed: Object.keys(paths).filter(k => k.startsWith('canvas_cards/')).length })
        }
        // an old board still kept as one array: the claim below moves it to cards-by-id, once
      }

      let refused: string | null = null
      const result = await table<TeamBoard>('team_boards').claim(id, ((cur: TeamBoard | null): unknown => {
        if (!cur) return null
        let shared: Partial<TeamBoard> = {}
        if (share !== null) {
          if (!mayShareTeamBoard(user, { client_id: (clientChange?.client_id ?? cur.client_id) ?? null })) {
            refused = cur.client_id || clientChange?.client_id ? 'Only an account manager or a super admin shares a board with the client' : 'Say which client the board is for before sharing it'
            return null
          }
          shared = share
            ? { shared_with_client: true, client_shared_at: now, client_shared_by: user.id }
            : { shared_with_client: false }
        }
        // REMOVED CARDS ARE KEPT 30 DAYS (canvas-bin-core, 3 Dec 2026), worked out inside the claim, on the row as it is
        const curCards = (cur as { canvas_cards?: unknown }).canvas_cards
        const kept = (cur as { canvas_removed?: unknown }).canvas_removed
        const before = op ? sanitiseCanvasCards(curCards) : []
        const back = op && Array.isArray(op.restore) ? cardsToRestore(kept, op.restore.slice(0, 200).map(x => String(x ?? '')), before) : null
        const nextCards = op ? applyCanvasOp(curCards, back ? { upsert: back } : { upsert: op.upsert, remove: op.remove }) : null
        return {
          ...cur,
          ...(name ? { name } : {}),
          ...(clientChange ?? {}),
          ...(nextCards ? { canvas_cards: canvasCardsForStorage(nextCards), canvas_removed: binAfter(kept, before, nextCards, { id: user.id, name: user.name ?? null }, now) } : {}),
          ...shared,
          updated_at: now,
          updated_by: user.id,
        }
      }) as (c: TeamBoard | null) => TeamBoard | null)
      if (refused) return NextResponse.json({ error: refused }, { status: String(refused).startsWith('Only') || String(refused).startsWith('Say which') ? 403 : 409 })
      if (!result.claimed) return NextResponse.json({ error: 'Board not found' }, { status: 404 })
      // nobody reads the board back from here: every open copy has it live (the whole row used to be sent back)
      return NextResponse.json({ ok: true })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestCache(async () => {
    try {
      const user = await requireRole('scheduler')
      if (!mayManageTeamBoards(user)) {
        return NextResponse.json({ error: 'Only an account manager or a super admin deletes a board' }, { status: 403 })
      }
      const { id } = await params
      const board = await table<TeamBoard>('team_boards').get(id)
      if (!board) return NextResponse.json({ error: 'Board not found' }, { status: 404 })
      await table<TeamBoard>('team_boards').remove(id)
      return NextResponse.json({ ok: true })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}
