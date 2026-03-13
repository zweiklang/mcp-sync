import { describe, it, expect } from "vitest";
import { writeClaudeGlobal } from "../../src/writers/claude.js";
import { readFile, mkdtemp, rm, writeFile as fsWriteFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { McpServer } from "../../src/types.js";

describe("writeClaudeGlobal", () => {
  it("merges servers into existing claude.json", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mcp-sync-test-"));
    const configPath = join(dir, "claude.json");

    await fsWriteFile(
      configPath,
      JSON.stringify({
        numStartups: 5,
        mcpServers: {
          existing: { type: "stdio", command: "echo", args: [] },
        },
      }),
    );

    const server: McpServer = {
      name: "new-server",
      transport: {
        type: "stdio",
        command: "npx",
        args: ["-y", "some-mcp"],
        env: { KEY: "val" },
      },
    };

    await writeClaudeGlobal(configPath, [server]);

    const result = JSON.parse(await readFile(configPath, "utf-8"));
    expect(result.numStartups).toBe(5);
    expect(result.mcpServers.existing).toBeDefined();
    expect(result.mcpServers["new-server"].command).toBe("npx");
    expect(result.mcpServers["new-server"].type).toBe("stdio");

    await rm(dir, { recursive: true });
  });
});
