import { describe, it, expect } from "vitest";
import { readCodexConfig } from "../../src/readers/codex.js";
import { join } from "node:path";

const FIXTURES = join(import.meta.dirname, "../fixtures");

describe("readCodexConfig", () => {
  it("reads stdio servers", async () => {
    const servers = await readCodexConfig(join(FIXTURES, "codex-config.toml"));
    const ctx7 = servers.find((s) => s.name === "context7");
    expect(ctx7).toBeDefined();
    expect(ctx7!.transport.type).toBe("stdio");
    if (ctx7!.transport.type === "stdio") {
      expect(ctx7!.transport.command).toBe("npx");
      expect(ctx7!.transport.args).toEqual(["-y", "@upstash/context7-mcp"]);
    }
  });

  it("reads http servers", async () => {
    const servers = await readCodexConfig(join(FIXTURES, "codex-config.toml"));
    const remote = servers.find((s) => s.name === "remote-api");
    expect(remote).toBeDefined();
    expect(remote!.transport.type).toBe("http");
    if (remote!.transport.type === "http") {
      expect(remote!.transport.url).toBe("https://example.com/mcp");
      expect(remote!.transport.headers["X-Custom"]).toBe("value");
    }
  });

  it("returns empty array for config without mcp_servers", async () => {
    const servers = await readCodexConfig(join(FIXTURES, "codex-empty.toml"));
    expect(servers).toEqual([]);
  });

  it("returns empty array for missing file", async () => {
    const servers = await readCodexConfig("/nonexistent/config.toml");
    expect(servers).toEqual([]);
  });
});
