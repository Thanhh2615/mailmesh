import type { AxiosError } from 'axios'
import type { Logger, SmvmailListResponse } from '../../contracts'
import { noopLogger } from '../../contracts'
import { HttpError } from '../../http'
import { MailSmvmailHttpClient } from './http'

function extractSmvmailError(error: unknown): {
  status: number | undefined
  data: unknown
  message: string | undefined
} {
  const response = error instanceof HttpError
    ? error.originalError?.response
    : (error as AxiosError | undefined)?.response
  return {
    status: error instanceof HttpError ? error.statusCode : response?.status,
    data: response?.data,
    message: error instanceof Error ? error.message : undefined,
  }
}

export class MailSmvmail {
  readonly #client: MailSmvmailHttpClient
  readonly #logger: Logger

  constructor(logger: Logger = noopLogger) {
    this.#logger = logger
    this.#client = MailSmvmailHttpClient.get()
  }

  public async listDomain(): Promise<string[]> {
    return ['smvmail.com']
  }

  public async listMessage(mail: string): Promise<SmvmailListResponse> {
    const fallback: SmvmailListResponse = {
      data: {
        docs: [],
        totalDocs: 0,
        limit: 0,
        totalPages: 0,
        page: 0,
      },
    }

    const normalizedMail = (mail ?? '').trim()
    if (!normalizedMail) {
      return fallback
    }

    const params = new URLSearchParams({
      page: '1',
      q: '',
      email: normalizedMail,
    })

    try {
      const response = (await this.#client.http.get(`/email?${params.toString()}`)) as
        | SmvmailListResponse
        | undefined

      if (!response?.data?.docs) {
        this.#logger.warn('[Smvmail.listMessage] Unexpected response shape', {
          mail: normalizedMail,
          response,
        })
        return fallback
      }

      return response
    } catch (error) {
      this.#logger.warn('[Smvmail.listMessage] API failed', {
        mail: normalizedMail,
        ...extractSmvmailError(error),
      })
    }

    return fallback
  }

  public async infoMessage(messageId: string): Promise<string> {
    const normalizedId = (messageId ?? '').trim()
    if (!normalizedId) {
      return ''
    }

    try {
      const response = (await this.#client.http.get(
        `/email/${encodeURIComponent(normalizedId)}`,
      )) as
        | {
            data?: {
              html?: string | null
              text?: string | null
            }
            html?: string | null
            text?: string | null
          }
        | string
        | undefined

      if (typeof response === 'string') {
        return response
      }

      return response?.data?.html || response?.data?.text || response?.html || response?.text || ''
    } catch (error) {
      this.#logger.warn('[Smvmail.infoMessage] API failed', {
        messageId: normalizedId,
        ...extractSmvmailError(error),
      })
    }

    return ''
  }
}
