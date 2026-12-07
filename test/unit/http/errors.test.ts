import type { AxiosError } from 'axios'
import { describe, expect, it } from 'vitest'
import {
  AuthenticationError,
  AuthorizationError,
  classifyError,
  HttpError,
  isAuthenticationError,
  isAuthorizationError,
  isHttpError,
  isNetworkError,
  isNotFoundError,
  isServerError,
  isTimeoutError,
  isValidationError,
  NetworkError,
  NotFoundError,
  ServerError,
  TimeoutError,
  ValidationError,
} from '../../../src/http/errors'

describe('HttpError', () => {
  it('stores message, statusCode, and originalError', () => {
    const original = new Error('original') as AxiosError
    const error = new HttpError('test error', 500, original)

    expect(error.message).toBe('test error')
    expect(error.statusCode).toBe(500)
    expect(error.originalError).toBe(original)
    expect(error.name).toBe('HttpError')
  })

  it('extends Error', () => {
    const error = new HttpError('test')
    expect(error).toBeInstanceOf(Error)
    expect(error).toBeInstanceOf(HttpError)
  })

  it('allows optional statusCode and originalError', () => {
    const error = new HttpError('test')
    expect(error.statusCode).toBeUndefined()
    expect(error.originalError).toBeUndefined()
  })
})

describe('NetworkError', () => {
  it('has undefined statusCode and name NetworkError', () => {
    const error = new NetworkError()
    expect(error.statusCode).toBeUndefined()
    expect(error.name).toBe('NetworkError')
    expect(error.message).toBe('Network error')
  })

  it('extends HttpError', () => {
    const error = new NetworkError()
    expect(error).toBeInstanceOf(HttpError)
  })

  it('accepts custom message and originalError', () => {
    const original = new Error('conn refused') as AxiosError
    const error = new NetworkError('custom msg', original)
    expect(error.message).toBe('custom msg')
    expect(error.originalError).toBe(original)
  })
})

describe('TimeoutError', () => {
  it('has statusCode 408', () => {
    const error = new TimeoutError()
    expect(error.statusCode).toBe(408)
    expect(error.name).toBe('TimeoutError')
    expect(error.message).toBe('Request timeout')
  })

  it('extends HttpError', () => {
    expect(new TimeoutError()).toBeInstanceOf(HttpError)
  })
})

describe('ValidationError', () => {
  it('stores errors record', () => {
    const errors = { email: ['invalid format'] }
    const error = new ValidationError('Validation failed', 422, errors)
    expect(error.errors).toEqual({ email: ['invalid format'] })
    expect(error.statusCode).toBe(422)
    expect(error.name).toBe('ValidationError')
  })

  it('extends HttpError', () => {
    expect(new ValidationError('fail', 400)).toBeInstanceOf(HttpError)
  })
})

describe('AuthenticationError', () => {
  it('has statusCode 401', () => {
    const error = new AuthenticationError()
    expect(error.statusCode).toBe(401)
    expect(error.name).toBe('AuthenticationError')
    expect(error.message).toBe('Unauthorized')
  })

  it('extends HttpError', () => {
    expect(new AuthenticationError()).toBeInstanceOf(HttpError)
  })
})

describe('AuthorizationError', () => {
  it('has statusCode 403', () => {
    const error = new AuthorizationError()
    expect(error.statusCode).toBe(403)
    expect(error.name).toBe('AuthorizationError')
    expect(error.message).toBe('Forbidden')
  })

  it('extends HttpError', () => {
    expect(new AuthorizationError()).toBeInstanceOf(HttpError)
  })
})

describe('NotFoundError', () => {
  it('has statusCode 404', () => {
    const error = new NotFoundError()
    expect(error.statusCode).toBe(404)
    expect(error.name).toBe('NotFoundError')
    expect(error.message).toBe('Resource not found')
  })

  it('extends HttpError', () => {
    expect(new NotFoundError()).toBeInstanceOf(HttpError)
  })
})

describe('ServerError', () => {
  it('stores statusCode from constructor', () => {
    const error = new ServerError('Internal error', 503)
    expect(error.statusCode).toBe(503)
    expect(error.name).toBe('ServerError')
    expect(error.message).toBe('Internal error')
  })

  it('extends HttpError', () => {
    expect(new ServerError('err', 500)).toBeInstanceOf(HttpError)
  })
})

