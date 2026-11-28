import { useState, useMemo, useCallback, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNavigate } from "react-router-dom";
import { fetch as httpFetch } from "@tauri-apps/plugin-http";
import {
  BrainCircuit,
  Cloud,
  Plus,
  X,
  Zap,
  Eye,
  EyeOff,
  Copy,
  ExternalLink,
  Check,
  RefreshCw,
  PlugZap,
  Bot,
  Trash2,
  Loader2,
  AlertCircle,
  CheckCircle2,
  SlidersHorizontal,
  Play,
  Sparkles,
  KeyRound,
} from "lucide-react";
import { useModelProvider } from "@/hooks/useModelProvider";
import { ProvidersAvatar } from "@/containers/ProvidersAvatar";
import {
  predefinedProviders,
  providerHasRemoteApiKeys,
  getProviderTitle,
} from "@/constants/providers";
import {
  fetchTopRemoteModels,
  supportsRemoteCatalog,
  ensureAnthropicHeaders,
} from "@/lib/remoteModelCatalog";
import {
  resolveProviderApiKey,
  saveProviderKeyToKeyring,
  hasInvalidHeaderChars,
  isMaskedApiKey,
} from "@/lib/provider-api-keys";
import { getModelDisplayName } from "@/lib/utils";
import type { ServerStatus } from "../types";
import type { Model, ModelProvider, ProviderApiType, ProviderSetting } from "@/types";

const apiTypes = [
  { value: "openai" as const, label: "OpenAI-Compatible", color: "#22c55e" },
  { value: "anthropic" as const, label: "Anthropic", color: "#f59e0b" },
  { value: "ollama" as const, label: "Ollama", color: "#8b5cf6" },
];

type ErrorKind =
  | "missing_key"
  | "invalid_chars"
  | "auth_error"
  | "endpoint_error"
  | "rate_limit"
  | "local_offline"
  | "network_error";

type ConnectionCheckResult =
  | { state: "idle" }
  | { state: "testing" }
  | { state: "ok"; latencyMs: number; summary: string; modelCount?: number }
  | {
      state: "error";
      kind: ErrorKind;
      latencyMs?: number;
      summary: string;
      hint: string;
    };

interface RemoteTabProps {
  serverStatus?: ServerStatus;
  onSwitchTab?: (tab: "installed" | "browse" | "remote" | "local" | "pathology" | "mcp" | "settings") => void;
}

function inferBasicCapabilities(modelId: string): string[] {
  const lower = modelId.toLowerCase();
  const caps = ["completion"];
  if (
    lower.includes("vision") ||
    lower.includes("-vl") ||
    lower.includes("gpt-4o") ||
    lower.includes("gpt-4.1") ||
    lower.includes("gpt-5") ||
    lower.includes("gemini") ||
    lower.includes("claude-3") ||
    lower.includes("claude-sonnet-4") ||
    lower.includes("claude-opus-4") ||
    lower.includes("qwen2.5-vl") ||
    lower.includes("qwen3-vl") ||
    lower.includes("pixtral") ||
    lower.includes("llava")
  ) {
    caps.push("vision");
  }
  if (!lower.includes("embed") && !lower.includes("whisper")) {
    caps.push("tools");
  }
  return caps;
}

function buildProviderModelsUrl(provider: ModelProvider): string {
  const clean = (provider.base_url || "").trim().replace(/\/+$/, "");
  if (provider.provider === "llamacpp" && !clean.endsWith("/v1")) {
    return `${clean}/v1/models`;
  }
  return `${clean}/models`;
}

function translateConnectionError(
  provider: ModelProvider,
  err: unknown,
  status?: number
): { kind: ErrorKind; summary: string; hint: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (status === 401 || status === 403 || lower.includes("unauthorized") || lower.includes("invalid api key")) {
    return {
      kind: "auth_error",
      summary: `Authentication failed (HTTP ${status || 401})`,
      hint: "API key was rejected or expired. Update your key and re-test.",
    };
  }
  if (status === 404 || lower.includes("your-resource-name")) {
    return {
      kind: "endpoint_error",
      summary: status === 404 ? "Endpoint not found (HTTP 404)" : "Placeholder Base URL",
      hint: "Verify the provider Base URL ends with the right API version (e.g. /v1).",
    };
  }
  if (status === 429) {
    return {
      kind: "rate_limit",
      summary: "Rate limit or quota exceeded (HTTP 429)",
      hint: "Wait a moment or check your billing/quota dashboard.",
    };
  }
  if (lower.includes("non iso-8859-1") || lower.includes("invalid characters")) {
    return {
      kind: "invalid_chars",
      summary: "Key contains non-ASCII or masked characters",
      hint: "Re-paste a clean ASCII API key with no leading/trailing spaces.",
    };
  }
  if (provider.provider === "ollama") {
    return {
      kind: "local_offline",
      summary: "Ollama is not reachable on localhost",
      hint: "Start Ollama locally (`ollama serve`) or update Base URL.",
    };
  }
  if (provider.provider === "llamacpp") {
    return {
      kind: "local_offline",
      summary: "Local llama.cpp server is not listening",
      hint: "Start a local GGUF model from Local Models or Local Engine first.",
    };
  }
  return {
    kind: "network_error",
    summary: status ? `HTTP ${status}: Connection rejected` : "Cannot reach remote API server",
    hint: "Check Internet/VPN/proxy settings or verify the Base URL.",
  };
}

