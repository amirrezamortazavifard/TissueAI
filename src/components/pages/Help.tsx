import { useState, useMemo, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  BookOpen,
  Languages,
  Keyboard,
  Search,
  Microscope,
  Palette,
  Box,
  FileText,
  ChevronDown,
  ChevronRight,
  Bot,
  Layers,
  BrainCircuit,
  Compass,
  Network,
  Cpu,
  Heart,
  Wrench,
  ArrowRight,
  Mail,
  Send,
  Copy,
  X,
  ChevronsUpDown,
} from "lucide-react";
import { useAppSettings } from "../../hooks/useAppSettings";
import { useNotification } from "../../contexts/NotificationContext";
import { getSessionValue, setSessionValue } from "../../lib/workspaceSession";

type HelpCategory = "all" | "workspaces" | "ai" | "3d" | "troubleshooting";

interface HelpSection {
  id: string;
  category: Exclude<HelpCategory, "all">;
  route?: string;
  routeLabel?: string;
  routeLabelFa?: string;
  title: string;
  titleFa: string;
  keywords: string;
  icon: React.ReactNode;
  content: React.ReactNode;
  contentFa: React.ReactNode;
}

const sections: HelpSection[] = [
  {
    id: "overview",
    category: "workspaces",
    route: "/",
    routeLabel: "Go to Home",
    routeLabelFa: "رفتن به خانه",
    title: "Platform Overview & Case Workflow",
    titleFa: "آشنایی با پلتفرم و چرخه کار پروژه",
    keywords: "home project quick open slide command palette ctrl+p autosave overview",
    icon: <BookOpen size={15} />,
    content: (
      <div className="space-y-3 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }}>
        <p>
          <strong style={{ color: "var(--text-1)" }}>TissueAI</strong> is a Rust + Tauri 2 digital pathology workstation uniting pyramidal Whole Slide Imaging (WSI), ONNX vision models, quantitative morphometry, 3D cellular visualization, and local/cloud AI reasoning.
        </p>
        <ul className="space-y-1.5 ml-4 list-disc">
          <li><strong>Navigation:</strong> Use the left <strong>Sidebar</strong> or press <kbd className="badge badge-gray text-[10px]">Ctrl+P</kbd> anywhere to open the Command Palette and jump between modules or recent projects.</li>
          <li><strong>Quick Open Slide:</strong> From Home, click <strong>Open Slide</strong> to load any histology image directly into Detection, or open a Case directory to auto-track ROIs and enable background auto-save.</li>
          <li><strong>Bottom Status Bar:</strong> Displays your active Project, background Job Queue count, active Slide ROI count, selected AI Chat model, and ONNX Execution Provider.</li>
        </ul>
      </div>
    ),
    contentFa: (
      <div className="space-y-3 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }} dir="rtl">
        <p>
          <strong style={{ color: "var(--text-1)" }}>TissueAI</strong> یک ایستگاه کاری آسیب‌شناسی دیجیتال بر پایه Rust و Tauri 2 است که نمایش اسلایدهای WSI، مدل‌های بینایی ONNX، مورفومتری کمی، نمایش سه‌بعدی سلولی و هوش مصنوعی محلی/ابری را یکپارچه می‌کند.
        </p>
        <ul className="space-y-1.5 mr-4 list-disc">
          <li><strong>ناوبری سریع:</strong> از <strong>نوار کناری (Sidebar)</strong> استفاده کنید یا کلید <kbd className="badge badge-gray text-[10px]">Ctrl+P</kbd> را بزنید تا پالت دستورات باز شود و سریع به ابزارها یا پروژه‌های اخیر بروید.</li>
          <li><strong>باز کردن سریع اسلاید:</strong> از صفحه خانه با دکمه <strong>Open Slide</strong> اسلاید را مستقیماً به ابزار Detection بفرستید یا یک پروژه باز کنید تا ROIها و ذخیره خودکار فعال شوند.</li>
          <li><strong>نوار وضعیت پایین:</strong> پروژه فعال، صف پردازش، تعداد ROIهای فعلی، مدل چت فعال و موتور اجرای ONNX (CPU/GPU) را به‌صورت زنده نمایش می‌دهد.</li>
        </ul>
      </div>
    ),
  },
  {
    id: "agent-workspace",
    category: "ai",
    route: "/agent-workspace",
    routeLabel: "Open Agent Workspace",
    routeLabelFa: "باز کردن فضای عامل هوشمند",
    title: "Agent Workspace & AI Pathologist Chat",
    titleFa: "فضای کاری عامل هوشمند و چت پاتولوژی",
    keywords: "agent chat wsispotlight roi mcp web search markdown multimodal",
    icon: <Bot size={15} />,
    content: (
      <div className="space-y-3 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }}>
        <p>Combines an interactive WSI/ROI viewer on the left with a multimodal AI conversation workspace on the right (switchable between Split, Full Chat, and Full Slide modes).</p>
        <ul className="space-y-1.5 ml-4 list-disc">
          <li><strong>Send ROI to AI:</strong> Click any detected object badge or click <em>Send ROI Crop to AI</em> inside the Objects Table to attach the cropped cellular region directly to your prompt.</li>
          <li><strong>Spotlight Mode:</strong> Focus the viewport around a selected bounding box while dimming surrounding tissue.</li>
          <li><strong>MCP & Web Tools:</strong> Attach external Model Context Protocol servers (filesystem, search, custom scripts) or enable Web Search per conversation.</li>
        </ul>
      </div>
    ),
    contentFa: (
      <div className="space-y-3 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }} dir="rtl">
        <p>این بخش نمایشگر تعاملی اسلاید/WSI در سمت چپ را با چت هوش مصنوعی چندوجهی در سمت راست ترکیب می‌کند (با قابلیت تغییر چیدمان بین Split، چت تمام‌صفحه و اسلاید تمام‌صفحه).</p>
        <ul className="space-y-1.5 mr-4 list-disc">
          <li><strong>ارسال برش ROI به هوش مصنوعی:</strong> روی هر سلول شناسایی‌شده یا گزینه ارسال برش در جدول کلیک کنید تا تصویر همان ناحیه مستقیماً پیوست پیام شما شود.</li>
          <li><strong>حالت Spotlight:</strong> تمرکز بصری روی ناحیه انتخاب‌شده و تیره کردن نواحی اطراف برای بررسی دقیق مورفولوژی سلول.</li>
          <li><strong>ابزارهای MCP و جستجوی وب:</strong> می‌توانید سرورهای MCP و جستجوی وب را در نوار ابزار چت فعال یا محدود کنید.</li>
        </ul>
      </div>
    ),
  },
  {
    id: "detection",
    category: "workspaces",
    route: "/detection",
    routeLabel: "Open Detection",
    routeLabelFa: "باز کردن شناسایی اشیا",
    title: "Cell Object Detection (ONNX / YOLO)",
    titleFa: "شناسایی اشیا و سلول‌ها (ONNX / YOLO)",
    keywords: "detection yolo onnx confidence nms tiling roi export csv png",
    icon: <Microscope size={15} />,
    content: (
      <div className="space-y-3 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }}>
        <ol className="space-y-1.5 ml-4 list-decimal">
          <li>Open <strong>Detection</strong> from the Sidebar (or click <em>Open Slide</em> on Home).</li>
          <li>Select an <code>.onnx</code> model from your configured Models directory and tune Confidence / NMS IoU sliders.</li>
          <li>Load a slide image (supports drag-and-drop or file picker) and click <strong>Start Detection</strong>. Enable Tiling if analyzing high-resolution fields.</li>
          <li>Inspect per-class counts in the results panel, sync detections to the central <strong>ROI Manager</strong>, or export annotated PNG / CSV / JSON.</li>
        </ol>
      </div>
    ),
    contentFa: (
      <div className="space-y-3 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }} dir="rtl">
        <ol className="space-y-1.5 mr-4 list-decimal">
          <li>از منوی کناری وارد بخش <strong>Detection</strong> شوید (یا از صفحه خانه دکمه <em>Open Slide</em> را بزنید).</li>
          <li>مدل <code>.onnx</code> را انتخاب کرده و آستانه اطمینان (Confidence) و حذف هم‌پوشانی (NMS IoU) را تنظیم کنید.</li>
          <li>تصویر را بارگذاری کنید (با انتخاب فایل یا Drag &amp; Drop) و دکمه <strong>Start Detection</strong> را بزنید. برای تصاویر با وضوح بالا گزینه Tiling را فعال کنید.</li>
          <li>فراوانی کلاس‌ها را بررسی کرده، نتایج را به <strong>ROI Manager</strong> بفرستید یا خروجی PNG حاشیه‌نویسی‌شده / CSV / JSON بگیرید.</li>
        </ol>
      </div>
    ),
  },
  {
    id: "segmentation",
    category: "workspaces",
    route: "/segmentation",
    routeLabel: "Open Segmentation",
    routeLabelFa: "باز کردن سگمنتیشن",
    title: "Tissue Segmentation & Mask Tools",
    titleFa: "بخش‌بندی بافت و ماسک‌های سلولی",
    keywords: "segmentation threshold otsu smart seed polygon watershed morphology mask",
    icon: <Layers size={15} />,
    content: (
      <div className="space-y-3 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }}>
        <p>Interactive semantic & instance segmentation backed by Rust image processing:</p>
        <ul className="space-y-1.5 ml-4 list-disc">
          <li><strong>Auto & Manual Thresholding:</strong> Otsu automatic threshold or HSV/intensity manual slicing.</li>
          <li><strong>Smart Seeds & Polygon:</strong> Place foreground/background seeds or draw polygons and refine masks with Morphological Open/Close/Erode/Dilate.</li>
          <li><strong>Calibration & Export:</strong> Measure with calibrated <code>µm/px</code> scale, remove artifacts per component, and push regions to ROI Manager.</li>
        </ul>
      </div>
    ),
    contentFa: (
      <div className="space-y-3 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }} dir="rtl">
        <p>بخش‌بندی معنایی و موردی با موتور پردازش تصویر بومی Rust:</p>
        <ul className="space-y-1.5 mr-4 list-disc">
          <li><strong>آستانه‌گذاری خودکار و دستی:</strong> روش خودکار Otsu یا فیلتر دقیق HSV/روشنایی.</li>
          <li><strong>بذرهای هوشمند (Smart Seeds) و چندضلعی:</strong> مشخص کردن نقاط پیش‌زمینه/پس‌زمینه یا ترسیم چندضلعی و اصلاح ماسک با عملگرهای مورفولوژیک (Open/Close/Erode/Dilate).</li>
          <li><strong>کالیبراسیون و خروجی:</strong> اندازه‌گیری دقیق با مقیاس <code>µm/px</code>، حذف اشیای مزاحم و ارسال به مدیر ROI.</li>
        </ul>
      </div>
    ),
  },
  {
    id: "color-analysis",
    category: "workspaces",
    route: "/color-analysis",
    routeLabel: "Open Color Analysis",
    routeLabelFa: "باز کردن تحلیل رنگ",
    title: "Color & Stain Deconvolution",
    titleFa: "تحلیل رنگ و جداسازی رنگ‌آمیزی بافتی",
    keywords: "color stain deconvolution h&e dab pas giemsa kmeans heatmap inpaint",
    icon: <Palette size={15} />,
    content: (
      <div className="space-y-3 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {[
            { tag: "K-Means", desc: "Dominant color clustering and quantitative percentage breakdown" },
            { tag: "Deconvolution", desc: "Ruifrok stain separation for H&E, Masson Trichrome, PAS & Giemsa" },
            { tag: "Region ROI", desc: "Elliptical region inspection & HSV seed sampling" },
            { tag: "Replace / Isolate", desc: "Target stain isolation or artifact inpainting" },
          ].map((i) => (
            <div key={i.tag} className="p-2.5 rounded-lg" style={{ background: "var(--bg-2)" }}>
              <span className="badge badge-blue text-[10px] mb-1 inline-block">{i.tag}</span>
              <p className="text-[11px]">{i.desc}</p>
            </div>
          ))}
        </div>
      </div>
    ),
    contentFa: (
      <div className="space-y-3 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }} dir="rtl">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {[
            { tag: "K-Means", desc: "خوشه‌بندی رنگ‌های غالب و محاسبه درصد کمی هر رنگ" },
            { tag: "Deconvolution", desc: "جداسازی کانال‌های رنگ‌آمیزی H&E، تریکروم ماسون، PAS و گیمسا" },
            { tag: "ناحیه ROI", desc: "تحلیل ناحیه بیضی‌شکل و نمونه‌برداری دقیق رنگ با قطره‌چکان" },
            { tag: "جایگزینی و ترمیم", desc: "ایزوله‌سازی رنگ هدف یا حذف آرتیفکت با Inpainting" },
          ].map((i) => (
            <div key={i.tag} className="p-2.5 rounded-lg" style={{ background: "var(--bg-2)" }}>
              <span className="badge badge-blue text-[10px] mb-1 inline-block">{i.tag}</span>
              <p className="text-[11px]">{i.desc}</p>
            </div>
          ))}
        </div>
      </div>
    ),
  },
  {
    id: "trainable",
    category: "workspaces",
    route: "/trainable",
    routeLabel: "Open Trainable",
    routeLabelFa: "باز کردن آموزش مدل",
    title: "Trainable Classifier & Dataset Lab",
    titleFa: "آموزش اختصاصی مدل و برچسب‌گذاری (Burn ML)",
    keywords: "trainable train dataset labelme yolox ssd annotation burn",
    icon: <BrainCircuit size={15} />,
    content: (
      <div className="space-y-2.5 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }}>
        <p>Annotate cells/structures in LabelMe JSON format, train custom detection heads natively in Rust using <strong>Burn ML</strong> (YOLOX / SSD architectures), monitor epoch loss curves, and test inference directly on validation images.</p>
      </div>
    ),
    contentFa: (
      <div className="space-y-2.5 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }} dir="rtl">
        <p>تصاویر آزمایشگاهی را با فرمت LabelMe JSON برچسب‌گذاری کنید، مدل‌های تشخیص اختصاصی (معماری YOLOX / SSD) را به‌صورت بومی روی دستگاه با موتور <strong>Burn ML</strong> آموزش دهید، نمودار Loss را پایش کنید و روی اسلایدهای جدید تست بگیرید.</p>
      </div>
    ),
  },
  {
    id: "multislide",
    category: "workspaces",
    route: "/multi-slide",
    routeLabel: "Open Multi-Slide",
    routeLabelFa: "باز کردن پردازش دسته‌ای",
    title: "Multi-Slide Batch Processing",
    titleFa: "پردازش دسته‌ای چند اسلاید (Batch)",
    keywords: "batch multi-slide folder queue dashboard export csv",
    icon: <Layers size={15} />,
    content: (
      <div className="space-y-2.5 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }}>
        <p>Queue an entire cohort of pathology slides, pick your ONNX model and Execution Provider, monitor real-time ETA and per-slide progress, review aggregate class statistics in the Batch Dashboard modal, and export unified CSV or JSON reports.</p>
      </div>
    ),
    contentFa: (
      <div className="space-y-2.5 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }} dir="rtl">
        <p>یک پوشه کامل از اسلایدهای پاتولوژی را در صف پردازش بگذارید، مدل ONNX و موتور پردازش را مشخص کنید، پیشرفت زنده و ETA هر اسلاید را ببینید، آمار کل کوهورت را در داشبورد دسته‌ای مقایسه کنید و خروجی یکپارچه CSV یا JSON بگیرید.</p>
      </div>
    ),
  },
  {
    id: "editor",
    category: "workspaces",
    route: "/editor",
    routeLabel: "Open Image Editor",
    routeLabelFa: "باز کردن ویرایشگر تصویر",
    title: "Medical Image Editor (27 Tools & Layers)",
    titleFa: "ویرایشگر تخصصی تصویر پزشکی (۲۷ ابزار و لایه‌ها)",
    keywords: "editor layers blend modes brush filter scale bar measure cell counter stain",
    icon: <FileText size={15} />,
    content: (
      <div className="space-y-3 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }}>
        <p>A layered raster and quantitative pathology editor with <strong>27 interactive tools</strong> and multi-level Undo/Redo:</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {[
            "Select / Free Lasso / Magic Wand",
            "Brush / Pencil / Airbrush / Eraser",
            "Clone Stamp / Gradient / Fill",
            "Lines / Curves / Polygons / Shapes",
            "Measure Distance (µm / mm)",
            "Cell Counter & Annotation Pins",
            "Stain Region OD Analysis",
            "Burn Calibration Scale Bar",
            "Gaussian / Sharpen / Sobel / Median",
          ].map((tool) => (
            <div key={tool} className="flex items-center gap-2 p-2 rounded-lg" style={{ background: "var(--bg-2)" }}>
              <div className="w-1.5 h-1.5 rounded-full shrink-0 bg-[#32D5E8]" />
              <span className="text-[11px]">{tool}</span>
            </div>
          ))}
        </div>
      </div>
    ),
    contentFa: (
      <div className="space-y-3 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }} dir="rtl">
        <p>ویرایشگر لایه‌بندی‌شده پیکسلی و ابزارهای آسیب‌شناسی کمی شامل <strong>۲۷ ابزار تعاملی</strong> و پشتیبانی از چند سطح Undo/Redo:</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {[
            "انتخاب / کمند آزاد / چوب جادویی",
            "قلم‌مو / مداد / ایربراش / پاک‌کن",
            "مهر کپی / گرادیانت / سطل رنگ",
            "خط / منحنی / چندضلعی / اشکال",
            "اندازه‌گیری فاصله (µm / mm)",
            "شمارنده دستی سلول و پین یادداشت",
            "تحلیل چگالی نوری رنگ (Stain OD)",
            "حک نوار مقیاس کالیبره‌شده",
            "فیلترهای Blur / Sharpen / Sobel / Median",
          ].map((tool) => (
            <div key={tool} className="flex items-center gap-2 p-2 rounded-lg" style={{ background: "var(--bg-2)" }}>
              <div className="w-1.5 h-1.5 rounded-full shrink-0 bg-[#32D5E8]" />
              <span className="text-[11px]">{tool}</span>
            </div>
          ))}
        </div>
      </div>
    ),
  },
  {
    id: "spatial",
    category: "workspaces",
    route: "/spatial-analysis",
    routeLabel: "Open Spatial Analysis",
    routeLabelFa: "باز کردن تحلیل مکانی",
    title: "Spatial Analysis & Slide Registration",
    titleFa: "تحلیل مکانی و هم‌ترازی چنداسلایدی (Registration)",
    keywords: "spatial colocalization pearson manders costes directionality rose alignment registration",
    icon: <Compass size={15} />,
    content: (
      <div className="space-y-2.5 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }}>
        <p>Compute stain/channel <strong>Colocalization</strong> (Pearson PCC, Manders M1/M2, Costes threshold & Cytofluorogram scatter), quantify stromal fiber <strong>Directionality & Anisotropy</strong> (Rose Plot), and perform affine <strong>Multi-Image Registration</strong> with checkerboard comparison.</p>
      </div>
    ),
    contentFa: (
      <div className="space-y-2.5 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }} dir="rtl">
        <p>محاسبه <strong>هم‌مکانی رنگ‌ها (Colocalization)</strong> با شاخص‌های Pearson PCC، Manders M1/M2 و نمودار Cytofluorogram، تحلیل <strong>جهت‌گیری فیبرها</strong> (Rose Plot) و <strong>هم‌ترازی دو اسلاید متوالی (Registration)</strong> با نمای شطرنجی و تفاوت پیکسلی.</p>
      </div>
    ),
  },
  {
    id: "morphometry",
    category: "workspaces",
    route: "/morphometry",
    routeLabel: "Open Morphometry",
    routeLabelFa: "باز کردن مورفومتری و گزارش",
    title: "Morphometry, Skeleton Graphs & Synoptic Reports",
    titleFa: "مورفومتری، گراف اسکلتی و گزارش‌سازی علمی",
    keywords: "morphometry skeleton branch tortuosity watershed circularity report ome-xml csv",
    icon: <Network size={15} />,
    content: (
      <div className="space-y-2.5 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }}>
        <p>Extract vascular/neural <strong>Skeleton Branch Graphs</strong> (length, junctions, tortuosity), run <strong>Watershed Nuclear Morphometry</strong> (area µm², circularity, density/mm²), and generate audit-trailed Markdown / HTML Pathology Reports or OME-XML / CSV ROI exports.</p>
      </div>
    ),
    contentFa: (
      <div className="space-y-2.5 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }} dir="rtl">
        <p>استخراج <strong>گراف انشعابات و اسکلت‌بندی عروق/رشته‌ها</strong> (طول، انشعاب، پیچ‌خوردگی)، تحلیل <strong>مورفومتری هسته‌ها با Watershed</strong> (مساحت بر حسب µm²، گردی، تراکم در mm²) و تولید گزارش خودکار آسیب‌شناسی (Markdown / HTML / OME-XML / CSV).</p>
      </div>
    ),
  },
  {
    id: "llm-mcp",
    category: "ai",
    route: "/llm",
    routeLabel: "Open Model & MCP Manager",
    routeLabelFa: "باز کردن مدیر مدل‌ها و MCP",
    title: "Model & MCP Manager (GGUF, Cloud APIs, ONNX, MCP)",
    titleFa: "مدیریت یکپارچه مدل‌های LLM، کلیدهای API، ONNX و MCP",
    keywords: "llm gguf huggingface openai gemini anthropic mcp keyring server",
    icon: <Cpu size={15} />,
    content: (
      <div className="space-y-2.5 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }}>
        <ul className="space-y-1.5 ml-4 list-disc">
          <li><strong>Cloud Providers:</strong> Store API keys securely in your OS Keyring for OpenAI, Google Gemini, Anthropic, Groq, OpenRouter, or custom OpenAI-compatible URLs and verify them with live Test Connection.</li>
          <li><strong>Local Engine & Hub:</strong> Download GGUF weights from HuggingFace, auto-tune VRAM layers, run local <code>llama-server</code>, or monitor LAN clients in <code>/llm/monitoring</code>.</li>
          <li><strong>MCP Servers Tab:</strong> Manage stdio/HTTP tool servers via form, preset gallery, or raw JSON config import.</li>
        </ul>
      </div>
    ),
    contentFa: (
      <div className="space-y-2.5 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }} dir="rtl">
        <ul className="space-y-1.5 mr-4 list-disc">
          <li><strong>ارائه‌دهندگان ابری:</strong> ذخیره امن کلیدهای API در Keyring سیستم‌عامل برای OpenAI، Gemini، Anthropic و سایر سرویس‌ها همراه با دکمه تست اتصال واقعی.</li>
          <li><strong>موتور محلی و هاب GGUF:</strong> جستجو و دانلود مدل از HuggingFace، تنظیم هوشمند لایه‌های GPU و اجرای سرور محلی <code>llama-server</code> یا مانیتورینگ کاربران شبکه.</li>
          <li><strong>تب سرورهای MCP:</strong> مدیریت سرورهای ابزار هوش مصنوعی از طریق فرم، گالری پیش‌فرض یا ایمپورت مستقیم JSON.</li>
        </ul>
      </div>
    ),
  },
  {
    id: "3d-viewer",
    category: "3d",
    route: "/three",
    routeLabel: "Open 3D Viewer",
    routeLabelFa: "باز کردن نمایشگر سه‌بعدی",
    title: "3D Cellular Viewer & Anatomy Atelier",
    titleFa: "نمایشگر سه‌بعدی سلولی و اطلس آناتومی",
    keywords: "3d viewer gizmo clipping cross section ruler micron anatomy atlas organ quiz notes",
    icon: <Box size={15} />,
    content: (
      <div className="space-y-4 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }}>
        <p>Inspect procedural cellular structures (Erythrocyte, Neuron, Hepatocyte, Mitochondrion, Nucleus, etc.) or import OBJ/STL/glTF meshes:</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {[
            { title: "Transform Gizmo", detail: "Select any cell & switch Move (W) / Rotate (E) / Scale (R)" },
            { title: "Cross-Section Plane", detail: "Real-time clipping plane along X/Y/Z axis to inspect internal organelles" },
            { title: "3D Distance Ruler (µm)", detail: "Click two surface points in the scene to measure physical distance" },
            { title: "Anatomy Atelier (/anatomy)", detail: "Explore 3D human organs, histological cards, interactive quizzes & saved notes" },
          ].map((item) => (
            <div key={item.title} className="p-2.5 rounded-lg" style={{ background: "var(--bg-2)" }}>
              <p className="text-xs font-semibold text-white">{item.title}</p>
              <p className="text-[11px] mt-0.5">{item.detail}</p>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2 pt-1">
          <Link to="/anatomy" className="btn-glass text-xs py-1.5 px-3 flex items-center gap-1.5">
            <Heart size={12} className="text-rose-400" />
            Open Anatomy Atelier &rarr;
          </Link>
        </div>
      </div>
    ),
    contentFa: (
      <div className="space-y-4 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }} dir="rtl">
        <p>ساختارهای سلولی سه‌بعدی (گلبول قرمز، نورون، هپاتوسیت، میتوکندری، هسته و...) را بررسی کنید یا مدل‌های OBJ/STL/glTF را وارد کنید:</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {[
            { title: "گیزمو تغییر فرم (Transform Gizmo)", detail: "انتخاب هر اندامک و تغییر وضعیت بین جابه‌جایی (W)، چرخش (E) و مقیاس (R)" },
            { title: "برش مقطعی (Cross-Section)", detail: "ایجاد صفحه برش زنده در محور X/Y/Z برای دیدن ساختار داخلی" },
            { title: "خط‌کش سه‌بعدی (µm)", detail: "کلیک روی دو نقطه در صحنه سه‌بعدی برای اندازه‌گیری فاصله واقعی" },
            { title: "اطلس آناتومی (/anatomy)", detail: "مرور اندام‌های سه‌بعدی بدن، نماهای بافت‌شناسی، آزمون تعاملی و یادداشت‌های شخصی" },
          ].map((item) => (
            <div key={item.title} className="p-2.5 rounded-lg" style={{ background: "var(--bg-2)" }}>
              <p className="text-xs font-semibold text-white">{item.title}</p>
              <p className="text-[11px] mt-0.5">{item.detail}</p>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2 pt-1">
          <Link to="/anatomy" className="btn-glass text-xs py-1.5 px-3 flex items-center gap-1.5">
            <Heart size={12} className="text-rose-400" />
            باز کردن اطلس آناتومی &larr;
          </Link>
        </div>
      </div>
    ),
  },
  {
    id: "troubleshooting",
    category: "troubleshooting",
    route: "/settings",
    routeLabel: "Open Diagnostics",
    routeLabelFa: "باز کردن عیب‌یابی",
    title: "Troubleshooting & Workflow Recipes",
    titleFa: "عیب‌یابی سریع و راه‌حل خطاهای رایج",
    keywords: "troubleshooting error api key non iso-8859-1 localhost 8080 vram cache out of memory",
    icon: <Wrench size={15} />,
    content: (
      <div className="space-y-3 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }}>
        <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
          <p className="text-xs font-semibold text-white">• API Key or Header Errors (e.g. non-ISO-8859-1 or masked key)</p>
          <p className="text-xs mt-1">Ensure you copy only ASCII characters without leading/trailing whitespace. Use the <strong>Test</strong> button in Cloud Providers to confirm OS Keyring resolution and endpoint reachability.</p>
        </div>
        <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
          <p className="text-xs font-semibold text-white">• Local llama.cpp Connection Refused (localhost:8080)</p>
          <p className="text-xs mt-1">Local inference runs on demand. Open <strong>Model & MCP Manager → Local Engine</strong>, select your downloaded GGUF file, and click <strong>Launch</strong> before testing or chatting locally.</p>
        </div>
        <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
          <p className="text-xs font-semibold text-white">• High RAM Usage on Large WSI Slides</p>
          <p className="text-xs mt-1">Adjust the <strong>WSI Tile Cache Budget</strong> or click <strong>Clear Cache</strong> inside <em>Settings → Hardware & WSI</em>.</p>
        </div>
      </div>
    ),
    contentFa: (
      <div className="space-y-3 text-[13px] leading-[1.8]" style={{ color: "var(--text-2)" }} dir="rtl">
        <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
          <p className="text-xs font-semibold text-white">• خطای کلید API یا کاراکترهای غیرمجاز هدر</p>
          <p className="text-xs mt-1">مطمئن شوید کلید API شامل کاراکتر فارسی یا فاصله اضافی نیست. با دکمه <strong>Test</strong> در تب ارائه‌دهندگان ابری، سلامت Keyring و اتصال واقعی را بررسی کنید.</p>
        </div>
        <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
          <p className="text-xs font-semibold text-white">• خطای عدم اتصال به سرور محلی (localhost:8080)</p>
          <p className="text-xs mt-1">سرور محلی برای صرفه‌جویی در RAM خاموش است. ابتدا در <strong>Model Manager → Local Engine</strong> یک مدل GGUF انتخاب کرده و دکمه <strong>Launch</strong> را بزنید.</p>
        </div>
        <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
          <p className="text-xs font-semibold text-white">• مصرف بالای حافظه در اسلایدهای بزرگ WSI</p>
          <p className="text-xs mt-1">از بخش <em>Settings → Hardware &amp; WSI</em> سقف <strong>WSI Tile Cache</strong> را کاهش دهید یا دکمه <strong>Clear Cache</strong> را بزنید.</p>
        </div>
      </div>
    ),
  },
];

const SHORTCUT_GROUPS = [
  {
    group: "Global",
    groupFa: "سراسری",
    items: [
      { key: "Ctrl + P", action: "Open Command Palette", actionFa: "پالت دستورات سراسری" },
      { key: "Ctrl + K", action: "Quick Palette / Chat Search", actionFa: "پالت سریع / جستجوی چت" },
      { key: "Ctrl + S", action: "Save Active Case / Document", actionFa: "ذخیره پروژه یا تصویر فعال" },
    ],
  },
  {
    group: "Image Editor",
    groupFa: "ویرایشگر تصویر",
    items: [
      { key: "Ctrl + Z / Y", action: "Undo / Redo", actionFa: "بازگشت / بازانجام" },
      { key: "Ctrl + Shift + N / J / E", action: "New / Duplicate / Merge Layer", actionFa: "لایه جدید / تکثیر / ادغام" },
      { key: "Space + Drag", action: "Pan Canvas", actionFa: "جابه‌جایی بوم" },
      { key: "Ctrl + 0 / 1", action: "Fit Screen / 100% Pixels", actionFa: "تطبیق با صفحه / مقیاس ۱۰۰٪" },
    ],
  },
  {
    group: "3D Cellular Viewer",
    groupFa: "نمایشگر سه‌بعدی",
    items: [
      { key: "WASD / Q E", action: "Move Selected Object", actionFa: "حرکت شیء انتخاب‌شده" },
      { key: "1 - 6", action: "Camera Presets (Front..Bottom)", actionFa: "نمای سریع دوربین (۱ تا ۶)" },
      { key: "F", action: "Frame / Reset Camera", actionFa: "تنظیم خودکار دوربین روی مدل" },
      { key: "Del", action: "Remove Selected Object", actionFa: "حذف شیء انتخاب‌شده" },
    ],
  },
];

function CollapsibleSection({
  section,
  lang,
  open,
  onToggle,
}: {
  section: HelpSection;
  lang: "en" | "fa";
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="glass-card-static overflow-hidden">
      <button
        onClick={onToggle}
        className="w-full flex items-center gap-3 p-4 text-left transition-colors"
        style={{ background: open ? "var(--bg-2)" : "transparent" }}
      >
        <div
          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
          style={{
            background: "linear-gradient(135deg, rgba(50,213,232,0.18), rgba(91,168,245,0.06))",
            color: "#32D5E8",
          }}
        >
          {section.icon}
        </div>
        <span style={{ color: "var(--text-1)" }} className="text-[14px] font-semibold flex-1">
          {lang === "en" ? section.title : section.titleFa}
        </span>
        {section.route && (
          <Link
            to={section.route}
            onClick={(e) => e.stopPropagation()}
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-white/[0.04] hover:bg-[#32D5E8]/15 text-[#32D5E8] border border-white/[0.07] transition-colors"
          >
            <span>{lang === "en" ? section.routeLabel : section.routeLabelFa}</span>
            <ArrowRight size={11} />
          </Link>
        )}
        {open ? <ChevronDown size={14} style={{ color: "var(--text-4)" }} /> : <ChevronRight size={14} style={{ color: "var(--text-4)" }} />}
      </button>
      {open && (
        <div className="px-5 pb-5 pt-1 animate-fade-in">
          <div className="h-[1px] mb-4" style={{ background: "var(--border-2)" }} />
          {lang === "en" ? section.content : section.contentFa}
        </div>
      )}
    </div>
  );
}

interface HelpSessionState {
  category: HelpCategory;
  query: string;
  openIds: string[];
}

export default function Help() {
  const globalLang = useAppSettings((s) => s.settings.language);
  const notif = useNotification();
  const initialSession = useRef(
    getSessionValue<Partial<HelpSessionState>>("page:help", {})
  ).current;
  const [lang, setLang] = useState<"en" | "fa">(globalLang === "fa" ? "fa" : "en");
  const [category, setCategory] = useState<HelpCategory>(
    () => initialSession.category ?? "all"
  );
  const [query, setQuery] = useState<string>(() => initialSession.query ?? "");
  const [openIds, setOpenIds] = useState<Set<string>>(
    () => new Set(initialSession.openIds ?? ["overview"])
  );

  useEffect(() => {
    setSessionValue<HelpSessionState>("page:help", {
      category,
      query,
      openIds: Array.from(openIds),
    });
  }, [category, query, openIds]);

  useEffect(() => {
    setLang(globalLang === "fa" ? "fa" : "en");
  }, [globalLang]);

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sections.filter((sec) => {
      if (category !== "all" && sec.category !== category) return false;
      if (!q) return true;
      return (
        sec.title.toLowerCase().includes(q) ||
        sec.titleFa.toLowerCase().includes(q) ||
        sec.keywords.toLowerCase().includes(q)
      );
    });
  }, [category, query]);

  const toggleId = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allExpanded = filteredSections.length > 0 && filteredSections.every((s) => openIds.has(s.id));

  const toggleAll = () => {
    if (allExpanded) {
      setOpenIds(new Set());
    } else {
      setOpenIds(new Set(filteredSections.map((s) => s.id)));
    }
  };

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText("mortazavi.a.stu@gmu.ac.ir");
      notif.success(lang === "en" ? "Support email copied." : "ایمیل پشتیبانی کپی شد.");
    } catch {}
  };

  return (
    <div className="flex-1 overflow-y-auto relative page-enter">
      <div className="max-w-[860px] mx-auto px-6 py-8 space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
          <div>
            <span className="badge badge-blue text-[10px] font-mono uppercase tracking-wider">
              {lang === "en" ? "Documentation & Recipes" : "مستندات و راهنمای عملی"}
            </span>
            <h1 style={{ color: "var(--text-1)" }} className="text-[26px] font-bold leading-tight tracking-tight mt-1">
              {lang === "en" ? "Help & Interactive User Guide" : "راهنمای جامع کاربری TissueAI"}
            </h1>
            <p style={{ color: "var(--text-3)" }} className="text-[13px] mt-1">
              {lang === "en"
                ? "Complete reference for all 12 pathology modules, AI agents, 3D tools, and troubleshooting"
                : "مرجع کامل ۱۲ ماژول پاتولوژی، عامل هوش مصنوعی، ابزارهای سه‌بعدی و عیب‌یابی سریع"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={toggleAll} className="btn-glass flex items-center gap-1.5 text-xs py-2 px-3">
              <ChevronsUpDown size={13} />
              {allExpanded ? (lang === "en" ? "Collapse All" : "بستن همه") : lang === "en" ? "Expand All" : "باز کردن همه"}
            </button>
            <button
              onClick={() => setLang(lang === "en" ? "fa" : "en")}
              className="btn-accent flex items-center gap-2 text-xs py-2 px-3.5"
            >
              <Languages size={14} />
              {lang === "en" ? "فارسی" : "English"}
            </button>
          </div>
        </div>

        {/* Search & Category Filters */}
        <div className="space-y-3">
          <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08] focus-within:border-[#32D5E8]/40 transition-colors">
            <Search size={14} className="text-[#8998AE]" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (e.target.value.trim()) {
                  setOpenIds(new Set(sections.map((s) => s.id)));
                }
              }}
              placeholder={
                lang === "en"
                  ? "Search modules, stains, ONNX, MCP, 3D gizmos, or error solutions..."
                  : "جستجو بین ابزارها، رنگ‌آمیزی، ONNX، MCP، ابزار سه‌بعدی یا رفع خطاها..."
              }
              dir={lang === "fa" ? "rtl" : "ltr"}
              className="flex-1 bg-transparent text-xs text-white placeholder:text-white/35 outline-none"
            />
            {query && (
              <button onClick={() => setQuery("")} className="text-white/40 hover:text-white">
                <X size={13} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5" dir={lang === "fa" ? "rtl" : "ltr"}>
            {[
              { id: "all", label: "All Guides", labelFa: "همه راهنماها" },
              { id: "workspaces", label: "Image & Morphometry", labelFa: "تصویر و مورفومتری" },
              { id: "ai", label: "AI, Agent & MCP", labelFa: "هوش مصنوعی و MCP" },
              { id: "3d", label: "3D & Anatomy", labelFa: "سه‌بعدی و آناتومی" },
              { id: "troubleshooting", label: "Troubleshooting", labelFa: "عیب‌یابی" },
            ].map((chip) => (
              <button
                key={chip.id}
                onClick={() => setCategory(chip.id as HelpCategory)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  category === chip.id
                    ? "bg-[#32D5E8]/15 border-[#32D5E8]/35 text-[#32D5E8]"
                    : "bg-white/[0.02] border-white/[0.06] text-white/60 hover:text-white"
                }`}
              >
                {lang === "en" ? chip.label : chip.labelFa}
              </button>
            ))}
          </div>
        </div>

        {/* Guide Cards */}
        <div className="space-y-2.5" dir={lang === "fa" ? "rtl" : "ltr"}>
          {filteredSections.length === 0 ? (
            <div className="glass-card-static p-8 text-center text-xs text-white/50">
              {lang === "en"
                ? "No guide sections match your search. Try another keyword."
                : "موردی مطابق جستجوی شما یافت نشد."}
            </div>
          ) : (
            filteredSections.map((section) => (
              <CollapsibleSection
                key={section.id}
                section={section}
                lang={lang}
                open={openIds.has(section.id)}
                onToggle={() => toggleId(section.id)}
              />
            ))
          )}
        </div>

        {/* Categorized Keyboard Shortcuts */}
        <div className="glass-card-static p-5 space-y-4" dir={lang === "fa" ? "rtl" : "ltr"}>
          <div className="flex items-center gap-2">
            <Keyboard size={15} style={{ color: "#32D5E8" }} />
            <span style={{ color: "var(--text-1)" }} className="text-xs font-bold tracking-wider uppercase">
              {lang === "en" ? "Keyboard Shortcuts Matrix" : "جدول جامع میانبرهای صفحه‌کلید"}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {SHORTCUT_GROUPS.map((grp) => (
              <div key={grp.group} className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.05] space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#32D5E8]">
                  {lang === "en" ? grp.group : grp.groupFa}
                </p>
                <div className="space-y-1.5">
                  {grp.items.map((s) => (
                    <div key={s.key} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-white/75 truncate">{lang === "en" ? s.action : s.actionFa}</span>
                      <kbd className="badge badge-gray text-[10px] font-mono shrink-0">{s.key}</kbd>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Support Footer */}
        <div className="glass-card-static p-5 flex flex-wrap items-center justify-between gap-3" dir={lang === "fa" ? "rtl" : "ltr"}>
          <div>
            <p className="text-sm font-semibold text-white">
              {lang === "en" ? "Technical Support & Bug Reports" : "پشتیبانی فنی و گزارش خطا"}
            </p>
            <p className="text-xs text-white/50 mt-0.5">
              {lang === "en"
                ? "Need help? Copy your diagnostic bundle in Settings before reaching out."
                : "برای پیگیری سریع‌تر خطاها می‌توانید بسته تشخیصی را از بخش تنظیمات کپی کنید."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={handleCopyEmail} className="btn-glass text-xs py-2 px-3 flex items-center gap-1.5">
              <Copy size={12} />
              mortazavi.a.stu@gmu.ac.ir
            </button>
            <button
              onClick={() => openUrl("mailto:mortazavi.a.stu@gmu.ac.ir")}
              className="btn-glass text-xs py-2 px-3 flex items-center gap-1.5 text-[#32D5E8]"
            >
              <Mail size={12} />
              Email
            </button>
            <button
              onClick={() => openUrl("https://t.me/reallyFard")}
              className="btn-glass text-xs py-2 px-3 flex items-center gap-1.5 text-[#32D5E8]"
            >
              <Send size={12} />
              @reallyFard
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
