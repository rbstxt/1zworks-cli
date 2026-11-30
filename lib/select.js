// @ts-check

/** @typedef {import('./catalog.js').Work} Work */

/**
 * Resolves a query to one work: exact slug, then unique slug prefix, then a
 * unique case-insensitive match in the slug or title.
 * @param {Work[]} works
 * @param {string} query
 * @returns {Work}
 */
export function resolveWork(works, query) {
  const exact = works.find((w) => w.slug === query)
  if (exact) return exact
  const prefixed = works.filter((w) => w.slug.startsWith(query))
  const needle = query.toLowerCase()
  const matched = prefixed.length
    ? prefixed
    : works.filter((w) => w.slug.includes(needle) || w.title.toLowerCase().includes(needle))
  const [first, ...rest] = matched
  if (!first) throw new Error(`no work matches \`${query}\`; run \`1zworks list\` to see all works`)
  if (rest.length) throw new Error(`\`${query}\` matches several works: ${matched.map((w) => w.slug).join(', ')}`)
  return first
}
