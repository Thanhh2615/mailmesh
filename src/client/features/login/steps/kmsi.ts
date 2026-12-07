import type { AxiosInstance, AxiosResponse } from 'axios'
import type {
  ClientConnectionOptions,
  Logger,
  LoginFlowData,
  LoginStatus,
} from '../../../../contracts'
import { LOGIN_STATUS } from '../../../../contracts'
import { mergeCookies, updateLoginDataCookies } from '../../../shared/cookie'
import { extractFlowToken, extractUrlPost } from '../../../shared/flow-token'

const HTML_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
const HOP_LIMIT = 12

export interface KmsiResult {
  status: LoginStatus
  message: string
  isSuccess: boolean
  cookies?: string | undefined
  redirectUrl?: string | undefined
}

export async function handleKmsiConfirmation(
  client: AxiosInstance,
  logger: Logger,
  html: string,
  loginData: LoginFlowData,
  options?: ClientConnectionOptions,
): Promise<KmsiResult> {
  const result: KmsiResult = {
    status: LOGIN_STATUS.ERROR,
    message: '',
    isSuccess: false,
  }

  try {
    const flowToken = extractFlowToken(html)
    if (!flowToken) {
      result.message = 'Failed to extract flow token from KMSI page'
      return result
    }

    const urlPost
      = extractUrlPost(html)
        || `/ppsecure/post.srf?mkt=en-US&uaid=${loginData.uaid}&pid=0&opid=${loginData.opId}`

    const formData = new URLSearchParams({
      PPFT: flowToken,
      canary: '',
      LoginOptions: '1',
      type: '28',
      hpgrequestid: '',
      ctx: '',
    })

    const headers: Record<string, string> = {
      Accept: HTML_ACCEPT,
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: 'https://login.live.com',
      Referer: 'https://login.live.com/ppsecure/post.srf',
    }

    if (loginData.cookies) {
      headers.Cookie = loginData.cookies
    }

    const response = await client.post(urlPost, formData.toString(), {
      timeout: options?.timeout || 30000,
      headers,
      responseType: 'text',
      maxRedirects: 0,
      validateStatus: (status: number) => status < 400,
    })

    updateLoginDataCookies(loginData, response)
    result.cookies = loginData.cookies

    if (response.status === 302) {
      result.status = LOGIN_STATUS.SUCCESS
      result.message = 'Login successful'
      result.isSuccess = true
      result.redirectUrl = (response.headers.location as string | undefined) || ''
      return result
    }

    result.message = 'KMSI confirmation did not redirect'
    return result
  } catch (error) {
    logger.warn('[handleKmsiConfirmation] Failed', {
      message: error instanceof Error ? error.message : String(error),
    })
    result.message = error instanceof Error ? error.message : 'Unknown error'
    return result
  }
}

interface ServerDataLite {
  sFT?: string | undefined
  sUnauthSessionID?: string | undefined
  urlPost?: string | undefined
}

function parseServerData(html: string): ServerDataLite | null {
  const m = html.match(/var ServerData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/)
  if (!m?.[1]) {
    return null
  }
  try {
    return JSON.parse(m[1]) as ServerDataLite
  } catch {
    return null
  }
}

export function isServerDataKmsi(html: string): boolean {
  if (!/var ServerData\s*=/.test(html)) {
    return false
  }
  return (
    /\bkmsi\b/i.test(html) || html.includes('Stay signed in') || /"autoPost"\s*:\s*true/.test(html)
  )
}

function extractAutoSubmitBodyInputs(body: string): Record<string, string> {
  const inputs: Record<string, string> = {}
  const re = /<input[^>]+name=["']([^"']+)["'][^>]+value=["']([^"']*)["']/gi
  for (let m = re.exec(body); m !== null; m = re.exec(body)) {
    if (m[1]) {
      inputs[m[1]] = m[2] ?? ''
    }
  }
  return inputs
}

