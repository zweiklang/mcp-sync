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
