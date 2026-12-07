# Releasing

## Automated checks

`CI` runs on main, version tags, pull requests, and manual dispatches. It tests Node.js 22.19 and 24, runs `npm run check`, and verifies the npm tarball.

`Publish npm` runs when a GitHub Release is published. It checks the release tag against `package.json`, reruns the tests, and publishes through GitHub Actions OIDC Trusted Publishing. No `NPM_TOKEN` secret is used. An already published version is skipped so reruns are safe.

## First-time Trusted Publisher setup

The package must exist on npm before its trust relationship can be configured. Publish the first version locally with `npm publish --access public`, then run:

```bash
npm trust github pi-openkodo-provider \
  --repo Zhuocheng-Lang/pi-openkodo-provider \
  --file publish.yml \
  --allow-publish
```

The workflow filename, repository, and package repository URL are case-sensitive. Public packages published by this workflow receive provenance attestations automatically.

## Subsequent releases

1. Run `npm run check` and `npm pack --dry-run`.
2. Update `package.json`, `package-lock.json`, and `CHANGELOG.md`.
3. Commit and push main.
4. Create and push a `vX.Y.Z` tag.
5. Publish a GitHub Release with the changelog entry.

The release workflow publishes that version to npm after all checks pass.
