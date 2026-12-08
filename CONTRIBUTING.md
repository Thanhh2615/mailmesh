# Contributing to mailmesh

Thank you for helping improve `mailmesh`.

## Development Setup

Requirements:

- Node.js `>= 20`
- `pnpm` (`packageManager` is pinned to `pnpm@12.18.0`)

Install dependencies:

```bash
pnpm install
```

## Verification Commands

Run all quality gates before opening a pull request:

```bash
pnpm run typecheck
pnpm run lint
pnpm run build
pnpm test
```

## Coding Standards

1. **Strict TypeScript:** `strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, and `noImplicitOverride` must pass with zero suppressions.
2. **ESLint rules:** Zero `@typescript-eslint/no-explicit-any`, zero non-null assertions (`!`), explicit `import type` via `consistent-type-imports`, `max-depth: 4`, `eqeqeq: ['error', 'always']`, and zero `console.*` calls (`no-console`).
3. **Cohesive module size:** Keep files under `src/` around a ~500 LOC soft guideline (enforced at a `550` LOC hard ceiling by `test/core/package-hygiene.test.ts` so cohesive protocols are not artificially fragmented).
4. **Encapsulation:** Store secrets, cookies, API keys, and tokens in ES `#private` fields so serialization (`JSON.stringify`) never leaks sensitive fields.
5. **Playwright isolation:** Never import `playwright-core` from `src/index.ts`, `src/contracts/index.ts`, `src/tempmail/**`, `src/client/**`, or `src/http/**`. Keep all Playwright dependencies inside `src/browser/**` and `src/contracts/browser.ts`.
6. **Offline unit tests:** Default `pnpm test` runs offline (`vitest run`) without hitting Microsoft or external temp-mail servers. Stub `axios` or inject mock adapters in unit tests.
7. **Commits:** Follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat(scope): ...`, `fix(scope): ...`, `docs: ...`, `test: ...`).

## Licensing

Contributions to `mailmesh` are licensed under [AGPL-3.0-only](./LICENSE).
