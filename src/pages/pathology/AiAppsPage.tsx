import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { Cpu, ArrowLeft, CheckCircle2, Clock, ShieldAlert, Play } from "lucide-react";
import { useAppSettings } from "../../hooks/useAppSettings";
import { useSessionState } from "../../lib/workspaceSession";
import OnnxDynamicCatalogPanel from "../../components/pathology/OnnxDynamicCatalogPanel";
import type { AiApplicationManifest } from "../../types/pathology";

export default function AiAppsPage() {
  const navigate = useNavigate();
  const settings = useAppSettings((s) => s.settings);
  const [manifests, setManifests] = useState<AiApplicationManifest[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useSessionState<"all" | "installed" | "planned">(
    "page:ai_apps:filter",
    "all"
  );

  const loadRegistry = () => {
    invoke<AiApplicationManifest[]>("pathology_get_ai_registry", {
      modelsDir: settings.default_models_dir || null,
    })
      .then((list) => setManifests(Array.isArray(list) ? list : []))
      .catch(() => setManifests([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadRegistry();
  }, [settings.default_models_dir]);

  const filtered = useMemo(() => {
    if (filter === "installed") return manifests.filter((m) => m.status === "Installed");
    if (filter === "planned") return manifests.filter((m) => m.status !== "Installed");
    return manifests;
  }, [manifests, filter]);

  return (
    <div className="h-full w-full overflow-y-auto p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/worklist")}
            className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-[#8998AE] hover:text-white"
            title="Back to Worklist"
          >
            <ArrowLeft size={16} />
          </button>
          <div className="p-2.5 rounded-xl bg-[#A78BFA]/10 border border-[#A78BFA]/25 text-[#A78BFA]">
            <Cpu size={22} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#E8EEF8]">
              AI Application Registry & Specialist Roadmap
            </h1>
            <p className="text-xs text-[#8998AE]">
              Truthful manifest of installed local models and planned specialist module boundaries
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate("/llm?tab=pathology")}
          className="px-3 py-1.5 rounded-xl text-xs font-medium bg-white/[0.05] hover:bg-white/[0.1] text-[#E8EEF8] border border-white/[0.08]"
        >
          Open Model & MCP Manager
        </button>
      </div>

      <div className="p-3 rounded-xl bg-[#32D5E8]/10 border border-[#32D5E8]/25 text-xs text-[#E8EEF8] flex items-center gap-2">
        <ShieldAlert size={15} className="text-[#32D5E8] shrink-0" />
        <span>
          Only models with real local weights/runtimes are marked <strong>Installed</strong>.
          Planned specialist modules show architecture boundaries only and cannot be executed.
        </span>
      </div>

      <OnnxDynamicCatalogPanel onModelInstalled={loadRegistry} />

      <div className="flex gap-2">
        {[
          { id: "all", label: `All (${manifests.length})` },
          {
            id: "installed",
            label: `Installed (${manifests.filter((m) => m.status === "Installed").length})`,
          },
          {
            id: "planned",
            label: `Planned / Not Installed (${
              manifests.filter((m) => m.status !== "Installed").length
            })`,
          },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilter(t.id as any)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium ${
              filter === t.id
                ? "bg-[#A78BFA]/20 text-[#A78BFA] border border-[#A78BFA]/35"
                : "bg-[#101827] text-[#8998AE] border border-white/[0.07]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-12 text-center text-xs text-[#8998AE]">Inspecting model registry...</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((m) => {
            const isInstalled = m.status === "Installed";
            return (
              <div
                key={m.model_id}
                className="p-4 rounded-2xl bg-[#101827] border border-white/[0.08] space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-[#E8EEF8]">{m.display_name}</div>
                    <div className="text-[11px] font-mono text-[#8998AE]">
                      {m.model_id} • v{m.version} • {m.task_type}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${
                      isInstalled
                        ? "bg-[#20C997]/15 text-[#20C997]"
                        : "bg-white/[0.06] text-[#8998AE]"
                    }`}
                  >
                    {isInstalled ? <CheckCircle2 size={11} /> : <Clock size={11} />}
                    {m.status}
                  </span>
                </div>

                <div className="text-xs text-[#E8EEF8]">
                  <span className="text-[#8998AE]">Intended Use:</span> {m.intended_use}
                </div>
                <div className="text-[11px] text-[#8998AE]">
                  <span className="text-[#F5B942]">Non-Intended Use:</span> {m.non_intended_use}
                </div>
                <div className="text-[11px] text-[#607085]">
                  Organs: {m.supported_organs.join(", ")} • Stains: {m.supported_stains.join(", ")} •{" "}
                  {m.regulatory_label}
                </div>
                {m.sha256 && (
                  <div className="text-[10px] font-mono text-[#607085] truncate">
                    SHA-256: {m.sha256}
                  </div>
                )}
                <div className="text-[11px] text-[#607085]">Limitations: {m.limitations}</div>

                {isInstalled && (
                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => navigate("/detection")}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#32D5E8] text-[#080D18]"
                    >
                      <Play size={12} />
                      Open in Detection
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
