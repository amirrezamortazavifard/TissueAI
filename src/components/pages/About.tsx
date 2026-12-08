import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { getVersion, getTauriVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Send,
  Mail,
  ExternalLink,
  Heart,
  Copy,
  RefreshCw,
  ShieldAlert,
  Cpu,
  Microscope,
  Bot,
  Box,
  ChevronDown,
  ChevronUp,
  Languages,
  CheckCircle2,
} from "lucide-react";
import Logo from "../ui/Logo";
import { useAppSettings } from "../../hooks/useAppSettings";
import { useAppUpdaterStore } from "../../hooks/useAppUpdater";
import { useNotification } from "../../contexts/NotificationContext";
import { useSessionState } from "../../lib/workspaceSession";

const TECH_STACK = [
  { label: "Rust", color: "#f97316" },
  { label: "Tauri 2", color: "#f59e0b" },
  { label: "ONNX Runtime 2", color: "#8b5cf6" },
  { label: "Burn ML 0.21", color: "#ef4444" },
  { label: "llama.cpp", color: "#10b981" },
  { label: "React 19", color: "#5BA8F5" },
  { label: "TypeScript", color: "#3b82f6" },
  { label: "Three.js / R3F", color: "#32D5E8" },
  { label: "Axum + Keyring", color: "#ec4899" },
];

const LICENSES = [
  { name: "Tauri v2", license: "MIT / Apache-2.0", role: "Desktop application shell, IPC & system security" },
  { name: "ONNX Runtime (ort)", license: "MIT", role: "Cross-platform neural inference (CPU / DirectML)" },
  { name: "Burn ML Framework", license: "MIT / Apache-2.0", role: "Native Rust tensor training & YOLOX/SSD trainer" },
  { name: "llama.cpp", license: "MIT", role: "Local GGUF quantized language model inference server" },
  { name: "Three.js & React Three Fiber", license: "MIT", role: "WebGL2 3D cellular visualization & Anatomy Atlas" },
  { name: "Vercel AI SDK & Lucide", license: "Apache-2.0 / ISC", role: "Streaming chat transport & iconography" },
];

