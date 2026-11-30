import type { Work } from './catalog.ts'

/** `2026-11-13` -> `2026/11/13`, matching the site. */
export function formatDate(iso: string): string {
  return iso.replaceAll('-', '/')
}

export function formatDuration(seconds: number): string {
  const total = Math.round(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export function formatSize(bytes: number): string {
  const mib = bytes / 1024 / 1024
  return mib >= 1 ? `${mib.toFixed(1)} MiB` : `${Math.round(bytes / 1024)} KiB`
}

export function formatList(works: Work[]): string {
  const width = Math.max(0, ...works.map((w) => w.slug.length))
  return works
    .map((w) => `${formatDate(w.date)}  ${formatDuration(w.durationSeconds).padStart(5)}  ${w.slug.padEnd(width)}  ${w.title}\n`)
    .join('')
}

function heading(key: string): string {
  return key.charAt(0).toUpperCase() + key.slice(1)
}

export function formatWork(w: Work): string {
  const lines = [w.title]
  lines.push([formatDate(w.date), formatDuration(w.durationSeconds), w.category, ...w.tags.filter((t) => t !== w.category)].join(' · '))
  lines.push(w.url)

  for (const [key, credits] of w.credits) {
    if (!credits.length) continue
    lines.push('', heading(key))
    for (const credit of credits) {
      // A credit name is one line (`Artist - Title`); its URL goes below it.
      lines.push(`  ${credit.name}`)
      if (credit.url) lines.push(`    ${credit.url}`)
    }
  }

  const download = w.projectDownload
  const parts = w.projectFiles.length
  lines.push('', 'Project file')
  lines.push(`  ${download.fileName} (${formatSize(download.sizeBytes)}${parts > 1 ? `, ${parts} parts` : ''})`)
  lines.push(`  1zworks download ${w.slug}`)

  lines.push('', 'License')
  lines.push(`  ${w.license.name} - ${w.license.url}`)
  lines.push(`  ${w.license.scope}`)
  return lines.join('\n') + '\n'
}
