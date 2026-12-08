# API Reference

`mailmesh` publishes four subpath exports in both ESM (`.js`) and CommonJS (`.cjs`) formats with strict TypeScript declarations (`.d.ts` / `.d.cts`).

## Entrypoints

| Subpath | Source | Purpose |
|---|---|---|
| `mailmesh` | `src/index.ts` | `MailMesh`, `TempMail`, constants, and neutral contracts |
| `mailmesh/tempmail` | `src/tempmail/index.ts` | `TempMail` router, 7 built-in adapters, and HTTP clients |
| `mailmesh/browser` | `src/browser/index.ts` | Playwright automation (`BrowserMailProvider`, `MailProviderFacade`, actions, locales) |
| `mailmesh/http` | `src/http/index.ts` | `HttpClient`, proxy agent builders, TLS/header fingerprinting, error hierarchy |

---

## `mailmesh` (Root Entrypoint)

### `MailMesh`

Pure HTTP client for Outlook/Hotmail authentication, OAuth2 token acquisition/refresh, Microsoft Graph mail reading, and proof management.

```ts
new MailMesh(credentials: MailMeshCredentials, options?: MailMeshOptions)
```

#### Properties & Getters

- `email: string`
- `isLoggedIn: boolean`
- `accessToken: string`
- `refreshTokenValue: string`
- `cookies: string`
- `tempMail: TempMail`
- `tokens: { accessToken: string; refreshToken: string }`
- `state: { email: string; isLoggedIn: boolean; cookies: string }`

#### Methods

- `login(defaultMethod?: LoginMethod): Promise<LoginResult>` (`defaultMethod = 'password'`, `'password' | 'recovery'`)
- `getToken(defaultMethod?: LoginMethod): Promise<GetTokenResult>`
- `refreshToken(refreshTokenArg?: string): Promise<GetTokenResult>`
- `readMail(options?: ReadMailOptions): Promise<ReadMailResult>`
- `addProof(newRecoveryEmail: string): Promise<AddProofResult>`
- `deleteProof(targetEmail?: string): Promise<DeleteProofResult>`
- `changePassword(newPassword: string, verifyRecoveryEmail?: string): Promise<ChangePasswordResult>`
- `setupAccount(opts: AccountSetupOptions): Promise<AccountSetupResult>`
- `diagnose(recoveryEmail?: string): Promise<AccountDiagnoseResult>`
- `listProofs(recoveryEmail?: string): Promise<ListProofsResult>`
- `setAccessToken(token: string): void`
- `setRefreshToken(token: string): void`
- `reset(): void`

### Key Types & Constants (`mailmesh`)

- `MailMeshCredentials`: `{ email, password, recoveryEmail, recoveryEmailPassword?, apiKeyInboxes? }`
- `MailMeshOptions`: extends `ClientConnectionOptions` (`proxy?`, `timeout?`) with `maxRetry?`, `delayMs?`, `logUpdate?`, `uidTarget?`, `cookies?`, `accessToken?`, `refreshToken?`, `logger?`, `endpoints?`, `oauth?`, `timezoneOffsetHours?`, `locale?`, `customTempMailProviders?`, `emailFakeBaseUrl?`.
- `ReadMailOptions`: `{ filterSenders?, minutes?, top?, folder? }`
- `AccountSetupOptions`: `{ newRecoveryEmail?, newPassword?, deleteOldRecovery? }`
- `Logger`, `LoggedService`, `noopLogger`, `ProgressCallback`, `ProgressPayload`
- `PhoneVerifier`, `PhoneNumberRequest`, `PhoneNumberResult`, `PhoneCodeResult`
- `ProxyConfig`: `{ host, port, auth?: { username, password }, protocol?: 'http' | 'https' | 'socks4' | 'socks5' }`
- `LOGIN_STATUS`: `as const` POJO `{ SUCCESS, WRONG_PASSWORD, EMAIL_NOT_FOUND, THROTTLED, RECOVERY_REQUIRED, LOCKED, ERROR }` (`LoginStatus` union)
- `MAIL_PROVIDERS`: `as const` POJO `{ HMAIL: 'hmail' }` (`MailProviderType` union)
- `TEMP_MAIL_SITES`: `as const` POJO `{ INBOXES: 'mail_inboxes', FVIAINBOXES: 'mail_fviainboxes', MAIL_TM: 'mail_tm', SMVMAIL: 'mail_smvmail', GUERRILLA: 'mail_guerrilla', MOAKT: 'mail_moakt', EMAILFAKE: 'mail_emailfake' }` (`BuiltInTempMailSite` / `TempMailSite` unions)
- Constants & helpers: `CLIENT_ID`, `REDIRECT_URI`, `SCOPE`, `URL_OUTLOOK`, `URL_LOGIN`, `URL_GET_TOKEN`, `URL_ADD_MAIL_RECOVERY`, `URL_REMOVE_MAIL_RECOVERY`, `URL_CHANGE_PASSWORD_MAIL`, `createRemoveRecoveryUrl(locale = 'en-US')`, `DEFAULT_MAIL_ENDPOINTS`, `DEFAULT_OAUTH_CONFIG`, `PAGE_SOURCE_ERROR`, `DEFAULT_TIMEZONE_OFFSET_HOURS` (`7`).

