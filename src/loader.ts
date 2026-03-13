import { readClaudeGlobal, readClaudeMcp } from "./readers/claude.js";
import type { McpServer } from "./types.js";

/**
 * Load and deduplicate Claude MCP servers from all sources.
 * Later sources (user-level, project-level) override earlier ones (global).
 */
export async function loadClaudeServers(
  globalPath: string,
  mcpPath: string,
  projectMcp?: string,
): Promise<McpServer[]> {
  const [global, mcp, project] = await Promise.all([
    readClaudeGlobal(globalPath),
    readClaudeMcp(mcpPath, "user"),
    projectMcp ? readClaudeMcp(projectMcp, "project") : Promise.resolve([]),
  ]);
  // Deduplicate by name, later sources win
  const map = new Map<string, McpServer>();
  for (const s of [...global, ...mcp, ...project]) {
    map.set(s.name, s);
  }
  return [...map.values()];
}
