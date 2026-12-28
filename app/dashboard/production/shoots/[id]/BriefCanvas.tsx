'use client'

import { ALIGN_REACH_PX, alignTo, type AlignBox } from '@/app/lib/canvas-align-core'
import { groupAlign, groupColour, groupFont, groupInside, groupOffers, groupTextColour, groupTextSize } from '@/app/lib/canvas-group-core'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { cardBoxes, keepAnyInView } from '@/app/lib/canvas-keep-in-view-core'
import { useCanvasComments } from '../../../../components/canvas/CanvasComments'
import { useGesture } from '@use-gesture/react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  AlignCenter, AlignLeft, AlignRight, Bold, ChevronRight, ClipboardCopy, Columns3, Copy, Highlighter, List, ExternalLink, FolderOpen, Folder as BoardIcon, HardDrive, ImagePlus, Link2, ListTodo, Maximize2,
  Minimize2, Minus, MoveUpRight, Pencil, Plus, Scan, Smartphone, StickyNote, Trash2, Type, Undo2, X,
} from 'lucide-react'
import { uploadMedia } from '../../../uploadMedia'
import DriveFilePicker from '../../../../components/canvas/DriveFilePicker'
import {
  driveButtonWords, driveFileFromEntry, driveFileIdFromLink, driveFilesWords, driveFolderIdFromLink, driveResourceKeyFromLink, withDriveFiles, withoutDriveFile,
  type CanvasDriveFile,
} from '../../../../lib/canvas-drive-core'
import NewBoardDialog from '../../../boards/NewBoardDialog'
import { CanvasCardView, NOTE_COLORS, TEXT_COLOR_SWATCH } from './CanvasCard'
import {
  CANVAS_NOTE_COLORS, TEXT_SIZE_LABEL, hasTextSize, cardTakesHeight, cornerPull, minCardWidth, mockupPlatformFor, resizeCard,
  seedCardsFromReferences, stepTextSize, textSizeOf, CANVAS_MAX_CARDS,
  type CanvasCard, type CanvasTextSize, type ReferenceMedia, CANVAS_TEXT_COLORS, textColorOf, CANVAS_TEXT_ALIGNS, textAlignOf,
  hasTextStyle, defaultAlignOf, textBoldOf, boldWordsIn, inBoldRun,
  CANVAS_FONTS, CANVAS_FONTS_HREF, FONT_LABEL, FONT_STACK, fontOf, hasFontChoice, type CanvasFont } from '../../../../lib/batch-brief-core'
import { FONT_CLASS, fontVars } from './canvasFont'
import { arrowHeadsOf, bendLine, lineMiddle, linePath, moveLineEnd, moveWholeLine, newFreeLine, straightenLine, withArrowHeads, type ArrowHeads, type LinePoint } from '../../../../lib/board-canvas-core'
import { linkFromClipboard, pastedTableWidth, savable, tableFromClipboard } from '../../../../lib/canvas-paste-core'
import { groupBoxOf, groupScaleRange, groupStepFactor, scaleGroup, type CardBox, type GroupBox } from '../../../../lib/canvas-group-resize-core'
import { COPY_MIME, cardsToCopy, copiedCorner, copiedWords, pasteCards, pasteFits, readCopied, writeCopied, type CopiedCards } from '../../../../lib/canvas-copy-core'
import { applyBold } from './BoldBox'
import { holdPageScroll } from '../../../../lib/hold-page-scroll'
import { reuseUnchanged } from '../../../../lib/canvas-op-queue'
import { cardLinkOf, opensOnClick } from '../../../../lib/canvas-link-open-core'
import { toggleBullets, toggleHighlight } from '../../../../lib/note-format-core'
import { COLUMN_COLOURS, NEW_COLUMN, columnAt, dropIndex, fitsInColumn, placeInColumn, takeOutOfColumn, type ColumnBox } from '../../../../lib/canvas-column-core'
import {
  boardTrail, childrenOf, deleteWarning, descendantsOf, freeSpot, insideLabel, moveIntoBoard, moveToLevel, stillThere, takenWith, type Box,
} from '../../../../lib/shoot-board-core'

type Camera = { x: number; y: number; s: number }
import { binKindWords, binLabel, binWhenWords, type BinEntry } from '../../../../lib/canvas-bin-core'

export type CanvasOp = { upsert?: CanvasCard[]; remove?: string[] }

/** A picture's stand-in while it uploads: scaled to about a card's width off the main thread, or the file itself
 *  where the browser cannot (an SVG, an old Safari). */
async function previewOf(file: File): Promise<string> {
  try {
    if (typeof createImageBitmap !== 'function' || file.type === 'image/svg+xml' || file.type === 'image/gif') throw new Error('no')
    const bmp = await createImageBitmap(file, { resizeWidth: 640, resizeQuality: 'medium' })
    const canvas = document.createElement('canvas')
    canvas.width = bmp.width; canvas.height = bmp.height
    canvas.getContext('2d')?.drawImage(bmp, 0, 0)
    bmp.close()
    const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/webp', 0.85))
    if (!blob) throw new Error('no')
    return URL.createObjectURL(blob)
  } catch {
    return URL.createObjectURL(file)
  }
}
export type RemovedCard = BinEntry

const mint = () => Math.random().toString(36).slice(2, 10)
/** ⌘ on a Mac, Ctrl everywhere else — what the copy and paste hints say */
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '')
const clampScale = (s: number) => Math.min(2, Math.max(0.25, s))
/** cards settle onto an 8px grid on drop, so layouts line up without effort */
const snap = (n: number) => Math.round(n / 8) * 8
/** what a card is called on its toolbar — a post and a link are different
 *  things, and the word is the first thing on the bar */
const KIND_WORD: Record<CanvasCard['kind'], string> = {
  note: 'Note', label: 'Heading', image: 'Image', link: 'Link', mockup: 'Post', todo: 'To-do', board: 'Board', arrow: 'Arrow',
  // Milanote's kinds (20 Oct 2026)
  column: 'Column', document: 'Document', table: 'Table', swatch: 'Colour', file: 'File', boardlink: 'Board link',
}

/** the "add a post" menu, grouped the way people think — by platform */
const MOCKUP_MENU: { group: string; items: { pf: NonNullable<CanvasCard['platform']>; label: string; w: number }[] }[] = [
  { group: 'Instagram', items: [
    { pf: 'ig_post', label: 'Post', w: 280 }, { pf: 'ig_carousel', label: 'Carousel', w: 280 },
    { pf: 'ig_reel', label: 'Reel', w: 200 }, { pf: 'ig_story', label: 'Story', w: 200 },
  ] },
  { group: 'YouTube', items: [
    { pf: 'youtube', label: 'Video', w: 300 }, { pf: 'yt_short', label: 'Short', w: 200 },
  ] },
  { group: 'TikTok', items: [{ pf: 'tiktok', label: 'Video', w: 200 }] },
  { group: 'LinkedIn', items: [{ pf: 'linkedin', label: 'Post', w: 280 }] },
  { group: 'Facebook', items: [{ pf: 'facebook', label: 'Post', w: 280 }] },
  { group: 'Pinterest', items: [{ pf: 'pinterest', label: 'Pin', w: 236 }] },
]

/**
 * The board: a Milanote-style freeform canvas. Hand-rolled DOM cards on one
 * transformed "world" div — @use-gesture normalises wheel/pinch/pan, raw
 * pointer events drag cards. Camera lives in a ref and is painted straight
 * onto the world during gestures; React state commits on gesture end, so a
 * hundred cards pan at 60fps without a single re-render.
 */
