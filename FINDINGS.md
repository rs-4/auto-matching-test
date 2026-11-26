## FINDINGS

Tests do not start after npm ci on Apple Silicon: package-lock.json lists no @rolldown/binding-* native package (npm bug 4828
https://github.com/npm/cli/issues/4828), so vitest crashes on startup. Worked around locally with npm i --no-save @rolldown/binding-darwin-arm64@1.2.12, the proper fix is to regenerate and commit the lockfile.
