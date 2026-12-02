/**
 * Narrowing a list of people as somebody types (the To-dos assignee search, 2 Dec 2026). Every word typed has to
 * appear in the name, in any order and any case; a name that STARTS with what was typed comes first, then the rest
 * in their own order. Nothing typed is everyone, as they were.
 */
export function matchPeople<T extends { name: string }>(people: readonly T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...people]
  const hits = people.filter(p => {
    const n = p.name.toLowerCase()
    return words.every(w => n.includes(w))
  })
  const q = words.join(' ')
  const starts = (p: T) => p.name.toLowerCase().startsWith(q) || p.name.toLowerCase().split(/\s+/).some(part => part.startsWith(words[0]))
  return [...hits.filter(starts), ...hits.filter(p => !starts(p))]
}
