**The Rust engine now serves the `excludeSlugs` option of `findDuplicatePage`, matching the SQL engines' dedup pre-check.**

### Fixed
- `DuplicateQuery` carries `excludeSlugs` (the old-slug twin exclusions a full sync's import passes), and the store skips those slugs exactly as the PGLite/Postgres `AND NOT (slug = ANY(...))` predicate does, so imports on a Rust brain no longer fail the dedup pre-check with an `engine_capability_missing` refusal.
