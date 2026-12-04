# Contributing to Agy Bot

Thank you for your interest in contributing to **Agy Bot**! Before opening a pull request, please review the project's [Roadmap](./ROADMAP.md) and these lightweight guidelines so reviews stay fast and smooth.

## Core Guardrails

1. **Official Antigravity Interfaces Only**: All cloud model execution must run through unmodified official `agy acp --stdio` and Antigravity Sidecar interfaces. Do not add OAuth token extraction, credential scraping, or external model proxy endpoints.
2. **Zero External npm Dependencies (Core Sidecar)**: Keep `sidecars/client/` strictly pure Node.js ESM (`>= 22.13.0`) using built-in APIs (`node:sqlite`, `node:http`, `node:child_process`, etc.).
3. **Loopback-First Security**: Never bind the sidecar to `0.0.0.0` by default. Remote access belongs behind Tailscale Serve or an authenticated reverse proxy.
4. **No Personal Traces or Hardcoded Secrets**: Never commit personal paths, private Tailnet hostnames, local ports, or API keys. (`sidecars/client/test/unit.web.test.mjs` enforces baseline hygiene checks.)

## Workflow & PR Scope

- **Discuss Large Changes First**: For architectural changes or new milestones, please open an issue before writing large patches so we can align on scope and avoid duplicated work.
- **Keep PRs Scoped & Focused**: Prefer one focused PR per bug fix or feature rather than bundling unrelated backend, frontend, and protocol changes into a single large diff.
- **Bilingual UI Parity**: Any user-facing UI strings added in `sidecars/client/web/i18n.js` must include matching keys and `{placeholder}` variables in both `LOCALES.en` and `LOCALES.zh`.
- **Clean Merge Style**: Pull requests are merged with **Squash and merge** to keep `main` linear and easy to bisect/revert.

## Required Local Checks

Please run the **full** test suite (including integration E2E tests) and strict plugin validation before opening or updating a PR:

```bash
# 1. Run all unit + integration tests
node --test sidecars/client/test/*.test.mjs

# 2. Strict Antigravity plugin manifest & sidecar validation
agy plugin validate . --strict
```

If you modify `engine-acp.mjs`, `engine-local.mjs`, `orchestrator.mjs`, or `db.mjs`, please include focused automated tests in `sidecars/client/test/` covering both the happy path and failure/recovery edge cases (and keep tests cross-platform compatible using `process.execPath` for Node mock scripts).
