import { describe, expect, it } from 'vitest'
import {
  isAccountLocked,
  isKmsiPage,
  isRecoveryRequired,
  isWrongPassword,
} from '../../../../src/client/features/login/detect'

describe('html-indicators', () => {
  describe('isWrongPassword', () => {
    it.each([
      ['incorrect', '<div>Your credentials are incorrect</div>'],
      ['wrong password', '<div>You entered a wrong password</div>'],
      ['sErrTxt', '<div id="sErrTxt">Error</div>'],
      ['Your account or password is incorrect', '<span>Your account or password is incorrect.</span>'],
      ['password is incorrect', '<p>The password is incorrect</p>'],
    ])('returns true when HTML contains "%s"', (_indicator, html) => {
      expect(isWrongPassword(html)).toBe(true)
    })

    it('returns false for unrelated HTML', () => {
      expect(isWrongPassword('<html><body>Welcome!</body></html>')).toBe(false)
    })

    it('matches case-insensitively', () => {
      expect(isWrongPassword('<div>INCORRECT credentials</div>')).toBe(true)
      expect(isWrongPassword('<div>Wrong Password</div>')).toBe(true)
    })
  })

  describe('isAccountLocked', () => {
    it.each([
      ['account has been locked', '<div>Your account has been locked</div>'],
      ['account is locked', '<div>This account is locked</div>'],
      ['too many attempts', '<div>Too many attempts detected</div>'],
      ['suspicious activity', '<div>We detected suspicious activity</div>'],
    ])('returns true when HTML contains "%s"', (_indicator, html) => {
      expect(isAccountLocked(html)).toBe(true)
    })

    it('returns false for unrelated HTML', () => {
      expect(isAccountLocked('<html><body>Login page</body></html>')).toBe(false)
    })

    it('matches case-insensitively', () => {
      expect(isAccountLocked('<div>ACCOUNT HAS BEEN LOCKED</div>')).toBe(true)
      expect(isAccountLocked('<div>Suspicious Activity</div>')).toBe(true)
    })
  })

  describe('isRecoveryRequired', () => {
    it.each([
      ['verify your identity', '<div>Please verify your identity</div>'],
      ['recovery', '<div>Account recovery required</div>'],
      ['proofs', '<div>Select one of the proofs below</div>'],
      ['OtcLoginEligibleProofs', '<script>var data={OtcLoginEligibleProofs:[]}</script>'],
    ])('returns true when HTML contains "%s"', (_indicator, html) => {
      expect(isRecoveryRequired(html)).toBe(true)
    })

    it('returns false for unrelated HTML', () => {
      expect(isRecoveryRequired('<html><body>Enter password</body></html>')).toBe(false)
    })

    it('matches case-insensitively', () => {
      expect(isRecoveryRequired('<div>VERIFY YOUR IDENTITY</div>')).toBe(true)
      expect(isRecoveryRequired('<div>Recovery Options</div>')).toBe(true)
    })
  })

  describe('isKmsiPage', () => {
    it('returns true when HTML contains "kmsi" (case insensitive)', () => {
      expect(isKmsiPage('<div id="kmsi">Keep me signed in?</div>')).toBe(true)
    })

    it('returns true for uppercase KMSI', () => {
      expect(isKmsiPage('<div id="KMSI">Prompt</div>')).toBe(true)
    })

    it('returns true when HTML contains "Stay signed in" (case sensitive)', () => {
      expect(isKmsiPage('<button>Stay signed in</button>')).toBe(true)
    })

    it('returns false for lowercase "stay signed in" without kmsi id', () => {
      expect(isKmsiPage('<button>stay signed in</button>')).toBe(false)
    })

    it('returns true for enabled flag "fKMSIEnabled":true', () => {
      expect(isKmsiPage('<script>var o={"fKMSIEnabled":true};</script>')).toBe(true)
    })

    it('returns false for unrelated HTML', () => {
      expect(isKmsiPage('<html><body>Login form</body></html>')).toBe(false)
    })

    it('returns false for disabled flag "fKMSIEnabled":false (error page)', () => {
      const errorPage
        = '<script>var ServerData={"sErrTxt":"Your account or password is incorrect.",'
          + '"fKMSIEnabled":false};</script>'
      expect(isKmsiPage(errorPage)).toBe(false)
      expect(isWrongPassword(errorPage)).toBe(true)
    })
  })
})
