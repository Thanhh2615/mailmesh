/**
 * Neutral logger contract and private-field base service.
 */

export interface Logger {
  debug: (message: string, ...args: unknown[]) => void
  info: (message: string, ...args: unknown[]) => void
  warn: (message: string, ...args: unknown[]) => void
  error: (message: string, ...args: unknown[]) => void
}

export const noopLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
}

/**
 * Base class storing its logger in an ES private field so Object.keys() and
 * JSON.stringify() never expose internal state on subclasses.
 */
export class LoggedService {
  #logger: Logger

  constructor(logger?: Logger) {
    this.#logger = logger ?? noopLogger
  }

  protected get logger(): Logger {
    return this.#logger
  }
}
