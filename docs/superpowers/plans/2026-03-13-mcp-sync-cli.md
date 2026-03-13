# MCP Sync CLI Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a CLI tool (`mcp-sync`) that reads MCP server configurations from Claude Code and writes them to Codex CLI's config format, with support for reverse sync and diff previews.

**Architecture:** A Node.js CLI with three core modules: a Claude config reader (JSON), a Codex config writer (TOML), and a mapping layer that converts between the two schemas. The CLI exposes subcommands (`claude-to-codex`, `codex-to-claude`, `diff`, `status`). Each config source is read into a normalized `McpServer[]` intermediate representation before being serialized to the target format.

**Tech Stack:** Node.js 22+, TypeScript, Commander.js (CLI), `smol-toml` (TOML read/write, pure ESM), `chalk` (colored output), `vitest` (tests)

**Known Limitations:**
- Codex-specific fields (`bearer_token_env_var`, `startup_timeout_sec`, `tool_timeout_sec`, `enabled_tools`, `disabled_tools`, `required`) are not preserved in cross-platform sync — Codex→Claude→Codex will lose them.
- Claude's `disabledMcpServers` and Codex's `enabled: false` are not yet handled — disabled servers sync as if active.
- Project-level `.mcp.json` files inside project directories are not auto-discovered; use `--project-mcp <path>` to specify them manually.

---

## Chunk 1: Project Scaffold + Config Readers

### File Structure

```
codex-migrate/
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── src/
│   ├── index.ts                  # CLI entry point
│   ├── types.ts                  # Shared types (McpServer, TransportConfig)
│   ├── readers/
│   │   ├── claude.ts             # Read Claude JSON configs
│   │   └── codex.ts              # Read Codex TOML configs
│   ├── writers/
│   │   ├── codex.ts              # Write Codex TOML
│   │   └── claude.ts             # Write Claude JSON
│   ├── diff.ts                   # Compute diffs between two McpServer[]
│   └── utils.ts                  # Path expansion, env helpers, backup
├── .gitignore
├── tests/
│   ├── fixtures/
│   │   ├── claude-global.json    # Sample ~/.claude.json mcpServers
│   │   ├── claude-mcp.json       # Sample ~/.claude/.mcp.json
│   │   ├── codex-config.toml     # Sample ~/.codex/config.toml
│   │   └── codex-empty.toml      # Codex config with no MCP servers
│   ├── readers/
│   │   ├── claude.test.ts
│   │   └── codex.test.ts
│   ├── writers/
│   │   ├── codex.test.ts
│   │   └── claude.test.ts
│   ├── cli.test.ts
│   └── diff.test.ts
└── bin/
    └── mcp-sync.js               # Shebang entry: #!/usr/bin/env node
```

---

### Task 1: Project Setup

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `bin/mcp-sync.js`

- [ ] **Step 1: Initialize package.json**

```json
{
  "name": "mcp-sync",
  "version": "0.1.0",
  "description": "Sync MCP server configs between Claude Code and Codex CLI",
  "type": "module",
  "engines": {
    "node": ">=22"
  },
  "bin": {
    "mcp-sync": "./bin/mcp-sync.js"
  },
  "scripts": {
    "build": "tsc",
    "dev": "tsx src/index.ts",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "devDependencies": {
    "typescript": "^5.7.0",
    "vitest": "^3.0.0",
    "tsx": "^4.19.0",
    "@types/node": "^22.0.0"
  },
  "dependencies": {
    "commander": "^13.0.0",
    "smol-toml": "^1.3.0",
    "chalk": "^5.4.0"
  }
}
```

- [ ] **Step 1b: Create .gitignore**

```
node_modules/
dist/
*.bak
```

- [ ] **Step 2: Create tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "esModuleInterop": true,
    "declaration": true,
    "sourceMap": true,
    "resolveJsonModule": true
  },
  "include": ["src"],
  "exclude": ["node_modules", "dist", "tests"]
}
```

- [ ] **Step 3: Create vitest.config.ts**

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    include: ["tests/**/*.test.ts"],
  },
});
```

- [ ] **Step 4: Create bin/mcp-sync.js**