---

## `mailmesh/tempmail`

### `TempMail`

Strategy facade routing across custom providers and the 7 built-in adapters (`inboxes`, `fviainboxes`, `mailtm`, `smvmail`, `guerrilla`, `moakt`, `emailfake`).

```ts
new TempMail(options?: TempMailOptions)
```

`TempMailOptions`:
- `apiKeyInboxes?: string`
- `emailFakeBaseUrl?: string` (defaults to `'https://emailfake.com'`)
- `customProviders?: readonly TempMailProvider[]`
- `logger?: Logger`

#### Methods & Getters

- `registerProvider(provider: TempMailProvider, options?: TempMailProviderRegistrationOptions): void` (`priority?: 'prepend' | 'append'`, default `'prepend'`)
- `getProvider(site: TempMailSite): TempMailProvider | undefined`
- `listProviders(): Promise<TempMailProviderInfo[]>`
- `detectSite(email: string): Promise<TempMailSite | undefined>`
- `getOtpCode(email: string, password?: string, maxRetry?: number, delayMs?: number): Promise<string | undefined>` (defaults: `password = ''`, `maxRetry = 5`, `delayMs = 10000`)
- Client getters: `mailTm`, `inboxes`, `fviainboxes`, `smvmail`, `guerrilla`, `moakt`, `emailFake`

Also exports all 7 adapter classes (`InboxesAdapter`, `FviainboxesAdapter`, `MailTmAdapter`, `SmvmailAdapter`, `GuerrillaAdapter`, `MoaktAdapter`, `EmailFakeAdapter`), 7 API client classes, and `DEFAULT_EMAILFAKE_BASE_URL`.

---

## `mailmesh/browser`

Playwright-coupled browser automation contracts, actions, facade, and locales. Requires `playwright-core`.

### Classes & Registration

- `BrowserMailProvider(payload: BrowserMailConfig)` implements `BrowserMailProviderContract`:
  - Action instances: `login` (`LoginHmail`), `addMailRecovery` (`AddMailRecovery`), `changePasswordMail` (`ChangePasswordMail`), `removeAllMail` (`RemoveAllMail`), `unlockHmail` (`UnlockHmail`), `removeRecoveryMail` (`RemoveRecoveryMail`), `getTokenMail` (`GetTokenMail`)
  - Context helpers: `util` (`UtilAction`), `mailTemp` (`TempMail`)
- `MailProviderFacade.getProvider(payload: BrowserMailConfig): Promise<BrowserMailProviderContract>`
- `MailProviderRegistry`: `register`, `getFactory`, `listProviders`, `clear`
- `MailPluginLoader.loadPlugin(providerId: MailProviderType, logger?: Logger): Promise<void>`
- `BrowserMailFactory` & `registerBrowserMailProvider()`
- `buildRemoveButtonSelectors(removeButtonLabels?: readonly string[])`
- `isFatalBrowserError(error: unknown): boolean`
- `locales`, `enLocale`, `koLocale`

### `BrowserDriverConfig`

- `browserDriver: BrowserDriver` (required)
- `phoneVerifier?: PhoneVerifier` (required only if `UnlockHmail` hits an SMS verification prompt)
- `logUpdate?: ProgressCallback`
- `logger?: Logger`
- `tempMailOptions?: TempMailOptions` (forwarded with `logger` into `new TempMail(...)`)
- `endpoints?: MailEndpoints`
- `locale?: string` (used to build default `removeMailRecovery` URL when `endpoints.removeMailRecovery` is omitted)
- `removeButtonLabels?: readonly string[]` (defaults to `['Remove']`)
- `timezoneOffsetHours?: number` (defaults to `7`)

---

## `mailmesh/http`

### `HttpClient`

```ts
new HttpClient(config: HttpClientConfig)
```

- Request methods: `get`, `post`, `put`, `patch`, `delete`, `request`
- Proxy management: `setProxy(proxy)`, `removeProxy()`, `getProxy()`, `hasProxy()`
- Instance fingerprint/header helpers: `getFingerprintConfig()`, `generateBrowserHeaders()`
- Module-level helpers (`mailmesh/http`): `createStealthAgent`, `generateHeaders`, `generateFromPreset`, `getChromePatch`, `getGreaseBrand`, `getPreset`, `getDefaultCiphers`, `getShuffledCiphers`, `isCipherShufflingSupported`
- Typed error classes & guards: `HttpError`, `NetworkError`, `TimeoutError`, `ValidationError`, `AuthenticationError`, `AuthorizationError`, `NotFoundError`, `ServerError`, `classifyError`, `isHttpError`, `isNetworkError`, `isTimeoutError`, `isValidationError`, `isAuthenticationError`, `isAuthorizationError`, `isNotFoundError`, `isServerError`

---

## Migration Mapping

| Legacy Identifier / Option | `mailmesh` Identifier / Option |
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
| External phone SMS service | `phoneVerifier` (`PhoneVerifier`) |
| `URL_REMOVE_MAIL_RECOVERY` locale | `?mkt=en-US` by default (`createRemoveRecoveryUrl(locale)`) |
