/**
 * Pure TypeScript collection and value helpers replacing lodash utilities.
 */

export function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) {
    return true
  }
  if (typeof value === 'string' || Array.isArray(value)) {
    return value.length === 0
  }
  if (value instanceof Map || value instanceof Set) {
    return value.size === 0
  }
  if (typeof value === 'object') {
    return Object.keys(value).length === 0
  }
  return true
}

export function remove<T>(
  array: T[],
  predicate: (item: T, index: number, arr: T[]) => boolean,
): T[] {
  const removed: T[] = []
  let writeIdx = 0

  for (let i = 0; i < array.length; i++) {
    const item = array[i]
    if (item === undefined && !(i in array)) {
      continue
    }
    const candidate = item as T
    if (predicate(candidate, i, array)) {
      removed.push(candidate)
    } else {
      array[writeIdx] = candidate
      writeIdx++
    }
  }

  array.length = writeIdx
  return removed
}

function parsePathSegments(path: string | readonly (string | number)[]): string[] {
  if (Array.isArray(path)) {
    return path.map((segment) => String(segment))
  }
  if (typeof path !== 'string') {
    return []
  }
  const normalized = path
    .replace(/\[(\d+)\]/g, '.$1')
    .replace(/\[['"]([^'"]+)['"]\]/g, '.$1')
  return normalized.split('.').filter(Boolean)
}

export function getPath(
  obj: unknown,
  path: string | readonly (string | number)[],
  defaultValue?: unknown,
): unknown {
  const segments = parsePathSegments(path)
  let current: unknown = obj

  for (const segment of segments) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return defaultValue
    }
    const record = current as Record<string, unknown>
    if (!(segment in record)) {
      return defaultValue
    }
    current = record[segment]
  }

  return current === undefined ? defaultValue : current
}

export function randomInt(lower: number, upper?: number): number {
  const rawMin = upper === undefined ? 0 : lower
  const rawMax = upper === undefined ? lower : upper
  const min = Math.ceil(Math.min(rawMin, rawMax))
  const max = Math.floor(Math.max(rawMin, rawMax))
  return Math.floor(Math.random() * (max - min + 1)) + min
}

export function times<T>(n: number, iteratee: (index: number) => T): T[] {
  const count = Math.max(0, Math.floor(n))
  const result: T[] = []
  for (let i = 0; i < count; i++) {
    result.push(iteratee(i))
  }
  return result
}

export function sample(collection: string): string | undefined
export function sample<T>(collection: readonly T[]): T | undefined
export function sample<T>(collection: string | readonly T[]): string | T | undefined {
  if (collection.length === 0) {
    return undefined
  }
  const index = Math.floor(Math.random() * collection.length)
  return collection[index]
}

export function shuffle<T>(array: readonly T[]): T[] {
  const result = [...array]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const current = result[i]
    const target = result[j]
    if (current !== undefined && target !== undefined) {
      result[i] = target
      result[j] = current
    }
  }
  return result
}
