# Fork sync checklist

How this fork (rustam-python/gbrain) merges upstream garrytan/gbrain. Run top to
bottom; every step exists because a past sync lost something. The fork's identity
must survive every merge:

- **GitHub-hosted runners.** Workflows run on `ubuntu-latest` (plus
  `macos-latest` where upstream uses it). No Ubicloud: never let an
  `ubicloud-standard-*` string or a `${{ matrix.engine == 'pglite' && ... }}`
  runner expression into a workflow or a test expectation. The fork test
  `test/scripts/ci-runner-routing.test.ts` enforces "no workflow contains
  `ubicloud`"; its upstream counterpart is `describe.skip`-ped.
- **No Vorflux.** The fork dropped `.github/workflows/vorflux-notify.yml` and
  its test. If upstream re-adds Vorflux machinery, keep the drop unless the
  fork decides otherwise; delete the matching test file and any row in
  `scripts/structural-suites.tsv`.
- **Slug guards.** ADR-0001 (Cyrillic slugs) / ADR-0002 and the
  `gbrain-allow-ascii-class` / NFC filename rules are fork additions. Check
  them in any conflict touching `src/core/slug*`, `scripts/` guards, or the
  key-files baseline.
- **Raised verify caps.** The fork raises verify timeouts (e.g.
  `GBRAIN_VERIFY_TIMEOUT: '480'` in `.github/workflows/test.yml`) and raises
  size-limit ceilings instead of shrinking code. When a merged file exceeds a
  cap, raise the cap in the tsv with a merge note.

## Procedure

1. **Branch, don't chase.** Sync from the fork's merge state you have:

   ```sh
   git fetch origin fork
   git checkout -b sync/upstream-<version> fork/master
   git merge --no-commit origin/master
   ```

   Merge only the upstream commit you started with; don't keep chasing newer
   upstream commits mid-merge.

2. **Resolve src conflicts by hand, both sides.** For every conflict, check
   `git show :2:<path>` (fork) and `git show :3:<path>` (upstream) and ask
   "which fork detail is on side 2 that a careless `--theirs` eats?" (memory
   lesson from the 0.60.7xx syncs: isRetiredTwin, caps and limits were lost
   silently). Grep the merged tree for fork markers after resolving
   (`isRetiredTwin`, slug guards, NFC, cap values).

3. **Workflows + workflow tests resolve together.** Pattern (proven on this
   merge): take upstream's new structure (jobs, gates, comments), then apply
   the fork delta = `ubuntu-latest` runners. This applies to BOTH the YAML and
   the test expectations that assert on it (e.g. crash-robot `runs-on` in
   `test/scripts/data-safety-native-workflow.test.ts` expects flat
   `ubuntu-latest`, not upstream's ubicloud matrix expression). Upstream
   `describe.skip` blocks that don't match the fork's runner world stay
   skipped or are deleted.

4. **Baselines (tsv files).** `scripts/function-size-baseline.tsv` and
   `scripts/module-size-limits.tsv`: take upstream rows (newest ceilings +
   history), raise caps to merged-file measurements, append a short note so the
   fork record isn't lost. A function that shrank to exactly its LIMIT gets its
   row removed (the check passes at the boundary).

5. **Goldens.** Regenerate, never hand-merge:

   ```sh
   GBRAIN_TEST_UPDATE_GOLDENS=1 bun test test/export-surface-golden.test.ts
   ```

   Then verify the golden contains BOTH fork types (isRetiredTwin, TwinCheck,
   householdOwner) and the upstream additions (content_author,
   keepIngestColumns).

6. **llms.txt.** Keep upstream's version verbatim (its URL base points at
   garrytan/gbrain; do not fork the base).

7. **Local verification (targeted only).** Full local verify is risky on
   Windows/WSL: `bash` there is WSL, which mangles Windows paths in
   `Bun.spawnSync` (backslashes eaten, Cyrillic broken, env vars lost), so
   bash-spawn-based tests fail locally no matter how correct the resolution.
   What to run locally:

   ```sh
   bun run regen:all
   bun run typecheck
   bun scripts/check-function-size.ts
   bash scripts/check-module-size.sh      # use git-bash if available; else trust CI
   bash scripts/check-key-files-current-state.sh
   bun test test/scripts/<touched-zone tests>
   ```

   A fast failure (<5 ms) is an assertion bug — fix it. A ~100+ ms failure with
   `bash: E:tmp!Код...` / `ENOENT ...summary.md` / `..._BOUND_S is not set` is
   the WSL environment, not your merge. GitHub CI (Linux) is the final gate.

8. **Commit shape.** One merge commit `v<version>.0 chore(sync): merge
   upstream <version> into fork` with a body listing the conflict-resolution
   decisions, plus a separate small commit for doc-only changes (e.g. this
   checklist).

9. **PR + gate.** Push the branch to `fork`, open a PR into `fork/master`, and
   note in the body which test expectations changed and why. Wait for green
   GitHub CI before merging; past syncs needed follow-up CI-stabilization
   commits (9badca0d9c, f3ccfcef59), so budget for that.

<!-- gbrain-allow-shared-tree-git-begin: this is the "never run" list for fork merges; naming the forbidden commands is the point -->
10. **Never** `git push` straight to `fork/master`, never rebase merge
    history, never `git add -A` on a shared checkout (use named paths).
<!-- gbrain-allow-shared-tree-git-end -->
