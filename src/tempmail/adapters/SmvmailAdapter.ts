import type { TempMailProvider } from '../../contracts'
import { TEMP_MAIL_SITES } from '../../contracts'
import { getCodeFromHtml } from '../../utils'
import type { MailSmvmail } from '../smvmail'

export class SmvmailAdapter implements TempMailProvider {
  readonly site = TEMP_MAIL_SITES.SMVMAIL
  readonly #smvmail: MailSmvmail

  constructor(smvmail: MailSmvmail) {
    this.#smvmail = smvmail
  }

  async listDomains(): Promise<string[]> {
    return this.#smvmail.listDomain()
  }

  async getOtpCode(email: string): Promise<string | undefined> {
    const messages = await this.#smvmail.listMessage(email)
    const sortedDocs = [...(messages.data?.docs ?? [])].sort(
      (a, b) =>
        (Date.parse(b.createdAt || b.date || '') || 0)
        - (Date.parse(a.createdAt || a.date || '') || 0),
    )

    for (const message of sortedDocs) {
      if (!message.from?.toLowerCase().includes('microsoft.com')) {
        continue
      }

      const code
        = (message.html ? getCodeFromHtml(message.html) : undefined)
          ?? (message.text ? getCodeFromHtml(message.text) : undefined)
          ?? (!message.html && message._id
            ? getCodeFromHtml(await this.#smvmail.infoMessage(message._id))
            : undefined)

      if (code) {
        return code
      }
    }

    return undefined
  }
}
