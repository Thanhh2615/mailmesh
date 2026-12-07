# Changelog

All notable changes to `mailmesh` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-07

### Added

- Standalone TypeScript SDK with 4 subpaths (`mailmesh`, `mailmesh/tempmail`, `mailmesh/browser`, `mailmesh/http`) built with `tsup` (dual ESM/CJS + `.d.ts`/`.d.cts`).
- `MailMesh` HTTP automation client for Microsoft/Hotmail/Outlook login, OTP recovery verification, SA-Verify proof management, OAuth2 token capture/refresh, and Graph `readMail` with configurable `timezoneOffsetHours` (default `7`).
- `TempMail` router supporting custom `TempMailProvider` registration (`customProviders` and `registerProvider`) alongside 7 built-in public temp-mail adapters (`inboxes`, `fviainboxes`, `mailtm`, `smvmail`, `guerrilla`, `moakt`, `emailfake`).
- `HttpClient` transport with HTTP/HTTPS/SOCKS4/SOCKS5 proxy agents, header presets, TLS cipher shuffling, and typed error classes (`HttpError`, `NetworkError`, `TimeoutError`, `ValidationError`, `AuthenticationError`, `AuthorizationError`, `NotFoundError`, `ServerError`).
- `BrowserMailProvider`, `MailProviderFacade`, Playwright actions, and `en`/`ko` message catalogs with optional `playwright-core` `peerDependency` isolated strictly to `mailmesh/browser`.
- ES `#private` encapsulation across facades and HTTP clients so `JSON.stringify()` yields `{}` for sensitive instances.
- Offline Vitest unit & hygiene test suite (27 suites, 288 tests).

### Fixed

- Forward `tempMailOptions` (including `apiKeyInboxes`, `customProviders`, and `emailFakeBaseUrl`) and `logger` from `BrowserMailProvider` into its `TempMail` instance.
- Normalize `emailfake` base URL cleanly to configurable `DEFAULT_EMAILFAKE_BASE_URL` (`https://emailfake.com`).
- Default recovery proof removal URL to `?mkt=en-US` via `createRemoveRecoveryUrl(locale)` and support configurable `removeButtonLabels` (defaulting to `['Remove']`) alongside `button[id*="confirm"], #iBtn_action`.
