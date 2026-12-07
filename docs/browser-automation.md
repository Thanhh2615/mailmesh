# Browser Automation

`mailmesh/browser` automates Microsoft login, recovery email management (Fluent v2 proofs), password updates, OAuth2 token capture, mailbox cleanup, and account unlock flows through an injected Playwright `BrowserDriver`.

> Note: Install `playwright-core` in your host application before importing `mailmesh/browser`.

## Direct Instantiation vs Facade

### Option 1: Direct `BrowserMailProvider`

```ts
import { BrowserMailProvider, type BrowserDriver } from 'mailmesh/browser'
import { MAIL_PROVIDERS } from 'mailmesh'

declare const browserDriver: BrowserDriver

const provider = new BrowserMailProvider({
  type: MAIL_PROVIDERS.HMAIL,
  data: {
    uid: 'acc-1',
    email: 'user@outlook.com',
    password: 'account-password',
    recoveryEmail: 'backup@fviainboxes.com',
    recoveryEmailPassword: '',
    accessToken: '',
    refreshToken: '',
    phoneNumber: '',
  },
  config: {
    browserDriver,
    locale: 'en-US',
    timezoneOffsetHours: 7,
    removeButtonLabels: ['Remove'],
    tempMailOptions: {
      apiKeyInboxes: process.env.INBOXES_API_KEY,
    },
  },
})
```

### Option 2: `MailProviderFacade` & Registry

```ts
import {
  MailProviderFacade,
  type BrowserDriver,
} from 'mailmesh/browser'
import { MAIL_PROVIDERS } from 'mailmesh'

declare const browserDriver: BrowserDriver

const provider = await MailProviderFacade.getProvider({
  type: MAIL_PROVIDERS.HMAIL,
  data: {
    uid: 'acc-1',
    email: 'user@outlook.com',
    password: 'account-password',
    recoveryEmail: 'backup@fviainboxes.com',
    recoveryEmailPassword: '',
    accessToken: '',
    refreshToken: '',
    phoneNumber: '',
  },
  config: {
    browserDriver,
    tempMailOptions: {
      apiKeyInboxes: process.env.INBOXES_API_KEY,
    },
  },
})
```

`MailProviderFacade.getProvider()` loads and registers the default `hmail` plugin factory automatically through `MailPluginLoader` and `MailProviderRegistry`. You can also call `registerBrowserMailProvider()` explicitly or inspect providers via `MailProviderRegistry.listProviders()` / `MailProviderRegistry.clear()`.

## Supported Browser Actions

Every `BrowserMailProvider` exposes seven action modules:

- `provider.login.start(changePasswordOpts, loginOpts)`
- `provider.addMailRecovery.start(changePasswordOpts, recoveryMailOpts, loginOpts)`
- `provider.removeRecoveryMail.start(changePasswordOpts, recoveryMailOpts, loginOpts)`
- `provider.changePasswordMail.start(changePasswordOpts, recoveryMailOpts, loginOpts)`
- `provider.getTokenMail.start(loginOpts)`
- `provider.removeAllMail.start(loginOpts)`
- `provider.unlockHmail.start(changePasswordOpts, loginOpts)`

Shared utilities on `provider.util`:
- `readCodeHotMail(payload)`
- `getTokenHotMail(page?)`
- `refreshTokenHotMail()`

## Configuration Notes

### Forwarding `tempMailOptions` & `logger`

`BrowserMailProvider` merges `config.logger` and `config.tempMailOptions` directly into its internal `TempMail` instance (`provider.mailTemp`), ensuring `apiKeyInboxes`, `emailFakeBaseUrl`, and `customProviders` reach the OTP pollers.

### `removeButtonLabels` & `locale`

By default, recovery proof removal navigates to `https://account.live.com/proofs/Manage/additional?mkt=en-US` and matches Playwright UI buttons with `['Remove']` (escaping quotes and backslashes cleanly via `buildRemoveButtonSelectors`), alongside `#iBtn_action` and `button[id*="confirm"]`.

When running accounts under another Microsoft UI language, pass both `locale` and localized button labels:

```ts
config: {
  browserDriver,
  locale: 'ko-KR',
  removeButtonLabels: ['제거', 'Remove'],
}
```

### Optional `PhoneVerifier` (`unlockHmail`)

Non-SMS actions (`login`, `addMailRecovery`, `removeRecoveryMail`, `changePasswordMail`, `getTokenMail`, `removeAllMail`) work without `phoneVerifier`. If `unlockHmail` encounters an SMS verification step without `phoneVerifier`, its internal handler logs the missing verifier error without rethrowing and `unlockHmail.start()` resolves to `{ status: false, message: 'phone_verifier_required', newPasswordMail: null }`.

```ts
import type { PhoneVerifier } from 'mailmesh'

const phoneVerifier: PhoneVerifier = {
  async getNumber({ appId }) {
    // Request a temporary SMS number for appId
    return { id: 1, number: '15551234567' }
  },
  async getCode(id) {
    // Poll received SMS message
    return { sms: 'Your code is 1234', code: '1234' }
  },
}
```

### Built-In Progress Locales

`mailmesh/browser` ships `enLocale` and `koLocale` message catalogs (`locales.en`, `locales.ko`) matching `ProgressPayload.key` identifiers emitted via `config.logUpdate`.
