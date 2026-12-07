import type { Logger, MailProviderType } from '../../contracts'
import { MAIL_PROVIDERS, noopLogger } from '../../contracts'
import { registerBrowserMailProvider } from '../factory'

const PLUGIN_REGISTRY: Record<MailProviderType, () => void> = {
  [MAIL_PROVIDERS.HMAIL]: registerBrowserMailProvider,
}

export class MailPluginLoader {
  public static async loadPlugin(
    providerId: MailProviderType,
    logger: Logger = noopLogger,
  ): Promise<void> {
    try {
      const registerFn = PLUGIN_REGISTRY[providerId]
      if (registerFn) {
        registerFn()
        return
      }
      throw new Error(`[Plugin Loader] No register function for ${providerId}`)
    } catch (error) {
      logger.error('[MailPluginLoader] Failed to load plugin', {
        providerId,
        message: String(error),
      })
      throw error
    }
  }
}
