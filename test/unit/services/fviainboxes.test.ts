import type { AxiosError } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserUtilActionContext } from '../../../src/browser/utils'
import {
  checkMailTempContainsSite,
  RecoveryHelperService,
  ValidationService,
} from '../../../src/browser/utils'
import { extractOtcByLength, pollOtcFromTempMail } from '../../../src/client/shared/otc-reader'
import { TEMP_MAIL_SITES } from '../../../src/contracts'
import { ValidationError } from '../../../src/http'
import {
  collectStaleFviainboxesIds,
  Fviainboxes,
  FviainboxesAdapter,
  MailFviainboxesHttpClient,
  sortFviainboxesMessages,
  TempMail,
} from '../../../src/tempmail'

const mockLogger = { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() }

describe('fviainboxes service and adapter', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  it('validates inputs, encodes params, normalizes bodies, and logs errors safely in Fviainboxes API', async () => {
    const http = MailFviainboxesHttpClient.get().http
    const api = new Fviainboxes(mockLogger)

    const skipSpy = vi.spyOn(http, 'get')
    expect(await api.getListMessages({ username: '   ', domain: 'fviainboxes.com' })).toEqual({
      result: [],
    })
    expect(skipSpy).not.toHaveBeenCalled()

    const listPayload = {
      result: [
        {
          id: 'msg-1',
          subject: 'Your single-use code',
          from: 'account-security-noreply@accountprotection.microsoft.com',
          seenAt: -1,
          createdAt: 1796351896,
        },
      ],
    }
    vi.spyOn(http, 'get')
      .mockResolvedValueOnce(listPayload)
      .mockResolvedValueOnce({ unexpected: true })
      .mockResolvedValueOnce('Your single-use code is: 880926')
      .mockResolvedValueOnce({ text: 'Your single-use code is: 637386' })
      .mockResolvedValueOnce({ result: [' Fviainboxes.com ', 'fviadropinbox.com', ''] })

    expect(
      await api.getListMessages({ username: ' sprandelvka+1 ', domain: ' FVIAINBOXES.COM ' }),
    ).toEqual(listPayload)
    expect(http.get).toHaveBeenCalledWith(
      '/messages?username=sprandelvka%2B1&domain=fviainboxes.com',
    )
    expect(
      await api.getListMessages({ username: 'sprandelvka', domain: 'fviainboxes.com' }),
    ).toEqual({ result: [] })

    expect(
      await api.getMessage({ username: ' u ', domain: ' FVIAINBOXES.COM ', messageId: ' id/1 ' }),
    ).toContain('880926')
    expect(http.get).toHaveBeenCalledWith('/message?username=u&domain=fviainboxes.com&id=id%2F1')
    expect(
      await api.getMessage({ username: 'u', domain: 'fviainboxes.com', messageId: 'msg-2' }),
    ).toContain('637386')
    expect(await api.listDomain()).toEqual({ result: ['fviainboxes.com', 'fviadropinbox.com'] })

    vi.spyOn(http, 'get')
      .mockRejectedValueOnce(
        new ValidationError('Captcha required', 403, undefined, {
          response: { status: 403, data: { error: 'captcha_required' } },
        } as AxiosError),
      )
      .mockRejectedValueOnce(null)
      .mockRejectedValueOnce('network down')

    expect(await api.getListMessages({ username: 'u', domain: 'fviainboxes.com' })).toEqual({
      result: [],
    })
    expect(mockLogger.warn).toHaveBeenCalledWith(
      '[Fviainboxes.getListMessages] API failed',
      expect.objectContaining({ status: 403, data: { error: 'captcha_required' } }),
    )
    expect(await api.listDomain()).toEqual({ result: [] })
    expect(await api.getMessage({ username: 'u', domain: 'fviainboxes.com', messageId: 'm' })).toBe(
      '',
    )
  })

  it('sorts messages descending with unread tie-breaker and collects stale seen plus older unread IDs', () => {
    const sorted = sortFviainboxesMessages([
      { id: 'sec-old', from: 'a', subject: 's', createdAt: 1796351500, seenAt: -1 },
      { id: 'tie-seen', from: 'a', subject: 's', createdAt: 1796351900000, seenAt: 1796351905 },
      { id: 'tie-unread', from: 'a', subject: 's', createdAt: '2026-12-04T02:38:20.000Z', seenAt: -1 },
    ])
    expect(sorted.map((m) => m.id)).toEqual(['tie-unread', 'tie-seen', 'sec-old'])

    const stale = new Set<string>()
    collectStaleFviainboxesIds(sorted, stale)
    expect(stale).toEqual(new Set(['tie-seen', 'sec-old']))
  })

  it('fast-paths known fviainboxes domains inside TempMail.detectSite', async () => {
    const mailTemp = new TempMail()
    const inboxesSpy = vi.spyOn(mailTemp.inboxes, 'listDomain').mockResolvedValue([])
    expect(await mailTemp.detectSite('  SprandelVka@FVIAINBOXES.COM ')).toBe(
      TEMP_MAIL_SITES.FVIAINBOXES,
    )
    expect(inboxesSpy).not.toHaveBeenCalled()
  })

  it('picks newest Microsoft OTP by createdAt DESC while skipping non-OTP alerts in FviainboxesAdapter', async () => {
    const fviainboxes = {
      listDomain: vi.fn(),
      getListMessages: vi.fn().mockResolvedValue({
        result: [
          {
            id: 'old-otp',
            from: 'account-security-noreply@accountprotection.microsoft.com',
            subject: 'Your single-use code',
            createdAt: 1796351000,
            seenAt: -1,
          },
          {
            id: 'new-alert',
            from: 'account-security-noreply@accountprotection.microsoft.com',
            subject: 'Security info updated',
            createdAt: 1796353000,
            seenAt: -1,
          },
          {
            id: 'new-otp',
            from: 'account-security-noreply@accountprotection.microsoft.com',
            subject: 'Your single-use code',
            createdAt: 1796352500,
            seenAt: -1,
          },
        ],
      }),
      getMessage: vi.fn().mockImplementation(async ({ messageId }: { messageId: string }) => {
        if (messageId === 'new-alert') {
          return 'Hi sprandelvka.475690@fviainboxes.com, https://go.microsoft.com/fwlink/?LinkId=521839'
        }
        return messageId === 'new-otp'
          ? 'Your single-use code is: 637386'
          : 'Your single-use code is: 111111'
      }),
    } as unknown as Fviainboxes

    const adapter = new FviainboxesAdapter(fviainboxes)
    expect(await adapter.getOtpCode('sprandelvka475690@fviainboxes.com')).toBe('637386')
    expect(fviainboxes.getMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ messageId: 'new-alert' }),
    )
    expect(fviainboxes.getMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ messageId: 'new-otp' }),
    )
  })
})

