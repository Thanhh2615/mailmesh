# Architecture

This document explains the structural decisions behind `mailmesh`, how its entrypoints stay decoupled, and why specific protocol defaults are preserved.

## Four Direct Entrypoints

Rather than hiding actions behind deep domain indirection, `mailmesh` exposes four direct OOP entrypoints:

1. `mailmesh` (`src/index.ts`): `MailMesh` HTTP automation client, `TempMail`, constants, and all shared contracts (`src/contracts/index.ts`).
2. `mailmesh/tempmail` (`src/tempmail/index.ts`): `TempMail` router, 7 built-in public temp-mail adapters, HTTP clients, and DTO types.
3. `mailmesh/browser` (`src/browser/index.ts`): Playwright-coupled `BrowserMailProvider`, `MailProviderFacade`, actions, utilities, and locales (`en`, `ko`).
4. `mailmesh/http` (`src/http/index.ts`): `HttpClient` with proxy routing, browser header synthesis, TLS cipher shuffling, and typed errors.

## Strict `playwright-core` Isolation

Consumers using pure HTTP authentication or temporary mail OTP polling should never be forced to install Chromium or `playwright-core` type definitions.

To enforce this guarantee:

- `playwright-core` is declared strictly as an optional `peerDependency` in `package.json`.
- Playwright-coupled contracts live exclusively in `src/contracts/browser.ts`.
- `src/contracts/index.ts` deliberately excludes `./browser`, re-exporting only Playwright-free interfaces.
- Automated build hygiene tests in `test/core/package-hygiene.test.ts` scan all generated `.js`, `.cjs`, `.d.ts`, and `.d.cts` files under `dist/` outside `dist/browser/` and fail if any `playwright-core` reference appears.

## Neutral Plugin Seams (`src/contracts/` & `TempMailProvider`)

All internal infrastructure dependencies were replaced by typed seams injected at runtime:

- `Logger` + `LoggedService`: Structured logging interface defaulting to `noopLogger` (zero console output unless provided by caller).
- `ProgressCallback`: Structured step updates passed via `logUpdate`.
- `TempMailProvider`: Standard interface for registering external or private temp-mail backends without modifying `TempMail`.
- `PhoneVerifier`: Optional SMS number provisioning and code verification contract used only when `UnlockHmail` encounters phone verification steps.
- `BrowserDriver`: Explicit browser lifecycle, smart locator, smart evaluation, navigation, and mouse action adapter contract.

## Encapsulation With ES `#private` Fields

`MailMesh`, `TempMail`, `BrowserMailProvider`, `HttpClient`, `LoggedService`, `MailInboxesHttpClient`, and `MailMeshContext` keep mutable secrets (passwords, cookies, OAuth tokens, and API keys) inside JavaScript ES `#private` fields.

Because `#private` fields are not own enumerable properties on `this`, accidental serialization on facades (`JSON.stringify(client)` / `Object.keys(client)`) produces `{}` and `[]`, while `MailMeshContext` omits `credentials`, `options`, `cookies`, `accessToken`, and `refreshToken` from `Object.keys()` and `JSON.stringify()`.

## Preserved Runtime Behavior & Defaults

- **Timezone Offset Default (`DEFAULT_TIMEZONE_OFFSET_HOURS = 7`):** Mail timestamp parsing in Microsoft Graph and browser `MailReadingService` assumes UTC+7 by default for backward compatibility with existing accounts and callers. Override it cleanly via `options.timezoneOffsetHours`.
- **Locale-Aware Account Proof URL (`createRemoveRecoveryUrl`):** `URL_REMOVE_MAIL_RECOVERY` defaults to `https://account.live.com/proofs/Manage/additional?mkt=en-US` and can be customized per caller via `locale` or explicit `endpoints.removeMailRecovery`.
- **Normalized EmailFake Base URL (`https://emailfake.com`):** Regional subdomains are normalized behind `DEFAULT_EMAILFAKE_BASE_URL` with an explicit `emailFakeBaseUrl` override in `TempMailOptions` and `MailMeshOptions`.
- **Module Organization:** Source modules target cohesive responsibilities around a pragmatic ~500 LOC soft guideline (`<= 550` LOC hygiene check ceiling) with clear control flow (`max-depth: 4` and `eqeqeq` enforced by ESLint).

## Minimal Runtime Dependencies

`mailmesh` ships with zero `lodash` dependency (replaced by `src/utils/collection.ts`) and only 4 core runtime dependencies:

- `axios`
- `http-proxy-agent`
- `https-proxy-agent`
- `socks-proxy-agent`
