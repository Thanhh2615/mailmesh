import type { TempMailProvider } from '../../contracts'
import { TEMP_MAIL_SITES } from '../../contracts'
import { getCodeFromHtml } from '../../utils'
import {
  FVIAINBOXES_MAX_CANDIDATES_PER_POLL,
  type Fviainboxes,
  isFviainboxesMessageUnread,
  isMicrosoftSender,
  parseEmailParts,
  sortFviainboxesMessages,
} from '../fviainboxes'

export class FviainboxesAdapter implements TempMailProvider {
  readonly site = TEMP_MAIL_SITES.FVIAINBOXES
  readonly #fviainboxes: Fviainboxes

  constructor(fviainboxes: Fviainboxes) {
    this.#fviainboxes = fviainboxes
  }

  async listDomains(): Promise<string[]> {
    const result = await this.#fviainboxes.listDomain()
    return result.result || []
  }

  async getOtpCode(email: string): Promise<string | undefined> {
    const parsed = parseEmailParts(email)
    if (!parsed) {
      return undefined
    }
    const { username, domain } = parsed

    const { result: messages = [] } = await this.#fviainboxes.getListMessages({ domain, username })
    const sorted = sortFviainboxesMessages(messages).filter(
      (m) => Boolean(m?.id) && isMicrosoftSender(m.from),
    )
    const prioritized = [
      ...sorted.filter((m) => isFviainboxesMessageUnread(m)),
      ...sorted.filter((m) => !isFviainboxesMessageUnread(m)),
    ].slice(0, FVIAINBOXES_MAX_CANDIDATES_PER_POLL)

    for (const message of prioritized) {
      const body = await this.#fviainboxes.getMessage({
        username,
        domain,
        messageId: message.id,
      })
      const code = getCodeFromHtml(body)
      if (code) {
        return code
      }
    }

    return undefined
  }
}
