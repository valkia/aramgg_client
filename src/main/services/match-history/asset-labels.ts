export function getLocalizedAssetText(value: unknown, locale: string): string {
  if (typeof value === 'string') return value.trim()
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ''
  const labels = value as Record<string, unknown>
  const keys = [locale, locale.replace('-', '_'), locale.replace('-', '_').toLowerCase()]
  for (const key of keys) {
    const text = labels[key]
    if (typeof text === 'string' && text.trim()) return text.trim()
  }
  // Legacy item wrappers repeat the selected dataset's text under fixed locale aliases.
  const texts = Object.values(labels).flatMap(text => typeof text === 'string' && text.trim() ? [text.trim()] : [])
  return texts.length && texts.every(text => text === texts[0]) ? texts[0] : ''
}
