const CDN = 'https://cdn.dtodo.cn/hextech/augment-icons/'

export function getAugmentIconUrl(iconPath: string): string {
  if (!iconPath) return ''
  if (/^https?:\/\//i.test(iconPath)) return iconPath
  const cleanPath = iconPath.toLowerCase().replace(/\\/g, '/')
  return `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/${cleanPath}`
}

export function getAugmentIconFallback(url: string, placeholder: string): string | null {
  if (!url.startsWith(CDN) || !/^[\w.-]+\.png$/.test(url.slice(CDN.length))) return null
  return url.endsWith('_large.png') ? url.replace(/_large\.png$/, '_small.png') : placeholder
}
