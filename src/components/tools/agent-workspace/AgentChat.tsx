import { useState, useEffect, useRef, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Bot,
  FolderOpen,
  Send,
  Image as ImageIcon,
  Sliders,
  Server,
  Cpu,
  Loader2,
  Key,
  Plus,
  Trash2,
  MessageSquare,
  Sparkles,
  Check,
  X,
  Copy,
  FileText,
  Crosshair,
  Download,
  Camera,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import { RenderMarkdown } from "@/containers/RenderMarkdown";
import { useModelProvider } from "@/hooks/useModelProvider";
import {
  AgentAction,
  BoundingBox,
  ChatMessage,
  DetectionImageInfo,
  DetectionInfo,
} from "./types";

export interface PendingVisionAttachment {
  id: string;
  dataUrl: string;
  label: string;
  promptHint?: string;
}

interface AgentChatProps {
  externalMessages: ChatMessage[];
  isProcessing: boolean;
  onRunAnalysis: () => void;
  onExecuteAction: (action: AgentAction) => void;
  onOpenFolderModal: () => void;
  onCaptureSnapshot: (targetBox?: BoundingBox | null) => Promise<{
    dataUrl: string;
    label: string;
  } | null>;
  selectedImage: string | null;
  imageInfo: DetectionImageInfo | null;
  selectedModel: string;
  detections: DetectionInfo[];
  selectedDetection: number | null;
  pendingAttachment: PendingVisionAttachment | null;
  onClearPendingAttachment: () => void;
}

interface ApiProviderPreset {
  id: string;
  name: string;
  base_url: string;
  default_models: string[];
  key_prefix?: string;
  key_placeholder?: string;
  icon_color?: string;
}

interface ApiProviderConfig {
  id: string;
  provider_id: string;
  name: string;
  base_url: string;
  api_key: string;
  selected_model: string;
  created_at?: number;
  is_active?: boolean;
  available_models?: string[];
  api_type?: string | null;
}

interface ApiTestResult {
  success: boolean;
  model?: string | null;
  latency_ms: number;
  error?: string | null;
}

interface ChatSession {
  id: string;
  title: string;
  providerId: string;
  model: string;
  messages: ChatMessage[];
  createdAt: number;
}

const SESSIONS_STORAGE_KEY = "tissueai-aw-chat-sessions";

const FALLBACK_PRESETS: ApiProviderPreset[] = [
  {
    id: "openai",
    name: "OpenAI",
    base_url: "https://api.openai.com/v1",
    default_models: ["gpt-4o", "gpt-4o-mini"],
    key_prefix: "sk-",
    key_placeholder: "sk-...",
  },
  {
    id: "gemini",
    name: "Google Gemini",
    base_url: "https://generativelanguage.googleapis.com/v1beta/openai",
    default_models: ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.0-flash"],
    key_prefix: "AIza",
    key_placeholder: "AIza...",
  },
  {
    id: "anthropic",
    name: "Anthropic Claude",
    base_url: "https://api.anthropic.com/v1",
    default_models: ["claude-sonnet-4-20250514", "claude-3-5-haiku-20241022"],
    key_prefix: "sk-ant-",
    key_placeholder: "sk-ant-...",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    base_url: "https://openrouter.ai/api/v1",
    default_models: ["openai/gpt-4o", "anthropic/claude-sonnet-4", "google/gemini-2.0-flash"],
    key_prefix: "sk-or-",
    key_placeholder: "sk-or-...",
  },
  {
    id: "custom",
    name: "Custom / Ollama OpenAI-Compatible",
    base_url: "http://localhost:11434/v1",
    default_models: ["llama3.2-vision", "qwen2.5vl:latest"],
  },
];

function makeInitialSession(): ChatSession {
  return {
    id: "session_init",
    title: "Histopathology Assessment",
    providerId: "",
    model: "",
    messages: [
      {
        id: "init",
        role: "agent",
        content:
          "Ready for quantitative pathology inspection. Load a slide, run detection, or attach the viewport / selected ROI to ask multimodal questions.",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ],
    createdAt: Date.now(),
  };
}

function loadPersistedSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_STORAGE_KEY);
    if (!raw) return [makeInitialSession()];
    const parsed = JSON.parse(raw) as ChatSession[];
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // ignore storage errors
  }
  return [makeInitialSession()];
}

