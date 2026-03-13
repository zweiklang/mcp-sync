# mcp-sync

Bidirectional sync for MCP (Model Context Protocol) server configurations between **Claude Code** and **Codex CLI**.

If you use both Claude Code and Codex CLI, you've probably configured the same MCP servers twice. `mcp-sync` reads from one tool's config and writes to the other, so you only have to set things up once.

## Features

- **Bidirectional** - sync Claude Code -> Codex CLI or Codex CLI -> Claude Code
- **Non-destructive** - creates `.bak` backups before every write, preserves all existing settings
- **Transport-aware** - handles both stdio and HTTP-based MCP servers (including auth headers)
- **Multi-source Claude loading** - reads from `~/.claude.json`, `~/.claude/.mcp.json`, and optional project-level `.mcp.json`
- **Conflict detection** - flags servers that exist on both sides with different configs
- **Dry-run mode** - preview changes before writing anything

## Installation

```bash
# Clone and install
git clone https://github.com/your-username/mcp-sync.git
cd mcp-sync
npm install
npm run build

# Link globally so `mcp-sync` is available everywhere
npm link
```

Requires **Node.js >= 22**.

## Quick Start

```bash
# See what's configured on both sides
mcp-sync status

# Preview what would be synced from Claude to Codex
mcp-sync claude-to-codex --dry-run

# Sync Claude servers to Codex
mcp-sync claude-to-codex

# Sync Codex servers to Claude
mcp-sync codex-to-claude

# Show a detailed diff
mcp-sync diff
```

## Commands

### `mcp-sync claude-to-codex`

Syncs MCP servers from Claude Code into Codex CLI's `config.toml`.

| Flag | Description |
|------|-------------|
| `--dry-run` | Show what would change without writing |
| `--force` | Overwrite conflicting servers with Claude's version |
| `--project-mcp <path>` | Include a project-level `.mcp.json` |

### `mcp-sync codex-to-claude`

Syncs MCP servers from Codex CLI into Claude Code's `.claude.json`.

| Flag | Description |
|------|-------------|
| `--dry-run` | Show what would change without writing |
| `--force` | Overwrite conflicting servers with Codex's version |

### `mcp-sync diff`

Shows a bidirectional diff between Claude and Codex MCP configs.

| Flag | Description |
|------|-------------|
| `--project-mcp <path>` | Include a project-level `.mcp.json` |

### `mcp-sync status`

Lists all MCP servers configured on both platforms, with transport type and connection details.

| Flag | Description |
|------|-------------|
| `--project-mcp <path>` | Include a project-level `.mcp.json` |

### Global Options

| Flag | Description |
|------|-------------|
| `--claude-config <path>` | Override path to `claude.json` (default: `~/.claude.json`) |
| `--codex-config <path>` | Override path to Codex `config.toml` (default: `~/.codex/config.toml`) |

## Config File Locations

### Claude Code

| File | Scope | Description |
|------|-------|-------------|
| `~/.claude.json` | Global | Main Claude config, `mcpServers` key |
| `~/.claude/.mcp.json` | User | User-level MCP config, `mcpServers` key |
| `.mcp.json` (project root) | Project | Project-level MCP config (pass via `--project-mcp`) |

When multiple sources define the same server name, later scopes win: global < user < project.

### Codex CLI

| File | Scope | Description |
|------|-------|-------------|
| `~/.codex/config.toml` | Global | Codex config, `[mcp_servers.*]` TOML sections |

## How It Works

1. **Read** - Loads MCP server configs from the source platform into a normalized intermediate format
2. **Diff** - Compares source servers against the target to find additions, matches, and conflicts
3. **Write** - Merges new servers into the target config, preserving all existing settings

### Format Conversion

Claude uses JSON. Codex uses TOML. The tool handles the translation:

**Claude (JSON)**
```json
{
  "mcpServers": {
    "context7": {
      "command": "npx",
      "args": ["-y", "@upstash/context7-mcp"]
    }
  }
}
```

**Codex (TOML)**
```toml
[mcp_servers.context7]
command = "npx"
args = ["-y", "@upstash/context7-mcp"]
```

HTTP servers with auth headers are also handled:

**Claude (JSON)**
```json
{
  "mcpServers": {
    "my-api": {
      "type": "http",
      "url": "https://api.example.com/mcp",
      "headers": {
        "Authorization": "Bearer sk-..."
      }
    }
  }
}
```

**Codex (TOML)**
```toml
[mcp_servers.my-api]
url = "https://api.example.com/mcp"

[mcp_servers.my-api.http_headers]
Authorization = "Bearer sk-..."
```

## Safety

- **Backups** - A `.bak` copy is created before every write (`config.toml.bak`, `.claude.json.bak`)
- **Non-destructive merges** - Existing config keys (model settings, project trust levels, etc.) are preserved
- **Conflict awareness** - Servers that exist on both sides with different configs are flagged, not silently overwritten (unless `--force`)

## Development

```bash
# Run in development (no build step)
npx tsx src/index.ts status

# Build
npm run build

# Run tests
npm test

# Watch mode
npm run test:watch
```

### Project Structure

```
src/
  index.ts          CLI entry point (commander)
  types.ts          Shared types and interfaces
  loader.ts         Multi-source Claude config loader
  diff.ts           Diff engine (added/skipped/conflicts)
  utils.ts          Paths, backups, helpers
  readers/
    claude.ts       Read .claude.json and .mcp.json
    codex.ts        Read Codex config.toml (TOML parser)
  writers/
    claude.ts       Write to .claude.json (JSON)
    codex.ts        Write to config.toml (TOML)
tests/
  readers/          Unit tests for readers
  writers/          Unit tests for writers
  diff.test.ts      Diff engine tests
  cli.test.ts       CLI integration tests
  integration.test.ts
  fixtures/         Sample config files for tests
bin/
  mcp-sync.js       CLI shim
```

### Dependencies

| Package | Purpose |
|---------|---------|
| [commander](https://www.npmjs.com/package/commander) | CLI framework |
| [smol-toml](https://www.npmjs.com/package/smol-toml) | TOML parsing and serialization |
| [chalk](https://www.npmjs.com/package/chalk) | Terminal colors |

## License

MIT
