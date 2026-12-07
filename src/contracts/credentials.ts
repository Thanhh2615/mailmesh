/**
 * Account credentials and authentication flow data contracts.
 */

export interface MailMeshCredentials {
  email: string
  password: string
  recoveryEmail: string
  recoveryEmailPassword?: string | undefined
  apiKeyInboxes?: string | undefined
}

export interface LoginFlowData {
  flowToken: string
  uaid: string
  opId: string
  cookies: string
  contextId?: string | undefined
  bk?: string | undefined
  urlPost?: string | undefined
}

export interface OtcProof {
  type: number
  display: string
  data?: string | undefined
  isDefault: boolean
}

export interface AccountCredentials {
  hasPassword: boolean
  prefCredential?: number | undefined
  otcLoginEligibleProofs?: OtcProof[] | undefined
}

export interface GetCredentialTypeResponse {
  Username: string
  IfExistsResult: number
  Credentials: {
    HasPassword: number
    PrefCredential?: number | undefined
    OtcLoginEligibleProofs?: OtcProof[] | undefined
  }
  FlowToken?: string | undefined
  ErrorHR?: string | undefined
  ThrottleStatus?: number | undefined
}

export interface RecoveryProof {
  type: number
  display: string
  data: string
  isDefault: boolean
}

export interface BrowserAccountData {
  uid: string
  email: string
  password: string
  recoveryEmail: string
  recoveryEmailPassword: string
  accessToken: string
  refreshToken: string
  phoneNumber: string
}

export interface RecoveryEmailCredential {
  mail: string
  pass: string
}
