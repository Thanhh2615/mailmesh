import type { ResolvedMailEndpoints } from '../../contracts'
import type {
  BrowserAccountData,
  BrowserDriver,
  Logger,
  PhoneVerifier,
  ProgressCallback,
} from '../../contracts/browser'
import type { TempMail } from '../../tempmail'

export interface BrowserUtilActionContext {
  account: BrowserAccountData
  browserDriver: BrowserDriver
  phoneVerifier?: PhoneVerifier | undefined
  tempMail: TempMail
  logger: Logger
  logUpdate: ProgressCallback
  getUidTarget: () => string | undefined
  endpoints: ResolvedMailEndpoints
  locale: string
  removeButtonLabels: readonly string[]
  timezoneOffsetHours: number
  /** Baseline message IDs snapshotted right before requesting a fviainboxes OTP */
  preExistingFviainboxesIds?: Map<string, Set<string>> | undefined
}
