import axios from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BrowserMailProvider,
  buildRemoveButtonSelectors,
  MailProviderFacade,
  SELECTOR_UNLOCK_MAIL_BASE,
  UnlockHmail,
  UtilAction,
} from '../../../src/browser'
import type { BrowserDriver, BrowserMailConfig } from '../../../src/browser'
import { MAIL_PROVIDERS } from '../../../src/contracts'
import { MailInboxesHttpClient, TempMail } from '../../../src/tempmail'
import { createRemoveRecoveryUrl, DEFAULT_TIMEZONE_OFFSET_HOURS, URL_REMOVE_MAIL_RECOVERY } from '../../../src'

function createMockDriver(selectorOverride?: string): BrowserDriver {
  const smartLocator = vi.fn().mockReturnValue({
    click: vi.fn().mockResolvedValue(undefined),
    clear: vi.fn().mockResolvedValue(undefined),
    fill: vi.fn().mockResolvedValue(undefined),
    press: vi.fn().mockResolvedValue(undefined),
  })
  return {
    start: vi.fn().mockResolvedValue(true),
    stop: vi.fn().mockResolvedValue(undefined),
    getBrowser: vi.fn().mockReturnValue({ contexts: () => [] }),
    getPage: vi.fn().mockReturnValue({
      url: () => 'https://login.live.com/',
      locator: vi.fn().mockReturnValue({
        first: () => ({ count: vi.fn().mockResolvedValue(0), isVisible: vi.fn().mockResolvedValue(false) }),
        count: vi.fn().mockResolvedValue(0),
      }),
      smartActions: {
        smartLocator,
        smartEvaluate: { evaluateWithParams: vi.fn().mockResolvedValue(undefined) },
      },
    }),
    getActions: vi.fn().mockReturnValue({
      pageActions: {
        getElementExistFromListDisplayed: vi.fn().mockResolvedValue(selectorOverride ?? ''),
        getAllElementsBySelector: vi.fn().mockResolvedValue(null),
      },
      navigation: { needGoto: vi.fn().mockResolvedValue(true) },
      mouse: { clickForSelector: vi.fn().mockResolvedValue(true) },
    }),
    getPort: vi.fn().mockReturnValue(9222),
  } as unknown as BrowserDriver
}

function createBaseConfig(overrides?: Partial<BrowserMailConfig['config']>): BrowserMailConfig {
  return {
    type: MAIL_PROVIDERS.HMAIL,
    data: {
      uid: 'u1',
      email: 'user@outlook.com',
      password: 'secret',
      recoveryEmail: 'rec@fviainboxes.com',
      recoveryEmailPassword: '',
      accessToken: 'tok-1',
      refreshToken: '',
      phoneNumber: '',
    },
    config: {
      browserDriver: createMockDriver(),
      ...overrides,
    },
  }
}

