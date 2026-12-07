import type { TempMailProvider } from '../../contracts'
import { TEMP_MAIL_SITES } from '../../contracts'
import { getCodeFromHtml } from '../../utils'
import type { MailInboxes } from '../inboxes'

export class InboxesAdapter implements TempMailProvider {
  readonly site = TEMP_MAIL_SITES.INBOXES
  readonly #inboxes: MailInboxes

  constructor(inboxes: MailInboxes) {
    this.#inboxes = inboxes
  }

  async listDomains(): Promise<string[]> {
    const domains = await this.#inboxes.listDomain()
    return domains.map((d) => d.qdn)
  }

  async getOtpCode(email: string): Promise<string | undefined> {
    const messages = await this.#inboxes.getListMessageInboxes(email)
    const message = messages.find((m) => m.from?.includes('.microsoft.com'))

    if (!message?.uid) {
      return undefined
    }

    const { html } = await this.#inboxes.getMessage(message.uid)
    const code = getCodeFromHtml(html)

    if (code) {
      for (const msg of messages) {
        await this.#inboxes.removeMessage(msg.uid).catch(() => {})
      }
    }

    return code
  }
}
