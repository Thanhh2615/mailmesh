import type { AxiosResponse } from 'axios'
import type { LoginFlowData } from '../../contracts'

function putCookie(jar: Map<string, string>, pair: string): void {
  const s = pair.trim()
  if (!s) {
    return
  }
  const i = s.indexOf('=')
  const name = (i >= 0 ? s.slice(0, i) : s).trim()
  if (!name) {
    return
  }
  jar.set(name, i >= 0 ? s.slice(i + 1) : '')
}

/**
 * Merge Set-Cookie headers into an existing Cookie header string, deduplicating
 * by cookie name so newest values overwrite stale placeholders in place.
 */
export function mergeCookies(existing: string, response: AxiosResponse): string {
  const setCookie = response.headers['set-cookie']
  if (!setCookie || !Array.isArray(setCookie) || setCookie.length === 0) {
    return existing
  }
  const jar = new Map<string, string>()
  for (const pair of existing.split(';')) {
    putCookie(jar, pair)
  }
  for (const raw of setCookie) {
    putCookie(jar, String(raw).split(';')[0] ?? '')
  }
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ')
}

export function updateLoginDataCookies(loginData: LoginFlowData, response: AxiosResponse): void {
  loginData.cookies = mergeCookies(loginData.cookies, response)
}
