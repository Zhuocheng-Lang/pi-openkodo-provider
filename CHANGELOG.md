# Changelog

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
