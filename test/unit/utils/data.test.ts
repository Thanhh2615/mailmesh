import { describe, expect, it } from 'vitest'
import {
  defaultResultAddMailRecovery,
  defaultResultChangePasswordMail,
  defaultResultGetTokenMail,
  defaultResultLoginMail,
  defaultResultRemoveAllDataMail,
  defaultResultRemoveMailRecovery,
  defaultResultUnlockMail,
} from '../../../src/utils/data'

describe('default result objects', () => {
  describe('common properties', () => {
    const allDefaults = [
      { name: 'defaultResultLoginMail', value: defaultResultLoginMail },
      { name: 'defaultResultAddMailRecovery', value: defaultResultAddMailRecovery },
      { name: 'defaultResultChangePasswordMail', value: defaultResultChangePasswordMail },
      { name: 'defaultResultRemoveAllDataMail', value: defaultResultRemoveAllDataMail },
      { name: 'defaultResultRemoveMailRecovery', value: defaultResultRemoveMailRecovery },
      { name: 'defaultResultUnlockMail', value: defaultResultUnlockMail },
      { name: 'defaultResultGetTokenMail', value: defaultResultGetTokenMail },
    ]

    it.each(allDefaults)('$name has status: false', ({ value }) => {
      expect(value.status).toBe(false)
    })

    it.each(allDefaults)('$name has message: ""', ({ value }) => {
      expect(value.message).toBe('')
    })
  })

  describe('all 7 default objects exist', () => {
    it('exports exactly 7 default result objects', () => {
      expect(defaultResultLoginMail).toBeDefined()
      expect(defaultResultAddMailRecovery).toBeDefined()
      expect(defaultResultChangePasswordMail).toBeDefined()
      expect(defaultResultRemoveAllDataMail).toBeDefined()
      expect(defaultResultRemoveMailRecovery).toBeDefined()
      expect(defaultResultUnlockMail).toBeDefined()
      expect(defaultResultGetTokenMail).toBeDefined()
    })
  })

  describe('defaultResultLoginMail', () => {
    it('has newPasswordMail: null', () => {
      expect(defaultResultLoginMail.newPasswordMail).toBeNull()
    })

    it('has newMailRecovery: null', () => {
      expect(defaultResultLoginMail.newMailRecovery).toBeNull()
    })

    it('has the correct shape', () => {
      expect(defaultResultLoginMail).toEqual({
        message: '',
        status: false,
        newPasswordMail: null,
        newMailRecovery: null,
      })
    })
  })

  describe('defaultResultAddMailRecovery', () => {
    it('has the same shape as defaultResultLoginMail', () => {
      expect(defaultResultAddMailRecovery).toEqual({
        message: '',
        status: false,
        newPasswordMail: null,
        newMailRecovery: null,
      })
    })
  })

  describe('defaultResultChangePasswordMail', () => {
    it('has the same shape as defaultResultLoginMail', () => {
      expect(defaultResultChangePasswordMail).toEqual({
        message: '',
        status: false,
        newPasswordMail: null,
        newMailRecovery: null,
      })
    })
  })

  describe('defaultResultRemoveAllDataMail', () => {
    it('has only message and status', () => {
      expect(defaultResultRemoveAllDataMail).toEqual({
        message: '',
        status: false,
      })
    })
  })

  describe('defaultResultRemoveMailRecovery', () => {
    it('has only message and status', () => {
      expect(defaultResultRemoveMailRecovery).toEqual({
        message: '',
        status: false,
      })
    })
  })

  describe('defaultResultGetTokenMail', () => {
    it('has accessToken: ""', () => {
      expect(defaultResultGetTokenMail.accessToken).toBe('')
    })

    it('has refreshToken: ""', () => {
      expect(defaultResultGetTokenMail.refreshToken).toBe('')
    })

    it('has the correct shape', () => {
      expect(defaultResultGetTokenMail).toEqual({
        message: '',
        status: false,
        accessToken: '',
        refreshToken: '',
      })
    })
  })

  describe('defaultResultUnlockMail', () => {
    it('has newPasswordMail: null', () => {
      expect(defaultResultUnlockMail.newPasswordMail).toBeNull()
    })

    it('has the correct shape', () => {
      expect(defaultResultUnlockMail).toEqual({
        message: '',
        status: false,
        newPasswordMail: null,
      })
    })
  })
})
