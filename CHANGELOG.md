# Changelog

All notable changes to `mailmesh` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-08

### Changed

- Consolidated artificial micro-splits across `src/client/` (`proofs.ts`, `sa-verify.ts`, `authorize-flow.ts`, `get-token.ts`) and `src/browser/` (`fluent-proof.ts`, `recovery-helpers.ts`, `browser-input.ts`, `add-mail-recovery.ts`, `remove-recovery-mail.ts`, `actions/login/` reduced to 3 files, `utils/otp/` reduced to 4 files) while keeping every `src/**/*.ts` file within the `<= 550` LOC hygiene ceiling.
- Removed single-use hop wrappers, callback-bag indirection (`AddRecoveryStepContext`, `LoginSelectorStepContext`), and unnecessary micro-helpers in `src/client/shared/graph.ts`, `src/client/shared/api-logger.ts`, and `src/browser/` utilities/actions.
- Updated ESLint configuration (`max-depth: 4`, `eqeqeq: ['error', 'always']`), declared explicit `eslint` `^10.16.0` in `devDependencies`, and disabled production bundle sourcemaps in `tsup.config.ts` (`sourcemap: false`).

### Added

- Wired previously incomplete configuration options:
  - `endpoints.login` read by `openLoginPage` (defaults to `'/login.srf?mkt=en-US'`).
  - `emailFakeBaseUrl` exposed on `MailMeshOptions` and forwarded from `MailMeshContext` to `TempMail`.
  - Dynamic `oauth.redirectUri` target parsing/matching in `authorize-flow.ts` (supports non-localhost callback origins).
  - `exchangeCodeForTokens` accepts `ResolvedOAuthConfig`.
- Optional `extraPatterns` support in `extractOtcByLength` and `pollOtcFromTempMail` (safe normalization for non-global regexes).
- Dedicated regression tests for `api-logger` redaction, strict `getCodeFromHtml` capture-group matching, `otc-reader` length enforcement & `extraPatterns`, `MailInboxesHttpClient` logger isolation, and all four wired options.

### Fixed

- Hardened `attachApiLogger` redaction for `oldpassword`, `onetimetoken`, `apicanary`, `userticket`, `flowtoken`, and `ppft` across structured JSON, serialized JSON strings (including escaped quotes), and form-urlencoded bodies.
- Enforced requested `lengths` on custom `TempMailProvider.getOtpCode()` fallback in `pollOtcFromTempMail`, removed stale `/u` flag on the default labelled pattern, and placed `BUILT_IN_TEMP_MAIL_SITES` below imports.
- Restored strict capture-group-1 matching on explicit patterns in `getCodeFromHtml` so surrounding digits are not concatenated into false codes.
- Prevented cross-instance logger bleeding in `MailInboxesHttpClient.get(logger)` and inspected `error.originalError.code` so classified `NetworkError` proxy failures log `[InboxesHttp] Proxy connection failed`.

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
