import type { AxiosInstance } from 'axios'
import { mergeCookies } from './cookie'

export interface FollowRedirectsResult {
  html: string
  finalUrl: string
  finalStatus: number
  cookies: string
}

const BROWSER_GET_HEADERS = {
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Upgrade-Insecure-Requests': '1',
}

/**
 * Perform manual redirect traversal (`maxRedirects: 0`) so cookies from every hop
 * (including account.live.com trust markers) are merged cleanly.
 */
export async function followRedirects(
  client: AxiosInstance,
  startUrl: string,
  cookies: string,
  maxHops: number = 15,
): Promise<FollowRedirectsResult> {
  let currentUrl = startUrl
  let html = ''
  let finalUrl = ''
  let finalStatus = 0
  let curCookies = cookies

  for (let hop = 0; hop < maxHops; hop++) {
    const resp = await client.get(currentUrl, {
      headers: { ...BROWSER_GET_HEADERS, Cookie: curCookies },
      maxRedirects: 0,
      validateStatus: (s: number) => s < 400,
      responseType: 'text',
    })

    curCookies = mergeCookies(curCookies, resp)

    const location = resp.headers.location as string | undefined
    if (resp.status >= 300 && resp.status < 400 && location) {
      currentUrl = location.startsWith('http') ? location : new URL(location, currentUrl).toString()
      continue
    }

    html = typeof resp.data === 'string' ? resp.data : JSON.stringify(resp.data)
    finalUrl = currentUrl
    finalStatus = resp.status
    break
  }

  return { html, finalUrl, finalStatus, cookies: curCookies }
}
