# mailmesh

Standalone, zero-internal-dependency TypeScript SDK for Outlook/Hotmail account automation, OAuth2 token lifecycle, Microsoft Graph mail reading, multi-provider temporary email OTP retrieval, Playwright browser workflows, and proxy-aware HTTP transport.

## Highlights

- **Four direct subpaths** with clean OOP facades and tree-shakeable dual ESM/CJS builds:
  - `mailmesh` - `MailMesh` HTTP client, default constants, and neutral contracts.
  - `mailmesh/tempmail` - `TempMail` multi-provider OTP router with 7 public adapters plus custom `TempMailProvider` registration.
  - `mailmesh/browser` - `BrowserMailProvider`, `MailProviderFacade`, and Playwright-driven automation actions (`playwright-core` is an optional `peerDependency` isolated strictly to this subpath).
  - `mailmesh/http` - `HttpClient` with HTTP/HTTPS/SOCKS4/SOCKS5 proxies, TLS cipher shuffling, browser header presets, and typed HTTP errors.
- **Minimal runtime footprint** - only 4 runtime dependencies (`axios`, `http-proxy-agent`, `https-proxy-agent`, `socks-proxy-agent`).
- **Private credential storage** - facade classes (`MailMesh`, `TempMail`, `BrowserMailProvider`, `HttpClient`) store internal state in ES `#private` fields so `JSON.stringify(instance)` returns `{}`; `MailMeshContext` also keeps credentials, cookies, and tokens behind `#private` backing fields.
- **Strict TypeScript** - built and verified with `strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, and `noImplicitOverride`.

## Installation

```bash
pnpm add mailmesh
# Or with npm:
npm install mailmesh
```

Install `playwright-core` only if you use `mailmesh/browser`:

```bash
pnpm add playwright-core
```

Requirements: Node.js `>= 20`.

## Quickstarts

### 1. HTTP Account Automation (`mailmesh`)

```ts
import { MailMesh } from 'mailmesh'

const client = new MailMesh(
  {
    email: 'account@outlook.com',
    password: 'account-password',
    recoveryEmail: 'backup@fviainboxes.com',
  },
  {
    timezoneOffsetHours: 7,
    locale: 'en-US',
  },
)

const loginResult = await client.login('password')
if (loginResult.isSuccess) {
  const tokenResult = await client.getToken('password')
  if (tokenResult.isSuccess) {
    const inbox = await client.readMail({ minutes: 10, top: 10 })
    console.log(inbox.emails)
  }
}
```

### 2. Multi-Provider Temporary Mail & Custom Providers (`mailmesh/tempmail`)

```ts
import { TempMail, type TempMailProvider } from 'mailmesh/tempmail'

const customProvider: TempMailProvider = {
  site: 'custom-corp',
  label: 'Custom Corp Mail',
  async listDomains() {
    return ['corp.example']
  },
  async getOtpCode(email) {
    // Poll your private inbox API for a verification code
    return undefined
  },
}

const tempMail = new TempMail({
  apiKeyInboxes: process.env.INBOXES_API_KEY,
  emailFakeBaseUrl: 'https://emailfake.com',
  customProviders: [customProvider],
})

const otp = await tempMail.getOtpCode('verify@fviainboxes.com', '', 5, 10000)
```

### 3. Browser Automation (`mailmesh/browser`)

```ts
import {
  BrowserMailProvider,
  type BrowserDriver,
} from 'mailmesh/browser'
import { MAIL_PROVIDERS } from 'mailmesh'

// Supply your Playwright-backed BrowserDriver implementation
declare const driver: BrowserDriver

const provider = new BrowserMailProvider({
  type: MAIL_PROVIDERS.HMAIL,
  data: {
    uid: 'acc-1',
    email: 'account@outlook.com',
    password: 'account-password',
    recoveryEmail: 'backup@fviainboxes.com',
    recoveryEmailPassword: '',
    accessToken: '',
    refreshToken: '',
    phoneNumber: '',
  },
  config: {
    browserDriver: driver,
    locale: 'en-US',
    removeButtonLabels: ['Remove'],
    tempMailOptions: {
      apiKeyInboxes: process.env.INBOXES_API_KEY,
    },
  },
})

const result = await provider.login.start(
  {
    type: 'random',
    random: { from: 12, to: 16 },
    assign: { password: '', isUse: false, from: 12, to: 16 },
  },
  { maxTimeWaitMs: 120000, maxRetry: 10 },
)
```

### 4. Proxy-Aware HTTP Client (`mailmesh/http`)

```ts
import { HttpClient } from 'mailmesh/http'

const http = new HttpClient({
  baseURL: 'https://login.live.com',
  timeout: 30000,
  fingerprint: {
    preset: 'CHROME_WINDOWS',
    shuffleCiphers: true,
    locales: ['en-US', 'en'],
  },
  proxy: {
    protocol: 'socks5',
    host: '127.0.0.1',
    port: 1080,
  },
})

const html = await http.get<string>('/login.srf?mkt=en-US')
```

## Documentation

Structured documentation follows the Diataxis model:

- [Getting Started](./docs/getting-started.md) - Tutorial for installing, configuring, and running your first automation flow.
- [API Reference](./docs/api-reference.md) - Full reference for all 4 entrypoints, classes, contracts, options, and errors.
- [Architecture](./docs/architecture.md) - Entrypoint isolation, private state encapsulation, defaults, and design decisions.
- [Custom Temp-Mail Providers](./docs/custom-tempmail-providers.md) - How-to guide for plugging custom OTP inbox providers into `TempMail`.
- [Browser Automation](./docs/browser-automation.md) - How-to guide for `BrowserDriver`, Fluent v2 recovery flows, locales, and `PhoneVerifier`.

Community and project documents:

- [Contributing Guide](./CONTRIBUTING.md)
- [Security Policy](./SECURITY.md)
- [Changelog](./CHANGELOG.md)

## Legacy Migration Reference

If you are migrating from legacy internal Outlook automation wrappers or older field naming conventions:

| Legacy Symbol / Field | Canonical `mailmesh` Replacement |
|---|---|
| `Hmail` / `HmailManager` | `MailMesh` (`mailmesh`) |
| `HmailProvider` | `BrowserMailProvider` (`mailmesh/browser`) |
| `HmailProviderFacade` | `MailProviderFacade` (`mailmesh/browser`) |
| `pass` / `passEmail` | `password` |
| `emailRecovery` / `recoveryMail` | `recoveryEmail` |
| `passEmailRecovery` / `passwordMailRecovery` | `recoveryEmailPassword` |
| `accessTokenMail` | `accessToken` |
| `refreshTokenMail` | `refreshToken` |
| `browserProvider` | `browserDriver` |
| `ITypeLogUpdate` (callback type on `logUpdate`) | `ProgressCallback` |

See the [API Reference](./docs/api-reference.md#migration-mapping) for additional configuration mappings.

## License

This project is licensed under [AGPL-3.0-only](./LICENSE).

Commercial licensing is available for organizations that wish to embed or distribute `mailmesh` in proprietary software without AGPL-3.0 copyleft obligations; open a GitHub issue or contact the maintainer for commercial licensing terms.
