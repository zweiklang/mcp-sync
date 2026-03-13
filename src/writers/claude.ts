import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { backupFile } from "../utils.js";
import type { McpServer, ClaudeServerEntry } from "../types.js";

function toClaudeEntry(server: McpServer): ClaudeServerEntry {
  const t = server.transport;
  if (t.type === "stdio") {
    return {
      type: "stdio",
      command: t.command,
      args: t.args,
      env: t.env,
    };
  }
  return {
    type: "http",
    url: t.url,
    ...(Object.keys(t.headers).length > 0 ? { headers: t.headers } : {}),
  };
}

/**
 * Merge new MCP servers into a Claude .claude.json file.
 * Creates a .bak backup before writing.
 * Preserves all existing settings.
 */
export async function writeClaudeGlobal(
  path: string,
  servers: McpServer[],
): Promise<void> {
  let existing: Record<string, unknown> = {};
  try {
    const text = await readFile(path, "utf-8");
    existing = JSON.parse(text);
  } catch {
    // start fresh
  }

  const mcpServers = (existing.mcpServers ?? {}) as Record<string, ClaudeServerEntry>;

  for (const server of servers) {
    mcpServers[server.name] = toClaudeEntry(server);
  }

  existing.mcpServers = mcpServers;

  await backupFile(path);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(existing, null, 2) + "\n");
}