```js
#!/usr/bin/env node
import "../dist/index.js";
```

- [ ] **Step 5: Install dependencies**

Run: `npm install`
Expected: `node_modules/` created, lock file generated

- [ ] **Step 6: Commit**

```bash
git add package.json tsconfig.json vitest.config.ts bin/mcp-sync.js package-lock.json .gitignore
git commit -m "chore: scaffold mcp-sync project"
```

---

### Task 2: Shared Types

**Files:**
- Create: `src/types.ts`

- [ ] **Step 1: Write the types file**

```ts
/**
 * Normalized MCP server representation used as the intermediate format
 * between Claude and Codex configurations.
 */

export type TransportType = "stdio" | "http";

export interface StdioTransport {
  type: "stdio";
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd?: string;
}

export interface HttpTransport {
  type: "http";
  url: string;
  headers: Record<string, string>;
}

export type Transport = StdioTransport | HttpTransport;

export interface McpServer {
  /** Server name / key (e.g. "context7", "figma-desktop") */
  name: string;
  transport: Transport;
  /** Where this config was read from */
  source?: ConfigSource;
}

export type ConfigScope = "global" | "user" | "project";

export interface ConfigSource {
  platform: "claude" | "codex";
  scope: ConfigScope;
  filePath: string;
  /** For project-scoped Claude configs, which project directory */
  projectDir?: string;
}

/** What the Claude JSON mcpServers entries look like on disk */
export interface ClaudeServerEntry {
  type?: "stdio" | "http";
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  autoStart?: boolean;
}

/** What the Codex TOML mcp_servers entries look like on disk */
export interface CodexServerEntry {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  url?: string;
  http_headers?: Record<string, string>;
  env_http_headers?: Record<string, string>;
  bearer_token_env_var?: string;
  enabled?: boolean;
  required?: boolean;
  startup_timeout_sec?: number;
  tool_timeout_sec?: number;
  enabled_tools?: string[];
  disabled_tools?: string[];
}

export interface SyncResult {
  added: McpServer[];
  updated: McpServer[];
  skipped: McpServer[];
  conflicts: ConflictEntry[];
}

export interface ConflictEntry {
  name: string;
  source: McpServer;
  target: McpServer;
  reason: string;
}
```

- [ ] **Step 2: Commit**

```bash
git add src/types.ts
git commit -m "feat: add shared types for MCP server sync"
```

---

### Task 3: Claude Config Reader

**Files:**
- Create: `src/readers/claude.ts`
- Create: `src/utils.ts`
- Create: `tests/fixtures/claude-global.json`
- Create: `tests/fixtures/claude-mcp.json`
- Create: `tests/readers/claude.test.ts`

- [ ] **Step 1: Create test fixtures**

`tests/fixtures/claude-global.json`:
```json
{
  "mcpServers": {
    "context7": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@upstash/context7-mcp"],
      "env": {}
    },
    "figma": {
      "type": "http",
      "url": "http://127.0.0.1:3845/mcp"
    }
  },
  "projects": {
    "/home/user/my-project": {
      "mcpServers": {
        "craft-docs": {
          "type": "http",
          "url": "https://mcp.craft.do/links/abc/mcp",
          "headers": {
            "Authorization": "Bearer secret123"
          }
        }
      }
    }
  }
}
```

`tests/fixtures/claude-mcp.json`:
```json
{
  "mcpServers": {
    "atlassian": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/mcp-server.js", "--project-key", "VRL"],
      "env": {}
    }
  }
}
```

- [ ] **Step 2: Write the failing tests**

`tests/readers/claude.test.ts`:
```ts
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
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run tests/readers/claude.test.ts`
Expected: FAIL - module not found

- [ ] **Step 4: Create src/utils.ts**

```ts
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
```

- [ ] **Step 5: Implement src/readers/claude.ts**

