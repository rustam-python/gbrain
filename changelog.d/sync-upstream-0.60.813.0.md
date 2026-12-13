**Merged upstream 0.60.813.0 into the fork and repaired the post-merge checks the sync broke.**

<!-- readme-edit: the merge carries upstream's README rewrite (quickstart reorganization, GST-4962) — 25 net lines over the fork's master, all upstream content; no fork-side README edits -->

### Fixed
- `seed::number_text_tests` duplicate-lookup test: added the `exclude_slugs` field that the fork's four-field `DuplicateQuery` gained in 385ae8dbf5. The test file itself arrived from upstream, where the struct still has three fields, so the merge produced an `E0063` the fork's `cargo test`/`clippy` lane caught.
- Regenerated the `./skill-resolver` export-surface golden against the `@gskills/core` 1.0.0 tarball that `bun.lock` pins (the previous golden captured a type surface from an unpinned newer build; the pinned 1.0.0 surface is what CI installs and what the fork's resolver wrapper re-exports).
- Bumped `serde_json` 1.0.154 → 1.0.157 in all three lockfiles (RUSTSEC-2026-0649/0650/0659, osv-scan `--fail-on-vuln`); this also repairs the concurrency-bench lockfile, whose `gbrain-store` dependency list was stale and failed `cargo metadata --locked`.
