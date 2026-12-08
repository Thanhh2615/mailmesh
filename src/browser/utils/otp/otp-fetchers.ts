import { TEMP_MAIL_SITES, type TempMailSite } from '../../../contracts'
import {
  collectStaleFviainboxesIds,
  FVIAINBOXES_MAX_CANDIDATES_PER_POLL,
  isMicrosoftSender,
  parseEmailParts,
  sortFviainboxesMessages,
} from '../../../tempmail/fviainboxes'
import { delay, getCodeFromHtml, isEmpty, randomInt, regexMatch } from '../../../utils'
import type { BrowserInputService } from '../browser-input'
import type { BrowserUtilActionContext } from '../context'
import type { FviainboxesPollState, OtpTrackerState } from './otp-retrieval'

async function pollInboxesOtp(
  ctx: BrowserUtilActionContext,
  mail: string,
): Promise<string | undefined> {
  const messages = await ctx.tempMail.inboxes.getListMessageInboxes(mail)
  const message = messages.find((m) => m.from.includes('.microsoft.com'))
  if (!message?.uid) {
    return undefined
  }
  const { html } = await ctx.tempMail.inboxes.getMessage(message.uid)
  const code = getCodeFromHtml(html)
  if (code) {
    for (const mess of messages) {
      await ctx.tempMail.inboxes.removeMessage(mess.uid)
    }
  }
  return code
}

async function pollSmvmailOtp(
  ctx: BrowserUtilActionContext,
  mail: string,
  usedSmvmailIds: Set<string>,
): Promise<string | undefined> {
  const messages = await ctx.tempMail.smvmail.listMessage(mail)
  const sortedDocs = [...(messages?.data?.docs ?? [])].sort(
    (a, b) =>
      (Date.parse(b?.createdAt || b?.date || '') || 0)
      - (Date.parse(a?.createdAt || a?.date || '') || 0),
  )

  for (const message of sortedDocs) {
    if (
      !message?._id
      || usedSmvmailIds.has(message._id)
      || !message.from?.toLowerCase().includes('microsoft.com')
    ) {
      continue
    }

    const htmlCode = message.html ? getCodeFromHtml(message.html) : undefined
    const textCode = !htmlCode && message.text ? getCodeFromHtml(message.text) : undefined
    const detailCode
      = !htmlCode && !textCode && !message.html
        ? getCodeFromHtml(await ctx.tempMail.smvmail.infoMessage(message._id))
        : undefined
    const code = htmlCode ?? textCode ?? detailCode

    if (code) {
      usedSmvmailIds.add(message._id)
      return code
    }
  }
  return undefined
}

async function pollMailTmOtp(
  ctx: BrowserUtilActionContext,
  mail: string,
  pass: string,
): Promise<string | undefined> {
  const token = await ctx.tempMail.mailTm.getTokenAccount({ address: mail, password: pass })
  const messages = await ctx.tempMail.mailTm.listMessage(token.token)
  const message = messages?.['hydra:member']?.[0]
  if (!message?.['@id']) {
    return undefined
  }
  const info = await ctx.tempMail.mailTm.infoMessage(message['@id'], token.token)
  const code = getCodeFromHtml(info.html.map((h) => h).join(''))
  if (code) {
    for (const mess of messages?.['hydra:member'] ?? []) {
      await ctx.tempMail.mailTm.deleteMessage(mess['@id'], token.token)
    }
  }
  return code
}

async function pollGuerrillaOtp(
  ctx: BrowserUtilActionContext,
  mail: string,
): Promise<string | undefined> {
  const session = await ctx.tempMail.guerrilla.getEmailAddress()
  if (!session.sid_token) {
    return undefined
  }
  await ctx.tempMail.guerrilla.setEmailUser(mail.split('@')[0] ?? mail, session.sid_token)
  const { list } = await ctx.tempMail.guerrilla.getEmailList(session.sid_token)
  const message = (list ?? []).find((m) => m.mail_from?.includes('.microsoft.com'))
  if (!message?.mail_id) {
    return undefined
  }
  const full = await ctx.tempMail.guerrilla.fetchEmail(message.mail_id, session.sid_token)
  return getCodeFromHtml(full.mail_body || '')
}

