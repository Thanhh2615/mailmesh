import type { AxiosError } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { type BrowserUtilActionContext, OtpRetrievalService } from '../../../src/browser/utils'
import { pollOtcFromTempMail } from '../../../src/client/shared/otc-reader'
import { TEMP_MAIL_SITES } from '../../../src/contracts'
import { ValidationError } from '../../../src/http'
import {
  MailSmvmail,
  MailSmvmailHttpClient,
  SmvmailAdapter,
  type TempMail,
} from '../../../src/tempmail'

const mockLogger = { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() }

describe('Smvmail service', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  it('configures MailSmvmailHttpClient against api.smvmail.com', () => {
    const httpClient = MailSmvmailHttpClient.get()
    expect(httpClient.http.defaults.baseURL).toBe('https://api.smvmail.com')
  })

  it('returns fallback without requesting API when email is blank', async () => {
    const http = MailSmvmailHttpClient.get().http
    const getSpy = vi.spyOn(http, 'get')

    const smvmail = new MailSmvmail(mockLogger)
    const result = await smvmail.listMessage('   ')

    expect(getSpy).not.toHaveBeenCalled()
    expect(result.data.docs).toEqual([])
  })

  it('calls /email with encoded query params in listMessage', async () => {
    const http = MailSmvmailHttpClient.get().http
    const expected = {
      status: true,
      data: {
        docs: [
          {
            _id: 'msg-1',
            from: 'account-security-noreply@accountprotection.microsoft.com',
            subject: 'Microsoft account security code',
            text: 'Security code: 482910',
            createdAt: '2026-11-25T08:00:00.000Z',
          },
        ],
        totalDocs: 1,
        limit: 10,
        page: 1,
        totalPages: 1,
      },
    }
    const getSpy = vi.spyOn(http, 'get').mockResolvedValue(expected)

    const smvmail = new MailSmvmail(mockLogger)
    const result = await smvmail.listMessage('  user+1@smvmail.com ')

    expect(getSpy).toHaveBeenCalledWith('/email?page=1&q=&email=user%2B1%40smvmail.com')
    expect(result).toEqual(expected)
  })

  it('returns fallback and logs statusCode when listMessage fails with HttpError', async () => {
    const http = MailSmvmailHttpClient.get().http
    const axiosErr = {
      response: { status: 429, data: { status: false, message: 'Rate limit exceeded' } },
    } as AxiosError
    vi.spyOn(http, 'get').mockRejectedValue(
      new ValidationError('Rate limit exceeded', 429, undefined, axiosErr),
    )

    const smvmail = new MailSmvmail(mockLogger)
    const result = await smvmail.listMessage('user@smvmail.com')

    expect(result.data.docs).toEqual([])
    expect(mockLogger.warn).toHaveBeenCalledWith(
      '[Smvmail.listMessage] API failed',
      expect.objectContaining({
        mail: 'user@smvmail.com',
        status: 429,
        message: 'Rate limit exceeded',
      }),
    )
  })

  it('reads single email content via /email/:id and falls back from empty html to text', async () => {
    const http = MailSmvmailHttpClient.get().http
    const getSpy = vi.spyOn(http, 'get').mockResolvedValue({
      status: true,
      data: {
        _id: 'msg-1',
        from: 'account-security-noreply@accountprotection.microsoft.com',
        subject: 'Security code',
        html: '',
        text: 'Security code: 123456',
      },
    })

    const smvmail = new MailSmvmail(mockLogger)
    const content = await smvmail.infoMessage('msg-1')

    expect(getSpy).toHaveBeenCalledWith('/email/msg-1')
    expect(content).toContain('123456')
  })

  it('handles string responses and logs HttpError status in infoMessage', async () => {
    const http = MailSmvmailHttpClient.get().http
    vi.spyOn(http, 'get').mockResolvedValueOnce('<p>Code: 654321</p>')

    const smvmail = new MailSmvmail(mockLogger)
    expect(await smvmail.infoMessage('msg-str')).toBe('<p>Code: 654321</p>')

    const axiosErr = {
      response: { status: 404, data: { status: false, message: 'Not found' } },
    } as AxiosError
    vi.spyOn(http, 'get').mockRejectedValueOnce(
      new ValidationError('Not found', 404, undefined, axiosErr),
    )

    expect(await smvmail.infoMessage('missing-id')).toBe('')
    expect(mockLogger.warn).toHaveBeenCalledWith(
      '[Smvmail.infoMessage] API failed',
      expect.objectContaining({ messageId: 'missing-id', status: 404 }),
    )
  })
})