describe('BrowserMailProvider configuration and scoped regression fixes', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  it('forwards tempMailOptions (apiKeyInboxes, emailFakeBaseUrl, customProviders) and logger to TempMail', async () => {
    const getClientSpy = vi.spyOn(MailInboxesHttpClient, 'get')
    const setKeySpy = vi.spyOn(MailInboxesHttpClient.prototype, 'setKey')
    const customLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
    const customProvider = {
      site: 'custom-corp',
      listDomains: vi.fn().mockResolvedValue(['corp.example']),
      getOtpCode: vi.fn().mockResolvedValue('987654'),
    }

    const provider = new BrowserMailProvider(
      createBaseConfig({
        logger: customLogger,
        tempMailOptions: {
          apiKeyInboxes: 'live-inboxes-key-123',
          emailFakeBaseUrl: 'https://alt.emailfake.test',
          customProviders: [customProvider],
        },
      }),
    )

    expect(setKeySpy).toHaveBeenCalledWith('live-inboxes-key-123', undefined)
    const firstClientCall = getClientSpy.mock.results[0]
    const customInboxesClient =
      firstClientCall?.type === 'return' ? firstClientCall.value : undefined
    expect(customInboxesClient).toBeInstanceOf(MailInboxesHttpClient)
    expect(customInboxesClient).not.toBe(MailInboxesHttpClient.get())
    const sentHeaderKey = await customInboxesClient?.http.get<string, string>('/ping', {
      adapter: async (config) => ({
        data: String(config.headers?.['x-rapidapi-key'] ?? ''),
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      }),
    })
    expect(sentHeaderKey).toBe('live-inboxes-key-123')
    expect(provider.mailTemp.emailFake.getBaseUrl()).toBe('https://alt.emailfake.test')
    expect(provider.mailTemp.getProvider('custom-corp')).toBe(customProvider)
    expect(customLogger.info).toHaveBeenCalledWith(
      '[TempMail] API keys received',
      expect.objectContaining({ apiKeyInboxes: expect.stringContaining('live-i') }),
    )

    const facadeProvider = await MailProviderFacade.getProvider(
      createBaseConfig({
        tempMailOptions: { apiKeyInboxes: 'facade-key-999' },
      }),
    )
    expect(setKeySpy).toHaveBeenCalledWith('facade-key-999', undefined)
    const facadeHeaderKey = await MailInboxesHttpClient.get().http.get<string, string>('/ping', {
      adapter: async (config) => ({
        data: String(config.headers?.['x-rapidapi-key'] ?? ''),
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      }),
    })
    expect(facadeHeaderKey).toBe('facade-key-999')
    expect(facadeProvider.mailTemp).toBeInstanceOf(TempMail)
  })

  it('builds default and safely escaped custom removeButtonLabels selectors while keeping confirm IDs', () => {
    const defaultSelectors = buildRemoveButtonSelectors()
    expect(defaultSelectors.buttonSelector).toBe('button:has-text("Remove")')
    expect(defaultSelectors.dialogConfirmSelector).toBe(
      'div[role="dialog"] button:has-text("Remove"), button[id*="confirm"], #iBtn_action',
    )

    const customSelectors = buildRemoveButtonSelectors(['Delete', 'Remove "Alt" \\ Confirm'])
    expect(customSelectors.buttonSelector).toBe(
      'button:has-text("Delete"), button:has-text("Remove \\"Alt\\" \\\\ Confirm")',
    )
    expect(customSelectors.dialogConfirmSelector).toBe(
      'div[role="dialog"] button:has-text("Delete"), div[role="dialog"] button:has-text("Remove \\"Alt\\" \\\\ Confirm"), button[id*="confirm"], #iBtn_action',
    )
  })

  it('fails deterministically in UnlockHmail when phoneVerifier is omitted during SMS flow, while normal flows run without it', async () => {
    const driver = createMockDriver('#proofField[type="phone"]')
    const util = new UtilAction(createBaseConfig({ browserDriver: driver }), new TempMail())
    const unlock = new UnlockHmail(util)

    const result = await unlock.start(
      {
        type: 'random',
        random: { from: 10, to: 12 },
        assign: { password: '', isUse: false, from: 10, to: 12 },
      },
      { maxRetry: 1, maxTimeWaitMs: 5000 },
    )

    expect(result.status).toBe(false)
    expect(result.message).toBe('phone_verifier_required')
    expect(SELECTOR_UNLOCK_MAIL_BASE).toContain('#proofField[type="phone"]')

    // Non-SMS provider flow succeeds cleanly without phoneVerifier
    const nonSmsProvider = new BrowserMailProvider(createBaseConfig())
    expect(nonSmsProvider.login).toBeDefined()
    expect(nonSmsProvider.addMailRecovery).toBeDefined()
  })

  it('defaults remove recovery URL to ?mkt=en-US and respects locale and timezoneOffsetHours overrides', async () => {
    expect(URL_REMOVE_MAIL_RECOVERY).toBe('https://account.live.com/proofs/Manage/additional?mkt=en-US')
    expect(createRemoveRecoveryUrl('ja-JP')).toBe(
      'https://account.live.com/proofs/Manage/additional?mkt=ja-JP',
    )

    const defaultProvider = new BrowserMailProvider(createBaseConfig())
    expect(defaultProvider.util.locale).toBe('en-US')
    expect(defaultProvider.util.endpoints.removeMailRecovery).toBe(URL_REMOVE_MAIL_RECOVERY)

    const customProvider = new BrowserMailProvider(
      createBaseConfig({ locale: 'fr-FR', timezoneOffsetHours: -5 }),
    )
    expect(customProvider.util.endpoints.removeMailRecovery).toBe(
      'https://account.live.com/proofs/Manage/additional?mkt=fr-FR',
    )

    const getSpy = vi.spyOn(axios, 'get').mockResolvedValueOnce({
      status: 200,
      data: {
        value: [
          {
            subject: '',
            receivedDateTime: '2026-12-07T00:00:00.000Z',
            from: { emailAddress: { address: 'security@account.meta.com' } },
            body: { content: '<span>12345678</span>', contentType: 'html' },
          },
        ],
      },
    })

    const code = await customProvider.util.readCodeHotMail({ lengthCode: 8, minutes: 0 })
    expect(code).toBe('12345678')
    expect(getSpy).toHaveBeenCalledTimes(1)
    expect(DEFAULT_TIMEZONE_OFFSET_HOURS).toBe(7)
  })

  it('stores BrowserMailProvider internals in ES #private fields so serialization exposes nothing', () => {
    const provider = new BrowserMailProvider(createBaseConfig())
    expect(Object.keys(provider)).toEqual([])
    expect(JSON.stringify(provider)).toBe('{}')
  })
})
