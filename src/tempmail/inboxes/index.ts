import type { AxiosError } from 'axios'
import type {
  Logger,
  MailInboxesActiveStatus,
  MailInboxesDeleteResponse,
  MailInboxesDomainItem,
  MailInboxesMessageDetail,
  MailInboxesMessageItem,
  ProxyConfig,
} from '../../contracts'
import { noopLogger } from '../../contracts'
import { HttpError } from '../../http'
import { maskSecret } from '../../utils'
import { MailInboxesHttpClient } from './http'

function extractErrorFields(error: unknown): {
  status: number | undefined
  data: unknown
  message: string | undefined
} {
  if (error instanceof HttpError) {
    return {
      status: error.statusCode ?? error.originalError?.response?.status,
      data: error.originalError?.response?.data,
      message: error.message,
    }
  }
  const axiosError = error as AxiosError | undefined
  return {
    status: axiosError?.response?.status,
    data: axiosError?.response?.data,
    message: error instanceof Error ? error.message : undefined,
  }
}

export class MailInboxes {
  readonly #client: MailInboxesHttpClient
  readonly #logger: Logger

  constructor(logger: Logger = noopLogger) {
    this.#logger = logger
    this.#client = MailInboxesHttpClient.get(this.#logger)
  }

  public setKey(key: string, proxyConfig?: ProxyConfig): void {
    this.#logger.info('[MailInboxes] setKey', { key: maskSecret(key) })
    this.#client.setKey(key, proxyConfig)
  }

  public async activeInbox(mail: string): Promise<MailInboxesActiveStatus> {
    try {
      return await this.#client.http.post(`inboxes/${mail}`)
    } catch (error) {
      this.#logger.warn('[MailInboxes.activeInbox] API failed', {
        mail,
        ...extractErrorFields(error),
      })
    }

    return { activated: false }
  }

  public async getListMessageInboxes(mail: string): Promise<MailInboxesMessageItem[]> {
    try {
      return await this.#client.http.get(`inboxes/${mail}`)
    } catch (error) {
      this.#logger.warn('[MailInboxes.getListMessageInboxes] API failed', {
        mail,
        ...extractErrorFields(error),
      })
    }

    return []
  }

  public async getMessage(messageId: string): Promise<MailInboxesMessageDetail> {
    try {
      return await this.#client.http.get(`messages/${messageId}`)
    } catch (error) {
      this.#logger.warn('[MailInboxes.getMessage] API failed', {
        messageId,
        ...extractErrorFields(error),
      })
    }

    return {
      text: '',
      html: '',
      attachments: [],
      uid: '',
      created_at: '',
      created_at_epoch: 0,
      from: '',
      to: '',
      subject: '',
    }
  }

  public async removeMessage(messageId: string): Promise<MailInboxesDeleteResponse> {
    try {
      return await this.#client.http.delete(`messages/${messageId}`)
    } catch (error) {
      this.#logger.warn('[MailInboxes.removeMessage] API failed', {
        messageId,
        ...extractErrorFields(error),
      })
    }

    return { deleted: false }
  }

  public async deleteInbox(inboxId: string): Promise<MailInboxesDeleteResponse> {
    try {
      return await this.#client.http.delete(`inboxes/${inboxId}`)
    } catch (error) {
      this.#logger.warn('[MailInboxes.deleteInbox] API failed', {
        inboxId,
        ...extractErrorFields(error),
      })
    }

    return { deleted: false }
  }

  public async listDomain(): Promise<MailInboxesDomainItem[]> {
    try {
      return await this.#client.http.get('domains')
    } catch (error) {
      this.#logger.warn('[MailInboxes.listDomain] API failed', extractErrorFields(error))
    }

    return []
  }
}