describe('SmvmailAdapter', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  it('extracts OTP directly from inline html when present', async () => {
    const smvmail = {
      listDomain: vi.fn().mockResolvedValue(['smvmail.com']),
      listMessage: vi.fn().mockResolvedValue({
        status: true,
        data: {
          docs: [
            {
              _id: 'html-msg',
              from: 'account-security-noreply@accountprotection.microsoft.com',
              subject: 'Security code',
              html: '<div>Your verification code is: <strong>314159</strong></div>',
              createdAt: '2026-11-25T08:00:00.000Z',
            },
          ],
          totalDocs: 1,
          limit: 10,
          page: 1,
          totalPages: 1,
        },
      }),
      infoMessage: vi.fn(),
    } as unknown as MailSmvmail

    const adapter = new SmvmailAdapter(smvmail)
    expect(await adapter.getOtpCode('user@smvmail.com')).toBe('314159')
    expect(smvmail.infoMessage).not.toHaveBeenCalled()
  })

  it('picks newest Microsoft email even with invalid/empty timestamps, matches @microsoft.com, and falls back to infoMessage', async () => {
    const smvmail = {
      listDomain: vi.fn().mockResolvedValue(['smvmail.com']),
      listMessage: vi.fn().mockResolvedValue({
        status: true,
        data: {
          docs: [
            {
              _id: 'invalid-ts',
              from: 'account-security-noreply@accountprotection.microsoft.com',
              subject: 'Invalid date',
              text: 'Security code: 000111',
              createdAt: 'not-a-date',
            },
            {
              _id: 'old-msg',
              from: 'account-security-noreply@accountprotection.microsoft.com',
              subject: 'Old code',
              html: '<p>Security code: 111111</p>',
              createdAt: '2026-11-25T07:00:00.000Z',
            },
            {
              _id: 'empty-ts',
              from: 'account-security-noreply@accountprotection.microsoft.com',
              subject: 'Empty date',
              text: 'Security code: 000222',
              createdAt: '',
            },
            {
              _id: 'new-msg',
              from: 'Microsoft <noreply@MICROSOFT.com>',
              subject: 'New code',
              createdAt: '2026-11-25T08:00:00.000Z',
            },
          ],
          totalDocs: 4,
          limit: 10,
          page: 1,
          totalPages: 1,
        },
      }),
      infoMessage: vi.fn().mockResolvedValue('<p>Your verification code is: 654321</p>'),
    } as unknown as MailSmvmail

    const adapter = new SmvmailAdapter(smvmail)
    const code = await adapter.getOtpCode('user@smvmail.com')

    expect(code).toBe('654321')
    expect(smvmail.infoMessage).toHaveBeenCalledWith('new-msg')
  })

  it('extracts OTP from text when html is null or omitted in listMessage docs', async () => {
    const smvmail = {
      listDomain: vi.fn().mockResolvedValue(['smvmail.com']),
      listMessage: vi.fn().mockResolvedValue({
        status: true,
        data: {
          docs: [
            {
              _id: 'text-only',
              from: 'account-security-noreply@accountprotection.microsoft.com',
              subject: 'Code',
              html: null,
              text: 'Your single-use code is 778899',
              createdAt: '2026-11-25T08:05:00.000Z',
            },
          ],
          totalDocs: 1,
          limit: 10,
          page: 1,
          totalPages: 1,
        },
      }),
      infoMessage: vi.fn(),
    } as unknown as MailSmvmail

    const adapter = new SmvmailAdapter(smvmail)
    const code = await adapter.getOtpCode('user@smvmail.com')

    expect(code).toBe('778899')
    expect(smvmail.infoMessage).not.toHaveBeenCalled()
  })

  it('reads OTP from smvmail inside pollOtcFromTempMail using html or infoMessage fallback', async () => {
    const listMessage = vi.fn().mockResolvedValue({
      status: true,
      data: {
        docs: [
          {
            _id: 'smv-msg-1',
            from: 'account-security-noreply@accountprotection.microsoft.com',
            subject: 'Your single-use code',
            createdAt: '2026-11-25T08:10:00.000Z',
          },
        ],
        totalDocs: 1,
        limit: 10,
        page: 1,
        totalPages: 1,
      },
    })
    const infoMessage = vi.fn().mockResolvedValue('<p>Your verification code is: 5192834</p>')

    const stubTempMail = {
      detectSite: vi.fn().mockResolvedValue(TEMP_MAIL_SITES.SMVMAIL),
      getProvider: vi.fn(),
      smvmail: { listMessage, infoMessage },
    } as unknown as TempMail

    const code = await pollOtcFromTempMail(stubTempMail, 'user@smvmail.com', {
      lengths: [6, 7],
      maxRetry: 1,
      delayMs: 1,
      preWaitMs: 0,
    })

    expect(code).toBe('5192834')
    expect(listMessage).toHaveBeenCalledWith('user@smvmail.com')
    expect(infoMessage).toHaveBeenCalledWith('smv-msg-1')
  })
})

