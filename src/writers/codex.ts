import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import * as TOML from "smol-toml";
import { backupFile } from "../utils.js";
import type { McpServer } from "../types.js";

/**
 * Build a plain object representing the mcp_servers TOML structure.
 * Used by both serializeForCodex (preview) and writeCodexConfig (actual write).
 */
function buildMcpServersObject(
  servers: McpServer[],
): Record<string, Record<string, unknown>> {
  const mcpServers: Record<string, Record<string, unknown>> = {};
  for (const server of servers) {
    const t = server.transport;
    if (t.type === "stdio") {
      mcpServers[server.name] = {
        command: t.command,
        ...(t.args.length > 0 ? { args: t.args } : {}),
        ...(Object.keys(t.env).length > 0 ? { env: t.env } : {}),
        ...(t.cwd ? { cwd: t.cwd } : {}),
      };
    } else {
      mcpServers[server.name] = {
        url: t.url,
        ...(Object.keys(t.headers).length > 0
          ? { http_headers: t.headers }
          : {}),
      };
    }
  }
  return mcpServers;
}

/**
 * Serialize McpServer[] to a TOML string preview (for --dry-run).
 * Uses TOML.stringify for correctness (handles quoting of special chars).
 */
export function serializeForCodex(servers: McpServer[]): string {
  return TOML.stringify({ mcp_servers: buildMcpServersObject(servers) });
}

/**
 * Merge new MCP servers into an existing Codex config.toml.
 * Creates a .bak backup before writing.
 * Preserves all non-MCP settings. Overwrites servers by name.
 */
export async function writeCodexConfig(
  path: string,
  servers: McpServer[],
): Promise<void> {
  let existing: Record<string, unknown> = {};
  try {
    const text = await readFile(path, "utf-8");
    existing = TOML.parse(text) as Record<string, unknown>;
  } catch {
    // File doesn't exist yet - start fresh
  }

  const currentMcps = (existing.mcp_servers ?? {}) as Record<string, unknown>;
  const newMcps = buildMcpServersObject(servers);
  existing.mcp_servers = { ...currentMcps, ...newMcps };

  await backupFile(path);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, TOML.stringify(existing));
}
