import type { McpServer, SyncResult, ConflictEntry } from "./types.js";

function transportEqual(a: McpServer, b: McpServer): boolean {
  return JSON.stringify(a.transport) === JSON.stringify(b.transport);
}

/**
 * Compute the diff between source and target server lists.
 * Returns which servers need to be added, which are identical (skip),
 * and which have conflicting configs.
 */
export function diffServers(
  source: McpServer[],
  target: McpServer[],
): SyncResult {
  const targetMap = new Map(target.map((s) => [s.name, s]));

  const added: McpServer[] = [];
  const skipped: McpServer[] = [];
  const conflicts: ConflictEntry[] = [];

  for (const src of source) {
    const tgt = targetMap.get(src.name);
    if (!tgt) {
      added.push(src);
    } else if (transportEqual(src, tgt)) {
      skipped.push(src);
    } else {
      conflicts.push({
        name: src.name,
        source: src,
        target: tgt,
        reason: "Config differs between source and target",
      });
    }
  }

  return { added, updated: [], skipped, conflicts };
}
