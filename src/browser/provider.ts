import type { BrowserMailConfig, BrowserMailProviderContract } from '../contracts/browser'
import { TempMail } from '../tempmail'
import {
  AddMailRecovery,
  ChangePasswordMail,
  GetTokenMail,
  LoginHmail,
  RemoveAllMail,
  RemoveRecoveryMail,
  UnlockHmail,
} from './actions'
import { UtilAction } from './utils'

/**
 * BrowserMailProvider — High-level browser automation provider for Hotmail/Outlook accounts.
 * Forwards `tempMailOptions` (including `apiKeyInboxes`, `customProviders`, `emailFakeBaseUrl`)
 * and `logger` directly into its `TempMail` instance.
 */
export class BrowserMailProvider implements BrowserMailProviderContract {
  readonly #loginHmail: LoginHmail
  readonly #utilAction: UtilAction
  readonly #tempMail: TempMail

  readonly #addMailRecoveryAction: AddMailRecovery
  readonly #changePasswordMailAction: ChangePasswordMail
  readonly #removeAllMailAction: RemoveAllMail
  readonly #unlockHmailAction: UnlockHmail
  readonly #removeRecoveryMailAction: RemoveRecoveryMail
  readonly #getTokenMailAction: GetTokenMail

  constructor(payload: BrowserMailConfig) {
    this.#tempMail = new TempMail({
      logger: payload.config.logger,
      ...payload.config.tempMailOptions,
    })
    this.#utilAction = new UtilAction(payload, this.#tempMail)

    this.#loginHmail = new LoginHmail(this.#utilAction)
    this.#unlockHmailAction = new UnlockHmail(this.#utilAction)
    this.#removeAllMailAction = new RemoveAllMail(this.#utilAction)
    this.#getTokenMailAction = new GetTokenMail(this.#utilAction)
    this.#addMailRecoveryAction = new AddMailRecovery(this.#utilAction)
    this.#changePasswordMailAction = new ChangePasswordMail(
      this.#utilAction,
      this.#addMailRecoveryAction,
    )
    this.#removeRecoveryMailAction = new RemoveRecoveryMail(
      this.#utilAction,
      this.#addMailRecoveryAction,
    )
  }

  public get login(): LoginHmail {
    return this.#loginHmail
  }

  public get addMailRecovery(): AddMailRecovery {
    return this.#addMailRecoveryAction
  }

  public get changePasswordMail(): ChangePasswordMail {
    return this.#changePasswordMailAction
  }

  public get removeAllMail(): RemoveAllMail {
    return this.#removeAllMailAction
  }

  public get unlockHmail(): UnlockHmail {
    return this.#unlockHmailAction
  }

  public get removeRecoveryMail(): RemoveRecoveryMail {
    return this.#removeRecoveryMailAction
  }

  public get getTokenMail(): GetTokenMail {
    return this.#getTokenMailAction
  }

  public get util(): UtilAction {
    return this.#utilAction
  }

  public get mailTemp(): TempMail {
    return this.#tempMail
  }
}
