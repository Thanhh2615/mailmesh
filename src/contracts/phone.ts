/**
 * Neutral SMS phone verification contract used by browser account unlock / phone OTP flows.
 */

export interface PhoneNumberRequest {
  appId: number
  carrier?: string | undefined
  prefix?: string | undefined
  number?: string | undefined
  sendSms?: number | undefined
}

export interface PhoneNumberResult {
  id?: number | undefined
  number: string
}

export interface PhoneCodeResult {
  sms: string
  code?: string | undefined
}

export interface PhoneVerifier {
  getNumber: (params: PhoneNumberRequest) => Promise<PhoneNumberResult | undefined>
  getCode: (id: number) => Promise<PhoneCodeResult | undefined>
}
