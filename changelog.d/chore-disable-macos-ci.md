**Fork disables unconditional macOS CI jobs (`rust-next` F_FULLFSYNC and `apple-helper`) so pull requests and pushes never wait on scarce macOS runners.**

### Changed
- Gated `macos-26-arm64-fullfsync` in `rust-next.yml` and `helper` in `apple-helper.yml` on the repository variable `ENABLE_MACOS_CI == 'true'` (unset in the fork, so they report `skipped` on every PR and push), keeping their runner labels and steps intact for workflow unit tests. Linux Rust Next checks and all other non-macOS checks continue to run unchanged. Standalone `macos-validation.yml` and `apple-helper.yml` are also disabled in the fork's GitHub Actions settings.
