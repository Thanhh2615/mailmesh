import { MAIL_PROVIDERS } from '../contracts'
import type {
  BrowserMailConfig,
  BrowserMailProviderContract,
  BrowserMailProviderFactory,
} from '../contracts/browser'
import { MailProviderRegistry } from './core/registry'
import { BrowserMailProvider } from './provider'

export class BrowserMailFactory implements BrowserMailProviderFactory {
  public create(data: BrowserMailConfig): BrowserMailProviderContract {
    return new BrowserMailProvider(data)
  }
}

export function registerBrowserMailProvider(): void {
  MailProviderRegistry.register(MAIL_PROVIDERS.HMAIL, new BrowserMailFactory())
}
