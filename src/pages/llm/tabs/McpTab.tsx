import { useState, useMemo, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNavigate } from "react-router-dom";
import {
  Puzzle,
  Plus,
  X,
  Play,
  Pause,
  Trash2,
  ChevronDown,
  ChevronRight,
  Settings,
  Wrench,
  Server,
  RefreshCw,
  Code2,
  Copy,
  Check,
  Search,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Bot,
  SlidersHorizontal,
} from "lucide-react";
import { useMCPServers, type MCPServerConfig } from "@/hooks/useMCPServers";

interface McpSummary {
  name: string;
  connected: boolean;
  capabilities?: string[];
  description?: string;
  active?: boolean;
}

interface McpTool {
  name: string;
  description?: string;
  server?: string;
}

const SERVER_TYPES = [
  { value: "stdio" as const, label: "Standard I/O", description: "Local CLI subprocess via stdin/stdout" },
  { value: "http" as const, label: "Streamable HTTP", description: "Remote or local HTTP endpoint" },
  { value: "sse" as const, label: "SSE", description: "Server-Sent Events stream" },
];

const OFFICIAL_SERVERS: { key: string; category: string; config: MCPServerConfig }[] = [
  {
    key: "filesystem",
    category: "Data & Slides",
    config: {
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-filesystem", "/path/to/slides"],
      env: {},
      type: "stdio",
      active: false,
      official: true,
      capabilities: ["read", "write", "list"],
      description: "Inspect pathology datasets, CSV metrics, and local project folders",
    },
  },
  {
    key: "sqlite",
    category: "Data & Slides",
    config: {
      command: "uvx",
      args: ["mcp-server-sqlite", "--db-path", "/path/to/tissueai.db"],
      env: {},
      type: "stdio",
      official: true,
      capabilities: ["sql", "analytics", "query"],
      description: "Query local SQLite cell detection & morphometry databases",
    },
  },
  {
    key: "postgres",
    category: "Data & Slides",
    config: {
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-postgres"],
      env: { POSTGRES_CONNECTION_STRING: "" },
      type: "stdio",
      official: true,
      capabilities: ["database", "sql", "postgres"],
      description: "Query clinical/research PostgreSQL biobank tables",
    },
  },
  {
    key: "brave-search",
    category: "Research & Web",
    config: {
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-brave-search"],
      env: { BRAVE_API_KEY: "" },
      type: "stdio",
      official: true,
      capabilities: ["search", "literature", "web"],
      description: "Search biomedical literature & references via Brave Search API",
    },
  },
  {
    key: "fetch",
    category: "Research & Web",
    config: {
      command: "uvx",
      args: ["mcp-server-fetch"],
      env: {},
      type: "stdio",
      official: true,
      capabilities: ["fetch", "markdown", "web"],
      description: "Fetch web documentation & PubMed articles in Markdown",
    },
  },
  {
    key: "github",
    category: "Developer & Ops",
    config: {
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-github"],
      env: { GITHUB_PERSONAL_ACCESS_TOKEN: "" },
      type: "stdio",
      official: true,
      capabilities: ["github", "repos", "issues"],
      description: "Interact with GitHub repositories, issues, and workflows",
    },
  },
  {
    key: "puppeteer",
    category: "Developer & Ops",
    config: {
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-puppeteer"],
      env: {},
      type: "stdio",
      official: true,
      capabilities: ["browser", "screenshots", "automation"],
      description: "Headless Chromium automation and report capture",
    },
  },
];

