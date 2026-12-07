import { describe, expect, it } from 'vitest'
import { isProofsInterrupt } from '../../../src/client/features/token/authorize-flow'

describe('isProofsInterrupt', () => {
  it('detects the proofs/Add interrupt by URL', () => {
    expect(isProofsInterrupt('<form action="https://account.live.com/proofs/Add?x=1"></form>')).toBe(
      true,
    )
  })

  it('detects via the skip element id', () => {
    expect(isProofsInterrupt('<a id="iShowSkip" href="#">Skip for now</a>')).toBe(true)
  })

  it('detects via the skip handler name', () => {
    expect(isProofsInterrupt('<script>function ProofVerificationSkipPressed(){}</script>')).toBe(
      true,
    )
  })

  it('returns false for unrelated pages', () => {
    expect(isProofsInterrupt('<html><body>Consent</body></html>')).toBe(false)
  })
})
