export interface FviainboxesPollState {
  hasSnapshotted: boolean
  preExistingSeenIds: Set<string>
}

export interface OtpTrackerState {
  usedSmvmailIds: Set<string>
  usedFviainboxesIds: Set<string>
  switchedWrongProofForMail: Set<string>
}
