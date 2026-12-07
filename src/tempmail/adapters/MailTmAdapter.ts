import type { TempMailProvider } from '../../contracts'
import { TEMP_MAIL_SITES } from '../../contracts'
import { getCodeFromHtml } from '../../utils'
import type { MailTm } from '../mailtm'

export class MailTmAdapter implements TempMailProvider {
  readonly site = TEMP_MAIL_SITES.MAIL_TM
  readonly #mailTm: MailTm

  constructor(mailTm: MailTm) {
    this.#mailTm = mailTm
  }

  async listDomains(): Promise<string[]> {
    const result = await this.#mailTm.listDomain()
    return result['hydra:member']?.map((d) => d.domain) || []
  }

  async getOtpCode(email: string, password?: string): Promise<string | undefined> {
    if (!password) {
      return undefined
    }

    const tokenResult = await this.#mailTm.getTokenAccount({ address: email, password })
    if (!tokenResult?.token) {
      return undefined
    }

    const messages = await this.#mailTm.listMessage(tokenResult.token)
    const message = messages?.['hydra:member']?.[0]

    if (!message?.['@id']) {
      return undefined
    }

    const info = await this.#mailTm.infoMessage(message['@id'], tokenResult.token)
    const code = getCodeFromHtml(info.html?.join('') || '')

    if (code) {
      for (const msg of messages?.['hydra:member'] || []) {
        await this.#mailTm.deleteMessage(msg['@id'], tokenResult.token).catch(() => {})
      }
    }

    return code
  }
}