```ts
import { readFile } from "node:fs/promises";
import type {
  McpServer,
  ClaudeServerEntry,
  ConfigSource,
  Transport,
} from "../types.js";

function parseEntry(
  name: string,
  raw: ClaudeServerEntry,
  source: ConfigSource,
): McpServer {
  let transport: Transport;

  if (raw.type === "http" || raw.url) {
    transport = {
      type: "http",
      url: raw.url ?? "",
      headers: raw.headers ?? {},
    };
  } else {
    transport = {
      type: "stdio",
      command: raw.command ?? "",
      args: raw.args ?? [],
      env: raw.env ?? {},
    };
  }

  return { name, transport, source };
}

async function readJsonFile(path: string): Promise<Record<string, unknown> | null> {
  let text: string;
  try {
    text = await readFile(path, "utf-8");
  } catch {
    return null; // File doesn't exist
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    console.error(`Warning: Failed to parse ${path}: ${e instanceof Error ? e.message : e}`);
    return null;
  }
}

/**
 * Read MCP servers from ~/.claude.json (global + project-scoped).
 */
export async function readClaudeGlobal(
  path: string,
): Promise<McpServer[]> {
  const data = await readJsonFile(path);
  if (!data) return [];

  const servers: McpServer[] = [];

  // Global mcpServers
  const globalMcps = data.mcpServers as Record<string, ClaudeServerEntry> | undefined;
  if (globalMcps) {
    for (const [name, entry] of Object.entries(globalMcps)) {
      servers.push(
        parseEntry(name, entry, {
          platform: "claude",
          scope: "global",
          filePath: path,
        }),
      );
    }
  }

  // Project-scoped mcpServers
  const projects = data.projects as Record<string, Record<string, unknown>> | undefined;
  if (projects && typeof projects === "object") {
    for (const [projectDir, proj] of Object.entries(projects)) {
      if (!proj || typeof proj !== "object") continue;
      const projMcps = (proj as Record<string, unknown>).mcpServers as Record<string, ClaudeServerEntry> | undefined;
      if (!projMcps) continue;
      for (const [name, entry] of Object.entries(projMcps)) {
        servers.push(
          parseEntry(name, entry, {
            platform: "claude",
            scope: "project",
            filePath: path,
            projectDir,
          }),
        );
      }
    }
  }

  return servers;
}

/**
 * Read MCP servers from a .mcp.json file (user-level or project-level).
 */
export async function readClaudeMcp(
  path: string,
  scope: "user" | "project" = "user",
): Promise<McpServer[]> {
  const data = await readJsonFile(path);
  if (!data) return [];

  const mcps = data.mcpServers as Record<string, ClaudeServerEntry> | undefined;
  if (!mcps) return [];

  return Object.entries(mcps).map(([name, entry]) =>
    parseEntry(name, entry, {
      platform: "claude",
      scope,
      filePath: path,
    }),
  );
}

```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npx vitest run tests/readers/claude.test.ts`
Expected: All 4 tests PASS

- [ ] **Step 7: Commit**

```bash
git add src/types.ts src/utils.ts src/readers/claude.ts tests/
git commit -m "feat: add Claude config reader with tests"
```

---

### Task 4: Codex Config Reader

**Files:**
- Create: `src/readers/codex.ts`
- Create: `tests/fixtures/codex-config.toml`
- Create: `tests/fixtures/codex-empty.toml`
- Create: `tests/readers/codex.test.ts`

- [ ] **Step 1: Create test fixtures**

`tests/fixtures/codex-config.toml`:
```toml
model = "gpt-5.4"

[mcp_servers.context7]
command = "npx"
args = ["-y", "@upstash/context7-mcp"]
enabled = true

[mcp_servers.context7.env]
# empty

[mcp_servers.remote-api]
url = "https://example.com/mcp"
enabled = true

[mcp_servers.remote-api.http_headers]
X-Custom = "value"
```

`tests/fixtures/codex-empty.toml`:
```toml
model = "gpt-5.4"
```

- [ ] **Step 2: Write the failing tests**

`tests/readers/codex.test.ts`:
```ts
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
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run tests/readers/codex.test.ts`
Expected: FAIL - module not found

- [ ] **Step 4: Implement src/readers/codex.ts**

```ts
import { readFile } from "node:fs/promises";
import * as TOML from "smol-toml";
import type { McpServer, Transport, CodexServerEntry } from "../types.js";

