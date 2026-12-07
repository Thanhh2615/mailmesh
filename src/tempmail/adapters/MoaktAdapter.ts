import type { TempMailProvider } from '../../contracts'
import { TEMP_MAIL_SITES } from '../../contracts'
import { getCodeFromHtml } from '../../utils'
import type { MailMoakt } from '../moakt'

export class MoaktAdapter implements TempMailProvider {
  readonly site = TEMP_MAIL_SITES.MOAKT
  readonly #moakt: MailMoakt

  constructor(moakt: MailMoakt) {
    this.#moakt = moakt
  }

  async listDomains(): Promise<string[]> {
    return this.#moakt.listDomain()
  }

  async getOtpCode(email: string): Promise<string | undefined> {
    const [username, domain] = email.split('@')
    if (!username || !domain) {
      return undefined
    }

    await this.#moakt.createInbox(username, domain)

    const messages = await this.#moakt.listMessage()
    const first = messages[0]
    if (!first?.id) {
      return undefined
    }

    const html = await this.#moakt.infoMessage(first.id)
    return getCodeFromHtml(html)
  }
}