export default function About() {
  const globalLang = useAppSettings((s) => s.settings.language);
  const execProvider = useAppSettings((s) => s.settings.execution_provider);
  const notif = useNotification();
  const [lang, setLang] = useState<"en" | "fa">(globalLang === "fa" ? "fa" : "en");
  const [appVersion, setAppVersion] = useState("1.0.0");
  const [tauriVersion, setTauriVersion] = useState("2.x");
  const [sysInfo, setSysInfo] = useState<{ cpu_name?: string; total_ram_mb?: number; gpus?: Array<{ name: string }> } | null>(null);
  const [diagOs, setDiagOs] = useState("windows / x86_64");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);
  const [showLicenses, setShowLicenses] = useSessionState<boolean>("page:about:show_licenses", false);

  useEffect(() => {
    setLang(globalLang === "fa" ? "fa" : "en");
  }, [globalLang]);

  useEffect(() => {
    Promise.all([
      getVersion().catch(() => "1.0.0"),
      getTauriVersion().catch(() => "2.x"),
      invoke<any>("llm_get_system_info").catch(() => null),
      invoke<{ os?: string; arch?: string }>("app_get_diagnostics").catch(() => null),
    ]).then(([av, tv, sys, diag]) => {
      setAppVersion(av);
      setTauriVersion(tv);
      if (sys) setSysInfo(sys);
      if (diag?.os) setDiagOs(`${diag.os} / ${diag.arch || ""}`);
    });
  }, []);

  const handleCopySystemInfo = async () => {
    const summary = [
      `TissueAI v${appVersion} (Tauri v${tauriVersion})`,
      `OS/Arch: ${diagOs}`,
      `Execution Provider: ${(execProvider || "cpu").toUpperCase()}`,
      `CPU: ${sysInfo?.cpu_name || "Unknown"}`,
      `GPU: ${sysInfo?.gpus?.[0]?.name || "None / Integrated"}`,
      `RAM: ${sysInfo?.total_ram_mb ? `${(sysInfo.total_ram_mb / 1024).toFixed(1)} GB` : "Unknown"}`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(summary);
      notif.success(lang === "en" ? "System info copied to clipboard." : "مشخصات سیستم در کلیپ‌بورد کپی شد.");
    } catch {
      notif.error("Clipboard copy failed.");
    }
  };

  const { checkForUpdate, openDialog } = useAppUpdaterStore();

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    setUpdateMsg(null);
    try {
      await checkForUpdate(true);
      const snap = useAppUpdaterStore.getState().snapshot;
      if (snap.phase === "error" || (snap.latest_release && snap.phase !== "up_to_date")) {
        openDialog();
      }
      const [rt, rel] = await Promise.all([
        invoke<{ installed: boolean; runtime_type?: string; build?: number | null }>("llm_get_runtime_info").catch(() => null),
        invoke<{ build_number: number }>("llm_check_latest_release").catch(() => null),
      ]);
      const appBanner =
        snap.latest_release && snap.phase !== "up_to_date"
          ? `New TissueAI v${snap.latest_release.version} available! `
          : snap.phase === "error" && snap.error
            ? `${snap.error.message} `
            : `TissueAI v${snap.current_version || appVersion} is up to date • `;
      if (rt?.installed && rt.runtime_type === "managed" && rt.build && rel?.build_number) {
        if (rel.build_number > rt.build) {
          setUpdateMsg(
            lang === "en"
              ? `${appBanner}Runtime update available: llama.cpp b${rel.build_number} (installed b${rt.build}).`
              : `${appBanner}به‌روزرسانی موتور موجود است: llama.cpp b${rel.build_number} (فعلی b${rt.build}).`
          );
        } else {
          setUpdateMsg(
            lang === "en"
              ? `${appBanner}llama.cpp b${rt.build}.`
              : `${appBanner}llama.cpp b${rt.build}.`
          );
        }
      } else {
        setUpdateMsg(
          lang === "en"
            ? `${appBanner}${rel?.build_number ? `llama.cpp b${rel.build_number}` : ""}`.trim()
            : `${appBanner}${rel?.build_number ? `llama.cpp b${rel.build_number}` : ""}`.trim()
        );
      }
    } catch {
      setUpdateMsg(
        lang === "en"
          ? `TissueAI v${appVersion} (offline — could not reach release server).`
          : `TissueAI v${appVersion} (آفلاین — امکان بررسی آنلاین نسخه وجود ندارد).`
      );
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText("mortazavi.a.stu@gmu.ac.ir");
      notif.success(lang === "en" ? "Email address copied." : "ایمیل کپی شد.");
    } catch {}
  };

  return (
    <div className="flex-1 overflow-y-auto relative page-enter">
      <div className="max-w-[780px] mx-auto px-6 py-8 space-y-5">
        {/* Top Bar with Language Toggle */}
        <div className="flex justify-end">
          <button
            onClick={() => setLang(lang === "en" ? "fa" : "en")}
            className="btn-glass flex items-center gap-1.5 text-xs py-1.5 px-3"
          >
            <Languages size={13} />
            {lang === "en" ? "فارسی" : "English"}
          </button>
        </div>

        {/* Hero Header */}
        <div className="text-center flex flex-col items-center">
          <div className="mb-3">
            <Logo size={72} variant="icon" animated />
          </div>
          <h1 style={{ color: "var(--text-1)" }} className="text-[28px] font-bold leading-none tracking-tight">
            TissueAI Workstation
          </h1>
          <p style={{ color: "var(--text-3)" }} className="text-[13px] mt-2">
            {lang === "en"
              ? "Histopathology, WSI Quantitative Morphometry & Multimodal AI Platform"
              : "پلتفرم جامع آسیب‌شناسی دیجیتال، مورفومتری اسلاید و هوش مصنوعی چندوجهی"}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 mt-3">
            <span className="badge badge-blue font-mono">v{appVersion}</span>
            <span className="badge badge-green">Rust Native Core</span>
            <span className="badge badge-purple">Tauri v{tauriVersion}</span>
          </div>
        </div>

        {/* Live Build & Runtime Environment Card */}
        <div className="glass-card-static p-5 space-y-3" dir={lang === "fa" ? "rtl" : "ltr"}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#32D5E8]">
              {lang === "en" ? "Runtime & Environment Snapshot" : "وضعیت زنده نسخه و محیط اجرا"}
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={handleCheckUpdates}
                disabled={checkingUpdate}
                className="btn-glass text-xs py-1.5 px-2.5 flex items-center gap-1.5"
              >
                <RefreshCw size={12} className={checkingUpdate ? "animate-spin" : ""} />
                {lang === "en" ? "Check Updates" : "بررسی آپدیت"}
              </button>
              <button
                onClick={handleCopySystemInfo}
                className="btn-accent text-xs py-1.5 px-2.5 flex items-center gap-1.5"
              >
                <Copy size={12} />
                {lang === "en" ? "Copy System Info" : "کپی مشخصات سیستم"}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-left" dir="ltr">
            <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/[0.05]">
              <span className="text-[10px] uppercase font-mono text-white/40 block">Version</span>
              <span className="text-xs font-semibold text-white font-mono">v{appVersion}</span>
            </div>
            <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/[0.05]">
              <span className="text-[10px] uppercase font-mono text-white/40 block">OS / Arch</span>
              <span className="text-xs font-semibold text-white font-mono">{diagOs}</span>
            </div>
            <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/[0.05]">
              <span className="text-[10px] uppercase font-mono text-white/40 block">Inference EP</span>
              <span className="text-xs font-semibold text-[#32D5E8] font-mono">
                {(execProvider || "cpu").toUpperCase()}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/[0.05]">
              <span className="text-[10px] uppercase font-mono text-white/40 block">Hardware</span>
              <span className="text-xs font-semibold text-white truncate block" title={sysInfo?.gpus?.[0]?.name || sysInfo?.cpu_name}>
                {sysInfo?.gpus?.[0]?.name || sysInfo?.cpu_name || "Desktop"}
              </span>
            </div>
          </div>

          {updateMsg && (
            <div className="flex items-center gap-2 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-2">
              <CheckCircle2 size={14} className="shrink-0" />
              <span>{updateMsg}</span>
            </div>
          )}
        </div>

        {/* Architecture & Platform Description */}
        <div className="glass-card-static p-6 space-y-4" dir={lang === "fa" ? "rtl" : "ltr"}>
          <div className="flex items-center gap-2">
            <span style={{ color: "var(--text-4)" }} className="text-[10px] font-semibold tracking-widest uppercase">
              {lang === "en" ? "Architecture & Core Modules" : "معماری و ماژول‌های اصلی"}
            </span>
            <div className="flex-1 h-[1px]" style={{ background: "var(--border-2)" }} />
          </div>

          {lang === "en" ? (
            <p style={{ color: "var(--text-2)" }} className="text-[13px] leading-[1.8] text-justify">
              <strong style={{ color: "var(--text-1)" }}>TissueAI</strong> is engineered natively in{" "}
              <strong style={{ color: "#f97316" }}>Rust</strong> on{" "}
              <strong style={{ color: "#f59e0b" }}>Tauri 2</strong>, combining{" "}
              <strong style={{ color: "#8b5cf6" }}>ONNX Runtime</strong> (YOLO/detection),{" "}
              <strong style={{ color: "#ef4444" }}>Burn ML</strong> (on-device YOLOX/SSD training), and{" "}
              <strong style={{ color: "#10b981" }}>llama.cpp</strong> + cloud LLM/MCP tooling inside one reproducible desktop workstation.
            </p>
          ) : (
            <p style={{ color: "var(--text-2)" }} className="text-[13px] leading-[1.8] text-justify">
              نرم‌افزار <strong style={{ color: "var(--text-1)" }}>TissueAI</strong> به‌صورت کاملاً بومی با زبان{" "}
              <strong style={{ color: "#f97316" }}>Rust</strong> و فریم‌ورک{" "}
              <strong style={{ color: "#f59e0b" }}>Tauri 2</strong> توسعه داده شده است و موتورهای{" "}
              <strong style={{ color: "#8b5cf6" }}>ONNX Runtime</strong> (شناسایی سلول)،{" "}
              <strong style={{ color: "#ef4444" }}>Burn ML</strong> (آموزش شبکه روی دستگاه) و{" "}
              <strong style={{ color: "#10b981" }}>llama.cpp</strong> را در یک میز کار دقیق پژوهشی و آموزشی یکپارچه می‌کند.
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            {[
              {
                icon: <Microscope size={15} className="text-[#32D5E8]" />,
                title: lang === "en" ? "WSI & Quantitative Pathology" : "اسلایدهای WSI و مورفومتری کمی",
                desc: lang === "en" ? "Pyramidal tile LRU cache, Otsu/Watershed segmentation, H&E deconvolution, skeleton graphs & OME-XML." : "کش هرمی WSI، بخش‌بندی بافت، جداسازی رنگ، گراف اسکلتی و خروجی استاندارد.",
              },
              {
                icon: <Cpu size={15} className="text-[#8b5cf6]" />,
                title: lang === "en" ? "On-Device AI & Training" : "هوش مصنوعی و آموزش بومی",
                desc: lang === "en" ? "ONNX CPU/DirectML detection, batch slide queues, and native Rust Burn dataset training." : "استنتاج ONNX با شتاب‌دهنده GPU، پردازش دسته‌ای و آموزش مدل با LabelMe.",
              },
              {
                icon: <Bot size={15} className="text-[#10b981]" />,
                title: lang === "en" ? "Agentic Chat & MCP Tools" : "دستیار هوشمند و سرورهای MCP",
                desc: lang === "en" ? "ROI-linked multimodal chat via local llama.cpp or 21+ keyring-secured cloud providers + MCP." : "ارسال برش ROI به چت با مدل محلی یا ۲۱ ارائه‌دهنده ابری امن و ابزارهای MCP.",
              },
              {
                icon: <Box size={15} className="text-[#f59e0b]" />,
                title: lang === "en" ? "3D Cellular & Anatomy Studios" : "استودیو سه‌بعدی سلول و آناتومی",
                desc: lang === "en" ? "WebGL2 3D cell workbench (gizmos, cross-section, µm ruler) and interactive Anatomy Atlas." : "محیط WebGL2 با گیزمو، برش مقطعی، خط‌کش میکرونی و اطلس تعاملی اندام‌ها.",
              },
            ].map((card) => (
              <div key={card.title} className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.05] flex items-start gap-2.5">
                <div className="mt-0.5 shrink-0">{card.icon}</div>
                <div>
                  <p className="text-xs font-semibold text-white">{card.title}</p>
                  <p className="text-[11px] text-white/55 mt-0.5 leading-relaxed">{card.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Research Disclaimer */}
        <div className="glass-card-static p-4 border border-amber-500/20 flex items-start gap-3" dir={lang === "fa" ? "rtl" : "ltr"}>
          <ShieldAlert size={18} className="text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed text-white/75">
            <strong className="text-amber-300 block mb-0.5">
              {lang === "en" ? "Research & Educational Use Notice" : "سلب مسئولیت پژوهشی و آموزشی"}
            </strong>
            {lang === "en"
              ? "TissueAI is designed for academic research, education, and computational histology prototyping. AI detections and LLM insights must always be independently verified by a qualified pathologist prior to any clinical decision."
              : "نرم‌افزار TissueAI برای اهداف پژوهشی، آموزشی و تحلیل محاسباتی بافت‌شناسی طراحی شده است. تمامی نتایج شناسایی و تحلیل هوش مصنوعی پیش از هرگونه تصمیم‌گیری بالینی باید به صورت مستقل توسط متخصص آسیب‌شناسی تایید شوند."}
          </div>
        </div>

        {/* Developer Card */}
        <div className="glass-card-static p-6">
          <div className="flex items-center gap-2 mb-5">
            <span style={{ color: "var(--text-4)" }} className="text-[10px] font-semibold tracking-widest uppercase">
              Development Team
            </span>
            <div className="flex-1 h-[1px]" style={{ background: "var(--border-2)" }} />
          </div>

          <div className="flex flex-wrap items-start gap-5">
            <div
              className="w-16 h-16 rounded-2xl flex items-center justify-center shrink-0"
              style={{
                background: "linear-gradient(135deg, rgba(50,213,232,0.2), rgba(139,92,246,0.15))",
                border: "1px solid rgba(50,213,232,0.22)",
              }}
            >
              <span style={{ color: "#32D5E8", fontSize: "24px", fontWeight: 700 }}>AF</span>
            </div>
            <div className="flex-1 min-w-[220px]">
              <h3 style={{ color: "var(--text-1)" }} className="text-[16px] font-semibold">
                Amirreza Mortazavi Fard <span className="text-xs font-normal text-white/50">(Amir Fard)</span>
              </h3>
              <p style={{ color: "var(--text-2)" }} className="text-[13px] mt-1">
                Full Stack Software Engineer • Computational Pathology & AI Systems
              </p>

              <div className="flex flex-wrap items-center gap-2.5 mt-4">
                <button
                  onClick={() => openUrl("https://t.me/reallyFard")}
                  className="btn-glass text-[12px] py-2 px-3 flex items-center gap-2 text-[#32D5E8]"
                >
                  <Send size={12} />
                  Telegram
                  <ExternalLink size={10} style={{ opacity: 0.6 }} />
                </button>
                <button
                  onClick={() => openUrl("mailto:mortazavi.a.stu@gmu.ac.ir")}
                  className="btn-glass text-[12px] py-2 px-3 flex items-center gap-2 text-[#32D5E8]"
                >
                  <Mail size={12} />
                  Email
                  <ExternalLink size={10} style={{ opacity: 0.6 }} />
                </button>
                <button onClick={handleCopyEmail} className="btn-glass text-[12px] py-2 px-3 flex items-center gap-1.5">
                  <Copy size={12} />
                  Copy Email
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Tech Stack & Collapsible Licenses */}
        <div className="glass-card-static p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span style={{ color: "var(--text-4)" }} className="text-[10px] font-semibold tracking-widest uppercase">
              Verified Technology Stack
            </span>
            <Link to="/settings" className="text-[11px] text-[#32D5E8] hover:underline">
              System Diagnostics &rarr;
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {TECH_STACK.map((t) => (
              <span
                key={t.label}
                className="badge"
                style={{ background: `${t.color}18`, color: t.color }}
              >
                {t.label}
              </span>
            ))}
          </div>

          <div className="pt-2 border-t border-white/[0.06]">
            <button
              onClick={() => setShowLicenses((v) => !v)}
              className="w-full flex items-center justify-between text-xs font-semibold text-white/80 hover:text-white py-1"
            >
              <span>Open-Source Licenses & Attributions ({LICENSES.length} Core Libraries)</span>
              {showLicenses ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {showLicenses && (
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                {LICENSES.map((lic) => (
                  <div key={lic.name} className="p-2.5 rounded-lg bg-white/[0.02] border border-white/[0.05] text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">{lic.name}</span>
                      <span className="badge badge-gray text-[9px] font-mono">{lic.license}</span>
                    </div>
                    <p className="text-[11px] text-white/50 mt-1">{lic.role}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="text-center pt-1 pb-4">
          <p style={{ color: "var(--text-5)" }} className="text-[11px] flex items-center justify-center gap-1.5">
            Crafted with <Heart size={10} style={{ color: "#ef4444" }} /> by Amir Fard
          </p>
          <p style={{ color: "var(--text-5)" }} className="text-[11px] mt-1 font-mono">
            TissueAI v{appVersion} &mdash; {new Date().getFullYear()}
          </p>
        </div>
      </div>
    </div>
  );
}
