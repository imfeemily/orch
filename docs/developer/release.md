# Releasing

The package is published to npm as `claude-codex-orch`; the commands are `orch` and `orch-mcp`.

## Checklist

1. On a clean `main`, run `npm test` and `npm run build`. Both must pass.
2. Update `CHANGELOG.md`: move the entries under a new version heading with today's date.
3. Bump `version` in `package.json`. Use a minor bump for new features and a patch bump for fixes.
4. Run `npm pack --dry-run` and check that only `dist/`, `config.example.yaml`, `README.md` and `LICENSE` are listed.
5. Optional: install the tarball into a temporary prefix and run `orch init` and `orch status` against a throwaway `ORCH_HOME`.
6. Commit as `chore: release X.Y.Z` and tag `vX.Y.Z`.
7. Publish: `npm publish`.
8. Push `main` and the tag. The Pages workflow redeploys the docs.

## Publishing notes

- npm requires two-factor authentication to publish. Log in with `npm login`, or use a granular access token set up for publishing, and enter the one-time password when asked.
- The `prepack` script rebuilds `dist/` so the tarball is never stale; `prepublishOnly` runs the tests.
- The first publish of a name creates a `0.0.0-stage` placeholder on the Packages page; the real version appears after the publish completes.
- Verify the release: `npm view claude-codex-orch version`, then `npm install -g claude-codex-orch && orch init && orch status` on another machine.

## After a release

- Confirm the docs site shows the new changelog entry.
- Users update with `npm install -g claude-codex-orch@latest` and then `orch daemon stop` so the new code runs.

## Upgrade and compatibility checks

For the first release containing durable jobs, use Node 22.13+ and a disposable ORCH_HOME for validation. Stop an older daemon first. See [upgrade instructions](../guide/usage.md#upgrade-from-0-4). Check the archive and file permissions before handling existing data. Downgrades retain foreground JSON and ledger compatibility. Stop the new daemon and keep orch.db and legacy-backup private.

Before tagging, verify provider-specific native resume and summary syntax against supported CLI releases in an authorized manual session. Automated tests must keep using fakes. Check availability of node:sqlite on each platform. A development branch and a package dry run do not publish a release.

For a tagged release, run the Package release workflow on main with the existing tag (for example `v1.1.0`). It tests and packs that tag with read access, then publishes the archive and SHA256SUMS in a separate job. npm publication is independent.
