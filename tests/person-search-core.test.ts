import { describe, expect, it } from 'vitest'
import { matchPeople } from '../app/lib/person-search-core'

/** the assignee search (the owner, 2 Dec 2026: "instead of scroll can we have a search") */
describe('matchPeople', () => {
  const people = [
    { id: '1', name: 'Martin K' },
    { id: '2', name: 'Renée YY' },
    { id: '3', name: 'Akmal Ashwin (me)' },
    { id: '4', name: 'Daniela Pelaez Cardona' },
    { id: '5', name: 'Sarina Aljarmakani' },
  ]
  it('nothing typed is everyone, in order', () => {
    expect(matchPeople(people, '  ').map(p => p.id)).toEqual(['1', '2', '3', '4', '5'])
  })
  it('any part of the name, any case', () => {
    expect(matchPeople(people, 'pel').map(p => p.id)).toEqual(['4'])
    expect(matchPeople(people, 'AKMAL').map(p => p.id)).toEqual(['3'])
  })
  it('every word has to match, in any order', () => {
    expect(matchPeople(people, 'cardona daniela').map(p => p.id)).toEqual(['4'])
    expect(matchPeople(people, 'daniela smith')).toEqual([])
  })
  it('a name that starts with it comes first', () => {
    expect(matchPeople(people, 'ma').map(p => p.id)).toEqual(['1', '3', '5'])
  })
})