export default function BriefCanvas({
  cards: savedCards, references, canEdit, clientName, onOp, initialBoard, rootName, removed, onRestore,
}: {
  /** the cards removed from this board in the last 30 days, and the way to put some back (canvas-bin-core) */
  removed?: RemovedCard[]
  onRestore?: (ids: string[]) => Promise<boolean>
  /** what the top of the breadcrumb says — a team board's own name; a shoot's board says "Shoot brief" */
  rootName?: string
  /** open inside this board tile first (a link to a Milanote shoot brief, 20 Oct 2026) */
  initialBoard?: string | null
  cards: CanvasCard[]
  references: ReferenceMedia[]
  canEdit: boolean
  clientName?: string
  onOp: (op: CanvasOp) => Promise<boolean>
}) {
  // seed: an empty board with existing reference images shows them laid out;
  // nothing is written until the first real user action
  const seeded = useMemo(
    () => (savedCards.length === 0 && references.length > 0 ? seedCardsFromReferences(references) : null),
    [savedCards.length, references],
  )
  const [cards, setCards] = useState<CanvasCard[]>(savedCards.length ? savedCards : seeded ?? [])
  const seedPendingRef = useRef(Boolean(seeded && savedCards.length === 0))

  /** The board tile that is open; null is the shoot's own board. Cards are
   *  ONE array to any depth — this only decides which of them are shown. */
  const [board, setBoard] = useState<string | null>(null)
  // A LINK TO A BOARD INSIDE (Past briefs on Shoots, 20 Oct 2026): once its tile has arrived, open it — once
  const initialDone = useRef(false)
  useEffect(() => {
    if (initialDone.current || !initialBoard) return
    if (!savedCards.some(c => c.id === initialBoard && c.kind === 'board')) return
    initialDone.current = true
    // land on the brief's own cards, as going into a board does
    fitDoneRef.current = false
    setBoard(initialBoard)
  }, [initialBoard, savedCards])
  /** DRAG AND DROP PICTURES ONTO THE BOARD (the owner, 17 Sep 2026: "on the
   *  shoot brief allow drag-drop image"): a drag carrying files lights the
   *  board up; dropping adds each picture as an image card, the same road the
   *  toolbar's Image button takes. */
  const [dropping, setDropping] = useState(false)
  const dragHasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
  const visible = useMemo(() => childrenOf(cards, board), [cards, board])
  // what is drawn right now — the cards on THIS board, not its sub-boards (the keep-in-view rule reads it)
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const trail = useMemo(() => boardTrail(cards, board), [cards, board])
  /** the new-board / rename dialog: the tile it is for, or null for a new one */
  const [boardDialog, setBoardDialog] = useState<{ card: CanvasCard | null } | null>(null)
  /** a tile with something inside it, waiting for a yes before it goes */
  const [confirmDelete, setConfirmDelete] = useState<{ card: CanvasCard; warning: string; group?: number } | null>(null)

  const interactingRef = useRef(false)
  const pendingOpsRef = useRef(0)
  useEffect(() => {
    // realtime reloads arrive as new savedCards — apply them ONLY when
    // nothing local is ahead of the server: not during a drag or edit, not
    // while a save is in flight (a stale parent render mid-save used to snap
    // the card back to its old spot, then forward again), and never when the
    // content is already identical (parent renders mint new array identities)
    if (interactingRef.current || pendingOpsRef.current > 0) return
    if (savedCards.length === 0) return
    // only the cards that changed get new objects (29 Dec 2026): the rest keep theirs, so they do not redraw
    setCards(prev => reuseUnchanged(prev, savedCards))
    seedPendingRef.current = false
    // someone else deleted the board you were standing in — back to the shoot
    setBoard(b => stillThere(savedCards, b))
  }, [savedCards])

  const viewportRef = useRef<HTMLDivElement>(null)
  // typing in a note never throws the page up (Manal, 20 Oct 2026) — app/lib/hold-page-scroll.ts
  useEffect(() => { const v = viewportRef.current; return v ? holdPageScroll(v) : undefined }, [])
  const worldRef = useRef<HTMLDivElement>(null)
  /** the timer that takes the "about to move" hint off the board once it has stopped */
  const settleRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const camRef = useRef<Camera>({ x: 0, y: 0, s: 1 })
  const [, forceRender] = useState(0)
  const [scalePct, setScalePct] = useState(100)
  const [selected, setSelected] = useState<string | null>(null)
  /** MORE THAN ONE CARD (4 Nov 2026): Shift- or Cmd-click adds a card; dragging any of them moves them all */
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set())
  /** DRAW A BOX TO PICK (Divina, 11 Nov 2026: "highlight multiple selections … move groups"): Shift-drag on empty
   *  board draws a box; every card it touches is picked, and dragging any picked card moves them all */
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const marqueeRef = useRef<{ x0: number; y0: number; x1: number; y1: number; add: ReadonlySet<string> } | null>(null)
  /** decided ONCE at the press: may this drag pan the board? (a Shift-drag box or a card drag must never pan it) */
  const panRef = useRef(false)
  const crumbsRef = useRef<HTMLElement>(null)
  /** The one card allowed to be a live player.
   *
   *  One, deliberately. A board of ten embedded Reels is ten players, and the
   *  strip components in this app already learned what that costs — see
   *  VideoTile, which is a picture of a clip and never the clip. Playing one
   *  card in place is the useful half of that idea without the bill: watching
   *  a reference next to the concept beside it is the entire reason it is on
   *  the board, and a lightbox that covers the board loses the comparison. */
  const [playing, setPlaying] = useState<string | null>(null)
  /** The one clip playing with sound. One, for the same reason: two clips
   *  talking over each other is noise, so turning one up turns the rest
   *  down. Nothing else about the card changes — same player, same size. */
  const [sound, setSound] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  // the board opens full screen when the address asks — the manager's email
  // from a client's comment on a card (14 Sep 2026)
  useEffect(() => {
    try { if (new URLSearchParams(window.location.search).get('board') === 'full') setFullscreen(true) } catch { /* no address */ }
  }, [])
  // the open thread follows the board into full screen: the page's panel sits
  // behind the fixed layer, so the board draws it itself (BriefBoardComments)
  const commentsCtx = useCanvasComments()
  const onFullscreen = commentsCtx?.onFullscreen
  useEffect(() => { onFullscreen?.(fullscreen) }, [fullscreen, onFullscreen])
  const [sheetCard, setSheetCard] = useState<CanvasCard | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [linkPrompt, setLinkPrompt] = useState(false)
  const [mockupMenu, setMockupMenu] = useState(false)
  /** when set, the next file upload lands INSIDE this mockup frame */
  const mockupTargetRef = useRef<string | null>(null)
  /** A DRIVE FILE ON A POST (the owner, 22 Sep 2026): the post card the
   *  picker is open for, or null. Read only — the pick puts the file's id
   *  and name on the card, and the card draws it through the Drive proxies. */
  const [drivePick, setDrivePick] = useState<string | null>(null)
  const linkInputRef = useRef<HTMLInputElement>(null)
  /** arrow-drawing mode: the card the next click will connect FROM */
  const [connectFrom, setConnectFrom] = useState<string | null>(null)
  /** the first fit onto the cards has happened for the board that is open */
  const fitDoneRef = useRef(false)

  const readOnly = !canEdit
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
  // THE ONLY VIEW-ONLY RULE IS THE PORTAL'S. A touch-first device used to be
  // read-only too (`|| coarse`), which is why Divina, on an iPad, "can't
  // control the width of the notes … can't change colours" (13 Sep 2026):
  // the handles and the toolbar were never drawn for her. Pointer events
  // work on touch; `coarse` now only sizes the viewport.
  const viewOnly = readOnly

  /** THE SELECTED CARD'S TOOLBAR STAYS ON THE BOARD (the owner, 20 Oct 2026, a column at the board's left edge: its
   *  toolbar ran off the side and its first colours could not be reached). Centred over the card where it fits;
   *  slid sideways just enough to stay inside the board where it does not. Run after every render and every pan. */
  const keepToolbarInView = useCallback(() => {
    const vp = viewportRef.current
    const bar = vp?.querySelector<HTMLElement>('[data-card-toolbar]')
    if (!vp || !bar) return
    const base = Number(bar.dataset.baseLeft ?? 0)
    const v = vp.getBoundingClientRect()
    const pad = 8
    // NEVER WIDER THAN THE BOARD (30 Oct 2026: the shoot page's board is one column of two, and the toolbar ran off
    // its right edge) — it wraps to more rows instead. Set before measuring, so the width read is the wrapped one
    bar.style.maxWidth = `${Math.max(200, Math.min(680, v.width - 2 * pad))}px`
    // worked out from the card's place and the toolbar's own width — not the toolbar's drawn box, which mid-zoom
    // still wears the old zoom's size (it measured short and stayed half off the board)
    const width = bar.offsetWidth
    const wrap = bar.parentElement
    if (!width || !wrap) return
    const s = camRef.current.s
    const centre = wrap.getBoundingClientRect().left + base * s
    const left = centre - width / 2
    const shift = width > v.width - 2 * pad || left < v.left + pad ? v.left + pad - left
      : left + width > v.right - pad ? v.right - pad - (left + width) : 0
    bar.style.left = `${base + shift / s}px`
    // ABOVE THE CARD ONLY WHERE IT FITS UNDER THE BOARD'S OWN ADD BAR — a wrapped toolbar is taller, and on a card
    // near the top it slid under that bar (30 Oct 2026); below the card otherwise
    const add = vp.querySelector<HTMLElement>('[data-canvas-add]')
    const ceiling = (add ? add.getBoundingClientRect().bottom : v.top) + pad
    const above = wrap.getBoundingClientRect().top - 12 - bar.offsetHeight >= ceiling
    bar.style.bottom = above ? 'calc(100% + 12px)' : ''
    bar.style.top = above ? '' : 'calc(100% + 12px)'
    bar.style.transformOrigin = above ? 'bottom center' : 'top center'
  }, [])

  /**
   * THE CARDS' SIZES AS DRAWN, for the rule that keeps some of the board in sight (the owner, 25 Nov 2026: "when I'm
   * zooming in more I can't drag the canvas, like it's stuck"). Measured once when a pan, a scroll or a pinch starts
   * and whenever the cards change — never on every move, which is where the rule runs.
   */
  const drawnRef = useRef<Map<string, { w: number; h: number }>>(new Map())
  const measureDrawn = useCallback(() => {
    const vp = viewportRef.current
    if (!vp) return
    const out = new Map<string, { w: number; h: number }>()
    for (const el of Array.from(vp.querySelectorAll<HTMLElement>('[data-cid]'))) {
      const box = el.firstElementChild as HTMLElement | null
      const id = el.getAttribute('data-cid')
      // the whole wrapper's height: a post's link line under it is part of what is on screen
      if (id && box) out.set(id, { w: box.offsetWidth, h: Math.max(box.offsetHeight, el.offsetHeight) })
    }
    drawnRef.current = out
  }, [])
  const paint = useCallback(() => {
    // never lose the board (the owner, 4 Nov 2026): a Magic Mouse or trackpad
    // scrolls on the lightest touch and keeps going after the finger lifts, so
    // the brief glided off screen. Some of the cards always stay in sight.
    const vp = viewportRef.current
    if (vp) {
      // by the cards' sizes AS DRAWN (measureDrawn): a guess of 120px a card left the board stuck when zoomed in
      const kept = keepAnyInView(camRef.current, cardBoxes(visibleRef.current, drawnRef.current), { w: vp.clientWidth, h: vp.clientHeight })
      camRef.current.x = kept.x
      camRef.current.y = kept.y
    }
    const { x, y, s } = camRef.current
    if (worldRef.current) {
      // WHILE IT MOVES, the board is one picture the browser slides — not 95 cards redrawn every frame (the owner,
      // 26 Nov 2026: it "lags heavily when going around the canvas"). The hint comes off a moment after the last
      // move, so the board is drawn sharp again at whatever zoom it stopped on.
      worldRef.current.style.willChange = 'transform'
      if (settleRef.current) clearTimeout(settleRef.current)
      settleRef.current = setTimeout(() => { if (worldRef.current) worldRef.current.style.willChange = '' }, 350)
      worldRef.current.style.transform = `translate(${x}px, ${y}px) scale(${s})`
    }
    keepToolbarInView()
    // no dot grid behind the cards (the owner, 21 Sep 2026: "remove the dots") — a plain surface
  }, [keepToolbarInView])

  // …and after every render that could have changed a size, so the zoom buttons and Fit use real sizes too
  useEffect(() => { measureDrawn() })
  const commitCamera = useCallback(() => {
    setScalePct(Math.round(camRef.current.s * 100))
    forceRender(n => n + 1)
  }, [])

  // undo: every persisted change records its inverse; Ctrl+Z replays them.
  // cardsRef lags one render behind setCards, which is exactly the "before"
  // state at the moment a handler calls persist() after upsertLocal()
  const cardsRef = useRef(cards)
  useEffect(() => { cardsRef.current = cards }, [cards])
  const historyRef = useRef<CanvasOp[]>([])
  // REMOVED CARDS (the owner, 3 Dec 2026): the list of what left this board in the last 30 days, newest first
  const [binOpen, setBinOpen] = useState(false)
  const [bringing, setBringing] = useState<string | null>(null)
  const removedList = useMemo(() => [...(removed ?? [])].sort((a, b) => b.at.localeCompare(a.at)), [removed])
  const bringBack = useCallback(async (entry: RemovedCard) => {
    if (!onRestore || bringing) return
    setBringing(entry.card.id)
    try {
      const ok = await onRestore([entry.card.id])
      if (ok) toast.success(entry.card.kind === 'column' || entry.card.kind === 'board' ? 'Brought back, with what was in it' : 'Brought back onto the board')
    } finally { setBringing(null) }
  }, [onRestore, bringing])

  /** Persist one changed card (plus the whole seed set the first time). */
  const persist = useCallback((changedAll: CanvasCard[], removed: string[] = [], record = true) => {
    // a picture still uploading shows from this tab only — it is saved when it has an address others can reach
    const changed = savable(changedAll)
    if (changed.length === 0 && removed.length === 0) return
    if (record && !seedPendingRef.current) {
      const before = cardsRef.current
      const restore = new Map<string, CanvasCard>()
      const drop: string[] = []
      for (const c of changed) {
        const prev = before.find(x => x.id === c.id)
        if (prev) restore.set(prev.id, prev)
        else drop.push(c.id)
      }
      for (const id of removed) {
        // a deleted card takes its arrows with it server-side — restore those too
        for (const prev of before) {
          if (prev.id === id || (prev.kind === 'arrow' && (prev.from === id || prev.to === id))) restore.set(prev.id, prev)
        }
      }
      if (restore.size || drop.length) {
        historyRef.current = [...historyRef.current.slice(-49), {
          ...(restore.size ? { upsert: [...restore.values()] } : {}),
          ...(drop.length ? { remove: drop } : {}),
        }]
      }
    }
    const upsert = seedPendingRef.current
      ? [...cards.filter(c => !changed.some(u => u.id === c.id)), ...changed]
      : changed
    seedPendingRef.current = false
    pendingOpsRef.current += 1
    void onOp({ ...(upsert.length ? { upsert } : {}), ...(removed.length ? { remove: removed } : {}) })
      .finally(() => { pendingOpsRef.current = Math.max(0, pendingOpsRef.current - 1) })
  }, [cards, onOp])

  /** Ctrl+Z: pop the last inverse op, apply it locally, persist unrecorded. */
  const undo = useCallback(() => {
    const op = historyRef.current.pop()
    if (!op) return
    setCards(prev => {
      const ups = op.upsert ?? []
      const gone = new Set([...(op.remove ?? []), ...ups.map(u => u.id)])
      return [...prev.filter(c => !gone.has(c.id)), ...ups]
    })
    setSelected(null)
    pendingOpsRef.current += 1
    void onOp(op).finally(() => { pendingOpsRef.current = Math.max(0, pendingOpsRef.current - 1) })
  }, [onOp])

  const upsertLocal = useCallback((card: CanvasCard) => {
    setCards(prev => {
      const rest = prev.filter(c => c.id !== card.id)
      return [...rest, card]
    })
  }, [])

  /** A card's centre in world space — height measured from the DOM by
   *  attribute query: NO callback refs (React 19 re-runs inline refs every
   *  commit, which hard-froze this subtree). */
  const centreOf = useCallback((c: CanvasCard, liveX?: number, liveY?: number) => {
    const el = viewportRef.current?.querySelector(`[data-cid="${c.id}"]`) as HTMLElement | null
    const h = el?.offsetHeight ?? 100
    // measured width, not stored: a label shrink-wraps its text and ignores
    // c.w entirely, so arrows anchored on c.w/2 floated off resized labels
    const w = el?.offsetWidth || c.w
    return { cx: (liveX ?? c.x) + w / 2, cy: (liveY ?? c.y) + h / 2 }
  }, [])

  // arrow endpoints need measured heights — nudge one re-render after the
  // first paint so lines land on card centres, not estimates
  const measuredRef = useRef(false)
  useEffect(() => {
    if (!measuredRef.current && cards.length > 0) {
      measuredRef.current = true
      const t = window.setTimeout(() => forceRender(n => n + 1), 50)
      return () => window.clearTimeout(t)
    }
  }, [cards.length])

  /* ── viewport gestures: pan (wheel / drag背景) and zoom-to-cursor ── */
  useGesture(
    {
      onWheelStart: () => measureDrawn(),
      onPinchStart: () => measureDrawn(),
      onDragStart: () => measureDrawn(),
      onWheel: ({ event, delta: [dx, dy] }) => {
        // a note or list that scrolls inside its own box scrolls first; the
        // board only pans under the wheel once there is nothing left to scroll
        if (!event.ctrlKey && !event.metaKey) {
          const box = (event.target as HTMLElement).closest?.('[data-scroll]') as HTMLElement | null
          if (box && box.scrollHeight > box.clientHeight + 1) {
            const atTop = box.scrollTop <= 0 && dy < 0
            const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 1 && dy > 0
            if (!atTop && !atEnd) return
          }
        }
        event.preventDefault()
        const cam = camRef.current
        if (event.ctrlKey || event.metaKey) {
          const rect = viewportRef.current!.getBoundingClientRect()
          const cx = event.clientX - rect.left
          const cy = event.clientY - rect.top
          const next = clampScale(cam.s * (1 - dy * 0.01))
          const wx = (cx - cam.x) / cam.s
          const wy = (cy - cam.y) / cam.s
          cam.x = cx - wx * next
          cam.y = cy - wy * next
          cam.s = next
        } else {
          cam.x -= dx
          cam.y -= dy
        }
        paint()
      },
      onWheelEnd: () => commitCamera(),
      onPinch: ({ event, origin: [ox, oy], offset: [s] }) => {
        event.preventDefault()
        const cam = camRef.current
        const rect = viewportRef.current!.getBoundingClientRect()
        const cx = ox - rect.left
        const cy = oy - rect.top
        const next = clampScale(s)
        const wx = (cx - cam.x) / cam.s
        const wy = (cy - cam.y) / cam.s
        cam.x = cx - wx * next
        cam.y = cy - wy * next
        cam.s = next
        paint()
      },
      onPinchEnd: () => commitCamera(),
      onDrag: ({ event, delta: [dx, dy], target }) => {
        // background drag pans; card drags are handled on the cards themselves,
        // and toolbar buttons are UI, not background
        if ((target as HTMLElement).closest?.('[data-card], button, input, textarea, a')) return
        if (marqueeRef.current || !panRef.current) return
        if (event.type.startsWith('pointer')) {
          camRef.current.x += dx
          camRef.current.y += dy
          paint()
        }
      },
      onDragEnd: ({ target }) => {
        // a press on a toolbar button registers here as a zero-length "drag" —
        // deselecting unmounted the mini toolbar between pointerup and click,
        // so the browser never fired the click and "Add image" did nothing
        if ((target as HTMLElement).closest?.('[data-card], button, input, textarea, a')) return
        if (marqueeRef.current || !panRef.current) return
        panRef.current = false
        commitCamera()
        setSelected(null)
      },
    },
    {
      target: viewportRef,
      eventOptions: { passive: false },
      pinch: { scaleBounds: { min: 0.25, max: 2 }, from: () => [camRef.current.s, 0] },
      drag: { pointer: { buttons: [1, 4] } },
    },
  )

  /** true while a press on the board has the browser's word selection switched off (see onPointerDownCapture) */
  const noSelectRef = useRef(false)

  /* ── the pick box ── */
  const startMarquee = (e: React.PointerEvent) => {
    e.preventDefault()
    const rect = viewportRef.current?.getBoundingClientRect()
    if (!rect) return
    const x = e.clientX - rect.left, y = e.clientY - rect.top
    // with Shift held the box ADDS to what is picked already (the selected card counts as picked)
    const add = new Set(picked)
    if (selected && !add.size) add.add(selected)
    marqueeRef.current = { x0: x, y0: y, x1: x, y1: y, add }
    window.getSelection()?.removeAllRanges()
    const prevSelect = document.body.style.userSelect
    document.body.style.userSelect = 'none'
    setMarquee({ x0: x, y0: y, x1: x, y1: y })
    const onMove = (ev: PointerEvent) => {
      const m = marqueeRef.current
      if (!m) return
      m.x1 = ev.clientX - rect.left; m.y1 = ev.clientY - rect.top
      setMarquee({ x0: m.x0, y0: m.y0, x1: m.x1, y1: m.y1 })
    }
    const onUp = () => {
      document.body.style.userSelect = prevSelect
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      const m = marqueeRef.current
      marqueeRef.current = null
      setMarquee(null)
      if (!m || Math.hypot(m.x1 - m.x0, m.y1 - m.y0) < 4) return
      const a = toWorld(rect.left + Math.min(m.x0, m.x1), rect.top + Math.min(m.y0, m.y1))
      const b = toWorld(rect.left + Math.max(m.x0, m.x1), rect.top + Math.max(m.y0, m.y1))
      const inBox = (x: number, y: number) => x >= a.x && x <= b.x && y >= a.y && y <= b.y
      // a line drawn on its own (no card at either end) is picked when both its ends are in the box; a line joined
      // to cards follows those cards anyway
      const lines = visible.filter(c => c.kind === 'arrow' && !c.from && !c.to && c.line?.fx !== undefined && c.line?.tx !== undefined)
        .filter(c => inBox(c.line!.fx!, c.line!.fy!) && inBox(c.line!.tx!, c.line!.ty!)).map(c => c.id)
      const hit = visible.filter(c => c.kind !== 'arrow' && !c.col).filter(c => {
        const el = viewportRef.current?.querySelector<HTMLElement>(`[data-cid="${c.id}"]`)
        const w = el?.offsetWidth || c.w, h = el?.offsetHeight || 100
        return c.x < b.x && c.x + w > a.x && c.y < b.y && c.y + h > a.y
      }).map(c => c.id)
      const next = new Set(m.add)
      for (const id of [...hit, ...lines]) next.add(id)
      setPicked(next)
      setSelected(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  /* ── card dragging: raw pointer events, 4px threshold, rAF paint ── */
  const dragState = useRef<{
    id: string; startX: number; startY: number; ox: number; oy: number
    moved: boolean; el: HTMLElement | null
    /** measured once at pointerdown — reading it per move forced a reflow */
    half: { w: number; h: number }
    /** the arrow endpoints this card owns, resolved once at pointerdown */
    ends: { line: SVGLineElement; end: 'from' | 'to' }[]
    raf: number; nx: number; ny: number
    /** a card inside a column: the column holding it (the element pressed is the column's) — it moves by an offset */
    host?: string
    /** every column on the open board, measured at the press, for where a drop lands */
    columns: ColumnBox[]
    /** the column the card is over now, outlined while it is */
    over: HTMLElement | null
    /** the other picked cards, moving with this one */
    group: { id: string; el: HTMLElement; ox: number; oy: number }[]
    /** every board tile it could be dropped into, and the one under the pointer now */
    boards: ColumnBox[]
    overBoard: { id: string; el: HTMLElement } | null
    /** BACK UP A LEVEL: the breadcrumbs above it may be dropped on, and the one under the pointer now */
    crumbs?: { id: string | null; el: HTMLElement; r: DOMRect }[]
    overCrumb?: { id: string | null; el: HTMLElement } | null
    /** LINING UP WITH OTHER CARDS (canvas-align-core): the cards that stay put, measured at the press, the guides
     *  drawn while one of their lines is met, and whether each direction is lined up right now */
    still?: AlignBox[]
    guides?: { x: HTMLElement; y: HTMLElement }
    ax?: boolean
    ay?: boolean
  } | null>(null)
  /* ── corner resize: both axes. `oh` is the height MEASURED at pointerdown
   *  (a card without an h of its own is as tall as its content), so a drag
   *  starts from what the person sees. `hadH` remembers whether the card
   *  owned a height before, so a purely sideways drag on a content-tall
   *  card leaves it content-tall rather than freezing it. ── */
  const resizeState = useRef<{
    id: string; startX: number; startY: number; ow: number; oh: number; hadH: boolean
    live: number; liveH: number | undefined
    /** which handle: the right edge, the left edge (which also moves the
     *  card, as in Figma), or the bottom-right corner (both axes) */
    mode: 'e' | 'w' | 'se'
    /** the card's x/y at pointerdown, and where a left-edge drag has moved it */
    ox: number; oy: number; liveX: number
    el: HTMLElement | null; wrap: HTMLElement | null; raf: number
  } | null>(null)
  /** write the live size to the card's box — one place, so paint, re-render
   *  and abort all agree on what "the size" is */
  const paintResize = (el: HTMLElement | null, w: number, h: number | undefined, wrap?: HTMLElement | null, x?: number, y?: number) => {
    if (el) {
      el.style.width = `${w}px`
      el.style.height = h === undefined ? '' : `${h}px`
    }
    if (wrap && x !== undefined && y !== undefined) wrap.style.transform = `translate(${x}px, ${y}px)`
  }
  /* ── Milanote-style line drag: pull from a card's dot onto another card ── */
  const lineDrag = useRef<{ from: string } | null>(null)
  const draftLineRef = useRef<SVGLineElement>(null)

  const toWorld = (clientX: number, clientY: number) => {
    const rect = viewportRef.current!.getBoundingClientRect()
    const cam = camRef.current
    return { x: (clientX - rect.left - cam.x) / cam.s, y: (clientY - rect.top - cam.y) / cam.s }
  }

  /* ── LINES (the owner, 6 Nov 2026): a free line from the toolbar; a selected line has three handles — its start,
   *    its end and its middle. The middle bends it, an end moves it (and joins a card when dropped on one). The drag
   *    is drawn from local state and saved once, on release; only the fields that handle owns change. Nothing is
   *    written for a line nobody dragged. ── */
  const lineEnds = (arrow: CanvasCard): { a: LinePoint; b: LinePoint } | null => {
    const fromCard = arrow.from ? cards.find(c => c.id === arrow.from) : undefined
    const toCard = arrow.to ? cards.find(c => c.id === arrow.to) : undefined
    const ln = arrow.line
    const ac = fromCard ? centreOf(fromCard) : ln?.fx !== undefined && ln?.fy !== undefined ? { cx: ln.fx, cy: ln.fy } : null
    const bc = toCard ? centreOf(toCard) : ln?.tx !== undefined && ln?.ty !== undefined ? { cx: ln.tx, cy: ln.ty } : null
    return ac && bc ? { a: { x: ac.cx, y: ac.cy }, b: { x: bc.cx, y: bc.cy } } : null
  }
  const placeFreeLine = () => {
    // in empty space near the middle of the screen, never on top of (or under) cards — the owner, 6 Nov 2026
    const mid = centerWorld()
    const size = { w: 160, h: 160 }
    const at = freeSpot({ x: mid.x - size.w / 2, y: mid.y - size.h / 2 }, size, takenBoxes())
    const line: CanvasCard = { id: mint(), kind: 'arrow', x: 0, y: 0, w: 240, z: 0, line: newFreeLine({ x: at.x + size.w / 2, y: at.y + size.h / 2 }), ...(board ? { parent: board } : {}) }
    upsertLocal(line)
    persist([line])
    setSelected(line.id)
  }
  const saveLine = (next: CanvasCard) => { upsertLocal(next); persist([next]) }
  /* THE DRAG DRAWS ITSELF (the owner, 6 Nov 2026: "it's laggy … it moves around and stops, sometimes doesn't move").
   * Setting React state on every pointer move redrew the whole board each frame; and the listeners sat on the line
   * itself, which is redrawn in another layer once selected, so the drag was dropped part-way. Now the drag lives in a
   * ref, follows the pointer through window listeners, paints only that one line's SVG straight into the page, and is
   * saved once on release. A press that moves less than 4 px is a click and moves nothing. */
  const lineDragRef = useRef<{ id: string; handle: 'start' | 'end' | 'mid' | 'body'; base: CanvasCard; card: CanvasCard; startClient: { x: number; y: number }; origin: { p: LinePoint; a: LinePoint; b: LinePoint } | null; live: boolean } | null>(null)
  const paintLine = (next: CanvasCard) => {
    const ends = lineEnds(next)
    const g = document.querySelector(`[data-arrow="${CSS.escape(next.id)}"]`)
    if (!ends || !g) return
    const ln = next.line
    const d = linePath(ends.a, ends.b, ln)
    g.querySelectorAll('path').forEach(el => el.setAttribute('d', d))
    const m = lineMiddle(ends.a, ends.b, ln)
    const put = (h: string, x: number, y: number) => { const c = g.querySelector(`[data-line-handle="${h}"]`); if (c) { c.setAttribute('cx', String(x)); c.setAttribute('cy', String(y)) } }
    put('start', ends.a.x, ends.a.y); put('end', ends.b.x, ends.b.y); put('mid', m.x, m.y)
    const t = g.querySelector('text'); if (t) { t.setAttribute('x', String(m.x)); t.setAttribute('y', String(m.y)) }
  }
  const lineDragNext = (dr: NonNullable<typeof lineDragRef.current>, p: LinePoint): CanvasCard | null => {
    const cur = dr.base
    if (dr.handle === 'body' && dr.origin) {
      const rest: CanvasCard = { ...cur }
      delete rest.from; delete rest.to
      return { ...rest, line: moveWholeLine(cur.line, dr.origin.a, dr.origin.b, p.x - dr.origin.p.x, p.y - dr.origin.p.y) }
    }
    if (dr.handle === 'mid') {
      const ends = lineEnds(cur)
      return ends ? { ...cur, line: bendLine(cur.line, ends.a, ends.b, p) } : null
    }
    const end = dr.handle === 'start' ? 'start' : 'end'
    const other = lineEnds(cur)
    const rest: CanvasCard = { ...cur }
    if (end === 'start') delete rest.from; else delete rest.to
    let line = moveLineEnd(cur.line, end, p)
    if (other && end === 'start' && !cur.to && line.tx === undefined) line = moveLineEnd(line, 'end', other.b)
    if (other && end === 'end' && !cur.from && line.fx === undefined) line = moveLineEnd(line, 'start', other.a)
    return { ...rest, line }
  }
  const startLineDrag = (e: React.PointerEvent, arrow: CanvasCard, handle: 'start' | 'end' | 'mid' | 'body') => {
    if (e.button !== 0) return
    const ends = lineEnds(arrow)
    if (!ends) return
    e.stopPropagation()
    e.preventDefault()
    setSelected(arrow.id)
    interactingRef.current = true
    lineDragRef.current = {
      id: arrow.id, handle, base: arrow, card: arrow, startClient: { x: e.clientX, y: e.clientY }, live: false,
      origin: handle === 'body' ? { p: toWorld(e.clientX, e.clientY), a: ends.a, b: ends.b } : null,
    }
    let frame = 0
    let last: PointerEvent | null = null
    const onMove = (ev: PointerEvent) => {
      const dr = lineDragRef.current
      if (!dr) return
      if (!dr.live && Math.hypot(ev.clientX - dr.startClient.x, ev.clientY - dr.startClient.y) < 4) return
      dr.live = true
      last = ev
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const d2 = lineDragRef.current
        if (!d2 || !last) return
        const next = lineDragNext(d2, toWorld(last.clientX, last.clientY))
        if (next) { d2.card = next; paintLine(next) }
      })
    }
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      if (frame) cancelAnimationFrame(frame)
      interactingRef.current = false
      const dr = lineDragRef.current
      lineDragRef.current = null
      if (!dr || !dr.live) return // a click: nothing moves, nothing is written
      let next = lineDragNext(dr, toWorld(ev.clientX, ev.clientY)) ?? dr.card
      if (dr.handle === 'start' || dr.handle === 'end') {
        // dropped on a card: that end joins it
        const hits = typeof document.elementsFromPoint === 'function' ? document.elementsFromPoint(ev.clientX, ev.clientY) : []
        const hit = hits.map(el => (el as HTMLElement).closest?.('[data-cid]') as HTMLElement | null).find(el => el && el.dataset.kind !== 'arrow')
        const cid = hit?.dataset.cid
        const otherId = dr.handle === 'start' ? next.to : next.from
        if (cid && cid !== otherId) next = dr.handle === 'start' ? { ...next, from: cid } : { ...next, to: cid }
      }
      if (JSON.stringify(dr.base) === JSON.stringify(next)) return
      saveLine(next)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const connectCards = (from: string, to: string) => {
    if (from === to) return
    // an arrow lives on the board its cards are on
    const arrow: CanvasCard = { id: mint(), kind: 'arrow', x: 0, y: 0, w: 240, z: 0, from, to, ...(board ? { parent: board } : {}) }
    upsertLocal(arrow)
    persist([arrow])
    setSelected(arrow.id)
  }

  /** the last press on a card moved it — its click is the drop, not a click (a link must not open on a drag) */
  const draggedRef = useRef(false)
  /** a link opens a beat after the click, so a double-click (edit a post's caption) can call it off */
  const openTimer = useRef<number | null>(null)
  const openLinkSoon = (url: string) => {
    if (openTimer.current) window.clearTimeout(openTimer.current)
    openTimer.current = window.setTimeout(() => { openTimer.current = null; window.open(url, '_blank', 'noopener,noreferrer') }, 260)
  }
  const cancelLinkOpen = () => { if (openTimer.current) { window.clearTimeout(openTimer.current); openTimer.current = null } }

  // PLACED ON PURPOSE (the owner, 6 Nov 2026: "the note disappears if we drag it without typing it first"): a note or
  // heading somebody dragged or resized is kept even while it is empty; only an untouched stray one is cleaned up
  const placedRef = useRef(new Set<string>())
  const onCardPointerDown = (e: React.PointerEvent, card: CanvasCard) => {
    draggedRef.current = false
    if (viewOnly || editing === card.id) return
    if (e.button !== 0) return
    e.stopPropagation()
    // Shift/Cmd-click picks cards; without this the browser also selects the page's text
    if (e.shiftKey || e.metaKey || e.ctrlKey) e.preventDefault()
    const el = (e.currentTarget as HTMLElement)
    // the pressed card goes on top NOW, in the press — the layout effect
    // that lifts the selected card runs a render later, and for that moment
    // its toolbar drew behind the neighbours (the owner, 13 Sep 2026: "it
    // takes some time to not overlap instead of instant")
    for (const other of Array.from(el.parentElement?.querySelectorAll<HTMLElement>('[data-cid]') ?? [])) {
      if (other !== el) other.style.zIndex = ''
    }
    el.style.zIndex = '5000'
    // EVERYTHING the drag loop needs is measured and looked up ONCE, here.
    // Doing it per pointermove (a DOM query + offsetWidth/offsetHeight, which
    // force synchronous layout) was the board's lag: pointer events outrun
    // frames, so every move paid for a reflow the browser had to redo.
    const half = { w: (el.offsetWidth || card.w) / 2, h: el.offsetHeight / 2 || 50 }
    const ends: { line: SVGLineElement; end: 'from' | 'to' }[] = []
    for (const c of cards) {
      if (c.kind !== 'arrow' || (c.from !== card.id && c.to !== card.id)) continue
      const g = viewportRef.current?.querySelector(`[data-arrow="${c.id}"]`)
      if (!g) continue
      for (const line of Array.from(g.querySelectorAll('line'))) {
        if (c.from === card.id) ends.push({ line, end: 'from' })
        if (c.to === card.id) ends.push({ line, end: 'to' })
      }
    }
    // MILANOTE'S COLUMNS (20 Oct 2026): a card pressed inside a column is the one that moves — out of it, to
    // another place in it, or into another column — and every column is measured now for where it may land
    const columns: ColumnBox[] = visible.filter(c => c.kind === 'column' && !(c.col)).map(c => {
      const box = viewportRef.current?.querySelector<HTMLElement>(`[data-cid="${c.id}"]`)
      return { id: c.id, x: c.x, y: c.y, w: box?.offsetWidth || c.w, h: box?.offsetHeight || 100, z: c.z }
    })
    const childEl = card.kind === 'column' ? (e.target as HTMLElement).closest<HTMLElement>('[data-col-child]') : null
    const child = childEl ? cards.find(c => c.id === childEl.getAttribute('data-col-child')) : undefined
    if (childEl && child) {
      const r = childEl.getBoundingClientRect()
      const at = toWorld(r.left, r.top)
      dragState.current = {
        id: child.id, host: card.id, startX: e.clientX, startY: e.clientY,
        ox: at.x, oy: at.y, moved: false, el: childEl, half: { w: 0, h: 0 }, ends: [], raf: 0, nx: at.x, ny: at.y,
        columns, over: null, group: [], boards: [], overBoard: null,
      }
    } else {
      const group = picked.has(card.id) && picked.size > 1
        ? visible.filter(c => picked.has(c.id) && c.id !== card.id).flatMap(c => {
            if (c.kind === 'arrow') {
              const g = viewportRef.current?.querySelector<HTMLElement>(`[data-arrow="${c.id}"]`)
              return g ? [{ id: c.id, el: g, ox: 0, oy: 0 }] : []
            }
            const other = viewportRef.current?.querySelector<HTMLElement>(`[data-cid="${c.id}"]`)
            return other ? [{ id: c.id, el: other, ox: c.x, oy: c.y }] : []
          })
        : []
      const moving = new Set([card.id, ...group.map(g => g.id)])
      const boards: ColumnBox[] = visible.filter(c => c.kind === 'board' && !moving.has(c.id)).map(c => {
        const box = viewportRef.current?.querySelector<HTMLElement>(`[data-cid="${c.id}"]`)
        return { id: c.id, x: c.x, y: c.y, w: box?.offsetWidth || c.w, h: box?.offsetHeight || 120, z: c.z }
      })
      const still: AlignBox[] = visible.filter(c => !moving.has(c.id) && c.kind !== 'arrow' && !c.col).map(c => {
        const box = viewportRef.current?.querySelector<HTMLElement>(`[data-cid="${c.id}"]`)
        return { x: c.x, y: c.y, w: box?.offsetWidth || c.w, h: box?.offsetHeight || 100 }
      })
      dragState.current = {
        id: card.id, startX: e.clientX, startY: e.clientY,
        ox: card.x, oy: card.y, moved: false, el, half, ends, raf: 0, nx: card.x, ny: card.y,
        columns, over: null, group, boards, overBoard: null, still,
        crumbs: Array.from(crumbsRef.current?.querySelectorAll<HTMLElement>('[data-crumb]') ?? [])
          .map(el => ({ id: el.dataset.crumb || null, el, r: el.getBoundingClientRect() })),
        overCrumb: null,
      }
    }
    try { el.setPointerCapture(e.pointerId) } catch { /* see startResize */ }
  }

  /** THE CARD INSIDE A COLUMN UNDER A CLICK. A press captures the pointer on the column (so a card can be dragged
   *  out of it), and a captured pointer's click and double-click arrive at the column, not at the card under it —
   *  Renée's note in VID 1 HERO (16 Nov 2026) would not open however often it was double-clicked. So the card is
   *  found by where the click was when the event's own target does not say. */
  const columnChildAt = (e: React.MouseEvent): string | null => {
    const from = (el: Element | null | undefined) => el?.closest?.('[data-col-child]')?.getAttribute('data-col-child') ?? null
    return from(e.target as Element) ?? from(document.elementFromPoint(e.clientX, e.clientY))
  }

  /** where a card dragged from inside a column is drawn: moved by how far it went, it is still in the column's flow */
  const dragTransform = (d: { host?: string; nx: number; ny: number; ox: number; oy: number }) =>
    d.host ? `translate(${d.nx - d.ox}px, ${d.ny - d.oy}px)` : `translate(${d.nx}px, ${d.ny}px)`

  /** outline the column a dragged card would drop into */
  const markColumn = (d: NonNullable<typeof dragState.current>, clientX: number, clientY: number) => {
    const moving = cards.find(c => c.id === d.id)
    const id = moving && fitsInColumn(moving.kind) ? columnAt(toWorld(clientX, clientY), d.columns, d.id) : null
    const el = id ? viewportRef.current?.querySelector<HTMLElement>(`[data-cid="${id}"] [data-mn="column"]`) ?? null : null
    if (el === d.over) return
    if (d.over) d.over.style.outline = ''
    if (el) { el.style.outline = '2px solid rgb(59 130 246 / 0.7)'; el.style.outlineOffset = '2px' }
    d.over = el
  }

  /** the two guide lines, in the same layer as the cards so they move and zoom with the board */
  const showGuides = (d: NonNullable<typeof dragState.current>, gx: number | null, gy: number | null, s: number) => {
    const layer = d.el?.parentElement
    if (!layer) return
    if (!d.guides) {
      if (gx === null && gy === null) return
      const make = () => {
        const g = document.createElement('div')
        g.setAttribute('data-align-guide', '')
        g.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:9998;display:none'
        layer.appendChild(g)
        return g
      }
      d.guides = { x: make(), y: make() }
    }
    // DOTTED, like the guide a document editor shows when something is almost in line (the owner, 13 Nov 2026).
    // The dash is sized by the zoom so it looks the same however far in or out the board is.
    const thick = Math.max(1, 1.5 / s)
    const dash = 6 / s, gap = 4 / s
    const dots = (dir: string) => `repeating-linear-gradient(${dir}, rgb(24 56 224) 0 ${dash}px, transparent ${dash}px ${dash + gap}px)`
    const far = 200000
    const { x, y } = d.guides
    if (gx === null) x.style.display = 'none'
    else { x.style.display = 'block'; x.style.background = dots('to bottom'); x.style.width = `${thick}px`; x.style.height = `${far}px`; x.style.transform = `translate(${gx - thick / 2}px, ${-far / 2}px)` }
    if (gy === null) y.style.display = 'none'
    else { y.style.display = 'block'; y.style.background = dots('to right'); y.style.height = `${thick}px`; y.style.width = `${far}px`; y.style.transform = `translate(${-far / 2}px, ${gy - thick / 2}px)` }
  }
  const clearGuides = (d: { guides?: { x: HTMLElement; y: HTMLElement } }) => {
    d.guides?.x.remove(); d.guides?.y.remove(); d.guides = undefined
  }

  /** One visual update per FRAME, from whatever the latest pointer position
   *  was — a high-rate mouse can fire several moves between two frames. */
  const paintDrag = () => {
    const d = dragState.current
    if (!d) return
    d.raf = 0
    if (d.el) d.el.style.transform = dragTransform(d)
    for (const g of d.group) g.el.style.transform = `translate(${g.ox + d.nx - d.ox}px, ${g.oy + d.ny - d.oy}px)`
    const cx = d.nx + d.half.w
    const cy = d.ny + d.half.h
    for (const { line, end } of d.ends) {
      if (end === 'from') { line.setAttribute('x1', String(cx)); line.setAttribute('y1', String(cy)) }
      else { line.setAttribute('x2', String(cx)); line.setAttribute('y2', String(cy)) }
    }
  }

  // A drag moves the card by writing transform straight to the DOM, but React
  // owns that same inline style and re-applies the card's SAVED position on
  // any re-render — a parent poll, a realtime ping, a camera commit. That is
  // the card "running away from the cursor": it snapped home every render and
  // the next frame dragged it back. Re-assert the live drag after each commit.
  useLayoutEffect(() => {
    const d = dragState.current
    if (!d?.moved || !d.el) return
    d.el.style.transform = dragTransform(d)
    d.el.style.zIndex = '9999'
    const r = resizeState.current
    if (r?.el) paintResize(r.el, r.live, r.liveH, r.wrap, r.liveX, r.oy)
  })

  const onCardPointerMove = (e: React.PointerEvent, card: CanvasCard) => {
    const d = dragState.current
    if (!d || (d.host ?? d.id) !== card.id) return
    const dx = e.clientX - d.startX
    const dy = e.clientY - d.startY
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    if (!d.moved) {
      d.moved = true
      placedRef.current.add(card.id)
      interactingRef.current = true
      // bump to front visually — committing z through React here would
      // re-render every card at the exact moment the drag begins
      if (d.el) { d.el.style.willChange = 'transform'; d.el.style.zIndex = '9999' }
      // the toolbar is heavy (swatches, blur) and rides on the card: it hides
      // for the drag and is back on the drop (the owner, 13 Sep 2026: "the
      // label bar is laggy when I drag it")
      const bar = d.el?.querySelector<HTMLElement>('[data-card-toolbar]')
      if (bar) bar.style.display = 'none'
    }
    const s = camRef.current.s
    d.nx = d.ox + dx / s
    d.ny = d.oy + dy / s
    // LINE UP WITH THE OTHER CARDS (Divina, 13 Nov 2026). Hold Alt to place a card freely.
    if (!d.host && d.still?.length && !e.altKey) {
      const a = alignTo({ x: d.nx, y: d.ny, w: d.half.w * 2, h: d.half.h * 2 }, d.still, ALIGN_REACH_PX / s)
      d.nx = a.x; d.ny = a.y
      d.ax = a.guideX !== null; d.ay = a.guideY !== null
      showGuides(d, a.guideX, a.guideY, s)
    } else if (d.guides) {
      d.ax = false; d.ay = false
      showGuides(d, null, null, s)
    }
    if (d.columns.length) markColumn(d, e.clientX, e.clientY)
    if (d.boards.length) {
      const id = columnAt(toWorld(e.clientX, e.clientY), d.boards, d.id)
      if (id !== (d.overBoard?.id ?? null)) {
        if (d.overBoard) { d.overBoard.el.style.outline = ''; d.overBoard.el.style.outlineOffset = '' }
        const el = id ? viewportRef.current?.querySelector<HTMLElement>(`[data-cid="${id}"]`) ?? null : null
        if (el) { el.style.outline = '3px solid rgb(59 130 246 / 0.8)'; el.style.outlineOffset = '4px' }
        d.overBoard = id && el ? { id, el } : null
      }
    }
    if (d.crumbs?.length) {
      const hit = d.crumbs.find(c => e.clientX >= c.r.left && e.clientX <= c.r.right && e.clientY >= c.r.top && e.clientY <= c.r.bottom) ?? null
      if (hit?.el !== d.overCrumb?.el) {
        if (d.overCrumb) d.overCrumb.el.style.outline = ''
        if (hit) hit.el.style.outline = '3px solid rgb(59 130 246 / 0.8)'
        d.overCrumb = hit ? { id: hit.id, el: hit.el } : null
      }
    }
    if (!d.raf) d.raf = requestAnimationFrame(paintDrag)
  }

  /** Let go of a drag WITHOUT saving — the inline styles are cleared so the
   *  card falls back to its committed position on the next paint. */
  const abortDrag = useCallback(() => {
    const d = dragState.current
    if (d) {
      dragState.current = null
      if (d.raf) cancelAnimationFrame(d.raf)
      if (d.el) { d.el.style.willChange = ''; d.el.style.zIndex = ''; d.el.style.transform = d.host ? '' : `translate(${d.ox}px, ${d.oy}px)` }
      if (d.over) d.over.style.outline = ''
      if (d.overBoard) d.overBoard.el.style.outline = ''
      if (d.overCrumb) d.overCrumb.el.style.outline = ''
      clearGuides(d)
      for (const g of d.group) g.el.style.transform = `translate(${g.ox}px, ${g.oy}px)`
      const bar = d.el?.querySelector<HTMLElement>('[data-card-toolbar]')
      if (bar) bar.style.display = ''
    }
    const r = resizeState.current
    if (r) {
      resizeState.current = null
      if (r.raf) cancelAnimationFrame(r.raf)
      paintResize(r.el, r.ow, r.hadH ? r.oh : undefined, r.wrap, r.ox, r.oy)
    }
    if (d || r) { interactingRef.current = false; forceRender(n => n + 1) }
  }, [])

  // A drag that never gets its pointerup — the browser taking over the
  // gesture, a lost pointer capture, the tab going away mid-move — used to
  // leave the card pinned to the abandoned position on every later render.
  // Anything that ends a pointer anywhere ends the drag here too.
  useEffect(() => {
    const onCancel = () => abortDrag()
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('blur', onCancel)
    return () => {
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('blur', onCancel)
    }
  }, [abortDrag])

  const onCardPointerUp = (e: React.PointerEvent, card: CanvasCard) => {
    const d = dragState.current
    if (!d || (d.host ?? d.id) !== card.id) return
    dragState.current = null
    if (d.raf) cancelAnimationFrame(d.raf)
    clearGuides(d)
    if (d.over) d.over.style.outline = ''
    if (d.overBoard) { d.overBoard.el.style.outline = ''; d.overBoard.el.style.outlineOffset = '' }
    // a plain press KEEPS the lift: clearing it here and waiting for the
    // selection render to put it back left the card behind its neighbours
    // whenever it was already the selected one (no render came) — the owner
    // saw the toolbar "behind the right side" for ten seconds (13 Sep 2026)
    if (d.el) { d.el.style.willChange = ''; d.el.style.zIndex = d.moved ? '' : '5000' }
    const bar = d.el?.querySelector<HTMLElement>('[data-card-toolbar]')
    if (bar) { bar.style.display = ''; keepToolbarInView() }
    interactingRef.current = false
    if (!d.moved) {
      if (d.host && d.el) d.el.style.transform = ''
      // A SHIFT/CMD PRESS IS LEFT TO THE CLICK (Divina, 11 Nov 2026: "I can't even hold shift to multiple select"):
      // selecting here re-rendered before the click ran, so the click saw THIS card as the selected one and the card
      // picked before it never joined — Shift-click only ever moved the selection
      if (!(e.shiftKey || e.metaKey || e.ctrlKey)) setSelected(card.id)
      return
    }
    draggedRef.current = true
    const s = camRef.current.s
    // INTO A COLUMN, OUT OF ONE, OR TO ANOTHER PLACE IN IT (Milanote's columns, 20 Oct 2026)
    const moving = cards.find(c => c.id === d.id)
    const target = moving && fitsInColumn(moving.kind) ? columnAt(toWorld(e.clientX, e.clientY), d.columns, d.id) : null
    if (moving && target) {
      const p = toWorld(e.clientX, e.clientY)
      const kids = Array.from(viewportRef.current?.querySelectorAll<HTMLElement>(`[data-cid="${target}"] [data-col-child]`) ?? [])
        .filter(k => k.getAttribute('data-col-child') !== d.id)
        .map(k => { const r = k.getBoundingClientRect(); return { top: toWorld(r.left, r.top).y, bottom: toWorld(r.left, r.bottom).y } })
      const changed = placeInColumn(cards, d.id, target, dropIndex(p.y, kids))
      if (d.host && d.el) d.el.style.transform = ''
      for (const c of changed) upsertLocal(c)
      if (changed.length) persist(changed)
      setSelected(target)
      return
    }
    if (moving && d.host) {
      if (d.el) d.el.style.transform = ''
      const out = takeOutOfColumn(moving, snap(d.nx), snap(d.ny), Math.max(0, ...cards.map(c => c.z)) + 1)
      upsertLocal(out); persist([out]); setSelected(out.id)
      return
    }
    // BACK UP A LEVEL (12 Nov 2026): dropped on a breadcrumb, the card and every card picked with it go onto that board
    if (d.overCrumb) {
      d.overCrumb.el.style.outline = ''
      const to = d.overCrumb.id
      for (const g of d.group) g.el.style.transform = ''
      const moved = moveToLevel(cards, [card.id, ...d.group.map(g => g.id)], to)
      if (moved) {
        for (const c of moved) upsertLocal(c)
        persist(moved)
        setPicked(new Set()); setSelected(null)
        const name = to ? (cards.find(c => c.id === to)?.name || 'the board') : (rootName || trail[0]?.name || 'the top board')
        toast(`${moved.length === 1 ? '1 card' : `${moved.length} cards`} moved to ${name}`)
        return
      }
    }
    // INTO A BOARD (4 Nov 2026): dropped on a board tile, the card and every card picked with it go inside
    const intoBoard = d.overBoard?.id ?? null
    if (intoBoard) {
      const ids = [card.id, ...d.group.map(g => g.id)]
      const moved = moveIntoBoard(cards, ids, intoBoard)
      if (moved) {
        for (const c of moved) upsertLocal(c)
        persist(moved)
        setPicked(new Set()); setSelected(null)
        const name = cards.find(c => c.id === intoBoard)?.name || 'the board'
        toast(`${moved.length === 1 ? '1 card' : `${moved.length} cards`} moved into ${name}`)
        return
      }
      toast.error('A board cannot go inside itself')
    }
    // a direction that met another card's line stays exactly on it; one that did not settles on the 8px grid as before
    const ddx = (d.ax ? Math.round(d.nx) : snap(d.ox + (e.clientX - d.startX) / s)) - card.x
    const ddy = (d.ay ? Math.round(d.ny) : snap(d.oy + (e.clientY - d.startY) / s)) - card.y
    const top = Math.max(0, ...cards.map(c => c.z)) + 1
    const next: CanvasCard = { ...card, x: card.x + ddx, y: card.y + ddy, z: top }
    const others = d.group.flatMap((g, i) => {
      const c = cards.find(x => x.id === g.id)
      if (c?.kind === 'arrow') {
        g.el.style.transform = ''
        const l = c.line ?? {}
        const sh = (v: number | undefined, dv: number) => v === undefined ? undefined : v + dv
        return [{ ...c, line: { ...l, fx: sh(l.fx, ddx), fy: sh(l.fy, ddy), tx: sh(l.tx, ddx), ty: sh(l.ty, ddy), cx: sh(l.cx, ddx), cy: sh(l.cy, ddy) } }]
      }
      return c ? [{ ...c, x: c.x + ddx, y: c.y + ddy, z: top + 1 + i }] : []
    })
    for (const c of [next, ...others]) upsertLocal(c)
    persist([next, ...others])
  }

  /* ── resizing: the same three handlers behind every handle ── */
  const startResize = (e: React.PointerEvent, card: CanvasCard, mode: 'e' | 'w' | 'se') => {
    placedRef.current.add(card.id)
    e.stopPropagation()
    e.preventDefault()
    interactingRef.current = true
    // capture keeps the moves coming once the finger leaves the 44px square;
    // a pointer the browser no longer knows (a lost touch, a synthetic
    // event in a test) must not abort the drag before it starts
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* no capture, still a drag */ }
    // the size lives on the card's own box (the positioned wrapper is
    // zero-width), so grab it once to write to
    const wrap = e.currentTarget.parentElement as HTMLElement | null
    const box = (wrap?.firstElementChild ?? null) as HTMLElement | null
    const oh = card.h ?? box?.offsetHeight ?? 0
    resizeState.current = {
      id: card.id, startX: e.clientX, startY: e.clientY,
      ow: card.w, oh, hadH: card.h !== undefined,
      live: card.w, liveH: card.h, mode, ox: card.x, oy: card.y, liveX: card.x,
      el: box, wrap, raf: 0,
    }
  }
  const moveResize = (e: React.PointerEvent, card: CanvasCard) => {
    const r = resizeState.current
    if (!r || r.id !== card.id) return
    const s = camRef.current.s
    const rawDx = (e.clientX - r.startX) / s
    // a left-edge pull grows the card leftwards: width up, x down
    const dy = r.mode === 'se' ? (e.clientY - r.startY) / s : 0
    // the corner of a width-only card (a column, a post, a heading) takes whichever way it is pulled further
    const dx = r.mode === 'w' ? -rawDx : r.mode === 'se' ? cornerPull(card.kind, rawDx, dy) : rawDx
    // never narrower than the card's widest word, at its text size
    const words = card.kind === 'todo' || card.kind === 'board' ? card.name : card.text
    const next = resizeCard(card.kind, { w: r.ow, h: r.oh }, dx, dy, e.shiftKey && r.mode === 'se', words, textSizeOf(card))
    // a sideways-only pull on a content-tall card keeps it content-tall:
    // the height is only claimed once it moves
    const h = r.mode === 'se' && cardTakesHeight(card.kind) && (r.hadH || Math.abs(dy) >= 3 || e.shiftKey)
      ? next.h : r.hadH ? r.oh : undefined
    const x = r.mode === 'w' ? r.ox + (r.ow - next.w) : r.ox
    if (next.w === r.live && h === r.liveH && x === r.liveX) return
    r.live = next.w
    r.liveH = h
    r.liveX = x
    // size straight to the DOM, one write per frame: routing it through
    // React re-rendered every card on the board on every pixel
    if (!r.raf) {
      r.raf = requestAnimationFrame(() => {
        const cur = resizeState.current
        if (!cur) return
        cur.raf = 0
        paintResize(cur.el, cur.live, cur.liveH, cur.wrap, cur.liveX, cur.oy)
      })
    }
  }
  const endResize = (card: CanvasCard) => {
    const r = resizeState.current
    if (!r || r.id !== card.id) return
    if (r.raf) cancelAnimationFrame(r.raf)
    resizeState.current = null
    interactingRef.current = false
    paintResize(r.el, r.live, r.liveH, r.wrap, r.liveX, r.oy)
    // a card that grows with its caption (CanvasCard `data-grows`) is sized by its own style once the drag is over;
    // the fixed height painted during the drag would cut the caption off
    if (r.el?.hasAttribute('data-grows')) r.el.style.height = ''
    if (r.live !== r.ow || r.liveH !== card.h || r.liveX !== r.ox) {
      const { h: _drop, ...rest } = card
      void _drop
      const next: CanvasCard = { ...rest, w: r.live, x: r.liveX, ...(r.liveH !== undefined ? { h: r.liveH } : {}) }
      upsertLocal(next); persist([next])
    }
  }

  /** A copy beside the original (Ctrl+D, or the toolbar). Boards and
   *  arrows are not copied: a board is its contents, an arrow its ends. */
  const duplicateCard = (card: CanvasCard) => {
    if (card.kind === 'arrow' || card.kind === 'board') return
    const copy: CanvasCard = { ...card, id: mint(), x: card.x + 24, y: card.y + 24, z: Math.max(0, ...cards.map(c => c.z)) + 1 }
    upsertLocal(copy); persist([copy]); setSelected(copy.id)
  }
  /** Bigger or smaller words on a note or a heading. The card grows to fit
   *  its widest word at the new size rather than cutting it. */
  const setTextSize = (card: CanvasCard, size: CanvasTextSize) => {
    if (size === textSizeOf(card)) return
    // a column keeps its width: its title wraps, and widening it would widen every card inside it
    const w = card.kind === 'column' ? card.w : Math.max(card.w, minCardWidth(card.kind, card.kind === 'todo' || card.kind === 'board' ? card.name : card.text, size))
    const next: CanvasCard = { ...card, size, w }
    upsertLocal(next); persist([next])
  }
  /* ── THE TOOLBAR ON EVERY PICKED CARD (the owner, 13 Nov 2026; rules in canvas-group-core) ── */
  const pickedCards = picked.size > 1 ? visible.filter(c => picked.has(c.id)) : []
  /** one save for the cards that changed, and nothing for the ones that did not */
  const applyGroup = (changed: CanvasCard[]) => {
    if (changed.length === 0) return
    for (const c of changed) upsertLocal(c)
    persist(changed)
  }
  /* ── RESIZE THE PICKED CARDS TOGETHER (Renee, 24 Nov 2026: "an option to select a bunch of items and resize, now
   *    we can select all to move but not resize"; rules in canvas-group-resize-core). One handle on the corner of
   *    the box around the selection: pull it and every picked card grows or shrinks by the same amount, gaps and
   *    all, from the selection's top-left. Painted straight to the page while it is pulled, saved once on release. */
  const drawnSizes = (list: readonly CanvasCard[]): Map<string, CardBox> => new Map(list.map(c => {
    const el = viewportRef.current?.querySelector<HTMLElement>(`[data-cid="${c.id}"]`)?.firstElementChild as HTMLElement | null
    return [c.id, { w: el?.offsetWidth || c.w, h: el?.offsetHeight || c.h || guessHeight(c.kind, c.w, c.platform) }]
  }))
  const [groupBox, setGroupBox] = useState<GroupBox | null>(null)
  const pickedKey = pickedCards.map(c => `${c.id}:${c.x}:${c.y}:${c.w}:${c.h ?? ''}`).join('|')
  useLayoutEffect(() => {
    if (groupResize.current) return
    const next = pickedCards.length > 1 ? groupBoxOf(pickedCards, drawnSizes(pickedCards)) : null
    setGroupBox(cur => (cur && next && cur.x === next.x && cur.y === next.y && cur.w === next.w && cur.h === next.h ? cur : next))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedKey])
  const groupOutlineRef = useRef<HTMLDivElement>(null)
  const groupHandleRef = useRef<HTMLDivElement>(null)
  const groupResize = useRef<{
    startX: number; startY: number; cards: CanvasCard[]; drawn: Map<string, CardBox>; box: GroupBox
    min: number; max: number; factor: number; raf: number
  } | null>(null)
  const paintGroup = () => {
    const g = groupResize.current
    if (!g) return
    const changed = new Map(scaleGroup(g.cards, g.drawn, g.factor).map(c => [c.id, c]))
    for (const orig of g.cards) {
      if (orig.kind === 'arrow' || orig.col) continue
      const c = changed.get(orig.id) ?? orig
      const wrap = viewportRef.current?.querySelector<HTMLElement>(`[data-cid="${orig.id}"]`) ?? null
      paintResize((wrap?.firstElementChild ?? null) as HTMLElement | null, c.w, c.h, wrap, c.x, c.y)
    }
    const w = Math.round(g.box.w * g.factor), h = Math.round(g.box.h * g.factor)
    if (groupOutlineRef.current) { groupOutlineRef.current.style.width = `${w}px`; groupOutlineRef.current.style.height = `${h}px` }
    if (groupHandleRef.current) groupHandleRef.current.style.transform = `translate(${g.box.x + w - 22}px, ${g.box.y + h - 22}px)`
  }
  const startGroupResize = (e: React.PointerEvent) => {
    if (!groupBox || groupBox.w <= 0 || groupBox.h <= 0) return
    e.stopPropagation(); e.preventDefault()
    interactingRef.current = true
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* no capture, still a drag */ }
    const drawn = drawnSizes(pickedCards)
    groupResize.current = { startX: e.clientX, startY: e.clientY, cards: pickedCards, drawn, box: groupBox, ...groupScaleRange(pickedCards, drawn), factor: 1, raf: 0 }
  }
  const moveGroupResize = (e: React.PointerEvent) => {
    const g = groupResize.current
    if (!g) return
    const s = camRef.current.s
    // whichever way the corner is pulled further, in proportion — so a sideways pull and a downward pull both work
    const f = Math.max((g.box.w + (e.clientX - g.startX) / s) / g.box.w, (g.box.h + (e.clientY - g.startY) / s) / g.box.h)
    g.factor = Math.min(g.max, Math.max(g.min, f))
    if (!g.raf) g.raf = requestAnimationFrame(() => { const cur = groupResize.current; if (cur) { cur.raf = 0; paintGroup() } })
  }
  /** the toolbar's − and +: the same resize, one step at a time — no small corner to find (the owner, 25 Nov 2026) */
  const stepGroupSize = (dir: 1 | -1) => {
    const changed = scaleGroup(pickedCards, drawnSizes(pickedCards), groupStepFactor(dir))
    if (changed.length === 0) { if (dir === -1) toast('That is as small as these go together', { description: 'One of the picked cards is at its smallest size.' }); return }
    applyGroup(changed)
  }
  const endGroupResize = () => {
    const g = groupResize.current
    if (!g) return
    if (g.raf) cancelAnimationFrame(g.raf)
    paintGroup()
    groupResize.current = null
    interactingRef.current = false
    const changed = scaleGroup(g.cards, g.drawn, g.factor)
    applyGroup(changed)
    if (changed.length === 0) setGroupBox(groupBoxOf(g.cards, g.drawn))
    else if (g.factor === g.min && g.min > 0.05 && g.factor < 1) toast('That is as small as these go together', { description: 'One of the picked cards is at its smallest size.' })
  }
  /**
   * EVERY PICKED CARD GOES, with one Undo (the owner, 14 Nov 2026: "when you highlight and delete, why does it delete
   * one only"). A board with cards inside used to be quietly kept back; now the whole selection is asked about once,
   * saying what is inside, and then all of it is deleted together.
   */
  const removePicked = (confirmed = false) => {
    if (pickedCards.length === 0) return
    const inside = groupInside(pickedCards.map(c => ({ kind: c.kind, name: c.name ?? null, inside: c.kind === 'board' ? descendantsOf(cards, c.id).length : 0 })))
    if (inside && !confirmed) { setConfirmDelete({ card: pickedCards[0], warning: inside, group: pickedCards.length }); return }
    const gone = [...new Set(pickedCards.flatMap(c => [c.id, ...takenWith(cards, c)]))]
    const goneSet = new Set(gone)
    const restore = cards.filter(c => goneSet.has(c.id))
    const count = pickedCards.length
    setCards(prev => prev.filter(c => !goneSet.has(c.id)))
    setSelected(null); setPicked(new Set())
    persist([], gone)
    toast(`${count === 1 ? '1 card' : `${count} cards`} deleted`, {
      action: { label: 'Undo', onClick: () => { for (const c of restore) upsertLocal(c); persist(restore) } },
      duration: 6000,
    })
  }

  /** Into the words — the toolbar's way, for a finger that cannot double-click. */
  const editCard = (card: CanvasCard) => {
    if (card.kind !== 'note' && card.kind !== 'label' && card.kind !== 'mockup' && card.kind !== 'table') return
    interactingRef.current = true
    setEditing(card.id)
  }

  /* ── creation ── */
  /** The middle of what the person is looking at, in world space. */
  const centerWorld = () => {
    const rect = viewportRef.current?.getBoundingClientRect()
    const cam = camRef.current
    if (!rect) return { x: 0, y: 0 }
    return { x: (rect.width / 2 - cam.x) / cam.s, y: (rect.height / 2 - cam.y) / cam.s }
  }
  /** Roughly how tall a new card will be, before it exists to measure. */
  const guessHeight = (kind: CanvasCard['kind'], w: number, platform?: CanvasCard['platform']) => {
    switch (kind) {
      case 'note': return 120
      case 'board': return 176
      case 'todo': return 96
      case 'label': return 24
      case 'image': return Math.round(w * 0.75)
      case 'link': return 72
      case 'mockup':
        return platform === 'ig_story' || platform === 'ig_reel' || platform === 'yt_short' || platform === 'tiktok'
          ? Math.round(w * 16 / 9)
          : platform === 'youtube' ? Math.round(w * 9 / 16) + 56
          : platform === 'pinterest' ? Math.round(w * 3 / 2) + 64
          : w + 96
      default: return 100
    }
  }
  /** The boxes of the cards on the open board, as drawn — so a new card can
   *  find a gap between them rather than land on top of one. */
  const takenBoxes = (): Box[] => visible.filter(c => c.kind !== 'arrow').map(c => {
    const el = viewportRef.current?.querySelector(`[data-cid="${c.id}"]`) as HTMLElement | null
    return { x: c.x, y: c.y, w: el?.offsetWidth || c.w, h: el?.offsetHeight || guessHeight(c.kind, c.w, c.platform) }
  })
  const addCard = (partial: Omit<CanvasCard, 'id' | 'x' | 'y' | 'z' | 'w'> & { w?: number }, nudge = 0) => {
    const w = partial.w ?? (partial.kind === 'note' ? 208 : partial.kind === 'board' ? 176 : 240)
    const h = guessHeight(partial.kind, w, partial.platform)
    // in free space near the middle of the screen: on it if nothing is
    // there, else beside whatever is — never a pile the person cannot see
    // as more than one card
    const mid = centerWorld()
    const at = freeSpot({ x: mid.x - w / 2, y: mid.y - h / 2 }, { w, h }, takenBoxes())
    const card: CanvasCard = {
      // `nudge`: several cards made in one go step aside from each other instead of landing as one pile
      id: mint(), x: at.x + nudge, y: at.y + nudge,
      z: Math.max(0, ...cards.map(c => c.z)) + 1,
      w,
      ...partial,
      // a new card lands on the board that is open
      ...(board ? { parent: board } : {}),
    }
    upsertLocal(card)
    persist([card])
    setSelected(card.id)
    if (card.kind === 'note' || card.kind === 'label') setEditing(card.id)
    if (card.kind === 'link' && card.url) void resolveLink(card.id, card.url)
    if (card.kind === 'mockup' && card.link_url) void resolveLink(card.id, card.link_url)
    return card
  }

  /**
   * A real post inside a mock-up frame. The link picks the frame where it
   * can (a Reel link is a Reel frame, a Short a Short); a link no frame
   * fits becomes a plain link card instead, and says so.
   */
  /**
   * ONE WAY IN FOR A LINK (the owner, 13 Sep 2026: "there are two ways i can
   * put a link for post and just a link make sure its integrated nicely").
   * Every pasted URL comes through here: a post's link (Instagram, TikTok,
   * YouTube, LinkedIn, Facebook, Pinterest — `mockupPlatformFor`, the one
   * detector) becomes a post mock-up wearing the real post; anything else
   * is a link card. `expectPost` is the Post menu's paste box, which says so
   * when the link was not a post; the Add link box says nothing, because a
   * link card is exactly what was asked for.
   */
  const addFromLink = (url: string, expectPost = false) => {
    const platform = mockupPlatformFor(url)
    if (!platform) {
      addCard({ kind: 'link', url })
      if (expectPost) toast('That link is not a post, so it went on as a link card')
      return
    }
    const w = MOCKUP_MENU.flatMap(g => g.items).find(i => i.pf === platform)?.w ?? 280
    addCard({ kind: 'mockup', platform, w, link_url: url })
  }
  const addFromLinkRef = useRef(addFromLink)
  addFromLinkRef.current = addFromLink
  /** A link card that is a post, shown as a post instead — the same card,
   *  the same id, so its arrows and comments stay. */
  const showLinkAsPost = (card: CanvasCard) => {
    if (card.kind !== 'link' || !card.url) return
    const platform = mockupPlatformFor(card.url)
    if (!platform) return
    const w = MOCKUP_MENU.flatMap(g => g.items).find(i => i.pf === platform)?.w ?? 280
    const { url, thumb, title, provider, media, canonical, embeddable, author, video, caption: _cap, ...rest } = card
    void _cap
    const preview = {
      ...(thumb ? { thumb } : {}), ...(title ? { title } : {}), ...(provider ? { provider } : {}),
      ...(media ? { media } : {}), ...(canonical ? { canonical } : {}), ...(embeddable === false ? { embeddable } : {}),
      ...(author ? { author } : {}), ...(video ? { video } : {}),
    }
    const next: CanvasCard = {
      ...rest, kind: 'mockup', platform, w, link_url: url,
      ...(Object.keys(preview).length ? { preview } : {}),
      ...(title ? { text: title.slice(0, 500) } : {}),
    }
    upsertLocal(next); persist([next])
  }

  /** A DRIVE LINK IN THE POST'S LINK BOX (22 Sep 2026): a link to one Drive
   *  file puts that file on the post — the file's name and kind come from
   *  the read-only info route, then it goes on exactly as a pick would, and
   *  the box's link is let go (a Drive link is not a post's link). A folder
   *  link opens the picker on the card instead. Read only, trap 13. */
  const attachDriveLinkToMockup = async (card: CanvasCard, url: string, quiet = false) => {
    const id = driveFileIdFromLink(url)
    if (!id) return
    try {
      const key = driveResourceKeyFromLink(url)
      const res = await fetch(`/api/drive/info?id=${encodeURIComponent(id)}${key ? `&key=${encodeURIComponent(key)}` : ''}`, { cache: 'no-store' })
      const json = await res.json().catch(() => ({})) as { entry?: { id: string; name: string; mimeType: string }; error?: string }
      if (!res.ok || !json.entry) { if (!quiet) toast.error(json.error ?? 'Could not read that Drive file — is it shared with the agency’s Drive account?'); return }
      const file = driveFileFromEntry({ ...json.entry, resourceKey: (json.entry as { resourceKey?: string | null }).resourceKey ?? key })
      if (!file) { if (!quiet) toast.error('That Drive file is not a picture or a clip, so it cannot go on a post'); return }
      const live = cardsRef.current.find(c => c.id === card.id) ?? card
      const { link_url: _l, preview: _p, ...rest } = live
      void _l; void _p
      const next = withDriveFiles(rest as CanvasCard, [file])
      upsertLocal(next); persist([next])
      if (!quiet) toast.success(driveFilesWords(next.drive_files) ?? 'Put on the post')
    } catch { if (!quiet) toast.error('Could not read that Drive file just now') }
  }
  const attachDriveLinkRef = useRef(attachDriveLinkToMockup)
  attachDriveLinkRef.current = attachDriveLinkToMockup

  /** THE POSTS THAT KEPT A DRIVE LINK AS A LINK (22 Sep 2026): before the info
   *  route could read a link-shared file, a pasted clip link stayed in the
   *  post's link box and the card drew a globe — twenty of them on The Glass
   *  Den's posting-order board. Each such post is put right once per visit,
   *  quietly, the same way a fresh paste is; one that still cannot be read is
   *  left as it was and not asked again this visit. Read only, trap 13. */
  const healedRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (readOnly) return
    for (const c of cards) {
      if (c.kind !== 'mockup' || c.drive_files?.length || healedRef.current.has(c.id)) continue
      const url = String(c.link_url ?? '')
      if (!driveFileIdFromLink(url)) continue
      healedRef.current.add(c.id)
      void attachDriveLinkRef.current(c, url, true)
    }
  }, [cards, readOnly])

  /** Paste a post's link onto a mock-up that already exists. */
  const attachLinkToMockup = (card: CanvasCard, url: string) => {
    // a Drive file link is the file, not a post's link; a folder link is the picker
    if (driveFileIdFromLink(url)) { void attachDriveLinkToMockup(card, url); return }
    if (driveFolderIdFromLink(url)) { toast('That is a Drive folder — pick the file from it'); setDrivePick(card.id); return }
    const platform = mockupPlatformFor(url) ?? card.platform
    const { preview: _old, ...rest } = card
    void _old
    const next: CanvasCard = { ...rest, platform, link_url: url }
    upsertLocal(next); persist([next])
    void resolveLink(card.id, url)
  }

  /** The picked Drive files, onto the post card the picker was opened for.
   *  A single-media post takes the first and lets go of its upload; a
   *  carousel appends them as slides. The card may have moved or gone while
   *  the picker was open, so it is read live. */
  const attachDriveFiles = (picks: CanvasDriveFile[]) => {
    const id = drivePick
    if (!id) return
    const card = cardsRef.current.find(c => c.id === id)
    if (!card || card.kind !== 'mockup') return
    const next = withDriveFiles(card, picks)
    if (next === card) return
    upsertLocal(next); persist([next])
    toast.success(driveFilesWords(next.drive_files) ?? 'Put on the post')
  }
  /** The post without its Drive file(s). The file is still in Drive — it never left. */
  const removeDriveFiles = (card: CanvasCard) => {
    const next = withoutDriveFile(card)
    upsertLocal(next); persist([next])
  }

  /** Go into a board (or back out to the shoot's own board with null). */
  const openBoard = (id: string | null) => {
    setBoard(id)
    setSelected(null); setEditing(null); setPlaying(null); setSound(null); setConnectFrom(null)
    setMockupMenu(false); setLinkPrompt(false)
    // land on its cards, or on a clean origin when there are none yet
    fitDoneRef.current = false
    camRef.current = { x: 0, y: 0, s: 1 }
    paint(); commitCamera()
  }

  /**
   * Ask what is at the end of a link, and put it on the card.
   *
   * Fire-and-forget on purpose: the card exists and is usable the instant it
   * is dropped, and the picture arrives a moment later or never. A link whose
   * provider tells servers nothing — Instagram and Facebook both refuse —
   * simply stays the chip it was, and the card says to drop an image on it
   * for a cover. Never blocks, never throws, never leaves a spinner behind.
   */
  const resolveLink = async (id: string, url: string) => {
    // SAY IT IS COMING (Renee, 25 Nov 2026: a Pinterest link "takes at least 4 times before the image appears").
    // The picture takes a few seconds to arrive and the card said nothing meanwhile, so a card that was working
    // looked like one that had failed, and the link was pasted again. Now the wait is named, and a link that
    // really did come back empty says so and offers the one thing that helps.
    const wait = toast.loading('Getting the picture for that link…')
    const failed = () => toast('No picture came back for that link', {
      id: wait, duration: 8000,
      description: 'The link is on the card and still opens. You can try once more, or drop a picture on the card.',
      action: { label: 'Try again', onClick: () => { if (cardsRef.current.some(c => c.id === id)) void resolveLinkRef.current(id, url) } },
    })
    try {
      const res = await fetch('/api/link-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      })
      if (!res.ok) { failed(); return }
      const { preview, provider } = await res.json() as {
        preview: Partial<CanvasCard> | null; provider?: string | null
      }
      // Instagram and Facebook tell a server nothing and the card wears their own frame instead — not a failure
      if (!preview?.thumb && !preview?.video && provider !== 'Instagram' && provider !== 'Facebook'
        && preview?.provider !== 'Instagram' && preview?.provider !== 'Facebook' && !preview?.title) failed()
      else toast.dismiss(wait)
      // a provider with no preview is still worth knowing — it is what turns
      // the chip's second line into an instruction instead of a hostname
      const patch = preview ?? (provider ? { provider } : null)
      if (!patch) return
      // the card may have been moved, edited or deleted while we were away
      const live = cardsRef.current.find(c => c.id === id)
      if (!live) return
      // a link card stores the preview flat; a mock-up keeps it beside its
      // own frame, and the post's caption becomes the mock-up's caption
      // unless somebody already wrote one
      const merged: CanvasCard = live.kind === 'mockup'
        ? (live.link_url === url
            ? { ...live, preview: patch, ...(!live.text && patch.title ? { text: patch.title.slice(0, 500) } : {}) }
            : live)
        : { ...live, ...patch }
      if (merged === live) return
      upsertLocal(merged)
      persist([merged])
    } catch { failed() }
  }
  const resolveLinkRef = useRef(resolveLink)
  resolveLinkRef.current = resolveLink

  const addImages = async (files: FileList | File[]) => {
    // an upload aimed at a mockup frame fills THAT frame, not the canvas
    const target = mockupTargetRef.current
    mockupTargetRef.current = null
    if (target) {
      const card = cards.find(c => c.id === target)
      if (card && files.length > 0) {
        try {
          if (card.platform === 'ig_carousel') {
            // every selected file becomes a slide, appended in order
            const uploaded: string[] = []
            for (const file of Array.from(files).slice(0, 10)) {
              const { url } = await uploadMedia(file, { purpose: 'production' })
              uploaded.push(url)
            }
            const urls = [...(card.urls ?? (card.url ? [card.url] : [])), ...uploaded].slice(0, 10)
            const next = { ...card, url: urls[0], urls }
            upsertLocal(next); persist([next])
          } else {
            const { url } = await uploadMedia(files[0], { purpose: 'production' })
            const next = { ...card, url }
            upsertLocal(next); persist([next])
          }
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'Upload failed')
        } finally {
          if (fileRef.current) fileRef.current.value = ''
        }
        return
      }
    }
    // ON THE BOARD AT ONCE (the owner, 25 Nov 2026: "copying an image online and pasting it to the board is slow,
    // why"). The card was made only after the upload had finished — and a picture copied off a web page arrives as
    // a PNG of several megabytes — so the board showed nothing for seconds. Now each picture is a card straight
    // away, drawn from the person's own machine, and all of them upload together; a card takes its stored address
    // when its upload lands and is saved then (persist never sends one that has not: see `savable`).
    const list = Array.from(files)
    if (fileRef.current) fileRef.current.value = ''
    if (list.length === 0) return
    const wait = toast.loading(list.length === 1 ? 'Saving the picture…' : `Saving ${list.length} pictures…`)
    // nothing from the server replaces the board while a card on it exists only here
    pendingOpsRef.current += 1
    let failed = 0
    // LIGHT PREVIEWS, THREE UPLOADS AT A TIME (29 Dec 2026, "laggy when uploading images"): the card showed the
    // full original (a 12-megapixel photo decoded and scaled on every frame) and every picture uploaded at once.
    // Now each card shows a copy scaled to the card, made off the main thread, and three go up together; the
    // saves themselves are gathered into one by the board's queue.
    const made = await Promise.all(list.map(async (file, i) => {
      const local = await previewOf(file)
      return { file, local, card: addCard({ kind: 'image', url: local, name: file.name }, i * 24) }
    }))
    let nextUp = 0
    const worker = async () => {
      while (nextUp < made.length) {
        const { file, local, card } = made[nextUp++]
        try {
          const { url } = await uploadMedia(file, { purpose: 'production' })
          // moved, resized or deleted while it uploaded: whatever it is now is what gets the address
          const live = cardsRef.current.find(c => c.id === card.id)
          if (live) { const next = { ...live, url }; upsertLocal(next); persist([next]) }
        } catch (e) {
          failed++
          setCards(prev => prev.filter(c => c.id !== card.id))
          toast.error(e instanceof Error ? e.message : 'Upload failed')
        } finally {
          // after the stored picture has had time to take the card's face
          window.setTimeout(() => URL.revokeObjectURL(local), 30000)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, made.length) }, worker))
    pendingOpsRef.current = Math.max(0, pendingOpsRef.current - 1)
    if (failed < list.length) toast.success(list.length - failed === 1 ? 'Picture saved' : `${list.length - failed} pictures saved`, { id: wait })
    else toast.dismiss(wait)
  }

  /** Delete a card. A board tile with anything inside it asks first. */
  const removeCard = (card: CanvasCard, confirmed = false) => {
    const warning = deleteWarning(cards, card)
    if (warning && !confirmed) { setConfirmDelete({ card, warning }); return }
    // a tile takes everything inside it, a column the cards in it — the server would cascade anyway,
    // but listing them means Undo can bring the lot back
    const gone = [card.id, ...takenWith(cards, card)]
    const goneSet = new Set(gone)
    const restore = cards.filter(c => goneSet.has(c.id))
    setCards(prev => prev.filter(c => !goneSet.has(c.id)))
    setSelected(null)
    persist([], gone)
    toast(card.kind === 'board' ? 'Board deleted' : 'Card deleted', {
      action: { label: 'Undo', onClick: () => { for (const c of restore) upsertLocal(c); persist(restore) } },
      duration: 5000,
    })
  }

  /** A tile's name, icon and colour — from the dialog, new or renamed. */
  const saveBoardTile = (v: { name: string; icon: string; colour: string; icon_url?: string | null }) => {
    const existing = boardDialog?.card
    // a Milanote icon picked in the dialog, or none: an icon of our own set clears the picture
    const { icon_url, ...rest } = v
    const look = icon_url ? { icon_url } : {}
    if (existing) {
      const { icon_url: _old, ...kept } = existing
      void _old
      const next = { ...kept, ...rest, ...look } as CanvasCard
      upsertLocal(next); persist([next])
    } else {
      addCard({ kind: 'board', ...rest, ...look })
    }
  }

  const commitText = (card: CanvasCard, text: string) => {
    setEditing(null)
    interactingRef.current = false
    // A COLUMN'S NAME, TYPED ON THE COLUMN (the owner, 17 Nov 2026: "no way for me to actually edit the new column
    // text, it's only through the toolbar"): its words are its name, saved exactly as the toolbar's box saves them
    if (card.kind === 'column') {
      const name = text.trim().slice(0, 300)
      if (name === (card.name ?? '')) return
      const next = { ...card, name }
      upsertLocal(next); persist([next])
      return
    }
    // A NOTE LEFT EMPTY IS NOT KEPT (1 Oct 2026): a double-click on the board saves a blank note at
    // once, so clicking about a board that looked empty left ten "Write it down…" notes scattered
    // across Jordan 9th October's plan — nobody wrote them, and they hid the real cards
    if ((card.kind === 'note' || card.kind === 'label') && !text.trim() && !placedRef.current.has(card.id)) {
      setCards(prev => prev.filter(c => c.id !== card.id))
      setSelected(sel => (sel === card.id ? null : sel))
      persist([], [card.id])
      return
    }
    const trimmed = text.slice(0, card.kind === 'label' ? 120 : card.kind === 'mockup' ? 500 : 4000)
    if (trimmed === (card.text ?? '')) return
    const next = { ...card, text: trimmed }
    upsertLocal(next)
    persist([next])
  }

  /**
   * Per-card callbacks that keep their identity between renders.
   *
   * CanvasCardView is React.memo'd, but inline `onCommitText={t => …}` props
   * minted a new function every render — so the memo never held and all two
   * hundred cards re-rendered whenever anything moved. These close over the
   * card ID only and read the live handlers from a ref, so they are created
   * once per card and stay referentially equal.
   */
  const liveRef = useRef({ cards, commitText, upsertLocal, persist, openBoard })
  liveRef.current = { cards, commitText, upsertLocal, persist, openBoard }
  const cbCache = useRef(new Map<string, {
    onCommitText: (text: string) => void
    onUpdate: (next: CanvasCard) => void
    onOpen: () => void
    onPlay: () => void
    onSound: (on: boolean) => void
  }>())
  const cardCallbacks = (id: string) => {
    let entry = cbCache.current.get(id)
    if (!entry) {
      entry = {
        onCommitText: (text: string) => {
          const c = liveRef.current.cards.find(x => x.id === id)
          if (c) liveRef.current.commitText(c, text)
        },
        onUpdate: (next: CanvasCard) => {
          liveRef.current.upsertLocal(next)
          liveRef.current.persist([next])
        },
        onOpen: () => liveRef.current.openBoard(id),
        onPlay: () => setPlaying(id),
        // sound on one card is sound off on every other; giving it back
        // only clears it if this card still had it
        onSound: (on: boolean) => setSound(prev => (on ? id : prev === id ? null : prev)),
      }
      cbCache.current.set(id, entry)
    }
    return entry
  }

  /* ── fit + zoom controls ── */
  const fitToCards = useCallback(() => {
    const rect = viewportRef.current?.getBoundingClientRect()
    if (!rect || visible.length === 0) return
    // FRAME WHAT HAS SOMETHING IN IT (1 Oct 2026: Manal's Jordan plan opened blank — 10 cards together and 7 empty
    // "Write it down…" notes thousands of units away, so the frame hit the 25% floor and centred on nothing)
    const filled = visible.filter(c => !(c.kind === 'note' && !String((c as { text?: unknown }).text ?? '').trim()))
    const framed = filled.length > 0 ? filled : visible
    const xs = framed.map(c => c.x); const ys = framed.map(c => c.y)
    const minX = Math.min(...xs) - 64
    const minY = Math.min(...ys) - 64
    const maxX = Math.max(...framed.map(c => c.x + c.w)) + 64
    const maxY = Math.max(...ys) + 64 + 240
    const s = clampScale(Math.min(rect.width / (maxX - minX), rect.height / (maxY - minY), 1))
    camRef.current = {
      s,
      x: (rect.width - (maxX - minX) * s) / 2 - minX * s,
      y: (rect.height - (maxY - minY) * s) / 2 - minY * s,
    }
    paint(); commitCamera()
  }, [visible, paint, commitCamera])

  const zoomBy = (factor: number) => {
    const rect = viewportRef.current?.getBoundingClientRect()
    if (!rect) return
    const cam = camRef.current
    const cx = rect.width / 2; const cy = rect.height / 2
    const next = clampScale(cam.s * factor)
    const wx = (cx - cam.x) / cam.s; const wy = (cy - cam.y) / cam.s
    camRef.current = { s: next, x: cx - wx * next, y: cy - wy * next }
    paint(); commitCamera()
  }

  useEffect(() => {
    if (!fitDoneRef.current && visible.length > 0) { fitDoneRef.current = true; fitToCards() }
    else paint()
  }, [visible.length, board, fitToCards, paint])

  // THE CARD WHOSE COMMENTS ARE OPEN STAYS IN SIGHT (30 Oct 2026: the panel opening beside the board narrowed it, and
  // the card at its right edge slid under the panel, its comment bubble cut off). Panned just enough, the zoom kept;
  // read after the layout has settled
  const openCardId = commentsCtx?.openCardId ?? null
  useEffect(() => {
    if (!openCardId) return
    const t = window.setTimeout(() => {
      const vp = viewportRef.current
      const el = vp?.querySelector<HTMLElement>(`[data-cid="${CSS.escape(openCardId)}"]`)
      if (!vp || !el) return
      const v = vp.getBoundingClientRect()
      const c = el.getBoundingClientRect()
      const pad = 28 // the bubble rides over the card's top-right corner
      const shift = (lo: number, hi: number, vlo: number, vhi: number) =>
        hi - lo > vhi - vlo - 2 * pad || lo < vlo + pad ? vlo + pad - lo : hi > vhi - pad ? vhi - pad - hi : 0
      const dx = shift(c.left, c.right, v.left, v.right)
      const dy = shift(c.top, c.bottom, v.top, v.bottom)
      if (!dx && !dy) return
      camRef.current = { ...camRef.current, x: camRef.current.x + dx, y: camRef.current.y + dy }
      paint(); commitCamera()
    }, 120)
    return () => window.clearTimeout(t)
  }, [openCardId, paint, commitCamera])

  /* ── keyboard ── */
  const nudgeTimer = useRef<number | null>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return
      if (e.key === 'Escape') {
        if (connectFrom) setConnectFrom(null)
        else if (picked.size) setPicked(new Set())
        else if (editing) { setEditing(null); interactingRef.current = false }
        else if (selected) setSelected(null)
        else if (board) openBoard(trail[trail.length - 2]?.id ?? null) // one board up
        else if (fullscreen) setFullscreen(false)
        return
      }
      if (viewOnly) return
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault(); undo(); return
      }
      const card = cards.find(c => c.id === selected)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        if (card) { e.preventDefault(); duplicateCard(card) }
        return
      }
      if (e.key.toLowerCase() === 'n') { addCard({ kind: 'note', text: '', color: 'yellow' }); return }
      if (e.key.toLowerCase() === 'f') { setFullscreen(v => !v); return }
      if (e.key === '1') { fitToCards(); return }
      if (e.key === '+' || e.key === '=') { zoomBy(1.2); return }
      if (e.key === '-') { zoomBy(1 / 1.2); return }
      if (!card) return
      if (e.key === 'Delete' || e.key === 'Backspace') { removeCard(card); return }
      if (e.key === 'Enter' || e.key === 'F2') {
        if (card.kind === 'note' || card.kind === 'label' || card.kind === 'mockup' || card.kind === 'table' || card.kind === 'column') setEditing(card.id)
        return
      }
      // as in Figma: an arrow key is a pixel, Shift makes it ten
      const step = e.shiftKey ? 10 : 1
      const move: Record<string, [number, number]> = {
        ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0],
      }
      if (move[e.key]) {
        e.preventDefault()
        const [dx, dy] = move[e.key]
        const next = { ...card, x: card.x + dx, y: card.y + dy }
        upsertLocal(next)
        if (nudgeTimer.current) window.clearTimeout(nudgeTimer.current)
        nudgeTimer.current = window.setTimeout(() => persist([next]), 500)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, selected, editing, fullscreen, viewOnly, board, trail])

  /* ── PASTE A TABLE (the owner, 26 Oct 2026 — as Milanote does: a table copied out of ChatGPT, Claude or a
   *    spreadsheet lands on the board as a table, exactly). Only a paste on the board itself, never into a
   *    note being typed, and only when what was copied is plainly a table. */
  const addCardRef = useRef(addCard)
  addCardRef.current = addCard

  /* ── COPY AND PASTE CARDS (Renee, 24 Nov 2026: "would be good to select and copy then paste"; rules in
   *    canvas-copy-core). Ctrl+C takes the picked cards — a board with everything inside it — onto the clipboard;
   *    Ctrl+V puts a copy on whichever board is open, here or on another shoot's brief or a team board. */
  const pasteKey = MAC ? '⌘V' : 'Ctrl+V'
  /** where a copy was made: this page, this board — a paste back in the same place steps aside instead of covering */
  const whereNow = () => `${typeof window !== 'undefined' ? window.location.pathname : ''}#${board ?? ''}`
  /** the cards Ctrl+C would take right now */
  const copyIds = (): string[] => (picked.size > 1 ? visible.filter(c => picked.has(c.id)).map(c => c.id) : selected ? [selected] : [...picked])
  const onCopyEvent = (e: ClipboardEvent) => {
    const ids = copyIds()
    if (ids.length === 0 || !e.clipboardData) return
    const copied = cardsToCopy(cards, ids)
    if (copied.length === 0) { toast('A line is copied with the cards it joins — pick those too'); return }
    e.preventDefault()
    e.clipboardData.setData(COPY_MIME, writeCopied(copied, whereNow()))
    e.clipboardData.setData('text/plain', copiedWords(copied))
    const n = ids.filter(id => copied.some(c => c.id === id && c.kind !== 'arrow')).length
    const inside = copied.filter(c => c.kind !== 'arrow').length - n
    toast.success(`${n === 1 ? '1 card' : `${n} cards`} copied${inside > 0 ? `, with the ${inside === 1 ? '1 card' : `${inside} cards`} inside` : ''}`, {
      description: `Press ${pasteKey} to paste — here, or on any other board.`,
    })
  }
  const onCopyRef = useRef(onCopyEvent)
  onCopyRef.current = onCopyEvent
  /** the toolbar's Copy: the same road as Ctrl+C, so there is one clipboard and one rule */
  const copyPicked = () => {
    let ok = false
    try { ok = document.execCommand('copy') } catch { ok = false }
    if (!ok) toast.error(`Could not copy from the button — press ${MAC ? '⌘C' : 'Ctrl+C'} instead`)
  }
  /** the same copy pasted again steps aside each time, so two pastes are never one pile */
  const pasteRun = useRef<{ key: string; n: number }>({ key: '', n: 0 })
  const pasteCopied = (copied: CopiedCards, raw: string) => {
    if (!pasteFits(cards.length, copied.cards.length)) {
      toast.error(`Not enough room to paste ${copied.cards.length} cards`, { description: `A brief holds ${CANVAS_MAX_CARDS} cards at most, boards inside it included. Delete some first, or paste fewer.` })
      return
    }
    const key = `${raw.length}:${whereNow()}:${raw.slice(0, 200)}`
    pasteRun.current = pasteRun.current.key === key ? { key, n: pasteRun.current.n + 1 } : { key, n: 0 }
    const step = pasteRun.current.n * 24
    const ids = new Set(copied.cards.map(c => c.id))
    const loose = copied.cards.filter(c => c.kind !== 'arrow' && (!c.parent || !ids.has(c.parent)) && !(c.col && ids.has(c.col)))
    const corner = copiedCorner(copied.cards)
    const right = Math.max(corner.x, ...loose.map(c => c.x + c.w))
    const bottom = Math.max(corner.y, ...loose.map(c => c.y + (c.h ?? guessHeight(c.kind, c.w, c.platform))))
    const rect = viewportRef.current?.getBoundingClientRect()
    const cam = camRef.current
    const inView = !!rect && corner.x * cam.s + cam.x >= 0 && corner.x * cam.s + cam.x <= rect.width - 80
      && corner.y * cam.s + cam.y >= 0 && corner.y * cam.s + cam.y <= rect.height - 80
    const mid = centerWorld()
    // beside the original when it is in sight on this same board; otherwise in the middle of what is being looked at
    const at = copied.from === whereNow() && inView
      ? { x: snap(corner.x + 24 + step), y: snap(corner.y + 24 + step) }
      : { x: snap(mid.x - (right - corner.x) / 2 + step), y: snap(mid.y - (bottom - corner.y) / 2 + step) }
    const out = pasteCards(copied.cards, { parent: board, at, z: Math.max(0, ...cards.map(c => c.z)), mint })
    const top = new Set(out.top)
    // the cards on the open board first: undoing a paste removes those, and what is inside a board goes with it
    const ordered = [...out.cards.filter(c => top.has(c.id)), ...out.cards.filter(c => !top.has(c.id))]
    for (const c of ordered) upsertLocal(c)
    persist(ordered)
    if (out.top.length === 1) { setSelected(out.top[0]); setPicked(new Set()) }
    else { setSelected(null); setPicked(top) }
    toast.success(`${out.top.length === 1 ? '1 card' : `${out.top.length} cards`} pasted`)
  }
  const pasteCopiedRef = useRef(pasteCopied)
  pasteCopiedRef.current = pasteCopied
  useEffect(() => {
    if (viewOnly) return
    const onCopy = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (t && t !== document.body && !viewportRef.current?.contains(t)) return
      // words highlighted on the page are what Ctrl+C means — the browser's own copy, untouched
      const sel = window.getSelection()
      if (sel && !sel.isCollapsed && sel.toString().trim()) return
      onCopyRef.current(e)
    }
    window.addEventListener('copy', onCopy)
    return () => window.removeEventListener('copy', onCopy)
  }, [viewOnly])
  const addImagesRef = useRef(addImages)
  addImagesRef.current = addImages
  useEffect(() => {
    if (viewOnly) return
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      const onBoard = !t || t === document.body || !!viewportRef.current?.contains(t)
      if (!onBoard || !e.clipboardData) return
      // CARDS COPIED FROM A BOARD (24 Nov 2026) come first: they are ours, and they say so
      const raw = e.clipboardData.getData(COPY_MIME)
      const copied = readCopied(raw)
      if (copied) { e.preventDefault(); pasteCopiedRef.current(copied, raw); return }
      // A COPIED PICTURE (13 Nov 2026): a screenshot, or "Copy image" from a web page or a chat, lands on the board
      // as a picture, the same way a dropped file does
      const pictures = Array.from(e.clipboardData.items ?? []).filter(i => i.kind === 'file' && i.type.startsWith('image/'))
        .map(i => i.getAsFile()).filter((x): x is File => !!x)
      if (pictures.length) {
        e.preventDefault()
        mockupTargetRef.current = null
        void addImagesRef.current(pictures)
        return
      }
      const table = tableFromClipboard(e.clipboardData.getData('text/html'), e.clipboardData.getData('text/plain'))
      if (table) {
        e.preventDefault()
        addCardRef.current({ kind: 'table', rows: table.rows, header: table.header, w: pastedTableWidth(table) })
        toast.success(`Table pasted — ${table.rows.length} rows`)
        return
      }
      // A LINK ON ITS OWN (Renee, 25 Nov 2026): pasted straight on the board it used to do nothing at all — the
      // link had to be typed into the Link box. It goes the same one way in as that box (addFromLink).
      const link = linkFromClipboard(e.clipboardData.getData('text/plain'))
      if (!link) return
      e.preventDefault()
      addFromLinkRef.current(link)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [viewOnly])

  const selectedCard = cards.find(c => c.id === selected) ?? null
  // MILANOTE'S COLUMNS (20 Oct 2026, docs/MILANOTE_MERGE.md): a card inside a column is drawn by the column, in the
  // column's order, never loose on the canvas
  const columnIds = useMemo(() => new Set(visible.filter(c => c.kind === 'column').map(c => c.id)), [visible])
  const ordered = useMemo(() => [...visible].filter(c => !(c.col && columnIds.has(c.col))).sort((a, b) => a.z - b.z), [visible, columnIds])
  const inColumn = useCallback((columnId: string) => cards
    .filter(c => c.col === columnId)
    .sort((a, b) => (a.ord ?? 0) - (b.ord ?? 0) || a.y - b.y), [cards])

  // THE SELECTED CARD SITS ABOVE ITS NEIGHBOURS, so its toolbar and handles
  // are never drawn behind the card next to it. Written to the DOM by hand:
  // a drag writes zIndex straight to the element and clears it on pointerup,
  // and React never re-applies an inline style it thinks is unchanged.
  // the serif and handwritten typefaces a card can pick (26 Oct 2026) — loaded once, only where a board is
  useEffect(() => {
    if (document.querySelector('link[data-canvas-fonts]')) return
    const l = document.createElement('link')
    l.rel = 'stylesheet'; l.href = CANVAS_FONTS_HREF; l.setAttribute('data-canvas-fonts', '')
    document.head.appendChild(l)
  }, [])
  useLayoutEffect(() => {
    const root = viewportRef.current
    if (!root) return
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-cid]'))) {
      el.style.zIndex = el.getAttribute('data-cid') === selected ? '5000' : ''
    }
    keepToolbarInView()
  })

  /* ── the card's own tools, by kind ──
   * Words first (what this card IS — so a post and a link are never
   * confused), then what changes its look (colour, text size), then what
   * changes its words, then copy / connect / delete. 44px targets on touch
   * come from the Button base; the swatches carry their own. */
  const tb = 'h-8 gap-1.5 px-2 text-secondary-13'
  const cardToolbar = (card: CanvasCard) => {
    const size = textSizeOf(card)
    // a board tile's name is its words (the owner, 14 Sep 2026: "allow the
    // board to have toolbar too like size texts etc")
    const hasText = hasTextStyle(card.kind)
    // a board's name sits in the middle unless told otherwise
    const baseAlign = defaultAlignOf(card.kind)
    return (
      <>
        <span className="px-1.5 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">{KIND_WORD[card.kind]}</span>
        {/* THE TYPEFACE (the owner, 26 Oct 2026) — notes, headings, to-dos, board names, columns, documents */}
        {hasFontChoice(card.kind) && (
          <>
            <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
            <select aria-label="Font" title="Font" value={fontOf(card) ?? ''}
              onChange={e => { const f = e.target.value as CanvasFont | ''; const next = { ...card, font: f || undefined }; upsertLocal(next); persist([next]) }}
              className="h-8 rounded-md border border-border bg-popover px-1.5 text-secondary-13 text-foreground [@media(pointer:coarse)]:h-11"
              style={{ fontFamily: fontOf(card) ? FONT_STACK[fontOf(card)!] : undefined }}>
              <option value="">Default font</option>
              {CANVAS_FONTS.map(f => <option key={f} value={f} style={{ fontFamily: FONT_STACK[f] }}>{FONT_LABEL[f]}</option>)}
            </select>
          </>
        )}
        {(card.kind === 'note' || card.kind === 'todo') && (
          <>
            <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
            <div role="group" aria-label="Colour" className="flex items-center gap-1">
              {CANVAS_NOTE_COLORS.map(c => (
                <button key={c} type="button" aria-label={`Colour ${c}`} title={c[0].toUpperCase() + c.slice(1)}
                  aria-pressed={(card.color ?? 'paper') === c}
                  onClick={() => { const next = { ...card, color: c }; upsertLocal(next); persist([next]) }}
                  className={`flex h-7 w-7 items-center justify-center rounded-full border [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11 ${NOTE_COLORS[c].split(' ').slice(0, 1).join(' ')} ${
                    (card.color ?? 'paper') === c ? 'border-accent-blue ring-2 ring-accent-blue/30' : 'border-border'
                  }`} />
              ))}
            </div>
          </>
        )}
        {hasTextSize(card.kind) && (
          <>
            <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
            <div role="group" aria-label="Text size" className="flex items-center">
              <Button size="sm" variant="ghost" className="h-8 w-8 p-0 font-semibold" aria-label="Smaller text" title="Smaller text"
                disabled={size === 'sm'} onClick={() => setTextSize(card, stepTextSize(size, -1))}>A−</Button>
              <span className="min-w-[4.5rem] text-center text-secondary-13" aria-live="polite">{TEXT_SIZE_LABEL[size]}</span>
              <Button size="sm" variant="ghost" className="h-8 w-8 p-0 font-semibold" aria-label="Bigger text" title="Bigger text"
                disabled={size === 'xl'} onClick={() => setTextSize(card, stepTextSize(size, 1))}>A+</Button>
            </div>
          </>
        )}
        {hasText && (
          <>
            <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
            {/* the words' own colour — separate from the box (13 Sep 2026) */}
            <div role="group" aria-label="Text colour" className="flex items-center gap-1">
              <span className="px-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Text</span>
              {CANVAS_TEXT_COLORS.map(c => (
                <button key={c} type="button" aria-label={`Text colour ${c}`} title={`Text ${c}`}
                  aria-pressed={textColorOf(card) === c}
                  onClick={() => { const next = { ...card, text_color: textColorOf(card) === c ? undefined : c }; upsertLocal(next); persist([next]) }}
                  className={`flex h-7 w-7 items-center justify-center rounded-full border [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11 ${
                    textColorOf(card) === c ? 'border-accent-blue ring-2 ring-accent-blue/30' : 'border-border'
                  }`}>
                  <span aria-hidden className={`h-3.5 w-3.5 rounded-full border border-border ${TEXT_COLOR_SWATCH[c]}`} />
                </button>
              ))}
            </div>
            <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
            {/* where the words sit — left, middle, right (13 Sep 2026) */}
            <div role="group" aria-label="Align" className="flex items-center gap-0.5">
              {CANVAS_TEXT_ALIGNS.map(al => {
                const Icon = al === 'left' ? AlignLeft : al === 'center' ? AlignCenter : AlignRight
                const on = textAlignOf(card) === al
                return (
                  <button key={al} type="button" aria-label={`Align ${al === 'center' ? 'middle' : al}`} title={`Align ${al === 'center' ? 'middle' : al}`}
                    aria-pressed={on}
                    onClick={() => { if (on) return; const next = { ...card, align: al === baseAlign ? undefined : al }; upsertLocal(next); persist([next]) }}
                    className={`flex h-7 w-7 items-center justify-center rounded-md [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11 ${
                      on ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground'
                    }`}>
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                )
              })}
            </div>
            {/* BOLD (the owner, 15 Sep 2026: "add a Bold text feature on the board") */}
            <button type="button" aria-label="Bold" title="Bold — the highlighted words; with nothing highlighted, a switch: on, what you type is bold; off, plain again"
              aria-pressed={(() => { const el = document.activeElement; return (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) ? inBoldRun(el.value, el.selectionStart ?? 0) : textBoldOf(card) })()}
              // keep the note's box focused, so the highlight is still there on the press
              onMouseDown={e => e.preventDefault()}
              onClick={() => {
                // HIGHLIGHTED WORDS FIRST (15 Sep 2026): with words highlighted in
                // the note's box, only those go bold; otherwise the whole card
                const el = document.activeElement
                if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
                  // in a box: bold the highlight, or — with none — the switch
                  // (15 Sep 2026: "when Bold is live at the top we type bold;
                  // once we unclick, it's unbold")
                  applyBold(el)
                  return
                }
                // THE HIGHLIGHT ON THE SHOWN CARD (the owner, 15 Sep 2026: "not the
                // whole card — it's just the text"): the words highlighted on the
                // note, a task or a heading as shown, found in the card's text
                const sel = typeof window !== 'undefined' ? window.getSelection() : null
                const picked = sel && !sel.isCollapsed ? sel.toString() : ''
                if (picked.trim()) {
                  if (card.kind === 'todo') {
                    const items = card.items ?? []
                    const hit = items.find(t => boldWordsIn(t.text, picked) !== null)
                    if (hit) {
                      const next = { ...card, items: items.map(t => t.id === hit.id ? { ...t, text: boldWordsIn(t.text, picked) ?? t.text } : t) }
                      upsertLocal(next); persist([next]); sel?.removeAllRanges(); return
                    }
                  } else {
                    const text = boldWordsIn(String(card.text ?? ''), picked)
                    if (text !== null) { const next = { ...card, text }; upsertLocal(next); persist([next]); sel?.removeAllRanges(); return }
                  }
                }
                toast.message('Highlight the words to make bold, then press Bold')
              }}
              className={`ml-0.5 flex h-7 w-7 items-center justify-center rounded-md [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11 ${
                textBoldOf(card) ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground'
              }`}>
              <Bold className="h-3.5 w-3.5" />
            </button>
            {/* DOT POINTS AND HIGHLIGHT (Manal, 20 Oct 2026: "she wants it to be highlighted and make it dot points") —
                the lines or words picked in the note's box; with the note not open, Dot points does the whole note */}
            {card.kind === 'note' && (
              <>
                <button type="button" aria-label="Dot points" title="Dot points — the highlighted lines, or the whole note"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => {
                    const el = document.activeElement
                    if (el instanceof HTMLTextAreaElement && el.closest(`[data-cid="${card.id}"]`)) {
                      const r = toggleBullets(el.value, el.selectionStart ?? 0, el.selectionEnd ?? 0)
                      el.value = r.text; el.setSelectionRange(r.start, r.end); el.dispatchEvent(new Event('input', { bubbles: true }))
                      return
                    }
                    const text = String(card.text ?? '')
                    const r = toggleBullets(text, 0, text.length)
                    const next = { ...card, text: r.text }; upsertLocal(next); persist([next])
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11">
                  <List className="h-3.5 w-3.5" />
                </button>
                <button type="button" aria-label="Highlight" title="Highlight — the words picked in the note (Edit text, then select them)"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => {
                    const el = document.activeElement
                    if (el instanceof HTMLTextAreaElement && el.closest(`[data-cid="${card.id}"]`) && el.selectionStart !== el.selectionEnd) {
                      const r = toggleHighlight(el.value, el.selectionStart ?? 0, el.selectionEnd ?? 0)
                      el.value = r.text; el.setSelectionRange(r.start, r.end); el.dispatchEvent(new Event('input', { bubbles: true }))
                      return
                    }
                    // the words picked on the note as shown
                    const sel = typeof window !== 'undefined' ? window.getSelection() : null
                    const picked = sel && !sel.isCollapsed ? sel.toString().trim() : ''
                    const text = String(card.text ?? '')
                    const at = picked ? text.indexOf(picked) : -1
                    if (at >= 0) {
                      const r = toggleHighlight(text, at, at + picked.length)
                      const next = { ...card, text: r.text }; upsertLocal(next); persist([next]); sel?.removeAllRanges(); return
                    }
                    toast.message('Select the words to highlight, then press Highlight')
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11">
                  <Highlighter className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
            {/* a to-do names itself on this bar; a board renames in its dialog */}
            {card.kind !== 'todo' && card.kind !== 'board' && (
              <Button size="sm" variant="ghost" className={tb} onClick={() => editCard(card)}>
                <Pencil className="h-3.5 w-3.5" /> Edit text
              </Button>
            )}
          </>
        )}
        {cardLinkOf(card) && (
          <>
            <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
            <Button size="sm" variant="ghost" className={tb} title={cardLinkOf(card)}
              onClick={() => window.open(cardLinkOf(card)!, '_blank', 'noopener,noreferrer')}>
              <ExternalLink className="h-3.5 w-3.5" /> Open link
            </Button>
          </>
        )}
        {card.kind === 'mockup' && (
          <>
            <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
            <Button size="sm" variant="ghost" className={tb}
              onClick={() => { mockupTargetRef.current = card.id; fileRef.current?.click() }}>
              <ImagePlus className="h-3.5 w-3.5" />
              {card.platform === 'ig_carousel'
                ? (card.url ? 'Add slides' : 'Add images')
                : (card.url ? 'Swap image' : 'Add image')}
            </Button>
            {/* A DRIVE FILE ON THE POST (the owner, 22 Sep 2026): the file stays
                in Drive and the card shows it from there — read only, trap 13 */}
            <Button size="sm" variant="ghost" className={tb} title={driveFilesWords(card.drive_files) ?? 'Pick a picture or a clip from Google Drive'}
              onClick={() => setDrivePick(card.id)}>
              <HardDrive className="h-3.5 w-3.5" /> {driveButtonWords(card)}
            </Button>
            {!!card.drive_files?.length && (
              <Button size="sm" variant="ghost" className={tb} onClick={() => removeDriveFiles(card)}
                title="Take the Drive file off the post — the file itself stays in Drive">
                <X className="h-3.5 w-3.5" /> {card.drive_files.length > 1 ? 'Remove Drive files' : 'Remove Drive file'}
              </Button>
            )}
            {/* the real post, in this frame: paste its link */}
            <input
              key={card.id}
              defaultValue={card.link_url ?? ''}
              placeholder="Paste the post's link, or a Drive file's…"
              aria-label="Paste a post link, or a Google Drive file link, into this mock-up"
              className="h-8 w-44 rounded-inner border border-border bg-surface px-2 font-mono text-[12px] outline-none placeholder:text-muted-foreground focus:border-accent-blue/50 [@media(pointer:coarse)]:h-11"
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  const v = (e.target as HTMLInputElement).value.trim()
                  if (v.startsWith('https://')) { attachLinkToMockup(card, v); (e.target as HTMLInputElement).blur() }
                  else toast.error('Links must start with https://')
                }
                if (e.key === 'Escape') (e.target as HTMLInputElement).blur()
              }}
            />
            <Button size="sm" variant="ghost" className={tb} onClick={() => editCard(card)}>
              <Pencil className="h-3.5 w-3.5" /> Caption
            </Button>
          </>
        )}
        {card.kind === 'column' && (
          <>
            <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
            {/* MILANOTE'S COLUMN TOOLS (20 Oct 2026): its colour, its name, folded down to its title */}
            <div role="group" aria-label="Column colour" className="flex items-center gap-1">
              {COLUMN_COLOURS.map(c => (
                <button key={c.name} type="button" aria-label={`Colour ${c.name}`} title={c.name}
                  aria-pressed={(card.hex ?? undefined) === c.hex}
                  onClick={() => { const { hex: _hex, ...rest } = card; void _hex; const next = c.hex ? { ...rest, hex: c.hex } : rest; upsertLocal(next); persist([next]) }}
                  className={`flex h-7 w-7 items-center justify-center rounded-full border [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11 ${
                    (card.hex ?? undefined) === c.hex ? 'border-accent-blue ring-2 ring-accent-blue/30' : 'border-border'
                  }`}
                  style={c.hex ? { backgroundColor: c.hex } : { backgroundColor: '#ffffff' }}>
                  {!c.hex && <X className="h-3 w-3 text-muted-foreground" aria-hidden />}
                </button>
              ))}
            </div>
            <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
            <input
              key={card.id + (card.name ?? '')}
              defaultValue={card.name ?? ''}
              placeholder="Name this column…"
              aria-label="Name of the column"
              className="h-8 w-40 rounded-inner border border-border bg-surface px-2 text-[13px] outline-none placeholder:text-muted-foreground focus:border-accent-blue/50 [@media(pointer:coarse)]:h-11"
              onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur() }}
              onBlur={e => {
                const name = e.target.value.trim().slice(0, 300)
                if (name === (card.name ?? '')) return
                const next = { ...card, name }
                upsertLocal(next); persist([next])
              }}
            />
            <Button size="sm" variant="ghost" className={tb}
              title={card.collapsed ? 'Show the cards in this column' : 'Fold the column down to its title'}
              onClick={() => { const { collapsed: _c, ...rest } = card; void _c; const next = card.collapsed ? rest : { ...rest, collapsed: true }; upsertLocal(next); persist([next]) }}>
              {card.collapsed ? 'Unfold' : 'Fold'}
            </Button>
          </>
        )}
        {card.kind === 'todo' && (
          <>
            <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
            {/* the list's own name — a to-do had no toolbar of its own (the
                owner, 13 Sep 2026: "todo doesn't have the toolbar") */}
            <input
              key={card.id}
              defaultValue={card.name ?? ''}
              placeholder="Name this list…"
              aria-label="Name of the to-do list"
              className="h-8 w-40 rounded-inner border border-border bg-surface px-2 text-[13px] outline-none placeholder:text-muted-foreground focus:border-accent-blue/50 [@media(pointer:coarse)]:h-11"
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur()
              }}
              onBlur={e => {
                const name = e.target.value.trim().slice(0, 80)
                if (name === (card.name ?? '')) return
                const next = { ...card, name }
                upsertLocal(next); persist([next])
              }}
            />
          </>
        )}
        {card.kind === 'board' && (
          <>
            <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
            <Button size="sm" variant="ghost" className={tb} onClick={() => openBoard(card.id)}>
              <FolderOpen className="h-3.5 w-3.5" /> Open
            </Button>
            <Button size="sm" variant="ghost" className={tb} onClick={() => setBoardDialog({ card })}>
              <Pencil className="h-3.5 w-3.5" /> Rename
            </Button>
          </>
        )}
        {card.kind === 'link' && card.url && (
          <>
            <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
            <Button size="sm" variant="ghost" className={tb} asChild>
              <a href={card.url} target="_blank" rel="noreferrer noopener">
                <ExternalLink className="h-3.5 w-3.5" /> Open
              </a>
            </Button>
            {/* a link that is a post can wear a post's frame instead */}
            {mockupPlatformFor(card.url) && (
              <Button size="sm" variant="ghost" className={tb} onClick={() => showLinkAsPost(card)}>
                <Smartphone className="h-3.5 w-3.5" /> Show as a post
              </Button>
            )}
          </>
        )}
        <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
        <Button size="sm" variant="ghost" className={tb} onClick={copyPicked} title={`Copy, to paste on this board or another (${MAC ? '⌘C' : 'Ctrl+C'})`}>
          <ClipboardCopy className="h-3.5 w-3.5" /> Copy
        </Button>
        {card.kind !== 'board' && (
          <Button size="sm" variant="ghost" className={tb} onClick={() => duplicateCard(card)} title="Duplicate (Ctrl+D)">
            <Copy className="h-3.5 w-3.5" /> Duplicate
          </Button>
        )}
        <Button size="sm" variant="ghost" className={tb} title="Draw a line from this card to another" onClick={() => { setConnectFrom(card.id); setSelected(null) }}>
          <MoveUpRight className="h-3.5 w-3.5" /> Line to…
        </Button>
        <Button size="sm" variant="ghost" className={`${tb} text-accent-red hover:text-accent-red`} onClick={() => removeCard(card)} aria-label="Delete" title="Delete">
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </>
    )
  }

  /** "Shoot brief / Concepts / Day two" — every step a 44px button back up. */
  const crumbs = board !== null && (
    <nav ref={crumbsRef} aria-label="Where you are" className="flex min-h-11 flex-wrap items-center gap-0.5 px-1 pb-2">
      {trail.map((c, i) => {
        const last = i === trail.length - 1
        return (
          <span key={c.id ?? 'root'} className="flex items-center gap-0.5">
            {i > 0 && <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />}
            {last ? (
              <span aria-current="page" className="inline-flex h-11 items-center gap-1.5 px-2 text-body-15 font-semibold">
                <FolderOpen className="h-4 w-4" /> {c.id ? c.name : (rootName || c.name)}
              </span>
            ) : (
              <button type="button" data-crumb={c.id ?? ''} title="Open — or drop cards here to move them to this board" onClick={() => openBoard(c.id)}
                className="inline-flex h-11 items-center rounded-full px-3 text-body-15 text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground">
                {c.id ? c.name : (rootName || c.name)}
              </button>
            )}
          </span>
        )
      })}
    </nav>
  )

  /** one line on the board: drawn in the line layer, or above the cards when it is the selected one */
  const drawArrow = (saved: CanvasCard) => {
              // while a handle is dragged the line draws from the drag; otherwise exactly as saved
              const arrow = saved
              const fromCard = arrow.from ? cards.find(c => c.id === arrow.from) : undefined
              const toCard = arrow.to ? cards.find(c => c.id === arrow.to) : undefined
              const ln = arrow.line
              // an end joined to a card sits at its centre; Milanote's free ends sit at their points
              const a = fromCard ? centreOf(fromCard) : ln?.fx !== undefined && ln?.fy !== undefined ? { cx: ln.fx, cy: ln.fy } : null
              const b = toCard ? centreOf(toCard) : ln?.tx !== undefined && ln?.ty !== undefined ? { cx: ln.tx, cy: ln.ty } : null
              if (!a || !b) return null
              const isSel = selected === arrow.id
              // a curve through Milanote's handle, or straight
              const d = ln?.cx !== undefined && ln?.cy !== undefined
                ? `M${a.cx},${a.cy} Q${ln.cx},${ln.cy} ${b.cx},${b.cy}`
                : `M${a.cx},${a.cy} L${b.cx},${b.cy}`
              // our own arrows always point; Milanote's say which ends do
              const endArrow = ln ? ln.end === 'arrow' : true
              const startArrow = ln?.start === 'arrow'
              const marker = isSel ? 'url(#brief-arrowhead-sel)' : 'url(#brief-arrowhead)'
              const mid = ln?.cx !== undefined && ln?.cy !== undefined
                ? { x: (a.cx + 2 * ln.cx + b.cx) / 4, y: (a.cy + 2 * ln.cy + b.cy) / 4 }
                : { x: (a.cx + b.cx) / 2, y: (a.cy + b.cy) / 2 }
              return (
                <g key={arrow.id} data-arrow={arrow.id}>
                  {/* wide invisible hit line so the arrow is clickable */}
                  {/* data-card: the canvas pans on any press NOT on an item — without it, pressing the line panned the
                      board instead of moving the line (tested 6 Nov 2026) */}
                  <path d={d} fill="none" data-card=""
                    stroke="transparent" strokeWidth={16}
                    style={{ pointerEvents: viewOnly ? 'none' : 'stroke', cursor: 'move', touchAction: 'none' }}
                    onPointerDown={!viewOnly ? (e => startLineDrag(e, saved, 'body')) : undefined}
                    onClick={e => { e.stopPropagation(); setSelected(arrow.id) }}>
                    {isSel && <title>Drag to move the line</title>}
                  </path>
                  <path d={d} fill="none"
                    className={isSel ? 'stroke-accent-blue' : arrow.hex ? '' : ln ? 'stroke-foreground' : 'stroke-muted-foreground'}
                    stroke={!isSel && arrow.hex ? arrow.hex : undefined}
                    strokeWidth={isSel ? 1.75 : ln?.weight ? Math.max(1, ln.weight / 2) : 1.25}
                    strokeDasharray={ln?.dashed ? '6 5' : undefined}
                    strokeLinecap="round"
                    markerEnd={endArrow ? marker : undefined}
                    markerStart={startArrow ? marker : undefined}
                    style={{ pointerEvents: 'none' }} />
                  {isSel && !viewOnly && (() => {
                    const m = lineMiddle({ x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, ln)
                    const knob = (h: 'start' | 'end' | 'mid', x: number, y: number) => (
                      <circle key={h} cx={x} cy={y} r={h === 'mid' ? 6 : 7} data-line-handle={h} data-card=""
                        className={h === 'mid' ? 'fill-background stroke-accent-blue' : 'fill-accent-blue stroke-background'} strokeWidth={2}
                        style={{ pointerEvents: 'all', cursor: h === 'mid' ? 'grab' : 'move', touchAction: 'none' }}
                        onPointerDown={e => startLineDrag(e, saved, h)}
                        onDoubleClick={h === 'mid' ? (e => { e.stopPropagation(); if (saved.line?.cx !== undefined) saveLine({ ...saved, line: straightenLine(saved.line) }) }) : undefined}>
                        <title>{h === 'mid' ? 'Drag to curve · double-click to straighten' : h === 'start' ? 'Drag the start' : 'Drag the end'}</title>
                      </circle>
                    )
                    return <>{knob('start', a.cx, a.cy)}{knob('end', b.cx, b.cy)}{knob('mid', m.x, m.y)}</>
                  })()}
                  {ln?.label && (
                    <text x={mid.x} y={mid.y} textAnchor="middle" dominantBaseline="middle"
                      className="fill-foreground text-[13px]" stroke="var(--background, #fff)" strokeWidth={4} paintOrder="stroke"
                      style={{ pointerEvents: 'none' }}>{ln.label}</text>
                  )}
                </g>
              )
}

  const view = (
    // Expanded, the board covers the whole window. The cover MUST be opaque:
    // the restyle once gave it the canvas's 4% tint, and the sidebar, header
    // and the rest of the shoot page showed straight through it. And it
    // sits ABOVE the page's own fixed controls — the dashboard header
    // (z-20) and the portal's theme pill (z-50) — so neither floats over
    // the board's buttons; `tests/board-cover-z.test.ts` pins the order.
    <div data-board-cover={fullscreen ? '' : undefined}
      className={fullscreen ? 'fixed inset-0 z-[60] flex flex-col bg-background text-foreground' : 'relative'}>
      {fullscreen && (
        <div className="flex items-center gap-3 border-b border-border bg-background px-4 py-2">
          <span className="text-body-15 font-semibold">Board</span>
          <span className="font-mono text-[12px] uppercase tracking-wider text-muted-foreground">Esc to go back</span>
          <Button size="sm" variant="ghost" aria-label="Back to the page"
            className="ml-auto h-11 gap-2 rounded-full px-4 text-[13px] font-semibold"
            onClick={() => setFullscreen(false)}>
            <Minimize2 className="h-4 w-4" /> Back to the page
          </Button>
        </div>
      )}

      {crumbs}

      {fullscreen && commentsCtx?.panel && (
        <div data-fullscreen-comments className="absolute inset-y-0 right-0 z-10 w-[340px] max-w-full overflow-y-auto border-l border-border bg-background p-3 pt-[69px]">
          {commentsCtx.panel}
        </div>
      )}

      <div
        ref={viewportRef}
        className={`relative overflow-hidden rounded-card border border-border bg-foreground/[0.04] ${
          fullscreen ? 'flex-1 rounded-none border-0' : coarse ? 'h-[70vh]' : 'h-[60vh] min-h-[420px]'
        }`}
        style={{
          touchAction: 'none',
          overscrollBehavior: 'contain',
        }}
        // THE BROWSER MUST NOT SCROLL THIS BOX (Karly, 16 Sep 2026: "the text is
        // disappearing and the toolbar disappears when I click into the notes
        // to edit"): an overflow-hidden box still scrolls when a text box in
        // it gains focus or its caret leaves the visible part, and the camera
        // — a transform — knows nothing of it, so the whole board and its
        // toolbar slid out of sight. Any scroll the browser sneaks in is put
        // straight back.
        onScroll={e => { e.currentTarget.scrollTop = 0; e.currentTarget.scrollLeft = 0 }}
        onDragEnter={e => { if (!viewOnly && dragHasFiles(e)) { e.preventDefault(); setDropping(true) } }}
        onDragOver={e => { if (!viewOnly && dragHasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (!dropping) setDropping(true) } }}
        onDragLeave={e => { if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false) }}
        onDrop={e => {
          if (viewOnly || !dragHasFiles(e)) return
          e.preventDefault(); setDropping(false)
          const pictures = Array.from(e.dataTransfer.files).filter(file => file.type.startsWith('image/'))
          if (pictures.length === 0) { toast.error('Drop pictures — other files are not put on the board'); return }
          mockupTargetRef.current = null
          void addImages(pictures)
        }}
        // a click on bare canvas puts the player back to a still, so the board
        // never carries a running video somebody has walked away from
        // A DRAG ON THE BOARD IS NEVER THE BROWSER'S OWN DRAG (the owner, 25 Nov 2026: "when I'm dragging around the
        // canvas why does the main toolbar get highlighted" and "I can't drag the canvas, like it's stuck"). One
        // cause, two faces: a press on the board that was then dragged was also the start of the browser's word
        // selection, so the pointer crossing the toolbar painted its labels blue; and with words selected, the NEXT
        // press-and-drag was taken by the browser as dragging those words — it cancelled the pointer after the first
        // few pixels, and the board (or the card) stopped following. So: the browser's own drag never starts in
        // here, and while a button is down on the board nothing is selected — except in a box being typed in, where
        // dragging across the words is how they are selected.
        onDragStart={e => { if (!(e.target as HTMLElement).closest?.('input, textarea, [contenteditable="true"]')) e.preventDefault() }}
        onPointerDownCapture={e => {
          const typing = !!(e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable="true"]')
          if (!typing) {
            // words left selected by an earlier drag are let go, unless they are in a box somebody is typing in
            const sel = window.getSelection()
            const inBox = !!(sel?.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode as Element : sel.anchorNode.parentElement)?.closest?.('input, textarea, [contenteditable="true"]'))
            if (sel && !sel.isCollapsed && !inBox) sel.removeAllRanges()
            if (!noSelectRef.current) {
              const prev = document.body.style.userSelect
              noSelectRef.current = true
              document.body.style.userSelect = 'none'
              const done = () => {
                noSelectRef.current = false
                document.body.style.userSelect = prev
                window.removeEventListener('pointerup', done, true)
                window.removeEventListener('pointercancel', done, true)
                window.removeEventListener('blur', done)
              }
              window.addEventListener('pointerup', done, true)
              window.addEventListener('pointercancel', done, true)
              window.addEventListener('blur', done)
            }
          }
          const onItem = !!(e.target as HTMLElement).closest?.('[data-card], button, input, textarea, a')
          panRef.current = e.button === 1 || (!onItem && !e.shiftKey && !e.metaKey)
        }}
        onPointerDown={e => {
          if (!viewOnly && e.button === 0 && (e.shiftKey || e.metaKey) && (e.target === viewportRef.current || e.target === worldRef.current)) {
            startMarquee(e)
            return
          }
          if (e.target === viewportRef.current || e.target === worldRef.current) {
            // a table being typed in is done with a click on the board (its cells keep what was typed as they close);
            // a note's words close by their own blur, which saves them
            if (editing && cards.find(c => c.id === editing)?.kind === 'table') { setEditing(null); interactingRef.current = false }
            setSelected(null)
            setPlaying(null)
            setSound(null)
          }
        }}
        onDoubleClick={e => {
          if (viewOnly) return
          // ONLY ON THE BARE BOARD (the owner, 13 Nov 2026: "when I press minimise multiple times randomly this tool
          // will pop up … same with plus"): two quick presses of a zoom button are a double-click too, and it bubbled
          // up here and made an empty yellow note under the button, with its toolbar open
          if ((e.target as HTMLElement).closest('[data-card], [data-canvas-zoom], [data-card-toolbar], button, input, textarea, select, a')) return
          const rect = viewportRef.current!.getBoundingClientRect()
          const cam = camRef.current
          const x = Math.round((e.clientX - rect.left - cam.x) / cam.s)
          const y = Math.round((e.clientY - rect.top - cam.y) / cam.s)
          const card: CanvasCard = {
            id: mint(), kind: 'note', x, y, w: 208,
            z: Math.max(0, ...cards.map(c => c.z)) + 1, text: '', color: 'yellow',
            ...(board ? { parent: board } : {}),
          }
          upsertLocal(card); persist([card]); setSelected(card.id); setEditing(card.id)
        }}
      >
        {dropping && (
          <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-card border-2 border-dashed border-foreground/40 bg-background/70" role="status">
            <span className="rounded-full bg-foreground px-4 py-2 text-[13px] font-semibold text-background">Drop the pictures here — each one becomes a card</span>
          </div>
        )}
        {picked.size > 1 && !marquee && (
          <div data-group-toolbar role="toolbar" aria-label={`${picked.size} cards picked`}
            className="pointer-events-auto absolute bottom-16 left-1/2 z-[6000] flex w-max max-w-[min(94%,760px)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-inner border border-border bg-surface p-1.5 shadow-lg"
            style={{ fontFamily: FONT_STACK.sans }}
            onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
            <span className="px-2 text-[13px] font-semibold text-foreground">{picked.size} cards picked</span>
            <span className="hidden px-1 text-[12px] text-muted-foreground sm:inline">drag one to move them all</span>
            {(() => {
              const offers = groupOffers(pickedCards)
              const sep = <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
              return (
                <>
                  {offers.font && (
                    <>
                      {sep}
                      <select aria-label="Font for the picked cards" title="Font" value="" onChange={e => { applyGroup(groupFont(pickedCards, (e.target.value === 'default' ? '' : e.target.value) as CanvasFont | '')); e.target.value = '' }}
                        className="h-8 rounded-md border border-border bg-popover px-1.5 text-secondary-13 text-foreground [@media(pointer:coarse)]:h-11">
                        <option value="" disabled>Font</option>
                        <option value="default">Default font</option>
                        {CANVAS_FONTS.map(f => <option key={f} value={f} style={{ fontFamily: FONT_STACK[f] }}>{FONT_LABEL[f]}</option>)}
                      </select>
                    </>
                  )}
                  {offers.colour && (
                    <>
                      {sep}
                      <div role="group" aria-label="Colour for the picked cards" className="flex items-center gap-1">
                        {CANVAS_NOTE_COLORS.map(c => (
                          <button key={c} type="button" aria-label={`Colour ${c}`} title={c[0].toUpperCase() + c.slice(1)}
                            onClick={() => applyGroup(groupColour(pickedCards, c))}
                            className={`flex h-7 w-7 items-center justify-center rounded-full border border-border [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11 ${NOTE_COLORS[c].split(' ').slice(0, 1).join(' ')}`} />
                        ))}
                      </div>
                    </>
                  )}
                  {offers.text && (
                    <>
                      {sep}
                      <div role="group" aria-label="Text size for the picked cards" className="flex items-center">
                        <Button size="sm" variant="ghost" className="h-8 w-8 p-0 font-semibold" aria-label="Smaller text" title="Smaller text" onClick={() => applyGroup(groupTextSize(pickedCards, -1))}>A−</Button>
                        <Button size="sm" variant="ghost" className="h-8 w-8 p-0 font-semibold" aria-label="Bigger text" title="Bigger text" onClick={() => applyGroup(groupTextSize(pickedCards, 1))}>A+</Button>
                      </div>
                      {sep}
                      <div role="group" aria-label="Text colour for the picked cards" className="flex items-center gap-1">
                        <span className="px-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Text</span>
                        {CANVAS_TEXT_COLORS.map(c => (
                          <button key={c} type="button" aria-label={`Text colour ${c}`} title={`Text ${c}`} onClick={() => applyGroup(groupTextColour(pickedCards, c))}
                            className="flex h-7 w-7 items-center justify-center rounded-full border border-border [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11">
                            <span aria-hidden className={`h-3.5 w-3.5 rounded-full border border-border ${TEXT_COLOR_SWATCH[c]}`} />
                          </button>
                        ))}
                      </div>
                      {sep}
                      <div role="group" aria-label="Align the picked cards' words" className="flex items-center gap-0.5">
                        {CANVAS_TEXT_ALIGNS.map(al => {
                          const Icon = al === 'left' ? AlignLeft : al === 'center' ? AlignCenter : AlignRight
                          return (
                            <button key={al} type="button" aria-label={`Align ${al === 'center' ? 'middle' : al}`} title={`Align ${al === 'center' ? 'middle' : al}`} onClick={() => applyGroup(groupAlign(pickedCards, al))}
                              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11">
                              <Icon className="h-3.5 w-3.5" />
                            </button>
                          )
                        })}
                      </div>
                    </>
                  )}
                  {sep}
                  <div role="group" aria-label="Size of the picked cards" className="flex items-center gap-0.5">
                    <span className="px-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Size</span>
                    <Button size="sm" variant="ghost" className="h-8 w-8 p-0 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11" aria-label="Make the picked cards smaller" title="Smaller" onClick={() => stepGroupSize(-1)}><Minus className="h-4 w-4" /></Button>
                    <Button size="sm" variant="ghost" className="h-8 w-8 p-0 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11" aria-label="Make the picked cards bigger" title="Bigger" onClick={() => stepGroupSize(1)}><Plus className="h-4 w-4" /></Button>
                  </div>
                  {sep}
                  <Button size="sm" variant="ghost" className="h-8 gap-1.5 px-2 text-secondary-13" onClick={copyPicked} title={`Copy, to paste on this board or another (${MAC ? '⌘C' : 'Ctrl+C'})`}>
                    <ClipboardCopy className="h-3.5 w-3.5" /> Copy
                  </Button>
                  <Button size="sm" variant="ghost" className="h-8 gap-1.5 px-2 text-accent-red hover:text-accent-red" onClick={() => removePicked()}>
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </Button>
                  <Button size="sm" variant="ghost" className="h-8 px-2 text-secondary-13" onClick={() => setPicked(new Set())}>Clear</Button>
                </>
              )
            })()}
          </div>
        )}
        {marquee && (
          <div aria-hidden className="pointer-events-none absolute z-[6000] rounded-sm border border-accent-blue bg-accent-blue/10"
            style={{ left: Math.min(marquee.x0, marquee.x1), top: Math.min(marquee.y0, marquee.y1), width: Math.abs(marquee.x1 - marquee.x0), height: Math.abs(marquee.y1 - marquee.y0) }} />
        )}
        <div ref={worldRef} data-board-world className="absolute left-0 top-0" style={{ transformOrigin: '0 0' }}>
          {/* maxWidth must be inline: the preflight's svg{max-width:100%} against this
              0-width parent collapses the svg to 0px, and Chrome skips painting
              zero-width svgs entirely — every arrow drew invisibly until this */}
          <svg className="absolute left-0 top-0" width={1} height={1}
            style={{ overflow: 'visible', maxWidth: 'none' }} aria-hidden>
            <defs>
              {/* open chevron, not a filled triangle — reads finer at any zoom */}
              <marker id="brief-arrowhead" viewBox="0 0 10 10" refX="8" refY="5"
                markerWidth="8" markerHeight="8" orient="auto-start-reverse">
                <path d="M2,1.5 L8.5,5 L2,8.5" fill="none" strokeWidth="1.4"
                  strokeLinecap="round" strokeLinejoin="round"
                  className="stroke-muted-foreground" />
              </marker>
              <marker id="brief-arrowhead-sel" viewBox="0 0 10 10" refX="8" refY="5"
                markerWidth="8" markerHeight="8" orient="auto-start-reverse">
                <path d="M2,1.5 L8.5,5 L2,8.5" fill="none" strokeWidth="1.4"
                  strokeLinecap="round" strokeLinejoin="round" className="stroke-accent-blue" />
              </marker>
            </defs>
            {/* the line being dragged out — driven by raw DOM, no re-renders */}
            <line ref={draftLineRef} x1={0} y1={0} x2={0} y2={0} visibility="hidden"
              className="stroke-accent-blue" strokeWidth={1.5} strokeDasharray="4 3"
              strokeLinecap="round" markerEnd="url(#brief-arrowhead-sel)"
              style={{ pointerEvents: 'none' }} />
            {ordered.filter(c => c.kind === 'arrow' && c.id !== selected).map(drawArrow)}
          </svg>
          {/* THE SELECTED LINE DRAWS ABOVE THE CARDS (the owner, 6 Nov 2026: clicking a line "pops it behind" the
              content) — so it and its handles can always be seen and grabbed */}
          <svg className="absolute left-0 top-0" width={1} height={1}
            style={{ overflow: 'visible', maxWidth: 'none', zIndex: 6000, position: 'absolute', pointerEvents: 'none' }} aria-hidden>
            {ordered.filter(c => c.kind === 'arrow' && c.id === selected).map(drawArrow)}
          </svg>
          {/* THE BOX AROUND THE PICKED CARDS, and the one handle that resizes them all (Renee, 24 Nov 2026) */}
          {groupBox && picked.size > 1 && !viewOnly && !editing && !marquee && (
            <>
              <div ref={groupOutlineRef} aria-hidden data-group-box
                className="pointer-events-none absolute left-0 top-0 rounded-[3px] border border-dashed border-accent-blue/70"
                style={{ transform: `translate(${groupBox.x}px, ${groupBox.y}px)`, width: groupBox.w, height: groupBox.h, zIndex: 5999 }} />
              <div ref={groupHandleRef} data-card="" data-group-resize role="presentation" aria-label="Resize the picked cards together"
                title="Drag to resize the picked cards together"
                className="absolute left-0 top-0 flex h-11 w-11 touch-none cursor-nwse-resize items-center justify-center"
                style={{ transform: `translate(${groupBox.x + groupBox.w - 22}px, ${groupBox.y + groupBox.h - 22}px)`, zIndex: 6001 }}
                onPointerDown={startGroupResize} onPointerMove={moveGroupResize} onPointerUp={endGroupResize} onPointerCancel={endGroupResize}
                onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                <span aria-hidden className="block h-3 w-3 rounded-[2px] border-[1.5px] border-white bg-accent-blue shadow dark:border-background" />
              </div>
            </>
          )}
          {ordered.filter(c => c.kind !== 'arrow').map(card => (
            <div
              key={card.id}
              data-card
              data-cid={card.id}
              data-kind={card.kind}
              tabIndex={0}
              aria-label={card.kind === 'board' ? `Board: ${card.name ?? 'Board'}` : `${card.kind}${card.text ? `: ${card.text.slice(0, 40)}` : ''}`}
              className={`absolute left-0 top-0 outline-none ${fontOf(card) ? FONT_CLASS : ''} ${viewOnly ? '' : 'cursor-grab active:cursor-grabbing'} ${
                picked.has(card.id) ? 'rounded-inner ring-2 ring-accent-blue ring-offset-2 ring-offset-background'
                : selected === card.id ? 'rounded-inner ring-2 ring-accent-blue/25 ring-offset-2 ring-offset-background' : ''
              }`}
              style={{ transform: `translate(${card.x}px, ${card.y}px)`, ...fontVars(card) }}
              onPointerDown={e => viewOnly ? undefined : onCardPointerDown(e, card)}
              onPointerMove={e => onCardPointerMove(e, card)}
              onPointerUp={e => onCardPointerUp(e, card)}
              onClick={e => {
                e.stopPropagation()
                // A LINK OPENS ITS PAGE (Manal, 20 Oct 2026: a pasted link "becomes instagram video … it should take
                // them to the actual link in new tab"): a click on a link card or a post — not on its play button,
                // not after a drag, not mid-edit — opens the real link in a new tab; inside a column, the card pressed
                const childId = columnChildAt(e)
                const pressed = childId ? cards.find(c => c.id === childId) ?? card : card
                const link = cardLinkOf(pressed)
                if (link && connectFrom === null && opensOnClick(e.target as HTMLElement, { dragged: draggedRef.current, editing: editing === pressed.id, viewOnly })) openLinkSoon(link)
                if (viewOnly) {
                  if (card.kind === 'board') openBoard(card.id)
                  // a client's click on a post or a link opens the post itself, not the card's sheet
                  else if (!link) setSheetCard(card)
                  return
                }
                if (connectFrom === '') { setConnectFrom(card.id); return }
                if ((e.shiftKey || e.metaKey || e.ctrlKey) && connectFrom === null) {
                  setPicked(prev => {
                    const next = new Set(prev)
                    // the card selected before this Shift-click joins the pick — never this card itself, which the
                    // press has just selected and the toggle below would at once take back out (live test, 4 Nov 2026)
                    if (selected && selected !== card.id && next.size === 0) next.add(selected)
                    if (next.has(card.id)) next.delete(card.id); else next.add(card.id)
                    return next
                  })
                  return
                }
                if (picked.size && !picked.has(card.id)) setPicked(new Set())
                if (connectFrom && connectFrom !== card.id) {
                  connectCards(connectFrom, card.id)
                  setConnectFrom(null)
                  return
                }
                setSelected(card.id)
              }}
              onDoubleClick={e => {
                e.stopPropagation()
                cancelLinkOpen()
                if (card.kind === 'board') { openBoard(card.id); return }
                if (card.kind === 'boardlink' && card.target) { window.location.assign(`/dashboard/team-boards/${encodeURIComponent(card.target)}`); return }
                // a card inside a column (Milanote's): the one pressed, not the column
                const childId = columnChildAt(e)
                const target = childId ? cards.find(c => c.id === childId) ?? card : card
                // a document opens to read even for a viewer; a note or heading is edited
                if (target.kind === 'document') { interactingRef.current = true; setEditing(target.id); return }
                if (!viewOnly && (target.kind === 'note' || target.kind === 'label' || target.kind === 'mockup' || target.kind === 'table')) {
                  interactingRef.current = true
                  setEditing(target.id)
                }
                // a column, pressed on its own title or well (not on a card inside it): its name opens to type
                if (!viewOnly && !childId && target.kind === 'column') {
                  interactingRef.current = true
                  setEditing(target.id)
                }
              }}
              onFocus={() => setSelected(card.id)}
            >
              <CanvasCardView
                card={card}
                selected={selected === card.id}
                editing={editing === card.id}
                clientName={clientName}
                onCommitText={cardCallbacks(card.id).onCommitText}
                onUpdate={viewOnly ? undefined : cardCallbacks(card.id).onUpdate}
                playing={playing === card.id}
                onPlay={cardCallbacks(card.id).onPlay}
                sound={sound === card.id}
                onSound={cardCallbacks(card.id).onSound}
                insideLabel={card.kind === 'board' ? insideLabel(cards, card.id) : undefined}
                onOpen={card.kind === 'board' ? cardCallbacks(card.id).onOpen
                  : card.kind === 'boardlink' && card.target ? () => window.location.assign(`/dashboard/team-boards/${encodeURIComponent(card.target!)}`)
                  : undefined}
                columnCards={card.kind === 'column' ? inColumn(card.id) : undefined}
                renderChild={card.kind === 'column' ? (child => (
                  <CanvasCardView
                    card={child}
                    selected={selected === child.id}
                    editing={editing === child.id}
                    clientName={clientName}
                    onCommitText={cardCallbacks(child.id).onCommitText}
                    onUpdate={viewOnly ? undefined : cardCallbacks(child.id).onUpdate}
                    playing={playing === child.id}
                    onPlay={cardCallbacks(child.id).onPlay}
                    sound={sound === child.id}
                    onSound={cardCallbacks(child.id).onSound}
                    insideLabel={child.kind === 'board' ? insideLabel(cards, child.id) : undefined}
                    onOpen={child.kind === 'board' ? cardCallbacks(child.id).onOpen : undefined}
                  />
                )) : undefined}
              />
              {selected === card.id && !viewOnly && !editing && card.kind !== 'arrow' && (
                <div
                  className="absolute -bottom-2 h-3.5 w-3.5 -translate-x-1/2 cursor-crosshair rounded-full border-2 border-accent-blue/25 bg-surface shadow"
                  style={{ left: card.w / 2 }}
                  title="Drag onto another card to connect"
                  onPointerDown={e => {
                    e.stopPropagation()
                    interactingRef.current = true
                    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
                    lineDrag.current = { from: card.id }
                    const { cx, cy } = centreOf(card)
                    const line = draftLineRef.current
                    if (line) {
                      line.setAttribute('x1', String(cx)); line.setAttribute('y1', String(cy))
                      line.setAttribute('x2', String(cx)); line.setAttribute('y2', String(cy))
                      line.setAttribute('visibility', 'visible')
                    }
                  }}
                  onPointerMove={e => {
                    if (!lineDrag.current || lineDrag.current.from !== card.id) return
                    const p = toWorld(e.clientX, e.clientY)
                    draftLineRef.current?.setAttribute('x2', String(p.x))
                    draftLineRef.current?.setAttribute('y2', String(p.y))
                  }}
                  onPointerUp={e => {
                    if (!lineDrag.current || lineDrag.current.from !== card.id) return
                    lineDrag.current = null
                    interactingRef.current = false
                    draftLineRef.current?.setAttribute('visibility', 'hidden')
                    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-cid]') as HTMLElement | null
                    const to = hit?.getAttribute('data-cid')
                    if (to && to !== card.id) connectCards(card.id, to)
                  }}
                />
              )}
              {/* RESIZE HANDLES (13 Sep 2026): the left and right edges make a
                  card wider or narrower (the left one moves it too, as in
                  Figma); the bottom-right corner does both axes on the kinds
                  that own a height (Shift keeps a picture's shape). A small
                  square to look at, a 44px square to grab — drawn on touch
                  devices too. Each stops the pointer here, so it never starts
                  a card move or a canvas pan. */}
              {selected === card.id && !viewOnly && !editing && card.kind !== 'arrow' && (() => {
                // THE SAME SIZE ON SCREEN WHATEVER THE ZOOM (the owner, 25 Nov 2026: "why is it so hard to resize …
                // from the corners"): zoomed out to fit a big board, a 44px grab square was 20px and its dot 5
                // …up to a little over double: on a board zoomed right out, full-size handles would cover a small card whole
                const handleScale = Math.min(2.2, Math.max(1, 1 / camRef.current.s))
                return (
                <>
                  {(['w', 'e'] as const).map(mode => (
                    <div key={mode} role="presentation" aria-label={mode === 'w' ? 'Resize from the left' : 'Resize from the right'}
                      title="Drag to change the width"
                      data-resize={mode}
                      className={`absolute flex h-11 w-11 touch-none cursor-ew-resize items-center justify-center ${card.kind === 'label' ? '' : 'top-1/2 -translate-y-1/2'}`}
                      // a heading is one line tall: a mid-edge handle lands on the
                      // comment bubble in its top-right corner (the owner, 13 Sep
                      // 2026: "it's overlapping that thing") — its handles sit on
                      // the bottom edge instead
                      style={{ ...(mode === 'w' ? { left: -22 } : { right: -22 }), ...(card.kind === 'label' ? { top: 'calc(100% - 22px)' } : {}), scale: String(handleScale) }}
                      onPointerDown={e => startResize(e, card, mode)}
                      onPointerMove={e => moveResize(e, card)}
                      onPointerUp={() => endResize(card)}>
                      <span aria-hidden className="block h-3 w-3 rounded-[2px] border-[1.5px] border-white bg-accent-blue shadow dark:border-background" />
                    </div>
                  ))}
                  {/* THE CORNER, ON EVERY KIND (25 Nov 2026): it was only on the kinds with a height of their own, so a
                      column, a pasted post and a heading had nothing where a hand goes first. On those it changes the
                      width, whichever way it is pulled (cornerPull). A heading keeps its two bottom-edge handles only:
                      its right one already sits on that corner. */}
                  {card.kind !== 'label' && (
                    <div role="presentation" aria-label="Resize"
                      title={cardTakesHeight(card.kind) ? 'Drag to resize · hold Shift to keep the shape' : 'Drag to resize'}
                      data-resize="se"
                      className="absolute -bottom-[22px] flex h-11 w-11 touch-none cursor-nwse-resize items-center justify-center"
                      style={{ right: -22, scale: String(handleScale) }}
                      onPointerDown={e => startResize(e, card, 'se')}
                      onPointerMove={e => moveResize(e, card)}
                      onPointerUp={() => endResize(card)}>
                      <span aria-hidden className="block h-3 w-3 rounded-[2px] border-[1.5px] border-white bg-accent-blue shadow dark:border-background" />
                    </div>
                  )}
                </>
                )
              })()}
              {/* THE CARD'S TOOLBAR, just above it — following it as the
                  board pans, held at screen size as the board zooms. It
                  drops below the card when the card is at the top edge. */}
              {/* the toolbar stays while the words are being typed (the owner, 15 Sep 2026:
                  "the toolbar disappears on a note when you highlight it") */}
              {/* ONE TOOLBAR AT A TIME: with several cards picked the selection's own toolbar is the one shown, so a press
                  cannot quietly change just the last card clicked (seen on the live test, 13 Nov 2026) */}
              {selected === card.id && picked.size <= 1 && !viewOnly && (!editing || editing === card.id) && card.kind !== 'arrow' && (() => {
                const s = camRef.current.s
                const nearTop = camRef.current.y + card.y * s < 72
                return (
                  <div data-card-toolbar data-base-left={card.w / 2} role="toolbar" aria-label={`${KIND_WORD[card.kind]} tools`}
                    // two short rows at most: one line of seventeen swatches ran
                    // 1290px wide, off the canvas and across the cards above
                    // (the owner, 13 Sep 2026: "the toolbar is getting overlapped")
                    className="absolute flex w-max max-w-[min(92vw,680px)] flex-wrap items-center justify-center gap-1 rounded-inner border border-border bg-surface p-1 shadow-md"
                    style={{
                      // the app's own type, whatever font the card picked (canvasFont.ts)
                      fontFamily: FONT_STACK.sans,
                      left: card.w / 2,
                      ...(nearTop ? { top: 'calc(100% + 12px)' } : { bottom: 'calc(100% + 12px)' }),
                      transform: `translateX(-50%) scale(${1 / s})`,
                      transformOrigin: nearTop ? 'top center' : 'bottom center',
                    }}
                    onPointerDown={e => e.stopPropagation()}
                    onDoubleClick={e => e.stopPropagation()}>
                    {cardToolbar(card)}
                  </div>
                )
              })()}
            </div>
          ))}
        </div>

        {/* empty states */}
        {visible.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-center">
            <p className="text-body-15 text-muted-foreground">
              {viewOnly
                ? (board ? 'Nothing in this board yet.' : 'Nothing on the board yet.')
                : board
                  ? 'This board is empty. Add a note, an image, a link — or another board.'
                  : 'Your board. Drop images, paste links, or double-click anywhere to write a note.'}
            </p>
            {!viewOnly && (
              <p className="font-mono text-[10.5px] uppercase tracking-wider text-muted-foreground">
                N note · drag to pan · Ctrl+scroll to zoom · Ctrl+Z undo
              </p>
            )}
          </div>
        )}

        {connectFrom !== null && (
          <div className="absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-full border border-accent-blue/25 bg-tint-blue px-3 py-1 text-secondary-13 text-foreground shadow-sm">
            {connectFrom === ''
              ? 'Click the first card the line starts from — Esc cancels'
              : 'Now click the card it points to — Esc cancels'}
          </div>
        )}

        {/* toolbar — wraps inside a narrow board rather than running off its right edge (30 Oct 2026) */}
        {!viewOnly && (
          <div data-canvas-add className="absolute left-3 top-3 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-1 rounded-inner border border-border bg-surface/90 p-1 shadow-sm backdrop-blur">
            <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-secondary-13"
              onClick={() => addCard({ kind: 'note', text: '', color: 'yellow' })}>
              <StickyNote className="h-3.5 w-3.5" /> Note
            </Button>
            <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-secondary-13"
              onClick={() => fileRef.current?.click()}>
              <ImagePlus className="h-3.5 w-3.5" /> Image
            </Button>
            <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-secondary-13"
              onClick={() => { setLinkPrompt(true); setTimeout(() => linkInputRef.current?.focus(), 50) }}>
              <Link2 className="h-3.5 w-3.5" /> Add link
            </Button>
            <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-secondary-13"
              onClick={() => addCard({ kind: 'label', text: '' })}>
              <Type className="h-3.5 w-3.5" /> Label
            </Button>
            <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-secondary-13"
              onClick={() => addCard({ kind: 'todo', w: 224, items: [{ id: mint(), text: 'New task', done: false }] })}>
              <ListTodo className="h-3.5 w-3.5" /> To-do
            </Button>
            <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-secondary-13"
              title="A column, as Milanote has — drag cards into it"
              onClick={() => addCard({ ...NEW_COLUMN })}>
              <Columns3 className="h-3.5 w-3.5" /> Column
            </Button>
            <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-secondary-13"
              title="A line with an arrowhead: drag its middle to curve it, its ends to move them"
              onClick={() => { setConnectFrom(null); placeFreeLine() }}>
              <MoveUpRight className="h-3.5 w-3.5" /> Line
            </Button>
            {/* open: the dark pill must carry LIGHT words — `text-secondary-13`
                sets a dark colour and hid "Post" (the owner, 13 Sep 2026) */}
            <Button size="sm" variant={mockupMenu ? 'default' : 'ghost'}
              className={mockupMenu ? 'h-7 gap-1.5 px-2 text-[13px] font-medium text-background' : 'h-7 gap-1.5 px-2 text-secondary-13'}
              onClick={() => setMockupMenu(v => !v)}>
              <Smartphone className="h-3.5 w-3.5" /> Post
            </Button>
            <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-secondary-13"
              title="A board inside this one — open it like a page"
              onClick={() => { setMockupMenu(false); setLinkPrompt(false); setBoardDialog({ card: null }) }}>
              <BoardIcon className="h-3.5 w-3.5" /> Board
            </Button>
            <span className="mx-0.5 h-4 w-px bg-foreground/[0.08]" />
            <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={undo}
              aria-label="Undo" title="Undo (Ctrl+Z)">
              <Undo2 className="h-3.5 w-3.5" />
            </Button>
            {onRestore && (
              <Button size="sm" variant={binOpen ? 'default' : 'ghost'} data-removed-cards
                className={binOpen ? 'h-7 gap-1.5 px-2 text-[13px] font-medium text-background' : 'h-7 gap-1.5 px-2 text-secondary-13'}
                title="Cards removed from this board in the last 30 days — bring one back"
                onClick={() => { setMockupMenu(false); setLinkPrompt(false); setBinOpen(v => !v) }}>
                <Trash2 className="h-3.5 w-3.5" /> Removed{removedList.length > 0 ? ` (${removedList.length})` : ''}
              </Button>
            )}
          </div>
        )}
        {binOpen && onRestore && (
          <div data-removed-list
            className="absolute left-3 top-14 z-10 flex max-h-[min(70vh,32rem)] w-[min(24rem,calc(100%-1.5rem))] flex-col rounded-inner border border-border bg-popover shadow-md">
            <div className="flex items-start justify-between gap-3 border-b border-border px-3 py-2.5">
              <div>
                <p className="text-[14px] font-semibold">Removed cards</p>
                <p className="text-[12px] text-muted-foreground">Anything removed from this board is kept here for 30 days.</p>
              </div>
              <button type="button" onClick={() => setBinOpen(false)} aria-label="Close" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-foreground/[0.06]"><X className="h-4 w-4" /></button>
            </div>
            <div className="flex flex-col overflow-y-auto">
              {removedList.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-muted-foreground">Nothing has been removed from this board in the last 30 days.</p>}
              {removedList.map(entry => {
                const when = binWhenWords(entry.at, new Date().toISOString())
                return (
                  <div key={entry.card.id} data-removed-card={entry.card.id} className="flex items-start gap-3 border-b border-border px-3 py-2.5 last:border-b-0">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{binKindWords(entry.card)}</p>
                      <p className="line-clamp-3 break-words text-[13px]">{binLabel(entry.card)}</p>
                      <p className="mt-0.5 text-[11.5px] text-muted-foreground">Removed {when.ago}{entry.by_name ? ` by ${entry.by_name}` : ''} · {when.left}</p>
                    </div>
                    <Button size="sm" variant="outline" className="h-9 shrink-0 rounded-full px-3 text-[12.5px] font-semibold"
                      disabled={bringing !== null} onClick={() => void bringBack(entry)}>
                      {bringing === entry.card.id ? 'Bringing back…' : 'Bring back'}
                    </Button>
                  </div>
                )
              })}
            </div>
          </div>
        )}
        {mockupMenu && (
          <div className="absolute left-3 top-14 z-10 grid w-64 grid-cols-2 gap-x-2 gap-y-0.5 rounded-inner border border-border bg-surface p-2 shadow-md">
            {MOCKUP_MENU.map(({ group, items }) => (
              <div key={group} className="flex flex-col gap-0.5">
                <span className="px-2 pt-1.5 font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground">{group}</span>
                {items.map(({ pf, label, w }) => (
                  <button key={pf} type="button"
                    className="rounded px-2 py-1 text-left text-secondary-13 hover:bg-foreground/[0.06]"
                    onClick={() => { addCard({ kind: 'mockup', platform: pf, w }); setMockupMenu(false) }}>
                    {label}
                  </button>
                ))}
              </div>
            ))}
            {/* or the real thing: a post's link picks its own frame */}
            <div className="col-span-2 mt-1.5 flex flex-col gap-1 border-t border-border pt-2">
              <span className="px-2 font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground">or paste an Instagram, TikTok or YouTube link</span>
              <input
                autoFocus
                placeholder="https://…"
                aria-label="Paste a post link"
                className="h-11 w-full rounded-inner border border-border bg-surface px-2 font-mono text-secondary-13 outline-none placeholder:text-muted-foreground focus:border-accent-blue/50"
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    const v = (e.target as HTMLInputElement).value.trim()
                    if (v.startsWith('https://')) { addFromLink(v, true); setMockupMenu(false) }
                    else toast.error('Links must start with https://')
                  }
                  if (e.key === 'Escape') setMockupMenu(false)
                }}
              />
            </div>
          </div>
        )}
        {linkPrompt && (
          <div className="absolute left-3 top-14 flex items-center gap-1.5 rounded-inner border border-border bg-surface p-2 shadow-md">
            <input ref={linkInputRef} placeholder="https://… (a post's link becomes a post)"
              aria-label="Paste a link"
              className="w-72 bg-transparent font-mono text-secondary-13 outline-none placeholder:text-muted-foreground"
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  const v = (e.target as HTMLInputElement).value.trim()
                  if (v.startsWith('https://')) { addFromLink(v); setLinkPrompt(false) }
                  else toast.error('Links must start with https://')
                }
                if (e.key === 'Escape') setLinkPrompt(false)
              }} />
            <Button size="sm" variant="ghost" className="h-6 px-2 text-secondary-13" onClick={() => setLinkPrompt(false)}>Cancel</Button>
          </div>
        )}

        {/* an arrow has no box to hang a toolbar on: its one tool sits here */}
        {selectedCard && !viewOnly && !editing && selectedCard.kind === 'arrow' && (
          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-inner border border-border bg-surface/95 p-1 shadow-md backdrop-blur">
            <span className="px-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">Line</span>
            {(['end', 'start', 'both', 'none'] as ArrowHeads[]).map(h => (
              <Button key={h} size="sm" variant="ghost"
                // the chosen one reads as chosen WITH its arrow visible (the owner, 6 Nov 2026: "all black when selected")
                className={`h-8 min-w-8 px-2 text-[15px] leading-none ${arrowHeadsOf(selectedCard.line) === h ? 'bg-accent-blue/15 text-accent-blue ring-1 ring-accent-blue hover:bg-accent-blue/20' : 'text-foreground'}`}
                aria-pressed={arrowHeadsOf(selectedCard.line) === h} title={h === 'end' ? 'Arrowhead at the end' : h === 'start' ? 'Arrowhead at the start' : h === 'both' ? 'Arrowheads at both ends' : 'No arrowhead'}
                onClick={() => saveLine({ ...selectedCard, line: withArrowHeads(selectedCard.line, h) })}>
                {h === 'end' ? '→' : h === 'start' ? '←' : h === 'both' ? '↔' : '—'}
              </Button>
            ))}
            <span className="mx-0.5 h-5 w-px bg-foreground/[0.08]" />
            <Button size="sm" variant={selectedCard.line?.dashed ? 'default' : 'ghost'} className="h-8 px-2 text-secondary-13"
              aria-pressed={!!selectedCard.line?.dashed}
              onClick={() => { const ln = { ...(selectedCard.line ?? { end: 'arrow' as const }) }; if (ln.dashed) delete ln.dashed; else ln.dashed = true; saveLine({ ...selectedCard, line: ln }) }}>
              Dashed
            </Button>
            {LINE_COLOURS.map(c => (
              <button key={c.name} type="button" aria-label={`Colour ${c.name}`} title={c.name}
                aria-pressed={(selectedCard.hex ?? undefined) === c.hex}
                onClick={() => { const next: CanvasCard = { ...selectedCard }; if (c.hex) next.hex = c.hex; else delete next.hex; saveLine(next) }}
                className={`h-6 w-6 rounded-full border [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:w-10 ${(selectedCard.hex ?? undefined) === c.hex ? 'border-accent-blue ring-2 ring-accent-blue/30' : 'border-border'}`}
                style={{ backgroundColor: c.hex ?? 'transparent' }} />
            ))}
            <Button size="sm" variant="ghost" className="h-8 gap-1.5 px-2 text-accent-red hover:text-accent-red"
              onClick={() => removeCard(selectedCard)}>
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </Button>
          </div>
        )}

        {/* zoom cluster — bottom LEFT. The bottom right is where the page's
            own fixed controls live (the portal's theme pill from sm up), and
            the top right is the dashboard header's; either corner put a
            button of the page on top of Zoom out and Expand. 44px targets. */}
        <div data-canvas-zoom className="absolute bottom-3 left-3 flex items-center gap-0.5 rounded-inner border border-border bg-surface/90 p-1 shadow-sm backdrop-blur">
          <Button size="sm" variant="ghost" className="h-9 w-9 p-0 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11" onClick={() => zoomBy(1 / 1.2)} aria-label="Zoom out">
            <Minus className="h-3.5 w-3.5" />
          </Button>
          <button type="button" onClick={() => { camRef.current.s = 1; paint(); commitCamera() }}
            aria-label="Back to 100%"
            className="h-9 min-w-11 font-mono text-[12px] tabular-nums text-muted-foreground [@media(pointer:coarse)]:h-11">
            {scalePct}%
          </button>
          <Button size="sm" variant="ghost" className="h-9 w-9 p-0 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11" onClick={() => zoomBy(1.2)} aria-label="Zoom in">
            <Plus className="h-3.5 w-3.5" />
          </Button>
          <span className="mx-0.5 h-4 w-px bg-foreground/[0.08]" />
          <Button size="sm" variant="ghost" className="h-9 w-9 p-0 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11" onClick={fitToCards} aria-label="Fit to cards">
            <Scan className="h-3.5 w-3.5" />
          </Button>
          {!fullscreen && (
            <Button size="sm" variant="ghost" className="h-9 w-9 p-0 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11" onClick={() => setFullscreen(true)} aria-label="Expand the board">
              <Maximize2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* visually hidden but PRESENT — a display:none file input often refuses
          to open the OS picker on a programmatic .click(); sr-only keeps it
          clickable so the toolbar Image + mockup "Add image" both work */}
      <input ref={fileRef} type="file" multiple accept="image/*" className="sr-only"
        onChange={e => e.target.files?.length && void addImages(e.target.files)} />

      {/* a Drive picture or clip for a post card (22 Sep 2026) — the Files
          page's window, read only; a carousel ticks several */}
      <DriveFilePicker
        open={!viewOnly && drivePick !== null}
        multiple={cards.find(c => c.id === drivePick)?.platform === 'ig_carousel'}
        onClose={() => setDrivePick(null)}
        onPick={attachDriveFiles}
      />

      {/* a new board, or a tile's new name / icon / colour — the boards page's
          own dialog: a name, the icon set, the palette's swatches, no picker */}
      <NewBoardDialog
        open={!viewOnly && boardDialog !== null}
        onOpenChange={o => { if (!o) setBoardDialog(null) }}
        onSubmit={saveBoardTile}
        initial={boardDialog?.card
          ? { name: boardDialog.card.name ?? '', icon: boardDialog.card.icon ?? '', colour: boardDialog.card.colour ?? '', icon_url: boardDialog.card.icon_url ?? null }
          : undefined}
        imageIcons
        title={boardDialog?.card ? 'Rename the board' : 'New board'}
        submitLabel={boardDialog?.card ? 'Save' : 'Make the board'}
      />

      {/* a tile with something inside it asks first, and says what will go */}
      <AlertDialog open={!viewOnly && confirmDelete !== null} onOpenChange={o => { if (!o) setConfirmDelete(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmDelete?.group ? `Delete these ${confirmDelete.group} cards?` : <>Delete &ldquo;{confirmDelete?.card.name || 'Board'}&rdquo;?</>}</AlertDialogTitle>
            <AlertDialogDescription>{confirmDelete?.warning}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11">Keep it</AlertDialogCancel>
            <AlertDialogAction className="h-11 bg-accent-red text-cream hover:bg-accent-red/90"
              onClick={() => { if (confirmDelete?.group) removePicked(true); else if (confirmDelete) removeCard(confirmDelete.card, true); setConfirmDelete(null) }}>
              {confirmDelete?.group ? 'Delete them all' : 'Delete the board'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* mobile / read-only card viewer */}
      <Sheet open={sheetCard !== null} onOpenChange={o => !o && setSheetCard(null)}>
        <SheetContent side="bottom" className="max-h-[80vh] overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="text-body-15">
              {sheetCard?.kind === 'note' ? 'Note'
                : sheetCard?.kind === 'todo' ? (sheetCard.name || 'To-do')
                : sheetCard?.name || sheetCard?.kind}
            </SheetTitle>
          </SheetHeader>
          {sheetCard?.kind === 'note' && (
            <p className="whitespace-pre-wrap p-1 text-body-15 leading-relaxed">{sheetCard.text}</p>
          )}
          {sheetCard?.kind === 'todo' && (
            <div className="flex flex-col gap-1.5 p-1">
              {(sheetCard.items ?? []).map(t => (
                <span key={t.id} className="flex items-center gap-2 text-body-15">
                  <input type="checkbox" checked={t.done} readOnly disabled className="h-4 w-4 accent-[var(--dbx-blue)]" />
                  <span className={t.done ? 'text-muted-foreground line-through' : ''}>{t.text}</span>
                </span>
              ))}
              {(sheetCard.items ?? []).length === 0 && (
                <span className="text-body-15 text-muted-foreground">Nothing to do yet.</span>
              )}
            </div>
          )}
          {sheetCard?.kind === 'image' && sheetCard.url && (
            <div className="flex flex-col gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={sheetCard.url} alt={sheetCard.name ?? 'reference'} className="w-full rounded-inner" />
              <Button variant="outline" size="sm" asChild>
                <a href={sheetCard.url} target="_blank" rel="noreferrer noopener">Open full size</a>
              </Button>
            </div>
          )}
          {sheetCard?.kind === 'link' && sheetCard.url && (
            <Button size="sm" asChild>
              <a href={sheetCard.url} target="_blank" rel="noreferrer noopener">
                <ExternalLink className="h-3.5 w-3.5" /> Open link
              </a>
            </Button>
          )}
        </SheetContent>
      </Sheet>
    </div>
  )

  return view
}

/** a line's colours: the default ink, then a few that read on the board (6 Nov 2026) */
const LINE_COLOURS: { name: string; hex?: string }[] = [
  { name: 'Default' }, { name: 'Red', hex: '#d64545' }, { name: 'Blue', hex: '#2f6fd6' }, { name: 'Green', hex: '#2e8b57' }, { name: 'Amber', hex: '#c98a1b' },
]
