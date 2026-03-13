import { describe, it, expect } from "vitest";
import { readClaudeGlobal, readClaudeMcp } from "../../src/readers/claude.js";
import { join } from "node:path";

const FIXTURES = join(import.meta.dirname, "../fixtures");

describe("readClaudeGlobal", () => {
  it("reads stdio servers from mcpServers", async () => {
    const servers = await readClaudeGlobal(join(FIXTURES, "claude-global.json"));
    const ctx7 = servers.find((s) => s.name === "context7");
    expect(ctx7).toBeDefined();
    expect(ctx7!.transport.type).toBe("stdio");
    if (ctx7!.transport.type === "stdio") {
      expect(ctx7!.transport.command).toBe("npx");
      expect(ctx7!.transport.args).toEqual(["-y", "@upstash/context7-mcp"]);
    }
  });

  it("reads http servers from mcpServers", async () => {
    const servers = await readClaudeGlobal(join(FIXTURES, "claude-global.json"));
    const figma = servers.find((s) => s.name === "figma");
    expect(figma).toBeDefined();
    expect(figma!.transport.type).toBe("http");
    if (figma!.transport.type === "http") {
      expect(figma!.transport.url).toBe("http://127.0.0.1:3845/mcp");
    }
  });

  it("reads project-scoped mcpServers", async () => {
    const servers = await readClaudeGlobal(join(FIXTURES, "claude-global.json"));
    const craft = servers.find((s) => s.name === "craft-docs");
    expect(craft).toBeDefined();
    expect(craft!.source?.scope).toBe("project");
    expect(craft!.source?.projectDir).toBe("/home/user/my-project");
  });

  it("returns empty array for missing file", async () => {
    const servers = await readClaudeGlobal("/nonexistent/path.json");
    expect(servers).toEqual([]);
  });
});

describe("readClaudeMcp", () => {
  it("reads servers from .mcp.json", async () => {
    const servers = await readClaudeMcp(join(FIXTURES, "claude-mcp.json"));
    expect(servers).toHaveLength(1);
    expect(servers[0].name).toBe("atlassian");
    expect(servers[0].transport.type).toBe("stdio");
  });
});
