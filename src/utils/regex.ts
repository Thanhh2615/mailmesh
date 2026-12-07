import { noopLogger, type Logger } from '../contracts'

export function regexMatch(
  input: string,
  pattern: string,
  position: number = 0,
  logger: Logger = noopLogger,
): string {
  try {
    if (!input) {
      return ''
    }

    const match = input.match(new RegExp(pattern))
    if (match) {
      return match[position] ?? ''
    }
  } catch (error) {
    logger.debug('[regexMatch] Pattern failed', {
      pattern: String(pattern),
      message: String(error),
    })
  }

  return ''
}