async function pollMoaktOtp(
  ctx: BrowserUtilActionContext,
  mail: string,
): Promise<string | undefined> {
  const [moaktUser = '', moaktDomain = ''] = mail.split('@')
  await ctx.tempMail.moakt.createInbox(moaktUser, moaktDomain)
  const messages = await ctx.tempMail.moakt.listMessage()
  const message = messages.find((m) => m.from?.includes('.microsoft.com'))
  if (!message?.id) {
    return undefined
  }
  const html = await ctx.tempMail.moakt.infoMessage(message.id)
  return getCodeFromHtml(html)
}

async function pollEmailFakeOtp(
  ctx: BrowserUtilActionContext,
  mail: string,
): Promise<string | undefined> {
  const [efUser = '', efDomain = ''] = mail.split('@')
  await ctx.tempMail.emailFake.createInbox(efUser, efDomain)
  const messages = await ctx.tempMail.emailFake.listMessage()
  const message = messages.find((m) => m.from?.includes('.microsoft.com'))
  if (!message) {
    return undefined
  }
  if (message.body || message.html) {
    return getCodeFromHtml(message.body || message.html || '')
  }
  if (message.id) {
    const html = await ctx.tempMail.emailFake.infoMessage(efUser, efDomain, message.id)
    return getCodeFromHtml(html)
  }
  return undefined
}

async function pollFviainboxesOtpCode(
  ctx: BrowserUtilActionContext,
  username: string,
  domain: string,
  state: FviainboxesPollState,
  usedFviainboxesIds: Set<string>,
): Promise<string | undefined> {
  const emailKey = `${username.toLowerCase()}@${domain.toLowerCase()}`
  const preSendIds = ctx.preExistingFviainboxesIds?.get(emailKey)

  const { result: messages = [] }
    = (await ctx.tempMail.fviainboxes.getListMessages({ domain, username })) ?? {}
  const sortedMessages = sortFviainboxesMessages(messages)

  // Snapshot already-read messages and older unread messages using server timestamps
  if (!state.hasSnapshotted && sortedMessages.length > 0) {
    collectStaleFviainboxesIds(sortedMessages, state.preExistingSeenIds)
    state.hasSnapshotted = true
  }

  const candidates = sortedMessages
    .filter(
      (m) =>
        Boolean(m?.id)
        && !usedFviainboxesIds.has(m.id)
        && !state.preExistingSeenIds.has(m.id)
        && !preSendIds?.has(m.id)
        && isMicrosoftSender(m.from),
    )
    .slice(0, FVIAINBOXES_MAX_CANDIDATES_PER_POLL)

  for (const message of candidates) {
    const body = await ctx.tempMail.fviainboxes.getMessage({
      username,
      domain,
      messageId: message.id,
    })
    if (!body) {
      continue
    }

    const code = getCodeFromHtml(body)
    usedFviainboxesIds.add(message.id)
    if (code) {
      ctx.logger.info('[OtpRetrieval.pollFviainboxesOtp] Selected OTP candidate', {
        username,
        domain,
        messageId: message.id,
        createdAt: message.createdAt,
        seenAt: message.seenAt,
        codeLength: code.length,
      })
      return code
    }
  }

  return undefined
}

