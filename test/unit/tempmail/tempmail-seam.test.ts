import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TempMailProvider } from '../../../src/contracts'
import { TEMP_MAIL_SITES } from '../../../src/contracts'
import { TempMail } from '../../../src/tempmail'

function createMockProvider(
  site: string,
  domains: string[],
  otpCode?: string,
  meta?: { id?: string; label?: string },
): TempMailProvider {
  return {
    site,
    id: meta?.id,
    label: meta?.label,
    listDomains: vi.fn().mockResolvedValue(domains),
    getOtpCode: vi.fn().mockResolvedValue(otpCode),
  }
}

describe('TempMail plugin seam & routing parity', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('prepends customProviders ahead of built-in adapters and surfaces them in listProviders()', async () => {
    const custom = createMockProvider('custom_corp', ['corp.example'], '111222', {
      id: 'corp.example',
      label: 'Corp Mail',
    })
    const fallbackCustom = createMockProvider('custom_no_meta', ['nometa.example'])

    const tempMail = new TempMail({ customProviders: [custom, fallbackCustom] })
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

    const providers = await tempMail.listProviders()
    expect(providers[0]).toEqual({
      id: 'corp.example',
      label: 'Corp Mail',
      site: 'custom_corp',
      domains: ['corp.example'],
    })
    expect(providers[1]).toEqual({
      id: 'custom_no_meta',
      label: 'custom_no_meta',
      site: 'custom_no_meta',
      domains: ['nometa.example'],
    })
    expect(providers.map((p) => p.site)).toEqual([
      'custom_corp',
      'custom_no_meta',
      TEMP_MAIL_SITES.INBOXES,
      TEMP_MAIL_SITES.FVIAINBOXES,
      TEMP_MAIL_SITES.MAIL_TM,
      TEMP_MAIL_SITES.SMVMAIL,
      TEMP_MAIL_SITES.GUERRILLA,
      TEMP_MAIL_SITES.MOAKT,
      TEMP_MAIL_SITES.EMAILFAKE,
    ])
  })

  it('supports registerProvider with prepend/append priority and getProvider lookup', async () => {
    const tempMail = new TempMail()
    const first = createMockProvider('first_custom', ['first.test'], '123123')
    const last = createMockProvider('last_custom', ['last.test'], '456456')

    tempMail.registerProvider(first, { priority: 'prepend' })
    tempMail.registerProvider(last, { priority: 'append' })

    expect(tempMail.getProvider('first_custom')).toBe(first)
    expect(tempMail.getProvider('last_custom')).toBe(last)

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

    const list = await tempMail.listProviders()
    expect(list[0]?.site).toBe('first_custom')
    expect(list[list.length - 1]?.site).toBe('last_custom')
  })

  it('fast-paths known fviainboxes domains in detectSite without querying adapters', async () => {
    const tempMail = new TempMail()
    const inboxesSpy = vi.spyOn(tempMail.inboxes, 'listDomain')
    const fviaSpy = vi.spyOn(tempMail.fviainboxes, 'listDomain')

    expect(await tempMail.detectSite('alice@fviainboxes.com')).toBe(TEMP_MAIL_SITES.FVIAINBOXES)
    expect(await tempMail.detectSite('bob@dropinboxes.com')).toBe(TEMP_MAIL_SITES.FVIAINBOXES)
    expect(inboxesSpy).not.toHaveBeenCalled()
    expect(fviaSpy).not.toHaveBeenCalled()
  })

  it('retries only detected provider when site matches, and falls back across all providers when unknown', async () => {
    const custom = createMockProvider('custom_known', ['known.test'])
    ;(custom.getOtpCode as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce('998877')

    const tempMail = new TempMail({ customProviders: [custom] })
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
    const inboxesSpy = vi.spyOn(tempMail.inboxes, 'getListMessageInboxes')

    const knownOtp = await tempMail.getOtpCode('u@known.test', '', 2, 1)
    expect(knownOtp).toBe('998877')
    expect(custom.getOtpCode).toHaveBeenCalledTimes(2)
    expect(inboxesSpy).not.toHaveBeenCalled()

    const fallbackProvider = createMockProvider('custom_fallback', ['other.test'], '554433')
    const tempMail2 = new TempMail({ customProviders: [fallbackProvider] })
    vi.spyOn(tempMail2, 'detectSite').mockResolvedValue(undefined)
    vi.spyOn(tempMail2.inboxes, 'getListMessageInboxes').mockResolvedValue([])
    vi.spyOn(tempMail2.fviainboxes, 'getListMessages').mockResolvedValue({ result: [] })
    vi.spyOn(tempMail2.mailTm, 'getTokenAccount').mockResolvedValue({ token: '', id: '' })
    vi.spyOn(tempMail2.smvmail, 'listMessage').mockResolvedValue({
      data: { docs: [], totalDocs: 0, limit: 0, page: 0, totalPages: 0 },
    })
    vi.spyOn(tempMail2.guerrilla, 'getEmailAddress').mockResolvedValue({
      email_addr: '',
      sid_token: '',
    })
    vi.spyOn(tempMail2.moakt, 'createInbox').mockResolvedValue('')
    vi.spyOn(tempMail2.emailFake, 'createInbox').mockResolvedValue('')

    const unknownOtp = await tempMail2.getOtpCode('u@unknown.test', '', 1, 1)
    expect(unknownOtp).toBe('554433')
    expect(fallbackProvider.getOtpCode).toHaveBeenCalledWith('u@unknown.test', '')
  })

  it('defaults emailFakeBaseUrl to https://emailfake.com and honors custom override', () => {
    const defaultTempMail = new TempMail()
    expect(defaultTempMail.emailFake.getBaseUrl()).toBe('https://emailfake.com')

    const customTempMail = new TempMail({ emailFakeBaseUrl: 'https://mirror.emailfake.test/' })
    expect(customTempMail.emailFake.getBaseUrl()).toBe('https://mirror.emailfake.test')
  })

  it('hides api keys and internal providers from JSON.stringify and Object.keys', () => {
    const tempMail = new TempMail({ apiKeyInboxes: 'super-secret-rapidapi-key' })
    expect(Object.keys(tempMail)).toEqual([])
    expect(JSON.stringify(tempMail)).toBe('{}')
  })
})
