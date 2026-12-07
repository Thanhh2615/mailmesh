import type { BrowserUtilActionContext } from './context'

export class ValidationService {
  private readonly ctx: BrowserUtilActionContext

  constructor(ctx: BrowserUtilActionContext) {
    this.ctx = ctx
  }

  public async checkValidMail(): Promise<boolean> {
    if (!this.ctx.account.email || !this.ctx.account.password) {
      await this.ctx.logUpdate({
        action: 'login_mail',
        key: 'invalid_mail',
        mess: `invalid_mail|${this.ctx.account.email}`,
      })
      return false
    }

    await this.ctx.logUpdate({
      action: 'login_mail',
      key: 'valid_mail',
      mess: `valid_mail|${this.ctx.account.email}`,
    })

    return true
  }

  public async checkValidMailRecovery(): Promise<boolean> {
    if (!this.ctx.account.recoveryEmail) {
      await this.ctx.logUpdate({
        action: 'login_mail',
        key: 'invalid_mail_recovery',
        mess: `invalid_mail_recovery|${this.ctx.account.recoveryEmail}`,
      })
      return false
    }

    await this.ctx.logUpdate({
      action: 'login_mail',
      key: 'valid_mail_recovery',
      mess: `valid_mail_recovery|${this.ctx.account.recoveryEmail}`,
    })

    return true
  }
}
