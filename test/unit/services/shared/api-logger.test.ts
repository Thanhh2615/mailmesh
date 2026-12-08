import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import axios, { AxiosHeaders } from 'axios'
import { afterEach, describe, expect, it } from 'vitest'
import { MailMeshContext } from '../../../../src/client/context'
import { attachApiLogger } from '../../../../src/client/shared/api-logger'

const tempDirs: string[] = []

function createTempLogDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mailmesh-apilog-'))
  tempDirs.push(dir)
  return dir
}

function readTraceRecords(dir: string): Array<Record<string, unknown>> {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
  return files.map((file) => JSON.parse(readFileSync(path.join(dir, file), 'utf8')))
}

describe('attachApiLogger redaction', () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) {
        rmSync(dir, { recursive: true, force: true })
      }
    }
    delete process.env.MAILMESH_API_LOG
    delete process.env.HMAIL_API_LOG
  })

  it('redacts sensitive fields in mixed case across JSON objects, serialized JSON strings, and form bodies', async () => {
    const dir = createTempLogDir()
    const client = axios.create({
      baseURL: 'https://login.example.test',
      adapter: async (config) => ({
        status: 200,
        statusText: 'OK',
        headers: new AxiosHeaders({
          'Set-Cookie': 'session=resp-secret',
          Canary: 'resp-canary-secret',
          'X-Request-Id': 'req-123',
        }),
        config,
        data: {
          apiCanary: 'canary-json-secret',
          userTicket: 'ticket-json-secret',
          FlowToken: 'flow-json-secret',
          PPFT: 'ppft-json-secret',
          oneTimeToken: 'ott-json-secret',
          ok: true,
        },
      }),
    })
    attachApiLogger(client, dir)

    await client.post(
      '/json-object',
      {
        oldPassword: 'old-pass-secret',
        OldPassword: 'old-pass-secret-2',
        password: 'pw-secret',
        passwd: 'pwd-secret',
        oneTimeToken: 'ott-secret',
        apiCanary: 'canary-secret',
        userTicket: 'ticket-secret',
        flowtoken: 'flow-secret',
        FlowToken: 'flow-secret-2',
        PPFT: 'ppft-secret',
        otc: '123456',
        access_token: 'acc-secret',
        refresh_token: 'ref-secret',
        client_secret: 'cli-secret',
        id_token: 'id-secret',
        visible: 'keep-me',
      },
      {
        headers: {
          Authorization: 'Bearer top-secret',
          Cookie: 'MSPAuth=cookie-secret',
          'x-rapidapi-key': 'rapid-secret',
          Canary: 'req-canary-secret',
          'X-Custom-Header': 'public-value',
        },
      },
    )

    const rawJsonWithEscapes =
      '{"oldPassword":"abc\\"def\\\\","apiCanary":"tok\\"tail","keep":"visible"}'
    await client.post('/json-string', rawJsonWithEscapes, {
      headers: { 'Content-Type': 'application/json' },
    })

    const formBody = new URLSearchParams({
      oldPassword: 'form-old-secret',
      oneTimeToken: 'form-ott-secret',
      apiCanary: 'form-canary-secret',
      userTicket: 'form-ticket-secret',
      FlowToken: 'form-flow-secret',
      PPFT: 'form-ppft-secret',
      password: 'form-pw-secret',
      otc: '654321',
      access_token: 'form-acc-secret',
      refresh_token: 'form-ref-secret',
      client_secret: 'form-cli-secret',
      id_token: 'form-id-secret',
      login: 'user@example.test',
    })
    await client.post('/form-body', formBody)

    const records = readTraceRecords(dir)
    expect(records).toHaveLength(3)

    const [objRec, escapedRec, formRec] = records
    if (!objRec || !escapedRec || !formRec) {
      throw new Error('Expected 3 trace records')
    }
    const reqHeaders = objRec.requestHeaders as Record<string, unknown>
    expect(reqHeaders.Authorization).toBe('[REDACTED]')
    expect(reqHeaders.Cookie).toBe('[REDACTED]')
    expect(reqHeaders['x-rapidapi-key']).toBe('[REDACTED]')
    expect(reqHeaders.Canary).toBe('[REDACTED]')
    expect(reqHeaders['X-Custom-Header']).toBe('public-value')

    const respHeaders = objRec.responseHeaders as Record<string, unknown>
    expect(respHeaders['Set-Cookie']).toBe('[REDACTED]')
    expect(respHeaders.Canary).toBe('[REDACTED]')
    expect(respHeaders['X-Request-Id']).toBe('req-123')

    const objReqBody = String(objRec.requestBody)
    for (const secret of [
      'old-pass-secret',
      'old-pass-secret-2',
      'pw-secret',
      'pwd-secret',
      'ott-secret',
      'canary-secret',
      'ticket-secret',
      'flow-secret',
      'flow-secret-2',
      'ppft-secret',
      '123456',
      'acc-secret',
      'ref-secret',
      'cli-secret',
      'id-secret',
    ]) {
      expect(objReqBody).not.toContain(secret)
    }
    expect(objReqBody).toContain('"visible":"keep-me"')

    const objRespBody = String(objRec.responseBody)
    for (const secret of [
      'canary-json-secret',
      'ticket-json-secret',
      'flow-json-secret',
      'ppft-json-secret',
      'ott-json-secret',
    ]) {
      expect(objRespBody).not.toContain(secret)
    }
    expect(objRespBody).toContain('"ok":true')

    const escapedReqBody = String(escapedRec.requestBody)
    expect(escapedReqBody).toBe(
      '{"oldPassword":"[REDACTED]","apiCanary":"[REDACTED]","keep":"visible"}',
    )
    expect(escapedReqBody).not.toContain('def')
    expect(escapedReqBody).not.toContain('tail')

    const formReqBody = String(formRec.requestBody)
    for (const secret of [
      'form-old-secret',
      'form-ott-secret',
      'form-canary-secret',
      'form-ticket-secret',
      'form-flow-secret',
      'form-ppft-secret',
      'form-pw-secret',
      '654321',
      'form-acc-secret',
      'form-ref-secret',
      'form-cli-secret',
      'form-id-secret',
    ]) {
      expect(formReqBody).not.toContain(secret)
    }
    expect(formReqBody).toContain('login=user%40example.test')
    expect(formReqBody).toContain('oldPassword=[REDACTED]')
    expect(formReqBody).toContain('PPFT=[REDACTED]')
  })

  it('redacts request headers, request body, and response body on error responses', async () => {
    const dir = createTempLogDir()
    const client = axios.create({
      baseURL: 'https://login.example.test',
      adapter: async (config) => {
        const err = Object.assign(new Error('Unauthorized'), {
          isAxiosError: true,
          config,
          response: {
            status: 401,
            data: '{"userTicket":"err-ticket-secret","reason":"expired"}',
          },
        })
        throw err
      },
    })
    attachApiLogger(client, dir)

    await expect(
      client.post(
        '/fail',
        { oldPassword: 'err-old-password', flowtoken: 'err-flow-secret', safe: 'ok' },
        {
          headers: {
            Authorization: 'Bearer err-auth-secret',
            Cookie: 'sid=err-cookie',
            'X-Trace': 'trace-7',
          },
        },
      ),
    ).rejects.toThrow('Unauthorized')

    const records = readTraceRecords(dir)
    expect(records).toHaveLength(1)
    const [errRec] = records
    if (!errRec) {
      throw new Error('Expected 1 error trace record')
    }
    expect(errRec.status).toBe(401)
    const reqHeaders = errRec.requestHeaders as Record<string, unknown>
    expect(reqHeaders.Authorization).toBe('[REDACTED]')
    expect(reqHeaders.Cookie).toBe('[REDACTED]')
    expect(reqHeaders['X-Trace']).toBe('trace-7')
    expect(String(errRec.requestBody)).not.toContain('err-old-password')
    expect(String(errRec.requestBody)).not.toContain('err-flow-secret')
    expect(String(errRec.requestBody)).toContain('"safe":"ok"')
    expect(String(errRec.responseBody)).toBe(
      '{"userTicket":"[REDACTED]","reason":"expired"}',
    )
  })

  it('remains disabled when MAILMESH_API_LOG and HMAIL_API_LOG are unset on MailMeshContext', async () => {
    delete process.env.MAILMESH_API_LOG
    delete process.env.HMAIL_API_LOG
    const dir = createTempLogDir()

    const ctx = new MailMeshContext({
      email: 'user@example.test',
      password: 'secret-password',
      recoveryEmail: 'rec@example.test',
    })
    ctx.client.defaults.adapter = async (config) => ({
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      data: 'ok',
    })

    const response = await ctx.client.get('/ping')
    expect(response.status).toBe(200)
    expect(readdirSync(dir)).toEqual([])
  })
})
