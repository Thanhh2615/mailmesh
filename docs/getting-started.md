# Getting Started

This tutorial walks through installing `mailmesh`, choosing the right entrypoint for your workload, authenticating an Outlook/Hotmail account over HTTP, reading verification codes via `TempMail` or Microsoft Graph, and adding optional Playwright automation.

## Prerequisites

- Node.js `20` or newer (`>= 20`)
- `pnpm`, `npm`, or `yarn`

## 1. Install `mailmesh`

For HTTP account flows, temporary mail OTP retrieval, or stealth HTTP requests, install `mailmesh` alone:

```bash
pnpm add mailmesh
```

`playwright-core` is **not** installed or imported by `mailmesh`, `mailmesh/tempmail`, or `mailmesh/http`.

If you plan to drive interactive browser screens (Arkose prompts, recovery proof management, unlock flows), also install `playwright-core`:

```bash
pnpm add playwright-core
```

## 2. Log In and Read Verification Mail Over HTTP

Create a `MailMesh` instance with account credentials and optional proxy/locale settings:

```ts
import {
  DEFAULT_TIMEZONE_OFFSET_HOURS,
  MailMesh,
} from 'mailmesh'

const client = new MailMesh(
  {
    email: 'user@outlook.com',
    password: 'account-password',
    recoveryEmail: 'backup@fviainboxes.com',
    recoveryEmailPassword: '',
    apiKeyInboxes: process.env.INBOXES_API_KEY,
  },
  {
    // Defaults to 7 when omitted; override per region if needed
    timezoneOffsetHours: DEFAULT_TIMEZONE_OFFSET_HOURS,
    locale: 'en-US',
    maxRetry: 5,
    delayMs: 10000,
  },
)
```

Authenticate and fetch recent inbox messages:

```ts
const login = await client.login('password')
if (!login.isSuccess) {
  throw new Error(`Login failed: ${login.status} (${login.message})`)
}

const token = await client.getToken('password')
if (!token.isSuccess) {
  throw new Error(`Token retrieval failed: ${token.status} (${token.message})`)
}

const mail = await client.readMail({
  minutes: 15,
  top: 20,
  filterSenders: ['security@account.meta.com'],
})

console.log(mail.emails ?? [])
```

`MailMesh` stores session cookies, tokens, and credentials behind ES `#private` fields, so `JSON.stringify(client)` produces `'{}'` and prevents accidental credential leaks in logs.

## 3. Poll Temporary Email Standalone

Use `mailmesh/tempmail` whenever you only need temporary email domain detection or OTP extraction:

```ts
import { TEMP_MAIL_SITES, TempMail } from 'mailmesh/tempmail'

const tempMail = new TempMail({
  apiKeyInboxes: process.env.INBOXES_API_KEY,
})

const site = await tempMail.detectSite('codecheck@fviainboxes.com')
console.log(site === TEMP_MAIL_SITES.FVIAINBOXES) // true (fast-path)

const code = await tempMail.getOtpCode('codecheck@fviainboxes.com', '', 5, 10000)
console.log('OTP code:', code)
```

## 4. Send Stealth HTTP Requests Directly

Use `mailmesh/http` when you need the underlying proxy-aware Axios wrapper with browser header generation and TLS cipher shuffling:

```ts
import { HttpClient, isHttpError } from 'mailmesh/http'

const http = new HttpClient({
  baseURL: 'https://api.ipify.org',
  timeout: 15000,
  fingerprint: {
    preset: 'CHROME_WINDOWS',
    shuffleCiphers: true,
    seed: 'session-1',
  },
})

try {
  const payload = await http.get<{ ip: string }>('/?format=json')
  console.log(payload.ip)
} catch (error) {
  if (error instanceof Error && isHttpError(error)) {
    console.error(error.statusCode, error.message)
  }
}
```

## Next Steps

- Check [API Reference](./api-reference.md) for full type signatures and methods.
- Read [Custom Temp-Mail Providers](./custom-tempmail-providers.md) to add private domains or internal OTP services.
- Read [Browser Automation](./browser-automation.md) to wire `BrowserDriver` with `BrowserMailProvider`.
- See [Architecture](./architecture.md) to understand bundle boundaries and defaults.
