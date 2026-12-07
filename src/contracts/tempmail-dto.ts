/**
 * DTO definitions for the 7 built-in public temp-mail providers.
 */

export interface EmailFakeMessage {
  id: string
  from: string
  subject: string
  body?: string | undefined
  html?: string | undefined
}

export interface FviainboxesListPayload {
  domain: string
  username: string
}

export interface FviainboxesMessageInfoPayload {
  domain: string
  username: string
  messageId: string
}

export interface FviainboxesMessage {
  id: string
  subject: string
  from: string
  createdAt?: number | string | undefined
  seenAt?: number | undefined
  seen_date?: string | undefined
}

export interface FviainboxesResponse<T> {
  result: T[]
}

export interface GuerrillaAddress {
  email_addr: string
  sid_token: string
  email_timestamp?: number | undefined
  alias?: string | undefined
}

export interface GuerrillaMailItem {
  mail_id: string
  mail_from: string
  mail_subject: string
  mail_excerpt?: string | undefined
  mail_timestamp?: string | undefined
  mail_date?: string | undefined
  mail_read?: string | undefined
  att?: number | undefined
}

export interface GuerrillaList {
  list: GuerrillaMailItem[]
  count?: string | undefined
  email?: string | undefined
  ts?: number | undefined
  sid_token: string
}

export interface GuerrillaMail {
  mail_id: string
  mail_from: string
  mail_subject: string
  mail_body: string
  mail_date?: string | undefined
  att?: number | undefined
}

export interface MailInboxesActiveStatus {
  activated: boolean
}

export interface MailInboxesMessageItem {
  uid: string
  from: string
  subject: string
  date: string
}

export interface MailInboxesMessageDetail {
  text: string
  html: string
  attachments: string[]
  uid: string
  created_at: string
  created_at_epoch: number
  from: string
  to: string
  subject: string
}

export interface MailInboxesDeleteResponse {
  deleted: boolean
}

export interface MailInboxesDomainItem {
  qdn: string
}

export interface MailTmDomain {
  '@id': string
  '@type': string
  id: string
  domain: string
  isActive: boolean
  isPrivate: boolean
  createdAt: string
  updatedAt: string
}

export interface HydraCollection<T> {
  '@context': string
  '@id': string
  '@type': string
  'hydra:totalItems': number
  'hydra:member': T[]
}

export interface MailTmCreateAccountPayload {
  address: string
  password: string
}

export interface MailTmTokenResponse {
  token: string
  id: string
}

export interface MailTmAccountResponse {
  '@context': string
  '@id': string
  '@type': string
  id: string
  address: string
  quota: number
  used: number
  isDisabled: boolean
  isDeleted: boolean
  createdAt: string
  updatedAt: string
  detail?: string | undefined
}

export interface MailTmMessage {
  '@id': string
  '@type': string
  id: string
  msgid: string
  from: {
    address: string
    name: string
  }
  to: Array<{
    address: string
    name: string
  }>
  subject: string
  intro: string
  seen: boolean
  isDeleted: boolean
  hasAttachments: boolean
  size: number
  downloadUrl: string
  createdAt: string
  updatedAt: string
}

export interface MailTmMessageInfo extends MailTmMessage {
  text: string
  html: string[]
  verifications: string[]
  retention: boolean
  retentionDate: string
}

export interface MoaktMessage {
  id: string
  from: string
  subject: string
}

export interface SmvmailListResponse {
  status?: boolean | undefined
  retentionMinutes?: number | undefined
  data: {
    docs: Array<{
      _id: string
      to?: string | undefined
      from: string
      subject: string
      html?: string | null | undefined
      text?: string | null | undefined
      date?: string | undefined
      createdAt?: string | undefined
      updatedAt?: string | undefined
    }>
    totalDocs: number
    limit: number
    page: number
    totalPages: number
  }
}
