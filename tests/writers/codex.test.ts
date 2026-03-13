import { describe, it, expect } from "vitest";
import { serializeForCodex, writeCodexConfig } from "../../src/writers/codex.js";
import * as TOML from "smol-toml";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { McpServer } from "../../src/types.js";

describe("serializeForCodex", () => {
  it("serializes a stdio server and round-trips via TOML parse", () => {
    const server: McpServer = {
      name: "context7",
      transport: {
        type: "stdio",
        command: "npx",
        args: ["-y", "@upstash/context7-mcp"],
        env: { API_KEY: "test" },
      },
    };
    const tomlStr = serializeForCodex([server]);
    const parsed = TOML.parse(tomlStr) as Record<string, unknown>;
    const ctx7 = (parsed.mcp_servers as Record<string, unknown>).context7 as Record<string, unknown>;
    expect(ctx7.command).toBe("npx");
    expect(ctx7.args).toEqual(["-y", "@upstash/context7-mcp"]);
    expect((ctx7.env as Record<string, string>).API_KEY).toBe("test");
  });

  it("serializes an http server and round-trips via TOML parse", () => {
    const server: McpServer = {
      name: "figma",
      transport: {
        type: "http",
        url: "http://127.0.0.1:3845/mcp",
        headers: { "X-Custom": "val" },
      },
    };
    const tomlStr = serializeForCodex([server]);
    const parsed = TOML.parse(tomlStr) as Record<string, unknown>;
    const figma = (parsed.mcp_servers as Record<string, unknown>).figma as Record<string, unknown>;
    expect(figma.url).toBe("http://127.0.0.1:3845/mcp");
    expect((figma.http_headers as Record<string, string>)["X-Custom"]).toBe("val");
  });

  it("handles server names with dots correctly", () => {
    const server: McpServer = {
      name: "my.dotted.server",
      transport: {
        type: "stdio",
        command: "echo",
        args: [],
        env: {},
      },
    };
    const tomlStr = serializeForCodex([server]);
    const parsed = TOML.parse(tomlStr) as Record<string, unknown>;
    const mcps = parsed.mcp_servers as Record<string, unknown>;
    expect(mcps["my.dotted.server"]).toBeDefined();
  });
});

describe("writeCodexConfig", () => {
  it("merges servers into existing config without clobbering", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mcp-sync-test-"));
    const configPath = join(dir, "config.toml");

    // Write an existing config
    const existing = 'model = "gpt-5.4"\n';
    await import("node:fs/promises").then((fs) => fs.writeFile(configPath, existing));

    const server: McpServer = {
      name: "test-server",
      transport: {
        type: "stdio",
        command: "echo",
        args: ["hello"],
        env: {},
      },
    };

    await writeCodexConfig(configPath, [server]);

    const result = await readFile(configPath, "utf-8");
    expect(result).toContain("gpt-5.4");
    const parsed = TOML.parse(result) as Record<string, unknown>;
    expect(parsed.model).toBe("gpt-5.4");
    const mcps = parsed.mcp_servers as Record<string, unknown>;
    expect(mcps["test-server"]).toBeDefined();

    await rm(dir, { recursive: true });
  });
});
