import { readFile } from "node:fs/promises";
import type {
  McpServer,
  ClaudeServerEntry,
  ConfigSource,
  Transport,
} from "../types.js";

function parseEntry(
  name: string,
  raw: ClaudeServerEntry,
  source: ConfigSource,
): McpServer {
  let transport: Transport;

  if (raw.type === "http" || raw.url) {
    transport = {
      type: "http",
      url: raw.url ?? "",
      headers: raw.headers ?? {},
    };
  } else {
    transport = {
      type: "stdio",
      command: raw.command ?? "",
      args: raw.args ?? [],
      env: raw.env ?? {},
    };
  }

  return { name, transport, source };
}

async function readJsonFile(path: string): Promise<Record<string, unknown> | null> {
  let text: string;
  try {
    text = await readFile(path, "utf-8");
  } catch {
    return null; // File doesn't exist
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    console.error(`Warning: Failed to parse ${path}: ${e instanceof Error ? e.message : e}`);
    return null;
  }
}

/**
 * Read MCP servers from ~/.claude.json (global + project-scoped).
 */
export async function readClaudeGlobal(
  path: string,
): Promise<McpServer[]> {
  const data = await readJsonFile(path);
  if (!data) return [];

  const servers: McpServer[] = [];

  // Global mcpServers
  const globalMcps = data.mcpServers as Record<string, ClaudeServerEntry> | undefined;
  if (globalMcps) {
    for (const [name, entry] of Object.entries(globalMcps)) {
      servers.push(
        parseEntry(name, entry, {
          platform: "claude",
          scope: "global",
          filePath: path,
        }),
      );
    }
  }

  // Project-scoped mcpServers
  const projects = data.projects as Record<string, Record<string, unknown>> | undefined;
  if (projects && typeof projects === "object") {
    for (const [projectDir, proj] of Object.entries(projects)) {
      if (!proj || typeof proj !== "object") continue;
      const projMcps = (proj as Record<string, unknown>).mcpServers as Record<string, ClaudeServerEntry> | undefined;
      if (!projMcps) continue;
      for (const [name, entry] of Object.entries(projMcps)) {
        servers.push(
          parseEntry(name, entry, {
            platform: "claude",
            scope: "project",
            filePath: path,
            projectDir,
          }),
        );
      }
    }
  }

  return servers;
}

/**
 * Read MCP servers from a .mcp.json file (user-level or project-level).
 */
export async function readClaudeMcp(
  path: string,
  scope: "user" | "project" = "user",
): Promise<McpServer[]> {
  const data = await readJsonFile(path);
  if (!data) return [];

  const mcps = data.mcpServers as Record<string, ClaudeServerEntry> | undefined;
  if (!mcps) return [];

  return Object.entries(mcps).map(([name, entry]) =>
    parseEntry(name, entry, {
      platform: "claude",
      scope,
      filePath: path,
    }),
  );
}
