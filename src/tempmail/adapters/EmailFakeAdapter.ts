import type { TempMailProvider } from '../../contracts'
import { TEMP_MAIL_SITES } from '../../contracts'
import { getCodeFromHtml } from '../../utils'
import type { MailEmailFake } from '../emailfake'

export class EmailFakeAdapter implements TempMailProvider {
  readonly site = TEMP_MAIL_SITES.EMAILFAKE
  readonly #emailFake: MailEmailFake

  constructor(emailFake: MailEmailFake) {
    this.#emailFake = emailFake
  }

  async listDomains(): Promise<string[]> {
    return this.#emailFake.listDomain()
  }

  async getOtpCode(email: string): Promise<string | undefined> {
    const [username, domain] = email.split('@')
    if (!username || !domain) {
      return undefined
    }

    await this.#emailFake.createInbox(username, domain)

    const messages = await this.#emailFake.listMessage()
    const first = messages[0]
    if (!first?.id) {
      return undefined
    }

    const html = await this.#emailFake.infoMessage(username, domain, first.id)
    return getCodeFromHtml(html)
  }
}
