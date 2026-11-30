// @ts-check

export const DEFAULT_CATALOG_URL = 'https://1zworks.com/catalog.v1.json'
const SUPPORTED_SCHEMA_VERSION = 1

/** @typedef {{ name: string, url?: string }} Credit */
/** @typedef {{ name: string, url: string, order: number, sizeBytes: number, sha256: string }} ProjectFile */
/** @typedef {'single-file' | 'concatenate-in-order'} Assembly */
/** @typedef {{ fileName: string, assembly: Assembly, sizeBytes: number, sha256: string }} ProjectDownload */
/** @typedef {{ name: string, url: string, scope: string }} License */
/**
 * @typedef {object} Work
 * @property {string} slug
 * @property {string} title
 * @property {string} url
 * @property {string} date
 * @property {number} durationSeconds
 * @property {string} category
 * @property {string[]} tags
 * @property {string} videoUrl
 * @property {ProjectFile[]} projectFiles
 * @property {ProjectDownload} projectDownload
 * @property {[string, Credit[]][]} credits Category order as published (music, fonts, ...).
 * @property {License} license
 */
/** @typedef {{ works: Work[] }} Catalog */

export class CatalogError extends Error {}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * @param {string} path
 * @param {string} expected
 * @returns {never}
 */
function fail(path, expected) {
  throw new CatalogError(`catalog ${path} should be ${expected}`)
}

/** @param {unknown} v @param {string} path */
function record(v, path) {
  return isRecord(v) ? v : fail(path, 'an object')
}

/** @param {unknown} v @param {string} path */
function string(v, path) {
  return typeof v === 'string' ? v : fail(path, 'a string')
}

/** @param {unknown} v @param {string} path */
function nonEmpty(v, path) {
  const s = string(v, path)
  return s.length > 0 ? s : fail(path, 'a non-empty string')
}

/** @param {unknown} v @param {string} path */
function url(v, path) {
  const s = string(v, path)
  return /^https?:\/\/\S+$/.test(s) ? s : fail(path, 'an http(s) URL')
}

/** @param {unknown} v @param {string} path */
function sha256(v, path) {
  const s = string(v, path)
  return /^[a-f0-9]{64}$/.test(s) ? s : fail(path, 'a lowercase SHA-256 hex digest')
}

/** @param {unknown} v @param {string} path */
function isoDate(v, path) {
  const s = string(v, path)
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : fail(path, 'a YYYY-MM-DD date')
}

/** @param {unknown} v @param {string} path @param {number} min */
function integer(v, path, min) {
  return Number.isSafeInteger(v) && typeof v === 'number' && v >= min ? v : fail(path, `an integer >= ${min}`)
}

/**
 * @template T
 * @param {unknown} v
 * @param {string} path
 * @param {(item: unknown, path: string) => T} item
 * @returns {T[]}
 */
function array(v, path, item) {
  return Array.isArray(v) ? v.map((x, i) => item(x, `${path}[${i}]`)) : fail(path, 'an array')
}

/** @param {unknown} v @param {string} path @returns {Credit} */
function credit(v, path) {
  const o = record(v, path)
  const name = string(o.name, `${path}.name`)
  return o.url === undefined ? { name } : { name, url: url(o.url, `${path}.url`) }
}

/** @param {unknown} v @param {string} path @returns {ProjectFile} */
function projectFile(v, path) {
  const o = record(v, path)
  return {
    name: nonEmpty(o.name, `${path}.name`),
    url: url(o.url, `${path}.url`),
    order: integer(o.order, `${path}.order`, 1),
    sizeBytes: integer(o.sizeBytes, `${path}.sizeBytes`, 1),
    sha256: sha256(o.sha256, `${path}.sha256`),
  }
}

/** @param {unknown} v @param {string} path @returns {Assembly} */
function assembly(v, path) {
  return v === 'single-file' || v === 'concatenate-in-order' ? v : fail(path, '"single-file" or "concatenate-in-order"')
}

// Unknown fields are ignored on purpose: the site may add fields within
// schema v1 without breaking published versions of this CLI.
/** @param {unknown} v @param {string} path @returns {Work} */
function work(v, path) {
  const o = record(v, path)
  const download = record(o.projectDownload, `${path}.projectDownload`)
  const license = record(o.license, `${path}.license`)
  const credits = record(o.credits, `${path}.credits`)
  const duration = o.durationSeconds
  return {
    slug: string(o.slug, `${path}.slug`),
    title: nonEmpty(o.title, `${path}.title`),
    url: url(o.url, `${path}.url`),
    date: isoDate(o.date, `${path}.date`),
    durationSeconds:
      typeof duration === 'number' && Number.isFinite(duration) && duration > 0
        ? duration
        : fail(`${path}.durationSeconds`, 'a positive number'),
    category: string(o.category, `${path}.category`),
    tags: array(o.tags, `${path}.tags`, string),
    videoUrl: url(o.videoUrl, `${path}.videoUrl`),
    projectFiles: array(o.projectFiles, `${path}.projectFiles`, projectFile),
    projectDownload: {
      fileName: nonEmpty(download.fileName, `${path}.projectDownload.fileName`),
      assembly: assembly(download.assembly, `${path}.projectDownload.assembly`),
      sizeBytes: integer(download.sizeBytes, `${path}.projectDownload.sizeBytes`, 1),
      sha256: sha256(download.sha256, `${path}.projectDownload.sha256`),
    },
    // JSON.parse keeps the insertion order of non-numeric keys.
    credits: Object.entries(credits).map(([key, list]) => [key, array(list, `${path}.credits.${key}`, credit)]),
    license: {
      name: string(license.name, `${path}.license.name`),
      url: url(license.url, `${path}.license.url`),
      scope: string(license.scope, `${path}.license.scope`),
    },
  }
}

/**
 * @param {string} text
 * @returns {Catalog}
 */
export function parseCatalog(text) {
  /** @type {unknown} */
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new CatalogError('catalog is not valid JSON')
  }
  const root = record(data, '(root)')
  if (root.schemaVersion !== SUPPORTED_SCHEMA_VERSION) {
    throw new CatalogError(
      `catalog schema version ${String(root.schemaVersion)} is not supported by this version of 1zworks (expected ${SUPPORTED_SCHEMA_VERSION}); try \`npm install -g 1zworks@latest\``,
    )
  }
  return { works: array(root.works, 'works', work) }
}
