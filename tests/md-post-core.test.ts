import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { metaPlanFor, notYetOnMeta } from '../app/lib/md-post-core'
import { validateMdPublish } from '../app/lib/md-app-core'

/* ── a post, as Meta would take it: the first piece of posting through our own Meta app, kept on the side ── */

const pic = (n: number) => ({ url: `https://files.example/p${n}.jpg`, type: 'image' as const })
const vid = { url: 'https://files.example/v.mp4', type: 'video' as const }

describe('Instagram', () => {
  it('a picture, a Reel with its cover, a Story and a carousel each become Meta\'s own request', () => {
    expect(metaPlanFor('instagram', { caption: 'hello', media: [pic(1)] })).toEqual({ ok: true, request: { network: 'instagram', req: { kind: 'IMAGE', imageUrl: pic(1).url, caption: 'hello' } } })
    expect(metaPlanFor('instagram', { caption: 'hello', media: [vid] }, { thumbnailUrl: 'https://files.example/cover.jpg', shareToFeed: false }))
      .toEqual({ ok: true, request: { network: 'instagram', req: { kind: 'REELS', videoUrl: vid.url, caption: 'hello', coverUrl: 'https://files.example/cover.jpg', shareToFeed: false } } })
    expect(metaPlanFor('instagram', { caption: 'ignored on a story', media: [pic(1)] }, { kind: 'story' })).toEqual({ ok: true, request: { network: 'instagram', req: { kind: 'STORIES', media: { type: 'image', url: pic(1).url } } } })
    const car = metaPlanFor('instagram', { caption: 'three', media: [pic(1), vid, pic(2)] })
    expect(car).toMatchObject({ ok: true, request: { network: 'instagram', req: { kind: 'CAROUSEL', caption: 'three' } } })
    expect(car.ok && car.request.network === 'instagram' && car.request.req.kind === 'CAROUSEL' && car.request.req.items.map(i => i.type)).toEqual(['image', 'video', 'image'])
  })
  it('the channel\'s own words and files win over the post\'s', () => {
    const p = metaPlanFor('instagram', { caption: 'post words', media: [pic(1)] }, { caption: 'instagram words', media: [pic(2)] })
    expect(p).toEqual({ ok: true, request: { network: 'instagram', req: { kind: 'IMAGE', imageUrl: pic(2).url, caption: 'instagram words' } } })
  })
  it('every request it makes passes Meta\'s own checks', () => {
    for (const p of [metaPlanFor('instagram', { media: [pic(1)] }), metaPlanFor('instagram', { media: [pic(1), pic(2)] }), metaPlanFor('facebook', { caption: 'x' }), metaPlanFor('facebook', { media: [pic(1), pic(2)] })]) {
      expect(p.ok && validateMdPublish(p.request)).toBeNull()
    }
  })
})

describe('Facebook', () => {
  it('words, one picture, several pictures and a video', () => {
    expect(metaPlanFor('facebook', { caption: 'just words' })).toEqual({ ok: true, request: { network: 'facebook', req: { kind: 'TEXT', message: 'just words' } } })
    expect(metaPlanFor('facebook', { caption: 'one', media: [pic(1)] })).toEqual({ ok: true, request: { network: 'facebook', req: { kind: 'PHOTO', url: pic(1).url, message: 'one' } } })
    expect(metaPlanFor('facebook', { caption: 'two', media: [pic(1), pic(2)] })).toEqual({ ok: true, request: { network: 'facebook', req: { kind: 'PHOTOS', urls: [pic(1).url, pic(2).url], message: 'two' } } })
    expect(metaPlanFor('facebook', { caption: 'film', media: [vid] })).toEqual({ ok: true, request: { network: 'facebook', req: { kind: 'VIDEO', url: vid.url, description: 'film' } } })
  })
  it('nothing to post, or pictures with a video, is said', () => {
    expect(metaPlanFor('facebook', {})).toEqual({ ok: false, reasons: ['A Facebook post needs words, a picture or a video'] })
    expect(metaPlanFor('facebook', { media: [pic(1), vid] })).toMatchObject({ ok: false })
  })
})

describe('a post is never sent with something quietly left off', () => {
  it('each thing Meta\'s road cannot carry yet refuses the post, by name', () => {
    const ig: [Record<string, unknown>, string][] = [
      [{ firstComment: 'first!' }, 'a first comment'], [{ collaborators: ['someone'] }, 'invited collaborators'], [{ locationId: '123' }, 'a location'],
      [{ userTags: [{ username: 'a' }] }, 'tagged people'], [{ trialGraduation: 'MANUAL' }, 'a Trial Reel'], [{ audio: { audioId: '1', title: 't' } }, 'music from Instagram’s library'],
      [{ audioName: 'x' }, 'a name for the sound'], [{ muteAudio: true }, 'muted sound'], [{ commentsEnabled: false }, 'comments turned off'],
      [{ isAiGenerated: true }, 'the “Made with AI” label'], [{ isPaidPartnership: true }, 'a paid partnership label'], [{ thumbOffset: 3000 }, 'a cover picked by the second (a cover picture works)'],
      [{ geoCountries: ['AU'] }, 'showing it only in some countries'],
    ]
    for (const [o, word] of ig) {
      expect(notYetOnMeta('instagram', o as never), JSON.stringify(o)).toEqual([word])
      const p = metaPlanFor('instagram', { media: [vid] }, o as never)
      expect(p.ok).toBe(false)
      expect(!p.ok && p.reasons[0]).toBe(`This post uses ${word}, which posting through Meta does not do yet`)
    }
    const fb: [Record<string, unknown>, string][] = [
      [{ kind: 'reel' }, 'a Facebook Reel'], [{ kind: 'story' }, 'a Facebook Story'], [{ title: 'T' }, 'a Reel title'], [{ facebookDraft: true }, 'saving it in Facebook as a draft'],
      [{ carouselCards: [{ link: 'x' }] }, 'a link under each picture'], [{ textFormatPresetId: '1' }, 'a big-text background'], [{ fbCollaborators: ['1'] }, 'collaborator Pages'],
    ]
    for (const [o, word] of fb) expect(notYetOnMeta('facebook', o as never), JSON.stringify(o)).toEqual([word])
  })
  it('settings at their defaults refuse nothing', () => {
    expect(notYetOnMeta('instagram', { commentsEnabled: true, muteAudio: false, isAiGenerated: false, collaborators: [], firstComment: '  ', thumbOffset: 2000, thumbnailUrl: 'https://files.example/c.jpg' })).toEqual([])
    expect(notYetOnMeta('facebook', { kind: 'feed', geoCountries: [] })).toEqual([])
  })
})

describe('it is kept on the side', () => {
  it('nothing in the app calls it yet: every post still goes out the way it did', () => {
    const files: string[] = []
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (!/node_modules|\.next/.test(p)) walk(p) } else if (/\.(ts|tsx)$/.test(f)) files.push(p) } }
    walk('app')
    const users = files.filter(f => !f.replace(/\\/g, '/').endsWith('app/lib/md-post-core.ts') && /md-post-core/.test(readFileSync(f, 'utf8')))
    expect(users).toEqual([])
  })
})
