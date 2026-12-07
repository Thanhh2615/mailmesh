import { describe, expect, it } from 'vitest'
import {
  extractFlowDataFromHtml,
  extractFlowToken,
  extractUrlPost,
} from '../../../../src/client/shared/flow-token'
import type { LoginFlowData } from '../../../../src/contracts'

describe('flow-token-parser', () => {
  describe('extractFlowToken', () => {
    it('extracts token from sFT JSON property', () => {
      const html = 'var config={"sFT":"someFlowToken123","other":"value"};'
      expect(extractFlowToken(html)).toBe('someFlowToken123')
    })

    it('extracts token from sFTTag hidden input', () => {
      const html = '"sFTTag":"<input type=\\"hidden\\" name=\\"PPFT\\" value=\\"tokenFromTag\\"/>"'
      expect(extractFlowToken(html)).toBe('tokenFromTag')
    })

    it('returns null when neither sFT nor sFTTag found', () => {
      const html = '<html><body>No tokens here</body></html>'
      expect(extractFlowToken(html)).toBeNull()
    })

    it('handles sFT with spaces around colon', () => {
      const html = '"sFT" : "tokenValue"'
      expect(extractFlowToken(html)).toBe('tokenValue')
    })

    it('prefers sFT over sFTTag when both present', () => {
      const html
        = '"sFT":"directToken","sFTTag":"<input type=\\"hidden\\" name=\\"PPFT\\" value=\\"tagToken\\"/>"'
      expect(extractFlowToken(html)).toBe('directToken')
    })
  })

  describe('extractUrlPost', () => {
    it('extracts URL from urlPost JSON property', () => {
      const html = 'var config={"urlPost":"https://login.live.com/ppsecure/post.srf","other":"x"};'
      expect(extractUrlPost(html)).toBe('https://login.live.com/ppsecure/post.srf')
    })

    it('returns null when urlPost not found', () => {
      const html = '<html><body>No url post here</body></html>'
      expect(extractUrlPost(html)).toBeNull()
    })

    it('handles urlPost with spaces around colon', () => {
      const html = '"urlPost" : "https://example.com/post"'
      expect(extractUrlPost(html)).toBe('https://example.com/post')
    })
  })

  describe('extractFlowDataFromHtml', () => {
    const baseFlowData: LoginFlowData = {
      flowToken: 'oldToken',
      uaid: 'test-uaid',
      opId: 'test-opId',
      cookies: 'existing=cookie',
      urlPost: 'https://old.url/post',
    }

    it('updates flowToken and urlPost from HTML', () => {
      const html = '"sFT":"newToken123","urlPost":"https://new.url/post"'
      const result = extractFlowDataFromHtml(html, baseFlowData)
      expect(result?.flowToken).toBe('newToken123')
      expect(result?.urlPost).toBe('https://new.url/post')
    })

    it('keeps current flowToken if not found in HTML', () => {
      const html = '"urlPost":"https://new.url/post"'
      const result = extractFlowDataFromHtml(html, baseFlowData)
      expect(result?.flowToken).toBe('oldToken')
    })

    it('keeps current urlPost if not found in HTML', () => {
      const html = '"sFT":"newToken123"'
      const result = extractFlowDataFromHtml(html, baseFlowData)
      expect(result?.urlPost).toBe('https://old.url/post')
    })

    it('returns updated LoginFlowData with spread of currentData', () => {
      const html = '"sFT":"newToken"'
      const result = extractFlowDataFromHtml(html, baseFlowData)
      expect(result?.uaid).toBe('test-uaid')
      expect(result?.opId).toBe('test-opId')
      expect(result?.cookies).toBe('existing=cookie')
      expect(result?.flowToken).toBe('newToken')
    })
  })
})
