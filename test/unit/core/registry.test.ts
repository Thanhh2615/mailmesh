import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MailProviderRegistry } from '../../../src/browser/core'
import { MAIL_PROVIDERS } from '../../../src/contracts'
import type { BrowserMailProviderFactory, MailProviderType } from '../../../src/contracts/browser'

describe('MailProviderRegistry', () => {
  beforeEach(() => {
    MailProviderRegistry.clear()
  })

  it('registers and retrieves a factory', () => {
    const mockFactory: BrowserMailProviderFactory = {
      create: vi.fn(),
    }

    MailProviderRegistry.register(MAIL_PROVIDERS.HMAIL, mockFactory)

    const result = MailProviderRegistry.getFactory(MAIL_PROVIDERS.HMAIL)
    expect(result).toBe(mockFactory)
  })

  it('throws an error for unregistered provider type', () => {
    expect(() => {
      MailProviderRegistry.getFactory('nonexistent' as MailProviderType)
    }).toThrow("[Provider Registry] No factory registered for 'nonexistent'")
  })

  it('returns registered provider types via listProviders', () => {
    const mockFactory1: BrowserMailProviderFactory = { create: vi.fn() }
    const mockFactory2: BrowserMailProviderFactory = { create: vi.fn() }

    MailProviderRegistry.register(MAIL_PROVIDERS.HMAIL, mockFactory1)
    MailProviderRegistry.register('custom' as MailProviderType, mockFactory2)

    const providers = MailProviderRegistry.listProviders()
    expect(providers).toContain(MAIL_PROVIDERS.HMAIL)
    expect(providers).toContain('custom')
    expect(providers).toHaveLength(2)
  })

  it('overwrites an existing registration', () => {
    const firstFactory: BrowserMailProviderFactory = { create: vi.fn() }
    const secondFactory: BrowserMailProviderFactory = { create: vi.fn() }

    MailProviderRegistry.register(MAIL_PROVIDERS.HMAIL, firstFactory)
    MailProviderRegistry.register(MAIL_PROVIDERS.HMAIL, secondFactory)

    const result = MailProviderRegistry.getFactory(MAIL_PROVIDERS.HMAIL)
    expect(result).toBe(secondFactory)
    expect(result).not.toBe(firstFactory)
    expect(MailProviderRegistry.listProviders()).toHaveLength(1)
  })
})
