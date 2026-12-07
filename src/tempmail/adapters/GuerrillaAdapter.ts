import type { TempMailProvider } from '../../contracts'
import { TEMP_MAIL_SITES } from '../../contracts'
import { getCodeFromHtml } from '../../utils'
import type { MailGuerrilla } from '../guerrilla'

export class GuerrillaAdapter implements TempMailProvider {
  readonly site = TEMP_MAIL_SITES.GUERRILLA
  readonly #guerrilla: MailGuerrilla

  constructor(guerrilla: MailGuerrilla) {
    this.#guerrilla = guerrilla
  }

  async listDomains(): Promise<string[]> {
    return this.#guerrilla.listDomain()
  }

  async getOtpCode(email: string): Promise<string | undefined> {
    const emailUser = email.split('@')[0]
    if (!emailUser) {
      return undefined
    }

    const session = await this.#guerrilla.getEmailAddress()
    if (!session.sid_token) {
      return undefined
    }
    await this.#guerrilla.setEmailUser(emailUser, session.sid_token)

    const { list } = await this.#guerrilla.getEmailList(session.sid_token)
    const first = list?.[0]
    if (!first?.mail_id) {
      return undefined
    }

    const mail = await this.#guerrilla.fetchEmail(first.mail_id, session.sid_token)
    return getCodeFromHtml(mail.mail_body || '')
  }
}
