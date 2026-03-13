import { describe, it, expect } from "vitest";
import { loadClaudeServers } from "../src/loader.js";
import { join } from "node:path";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

describe("loadClaudeServers", () => {
  it("deduplicates by name, later sources win", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mcp-cli-test-"));
    const globalPath = join(dir, "claude.json");
    const mcpPath = join(dir, "mcp.json");

    await writeFile(
      globalPath,
      JSON.stringify({
        mcpServers: {
          shared: { type: "stdio", command: "global-cmd", args: [] },
          "global-only": { type: "stdio", command: "echo", args: [] },
        },
      }),
    );
    await writeFile(
      mcpPath,
      JSON.stringify({
        mcpServers: {
          shared: { type: "stdio", command: "user-cmd", args: ["override"] },
        },
      }),
    );

    const servers = await loadClaudeServers(globalPath, mcpPath);

    expect(servers).toHaveLength(2);
    const shared = servers.find((s) => s.name === "shared");
    expect(shared!.transport.type).toBe("stdio");
    if (shared!.transport.type === "stdio") {
      expect(shared!.transport.command).toBe("user-cmd");
    }

    await rm(dir, { recursive: true });
  });

  it("handles missing files gracefully", async () => {
    const servers = await loadClaudeServers("/nonexistent/a.json", "/nonexistent/b.json");
    expect(servers).toEqual([]);
  });
});
