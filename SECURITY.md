# Security Policy

## Supported Versions

Security fixes are maintained for the current minor release branch:

| Version | Supported |
|---|---|
| `0.1.x` | Yes |
| `< 0.1.0` | No |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Use GitHub Security Advisories on the repository:

`https://github.com/Thanhh2615/mailmesh/security/advisories/new`

Include:

- A clear description of the vulnerability and potential impact.
- Minimal offline reproduction steps or proof-of-concept.
- Affected subpath (`mailmesh`, `mailmesh/tempmail`, `mailmesh/browser`, or `mailmesh/http`) and runtime version.

We aim to acknowledge reports within 72 hours and provide status updates as a fix is prepared.

## Security Design Practices

- **No secret serialization:** `MailMesh`, `TempMail`, `BrowserMailProvider`, `HttpClient`, `LoggedService`, and `MailInboxesHttpClient` use ES `#private` fields (`Object.keys()` returns `[]`, `JSON.stringify()` returns `{}`). `MailMeshContext` stores `credentials`, `options`, `cookies`, `accessToken`, and `refreshToken` behind ES `#private` backing fields so serialization never exposes them.
- **No console output:** Library code uses injected `Logger` instances (defaulting to `noopLogger`) and masks API keys with `maskSecret`.
- **Opt-in diagnostic trace caution:** Diagnostic HTTP tracing (`MAILMESH_API_LOG` / legacy `HMAIL_API_LOG`) and `HttpClient` `logging.logResponses` are disabled by default. When trace logging is enabled, sensitive headers (`authorization`, `cookie`, `set-cookie`, `x-rapidapi-key`, `canary`) and secret payload fields are redacted and files are written with mode `0o600`; still avoid enabling verbose response/trace logging on shared multi-tenant hosts.
- **Isolated browser dependencies:** `mailmesh/browser` and `playwright-core` remain strictly separated from the HTTP, OAuth2, and temp-mail entrypoints.
- **Explicit proxy and TLS configuration:** Proxy credentials passed to `HttpClient` are percent-encoded before building proxy agent URLs. When using HTTPS or SOCKS proxies, ensure proxy endpoints are trusted and avoid placing credentials in query strings or diagnostic logs.
