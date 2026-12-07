/**
 * Structured progress notification contract replacing internal IPC log callbacks.
 */

export interface ProgressPayload<TModule extends string = 'mailmesh'> {
  action: string
  key: string
  mess: string
  success?: boolean | undefined
  module?: TModule | undefined
  uidTarget?: string | undefined
}

export type ProgressCallback<TModule extends string = 'mailmesh'> = (
  options: ProgressPayload<TModule>,
) => Promise<boolean>
