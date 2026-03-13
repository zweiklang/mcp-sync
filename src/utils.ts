import { homedir } from "node:os";
import { join } from "node:path";
import { copyFile } from "node:fs/promises";

export const CLAUDE_GLOBAL_CONFIG = join(homedir(), ".claude.json");
export const CLAUDE_MCP_CONFIG = join(homedir(), ".claude", ".mcp.json");
export const CODEX_GLOBAL_CONFIG = join(homedir(), ".codex", "config.toml");

export function expandHome(p: string): string {
  if (p.startsWith("~/")) return join(homedir(), p.slice(2));
  return p;
}

/**
 * Create a .bak backup of a file before modifying it.
 * Silently skips if the source file doesn't exist.
 */
export async function backupFile(path: string): Promise<void> {
  try {
    await copyFile(path, path + ".bak");
  } catch {
    // File doesn't exist yet, nothing to back up
  }
}
