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
