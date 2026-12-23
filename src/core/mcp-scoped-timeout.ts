export const SCOPED_READ_TIMEOUT_DEFAULT_MS = 5_000;
export const SCOPED_READ_TIMEOUT_ENV = 'GBRAIN_MCP_SCOPED_READ_TIMEOUT_MS';
export const SCOPED_READ_TIMEOUT_MIN_MS = 100;
export const SCOPED_READ_TIMEOUT_MAX_MS = 300_000;

export function parseScopedReadTimeoutMs(raw: unknown): number | undefined {
  const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw.trim()) : raw;
  if (typeof n !== 'number' || !Number.isInteger(n)) return undefined;
  return n >= SCOPED_READ_TIMEOUT_MIN_MS && n <= SCOPED_READ_TIMEOUT_MAX_MS ? n : undefined;
}

export function resolveScopedReadTimeoutMs(
  config?: unknown,
  env: Record<string, string | undefined> = process.env,
): number {
  const fromEnv = parseScopedReadTimeoutMs(env[SCOPED_READ_TIMEOUT_ENV]);
  if (fromEnv !== undefined) return fromEnv;
  const mcp = (config as { mcp?: { scoped_read_timeout_ms?: unknown } | null } | null | undefined)?.mcp;
  return parseScopedReadTimeoutMs(mcp?.scoped_read_timeout_ms) ?? SCOPED_READ_TIMEOUT_DEFAULT_MS;
}
