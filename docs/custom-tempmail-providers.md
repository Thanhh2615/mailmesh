# Custom Temp-Mail Providers

This guide explains how `TempMail` selects adapters, how the 7 built-in public providers are ordered, and how to register custom OTP sources cleanly.

## Built-In Fallback Order

By default, `TempMail` queries adapters in this deterministic sequence:

1. User-supplied `customProviders` (constructor order)
2. `inboxes` (`inboxes.com`, RapidAPI key via `apiKeyInboxes`)
3. `fviainboxes` (`fviainboxes.com`)
4. `mailtm` (`mail.tm`)
5. `smvmail` (`smvmail.com`)
6. `guerrilla` (`guerrillamail.com`)
7. `moakt` (`moakt.com`)
8. `emailfake` (`emailfake.com`, configurable via `emailFakeBaseUrl`)

Before calling `listDomains()` on all adapters, `detectSite(email)` runs a fast-path check using `isFviainboxesKnownDomain(domain)` to avoid redundant network requests on known `fviainboxes` domains.

## Implementing `TempMailProvider`

Implement the `TempMailProvider` interface from `mailmesh/tempmail` (or `mailmesh`):

```ts
import type { TempMailProvider } from 'mailmesh/tempmail'

export class WebhookInboxProvider implements TempMailProvider {
  public readonly site = 'webhook-inbox'
  public readonly id = 'webhook-inbox'
  public readonly label = 'Webhook Inbox'

  constructor(private readonly apiToken: string) {}

  public async listDomains(): Promise<string[]> {
    return ['inbox.example.org', 'qa.example.org']
  }

  public async getOtpCode(email: string, _password?: string): Promise<string | undefined> {
    // Query your API for the latest OTP sent to `email` using `this.apiToken`.
    void email
    return undefined
  }

  // Optional: implement if callers also need raw message HTML
  public async getLatestMessageHtml(
    email: string,
    filterSenders?: readonly string[],
  ): Promise<string | undefined> {
    void email
    void filterSenders
    return undefined
  }
}
```

## Registering at Construction vs Runtime

### Constructor Registration (`customProviders`)

```ts
import { TempMail } from 'mailmesh/tempmail'

const tempMail = new TempMail({
  customProviders: [new WebhookInboxProvider(process.env.WEBHOOK_TOKEN ?? '')],
  apiKeyInboxes: process.env.INBOXES_API_KEY,
  emailFakeBaseUrl: 'https://emailfake.com',
})
```

### Runtime Registration (`registerProvider`)

```ts
const tempMail = new TempMail()

// Prepend checks this provider before built-in adapters during fallback polling (default)
tempMail.registerProvider(new WebhookInboxProvider('token'), { priority: 'prepend' })

// Or append after built-in adapters
tempMail.registerProvider(new WebhookInboxProvider('fallback-token'), { priority: 'append' })

// Inspect active providers and domains
const providers = await tempMail.listProviders()
const match = tempMail.getProvider('webhook-inbox')
```

## Using Custom Providers Inside `MailMesh` & `BrowserMailProvider`

- **`MailMesh` (HTTP client):** Pass `customTempMailProviders` and `credentials.apiKeyInboxes`:

```ts
import { MailMesh } from 'mailmesh'

const client = new MailMesh(
  {
    email: 'user@outlook.com',
    password: 'password',
    recoveryEmail: 'otp@inbox.example.org',
    apiKeyInboxes: process.env.INBOXES_API_KEY,
  },
  {
    customTempMailProviders: [new WebhookInboxProvider('token')],
  },
)
```

- **`BrowserMailProvider` (`mailmesh/browser`):** Pass `tempMailOptions` (alongside `logger`):

```ts
import { BrowserMailProvider, type BrowserDriver } from 'mailmesh/browser'
import { MAIL_PROVIDERS } from 'mailmesh'

declare const browserDriver: BrowserDriver

const browserProvider = new BrowserMailProvider({
  type: MAIL_PROVIDERS.HMAIL,
  data: {
    uid: '1',
    email: 'user@outlook.com',
    password: 'password',
    recoveryEmail: 'otp@inbox.example.org',
    recoveryEmailPassword: '',
    accessToken: '',
    refreshToken: '',
    phoneNumber: '',
  },
  config: {
    browserDriver,
    tempMailOptions: {
      apiKeyInboxes: process.env.INBOXES_API_KEY,
      emailFakeBaseUrl: 'https://emailfake.com',
      customProviders: [new WebhookInboxProvider('token')],
    },
  },
})
```