function createStubTempMailForSmv(smvmail: Partial<MailSmvmail>): TempMail {
  return {
    inboxes: { listDomain: vi.fn().mockResolvedValue([]) },
    fviainboxes: { listDomain: vi.fn().mockResolvedValue({ result: [] }) },
    mailTm: { listDomain: vi.fn().mockResolvedValue({ 'hydra:member': [] }) },
    guerrilla: { listDomain: vi.fn().mockResolvedValue([]) },
    moakt: { listDomain: vi.fn().mockResolvedValue([]) },
    emailFake: { listDomain: vi.fn().mockResolvedValue([]) },
    smvmail: {
      listDomain: vi.fn().mockResolvedValue(['smvmail.com']),
      ...smvmail,
    },
    detectSite: vi.fn().mockResolvedValue(TEMP_MAIL_SITES.SMVMAIL),
  } as unknown as TempMail
}

describe('OtpRetrievalService with Smvmail', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  it('extracts OTP in OtpRetrievalService from inline html when present', async () => {
    const listMessage = vi.fn().mockResolvedValue({
      status: true,
      data: {
        docs: [
          {
            _id: 'html-1',
            from: 'account-security-noreply@accountprotection.microsoft.com',
            subject: 'Your single-use code',
            html: '<p>Security code: <span>246810</span></p>',
            createdAt: '2026-11-25T08:10:00.000Z',
          },
        ],
        totalDocs: 1,
        limit: 10,
        page: 1,
        totalPages: 1,
      },
    })
    const infoMessage = vi.fn()
    const ctx = {
      logger: mockLogger,
      tempMail: createStubTempMailForSmv({ listMessage, infoMessage }),
      logUpdate: vi.fn(),
    } as unknown as BrowserUtilActionContext

    const otpService = new OtpRetrievalService(ctx, {} as never)
    const code = await otpService.getOtpMail('user@smvmail.com', '', 1)

    expect(code).toBe('246810')
    expect(infoMessage).not.toHaveBeenCalled()
  })

  it('extracts OTP in OtpRetrievalService when listMessage returns text with html: null', async () => {
    const listMessage = vi.fn().mockResolvedValue({
      status: true,
      data: {
        docs: [
          {
            _id: 'text-only-1',
            from: 'account-security-noreply@accountprotection.microsoft.com',
            subject: 'Your single-use code',
            html: null,
            text: 'Your single-use code is: 591204',
            createdAt: '2026-11-25T08:10:00.000Z',
          },
        ],
        totalDocs: 1,
        limit: 10,
        page: 1,
        totalPages: 1,
      },
    })
    const infoMessage = vi.fn()
    const ctx = {
      logger: mockLogger,
      tempMail: createStubTempMailForSmv({ listMessage, infoMessage }),
      logUpdate: vi.fn(),
    } as unknown as BrowserUtilActionContext

    const otpService = new OtpRetrievalService(ctx, {} as never)
    const code = await otpService.getOtpMail('recovery1@smvmail.com', '', 1)

    expect(code).toBe('591204')
    expect(infoMessage).not.toHaveBeenCalled()
  })

  it('falls back to infoMessage when list text lacks OTP or body is omitted, and skips consumed message ids', async () => {
    const docs = [
      {
        _id: 'msg-1',
        from: 'Microsoft <noreply@microsoft.com>',
        subject: 'First code',
        createdAt: '2026-11-25T08:00:00.000Z',
      },
      {
        _id: 'msg-2',
        from: 'account-security-noreply@accountprotection.microsoft.com',
        subject: 'Second code',
        text: 'Hi user, we received your request...',
        createdAt: '2026-11-25T08:05:00.000Z',
      },
    ]
    const listMessage = vi.fn().mockResolvedValue({
      status: true,
      data: { docs, totalDocs: 2, limit: 10, page: 1, totalPages: 1 },
    })
    const infoMessage = vi.fn(async (id: string) =>
      id === 'msg-2' ? '<p>Security code: 222222</p>' : '<p>Security code: 111111</p>',
    )
    const ctx = {
      logger: mockLogger,
      tempMail: createStubTempMailForSmv({ listMessage, infoMessage }),
      logUpdate: vi.fn(),
    } as unknown as BrowserUtilActionContext

    const otpService = new OtpRetrievalService(ctx, {} as never)
    const first = await otpService.getOtpMail('recovery2@smvmail.com', '', 1)
    const second = await otpService.getOtpMail('recovery2@smvmail.com', '', 1)

    expect(first).toBe('222222')
    expect(second).toBe('111111')
    expect(infoMessage).toHaveBeenNthCalledWith(1, 'msg-2')
    expect(infoMessage).toHaveBeenNthCalledWith(2, 'msg-1')
  })

  it('skips a newer Microsoft notification email without OTP and reads OTP from older Microsoft email', async () => {
    const listMessage = vi.fn().mockResolvedValue({
      status: true,
      data: {
        docs: [
          {
            _id: 'otp-msg',
            from: 'account-security-noreply@accountprotection.microsoft.com',
            subject: 'Your single-use code',
            text: 'Your single-use code is 445566',
            createdAt: '2026-11-25T08:00:00.000Z',
          },
          {
            _id: 'alert-msg',
            from: 'account-security-noreply@accountprotection.microsoft.com',
            subject: 'Security alert',
            html: '<p>Your security info was updated.</p>',
            createdAt: '2026-11-25T08:05:00.000Z',
          },
        ],
        totalDocs: 2,
        limit: 10,
        page: 1,
        totalPages: 1,
      },
    })
    const ctx = {
      logger: mockLogger,
      tempMail: createStubTempMailForSmv({ listMessage, infoMessage: vi.fn() }),
      logUpdate: vi.fn(),
    } as unknown as BrowserUtilActionContext

    const otpService = new OtpRetrievalService(ctx, {} as never)
    const code = await otpService.getOtpMail('user@smvmail.com', '', 1)

    expect(code).toBe('445566')
  })
})
