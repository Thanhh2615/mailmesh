import https from 'node:https'
import tls from 'node:tls'

function shuffleCiphers(arr: string[]): string[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const current = arr[i]
    const target = arr[j]
    if (current !== undefined && target !== undefined) {
      arr[i] = target
      arr[j] = current
    }
  }
  return arr
}

/**
 * Get shuffled cipher list.
 * TLS 1.3 ciphers (first 3) are shuffled separately for security.
 */
export function getShuffledCiphers(): string {
  const defaultCiphers = tls.DEFAULT_CIPHERS.split(':')
  const tls13Ciphers = shuffleCiphers([...defaultCiphers.slice(0, 3)])
  const otherCiphers = shuffleCiphers([...defaultCiphers.slice(3)])
  return [...tls13Ciphers, ...otherCiphers].join(':')
}

export function createStealthAgent(options?: https.AgentOptions): https.Agent {
  return new https.Agent({
    ...options,
    ciphers: getShuffledCiphers(),
    keepAlive: true,
    timeout: 30000,
  })
}

export function getDefaultCiphers(): string[] {
  return tls.DEFAULT_CIPHERS.split(':')
}

export function isCipherShufflingSupported(): boolean {
  try {
    const ciphers = tls.DEFAULT_CIPHERS
    return typeof ciphers === 'string' && ciphers.length > 0
  } catch {
    return false
  }
}
