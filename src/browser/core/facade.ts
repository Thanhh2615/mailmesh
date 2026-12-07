import type { BrowserMailConfig, BrowserMailProviderContract } from '../../contracts/browser'
import { MailPluginLoader } from './plugin-loader'
import { MailProviderRegistry } from './registry'

export class MailProviderFacade {
  public static async getProvider(
    payload: BrowserMailConfig,
  ): Promise<BrowserMailProviderContract> {
    await MailPluginLoader.loadPlugin(payload.type, payload.config.logger)
    return MailProviderRegistry.getFactory(payload.type).create(payload)
  }
}
