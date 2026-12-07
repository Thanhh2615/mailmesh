import { describe, expect, it } from 'vitest'
import {
  getPath,
  isEmpty,
  randomInt,
  remove,
  sample,
  shuffle,
  times,
} from '../../../src/utils/collection'

describe('collection utils (lodash replacements)', () => {
  describe('isEmpty', () => {
    it('handles nullish, primitives, collections, and objects like lodash', () => {
      expect(isEmpty(null)).toBe(true)
      expect(isEmpty(undefined)).toBe(true)
      expect(isEmpty('')).toBe(true)
      expect(isEmpty('abc')).toBe(false)
      expect(isEmpty([])).toBe(true)
      expect(isEmpty([1])).toBe(false)
      expect(isEmpty({})).toBe(true)
      expect(isEmpty({ a: 1 })).toBe(false)
      expect(isEmpty(new Map())).toBe(true)
      expect(isEmpty(new Map([['a', 1]]))).toBe(false)
      expect(isEmpty(new Set())).toBe(true)
      expect(isEmpty(new Set([1]))).toBe(false)
      expect(isEmpty(0)).toBe(true)
      expect(isEmpty(true)).toBe(true)
    })
  })

  describe('remove', () => {
    it('mutates array in place and returns removed items', () => {
      const items = [1, 2, 3, 4, 5]
      const removed = remove(items, (n) => n % 2 === 0)
      expect(removed).toEqual([2, 4])
      expect(items).toEqual([1, 3, 5])
    })
  })

  describe('getPath', () => {
    it('reads nested dot and bracket paths and falls back to defaultValue', () => {
      const data = { a: [{ b: { c: 42 } }], items: ['x', 'y'] }
      expect(getPath(data, 'a[0].b.c')).toBe(42)
      expect(getPath(data, ['items', 1])).toBe('y')
      expect(getPath(data, 'a[2].b.c', 'fallback')).toBe('fallback')
      expect(getPath(null, 'a.b', 'missing')).toBe('missing')
    })
  })

  describe('randomInt', () => {
    it('returns integers inclusively within bounds and handles reversed bounds', () => {
      for (let i = 0; i < 40; i++) {
        const val = randomInt(3, 5)
        expect(val).toBeGreaterThanOrEqual(3)
        expect(val).toBeLessThanOrEqual(5)
        expect(Number.isInteger(val)).toBe(true)

        const swapped = randomInt(5, 3)
        expect(swapped).toBeGreaterThanOrEqual(3)
        expect(swapped).toBeLessThanOrEqual(5)

        const single = randomInt(2)
        expect(single).toBeGreaterThanOrEqual(0)
        expect(single).toBeLessThanOrEqual(2)
      }
      expect(randomInt(7, 7)).toBe(7)
    })
  })

  describe('times, sample, shuffle', () => {
    it('executes iteratee n times', () => {
      expect(times(4, (i) => i * 2)).toEqual([0, 2, 4, 6])
      expect(times(0, (i) => i)).toEqual([])
    })

    it('samples elements from arrays and strings', () => {
      expect(sample([])).toBeUndefined()
      expect(sample('')).toBeUndefined()
      expect(['a', 'b']).toContain(sample(['a', 'b']))
      expect('xy').toContain(sample('xy'))
    })

    it('shuffles without mutating original array', () => {
      const original = [1, 2, 3, 4, 5, 6]
      const out = shuffle(original)
      expect(original).toEqual([1, 2, 3, 4, 5, 6])
      expect([...out].sort((a, b) => a - b)).toEqual(original)
    })
  })
})
