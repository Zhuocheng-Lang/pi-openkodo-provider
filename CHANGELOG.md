# Changelog

## [0.2.1] - 2026-12-16

### Fixed

- Preserve the public catalog's per-model `thinkingLevelMap` when routing models to Responses or Anthropic Messages. Pi now exposes the reasoning efforts OpenKodo declares for each model instead of falling back to its default set, including after offline catalog restoration.

### Tests

- Verify final supported thinking levels with Pi's `getSupportedThinkingLevels()` for both native protocols and offline catalog recovery.
- Add an offline Responses regression test for stable `prompt_cache_key` values across turns, append-only input prefixes, and omission of the cache key with `cacheRetention: "none"`.

## [0.2.0] - 2026-12-08

### Added

- Per-model protocol routing from the public catalog's `provider` field: Anthropic models use `anthropic-messages`, OpenAI models use `openai-responses`, and every other or unknown vendor keeps `openai-completions`. Model IDs and names are never used to infer a vendor.
- `OPENKODO_API=auto` selects vendor routing explicitly.
- The persisted catalog now records each model's upstream vendor, so vendor routing also survives an offline start.

### Changed

- Vendor routing replaces Chat Completions as the default. `OPENKODO_API` now forces one protocol for every model instead of being the only protocol switch; `resolveOpenKodoApi()` accepts `auto` and lower-cases its input.
- A catalog cached by 0.1.x has no vendor and restores as Chat Completions. The next online refresh assigns protocols again.

### Fixed

- The npm package listed `PROTOCOL-TESTS.md` at the repository root, so the test record was left out of the tarball. It ships from `docs/` now.

### Documentation

- Added `docs/PROTOCOL-TESTS.md` with the per-model protocol results, the Chat Completions control run for `gpt-6.1-terra`, and the default-routing verification.

## [0.1.1] - 2026-12-08

### Fixed

- Load-time discovery now authenticates with the credential Pi stored through `/login openkodo`. Previously only environment variables authenticated that first request, so the first `--list-models`, print, or RPC run fell back to the public catalog and offered models the account had switched off, which then failed with `403`.

## [0.1.0] - 2026-12-08

### Added

- Native OpenKodo provider registration for Pi.
- Interactive API-key validation and environment-based authentication.
- Live account/public model discovery with capabilities, thinking levels, and pricing.
- OpenAI-compatible streaming, tool calls, usage accounting, cancellation, and offline catalog recovery.
- GitHub Actions CI and OIDC Trusted Publishing workflow.
