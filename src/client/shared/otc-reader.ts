import type { TempMailSite } from '../../contracts'
import { TEMP_MAIL_SITES } from '../../contracts'
import type { TempMail } from '../../tempmail'
import {
  collectStaleFviainboxesIds,
  FVIAINBOXES_MAX_CANDIDATES_PER_POLL,
  isFviainboxesMessageUnread,
  parseEmailParts,
  sortFviainboxesMessages,
} from '../../tempmail/fviainboxes'
import { delay, stripOtpNoise } from '../../utils'

const BUILT_IN_TEMP_MAIL_SITES = new Set<string>(Object.values(TEMP_MAIL_SITES))

export interface PollOtcTempMailOptions {
  lengths?: number[] | undefined
  maxRetry?: number | undefined
  delayMs?: number | undefined
  preWaitMs?: number | undefined
  filterSenders?: string[] | undefined
  password?: string | undefined
  extraPatterns?: readonly RegExp[] | undefined
}

interface FviainboxesPollState {
  hasSnapshotted: boolean
  preExistingSeenIds: Set<string>
  usedIds: Set<string>
  skipPreExistingSeen: boolean
}

const DEFAULT_SENDERS = ['microsoft.com', 'accountprotection.microsoft.com', 'account-security']

export function extractOtcByLength(
  html: string,
  expectedLengths: number[] = [6, 7],
  extraPatterns: readonly RegExp[] = [],
): string | undefined {
  if (typeof html !== 'string' || !html.trim()) {
    return undefined
  }

  const text = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const labelledPatterns: readonly RegExp[] = [
    /\b(?:single-use code|verification code|security code|one-time code|code)(?: is)?(?:\s*[:：]\s*|\s+)(\d{6,8})\b/gi,
    ...extraPatterns,
  ]
  for (const pattern of labelledPatterns) {
    const globalPattern = pattern.global
      ? pattern
      : new RegExp(pattern.source, `${pattern.flags}g`)
    for (const match of text.matchAll(globalPattern)) {
      const candidate = match[1]
      if (candidate && expectedLengths.includes(candidate.length)) {
        return candidate
      }
    }
  }

  const sanitized = stripOtpNoise(text)
  for (const len of expectedLengths) {
    const standalone = sanitized.match(new RegExp(`\\b(\\d{${len}})\\b`))
    if (standalone?.[1]) {
      return standalone[1]
    }
  }
  return undefined
}

function createSenderMatcher(filterSenders: string[]): (from?: string) => boolean {
  const normalized = filterSenders.map((s) => s.toLowerCase())
  return (from?: string): boolean => {
    if (!from) {
      return false
    }
    const lower = from.toLowerCase()
    return normalized.some((s) => lower.includes(s))
  }
}

async function readFviainboxesHtml(
  tempMail: TempMail,
  email: string,
  matchSender: (from?: string) => boolean,
  expectedLengths: number[],
  fviaState?: FviainboxesPollState,
  extraPatterns: readonly RegExp[] = [],
): Promise<string | undefined> {
  const parsed = parseEmailParts(email)
  if (!parsed) {
    return undefined
  }
  const { username, domain } = parsed
  const { result = [] } = await tempMail.fviainboxes.getListMessages({ username, domain })
  const sorted = sortFviainboxesMessages(result)

  if (fviaState?.skipPreExistingSeen && !fviaState.hasSnapshotted && sorted.length > 0) {
    collectStaleFviainboxesIds(sorted, fviaState.preExistingSeenIds)
    fviaState.hasSnapshotted = true
  }

  const eligible = fviaState
    ? sorted.filter(
        (m) =>
          Boolean(m?.id)
          && !fviaState.usedIds.has(m.id)
          && (!fviaState.skipPreExistingSeen || !fviaState.preExistingSeenIds.has(m.id)),
      )
    : sorted

  const senderMatched = eligible.filter((m) => matchSender(m.from))
  const baseList = senderMatched.length > 0 ? senderMatched : eligible
  const candidates = [
    ...baseList.filter((m) => isFviainboxesMessageUnread(m)),
    ...baseList.filter((m) => !isFviainboxesMessageUnread(m)),
  ].slice(0, FVIAINBOXES_MAX_CANDIDATES_PER_POLL)

  let firstBody: string | undefined
  for (const msg of candidates) {
    if (!msg?.id) {
      continue
    }
    const body = await tempMail.fviainboxes.getMessage({
      username,
      domain,
      messageId: msg.id,
    })
    fviaState?.usedIds.add(msg.id)
    if (!body) {
      continue
    }
    firstBody ??= body
    if (extractOtcByLength(body, expectedLengths, extraPatterns)) {
      return body
    }
  }
  return firstBody
}

async function readSmvmailHtml(
  tempMail: TempMail,
  email: string,
  matchSender: (from?: string) => boolean,
): Promise<string | undefined> {
  const list = await tempMail.smvmail.listMessage(email)
  const docs = [...(list?.data?.docs ?? [])].sort(
    (a, b) =>
      (Date.parse(b?.createdAt || b?.date || '') || 0)
      - (Date.parse(a?.createdAt || a?.date || '') || 0),
  )
  const msg = docs.find((m) => matchSender(m.from)) ?? docs[0]
  if (!msg) {
    return undefined
  }
  return (
    msg.html || msg.text || (msg._id ? await tempMail.smvmail.infoMessage(msg._id) : '') || undefined
  )
}

