import type { AxiosError } from 'axios'
import type {
  HydraCollection,
  Logger,
  MailTmAccountResponse,
  MailTmCreateAccountPayload,
  MailTmDomain,
  MailTmMessage,
  MailTmMessageInfo,
  MailTmTokenResponse,
} from '../../contracts'
import { noopLogger } from '../../contracts'
import { MailTmHttpClient } from './http'

function extractErrorMeta(error: unknown): {
  status: number | undefined
  data: unknown
  message: string | undefined
} {
  const axiosError = error as AxiosError | undefined
  return {
    status: axiosError?.response?.status,
    data: axiosError?.response?.data,
    message: error instanceof Error ? error.message : undefined,
  }
}

export class MailTm {
  readonly #client: MailTmHttpClient
  readonly #logger: Logger

  constructor(logger: Logger = noopLogger) {
    this.#logger = logger
    this.#client = MailTmHttpClient.get()
  }

  public async listDomain(): Promise<HydraCollection<MailTmDomain>> {
    try {
      return await this.#client.http.get('/domains')
    } catch (error) {
      this.#logger.warn('[MailTm.listDomain] API failed', extractErrorMeta(error))
    }

    return { '@context': '', '@id': '', '@type': '', 'hydra:totalItems': 0, 'hydra:member': [] }
  }

  public async createAccount(data: MailTmCreateAccountPayload): Promise<MailTmAccountResponse> {
    try {
      return await this.#client.http.post('/accounts', data)
    } catch (error) {
      this.#logger.warn('[MailTm.createAccount] API failed', {
        address: data?.address,
        ...extractErrorMeta(error),
      })
    }

    return {
      '@context': '',
      '@id': '',
      '@type': '',
      id: '',
      createdAt: '',
      address: '',
      quota: 0,
      used: 0,
      isDisabled: false,
      isDeleted: false,
      updatedAt: '',
    }
  }

  public async getTokenAccount(data: MailTmCreateAccountPayload): Promise<MailTmTokenResponse> {
    try {
      return await this.#client.http.post('/token', data)
    } catch (error) {
      this.#logger.warn('[MailTm.getTokenAccount] API failed', {
        address: data?.address,
        ...extractErrorMeta(error),
      })
    }

    return { token: '', id: '' }
  }

  public async listMessage(token: string): Promise<HydraCollection<MailTmMessage>> {
    try {
      return await this.#client.http.get('/messages', {
        headers: { Authorization: `Bearer ${token}` },
      })
    } catch (error) {
      this.#logger.warn('[MailTm.listMessage] API failed', extractErrorMeta(error))
    }

    return { '@context': '', '@id': '', '@type': '', 'hydra:totalItems': 0, 'hydra:member': [] }
  }

  public async infoMessage(idMessage: string, token: string): Promise<MailTmMessageInfo> {
    try {
      return await this.#client.http.get(`/messages/${idMessage}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    } catch (error) {
      this.#logger.warn('[MailTm.infoMessage] API failed', {
        idMessage,
        ...extractErrorMeta(error),
      })
    }

    return {
      '@id': '',
      '@type': '',
      id: '',
      createdAt: '',
      size: 0,
      hasAttachments: false,
      to: [],
      subject: '',
      text: '',
      retention: false,
      retentionDate: '',
      downloadUrl: '',
      from: { name: '', address: '' },
      intro: '',
      seen: false,
      isDeleted: false,
      html: [],
      msgid: '',
      updatedAt: '',
      verifications: [],
    }
  }

  public async deleteMessage(idMessage: string, token: string): Promise<void> {
    try {
      return await this.#client.http.delete(`/messages/${idMessage}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    } catch (error) {
      this.#logger.warn('[MailTm.deleteMessage] API failed', {
        idMessage,
        ...extractErrorMeta(error),
      })
    }
  }
}
