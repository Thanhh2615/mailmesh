import type { AxiosResponse } from 'axios'
import { describe, expect, it } from 'vitest'
import { mergeCookies, updateLoginDataCookies } from '../../../../src/client/shared/cookie'
import type { LoginFlowData } from '../../../../src/contracts'

function createMockResponse(setCookie?: string[]): Pick<AxiosResponse, 'headers'> {
  const headers: Record<string, unknown> = {}
  if (setCookie) {
    headers['set-cookie'] = setCookie
  }
  return { headers } as Pick<AxiosResponse, 'headers'>
}

describe('cookie-manager', () => {
  describe('mergeCookies', () => {
    it('merges new cookies from response', () => {
      const response = createMockResponse(['session=abc', 'token=xyz'])
      const result = mergeCookies('existing=val', response as AxiosResponse)
      expect(result).toBe('existing=val; session=abc; token=xyz')
    })

    it('strips cookie attributes after first semicolon', () => {
      const response = createMockResponse([
        'session=abc; Path=/; Secure; HttpOnly',
        'token=xyz; Domain=.example.com',
      ])
      const result = mergeCookies('old=cookie', response as AxiosResponse)
      expect(result).toBe('old=cookie; session=abc; token=xyz')
    })

    it('appends to existing cookies with "; " separator', () => {
      const response = createMockResponse(['new=value'])
      const result = mergeCookies('a=1; b=2', response as AxiosResponse)
      expect(result).toBe('a=1; b=2; new=value')
    })

    it('returns existing when no set-cookie header', () => {
      const response = createMockResponse()
      const result = mergeCookies('existing=cookie', response as AxiosResponse)
      expect(result).toBe('existing=cookie')
    })

    it('handles empty existing string without leading separator', () => {
      const response = createMockResponse(['session=abc', 'token=xyz'])
      const result = mergeCookies('', response as AxiosResponse)
      expect(result).toBe('session=abc; token=xyz')
    })
  })

  describe('updateLoginDataCookies', () => {
    it('updates loginData.cookies in place', () => {
      const loginData: LoginFlowData = {
        flowToken: 'token',
        uaid: 'uaid',
        opId: 'opId',
        cookies: 'old=cookie',
      }
      const response = createMockResponse(['new=value'])
      updateLoginDataCookies(loginData, response as AxiosResponse)
      expect(loginData.cookies).toBe('old=cookie; new=value')
    })

    it('mutates the loginData object directly', () => {
      const loginData: LoginFlowData = {
        flowToken: 'token',
        uaid: 'uaid',
        opId: 'opId',
        cookies: '',
      }
      const response = createMockResponse(['session=abc'])
      const originalRef = loginData
      updateLoginDataCookies(loginData, response as AxiosResponse)
      expect(originalRef).toBe(loginData)
      expect(originalRef.cookies).toBe('session=abc')
    })
  })
})