describe('type guards', () => {
  const httpError = new HttpError('http', 500)
  const networkError = new NetworkError()
  const timeoutError = new TimeoutError()
  const validationError = new ValidationError('bad', 422)
  const authenticationError = new AuthenticationError()
  const authorizationError = new AuthorizationError()
  const notFoundError = new NotFoundError()
  const serverError = new ServerError('srv', 500)
  const plainError = new Error('plain')

  it('checks isHttpError', () => {
    expect(isHttpError(httpError)).toBe(true)
    expect(isHttpError(networkError)).toBe(true)
    expect(isHttpError(timeoutError)).toBe(true)
    expect(isHttpError(validationError)).toBe(true)
    expect(isHttpError(authenticationError)).toBe(true)
    expect(isHttpError(authorizationError)).toBe(true)
    expect(isHttpError(notFoundError)).toBe(true)
    expect(isHttpError(serverError)).toBe(true)
    expect(isHttpError(plainError)).toBe(false)
  })

  it('checks specific error guards', () => {
    expect(isNetworkError(networkError)).toBe(true)
    expect(isNetworkError(httpError)).toBe(false)
    expect(isTimeoutError(timeoutError)).toBe(true)
    expect(isTimeoutError(networkError)).toBe(false)
    expect(isValidationError(validationError)).toBe(true)
    expect(isValidationError(httpError)).toBe(false)
    expect(isAuthenticationError(authenticationError)).toBe(true)
    expect(isAuthenticationError(authorizationError)).toBe(false)
    expect(isAuthorizationError(authorizationError)).toBe(true)
    expect(isAuthorizationError(authenticationError)).toBe(false)
    expect(isNotFoundError(notFoundError)).toBe(true)
    expect(isNotFoundError(httpError)).toBe(false)
    expect(isServerError(serverError)).toBe(true)
    expect(isServerError(httpError)).toBe(false)
  })
})

describe('classifyError', () => {
  function makeAxiosError(options: {
    response?: { status: number; data?: unknown }
    code?: string
    message?: string
  }): AxiosError {
    return {
      response: options.response as AxiosError['response'],
      code: options.code,
      message: options.message ?? 'Request failed',
      isAxiosError: true,
      name: 'AxiosError',
      toJSON: () => ({}),
    } as AxiosError
  }

  it('returns TimeoutError when no response and code is ECONNABORTED', () => {
    const error = makeAxiosError({ code: 'ECONNABORTED', message: 'timeout of 5000ms exceeded' })
    const result = classifyError(error)
    expect(result).toBeInstanceOf(TimeoutError)
    expect(result.statusCode).toBe(408)
  })

  it('returns TimeoutError when no response and message includes timeout', () => {
    const error = makeAxiosError({ message: 'Connection timeout' })
    expect(classifyError(error)).toBeInstanceOf(TimeoutError)
  })

  it('returns NetworkError when no response and not a timeout', () => {
    const error = makeAxiosError({ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' })
    const result = classifyError(error)
    expect(result).toBeInstanceOf(NetworkError)
    expect(result.statusCode).toBeUndefined()
  })

  it('returns AuthenticationError for status 401', () => {
    const error = makeAxiosError({ response: { status: 401, data: { message: 'Invalid token' } } })
    const result = classifyError(error)
    expect(result).toBeInstanceOf(AuthenticationError)
    expect(result.statusCode).toBe(401)
    expect(result.message).toBe('Invalid token')
  })

  it('returns AuthorizationError for status 403', () => {
    const error = makeAxiosError({ response: { status: 403, data: { message: 'Access denied' } } })
    const result = classifyError(error)
    expect(result).toBeInstanceOf(AuthorizationError)
    expect(result.statusCode).toBe(403)
  })

  it('returns NotFoundError for status 404', () => {
    const error = makeAxiosError({ response: { status: 404, data: {} } })
    const result = classifyError(error)
    expect(result).toBeInstanceOf(NotFoundError)
    expect(result.statusCode).toBe(404)
  })

  it('returns ValidationError for status 400-499 (not 401/403/404)', () => {
    const error = makeAxiosError({
      response: { status: 422, data: { message: 'Unprocessable', errors: { name: ['required'] } } },
    })
    const result = classifyError(error)
    expect(result).toBeInstanceOf(ValidationError)
    expect(result.statusCode).toBe(422)
    expect((result as ValidationError).errors).toEqual({ name: ['required'] })
  })

  it('returns ValidationError for status 400', () => {
    const error = makeAxiosError({ response: { status: 400, data: { message: 'Bad request' } } })
    expect(classifyError(error)).toBeInstanceOf(ValidationError)
  })

  it('returns ServerError for status 500+', () => {
    const error = makeAxiosError({ response: { status: 502, data: { message: 'Bad gateway' } } })
    const result = classifyError(error)
    expect(result).toBeInstanceOf(ServerError)
    expect(result.statusCode).toBe(502)
  })

  it('returns ServerError for status 500', () => {
    const error = makeAxiosError({ response: { status: 500, data: {} } })
    const result = classifyError(error)
    expect(result).toBeInstanceOf(ServerError)
    expect(result.statusCode).toBe(500)
  })

  it('returns HttpError for other status codes', () => {
    const error = makeAxiosError({ response: { status: 301, data: {} } })
    const result = classifyError(error)
    expect(result).toBeInstanceOf(HttpError)
    expect(result.statusCode).toBe(301)
  })

  it('falls back to error.message when response data has no message', () => {
    const error = makeAxiosError({
      response: { status: 500, data: null },
      message: 'axios error msg',
    })
    expect(classifyError(error).message).toBe('axios error msg')
  })
})