function ServerCard({
  name,
  config,
  summary,
  onToggle,
  onEdit,
  onDelete,
}: {
  name: string;
  config: MCPServerConfig;
  summary?: McpSummary;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const envEntries = Object.entries(config.env || {});
  const missingEnvCount = envEntries.filter(([, v]) => !String(v || "").trim()).length;
  const connected = summary?.connected ?? false;
  const transport = (config.type || "stdio").toUpperCase();

  return (
    <div
      className="p-4 rounded-xl transition-all flex flex-col gap-2.5"
      style={{
        background: config.active ? "rgba(50, 213, 232, 0.06)" : "var(--bg-2)",
        border: `1px solid ${config.active ? "rgba(50, 213, 232, 0.28)" : "var(--border-1)"}`,
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            style={{
              background: connected
                ? "rgba(34, 197, 94, 0.14)"
                : config.active
                  ? "rgba(50, 213, 232, 0.14)"
                  : "var(--bg-3)",
              color: connected ? "#4ade80" : config.active ? "var(--primary)" : "var(--text-4)",
            }}
          >
            {config.type === "sse" || config.type === "http" ? (
              <Server size={17} />
            ) : (
              <Wrench size={17} />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-sm font-semibold truncate" style={{ color: "var(--text-1)" }}>
                {name}
              </p>
              {config.official && (
                <span
                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                  style={{ background: "rgba(50, 213, 232, 0.14)", color: "var(--primary)" }}
                >
                  Preset
                </span>
              )}
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                  connected
                    ? "bg-green-500/15 text-green-400"
                    : config.active
                      ? "bg-cyan-500/15 text-cyan-300"
                      : "bg-white/5 text-[var(--text-4)]"
                }`}
              >
                {connected ? "Connected" : config.active ? "Active" : "Inactive"}
              </span>
              {missingEnvCount > 0 && (
                <span
                  className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300"
                  title="Some required environment variables are empty"
                >
                  Needs Env ({missingEnvCount})
                </span>
              )}
            </div>

            {config.description && (
              <p className="text-xs mt-0.5 line-clamp-1" style={{ color: "var(--text-4)" }}>
                {config.description}
              </p>
            )}

            <div className="flex items-center gap-2 mt-1.5 flex-wrap">
              <span
                className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded"
                style={{ background: "var(--bg-3)", color: "var(--text-3)" }}
              >
                {transport}
              </span>
              <span
                className="text-[11px] font-mono truncate max-w-[340px]"
                style={{ color: "var(--text-4)" }}
                title={
                  config.type && config.type !== "stdio"
                    ? config.url
                    : `${config.command} ${(config.args || []).join(" ")}`
                }
              >
                {config.type && config.type !== "stdio"
                  ? config.url || "No endpoint URL set"
                  : `${config.command} ${(config.args || []).slice(0, 3).join(" ")}`}
              </span>
            </div>

            {config.capabilities && config.capabilities.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2">
                {config.capabilities.map((cap) => (
                  <span
                    key={cap}
                    className="text-[10px] px-1.5 py-0.5 rounded"
                    style={{ background: "var(--bg-3)", color: "var(--text-3)" }}
                  >
                    {cap}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggle}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors"
            style={{
              background: config.active ? "rgba(34, 197, 94, 0.14)" : "var(--bg-3)",
              color: config.active ? "#4ade80" : "var(--text-2)",
            }}
            title={config.active ? "Disable MCP server" : "Enable MCP server"}
          >
            {config.active ? <Pause size={11} /> : <Play size={11} />}
            {config.active ? "Stop" : "Enable"}
          </button>
          <button
            type="button"
            onClick={onEdit}
            className="p-1.5 rounded-lg hover:bg-white/10 text-[var(--text-3)] hover:text-[var(--text-1)]"
            style={{ background: "var(--bg-3)" }}
            title="Configure Server"
          >
            <SlidersHorizontal size={13} />
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="p-1.5 rounded-lg hover:bg-red-500/15 text-[var(--text-4)] hover:text-red-400"
            title="Delete Server"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}

function EditServerModal({
  serverKey,
  config,
  isNew,
  existingKeys,
  onSave,
  onClose,
}: {
  serverKey: string;
  config: MCPServerConfig;
  isNew: boolean;
  existingKeys: string[];
  onSave: (key: string, config: MCPServerConfig) => void;
  onClose: () => void;
}) {
  const [key, setKey] = useState(serverKey);
  const [command, setCommand] = useState(config.command || "");
  const [argsStr, setArgsStr] = useState((config.args || []).join("\n"));
  const [envStr, setEnvStr] = useState(
    Object.entries(config.env || {})
      .map(([k, v]) => `${k}=${v}`)
      .join("\n")
  );
  const [type, setType] = useState<"stdio" | "http" | "sse">(config.type || "stdio");
  const [url, setUrl] = useState(config.url || "");
  const [description, setDescription] = useState(config.description || "");
  const [capabilities, setCapabilities] = useState((config.capabilities || []).join(", "));
  const [formError, setFormError] = useState<string | null>(null);

  const handleSave = () => {
    const cleanKey = key.trim();
    if (!cleanKey) {
      setFormError("Server name is required.");
      return;
    }
    if (isNew && existingKeys.includes(cleanKey)) {
      setFormError(`A server named "${cleanKey}" already exists.`);
      return;
    }
    if (type === "stdio" && !command.trim()) {
      setFormError("Command is required for stdio transport (e.g. npx, uvx, python).");
      return;
    }
    if (type !== "stdio" && !url.trim()) {
      setFormError("Endpoint URL is required for HTTP/SSE transport.");
      return;
    }

    const args = argsStr
      .split("\n")
      .map((a) => a.trim())
      .filter(Boolean);
    const env: Record<string, string> = {};
    envStr
      .split("\n")
      .filter((l) => l.trim())
      .forEach((line) => {
        const eq = line.indexOf("=");
        if (eq > 0) {
          const k = line.slice(0, eq).trim();
          const v = line.slice(eq + 1).trim();
          if (k) env[k] = v;
        }
      });

    const caps = capabilities
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);

    onSave(cleanKey, {
      ...config,
      command: type === "stdio" ? command.trim() : "",
      args: type === "stdio" ? args : [],
      env,
      type,
      url: type !== "stdio" ? url.trim() : undefined,
      description: description.trim() || undefined,
      capabilities: caps.length > 0 ? caps : undefined,
      active: config.active ?? true,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0, 0, 0, 0.65)", backdropFilter: "blur(6px)" }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto"
        style={{
          background: "var(--surface-elevated, #151F30)",
          border: "1px solid var(--border-2)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold" style={{ color: "var(--text-1)" }}>
            {isNew ? "Add MCP Server" : `Configure "${serverKey}"`}
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-[var(--text-4)]"
          >
            <X size={16} />
          </button>
        </div>

        {formError && (
          <div className="px-3 py-2 rounded-lg bg-red-500/15 border border-red-500/30 text-xs text-red-300 flex items-center gap-2">
            <AlertCircle size={13} className="shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-[11px] font-medium block" style={{ color: "var(--text-3)" }}>
            Server Name
          </label>
          <input
            type="text"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            disabled={!isNew}
            className="glass-input w-full text-xs"
            placeholder="my-pathology-mcp"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-medium block" style={{ color: "var(--text-3)" }}>
            Transport Protocol
          </label>
          <div className="grid grid-cols-3 gap-2">
            {SERVER_TYPES.map((st) => {
              const active = type === st.value;
              return (
                <button
                  key={st.value}
                  type="button"
                  onClick={() => setType(st.value)}
                  className="p-2 rounded-lg text-center transition-all text-[11px] font-semibold"
                  style={{
                    background: active ? "rgba(50, 213, 232, 0.14)" : "var(--bg-2)",
                    border: `1px solid ${active ? "rgba(50, 213, 232, 0.4)" : "var(--border-1)"}`,
                    color: active ? "var(--primary)" : "var(--text-3)",
                  }}
                  title={st.description}
                >
                  {st.label}
                </button>
              );
            })}
          </div>
        </div>

        {type !== "stdio" ? (
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium block" style={{ color: "var(--text-3)" }}>
              Endpoint URL
            </label>
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="glass-input w-full text-xs font-mono"
              placeholder="http://localhost:3000/mcp"
            />
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <label className="text-[11px] font-medium block" style={{ color: "var(--text-3)" }}>
                Command
              </label>
              <input
                type="text"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                className="glass-input w-full text-xs font-mono"
                placeholder="npx"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[11px] font-medium block" style={{ color: "var(--text-3)" }}>
                Arguments (one per line)
              </label>
              <textarea
                value={argsStr}
                onChange={(e) => setArgsStr(e.target.value)}
                className="glass-input w-full min-h-[68px] resize-y font-mono text-xs"
                placeholder={"-y\n@modelcontextprotocol/server-filesystem\nD:/Slides"}
              />
            </div>
          </>
        )}

        <div className="space-y-1.5">
          <label className="text-[11px] font-medium block" style={{ color: "var(--text-3)" }}>
            Environment Variables (KEY=value, one per line)
          </label>
          <textarea
            value={envStr}
            onChange={(e) => setEnvStr(e.target.value)}
            className="glass-input w-full min-h-[60px] resize-y font-mono text-xs"
            placeholder={"BRAVE_API_KEY=...\nDB_PATH=..."}
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-medium block" style={{ color: "var(--text-3)" }}>
            Description
          </label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="glass-input w-full text-xs"
            placeholder="What tools or data does this MCP provide?"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-medium block" style={{ color: "var(--text-3)" }}>
            Capabilities Tags (comma-separated)
          </label>
          <input
            type="text"
            value={capabilities}
            onChange={(e) => setCapabilities(e.target.value)}
            className="glass-input w-full text-xs"
            placeholder="search, filesystem, sql"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-glass !text-xs">
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-1.5 rounded-lg text-xs font-semibold"
            style={{
              background: "var(--primary)",
              color: "var(--primary-foreground, #080D18)",
            }}
          >
            {isNew ? "Add Server" : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

interface McpTabProps {
  onActiveCountChange?: (count: number) => void;
}

export default function McpTab({ onActiveCountChange }: McpTabProps) {
  const navigate = useNavigate();
  const {
    mcpServers,
    settings,
    addServer,
    editServer,
    deleteServer,
    setServers,
    updateSettings,
    syncServersAndRestart,
  } = useMCPServers();

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [showPresets, setShowPresets] = useState(false);
  const [showJsonModal, setShowJsonModal] = useState(false);
  const [jsonInput, setJsonInput] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [summaries, setSummaries] = useState<Record<string, McpSummary>>({});
  const [tools, setTools] = useState<McpTool[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const serverEntries = useMemo(() => Object.entries(mcpServers), [mcpServers]);
  const activeCount = useMemo(
    () => serverEntries.filter(([, c]) => c.active).length,
    [serverEntries]
  );

  useEffect(() => {
    onActiveCountChange?.(activeCount);
  }, [activeCount, onActiveCountChange]);

  const refreshRuntimeStatus = useCallback(async () => {
    try {
      const [sumList, toolList] = await Promise.all([
        invoke<McpSummary[]>("mcp_get_server_summaries").catch(() => []),
        invoke<McpTool[]>("mcp_get_tools").catch(() => []),
      ]);
      const nextMap: Record<string, McpSummary> = {};
      for (const s of sumList) {
        if (s?.name) nextMap[s.name] = s;
      }
      setSummaries(nextMap);
      setTools(toolList);
    } catch {
      /* browser preview fallback */
    }
  }, []);

  useEffect(() => {
    refreshRuntimeStatus();
  }, [refreshRuntimeStatus]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return serverEntries.filter(([name, cfg]) => {
      if (statusFilter === "active" && !cfg.active) return false;
      if (statusFilter === "inactive" && cfg.active) return false;
      if (!q) return true;
      return (
        name.toLowerCase().includes(q) ||
        (cfg.description || "").toLowerCase().includes(q) ||
        (cfg.command || "").toLowerCase().includes(q) ||
        (cfg.capabilities || []).some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [serverEntries, searchQuery, statusFilter]);

  const editingConfig = editingKey
    ? editingKey === "__new__"
      ? {
          command: "",
          args: [],
          env: {},
          type: "stdio" as const,
          active: true,
        }
      : mcpServers[editingKey]
    : null;

  const runSyncAndRefresh = async (notice?: string) => {
    setSyncing(true);
    setFeedback(null);
    try {
      await syncServersAndRestart();
      await refreshRuntimeStatus();
      if (notice) {
        setFeedback({ type: "ok", text: notice });
      }
    } catch (e) {
      setFeedback({ type: "error", text: String(e) });
    } finally {
      setSyncing(false);
    }
  };

  const handleSave = (key: string, config: MCPServerConfig) => {
    if (editingKey === "__new__") {
      addServer(key, config);
    } else {
      editServer(key, config);
    }
    setEditingKey(null);
    runSyncAndRefresh(`Saved MCP server "${key}" and synced configuration.`);
  };

  const handleConfirmDelete = (key: string) => {
    deleteServer(key);
    setConfirmDeleteKey(null);
    runSyncAndRefresh(`Removed MCP server "${key}".`);
  };

  const handleToggle = (key: string) => {
    const config = mcpServers[key];
    if (!config) return;
    const nextActive = !config.active;
    editServer(key, { ...config, active: nextActive });
    runSyncAndRefresh(
      nextActive ? `Enabled "${key}" and restarted MCP runtime.` : `Paused "${key}".`
    );
  };

  const handleAddOfficial = (officialKey: string) => {
    const official = OFFICIAL_SERVERS.find((o) => o.key === officialKey);
    if (!official || mcpServers[official.key]) return;
    addServer(official.key, { ...official.config, active: false });
    setShowPresets(false);
    setEditingKey(official.key);
  };

  const openJsonEditor = () => {
    setJsonError(null);
    setJsonInput(JSON.stringify({ mcpServers }, null, 2));
    setShowJsonModal(true);
  };

  const handleImportJson = () => {
    try {
      const parsed = JSON.parse(jsonInput) as
        | { mcpServers?: Record<string, MCPServerConfig> }
        | Record<string, MCPServerConfig>;
      const serversObj =
        parsed && typeof parsed === "object" && "mcpServers" in parsed && parsed.mcpServers
          ? parsed.mcpServers
          : (parsed as Record<string, MCPServerConfig>);

      if (!serversObj || typeof serversObj !== "object" || Array.isArray(serversObj)) {
        throw new Error('Expected JSON object with `"mcpServers": { ... }` or map of servers.');
      }

      const imported: Record<string, MCPServerConfig> = {};
      for (const [k, raw] of Object.entries(serversObj)) {
        if (!raw || typeof raw !== "object") continue;
        imported[k] = {
          command: raw.command || "",
          args: Array.isArray(raw.args) ? raw.args.map(String) : [],
          env: raw.env && typeof raw.env === "object" ? raw.env : {},
          type: raw.type || (raw.url ? "http" : "stdio"),
          url: raw.url,
          active: raw.active ?? true,
          description: raw.description,
          capabilities: raw.capabilities,
        };
      }
      setServers(imported);
      setShowJsonModal(false);
      runSyncAndRefresh(`Imported ${Object.keys(imported).length} MCP server(s) from JSON.`);
    } catch (e) {
      setJsonError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="space-y-4 max-w-5xl">
      {/* Top Status & Quick Action Bar */}
      <div className="glass-card-static p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{ background: "rgba(50, 213, 232, 0.12)", color: "var(--primary)" }}
            >
              <Puzzle size={17} />
            </div>
            <div>
              <p className="text-sm font-semibold" style={{ color: "var(--text-1)" }}>
                Model Context Protocol (MCP)
              </p>
              <p className="text-xs" style={{ color: "var(--text-4)" }}>
                {serverEntries.length} configured • {activeCount} active • {tools.length} discovered tools
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => runSyncAndRefresh("MCP configuration synced with backend.")}
            disabled={syncing}
            className="btn-glass !text-xs"
            title="Sync config & restart active MCP servers"
          >
            <RefreshCw size={13} className={syncing ? "animate-spin" : ""} />
            Sync & Restart
          </button>
          <button type="button" onClick={openJsonEditor} className="btn-glass !text-xs">
            <Code2 size={13} /> JSON Import/Export
          </button>
          <button
            type="button"
            onClick={() => setShowPresets(!showPresets)}
            className="btn-glass !text-xs"
          >
            <Server size={13} /> Presets
          </button>
          <button
            type="button"
            onClick={() => setEditingKey("__new__")}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90"
            style={{
              background: "var(--primary)",
              color: "var(--primary-foreground, #080D18)",
            }}
          >
            <Plus size={14} /> Add Server
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className="px-4 py-2.5 rounded-xl flex items-center justify-between gap-3 text-xs"
          style={{
            background:
              feedback.type === "ok" ? "rgba(34, 197, 94, 0.1)" : "rgba(239, 68, 68, 0.1)",
            border: `1px solid ${
              feedback.type === "ok" ? "rgba(34, 197, 94, 0.25)" : "rgba(239, 68, 68, 0.25)"
            }`,
            color: feedback.type === "ok" ? "#4ade80" : "#fca5a5",
          }}
        >
          <span className="flex items-center gap-2">
            {feedback.type === "ok" ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
            {feedback.text}
          </span>
          <button
            type="button"
            onClick={() => navigate("/agent-workspace")}
            className="inline-flex items-center gap-1 font-semibold hover:underline shrink-0"
          >
            <Bot size={12} /> Open AI Chat →
          </button>
        </div>
      )}

      {/* Official & Research Presets */}
      {showPresets && (
        <div className="glass-card-static p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold" style={{ color: "var(--text-1)" }}>
                Official & Research MCP Presets
              </p>
              <p className="text-xs" style={{ color: "var(--text-4)" }}>
                Click any template to pre-fill command, arguments, and required environment variables
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPresets(false)}
              className="p-1 rounded-lg hover:bg-white/10 text-[var(--text-4)]"
            >
              <X size={14} />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {OFFICIAL_SERVERS.map((official) => {
              const exists = !!mcpServers[official.key];
              return (
                <button
                  key={official.key}
                  type="button"
                  onClick={() => handleAddOfficial(official.key)}
                  disabled={exists}
                  className="p-3.5 rounded-xl text-left transition-all"
                  style={{
                    background: "var(--bg-2)",
                    border: "1px solid var(--border-1)",
                    opacity: exists ? 0.5 : 1,
                  }}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs font-semibold" style={{ color: "var(--text-1)" }}>
                      {official.key}
                    </span>
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded"
                      style={{ background: "var(--bg-3)", color: "var(--text-4)" }}
                    >
                      {official.category}
                    </span>
                  </div>
                  <p className="text-[11px] line-clamp-2" style={{ color: "var(--text-4)" }}>
                    {official.config.description}
                  </p>
                  {exists && (
                    <span className="text-[10px] text-green-400 mt-1.5 inline-block font-medium">
                      ✓ Added
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Filter & Search Bar */}
      {serverEntries.length > 0 && (
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-4)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search MCP servers, capabilities, or commands…"
              className="glass-input w-full !pl-9 text-xs"
            />
          </div>
          <div
            className="flex items-center p-0.5 rounded-lg"
            style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)" }}
          >
            {(["all", "active", "inactive"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setStatusFilter(mode)}
                className="px-2.5 py-1 rounded-md text-[11px] font-semibold capitalize"
                style={{
                  background: statusFilter === mode ? "var(--primary)" : "transparent",
                  color:
                    statusFilter === mode ? "var(--primary-foreground, #080D18)" : "var(--text-4)",
                }}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Server List */}
      {serverEntries.length === 0 ? (
        <div className="glass-card-static p-10 text-center">
          <Puzzle size={34} className="mx-auto mb-3 text-hint" />
          <p className="text-sm font-medium" style={{ color: "var(--text-2)" }}>
            No MCP servers configured yet
          </p>
          <p className="text-xs mt-1 mb-5 max-w-md mx-auto" style={{ color: "var(--text-4)" }}>
            Connect Agent & AI Chat to local filesystems, histology SQLite/PostgreSQL databases, web search, or custom MCP instrumentation.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button type="button" onClick={() => setShowPresets(true)} className="btn-glass !text-xs">
              Browse Official Presets
            </button>
            <button type="button" onClick={openJsonEditor} className="btn-glass !text-xs">
              <Code2 size={13} /> Paste mcpServers JSON
            </button>
            <button
              type="button"
              onClick={() => setEditingKey("__new__")}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold"
              style={{
                background: "var(--primary)",
                color: "var(--primary-foreground, #080D18)",
              }}
            >
              <Plus size={14} /> Add Custom Server
            </button>
          </div>
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="glass-card-static p-8 text-center text-xs" style={{ color: "var(--text-4)" }}>
          No MCP servers match your current search or filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filteredEntries.map(([key, config]) => (
            <ServerCard
              key={key}
              name={key}
              config={config}
              summary={summaries[key]}
              onToggle={() => handleToggle(key)}
              onEdit={() => setEditingKey(key)}
              onDelete={() => setConfirmDeleteKey(key)}
            />
          ))}
        </div>
      )}

      {/* Discovered Tools Preview (when runtime exposes tools) */}
      {tools.length > 0 && (
        <div className="glass-card-static p-4 space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-3)" }}>
            Registered MCP Tools ({tools.length})
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {tools.map((tool, i) => (
              <div
                key={`${tool.name}-${i}`}
                className="p-2.5 rounded-lg"
                style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)" }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-semibold text-[var(--primary)] truncate">
                    {tool.name}
                  </span>
                  {tool.server && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-[var(--text-4)]">
                      {tool.server}
                    </span>
                  )}
                </div>
                {tool.description && (
                  <p className="text-[11px] mt-1 line-clamp-2" style={{ color: "var(--text-4)" }}>
                    {tool.description}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Advanced Runtime Settings */}
      <div className="glass-card-static p-4">
        <button
          type="button"
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="flex items-center justify-between w-full text-left"
        >
          <span className="flex items-center gap-2 text-xs font-semibold" style={{ color: "var(--text-2)" }}>
            {showAdvanced ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <Settings size={14} className="text-[var(--text-4)]" />
            Advanced MCP Runtime & Routing Settings
          </span>
          <span className="text-[11px] font-mono" style={{ color: "var(--text-4)" }}>
            Timeout: {settings.toolCallTimeoutSeconds}s
          </span>
        </button>

        {showAdvanced && (
          <div className="mt-4 pt-4 space-y-4" style={{ borderTop: "1px solid var(--border-1)" }}>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-medium" style={{ color: "var(--text-1)" }}>
                  Smart Tool Routing
                </p>
                <p className="text-[11px]" style={{ color: "var(--text-4)" }}>
                  Automatically select relevant MCP tools based on chat query intent
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  updateSettings({
                    enableSmartToolRouting: !settings.enableSmartToolRouting,
                  })
                }
                className={`w-10 h-5 rounded-full transition-colors ${
                  settings.enableSmartToolRouting ? "bg-primary" : "bg-[var(--bg-3)]"
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white transition-transform ${
                    settings.enableSmartToolRouting ? "translate-x-5" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium block" style={{ color: "var(--text-3)" }}>
                  Tool Timeout (sec)
                </label>
                <input
                  type="number"
                  value={settings.toolCallTimeoutSeconds}
                  onChange={(e) =>
                    updateSettings({ toolCallTimeoutSeconds: Number(e.target.value) })
                  }
                  className="glass-input w-full text-xs"
                  min={5}
                  max={300}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium block" style={{ color: "var(--text-3)" }}>
                  Base Restart Delay (ms)
                </label>
                <input
                  type="number"
                  value={settings.baseRestartDelayMs}
                  onChange={(e) =>
                    updateSettings({ baseRestartDelayMs: Number(e.target.value) })
                  }
                  className="glass-input w-full text-xs"
                  min={100}
                  max={10000}
                  step={100}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium block" style={{ color: "var(--text-3)" }}>
                  Max Restart Delay (ms)
                </label>
                <input
                  type="number"
                  value={settings.maxRestartDelayMs}
                  onChange={(e) =>
                    updateSettings({ maxRestartDelayMs: Number(e.target.value) })
                  }
                  className="glass-input w-full text-xs"
                  min={1000}
                  max={120000}
                  step={1000}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium block" style={{ color: "var(--text-3)" }}>
                  Backoff Multiplier
                </label>
                <input
                  type="number"
                  value={settings.backoffMultiplier}
                  onChange={(e) =>
                    updateSettings({ backoffMultiplier: Number(e.target.value) })
                  }
                  className="glass-input w-full text-xs"
                  min={1}
                  max={10}
                  step={0.5}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Add/Edit Server Modal */}
      {editingKey && editingConfig && (
        <EditServerModal
          serverKey={editingKey === "__new__" ? "" : editingKey}
          config={editingConfig}
          isNew={editingKey === "__new__"}
          existingKeys={Object.keys(mcpServers)}
          onSave={handleSave}
          onClose={() => setEditingKey(null)}
        />
      )}

      {/* Safe Delete Confirmation Modal */}
      {confirmDeleteKey && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(0, 0, 0, 0.65)", backdropFilter: "blur(6px)" }}
          onClick={() => setConfirmDeleteKey(null)}
        >
          <div
            className="max-w-md w-full rounded-2xl p-5 space-y-4"
            style={{
              background: "var(--surface-elevated, #151F30)",
              border: "1px solid var(--border-2)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-red-500/15 text-red-400 shrink-0">
                <AlertTriangle size={18} />
              </div>
              <div>
                <h3 className="text-sm font-bold" style={{ color: "var(--text-1)" }}>
                  Delete MCP Server?
                </h3>
                <p className="text-xs mt-1" style={{ color: "var(--text-3)" }}>
                  Remove <strong className="font-mono">{confirmDeleteKey}</strong> from your MCP configuration and restart active runners.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn-glass !text-xs"
                onClick={() => setConfirmDeleteKey(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-red-500 text-white hover:bg-red-600"
                onClick={() => handleConfirmDelete(confirmDeleteKey)}
              >
                Delete Server
              </button>
            </div>
          </div>
        </div>
      )}

      {/* JSON Import/Export Modal */}
      {showJsonModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(0, 0, 0, 0.65)", backdropFilter: "blur(6px)" }}
          onClick={() => setShowJsonModal(false)}
        >
          <div
            className="max-w-xl w-full rounded-2xl p-5 space-y-4"
            style={{
              background: "var(--surface-elevated, #151F30)",
              border: "1px solid var(--border-2)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold" style={{ color: "var(--text-1)" }}>
                Import / Export `mcpServers` JSON
              </h3>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(jsonInput);
                    setCopiedJson(true);
                    setTimeout(() => setCopiedJson(false), 1800);
                  }}
                  className="btn-glass !text-[11px] !py-1"
                >
                  {copiedJson ? <Check size={12} className="text-green-400" /> : <Copy size={12} />}
                  Copy
                </button>
                <button
                  type="button"
                  onClick={() => setShowJsonModal(false)}
                  className="p-1 rounded-lg hover:bg-white/10 text-[var(--text-4)]"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            <p className="text-xs" style={{ color: "var(--text-4)" }}>
              Paste a standard Claude/Cursor <code className="font-mono">{`{ "mcpServers": { ... } }`}</code> snippet to add or update servers in bulk.
            </p>

            {jsonError && (
              <div className="px-3 py-2 rounded-lg bg-red-500/15 border border-red-500/30 text-xs text-red-300">
                {jsonError}
              </div>
            )}

            <textarea
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              className="glass-input w-full min-h-[220px] font-mono text-xs resize-y"
              spellCheck={false}
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn-glass !text-xs"
                onClick={() => setShowJsonModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImportJson}
                className="px-4 py-1.5 rounded-lg text-xs font-semibold"
                style={{
                  background: "var(--primary)",
                  color: "var(--primary-foreground, #080D18)",
                }}
              >
                Apply JSON Config
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
