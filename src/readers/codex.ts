import { readFile } from "node:fs/promises";
import * as TOML from "smol-toml";
import type { McpServer, Transport, CodexServerEntry } from "../types.js";

function parseEntry(name: string, raw: CodexServerEntry, filePath: string): McpServer {
  let transport: Transport;

  if (raw.url) {
    transport = {
      type: "http",
      url: raw.url,
      headers: raw.http_headers ?? {},
    };
  } else {
    transport = {
      type: "stdio",
      command: raw.command ?? "",
      args: raw.args ?? [],
      env: raw.env ?? {},
      ...(raw.cwd ? { cwd: raw.cwd } : {}),
    };
  }

  return {
    name,
    transport,
    source: { platform: "codex", scope: "global", filePath },
  };
}

/**
 * Read MCP servers from a Codex config.toml.
 */
export async function readCodexConfig(path: string): Promise<McpServer[]> {
  let text: string;
  try {
    text = await readFile(path, "utf-8");
  } catch {
    return [];
  }

  let data: Record<string, unknown>;
  try {
    data = TOML.parse(text) as Record<string, unknown>;
  } catch (e) {
    console.error(`Warning: Failed to parse ${path}: ${e instanceof Error ? e.message : e}`);
    return [];
  }
  const mcpServers = data.mcp_servers as Record<string, CodexServerEntry> | undefined;
  if (!mcpServers) return [];

  return Object.entries(mcpServers).map(([name, entry]) =>
    parseEntry(name, entry, path),
  );
}
