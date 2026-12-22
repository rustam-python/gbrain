import type { GBrainConfig } from '../../core/config.ts';
import { SCOPED_READ_TIMEOUT_MAX_MS, SCOPED_READ_TIMEOUT_MIN_MS } from '../../core/mcp-scoped-timeout.ts';

export function setScopedReadTimeoutConfig(
  cfg: GBrainConfig,
  value: string,
  saveConfig: (cfg: GBrainConfig) => void,
): string {
  const n = /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN;
  if (!Number.isSafeInteger(n) || n < SCOPED_READ_TIMEOUT_MIN_MS || n > SCOPED_READ_TIMEOUT_MAX_MS) {
    throw new Error(`mcp.scoped_read_timeout_ms must be an integer between ${SCOPED_READ_TIMEOUT_MIN_MS} and ${SCOPED_READ_TIMEOUT_MAX_MS} (milliseconds, default 5000). Nothing was written.`);
  }
  cfg.mcp = { ...(cfg.mcp ?? {}), scoped_read_timeout_ms: n };
  saveConfig(cfg);
  return `Set mcp.scoped_read_timeout_ms = ${n} (file plane: ~/.gbrain/config.json; GBRAIN_MCP_SCOPED_READ_TIMEOUT_MS overrides it). Restart \`gbrain serve\` for the file value to apply; grants that explicitly set read_timeout_ms keep their own timeout.`;
}
