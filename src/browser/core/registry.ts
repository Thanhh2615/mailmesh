import type { BrowserMailProviderFactory, MailProviderType } from '../../contracts/browser'

export class MailProviderRegistry {
  static #factories = new Map<string, BrowserMailProviderFactory>()

  public static register(type: MailProviderType, factory: BrowserMailProviderFactory): void {
    MailProviderRegistry.#factories.set(type, factory)
  }

  public static getFactory(type: MailProviderType): BrowserMailProviderFactory {
    const factory = MailProviderRegistry.#factories.get(type)
    if (!factory) {
      throw new Error(`[Provider Registry] No factory registered for '${type}'`)
    }
    return factory
  }

  public static listProviders(): string[] {
    return Array.from(MailProviderRegistry.#factories.keys())
  }

  public static clear(): void {
    MailProviderRegistry.#factories.clear()
  }
}