async function readGuerrillaHtml(
  tempMail: TempMail,
  email: string,
  matchSender: (from?: string) => boolean,
): Promise<string | undefined> {
  const session = await tempMail.guerrilla.getEmailAddress()
  if (!session.sid_token) {
    return undefined
  }
  await tempMail.guerrilla.setEmailUser(email.split('@')[0] ?? '', session.sid_token)
  const { list } = await tempMail.guerrilla.getEmailList(session.sid_token)
  const msg = (list ?? []).find((m) => matchSender(m.mail_from)) ?? list?.[0]
  if (!msg?.mail_id) {
    return undefined
  }
  return (await tempMail.guerrilla.fetchEmail(msg.mail_id, session.sid_token)).mail_body
}

async function readMoaktHtml(
  tempMail: TempMail,
  email: string,
  matchSender: (from?: string) => boolean,
): Promise<string | undefined> {
  const [user = '', domain = ''] = email.split('@')
  await tempMail.moakt.createInbox(user, domain)
  const messages = await tempMail.moakt.listMessage()
  const msg = messages.find((m) => matchSender(m.from)) ?? messages[0]
  if (!msg?.id) {
    return undefined
  }
  return tempMail.moakt.infoMessage(msg.id)
}

async function readMailTmHtml(
  tempMail: TempMail,
  email: string,
  password?: string,
): Promise<string | undefined> {
  const token = (
    await tempMail.mailTm.getTokenAccount({ address: email, password: password ?? '' })
  ).token
  if (!token) {
    return undefined
  }
  const list = await tempMail.mailTm.listMessage(token)
  const msg = list['hydra:member']?.[0]
  if (!msg?.id) {
    return undefined
  }
  const info = await tempMail.mailTm.infoMessage(msg.id, token)
  return info.html?.join('') || info.text || ''
}

async function readEmailFakeHtml(
  tempMail: TempMail,
  email: string,
  matchSender: (from?: string) => boolean,
): Promise<string | undefined> {
  const [user = '', domain = ''] = email.split('@')
  await tempMail.emailFake.createInbox(user, domain)
  const messages = await tempMail.emailFake.listMessage()
  const msg = messages.find((m) => matchSender(m.from)) ?? messages[0]
  if (!msg?.id) {
    return undefined
  }
  return tempMail.emailFake.infoMessage(user, domain, msg.id)
}

async function readLatestTempMailHtml(
  tempMail: TempMail,
  email: string,
  site: TempMailSite,
  filterSenders: string[],
  password?: string,
  expectedLengths: number[] = [6, 7],
  fviaState?: FviainboxesPollState,
  extraPatterns: readonly RegExp[] = [],
): Promise<string | undefined> {
  const matchSender = createSenderMatcher(filterSenders)

  switch (site) {
    case TEMP_MAIL_SITES.FVIAINBOXES:
      return readFviainboxesHtml(
        tempMail,
        email,
        matchSender,
        expectedLengths,
        fviaState,
        extraPatterns,
      )
    case TEMP_MAIL_SITES.SMVMAIL:
      return readSmvmailHtml(tempMail, email, matchSender)
    case TEMP_MAIL_SITES.GUERRILLA:
      return readGuerrillaHtml(tempMail, email, matchSender)
    case TEMP_MAIL_SITES.MOAKT:
      return readMoaktHtml(tempMail, email, matchSender)
    case TEMP_MAIL_SITES.MAIL_TM:
      return readMailTmHtml(tempMail, email, password)
    case TEMP_MAIL_SITES.EMAILFAKE:
      return readEmailFakeHtml(tempMail, email, matchSender)
    default: {
      const custom = tempMail.getProvider?.(site)
      return custom?.getLatestMessageHtml ? custom.getLatestMessageHtml(email, filterSenders) : undefined
    }
  }
}

async function attemptPollOtc(
  tempMail: TempMail,
  email: string,
  site: TempMailSite,
  filterSenders: string[],
  lengths: number[],
  fviaState: FviainboxesPollState,
  password?: string,
  extraPatterns: readonly RegExp[] = [],
): Promise<string | undefined> {
  try {
    const html = await readLatestTempMailHtml(
      tempMail,
      email,
      site,
      filterSenders,
      password,
      lengths,
      fviaState,
      extraPatterns,
    )
    if (html) {
      return extractOtcByLength(html, lengths, extraPatterns)
    }
    if (BUILT_IN_TEMP_MAIL_SITES.has(site)) {
      return undefined
    }
    const provider = tempMail.getProvider?.(site)
    if (provider && !provider.getLatestMessageHtml) {
      const rawCode = await provider.getOtpCode(email, password)
      return rawCode ? extractOtcByLength(rawCode, lengths, extraPatterns) : undefined
    }
  } catch {
    // Ignore transient polling failures and retry
  }
  return undefined
}

/**
 * Poll an OTC from a temporary recovery mailbox via TempMail.
 */
export async function pollOtcFromTempMail(
  tempMail: TempMail,
  email: string,
  options: PollOtcTempMailOptions = {},
): Promise<string | undefined> {
  const {
    lengths = [6, 7],
    maxRetry = 12,
    delayMs = 5000,
    preWaitMs = 6000,
    filterSenders = DEFAULT_SENDERS,
    password,
    extraPatterns = [],
  } = options

  const site = await tempMail.detectSite(email)
  if (!site) {
    return undefined
  }

  if (preWaitMs > 0) {
    await delay(preWaitMs)
  }

  const fviaState: FviainboxesPollState = {
    hasSnapshotted: false,
    preExistingSeenIds: new Set<string>(),
    usedIds: new Set<string>(),
    skipPreExistingSeen: maxRetry > 1,
  }

  for (let i = 1; i <= maxRetry; i++) {
    const otc = await attemptPollOtc(
      tempMail,
      email,
      site,
      filterSenders,
      lengths,
      fviaState,
      password,
      extraPatterns,
    )
    if (otc) {
      return otc
    }
    if (i < maxRetry) {
      await delay(delayMs)
    }
  }

  return undefined
}