export async function fetchOtpForSite(
  ctx: BrowserUtilActionContext,
  site: TempMailSite,
  mail: string,
  pass: string,
  fviainboxesState: FviainboxesPollState,
  tracker: OtpTrackerState,
): Promise<{ code?: string | undefined; stopPolling?: boolean | undefined }> {
  switch (site) {
    case TEMP_MAIL_SITES.INBOXES:
      return { code: await pollInboxesOtp(ctx, mail) }
    case TEMP_MAIL_SITES.FVIAINBOXES: {
      const parsed = parseEmailParts(mail)
      if (!parsed) {
        return { stopPolling: true }
      }
      return {
        code: await pollFviainboxesOtpCode(
          ctx,
          parsed.username,
          parsed.domain,
          fviainboxesState,
          tracker.usedFviainboxesIds,
        ),
      }
    }
    case TEMP_MAIL_SITES.SMVMAIL:
      return { code: await pollSmvmailOtp(ctx, mail, tracker.usedSmvmailIds) }
    case TEMP_MAIL_SITES.MAIL_TM:
      return { code: await pollMailTmOtp(ctx, mail, pass) }
    case TEMP_MAIL_SITES.GUERRILLA:
      return { code: await pollGuerrillaOtp(ctx, mail) }
    case TEMP_MAIL_SITES.MOAKT:
      return { code: await pollMoaktOtp(ctx, mail) }
    case TEMP_MAIL_SITES.EMAILFAKE:
      return { code: await pollEmailFakeOtp(ctx, mail) }
    default: {
      const customProvider = ctx.tempMail.getProvider(site)
      if (!customProvider) {
        return {}
      }
      return { code: await customProvider.getOtpCode(mail, pass) }
    }
  }
}

async function fetchPhoneOtpCode(
  ctx: BrowserUtilActionContext,
  phone: string,
  maxRetries: number = 3,
): Promise<string | undefined> {
  if (!phone || maxRetries < 0) {
    return undefined
  }
  const phoneVerifier = ctx.phoneVerifier
  if (!phoneVerifier) {
    throw new Error('PhoneVerifier is required for phone OTP retrieval')
  }

  await ctx.logUpdate({
    action: 'login_mail',
    key: 'get_otp_mail',
    mess: 'get_otp_mail',
  })

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const result = await phoneVerifier.getCode(6)
      const code = result?.code || regexMatch(result?.sms ?? '', '(\\d{4})')
      if (code) {
        return code
      }
    } catch (error) {
      ctx.logger.warn('[OtpRetrieval.getOtpPhone] Attempt failed', {
        attempt,
        maxRetries,
        message: String(error),
      })
    }

    await delay(randomInt(15000, 30000))
    await ctx.logUpdate({
      action: 'get_otp_phone',
      key: 'retry_get_otp_phone',
      mess: `retry_get_otp_phone|${attempt}`,
    })
  }

  return undefined
}

export async function fillPhoneOtpCode(
  ctx: BrowserUtilActionContext,
  browserInput: BrowserInputService,
  selector: string,
  phone: string | undefined,
  callbackFinish: (result: string, status?: boolean) => void,
): Promise<void> {
  if (isEmpty(phone) || !phone) {
    callbackFinish('no_phone_input_get_code')
    await ctx.logUpdate({
      action: 'check_input_code',
      key: 'no_phone_input_get_code',
      mess: 'no_phone_input_get_code',
    })
    return
  }

  if (!ctx.phoneVerifier) {
    callbackFinish('phone_verifier_required')
    throw new Error('PhoneVerifier is required for phone OTP retrieval')
  }

  const page = ctx.browserDriver.getPage()
  await page.smartActions.smartLocator(selector).click()

  const code = await fetchPhoneOtpCode(ctx, phone)
  if (!code) {
    callbackFinish('get_otp_phone_failed')
    await ctx.logUpdate({
      action: 'check_input_code',
      key: 'get_otp_phone_failed',
      mess: 'get_otp_phone_failed',
    })
    return
  }

  await page.smartActions.smartLocator(selector).clear()
  await page.smartActions.smartLocator(selector).fill(code)

  const selectorClick = await ctx.browserDriver
    .getActions()
    .pageActions.getElementExistFromListDisplayed(['#nextButton'])
  if (selectorClick) {
    await page.smartActions.smartLocator(selectorClick).click()
  }

  await delay(1000)

  const textError = await browserInput.checkErrorMail()
  if (textError) {
    callbackFinish(`custom_failed|${textError}`)
  }
}