describe('otc-reader with fviainboxes and custom providers', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  it('extracts 6-digit and 7-digit OTCs while ignoring port/year noise', () => {
    expect(
      extractOtcByLength(
        '<p>Visit example.com:2026 in 2026. Security code: 9182734 for your account.</p>',
        [6, 7],
      ),
    ).toBe('9182734')

    expect(
      extractOtcByLength('<div>Use single-use code: 482910 to sign in.</div>', [6, 7]),
    ).toBe('482910')

    expect(extractOtcByLength('   ', [6, 7])).toBeUndefined()
  })

  it('skips pre-existing seen fviainboxes IDs and resolves newly arrived OTC in pollOtcFromTempMail', async () => {
    const getListMessages = vi
      .fn()
      .mockResolvedValueOnce({
        result: [
          {
            id: 'old-seen',
            from: 'account-security-noreply@accountprotection.microsoft.com',
            subject: 'Security code',
            seenAt: 1700000000,
            createdAt: 1700000000,
          },
        ],
      })
      .mockResolvedValueOnce({
        result: [
          {
            id: 'old-seen',
            from: 'account-security-noreply@accountprotection.microsoft.com',
            subject: 'Security code',
            seenAt: 1700000000,
            createdAt: 1700000000,
          },
          {
            id: 'fresh-msg',
            from: 'account-security-noreply@accountprotection.microsoft.com',
            subject: 'Security code',
            seenAt: -1,
            createdAt: 1796352000,
          },
        ],
      })

    const getMessage = vi
      .fn()
      .mockResolvedValueOnce('Your single-use code is: 637386')

    const stubTempMail = {
      detectSite: vi.fn().mockResolvedValue(TEMP_MAIL_SITES.FVIAINBOXES),
      getProvider: vi.fn(),
      fviainboxes: { getListMessages, getMessage },
    } as unknown as TempMail

    const code = await pollOtcFromTempMail(stubTempMail, 'sprandelvka475690@fviainboxes.com', {
      lengths: [6, 7],
      maxRetry: 2,
      delayMs: 1,
      preWaitMs: 0,
    })

    expect(code).toBe('637386')
    expect(getMessage).toHaveBeenCalledTimes(1)
    expect(getMessage).toHaveBeenCalledWith({
      username: 'sprandelvka475690',
      domain: 'fviainboxes.com',
      messageId: 'fresh-msg',
    })
  })

  it('supports custom TempMailProvider fallback inside pollOtcFromTempMail', async () => {
    const tempMail = new TempMail({
      customProviders: [
        {
          site: 'custom-mail',
          listDomains: vi.fn().mockResolvedValue(['custom.example']),
          getOtpCode: vi.fn().mockResolvedValue('739104'),
        },
      ],
    })
    vi.spyOn(tempMail.inboxes, 'listDomain').mockResolvedValue([])
    vi.spyOn(tempMail.fviainboxes, 'listDomain').mockResolvedValue({ result: [] })
    vi.spyOn(tempMail.mailTm, 'listDomain').mockResolvedValue({
      '@context': '',
      '@id': '',
      '@type': '',
      'hydra:totalItems': 0,
      'hydra:member': [],
    })
    vi.spyOn(tempMail.smvmail, 'listDomain').mockResolvedValue([])
    vi.spyOn(tempMail.guerrilla, 'listDomain').mockResolvedValue([])
    vi.spyOn(tempMail.moakt, 'listDomain').mockResolvedValue([])
    vi.spyOn(tempMail.emailFake, 'listDomain').mockResolvedValue([])

    const code = await pollOtcFromTempMail(tempMail, 'user@custom.example', {
      lengths: [6],
      maxRetry: 1,
      delayMs: 1,
      preWaitMs: 0,
    })

    expect(code).toBe('739104')
  })

  it('fast-paths known fviainboxes domains across detector, TempMail, and activateMailRecovery', async () => {
    const tempMail = {
      inboxes: { listDomain: vi.fn().mockRejectedValue(new Error('403')) },
      fviainboxes: {
        getListMessages: vi.fn().mockResolvedValue({ result: [] }),
        getMessage: vi.fn().mockResolvedValue(''),
        listDomain: vi.fn().mockResolvedValue({ result: ['fviainboxes.com'] }),
      },
      mailTm: { listDomain: vi.fn().mockResolvedValue({ 'hydra:member': [] }) },
      smvmail: { listDomain: vi.fn().mockResolvedValue([]) },
      guerrilla: { listDomain: vi.fn().mockResolvedValue([]) },
      moakt: { listDomain: vi.fn().mockResolvedValue([]) },
      emailFake: { listDomain: vi.fn().mockResolvedValue([]) },
      detectSite: vi.fn().mockResolvedValue(TEMP_MAIL_SITES.FVIAINBOXES),
    } as unknown as TempMail

    const ctx = {
      logger: mockLogger,
      tempMail,
      logUpdate: vi.fn(),
    } as unknown as BrowserUtilActionContext

    for (const mail of [
      'sprandelvka475690@fviainboxes.com',
      'USER@FVIAINBOXES.COM',
      'a@fviadropinbox.com',
      'b@fviamail.work',
      'c@dropinboxes.com',
    ]) {
      expect(await checkMailTempContainsSite(ctx, { mail, maxRetries: 1 })).toEqual({
        mail,
        active: false,
        site: TEMP_MAIL_SITES.FVIAINBOXES,
      })
    }
    expect(tempMail.inboxes.listDomain).not.toHaveBeenCalled()
    expect(tempMail.fviainboxes.listDomain).not.toHaveBeenCalled()

    const realTempMail = new TempMail()
    expect(await realTempMail.detectSite('  SprandelVka@FVIAINBOXES.COM ')).toBe(
      TEMP_MAIL_SITES.FVIAINBOXES,
    )

    const recovery = new RecoveryHelperService(ctx, new ValidationService(ctx))
    expect(await recovery.activateMailRecovery({ mail: 'u@fviainboxes.com', maxRetries: 1 })).toEqual({
      mail: 'u@fviainboxes.com',
      active: true,
      site: TEMP_MAIL_SITES.FVIAINBOXES,
    })
  })

  it('never falls back to FviainboxesAdapter.getOtpCode when pollOtcFromTempMail sees only stale IDs', async () => {
    const getOtpCode = vi.fn().mockResolvedValue('111111')
    const getListMessages = vi.fn().mockResolvedValue({
      result: [
        {
          id: 'already-seen',
          from: 'account-security-noreply@accountprotection.microsoft.com',
          subject: 'Security code',
          seenAt: 1700000000,
          createdAt: 1700000000,
        },
      ],
    })
    const getMessage = vi.fn().mockResolvedValue('Your single-use code is: 111111')

    const stubTempMail = {
      detectSite: vi.fn().mockResolvedValue(TEMP_MAIL_SITES.FVIAINBOXES),
      getProvider: vi.fn().mockReturnValue({
        site: TEMP_MAIL_SITES.FVIAINBOXES,
        listDomains: vi.fn(),
        getOtpCode,
      }),
      fviainboxes: { getListMessages, getMessage },
    } as unknown as TempMail

    const code = await pollOtcFromTempMail(stubTempMail, 'stale@fviainboxes.com', {
      lengths: [6, 7],
      maxRetry: 2,
      delayMs: 1,
      preWaitMs: 0,
    })

    expect(code).toBeUndefined()
    expect(getOtpCode).not.toHaveBeenCalled()
    expect(getListMessages).toHaveBeenCalledTimes(2)
  })
})