interface KmsiHopOutcome {
  done: boolean
  result?: { isSuccess: boolean; cookies: string; redirectUrl?: string }
  curResp: AxiosResponse
  curUrl: string
  curCookies: string
}

async function stepKmsiHop(
  client: AxiosInstance,
  curResp: AxiosResponse,
  curUrl: string,
  curCookies: string,
): Promise<KmsiHopOutcome> {
  if (curResp.status >= 300 && curResp.status < 400 && curResp.headers.location) {
    const loc = curResp.headers.location as string
    const abs = loc.startsWith('http') ? loc : new URL(loc, curUrl).toString()
    if (!abs.includes('login.live.com')) {
      return {
        done: true,
        result: { isSuccess: true, cookies: curCookies, redirectUrl: abs },
        curResp,
        curUrl,
        curCookies,
      }
    }
    const nextResp = await client.get(abs, {
      headers: { Accept: HTML_ACCEPT, Cookie: curCookies },
      responseType: 'text',
      maxRedirects: 0,
      validateStatus: (s: number) => s < 400,
    })
    return {
      done: false,
      curResp: nextResp,
      curUrl: abs,
      curCookies: mergeCookies(curCookies, nextResp),
    }
  }

  const body = typeof curResp.data === 'string' ? curResp.data : ''
  const action = body.match(/<form[^>]+action=["']([^"']+)["']/i)?.[1]
  if (!action || !/onload\s*=\s*["'][^"']*submit/i.test(body)) {
    return { done: true, curResp, curUrl, curCookies }
  }

  const inputs = extractAutoSubmitBodyInputs(body)
  const target = action.startsWith('http') ? action : new URL(action, curUrl).toString()
  const nextResp = await client.post(target, new URLSearchParams(inputs).toString(), {
    headers: {
      Accept: HTML_ACCEPT,
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: curCookies,
    },
    responseType: 'text',
    maxRedirects: 0,
    validateStatus: (s: number) => s < 400,
  })
  return {
    done: false,
    curResp: nextResp,
    curUrl: target,
    curCookies: mergeCookies(curCookies, nextResp),
  }
}

async function followKmsiChain(
  client: AxiosInstance,
  initialResp: AxiosResponse,
  initialUrl: string,
  initialCookies: string,
): Promise<{ isSuccess: boolean; cookies: string; redirectUrl?: string }> {
  let curResp = initialResp
  let curUrl = initialUrl
  let curCookies = initialCookies

  for (let hop = 0; hop < HOP_LIMIT; hop++) {
    const hopOut = await stepKmsiHop(client, curResp, curUrl, curCookies)
    curResp = hopOut.curResp
    curUrl = hopOut.curUrl
    curCookies = hopOut.curCookies
    if (hopOut.result) {
      return hopOut.result
    }
    if (hopOut.done) {
      break
    }
  }

  return { isSuccess: Boolean(curCookies), cookies: curCookies }
}

export async function settleServerDataKmsi(
  client: AxiosInstance,
  html: string,
  cookies: string,
): Promise<{ isSuccess: boolean; cookies: string; redirectUrl?: string | undefined }> {
  const sd = parseServerData(html)
  if (!sd?.urlPost || !sd.sFT) {
    return { isSuccess: false, cookies }
  }

  let curCookies = cookies
  const curUrl = sd.urlPost
  const curResp = await client.post(
    sd.urlPost,
    new URLSearchParams({
      PPFT: sd.sFT,
      canary: '',
      LoginOptions: '1',
      type: '28',
      hpgrequestid: '',
      ctx: '',
    }).toString(),
    {
      headers: {
        Accept: HTML_ACCEPT,
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: 'https://login.live.com',
        Referer: 'https://login.live.com/ppsecure/post.srf',
        Cookie: curCookies,
      },
      responseType: 'text',
      maxRedirects: 0,
      validateStatus: (s: number) => s < 400,
    },
  )
  curCookies = mergeCookies(curCookies, curResp)
  return followKmsiChain(client, curResp, curUrl, curCookies)
}
