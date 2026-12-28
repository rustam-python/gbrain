**Fork disables unconditional macOS CI jobs (`rust-next` F_FULLFSYNC and `apple-helper`) so pull requests and pushes never wait on scarce macOS runners.**

### Changed
- Added an always-false job condition (`if: ${{ false }}`) to `macos-26-arm64-fullfsync` in `rust-next.yml` and `helper` in `apple-helper.yml` while keeping their runner labels and steps intact, and disabled the standalone `macos-validation.yml` and `apple-helper.yml` workflows in the fork's GitHub Actions settings. Linux Rust Next checks and all other non-macOS checks continue to run unchanged.
