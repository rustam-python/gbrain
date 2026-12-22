**Scoped Level 1 MCP read timeouts (search, query, get_page, fetch) can now be configured above 5 seconds per deployment.**

### Added
- Added `mcp.scoped_read_timeout_ms` in `~/.gbrain/config.json` (or `gbrain config set mcp.scoped_read_timeout_ms <ms>`) and the `GBRAIN_MCP_SCOPED_READ_TIMEOUT_MS` environment override (both win over the file value; range 100–300000 ms, default stays 5000 ms). The configured value is the default for new grants that omit `read_timeout_ms` and the server ceiling for grant `read_timeout_ms`; an explicit grant `read_timeout_ms` can narrow it and still applies on already-issued grants.

<!-- behavior-change: mcp_scoped_read_timeout_config -->
