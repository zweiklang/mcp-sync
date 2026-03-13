import { describe, it, expect } from "vitest";
import { readClaudeGlobal } from "../src/readers/claude.js";
import { writeCodexConfig } from "../src/writers/codex.js";
import { readCodexConfig } from "../src/readers/codex.js";
import { diffServers } from "../src/diff.js";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

describe("end-to-end: Claude → Codex → roundtrip", () => {
  it("syncs Claude servers to Codex and reads them back", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mcp-sync-e2e-"));
    const claudePath = join(dir, "claude.json");
    const codexPath = join(dir, "config.toml");

    // Seed a Claude config
    await writeFile(
      claudePath,
      JSON.stringify({
        mcpServers: {
          "test-stdio": {
            type: "stdio",
            command: "npx",
            args: ["-y", "some-mcp"],
            env: { TOKEN: "abc" },
          },
          "test-http": {
            type: "http",
            url: "https://example.com/mcp",
            headers: { "X-Key": "val" },
          },
        },
      }),
    );

    // Read from Claude
    const claudeServers = await readClaudeGlobal(claudePath);
    expect(claudeServers).toHaveLength(2);

    // Write to Codex
    await writeCodexConfig(codexPath, claudeServers);

    // Read back from Codex
    const codexServers = await readCodexConfig(codexPath);
    expect(codexServers).toHaveLength(2);

    // Diff should show everything in sync
    const result = diffServers(claudeServers, codexServers);
    expect(result.added).toHaveLength(0);
    expect(result.conflicts).toHaveLength(0);
    expect(result.skipped).toHaveLength(2);

    await rm(dir, { recursive: true });
  });
});