async function runProviderConnectionTest(provider: ModelProvider): Promise<{
  latencyMs: number;
  summary: string;
  modelCount?: number;
}> {
  const baseUrl = (provider.base_url || "").trim();
  if (!baseUrl) {
    throw Object.assign(new Error("Base URL is not configured"), {
      kind: "endpoint_error" as ErrorKind,
      hint: "Enter the provider Base URL in Configure.",
    });
  }
  if (baseUrl.includes("YOUR-RESOURCE-NAME")) {
    throw Object.assign(new Error("Azure endpoint URL still uses template placeholder"), {
      kind: "endpoint_error" as ErrorKind,
      hint: "Replace YOUR-RESOURCE-NAME with your real Azure OpenAI resource name.",
    });
  }

  const isLocal = provider.provider === "llamacpp" || provider.provider === "ollama";
  const resolvedKey = await resolveProviderApiKey(provider);

  if (!isLocal && !resolvedKey) {
    throw Object.assign(new Error("No API key found in OS Keyring"), {
      kind: "missing_key" as ErrorKind,
      hint: "Click Configure / Update Key and paste a valid API key.",
    });
  }

  if (resolvedKey && hasInvalidHeaderChars(resolvedKey)) {
    throw Object.assign(new Error("API key contains non-ASCII characters"), {
      kind: "invalid_chars" as ErrorKind,
      hint: "Remove hidden symbols/spaces and re-paste your API key.",
    });
  }

  const url = buildProviderModelsUrl(provider);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const isAnthropic =
    provider.api_type === "anthropic" || provider.provider.toLowerCase().includes("anthropic");

  if (resolvedKey) {
    if (isAnthropic) {
      headers["x-api-key"] = resolvedKey;
    } else {
      headers["Authorization"] = `Bearer ${resolvedKey}`;
    }
  }
  if (provider.custom_header) {
    for (const h of provider.custom_header) headers[h.header] = h.value;
  }
  ensureAnthropicHeaders(provider, headers);

  const t0 = performance.now();
  let res: Response;
  try {
    res = await httpFetch(url, { method: "GET", headers });
  } catch (err) {
    const translated = translateConnectionError(provider, err);
    throw Object.assign(new Error(translated.summary), {
      kind: translated.kind,
      hint: translated.hint,
    });
  }
  const latencyMs = Math.round(performance.now() - t0);

  if (!res.ok) {
    const translated = translateConnectionError(provider, res.statusText, res.status);
    throw Object.assign(new Error(translated.summary), {
      kind: translated.kind,
      hint: translated.hint,
      latencyMs,
    });
  }

  let modelCount: number | undefined;
  try {
    const json = (await res.json()) as { data?: unknown[]; models?: unknown[] };
    const list = Array.isArray(json.data)
      ? json.data
      : Array.isArray(json.models)
        ? json.models
        : null;
    if (list) modelCount = list.length;
  } catch {
    /* ok without JSON list */
  }

  const countSuffix = typeof modelCount === "number" ? ` • ${modelCount} models reachable` : "";
  return {
    latencyMs,
    modelCount,
    summary: `Connected • ${latencyMs}ms${countSuffix}`,
  };
}

