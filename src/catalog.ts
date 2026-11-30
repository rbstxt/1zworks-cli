export const DEFAULT_CATALOG_URL = 'https://1zworks.com/catalog.v1.json'
const SUPPORTED_SCHEMA_VERSION = 1

export interface Credit {
  name: string
  url?: string
}

export interface ProjectFile {
  name: string
  url: string
  order: number
  sizeBytes: number
  sha256: string
}

export type Assembly = 'single-file' | 'concatenate-in-order'

export interface ProjectDownload {
  fileName: string
  assembly: Assembly
  sizeBytes: number
  sha256: string
}

export interface License {
  name: string
  url: string
  scope: string
}

export interface Work {
  slug: string
  title: string
  url: string
  date: string
  durationSeconds: number
  category: string
  tags: string[]
  videoUrl: string
  projectFiles: ProjectFile[]
  projectDownload: ProjectDownload
  /** Category order as published (music, fonts, ...). */
  credits: [string, Credit[]][]
  license: License
}

export interface Catalog {
  works: Work[]
}

export class CatalogError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fail(path: string, expected: string): never {
  throw new CatalogError(`catalog ${path} should be ${expected}`)
}

function record(v: unknown, path: string): Record<string, unknown> {
  return isRecord(v) ? v : fail(path, 'an object')
}

function string(v: unknown, path: string): string {
  return typeof v === 'string' ? v : fail(path, 'a string')
}

function nonEmpty(v: unknown, path: string): string {
  const s = string(v, path)
  return s.length > 0 ? s : fail(path, 'a non-empty string')
}

function url(v: unknown, path: string): string {
  const s = string(v, path)
  return /^https?:\/\/\S+$/.test(s) ? s : fail(path, 'an http(s) URL')
}

function sha256(v: unknown, path: string): string {
  const s = string(v, path)
  return /^[a-f0-9]{64}$/.test(s) ? s : fail(path, 'a lowercase SHA-256 hex digest')
}

function isoDate(v: unknown, path: string): string {
  const s = string(v, path)
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : fail(path, 'a YYYY-MM-DD date')
}

function integer(v: unknown, path: string, min: number): number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= min ? v : fail(path, `an integer >= ${min}`)
}

function positive(v: unknown, path: string): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fail(path, 'a positive number')
}

function array<T>(v: unknown, path: string, item: (item: unknown, path: string) => T): T[] {
  return Array.isArray(v) ? v.map((x: unknown, i) => item(x, `${path}[${i}]`)) : fail(path, 'an array')
}

function credit(v: unknown, path: string): Credit {
  const o = record(v, path)
  const name = string(o.name, `${path}.name`)
  return o.url === undefined ? { name } : { name, url: url(o.url, `${path}.url`) }
}

function projectFile(v: unknown, path: string): ProjectFile {
  const o = record(v, path)
  return {
    name: nonEmpty(o.name, `${path}.name`),
    url: url(o.url, `${path}.url`),
    order: integer(o.order, `${path}.order`, 1),
    sizeBytes: integer(o.sizeBytes, `${path}.sizeBytes`, 1),
    sha256: sha256(o.sha256, `${path}.sha256`),
  }
}

function assembly(v: unknown, path: string): Assembly {
  return v === 'single-file' || v === 'concatenate-in-order' ? v : fail(path, '"single-file" or "concatenate-in-order"')
}

// Unknown fields are ignored on purpose: the site may add fields within
// schema v1 without breaking published versions of this CLI.
function work(v: unknown, path: string): Work {
  const o = record(v, path)
  const download = record(o.projectDownload, `${path}.projectDownload`)
  const license = record(o.license, `${path}.license`)
  const credits = record(o.credits, `${path}.credits`)
  return {
    slug: string(o.slug, `${path}.slug`),
    title: nonEmpty(o.title, `${path}.title`),
    url: url(o.url, `${path}.url`),
    date: isoDate(o.date, `${path}.date`),
    durationSeconds: positive(o.durationSeconds, `${path}.durationSeconds`),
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

export function parseCatalog(text: string): Catalog {
  let data: unknown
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
