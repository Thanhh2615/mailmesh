/**
 * Detect non-retryable fatal browser errors (closed page, context, or disconnected browser)
 * so action loops abort immediately instead of spinning until retry exhaustion.
 * Note: "Execution context was destroyed" is a transient navigation race and stays retryable.
 */
const FATAL_BROWSER_ERROR_PATTERNS = [
  'browser disconnected',
  'connection lost',
  'target page, context or browser has been closed',
  'target closed',
  'session closed',
  'browser has been closed',
  'browser closed',
  'protocol error',
]

export function isFatalBrowserError(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase()
  if (!message) {
    return false
  }
  return FATAL_BROWSER_ERROR_PATTERNS.some((pattern) => message.includes(pattern))
}
