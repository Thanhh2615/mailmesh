import { describe, expect, it } from 'vitest'
import {
  LoggedService,
  LOGIN_STATUS,
  MAIL_PROVIDERS,
  noopLogger,
  TEMP_MAIL_SITES,
} from '../../../src/contracts'

class TestLoggedService extends LoggedService {
  emitInfo(msg: string): void {
    this.logger.info(msg)
  }
}

describe('contracts', () => {
  it('exposes POJO constants with expected runtime literal values', () => {
    expect(MAIL_PROVIDERS.HMAIL).toBe('hmail')

    expect(TEMP_MAIL_SITES.INBOXES).toBe('mail_inboxes')
    expect(TEMP_MAIL_SITES.FVIAINBOXES).toBe('mail_fviainboxes')
    expect(TEMP_MAIL_SITES.MAIL_TM).toBe('mail_tm')
    expect(TEMP_MAIL_SITES.SMVMAIL).toBe('mail_smvmail')
    expect(TEMP_MAIL_SITES.GUERRILLA).toBe('mail_guerrilla')
    expect(TEMP_MAIL_SITES.MOAKT).toBe('mail_moakt')
    expect(TEMP_MAIL_SITES.EMAILFAKE).toBe('mail_emailfake')
    expect(Object.keys(TEMP_MAIL_SITES)).toHaveLength(7)

    expect(LOGIN_STATUS.SUCCESS).toBe('SUCCESS')
    expect(LOGIN_STATUS.RECOVERY_REQUIRED).toBe('RECOVERY_REQUIRED')
    expect(LOGIN_STATUS.WRONG_PASSWORD).toBe('WRONG_PASSWORD')
  })

  it('provides silent noopLogger and hides logger via ES private field on LoggedService', () => {
    expect(() => noopLogger.debug('a')).not.toThrow()
    expect(() => noopLogger.info('b')).not.toThrow()
    expect(() => noopLogger.warn('c')).not.toThrow()
    expect(() => noopLogger.error('d')).not.toThrow()

    const svc = new TestLoggedService()
    svc.emitInfo('hello')
    expect(Object.keys(svc)).toEqual([])
    expect(JSON.stringify(svc)).toBe('{}')
  })
})
