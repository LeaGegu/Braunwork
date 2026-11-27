export function getInitials(name) {
  if (typeof name !== 'string') return '·'
  const cleaned = name.trim().split('@')[0]
  const words = cleaned.split(/[\s._-]+/).filter(Boolean)
  if (words.length === 0) return '·'
  const letters = words.length === 1
    ? words[0].slice(0, 2)
    : `${words[0][0]}${words[words.length - 1][0]}`
  return letters.toUpperCase()
}

export function getFirstName(name) {
  if (typeof name !== 'string' || !name.trim()) return ''
  return name.trim().split('@')[0].split(/\s+/)[0]
}
