# Releasing

The package is published to npm as `claude-codex-orch`; the commands are `orch` and `orch-mcp`.

## Checklist

1. On a clean `main`, run `npm test` and `npm run build`. Both must pass.
2. Update `CHANGELOG.md`: move the entries under a new version heading with today's date.
3. Bump `version` in `package.json`. Use a minor bump for new features and a patch bump for fixes.
4. Run `npm pack --dry-run` and check that only `dist/`, `config.example.yaml`, `README.md` and `LICENSE` are listed.
5. Optional: install the tarball into a temporary prefix and run `orch init` and `orch status` against a throwaway `ORCH_HOME`.
6. Commit as `chore: release X.Y.Z` and tag `vX.Y.Z`.
7. Push main and the tag. Run Package release on main for that tag.
8. Follow the npm workflow below after verifying the GitHub Release.

## Publishing notes

In npm package settings for claude-codex-orch, add a GitHub Actions trusted publisher with owner `imfeemily`, repository `orch`, workflow filename `npm.yml`, and no environment. Allow publishing. Keep main and release assets restricted to trusted maintainers. No npm token or Cloud login is needed.

Run `gh workflow run npm.yml --ref main -f tag=v1.1.0` with your release tag. Inspect the dry run before repeating with `-f publish=true`. The verification job checks the archive against the accompanying SHA256SUMS and manifest. Only the publishing job receives OIDC permission. The preview does not test npm authorization. If publication succeeded but verification timed out, check the registry before retrying.

Docs checks the deployed revision and both public home pages from GitHub Actions. If Cloud reports a CONNECT 403, allow `imfeemily.github.io` in the Cloud network settings and check the Docs verify job independently.

- Verify the release: `npm view claude-codex-orch version`, then `npm install -g claude-codex-orch && orch init && orch status` on another machine.

## After a release

- Confirm the docs site shows the new changelog entry.
- Users update with `npm install -g claude-codex-orch@latest` and then `orch daemon stop` so the new code runs.

## Upgrade and compatibility checks

For the first release containing durable jobs, use Node 22.13+ and a disposable ORCH_HOME for validation. Stop an older daemon first. See [upgrade instructions](../guide/usage.md#upgrade-from-0-4). Check the archive and file permissions before handling existing data. Downgrades retain foreground JSON and ledger compatibility. Stop the new daemon and keep orch.db and legacy-backup private.

Before tagging, verify provider-specific native resume and summary syntax against supported CLI releases in an authorized manual session. Automated tests must keep using fakes. Check availability of node:sqlite on each platform. A development branch and a package dry run do not publish a release.

For a tagged release, run the Package release workflow on main with the existing tag (for example `v1.1.0`). It tests and packs that tag with read access, then publishes the archive and SHA256SUMS in a separate job. npm publication is independent.

For stage-only trusted publishers, run `gh workflow run npm.yml --ref main -f tag=v1.1.0 -f stage=true` with your tag. Staging takes precedence over direct publication. Approve the staged version in npm and verify latest separately.
