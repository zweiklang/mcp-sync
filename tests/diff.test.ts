import { describe, it, expect } from "vitest";
import { diffServers } from "../src/diff.js";
import type { McpServer } from "../src/types.js";

const mkStdio = (name: string, cmd: string, args: string[] = []): McpServer => ({
  name,
  transport: { type: "stdio", command: cmd, args, env: {} },
});

describe("diffServers", () => {
  it("detects servers only in source (to add)", () => {
    const source = [mkStdio("a", "echo")];
    const target: McpServer[] = [];
    const result = diffServers(source, target);
    expect(result.added).toHaveLength(1);
    expect(result.added[0].name).toBe("a");
  });

  it("detects identical servers (to skip)", () => {
    const server = mkStdio("a", "echo", ["hello"]);
    const result = diffServers([server], [server]);
    expect(result.skipped).toHaveLength(1);
  });

  it("detects servers with different configs (conflicts)", () => {
    const src = mkStdio("a", "echo", ["v1"]);
    const tgt = mkStdio("a", "echo", ["v2"]);
    const result = diffServers([src], [tgt]);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0].name).toBe("a");
  });

  it("handles mixed scenario", () => {
    const source = [mkStdio("new", "echo"), mkStdio("same", "cat"), mkStdio("diff", "a", ["1"])];
    const target = [mkStdio("same", "cat"), mkStdio("diff", "a", ["2"]), mkStdio("only-target", "ls")];
    const result = diffServers(source, target);
    expect(result.added).toHaveLength(1);
    expect(result.skipped).toHaveLength(1);
    expect(result.conflicts).toHaveLength(1);
  });
});