function parseEntry(name: string, raw: CodexServerEntry, filePath: string): McpServer {
  let transport: Transport;

  if (raw.url) {
    transport = {
      type: "http",
      url: raw.url,
      headers: raw.http_headers ?? {},
    };
  } else {
    transport = {
      type: "stdio",
      command: raw.command ?? "",
      args: raw.args ?? [],
      env: raw.env ?? {},
      ...(raw.cwd ? { cwd: raw.cwd } : {}),
    };
  }

  return {
    name,
    transport,
    source: { platform: "codex", scope: "global", filePath },
  };
}

/**
 * Read MCP servers from a Codex config.toml.
 */
export async function readCodexConfig(path: string): Promise<McpServer[]> {
  let text: string;
  try {
    text = await readFile(path, "utf-8");
  } catch {
    return [];
  }

  let data: Record<string, unknown>;
  try {
    data = TOML.parse(text) as Record<string, unknown>;
  } catch (e) {
    console.error(`Warning: Failed to parse ${path}: ${e instanceof Error ? e.message : e}`);
    return [];
  }
  const mcpServers = data.mcp_servers as Record<string, CodexServerEntry> | undefined;
  if (!mcpServers) return [];

  return Object.entries(mcpServers).map(([name, entry]) =>
    parseEntry(name, entry, path),
  );
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run tests/readers/codex.test.ts`
Expected: All 4 tests PASS

- [ ] **Step 6: Commit**

```bash
git add src/readers/codex.ts tests/readers/codex.test.ts tests/fixtures/codex-config.toml tests/fixtures/codex-empty.toml
git commit -m "feat: add Codex config reader with tests"
```

---

## Chunk 2: Writers + Diff + CLI

### Task 5: Codex Config Writer

**Files:**
- Create: `src/writers/codex.ts`
- Create: `tests/writers/codex.test.ts`

- [ ] **Step 1: Write the failing tests**

`tests/writers/codex.test.ts`:
```ts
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
    expect(result).toContain('model = "gpt-5.4"');
    expect(result).toContain('[mcp_servers.test-server]');
    expect(result).toContain('command = "echo"');

    await rm(dir, { recursive: true });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/writers/codex.test.ts`
Expected: FAIL - module not found

- [ ] **Step 3: Implement src/writers/codex.ts**

```ts
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import * as TOML from "smol-toml";
import { backupFile } from "../utils.js";
import type { McpServer } from "../types.js";

/**
 * Build a plain object representing the mcp_servers TOML structure.
 * Used by both serializeForCodex (preview) and writeCodexConfig (actual write).
 */
function buildMcpServersObject(
  servers: McpServer[],
): Record<string, Record<string, unknown>> {
  const mcpServers: Record<string, Record<string, unknown>> = {};
  for (const server of servers) {
    const t = server.transport;
    if (t.type === "stdio") {
      mcpServers[server.name] = {
        command: t.command,
        ...(t.args.length > 0 ? { args: t.args } : {}),
        ...(Object.keys(t.env).length > 0 ? { env: t.env } : {}),
        ...(t.cwd ? { cwd: t.cwd } : {}),
      };
    } else {
      mcpServers[server.name] = {
        url: t.url,
        ...(Object.keys(t.headers).length > 0
          ? { http_headers: t.headers }
          : {}),
      };
    }
  }
  return mcpServers;
}

/**
 * Serialize McpServer[] to a TOML string preview (for --dry-run).
 * Uses TOML.stringify for correctness (handles quoting of special chars).
 */
export function serializeForCodex(servers: McpServer[]): string {
  return TOML.stringify({ mcp_servers: buildMcpServersObject(servers) });
}

/**
 * Merge new MCP servers into an existing Codex config.toml.
 * Creates a .bak backup before writing.
 * Preserves all non-MCP settings. Overwrites servers by name.
 */
export async function writeCodexConfig(
  path: string,
  servers: McpServer[],
): Promise<void> {
  let existing: Record<string, unknown> = {};
  try {
    const text = await readFile(path, "utf-8");
    existing = TOML.parse(text) as Record<string, unknown>;
  } catch {
    // File doesn't exist yet - start fresh
  }

  const currentMcps = (existing.mcp_servers ?? {}) as Record<string, unknown>;
  const newMcps = buildMcpServersObject(servers);
  existing.mcp_servers = { ...currentMcps, ...newMcps };

  await backupFile(path);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, TOML.stringify(existing));
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/writers/codex.test.ts`
Expected: All 3 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/writers/codex.ts tests/writers/codex.test.ts
git commit -m "feat: add Codex config writer with merge support"
```

---

### Task 6: Claude Config Writer (reverse sync)

**Files:**
- Create: `src/writers/claude.ts`
- Create: `tests/writers/claude.test.ts`

- [ ] **Step 1: Write the failing tests**

`tests/writers/claude.test.ts`:
```ts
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/writers/claude.test.ts`
Expected: FAIL - module not found

- [ ] **Step 3: Implement src/writers/claude.ts**

```ts
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { backupFile } from "../utils.js";
import type { McpServer, ClaudeServerEntry } from "../types.js";

function toClaudeEntry(server: McpServer): ClaudeServerEntry {
  const t = server.transport;
  if (t.type === "stdio") {
    return {
      type: "stdio",
      command: t.command,
      args: t.args,
      env: t.env,
    };
  }
  return {
    type: "http",
    url: t.url,
    ...(Object.keys(t.headers).length > 0 ? { headers: t.headers } : {}),
  };
}

/**
 * Merge new MCP servers into a Claude .claude.json file.
 * Creates a .bak backup before writing.
 * Preserves all existing settings.
 */
export async function writeClaudeGlobal(
  path: string,
  servers: McpServer[],
): Promise<void> {
  let existing: Record<string, unknown> = {};
  try {
    const text = await readFile(path, "utf-8");
    existing = JSON.parse(text);
  } catch {
    // start fresh
  }

  const mcpServers = (existing.mcpServers ?? {}) as Record<string, ClaudeServerEntry>;

  for (const server of servers) {
    mcpServers[server.name] = toClaudeEntry(server);
  }

  existing.mcpServers = mcpServers;

  await backupFile(path);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(existing, null, 2) + "\n");
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/writers/claude.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/writers/claude.ts tests/writers/claude.test.ts
git commit -m "feat: add Claude config writer for reverse sync"
```

---

### Task 7: Diff Engine

**Files:**
- Create: `src/diff.ts`
- Create: `tests/diff.test.ts`

- [ ] **Step 1: Write the failing tests**

`tests/diff.test.ts`:
```ts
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/diff.test.ts`
Expected: FAIL - module not found

- [ ] **Step 3: Implement src/diff.ts**

```ts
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/diff.test.ts`
Expected: All 4 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/diff.ts tests/diff.test.ts
git commit -m "feat: add diff engine for MCP server comparison"
```

---

### Task 8: CLI Entry Point

**Files:**
- Create: `src/index.ts`

- [ ] **Step 1: Implement the CLI**

```ts
import { Command } from "commander";
import chalk from "chalk";
import { readClaudeGlobal, readClaudeMcp } from "./readers/claude.js";
import { readCodexConfig } from "./readers/codex.js";
import { writeCodexConfig, serializeForCodex } from "./writers/codex.js";
import { writeClaudeGlobal } from "./writers/claude.js";
import { diffServers } from "./diff.js";
import { CLAUDE_GLOBAL_CONFIG, CLAUDE_MCP_CONFIG, CODEX_GLOBAL_CONFIG } from "./utils.js";
import type { McpServer, SyncResult } from "./types.js";

const program = new Command();

program
  .name("mcp-sync")
  .description("Sync MCP server configs between Claude Code and Codex CLI")
  .version("0.1.0")
  .option("--claude-config <path>", "Path to claude.json (default: ~/.claude.json)")
  .option("--codex-config <path>", "Path to Codex config.toml (default: ~/.codex/config.toml)");

function getClaudePath(): string {
  return program.opts().claudeConfig ?? CLAUDE_GLOBAL_CONFIG;
}

function getCodexPath(): string {
  return program.opts().codexConfig ?? CODEX_GLOBAL_CONFIG;
}

export function printDiff(result: SyncResult): void {
  if (result.added.length > 0) {
    console.log(chalk.green(`\n  + ${result.added.length} server(s) to add:`));
    for (const s of result.added) {
      console.log(chalk.green(`    + ${s.name} (${s.transport.type})`));
    }
  }
  if (result.skipped.length > 0) {
    console.log(chalk.gray(`\n  = ${result.skipped.length} server(s) already in sync`));
  }
  if (result.conflicts.length > 0) {
    console.log(chalk.yellow(`\n  ~ ${result.conflicts.length} server(s) with conflicts:`));
    for (const c of result.conflicts) {
      console.log(chalk.yellow(`    ~ ${c.name}: ${c.reason}`));
    }
  }
  if (result.added.length === 0 && result.conflicts.length === 0) {
    console.log(chalk.green("\n  Everything is in sync!"));
  }
}

/**
 * Load and deduplicate Claude MCP servers from all sources.
 * Later sources (user-level, project-level) override earlier ones (global).
 * Exported for testing.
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

// --- claude-to-codex ---
program
  .command("claude-to-codex")
  .description("Sync MCP servers from Claude Code → Codex CLI")
  .option("--dry-run", "Show what would change without writing")
  .option("--project-mcp <path>", "Path to project-level .mcp.json")
  .option("--force", "Overwrite conflicting servers in Codex with Claude's version")
  .action(async (opts) => {
    console.log(chalk.bold("Claude Code → Codex CLI\n"));

    const claudeServers = await loadClaudeServers(getClaudePath(), CLAUDE_MCP_CONFIG, opts.projectMcp);
    const codexServers = await readCodexConfig(getCodexPath());
    const result = diffServers(claudeServers, codexServers);

    printDiff(result);

    const toWrite = [...result.added];
    if (opts.force) {
      toWrite.push(...result.conflicts.map((c) => c.source));
    }

    if (toWrite.length === 0) {
      return;
    }

    if (opts.dryRun) {
      console.log(chalk.cyan("\n  Dry run — no changes written."));
      console.log(chalk.cyan("\n  Would generate:\n"));
      console.log(serializeForCodex(toWrite));
      return;
    }

    const codexPath = getCodexPath();
    await writeCodexConfig(codexPath, toWrite);
    console.log(chalk.green(`\n  ✓ Wrote ${toWrite.length} server(s) to ${codexPath}`));
  });

// --- codex-to-claude ---
program
  .command("codex-to-claude")
  .description("Sync MCP servers from Codex CLI → Claude Code")
  .option("--dry-run", "Show what would change without writing")
  .option("--force", "Overwrite conflicting servers")
  .action(async (opts) => {
    console.log(chalk.bold("Codex CLI → Claude Code\n"));

    const codexServers = await readCodexConfig(getCodexPath());
    const claudeServers = await loadClaudeServers(getClaudePath(), CLAUDE_MCP_CONFIG);
    const result = diffServers(codexServers, claudeServers);

    printDiff(result);

    const toWrite = [...result.added];
    if (opts.force) {
      toWrite.push(...result.conflicts.map((c) => c.source));
    }

    if (toWrite.length === 0) return;

    if (opts.dryRun) {
      console.log(chalk.cyan("\n  Dry run — no changes written."));
      return;
    }

    const claudePath = getClaudePath();
    await writeClaudeGlobal(claudePath, toWrite);
    console.log(chalk.green(`\n  ✓ Wrote ${toWrite.length} server(s) to ${claudePath}`));
  });

// --- diff ---
program
  .command("diff")
  .description("Show differences between Claude and Codex MCP configs")
  .option("--project-mcp <path>", "Path to project-level .mcp.json")
  .action(async (opts) => {
    console.log(chalk.bold("MCP Server Diff\n"));

    const claudeServers = await loadClaudeServers(getClaudePath(), CLAUDE_MCP_CONFIG, opts.projectMcp);
    const codexServers = await readCodexConfig(getCodexPath());

    console.log(chalk.underline("Claude → Codex:"));
    printDiff(diffServers(claudeServers, codexServers));

    console.log(chalk.underline("\nCodex → Claude:"));
    printDiff(diffServers(codexServers, claudeServers));
  });

// --- status ---
program
  .command("status")
  .description("Show all MCP servers across both platforms")
  .option("--project-mcp <path>", "Path to project-level .mcp.json")
  .action(async (opts) => {
    const claudeServers = await loadClaudeServers(getClaudePath(), CLAUDE_MCP_CONFIG, opts.projectMcp);
    const codexServers = await readCodexConfig(getCodexPath());

    console.log(chalk.bold("Claude Code servers:"));
    if (claudeServers.length === 0) {
      console.log(chalk.gray("  (none)"));
    }
    for (const s of claudeServers) {
      const scope = s.source?.scope ?? "unknown";
      const t = s.transport.type;
      const detail =
        t === "stdio"
          ? `${s.transport.command} ${(s.transport as { args: string[] }).args.join(" ")}`
          : (s.transport as { url: string }).url;
      console.log(`  ${chalk.cyan(s.name)} [${scope}] ${chalk.gray(t)} ${detail}`);
    }

    console.log(chalk.bold("\nCodex CLI servers:"));
    if (codexServers.length === 0) {
      console.log(chalk.gray("  (none)"));
    }
    for (const s of codexServers) {
      const t = s.transport.type;
      const detail =
        t === "stdio"
          ? `${s.transport.command} ${(s.transport as { args: string[] }).args.join(" ")}`
          : (s.transport as { url: string }).url;
      console.log(`  ${chalk.cyan(s.name)} ${chalk.gray(t)} ${detail}`);
    }
  });

program.parse();
```

- [ ] **Step 2: Build and verify**

Run: `npx tsc && node dist/index.js --help`
Expected: Shows mcp-sync help with all 4 subcommands

- [ ] **Step 3: Smoke test with real configs**

Run: `npx tsx src/index.ts status`
Expected: Lists your actual Claude and Codex MCP servers

Run: `npx tsx src/index.ts claude-to-codex --dry-run`
Expected: Shows diff preview without writing

- [ ] **Step 4: Commit**

```bash
git add src/index.ts
git commit -m "feat: add CLI entry point with all subcommands"
```

---

### Task 9: CLI Unit Tests

**Files:**
- Create: `tests/cli.test.ts`

- [ ] **Step 1: Write CLI tests**

`tests/cli.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { loadClaudeServers } from "../src/index.js";
import { join } from "node:path";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

const FIXTURES = join(import.meta.dirname, "fixtures");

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
```

- [ ] **Step 2: Run tests to verify they pass**

Run: `npx vitest run tests/cli.test.ts`
Expected: All 2 tests PASS

- [ ] **Step 3: Commit**

```bash
git add tests/cli.test.ts
git commit -m "test: add CLI unit tests for loadClaudeServers"
```

---

### Task 10: Integration Test

**Files:**
- Create: `tests/integration.test.ts`

- [ ] **Step 1: Write integration test**

`tests/integration.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { readClaudeGlobal } from "../src/readers/claude.js";
import { writeCodexConfig, serializeForCodex } from "../src/writers/codex.js";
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
```

- [ ] **Step 2: Run the integration test**

Run: `npx vitest run tests/integration.test.ts`
Expected: PASS

- [ ] **Step 3: Run all tests**

Run: `npx vitest run`
Expected: All tests PASS

- [ ] **Step 4: Commit**

```bash
git add tests/integration.test.ts
git commit -m "test: add end-to-end integration test"
```

---

### Task 11: Final Build + Link

- [ ] **Step 1: Build the project**

Run: `npm run build`
Expected: `dist/` created with compiled JS

- [ ] **Step 2: Link globally for testing**

Run: `npm link`
Expected: `mcp-sync` command available globally

- [ ] **Step 3: Test the real sync**

Run: `mcp-sync status`
Run: `mcp-sync diff`
Run: `mcp-sync claude-to-codex --dry-run`

Verify output matches expected servers from your actual configs.

- [ ] **Step 4: Final commit**

```bash
git add -A
git commit -m "chore: final build and polish"
```
