import type * as nodeFs from 'node:fs'
import type { AxiosInstance } from 'axios'

const seqMap = new WeakMap<object, number>()
const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-rapidapi-key',
  'canary',
])
const SENSITIVE_BODY_FIELDS = new Set([
  'passwd',
  'password',
  'oldpassword',
  'onetimetoken',
  'apicanary',
  'userticket',
  'flowtoken',
  'ppft',
  'client_secret',
  'refresh_token',
  'access_token',
  'id_token',
  'otc',
])
const QUERY_SECRET_RE
  = /((?:^|&)[^=&]*?(?:passwd|password|oldpassword|onetimetoken|apicanary|userticket|flowtoken|ppft|client_secret|refresh_token|access_token|id_token|otc))=[^&]*/gi
const JSON_SECRET_RE
  = /("(?:passwd|password|oldpassword|onetimetoken|apicanary|userticket|flowtoken|ppft|client_secret|refresh_token|access_token|id_token|otc)"\s*:\s*)"(?:\\.|[^"\\])*"/gi

function redactHeaders(rawHeaders: unknown): Record<string, unknown> | undefined {
  if (!rawHeaders || typeof rawHeaders !== 'object') {
    return undefined
  }
  const source
    = 'toJSON' in rawHeaders && typeof (rawHeaders as { toJSON?: unknown }).toJSON === 'function'
      ? (rawHeaders as { toJSON: () => Record<string, unknown> }).toJSON()
      : (rawHeaders as Record<string, unknown>)

  const sanitized: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(source)) {
    sanitized[key] = SENSITIVE_HEADER_KEYS.has(key.toLowerCase()) ? '[REDACTED]' : value
  }
  return sanitized
}

function redactRecord(value: unknown, depth = 0): unknown {
  if (depth > 4 || !value || typeof value !== 'object') {
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactRecord(item, depth + 1))
  }
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SENSITIVE_BODY_FIELDS.has(k.toLowerCase())
      ? '[REDACTED]'
      : redactRecord(v, depth + 1)
  }
  return out
}

function formatTruncatedBody(v: unknown, max = 200_000): string {
  const raw = typeof v === 'string' ? v : JSON.stringify(redactRecord(v))
  if (!raw) {
    return ''
  }
  const safe = raw.replace(JSON_SECRET_RE, '$1"[REDACTED]"').replace(QUERY_SECRET_RE, '$1=[REDACTED]')
  return safe.length > max ? `${safe.slice(0, max)}…[truncated ${safe.length}]` : safe
}

/**
 * Diagnostic HTTP logger writing redacted per-request JSON traces with `0o600`
 * permissions when `MAILMESH_API_LOG` (or legacy `HMAIL_API_LOG`) is set.
 * Disabled by default in production.
 */
export function attachApiLogger(client: AxiosInstance, dir: string): void {
  let seq = 0
  let fsMod: typeof nodeFs | undefined

  const ensureDir = async (): Promise<typeof nodeFs> => {
    if (!fsMod) {
      fsMod = await import('node:fs')
      if (!fsMod.existsSync(dir)) {
        fsMod.mkdirSync(dir, { recursive: true, mode: 0o700 })
      }
    }
    return fsMod
  }

  const sanitizeUrl = (url: string): string =>
    url
      .replace(/^https?:\/\//, '')
      .replace(/[^\w.-]+/g, '_')
      .slice(0, 80)

  client.interceptors.request.use((config) => {
    seqMap.set(config, ++seq)
    return config
  })

  client.interceptors.response.use(
    async (response) => {
      try {
        const f = await ensureDir()
        const n = seqMap.get(response.config) ?? ++seq
        const url = (response.config.baseURL ?? '') + (response.config.url ?? '')
        const rec = {
          seq: n,
          ts: new Date().toISOString(),
          method: response.config.method?.toUpperCase(),
          url,
          requestHeaders: redactHeaders(response.config.headers),
          requestBody: formatTruncatedBody(response.config.data),
          status: response.status,
          responseHeaders: redactHeaders(response.headers),
          responseBody: formatTruncatedBody(response.data),
        }
        f.writeFileSync(
          `${dir}/${String(n).padStart(3, '0')}-${response.config.method ?? 'req'}-${sanitizeUrl(url)}.json`,
          JSON.stringify(rec, null, 2),
          { mode: 0o600 },
        )
      } catch {
        // Never break request flow on logger I/O errors
      }
      return response
    },
    async (error: {
      config?: Record<string, unknown>
      response?: { status?: number; data?: unknown }
      message?: string
    }) => {
      try {
        const cfg = error?.config
        if (cfg) {
          const f = await ensureDir()
          const n = seqMap.get(cfg) ?? ++seq
          const baseURL = typeof cfg.baseURL === 'string' ? cfg.baseURL : ''
          const reqUrl = typeof cfg.url === 'string' ? cfg.url : ''
          const method = typeof cfg.method === 'string' ? cfg.method : 'req'
          const url = baseURL + reqUrl
          const rec = {
            seq: n,
            ts: new Date().toISOString(),
            method: method.toUpperCase(),
            url,
            requestHeaders: redactHeaders(cfg.headers),
            requestBody: formatTruncatedBody(cfg.data),
            status: error?.response?.status ?? 'ERROR',
            responseBody: formatTruncatedBody(error?.response?.data ?? error?.message),
          }
          f.writeFileSync(
            `${dir}/${String(n).padStart(3, '0')}-${method}-${sanitizeUrl(url)}.json`,
            JSON.stringify(rec, null, 2),
            { mode: 0o600 },
          )
        }
      } catch {
        // Ignore logger I/O errors
      }
      return Promise.reject(error)
    },
  )
}