export default function AgentChat({
  externalMessages,
  isProcessing,
  onRunAnalysis,
  onExecuteAction,
  onOpenFolderModal,
  onCaptureSnapshot,
  selectedImage,
  imageInfo,
  selectedModel: yoloModel,
  detections,
  selectedDetection,
  pendingAttachment,
  onClearPendingAttachment,
}: AgentChatProps) {
  const globalProviders = useModelProvider((s) => s.providers);
  const globalSelectedProvider = useModelProvider((s) => s.selectedProvider);
  const globalSelectedModel = useModelProvider((s) => s.selectedModel);

  const [presets, setPresets] = useState<ApiProviderPreset[]>(FALLBACK_PRESETS);
  const [providers, setProviders] = useState<ApiProviderConfig[]>([]);
  const [selectedProviderId, setSelectedProviderId] = useState<string>("");
  const [selectedLlmModel, setSelectedLlmModel] = useState<string>("");

  const [sessions, setSessions] = useState<ChatSession[]>(loadPersistedSessions);
  const [activeSessionId, setActiveSessionId] = useState<string>(
    () => loadPersistedSessions()[0]?.id || "session_init"
  );

  const [showSessionsDrawer, setShowSessionsDrawer] = useState(false);
  const [showSettingsDrawer, setShowSettingsDrawer] = useState(false);
  const [showRegisterModal, setShowRegisterModal] = useState(false);

  const [temperature, setTemperature] = useState<number>(0.4);
  const [maxTokens, setMaxTokens] = useState<number>(2048);
  const [attachVision, setAttachVision] = useState<boolean>(true);
  const [systemPrompt, setSystemPrompt] = useState<string>(
    "You are an expert Histopathologist AI Assistant assisting with Whole Slide Image (WSI) evaluation. Base every morphological comment strictly on visible evidence and provided quantitative detection counts; state uncertainty explicitly when visual resolution or clinical context is insufficient."
  );

  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Provider edit/register modal state
  const [editingProvId, setEditingProvId] = useState<string | null>(null);
  const [regProviderId, setRegProviderId] = useState<string>("openai");
  const [regName, setRegName] = useState<string>("OpenAI");
  const [regApiKey, setRegApiKey] = useState<string>("");
  const [regBaseUrl, setRegBaseUrl] = useState<string>("https://api.openai.com/v1");
  const [regSelectedModel, setRegSelectedModel] = useState<string>("gpt-4o");
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState<ApiTestResult | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const seenExternalIdsRef = useRef<Set<string>>(new Set());

  const loadProviders = useCallback(async () => {
    try {
      const loadedPresets = await invoke<ApiProviderPreset[]>("llm_get_provider_presets").catch(
        () => null
      );
      if (loadedPresets && loadedPresets.length > 0) {
        setPresets(loadedPresets);
      }

      const loadedConfig = await invoke<{ providers: ApiProviderConfig[] }>(
        "llm_get_api_providers"
      ).catch(() => null);

      const savedList: ApiProviderConfig[] = (loadedConfig?.providers ?? []).map((p) => {
        const preset = (loadedPresets || FALLBACK_PRESETS).find(
          (pr) => pr.id === p.provider_id || pr.id === p.id
        );
        return {
          id: p.id || p.provider_id,
          provider_id: p.provider_id || p.id,
          name: p.name || p.provider_id,
          base_url: p.base_url || preset?.base_url || "",
          api_key: p.api_key || "",
          selected_model: p.selected_model || preset?.default_models[0] || "default",
          available_models: Array.from(
            new Set([
              ...(p.selected_model ? [p.selected_model] : []),
              ...(p.available_models ?? []),
              ...(preset?.default_models ?? []),
            ])
          ),
          is_active: p.is_active,
          api_type: p.api_type ?? null,
        };
      });

      // Merge any configured remote providers from global useModelProvider store that aren't already listed
      for (const gp of globalProviders) {
        if (gp.provider === "llamacpp" || gp.provider === "mlx") continue;
        const already = savedList.find((s) => s.id === gp.provider || s.provider_id === gp.provider);
        const gpKey = gp.api_key || "";
        const gpModels = (gp.models ?? []).map((m) => m.id).filter(Boolean);
        if (!already && (gpKey || gp.base_url)) {
          savedList.push({
            id: gp.provider,
            provider_id: gp.provider,
            name: gp.provider.toUpperCase(),
            base_url: gp.base_url || "",
            api_key: gpKey,
            selected_model:
              (globalSelectedProvider === gp.provider ? globalSelectedModel?.id : undefined) ||
              gpModels[0] ||
              "",
            available_models: gpModels,
            is_active: globalSelectedProvider === gp.provider,
          });
        } else if (already && gpModels.length > 0) {
          already.available_models = Array.from(
            new Set([...(already.available_models ?? []), ...gpModels])
          );
        }
      }

      setProviders(savedList);

      if (savedList.length > 0) {
        setSelectedProviderId((prev) => {
          if (prev && savedList.some((p) => p.id === prev)) return prev;
          const preferred =
            savedList.find((p) => p.id === globalSelectedProvider && p.api_key) ||
            savedList.find((p) => p.is_active && p.api_key) ||
            savedList.find((p) => Boolean(p.api_key)) ||
            savedList[0];
          if (preferred) {
            setSelectedLlmModel(
              preferred.selected_model || preferred.available_models?.[0] || ""
            );
            return preferred.id;
          }
          return prev;
        });
      }
    } catch {
      // Leave providers empty; UI will invite user to add one
    }
  }, [globalProviders, globalSelectedProvider, globalSelectedModel]);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  // Append newly pushed external workflow events (like Detection results)
  useEffect(() => {
    const incoming = externalMessages.filter((m) => !seenExternalIdsRef.current.has(m.id));
    if (incoming.length === 0) return;
    incoming.forEach((m) => seenExternalIdsRef.current.add(m.id));
    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSessionId ? { ...s, messages: [...s.messages, ...incoming] } : s
      )
    );
  }, [externalMessages, activeSessionId]);

  // Pre-fill prompt if user clicked "Inspect ROI #N" from table
  useEffect(() => {
    if (pendingAttachment?.promptHint) {
      setInput(pendingAttachment.promptHint);
    }
  }, [pendingAttachment]);

  // Persist lightweight session history (strip bulky base64 thumbnails to respect storage limits)
  useEffect(() => {
    try {
      const compact = sessions.slice(0, 12).map((s) => ({
        ...s,
        messages: s.messages.slice(-40).map((m) => ({
          ...m,
          streaming: false,
          attachmentPreview: undefined,
        })),
      }));
      localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore quota exceeded
    }
  }, [sessions]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [sessions, activeSessionId, sending]);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || sessions[0];
  const currentProvider = providers.find((p) => p.id === selectedProviderId) || providers[0];

  const handleProviderChange = (provId: string) => {
    setSelectedProviderId(provId);
    const prov = providers.find((p) => p.id === provId);
    if (prov) {
      setSelectedLlmModel(prov.selected_model || prov.available_models?.[0] || "");
    }
  };

  const openProviderModal = (prov?: ApiProviderConfig) => {
    setTestResult(null);
    if (prov) {
      setEditingProvId(prov.id);
      setRegProviderId(prov.provider_id || prov.id);
      setRegName(prov.name);
      setRegBaseUrl(prov.base_url);
      setRegApiKey(prov.api_key || "");
      setRegSelectedModel(prov.selected_model || prov.available_models?.[0] || "");
    } else {
      const preset = presets[0] || FALLBACK_PRESETS[0];
      setEditingProvId(null);
      setRegProviderId(preset.id);
      setRegName(preset.name);
      setRegBaseUrl(preset.base_url);
      setRegApiKey("");
      setRegSelectedModel(preset.default_models[0] || "");
    }
    setShowRegisterModal(true);
  };

  const createNewSession = () => {
    const newSess: ChatSession = {
      id: `session_${Date.now()}`,
      title: `Pathology Session ${sessions.length + 1}`,
      providerId: selectedProviderId,
      model: selectedLlmModel,
      messages: [
        {
          id: `msg_${Date.now()}`,
          role: "agent",
          content: `Started new session${selectedLlmModel ? ` with **${selectedLlmModel}**` : ""}.`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ],
      createdAt: Date.now(),
    };
    setSessions((prev) => [newSess, ...prev]);
    setActiveSessionId(newSess.id);
  };

  const deleteSession = (sessId: string) => {
    if (sessions.length <= 1) return;
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== sessId);
      if (activeSessionId === sessId && next[0]) {
        setActiveSessionId(next[0].id);
      }
      return next;
    });
  };

  const buildContextPrompt = useCallback(() => {
    let ctx = `${systemPrompt}\n\n`;
    if (selectedImage) {
      const fileName = selectedImage.split("\\").pop()?.split("/").pop() || selectedImage;
      ctx += `[ACTIVE SLIDE CONTEXT]\n- Slide: ${fileName}\n- Detection Model: ${yoloModel || "None"}\n`;
      if (imageInfo) {
        ctx += `- Resolution: ${imageInfo.width} x ${imageInfo.height} px (${imageInfo.format})\n`;
        if (imageInfo.is_calibrated && imageInfo.mpp_x > 0) {
          ctx += `- Calibration: ${imageInfo.mpp_x.toFixed(4)} um/px (${imageInfo.magnification || "?"}x)\n`;
        }
      }
      ctx += `- Total Detected ROIs: ${detections.length}\n`;

      if (detections.length > 0) {
        const classCounts: Record<string, number> = {};
        detections.forEach((d) => {
          classCounts[d.label] = (classCounts[d.label] || 0) + 1;
        });
        const breakdown = Object.entries(classCounts)
          .map(([label, count]) => `${count} ${label}`)
          .join(", ");
        ctx += `- Class Breakdown: ${breakdown}\n`;

        const top5 = detections
          .slice(0, 5)
          .map(
            (d) =>
              `#${d.index} ${d.label} (${(d.confidence * 100).toFixed(0)}%, x=${Math.round(
                d.original_box.x
              )}, y=${Math.round(d.original_box.y)})`
          )
          .join("; ");
        ctx += `- Top Confidence ROIs: ${top5}\n`;
      }

      if (selectedDetection !== null) {
        const sel = detections.find((d) => d.index === selectedDetection);
        if (sel) {
          ctx += `- Currently Selected ROI: #${sel.index} ${sel.label} (${(
            sel.confidence * 100
          ).toFixed(1)}%) at (${Math.round(sel.original_box.x)}, ${Math.round(
            sel.original_box.y
          )}), ${Math.round(sel.original_box.width)}x${Math.round(sel.original_box.height)} px\n`;
        }
      }
    }
    return ctx;
  }, [systemPrompt, selectedImage, yoloModel, imageInfo, detections, selectedDetection]);

  const deriveSuggestedActions = useCallback(
    (replyText: string): AgentAction[] => {
      const acts: AgentAction[] = [];
      // Detect `#<number>` ROI references mentioned in the reply
      const matches = Array.from(replyText.matchAll(/#(\d+)\b/g));
      const addedIndices = new Set<number>();
      for (const m of matches) {
        const idx = Number(m[1]);
        if (!addedIndices.has(idx) && detections.some((d) => d.index === idx)) {
          addedIndices.add(idx);
          acts.push({
            id: `act_jump_${idx}`,
            label: `Inspect ROI #${idx}`,
            kind: "jump_to_roi",
            targetIndex: idx,
          });
          if (acts.length >= 2) break;
        }
      }
      if (detections.length > 0 && /csv|export|report/i.test(replyText)) {
        acts.push({ id: "act_csv", label: "Export CSV", kind: "export_csv" });
      }
      if (selectedImage && detections.length === 0 && /detect|yolo|run/i.test(replyText)) {
        acts.push({ id: "act_run", label: "Run Detection", kind: "run_detection" });
      }
      return acts;
    },
    [detections, selectedImage]
  );

  const handleSend = async (customText?: string) => {
    const textToSend = (customText ?? input).trim();
    if (!textToSend || sending) return;

    if (!currentProvider) {
      openProviderModal();
      return;
    }

    if (!customText) setInput("");

    // Resolve optional multimodal image attachment (explicit ROI crop or current viewport)
    let attachment = pendingAttachment
      ? { dataUrl: pendingAttachment.dataUrl, label: pendingAttachment.label }
      : null;

    if (!attachment && attachVision && selectedImage) {
      const selDet =
        selectedDetection !== null
          ? detections.find((d) => d.index === selectedDetection)
          : null;
      attachment = await onCaptureSnapshot(selDet?.original_box ?? null);
    }

    if (pendingAttachment) {
      onClearPendingAttachment();
    }

    const nowTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const userMsg: ChatMessage = {
      id: `msg_user_${Date.now()}`,
      role: "user",
      content: textToSend,
      timestamp: nowTime,
      attachmentPreview: attachment?.dataUrl,
      attachmentLabel: attachment?.label,
    };

    const agentMsgId = `msg_agent_${Date.now() + 1}`;
    const placeholderAgent: ChatMessage = {
      id: agentMsgId,
      role: "agent",
      content: "",
      timestamp: nowTime,
      streaming: true,
    };

    const historySnapshot = activeSession ? [...activeSession.messages] : [];

    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSessionId
          ? {
              ...s,
              messages: [...s.messages, userMsg, placeholderAgent],
              title: s.messages.length <= 1 ? textToSend.slice(0, 32) : s.title,
            }
          : s
      )
    );

    setSending(true);

    const payloadMessages = [
      { role: "system", content: buildContextPrompt() },
      ...historySnapshot
        .filter((m) => !m.isError && m.content.trim().length > 0)
        .slice(-12)
        .map((m) => ({
          role: m.role === "agent" ? "assistant" : "user",
          content: m.content,
        })),
      {
        role: "user",
        content: attachment
          ? [
              { type: "text", text: textToSend },
              { type: "image_url", image_url: { url: attachment.dataUrl } },
            ]
          : textToSend,
      },
    ];

    const providerKey = currentProvider.id || currentProvider.provider_id;
    const modelName = selectedLlmModel || currentProvider.selected_model;
    const req = {
      provider_id: providerKey,
      model: modelName,
      temperature,
      max_tokens: maxTokens,
      messages: payloadMessages,
      stream: true,
    };

    let accumulated = "";
    const unlistenRef: { current: (() => void) | null } = { current: null };

    const finalizeAssistant = (content: string, isError = false, actions?: AgentAction[]) => {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSessionId
            ? {
                ...s,
                messages: s.messages.map((m) =>
                  m.id === agentMsgId
                    ? {
                        ...m,
                        content,
                        streaming: false,
                        isError,
                        actions: actions ?? (!isError ? deriveSuggestedActions(content) : undefined),
                      }
                    : m
                ),
              }
            : s
        )
      );
    };

    try {
      await new Promise<void>(async (resolve, reject) => {
        let settled = false;
        const done = (fn: () => void) => {
          if (settled) return;
          settled = true;
          if (unlistenRef.current) {
            unlistenRef.current();
            unlistenRef.current = null;
          }
          fn();
        };

        unlistenRef.current = await listen<{
          provider_id: string;
          type: "delta" | "done" | "error";
          delta?: string;
          error?: string;
        }>("llm-api-chat-stream", (event) => {
          const p = event.payload;
          if (!p) return;
          if (p.type === "delta" && p.delta) {
            accumulated += p.delta;
            setSessions((prev) =>
              prev.map((s) =>
                s.id === activeSessionId
                  ? {
                      ...s,
                      messages: s.messages.map((m) =>
                        m.id === agentMsgId ? { ...m, content: accumulated, streaming: true } : m
                      ),
                    }
                  : s
              )
            );
          } else if (p.type === "error") {
            done(() => reject(new Error(p.error || "Upstream stream error")));
          } else if (p.type === "done") {
            done(() => resolve());
          }
        });

        try {
          await invoke("llm_send_api_chat_stream", { req });
          done(() => resolve());
        } catch (streamErr) {
          done(() => reject(streamErr));
        }
      });

      if (!accumulated.trim()) {
        // Fallback to non-streaming call once in case provider returns empty SSE
        const res = await invoke<{ content: string }>("llm_send_api_chat", {
          req: { ...req, stream: false },
        });
        accumulated = res?.content || "";
      }

      if (!accumulated.trim()) {
        throw new Error(
          "Model returned an empty response. Verify the selected model and API key."
        );
      }

      finalizeAssistant(accumulated, false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      finalizeAssistant(
        `Unable to reach **${currentProvider.name}** (${modelName}):\n\n\`${msg}\`\n\nPlease verify your API key or endpoint configuration before continuing clinical review.`,
        true,
        [
          {
            id: "act_setup_prov",
            label: "Configure Provider / Key",
            kind: "open_provider_settings",
          },
        ]
      );
    } finally {
      if (unlistenRef.current) {
        unlistenRef.current();
        unlistenRef.current = null;
      }
      setSending(false);
    }
  };

  const buildDraftProvider = (): ApiProviderConfig => {
    const selectedPreset = presets.find((p) => p.id === regProviderId);
    const existing = editingProvId ? providers.find((p) => p.id === editingProvId) : null;
    return {
      id: editingProvId || regProviderId || `prov_${Date.now()}`,
      provider_id: regProviderId,
      name: regName.trim() || selectedPreset?.name || regProviderId.toUpperCase(),
      base_url: regBaseUrl.trim() || selectedPreset?.base_url || "",
      api_key: regApiKey.trim(),
      selected_model: regSelectedModel.trim() || selectedPreset?.default_models[0] || "default",
      available_models: Array.from(
        new Set([
          ...(regSelectedModel.trim() ? [regSelectedModel.trim()] : []),
          ...(existing?.available_models ?? []),
          ...(selectedPreset?.default_models ?? []),
        ])
      ),
      is_active: true,
      api_type:
        regProviderId === "anthropic"
          ? "anthropic"
          : regProviderId === "gemini" && !regBaseUrl.includes("/openai")
          ? "google"
          : existing?.api_type ?? null,
    };
  };

  const handleTestProvider = async () => {
    setTestingConn(true);
    setTestResult(null);
    try {
      const draft = buildDraftProvider();
      const res = await invoke<ApiTestResult>("llm_test_api_provider", {
        provider: {
          ...draft,
          api_keys: [],
          custom_headers: [],
          created_at: Date.now(),
        },
      });
      setTestResult(res);
    } catch (e) {
      setTestResult({ success: false, latency_ms: 0, error: String(e) });
    } finally {
      setTestingConn(false);
    }
  };

  const handleRegisterSave = async () => {
    const nextProv = buildDraftProvider();
    try {
      await invoke("llm_save_api_provider", {
        provider: {
          id: nextProv.id,
          provider_id: nextProv.provider_id,
          name: nextProv.name,
          base_url: nextProv.base_url,
          api_key: nextProv.api_key,
          api_keys: [],
          custom_headers: [],
          api_type: nextProv.api_type ?? null,
          selected_model: nextProv.selected_model,
          created_at: Date.now(),
          is_active: true,
        },
      });
    } catch (e) {
      console.error("Failed saving provider:", e);
    }

    await loadProviders();
    setSelectedProviderId(nextProv.id);
    setSelectedLlmModel(nextProv.selected_model);
    setShowRegisterModal(false);
  };

  const handleCopyMessage = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const fileName = selectedImage ? selectedImage.split("\\").pop()?.split("/").pop() : null;

  return (
    <div className="aw-chat">
      {/* Header Toolbar */}
      <div className="aw-chat-header">
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <button
            className={`aw-icon-btn ${showSessionsDrawer ? "active" : ""}`}
            onClick={() => setShowSessionsDrawer((v) => !v)}
            title="Chat Sessions & History"
          >
            <MessageSquare size={14} />
          </button>
          <Bot size={16} style={{ color: "var(--primary)" }} />
          <span
            style={{
              fontSize: "13px",
              fontWeight: 700,
              color: "var(--text-1)",
              letterSpacing: "0.04em",
            }}
          >
            AI PATHOLOGIST
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
          <button className="aw-icon-btn" onClick={createNewSession} title="New Chat Session">
            <Plus size={14} />
          </button>
          <button
            className={`aw-icon-btn ${showSettingsDrawer ? "active" : ""}`}
            onClick={() => setShowSettingsDrawer((v) => !v)}
            title="Model Parameters & Prompt"
          >
            <Sliders size={14} />
          </button>
        </div>
      </div>

      {/* Sessions Drawer */}
      {showSessionsDrawer && (
        <div
          className="aw-settings-drawer aw-fade-in"
          style={{ borderBottom: "1px solid var(--border-2)", background: "var(--bg-1)" }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: "8px",
            }}
          >
            <span
              style={{
                fontSize: "11px",
                fontWeight: 700,
                color: "var(--text-2)",
                textTransform: "uppercase",
              }}
            >
              Chat Sessions ({sessions.length})
            </span>
            <button className="aw-icon-btn" onClick={() => setShowSessionsDrawer(false)}>
              <X size={13} />
            </button>
          </div>
          <div
            style={{
              maxHeight: "140px",
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "4px",
            }}
          >
            {sessions.map((s) => (
              <div
                key={s.id}
                className={`aw-slide-chip ${activeSessionId === s.id ? "active" : ""}`}
                style={{ justifyContent: "space-between", padding: "6px 10px" }}
                onClick={() => {
                  setActiveSessionId(s.id);
                  setShowSessionsDrawer(false);
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                  <MessageSquare size={13} style={{ color: "var(--primary)", flexShrink: 0 }} />
                  <span
                    style={{
                      fontSize: "11px",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {s.title}
                  </span>
                </div>
                {sessions.length > 1 && (
                  <button
                    className="aw-icon-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteSession(s.id);
                    }}
                    title="Delete Session"
                  >
                    <Trash2 size={11} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Provider & Model Bar */}
      <div className="aw-provider-bar">
        <div style={{ display: "flex", alignItems: "center", gap: "5px", flex: 1, minWidth: 0 }}>
          <Server size={13} style={{ color: "var(--primary)", flexShrink: 0 }} />
          <select
            value={selectedProviderId}
            onChange={(e) => handleProviderChange(e.target.value)}
            className="aw-select-box"
            style={{ maxWidth: 130 }}
          >
            {providers.length === 0 ? (
              <option value="">No Provider</option>
            ) : (
              providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))
            )}
          </select>
          <button
            className="aw-icon-btn"
            onClick={() => openProviderModal()}
            title="Add API Provider"
          >
            <Plus size={13} />
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
          <Cpu size={13} style={{ color: "var(--text-3)", flexShrink: 0 }} />
          <select
            value={selectedLlmModel}
            onChange={(e) => setSelectedLlmModel(e.target.value)}
            className="aw-select-box"
            style={{ maxWidth: 120 }}
          >
            {(currentProvider?.available_models || [currentProvider?.selected_model || "default"]).map(
              (m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              )
            )}
          </select>

          <button
            type="button"
            className={`aw-key-badge ${currentProvider?.api_key ? "set" : "missing"}`}
            onClick={() => openProviderModal(currentProvider)}
            style={{ cursor: "pointer" }}
            title="Configure / Test API Key"
          >
            <Key size={10} />
            {currentProvider?.api_key ? "Key set" : "Set key"}
          </button>
        </div>
      </div>

      {/* Register / Edit Provider Modal */}
      {showRegisterModal && (
        <div className="aw-modal-backdrop" onClick={() => setShowRegisterModal(false)}>
          <div
            className="aw-modal-card aw-fade-in"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 430 }}
          >
            <div className="aw-modal-header">
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <Server size={17} style={{ color: "var(--primary)" }} />
                <span style={{ fontSize: "14px", fontWeight: 700, color: "var(--text-1)" }}>
                  {editingProvId ? "Edit LLM Provider" : "Add LLM Provider"}
                </span>
              </div>
              <button className="aw-icon-btn" onClick={() => setShowRegisterModal(false)}>
                <X size={16} />
              </button>
            </div>

            <div style={{ padding: "14px", display: "flex", flexDirection: "column", gap: "10px" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "11px", color: "var(--text-3)" }}>Provider Preset:</span>
                <select
                  className="aw-select-box"
                  value={regProviderId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setRegProviderId(pid);
                    const pr = presets.find((p) => p.id === pid);
                    if (pr) {
                      setRegName(pr.name);
                      setRegBaseUrl(pr.base_url);
                      if (pr.default_models[0]) setRegSelectedModel(pr.default_models[0]);
                    }
                  }}
                >
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "11px", color: "var(--text-3)" }}>Display Name:</span>
                <input
                  type="text"
                  className="aw-prompt-input"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "11px", color: "var(--text-3)" }}>
                  API Key (stored encrypted in OS Keyring):
                </span>
                <input
                  type="password"
                  placeholder="Enter new key or keep existing..."
                  className="aw-prompt-input"
                  value={regApiKey}
                  onChange={(e) => setRegApiKey(e.target.value)}
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "11px", color: "var(--text-3)" }}>Base URL:</span>
                <input
                  type="text"
                  className="aw-prompt-input"
                  value={regBaseUrl}
                  onChange={(e) => setRegBaseUrl(e.target.value)}
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "11px", color: "var(--text-3)" }}>Default Model ID:</span>
                <input
                  type="text"
                  className="aw-prompt-input"
                  value={regSelectedModel}
                  onChange={(e) => setRegSelectedModel(e.target.value)}
                />
              </div>

              {testResult && (
                <div
                  style={{
                    fontSize: "11px",
                    padding: "7px 10px",
                    borderRadius: "8px",
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    background: testResult.success
                      ? "rgba(34, 197, 94, 0.12)"
                      : "rgba(239, 68, 68, 0.12)",
                    color: testResult.success ? "#22c55e" : "#ef4444",
                  }}
                >
                  {testResult.success ? (
                    <>
                      <CheckCircle2 size={14} /> Connected in {testResult.latency_ms}ms
                    </>
                  ) : (
                    <>
                      <AlertTriangle size={14} /> {testResult.error || "Connection failed"}
                    </>
                  )}
                </div>
              )}

              <div style={{ display: "flex", gap: "8px", marginTop: "6px" }}>
                <button
                  type="button"
                  className="aw-footer-btn"
                  onClick={handleTestProvider}
                  disabled={testingConn}
                >
                  {testingConn ? <Loader2 size={13} className="animate-spin" /> : "Test API"}
                </button>
                <button
                  type="button"
                  className="aw-run-btn"
                  style={{ margin: 0, flex: 1 }}
                  onClick={handleRegisterSave}
                >
                  Save & Activate
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Model Parameters Drawer */}
      {showSettingsDrawer && (
        <div className="aw-settings-drawer aw-fade-in">
          <div className="aw-setting-row">
            <span>
              Temperature: <strong>{temperature}</strong>
            </span>
            <input
              type="range"
              min="0.0"
              max="1.0"
              step="0.05"
              value={temperature}
              onChange={(e) => setTemperature(Number(e.target.value))}
              className="aw-slider"
              style={{ width: 110 }}
            />
          </div>

          <div className="aw-setting-row" style={{ marginTop: "6px" }}>
            <span>
              Max Tokens: <strong>{maxTokens}</strong>
            </span>
            <input
              type="range"
              min="256"
              max="8192"
              step="256"
              value={maxTokens}
              onChange={(e) => setMaxTokens(Number(e.target.value))}
              className="aw-slider"
              style={{ width: 110 }}
            />
          </div>

          <div className="aw-setting-row" style={{ marginTop: "6px" }}>
            <span>Send Viewport / ROI Image (Vision LLM)</span>
            <input
              type="checkbox"
              checked={attachVision}
              onChange={(e) => setAttachVision(e.target.checked)}
              style={{ accentColor: "var(--primary)" }}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "8px" }}>
            <span style={{ fontSize: "10px", color: "var(--text-3)" }}>
              Clinical System Prompt:
            </span>
            <input
              type="text"
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              className="aw-prompt-input"
            />
          </div>
        </div>
      )}

      {/* Active Slide Context Strip */}
      {selectedImage && (
        <div className="aw-ctx-card">
          {imageInfo?.preview_data_url ? (
            <img src={imageInfo.preview_data_url} alt="Slide" className="aw-ctx-thumb" />
          ) : (
            <div
              className="aw-ctx-thumb"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: "var(--bg-3)",
              }}
            >
              <ImageIcon size={18} style={{ color: "var(--text-3)" }} />
            </div>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: "11px",
                fontWeight: 700,
                color: "var(--text-1)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {fileName}
            </div>
            <div style={{ fontSize: "9px", color: "var(--text-3)", marginTop: "2px" }}>
              {yoloModel || "No YOLO Model"} &nbsp;•&nbsp; {detections.length} Detected ROIs
            </div>
            {imageInfo && (
              <div
                style={{
                  fontSize: "9px",
                  color: "var(--text-2)",
                  marginTop: "1px",
                  fontFamily: "monospace",
                }}
              >
                {imageInfo.width.toLocaleString()} × {imageInfo.height.toLocaleString()} px
              </div>
            )}
          </div>
          <button
            type="button"
            className={`aw-header-pill ${attachVision ? "active" : ""}`}
            onClick={() => setAttachVision((v) => !v)}
            title="Automatically attach current WSI view / selected ROI image to AI queries"
            style={{ fontSize: "9px", padding: "3px 7px" }}
          >
            <Camera size={11} /> Vision {attachVision ? "ON" : "OFF"}
          </button>
        </div>
      )}

      {/* Quick Clinical Prompt Chips */}
      <div
        style={{
          display: "flex",
          gap: "6px",
          padding: "7px 12px",
          overflowX: "auto",
          borderBottom: "1px solid var(--border-2)",
          background: "var(--bg-1)",
          flexShrink: 0,
        }}
      >
        <button
          className="aw-header-pill"
          onClick={() =>
            void handleSend(
              "Evaluate cellularity, nuclear pleomorphism, and atypical mitotic figures visible in the attached view."
            )
          }
          style={{ fontSize: "10px", padding: "3px 8px" }}
        >
          <Sparkles size={11} style={{ color: "var(--primary)" }} /> Morphology
        </button>
        <button
          className="aw-header-pill"
          onClick={() =>
            void handleSend(
              "Assess spatial distribution of detected ROIs and highlight which #ROI indices warrant high-magnification review."
            )
          }
          style={{ fontSize: "10px", padding: "3px 8px" }}
        >
          <Crosshair size={11} style={{ color: "var(--primary)" }} /> Triage ROIs
        </button>
        <button
          className="aw-header-pill"
          onClick={() =>
            void handleSend(
              "Draft a concise structured quantitative microscopy summary incorporating detection counts and observed morphology."
            )
          }
          style={{ fontSize: "10px", padding: "3px 8px" }}
        >
          <FileText size={11} style={{ color: "var(--primary)" }} /> Structured Draft
        </button>
      </div>

      {/* Messages Stream */}
      <div className="aw-messages">
        {(activeSession?.messages || []).map((msg) => (
          <div
            key={msg.id}
            className={`aw-msg ${msg.role === "agent" ? "aw-msg-agent" : "aw-msg-user"} aw-fade-in`}
          >
            <div className="aw-msg-bubble">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: "4px",
                  gap: "10px",
                }}
              >
                <span style={{ fontSize: "10px", fontWeight: 700, opacity: 0.75 }}>
                  {msg.role === "agent" ? selectedLlmModel || "AI Agent" : "Pathologist"}
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <span style={{ fontSize: "9px", opacity: 0.55 }}>{msg.timestamp}</span>
                  {msg.content && (
                    <button
                      className="aw-icon-btn"
                      onClick={() => handleCopyMessage(msg.id, msg.content)}
                      title="Copy message"
                      style={{ width: 20, height: 20 }}
                    >
                      {copiedId === msg.id ? (
                        <Check size={10} style={{ color: "#22c55e" }} />
                      ) : (
                        <Copy size={10} />
                      )}
                    </button>
                  )}
                </div>
              </div>

              {msg.attachmentPreview && (
                <div className="aw-msg-attachment">
                  <img src={msg.attachmentPreview} alt={msg.attachmentLabel || "Slide Crop"} />
                  {msg.attachmentLabel && <span>{msg.attachmentLabel}</span>}
                </div>
              )}

              {msg.streaming && !msg.content ? (
                <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "11px" }}>
                  <Loader2 size={13} className="animate-spin text-primary" />
                  <span>Analyzing slide context...</span>
                </div>
              ) : (
                <div className="aw-msg-markdown">
                  <RenderMarkdown
                    content={msg.content}
                    isUser={msg.role === "user"}
                    isStreaming={Boolean(msg.streaming)}
                  />
                </div>
              )}

              {msg.actions && msg.actions.length > 0 && (
                <div className="aw-msg-actions">
                  {msg.actions.map((act) => (
                    <button
                      key={act.id}
                      type="button"
                      className="aw-action-chip"
                      onClick={() => {
                        if (act.kind === "open_provider_settings") {
                          openProviderModal(currentProvider);
                        } else {
                          onExecuteAction(act);
                        }
                      }}
                    >
                      {act.kind === "jump_to_roi" && <Crosshair size={11} />}
                      {act.kind === "export_csv" && <Download size={11} />}
                      {act.kind === "run_detection" && <Sparkles size={11} />}
                      {act.kind === "open_provider_settings" && <Key size={11} />}
                      <span>{act.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Pipeline Trigger */}
      <button
        className="aw-run-btn"
        onClick={onRunAnalysis}
        disabled={isProcessing || !selectedImage || !yoloModel}
      >
        {isProcessing ? "Running Tiled Neural Inference..." : "Run Object Detection Pipeline"}
      </button>

      {/* Pending Vision Attachment Chip + Input Bar */}
      <div className="aw-input-area">
        {pendingAttachment && (
          <div className="aw-pending-chip aw-fade-in">
            <img src={pendingAttachment.dataUrl} alt="" />
            <span>{pendingAttachment.label}</span>
            <button
              type="button"
              className="aw-icon-btn"
              onClick={onClearPendingAttachment}
              title="Remove attachment"
              style={{ width: 20, height: 20, marginLeft: "auto" }}
            >
              <X size={11} />
            </button>
          </div>
        )}

        <div className="aw-input-box">
          <input
            type="text"
            placeholder={
              currentProvider
                ? `Ask ${selectedLlmModel || "AI"} about cellularity, ROI #N, or margins...`
                : "Configure an LLM provider above to start..."
            }
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && void handleSend()}
          />
          <button
            className="aw-icon-btn"
            title="Browse Workspace Slides"
            onClick={onOpenFolderModal}
          >
            <FolderOpen size={14} />
          </button>
          <button
            className="aw-send-btn"
            onClick={() => void handleSend()}
            title="Send Message"
            disabled={sending || !input.trim()}
          >
            {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
          </button>
        </div>
      </div>
    </div>
  );
}