function DynamicSetting({
  setting,
  value,
  onChange,
}: {
  setting: ProviderSetting;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const [showKey, setShowKey] = useState(false);
  const [copied, setCopied] = useState(false);

  const strValue = typeof value === "string" ? value : "";
  const isPassword = setting.controller_props?.type === "password";
  const masked = isPassword && isMaskedApiKey(strValue);

  const handleCopy = () => {
    if (strValue && !masked) {
      navigator.clipboard.writeText(strValue);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  if (setting.controller_type === "input") {
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-medium text-[var(--text-3)] block">
            {setting.title}
          </label>
          {masked && (
            <span
              className="text-[10px] px-1.5 py-0.5 rounded font-medium"
              style={{ background: "rgba(34, 197, 94, 0.12)", color: "#4ade80" }}
            >
              Stored securely in OS Keyring
            </span>
          )}
        </div>
        {setting.description && (
          <p className="text-[11px] text-[var(--text-4)] leading-relaxed">
            {setting.description}
          </p>
        )}
        <div className="relative">
          <input
            type={isPassword && !showKey ? "password" : "text"}
            value={masked ? "" : strValue}
            onChange={(e) => onChange(e.target.value)}
            placeholder={
              masked
                ? "•••••••••••••••• (stored in keyring — paste new key to replace)"
                : (setting.controller_props?.placeholder as string)
            }
            className="glass-input w-full text-[13px] pr-20"
          />
          {isPassword && !masked && strValue.length > 0 && (
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                className="p-1 rounded hover:bg-white/10 text-[var(--text-4)]"
                title={showKey ? "Hide" : "Show"}
              >
                {showKey ? <EyeOff size={12} /> : <Eye size={12} />}
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className="p-1 rounded hover:bg-white/10 text-[var(--text-4)]"
                title="Copy"
              >
                {copied ? <Check size={12} className="text-green-400" /> : <Copy size={12} />}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (setting.controller_type === "dropdown") {
    return (
      <div className="space-y-1.5">
        <label className="text-[11px] font-medium text-[var(--text-3)] block">
          {setting.title}
        </label>
        {setting.description && (
          <p className="text-[11px] text-[var(--text-4)] leading-relaxed">
            {setting.description}
          </p>
        )}
        <select
          value={strValue}
          onChange={(e) => onChange(e.target.value)}
          className="glass-input w-full text-[13px]"
        >
          {setting.controller_props?.options?.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.name}
            </option>
          ))}
        </select>
      </div>
    );
  }

  if (setting.controller_type === "checkbox") {
    return (
      <div className="flex items-center justify-between">
        <div>
          <label className="text-[13px] text-[var(--text-1)]">{setting.title}</label>
          {setting.description && (
            <p className="text-[11px] text-[var(--text-4)]">{setting.description}</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => onChange(!value)}
          className={`w-10 h-5 rounded-full transition-colors ${value ? "bg-primary" : "bg-[var(--bg-3)]"}`}
        >
          <div
            className={`w-4 h-4 rounded-full bg-white transition-transform ${value ? "translate-x-5" : "translate-x-0.5"}`}
          />
        </button>
      </div>
    );
  }

  return null;
}

function ProviderCard({
  provider,
  isSelectedProvider,
  serverStatus,
  checkStatus,
  onTestConnection,
  onConfigure,
  onStartLocalEngine,
}: {
  provider: ModelProvider;
  isSelectedProvider: boolean;
  serverStatus: ServerStatus;
  checkStatus: ConnectionCheckResult;
  onTestConnection: () => void;
  onConfigure: () => void;
  onStartLocalEngine: () => void;
}) {
  const hasKey = providerHasRemoteApiKeys(provider);
  const modelCount = provider.models?.length || 0;
  const isLlamacpp = provider.provider === "llamacpp";
  const isOllama = provider.provider === "ollama";
  const isLocal = isLlamacpp || isOllama;

  const isEngineRunning = isLlamacpp && serverStatus.type === "running";
  const isEngineStarting = isLlamacpp && serverStatus.type === "starting";
  const isEngineStopped = isLlamacpp && !isEngineRunning && !isEngineStarting;

  return (
    <div
      onClick={onConfigure}
      className="p-4 rounded-xl cursor-pointer transition-all flex flex-col gap-2.5"
      style={{
        background: isSelectedProvider ? "rgba(50, 213, 232, 0.08)" : "var(--bg-2)",
        border: `1px solid ${
          isSelectedProvider ? "rgba(50, 213, 232, 0.35)" : "var(--border-1)"
        }`,
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <ProvidersAvatar provider={provider} size="lg" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold truncate" style={{ color: "var(--text-1)" }}>
                {getProviderTitle(provider.provider)}
              </p>
              {isSelectedProvider && (
                <span
                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0"
                  style={{ background: "rgba(50, 213, 232, 0.14)", color: "var(--primary)" }}
                >
                  Active
                </span>
              )}
            </div>
            <p className="text-[11px] truncate" style={{ color: "var(--text-4)" }}>
              {modelCount} model{modelCount !== 1 ? "s" : ""} •{" "}
              {isLlamacpp
                ? isEngineRunning
                  ? `Listening on :${serverStatus.port}`
                  : "Local GGUF subprocess (stopped)"
                : isOllama
                  ? provider.base_url || "http://localhost:11434/v1"
                  : hasKey
                    ? "Key saved in keyring"
                    : "No API key"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isLlamacpp ? (
            <span
              className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                isEngineRunning
                  ? "bg-green-500/12 text-green-400"
                  : isEngineStarting
                    ? "bg-amber-500/12 text-amber-400"
                    : "bg-white/5 text-[var(--text-4)]"
              }`}
            >
              {isEngineRunning
                ? `Running :${serverStatus.port}`
                : isEngineStarting
                  ? "Starting..."
                  : "Standby"}
            </span>
          ) : isOllama ? (
            <span className="text-[10px] px-2 py-0.5 rounded-full font-medium bg-purple-500/12 text-purple-300">
              Local Service
            </span>
          ) : (
            <span
              className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                hasKey
                  ? "bg-green-500/10 text-green-400"
                  : "bg-amber-500/10 text-amber-400"
              }`}
            >
              {hasKey ? "Key Set" : "Needs Key"}
            </span>
          )}

          {isEngineStopped ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onStartLocalEngine();
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors"
              style={{
                background: "var(--primary)",
                color: "var(--primary-foreground, #080D18)",
              }}
              title="Open Local Models to run a GGUF server"
            >
              <Play size={10} /> Start Engine
            </button>
          ) : !hasKey && !isLocal ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onConfigure();
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors hover:brightness-110"
              style={{
                background: "rgba(245, 158, 11, 0.14)",
                border: "1px solid rgba(245, 158, 11, 0.3)",
                color: "#fbbf24",
              }}
              title="Add API Key"
            >
              <KeyRound size={11} /> Add Key
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTestConnection();
              }}
              disabled={checkStatus.state === "testing"}
              className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors hover:brightness-110"
              style={{
                background: "rgba(50, 213, 232, 0.12)",
                border: "1px solid rgba(50, 213, 232, 0.25)",
                color: "var(--primary)",
              }}
              title="Test API Connection"
            >
              {checkStatus.state === "testing" ? (
                <Loader2 size={11} className="animate-spin" />
              ) : (
                <PlugZap size={11} />
              )}
              Test
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onConfigure();
            }}
            className="p-1.5 rounded-lg text-[var(--text-3)] hover:text-[var(--text-1)]"
            style={{ background: "var(--bg-3)" }}
            title="Configure Provider"
          >
            <SlidersHorizontal size={13} />
          </button>
        </div>
      </div>

      {checkStatus.state === "ok" && (
        <div
          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px]"
          style={{ background: "rgba(34, 197, 94, 0.1)", color: "#4ade80" }}
        >
          <span className="flex items-center gap-1.5 truncate">
            <CheckCircle2 size={12} className="shrink-0" />
            {checkStatus.summary}
          </span>
        </div>
      )}

      {checkStatus.state === "error" && (
        <div
          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px]"
          style={{ background: "rgba(239, 68, 68, 0.1)", color: "#fca5a5" }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-medium truncate">
              <AlertCircle size={12} className="shrink-0" />
              <span className="truncate">{checkStatus.summary}</span>
            </div>
            <p className="text-[10px] opacity-80 truncate pl-[18px]">{checkStatus.hint}</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {checkStatus.kind === "local_offline" && isLlamacpp ? (
              <button
                type="button"
                onClick={onStartLocalEngine}
                className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-white"
              >
                Start
              </button>
            ) : checkStatus.kind === "auth_error" ||
              checkStatus.kind === "missing_key" ||
              checkStatus.kind === "invalid_chars" ||
              checkStatus.kind === "endpoint_error" ? (
              <button
                type="button"
                onClick={onConfigure}
                className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-white"
              >
                Fix
              </button>
            ) : null}
            {provider.explore_models_url &&
              (checkStatus.kind === "auth_error" ||
                checkStatus.kind === "missing_key" ||
                checkStatus.kind === "rate_limit") && (
                <a
                  href={provider.explore_models_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] text-white inline-flex items-center gap-0.5"
                >
                  Console <ExternalLink size={9} />
                </a>
              )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function RemoteTab({
  serverStatus: propServerStatus,
  onSwitchTab,
}: RemoteTabProps) {
  const navigate = useNavigate();
  const {
    providers,
    selectedProvider,
    selectedModel,
    setProviders,
    selectModelProvider,
    updateProvider,
  } = useModelProvider();

  const [localServerStatus, setLocalServerStatus] = useState<ServerStatus>({ type: "stopped" });
  const serverStatus = propServerStatus ?? localServerStatus;

  useEffect(() => {
    if (propServerStatus) return;
    invoke<ServerStatus>("llm_get_server_status")
      .then(setLocalServerStatus)
      .catch(() => {});
  }, [propServerStatus]);

  const [showAddProvider, setShowAddProvider] = useState(false);
  const [configuringProvider, setConfiguringProvider] = useState<string | null>(null);
  const [customModelId, setCustomModelId] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [checkMap, setCheckMap] = useState<Record<string, ConnectionCheckResult>>({});
  const [detailFeedback, setDetailFeedback] = useState<{
    type: "ok" | "error";
    text: string;
    hint?: string;
  } | null>(null);
  const [newProvider, setNewProvider] = useState({
    name: "",
    baseUrl: "",
    apiKey: "",
    apiType: "openai" as ProviderApiType,
  });

  const allProviders = useMemo(() => {
    const existing = new Set(providers.map((p) => p.provider));
    const missing = predefinedProviders.filter((p) => !existing.has(p.provider));
    return [...providers, ...missing];
  }, [providers]);

  const { configuredProviders, availableProviders } = useMemo(() => {
    const configured: ModelProvider[] = [];
    const available: ModelProvider[] = [];
    for (const p of allProviders) {
      const isReady =
        p.provider === "llamacpp" ||
        p.provider === "ollama" ||
        providerHasRemoteApiKeys(p) ||
        selectedProvider === p.provider ||
        (p.models?.length ?? 0) > 0;
      if (isReady) configured.push(p);
      else available.push(p);
    }
    return { configuredProviders: configured, availableProviders: available };
  }, [allProviders, selectedProvider]);

  const configuring = configuringProvider
    ? allProviders.find((p) => p.provider === configuringProvider)
    : null;

  const testProviderCard = useCallback(async (provider: ModelProvider) => {
    setCheckMap((prev) => ({ ...prev, [provider.provider]: { state: "testing" } }));
    try {
      const res = await runProviderConnectionTest(provider);
      setCheckMap((prev) => ({
        ...prev,
        [provider.provider]: {
          state: "ok",
          latencyMs: res.latencyMs,
          summary: res.summary,
          modelCount: res.modelCount,
        },
      }));
      return res;
    } catch (e) {
      const errObj = e as Error & {
        kind?: ErrorKind;
        hint?: string;
        latencyMs?: number;
      };
      setCheckMap((prev) => ({
        ...prev,
        [provider.provider]: {
          state: "error",
          kind: errObj.kind || "network_error",
          latencyMs: errObj.latencyMs,
          summary: errObj.message || String(e),
          hint: errObj.hint || "Verify credentials and network connectivity.",
        },
      }));
      return null;
    }
  }, []);

  const testAllConfigured = async () => {
    const targets = configuredProviders.filter(
      (p) =>
        (p.provider !== "llamacpp" && providerHasRemoteApiKeys(p)) ||
        p.provider === "ollama" ||
        (p.provider === "llamacpp" && serverStatus.type === "running")
    );
    await Promise.all(targets.map((p) => testProviderCard(p)));
  };

  const handleAddProvider = async () => {
    const name = newProvider.name.trim();
    if (!name) return;
    const exists = providers.some(
      (p) => p.provider.toLowerCase() === name.toLowerCase()
    );
    if (exists) return;

    const cleanKey = newProvider.apiKey.trim();
    const provider: ModelProvider = {
      provider: name,
      api_type: newProvider.apiType,
      api_key: cleanKey,
      base_url: newProvider.baseUrl.trim(),
      active: true,
      models: [],
      settings: [
        {
          key: "api-key",
          title: "API Key",
          description: "Bearer token or provider API key.",
          controller_type: "input",
          controller_props: { type: "password", placeholder: "sk-..." },
        },
        {
          key: "base-url",
          title: "Base URL",
          description: "Base API endpoint URL.",
          controller_type: "input",
          controller_props: { placeholder: "https://api.example.com/v1" },
        },
      ],
    };
    setProviders([...providers, provider]);
    if (cleanKey) {
      await saveProviderKeyToKeyring(provider, cleanKey).catch(() => {});
    }
    setNewProvider({ name: "", baseUrl: "", apiKey: "", apiType: "openai" });
    setShowAddProvider(false);
    setConfiguringProvider(name);
  };

  const handleSettingChange = (
    providerName: string,
    settingKey: string,
    value: unknown
  ) => {
    const provider = allProviders.find((p) => p.provider === providerName);
    if (!provider) return;

    const updatedSettings = (provider.settings || []).map((s) =>
      s.key === settingKey
        ? { ...s, controller_props: { ...s.controller_props, value } }
        : s
    );

    const updates: Partial<ModelProvider> = {
      settings: updatedSettings,
      active: true,
    };
    if (settingKey === "api-key") {
      const nextKey = String(value ?? "");
      updates.api_key = nextKey;
      if (nextKey.trim() && !isMaskedApiKey(nextKey)) {
        saveProviderKeyToKeyring(provider, nextKey).catch(() => {});
      }
    } else if (settingKey === "base-url") {
      updates.base_url = String(value ?? "").trim();
    }

    updateProvider(providerName, updates);
  };

  const fetchAndSyncModels = async (provider: ModelProvider) => {
    setSyncing(true);
    setDetailFeedback(null);
    const t0 = performance.now();
    try {
      const resolvedKey = await resolveProviderApiKey(provider);
      const isLocal = provider.provider === "llamacpp" || provider.provider === "ollama";

      if (!isLocal && !resolvedKey) {
        setDetailFeedback({
          type: "error",
          text: "No API key stored for this provider.",
          hint: "Paste your API key above before fetching models.",
        });
        return false;
      }
      if (resolvedKey && hasInvalidHeaderChars(resolvedKey)) {
        setDetailFeedback({
          type: "error",
          text: "API key contains non-ASCII characters.",
          hint: "Remove special characters or spaces and re-paste your key.",
        });
        return false;
      }

      const resolvedProvider: ModelProvider = {
        ...provider,
        api_key: resolvedKey ?? "",
        api_key_fallbacks: [],
      };

      let synced: Model[] = [];
      if (supportsRemoteCatalog(resolvedProvider)) {
        const remote = await fetchTopRemoteModels(
          resolvedProvider,
          httpFetch as unknown as typeof fetch
        );
        synced = remote.map((m) => ({
          id: m.id,
          name: m.id,
          provider: provider.provider,
          capabilities: m.capabilities,
        }));
      } else {
        const url = buildProviderModelsUrl(resolvedProvider);
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (resolvedKey) {
          headers["Authorization"] = `Bearer ${resolvedKey}`;
        }
        ensureAnthropicHeaders(resolvedProvider, headers);
        const res = await httpFetch(url, { method: "GET", headers });
        if (!res.ok) {
          const translated = translateConnectionError(provider, res.statusText, res.status);
          setDetailFeedback({
            type: "error",
            text: translated.summary,
            hint: translated.hint,
          });
          return false;
        }
        const body = (await res.json()) as { data?: Array<{ id: string }> };
        synced = (body.data ?? []).map((m) => ({
          id: m.id,
          name: m.id,
          provider: provider.provider,
          capabilities: inferBasicCapabilities(m.id),
        }));
      }

      // Persist clean key to OS keyring if typed manually in session
      if (resolvedKey) {
        await saveProviderKeyToKeyring(provider, resolvedKey).catch(() => {});
      }

      const existingMap = new Map((provider.models ?? []).map((m) => [m.id, m]));
      for (const m of synced) {
        if (!existingMap.has(m.id)) {
          existingMap.set(m.id, m);
        }
      }
      // Sort vision models first so pathology WSI workflows surface at top
      const merged = Array.from(existingMap.values()).sort((a, b) => {
        const av = a.capabilities?.includes("vision") ? 0 : 1;
        const bv = b.capabilities?.includes("vision") ? 0 : 1;
        return av - bv;
      });
      updateProvider(provider.provider, { models: merged, active: true });
      const ms = Math.round(performance.now() - t0);
      setCheckMap((prev) => ({
        ...prev,
        [provider.provider]: {
          state: "ok",
          latencyMs: ms,
          summary: `Connected • ${ms}ms • ${synced.length} models synced`,
        },
      }));
      setDetailFeedback({
        type: "ok",
        text: `Verified & synced ${synced.length} models in ${ms} ms`,
      });
      return true;
    } catch (e) {
      const translated = translateConnectionError(provider, e);
      setDetailFeedback({
        type: "error",
        text: translated.summary,
        hint: translated.hint,
      });
      return false;
    } finally {
      setSyncing(false);
    }
  };

  const handleVerifyAndSync = async (provider: ModelProvider) => {
    setDetailFeedback(null);
    const res = await testProviderCard(provider);
    if (!res) {
      try {
        await runProviderConnectionTest(provider);
      } catch (e) {
        const errObj = e as Error & { hint?: string };
        setDetailFeedback({
          type: "error",
          text: errObj.message || String(e),
          hint: errObj.hint,
        });
      }
      return;
    }
    await fetchAndSyncModels(provider);
  };

  const handleAddCustomModel = (provider: ModelProvider) => {
    const id = customModelId.trim();
    if (!id) return;
    const existing = provider.models ?? [];
    if (existing.some((m) => m.id === id)) {
      setCustomModelId("");
      return;
    }
    const nextModels: Model[] = [
      { id, name: id, provider: provider.provider, capabilities: inferBasicCapabilities(id) },
      ...existing,
    ];
    updateProvider(provider.provider, { models: nextModels, active: true });
    setCustomModelId("");
  };

  const handleRemoveModel = (provider: ModelProvider, modelId: string) => {
    const nextModels = (provider.models ?? []).filter((m) => m.id !== modelId);
    updateProvider(provider.provider, { models: nextModels });
  };

  const goToLocalEngine = () => {
    if (onSwitchTab) onSwitchTab("installed");
    else navigate("/llm?tab=installed");
  };

  if (configuring) {
    const testing = checkMap[configuring.provider]?.state === "testing";
    const sortedModels = [...(configuring.models || [])].sort((a, b) => {
      const av = a.capabilities?.includes("vision") ? 0 : 1;
      const bv = b.capabilities?.includes("vision") ? 0 : 1;
      return av - bv;
    });

    return (
      <div className="space-y-5 max-w-4xl">
        {/* Configure Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                setConfiguringProvider(null);
                setDetailFeedback(null);
              }}
              className="btn-glass !text-xs !px-3 !py-1.5"
            >
              ← Back
            </button>
            <ProvidersAvatar provider={configuring} size="lg" />
            <div>
              <h2 className="text-lg font-bold" style={{ color: "var(--text-1)" }}>
                {getProviderTitle(configuring.provider)}
              </h2>
              <p className="text-xs" style={{ color: "var(--text-4)" }}>
                Step 1: Enter credentials → Step 2: Verify & Sync → Step 3: Select model for AI Chat
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {configuring.explore_models_url && (
              <a
                href={configuring.explore_models_url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-glass !text-xs"
              >
                <KeyRound size={12} /> Get API Key <ExternalLink size={11} />
              </a>
            )}
            <button
              type="button"
              onClick={() => handleVerifyAndSync(configuring)}
              disabled={testing || syncing}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-opacity hover:opacity-90"
              style={{
                background: "var(--primary)",
                color: "var(--primary-foreground, #080D18)",
              }}
            >
              {testing || syncing ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Sparkles size={13} />
              )}
              Verify Key & Sync Models
            </button>
          </div>
        </div>

        {detailFeedback && (
          <div
            className="px-4 py-3 rounded-xl flex items-start justify-between gap-3 text-xs"
            style={{
              background:
                detailFeedback.type === "ok"
                  ? "rgba(34, 197, 94, 0.1)"
                  : "rgba(239, 68, 68, 0.1)",
              border: `1px solid ${
                detailFeedback.type === "ok"
                  ? "rgba(34, 197, 94, 0.28)"
                  : "rgba(239, 68, 68, 0.28)"
              }`,
              color: detailFeedback.type === "ok" ? "#4ade80" : "#fca5a5",
            }}
          >
            <div className="flex items-start gap-2">
              {detailFeedback.type === "ok" ? (
                <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
              ) : (
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
              )}
              <div>
                <p className="font-semibold">{detailFeedback.text}</p>
                {detailFeedback.hint && (
                  <p className="text-[11px] opacity-85 mt-0.5">{detailFeedback.hint}</p>
                )}
              </div>
            </div>
            {detailFeedback.type === "ok" && (
              <button
                type="button"
                onClick={() => navigate("/agent-workspace")}
                className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-green-500/20 text-green-300 hover:bg-green-500/30 shrink-0"
              >
                Open AI Chat →
              </button>
            )}
          </div>
        )}

        {/* Settings */}
        <div className="glass-card-static p-5 space-y-4">
          <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-3)" }}>
            Step 1 — Credentials & Endpoint
          </p>
          {(configuring.settings || []).map((setting) => (
            <DynamicSetting
              key={setting.key}
              setting={setting}
              value={
                setting.key === "api-key"
                  ? configuring.api_key || ""
                  : setting.key === "base-url"
                    ? configuring.base_url || ""
                    : setting.controller_props?.value
              }
              onChange={(value) =>
                handleSettingChange(configuring.provider, setting.key, value)
              }
            />
          ))}
        </div>

        {/* Models */}
        <div className="glass-card-static p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-3)" }}>
              Step 2 — Available Models ({sortedModels.length})
            </p>
            <button
              type="button"
              onClick={() => fetchAndSyncModels(configuring)}
              disabled={syncing || testing}
              className="btn-glass !text-[11px] !py-1"
            >
              <RefreshCw size={11} className={syncing ? "animate-spin" : ""} /> Refresh List
            </button>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={customModelId}
              onChange={(e) => setCustomModelId(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAddCustomModel(configuring)}
              placeholder="Add custom model ID (e.g. gemini-2.5-pro, gpt-4o, claude-sonnet-4-5)..."
              className="glass-input flex-1 text-xs"
            />
            <button
              type="button"
              onClick={() => handleAddCustomModel(configuring)}
              className="btn-glass !text-xs shrink-0"
            >
              <Plus size={13} /> Add Model
            </button>
          </div>

          {sortedModels.length === 0 ? (
            <p style={{ color: "var(--text-4)" }} className="text-xs py-4 text-center">
              No models yet. Click <strong>Verify Key & Sync Models</strong> above or add a custom model ID.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-1">
              {sortedModels.map((model) => {
                const isSelected =
                  selectedProvider === configuring.provider && selectedModel?.id === model.id;
                return (
                  <div
                    key={model.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg"
                    style={{
                      background: isSelected ? "rgba(50, 213, 232, 0.08)" : "var(--bg-2)",
                      border: `1px solid ${
                        isSelected ? "rgba(50, 213, 232, 0.3)" : "var(--border-1)"
                      }`,
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-medium truncate" style={{ color: "var(--text-1)" }}>
                        {model.name || model.id}
                      </span>
                      {model.capabilities && model.capabilities.length > 0 && (
                        <div className="flex gap-1 shrink-0">
                          {model.capabilities.map((cap) => (
                            <span
                              key={cap}
                              className="text-[10px] px-1.5 py-0.5 rounded capitalize"
                              style={{
                                background:
                                  cap === "vision"
                                    ? "rgba(50, 213, 232, 0.14)"
                                    : "var(--bg-3)",
                                color: cap === "vision" ? "var(--primary)" : "var(--text-4)",
                              }}
                            >
                              {cap === "vision" ? "Vision Ready" : cap}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => selectModelProvider(configuring.provider, model.id)}
                        className="text-[11px] font-semibold px-2.5 py-1 rounded-md transition-colors"
                        style={{
                          background: isSelected ? "rgba(34, 197, 94, 0.16)" : "var(--bg-3)",
                          color: isSelected ? "#4ade80" : "var(--text-2)",
                        }}
                      >
                        {isSelected ? "Active" : "Use in Chat"}
                      </button>
                      {isSelected && (
                        <button
                          type="button"
                          onClick={() => navigate("/agent-workspace")}
                          className="p-1.5 rounded-md text-[var(--primary)] hover:bg-white/10"
                          title="Open in Agent & AI Chat"
                        >
                          <Bot size={13} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveModel(configuring, model.id)}
                        className="p-1 rounded-md text-[var(--text-4)] hover:text-red-400"
                        title="Remove model"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Current Chat Model Banner */}
      <div className="glass-card-static p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: "rgba(34, 197, 94, 0.14)", color: "#4ade80" }}
          >
            <BrainCircuit size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider" style={{ color: "var(--text-4)" }}>
              Default Cloud / Engine Model for Chat
            </p>
            <p className="text-sm font-semibold truncate" style={{ color: "var(--text-1)" }}>
              {selectedModel ? getModelDisplayName(selectedModel) : "No model selected yet"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {selectedProvider && (
            <span
              className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg font-medium"
              style={{ background: "var(--bg-3)", color: "var(--text-2)" }}
            >
              <ProvidersAvatar provider={{ provider: selectedProvider }} size="sm" />
              {getProviderTitle(selectedProvider)}
            </span>
          )}
          <button
            type="button"
            onClick={() => navigate("/agent-workspace")}
            className="btn-glass !text-xs"
          >
            <Bot size={13} /> Test in AI Chat
          </button>
        </div>
      </div>

      {/* Configured & Active Providers Section */}
      <div className="glass-card-static p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{ background: "rgba(50, 213, 232, 0.12)", color: "var(--primary)" }}
            >
              <Cloud size={17} />
            </div>
            <div>
              <p className="text-sm font-semibold" style={{ color: "var(--text-1)" }}>
                Configured Providers & Engines ({configuredProviders.length})
              </p>
              <p className="text-xs" style={{ color: "var(--text-4)" }}>
                Test live API connectivity directly or click a card to manage keys & sync models
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={testAllConfigured}
              className="btn-glass !text-xs"
              title="Verify all configured providers"
            >
              <PlugZap size={13} /> Test Configured
            </button>
            <button
              onClick={() => setShowAddProvider(!showAddProvider)}
              className="btn-glass !text-xs"
            >
              <Plus size={14} /> Add Custom Provider
            </button>
          </div>
        </div>

        {showAddProvider && (
          <div
            className="p-4 rounded-xl space-y-3"
            style={{
              background: "rgba(50, 213, 232, 0.06)",
              border: "1px solid rgba(50, 213, 232, 0.25)",
            }}
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold" style={{ color: "var(--text-1)" }}>
                Add Custom OpenAI-Compatible / Anthropic / Ollama Endpoint
              </p>
              <button
                onClick={() => setShowAddProvider(false)}
                className="text-[var(--text-4)] hover:text-[var(--text-1)]"
              >
                <X size={15} />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-medium block mb-1" style={{ color: "var(--text-3)" }}>
                  Provider Name
                </label>
                <input
                  type="text"
                  value={newProvider.name}
                  onChange={(e) => setNewProvider({ ...newProvider, name: e.target.value })}
                  className="glass-input w-full text-xs"
                  placeholder="e.g. vllm-lab, deepseek, custom..."
                />
              </div>
              <div>
                <label className="text-[11px] font-medium block mb-1" style={{ color: "var(--text-3)" }}>
                  API Type
                </label>
                <select
                  value={newProvider.apiType}
                  onChange={(e) =>
                    setNewProvider({ ...newProvider, apiType: e.target.value as ProviderApiType })
                  }
                  className="glass-input w-full text-xs"
                >
                  {apiTypes.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-medium block mb-1" style={{ color: "var(--text-3)" }}>
                  Base URL
                </label>
                <input
                  type="text"
                  value={newProvider.baseUrl}
                  onChange={(e) => setNewProvider({ ...newProvider, baseUrl: e.target.value })}
                  className="glass-input w-full text-xs"
                  placeholder="https://api.openai.com/v1"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium block mb-1" style={{ color: "var(--text-3)" }}>
                  API Key (optional for local)
                </label>
                <input
                  type="password"
                  value={newProvider.apiKey}
                  onChange={(e) => setNewProvider({ ...newProvider, apiKey: e.target.value })}
                  className="glass-input w-full text-xs"
                  placeholder="sk-..."
                />
              </div>
            </div>
            <button
              onClick={handleAddProvider}
              className="px-4 py-1.5 rounded-lg text-xs font-semibold"
              style={{
                background: "var(--primary)",
                color: "var(--primary-foreground, #080D18)",
              }}
            >
              Save & Configure
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {configuredProviders.map((provider) => (
            <ProviderCard
              key={provider.provider}
              provider={provider}
              isSelectedProvider={selectedProvider === provider.provider}
              serverStatus={serverStatus}
              checkStatus={checkMap[provider.provider] ?? { state: "idle" }}
              onTestConnection={() => testProviderCard(provider)}
              onConfigure={() => {
                setDetailFeedback(null);
                setConfiguringProvider(provider.provider);
              }}
              onStartLocalEngine={goToLocalEngine}
            />
          ))}
        </div>
      </div>

      {/* Available Unconfigured Cloud Providers */}
      {availableProviders.length > 0 && (
        <div className="glass-card-static p-5 space-y-4">
          <div>
            <p className="text-sm font-semibold" style={{ color: "var(--text-1)" }}>
              Available Cloud Providers ({availableProviders.length})
            </p>
            <p className="text-xs mt-0.5" style={{ color: "var(--text-4)" }}>
              Click Add Key to connect additional cloud APIs to your workspace
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {availableProviders.map((provider) => (
              <ProviderCard
                key={provider.provider}
                provider={provider}
                isSelectedProvider={selectedProvider === provider.provider}
                serverStatus={serverStatus}
                checkStatus={checkMap[provider.provider] ?? { state: "idle" }}
                onTestConnection={() => testProviderCard(provider)}
                onConfigure={() => {
                  setDetailFeedback(null);
                  setConfiguringProvider(provider.provider);
                }}
                onStartLocalEngine={goToLocalEngine}
              />
            ))}
          </div>
        </div>
      )}

      {/* Quick Presets */}
      <div className="glass-card-static p-5">
        <div className="flex items-center gap-2 mb-3">
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center"
            style={{ background: "rgba(139, 92, 246, 0.14)", color: "#a78bfa" }}
          >
            <Zap size={15} />
          </div>
          <div>
            <p className="text-xs font-semibold" style={{ color: "var(--text-1)" }}>
              Quick Add Endpoint Preset
            </p>
            <p className="text-[11px]" style={{ color: "var(--text-4)" }}>
              Add a standard gateway preset if not already listed
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {apiTypes.map((preset) => {
            const keyName = preset.value === "openai" ? "openai" : preset.value;
            const exists = providers.some((p) => p.provider === keyName);
            return (
              <button
                key={preset.value}
                onClick={() => {
                  if (exists) return;
                  const provider: ModelProvider = {
                    provider: keyName,
                    api_type: preset.value,
                    base_url:
                      preset.value === "ollama" ? "http://localhost:11434/v1" : undefined,
                    models: [],
                    settings: [],
                  };
                  setProviders([...providers, provider]);
                }}
                disabled={exists}
                className="p-3 rounded-lg text-left transition-all"
                style={{
                  background: "var(--bg-2)",
                  border: "1px solid var(--border-1)",
                  opacity: exists ? 0.55 : 1,
                }}
              >
                <div className="flex items-center gap-2 mb-0.5">
                  <div className="w-2 h-2 rounded-full" style={{ background: preset.color }} />
                  <span className="text-xs font-medium" style={{ color: "var(--text-1)" }}>
                    {preset.label}
                  </span>
                </div>
                <p className="text-[10px]" style={{ color: "var(--text-4)" }}>
                  {exists ? "Already configured" : "Click to add"}
                </p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
