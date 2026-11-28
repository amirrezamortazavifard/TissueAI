<div align="center">

<img src="./public/logo.svg" alt="TissueAI Logo" width="100" height="100" />

# TissueAI

**Digital Pathology, Whole Slide Imaging (WSI), Quantitative Morphometry & Multimodal AI Workstation**

[![Release](https://img.shields.io/badge/release-v1.0.1-32D5E8.svg?style=flat-square)](https://github.com/amirrezamortazavifard/TissueAI/releases)
[![Tauri 2](https://img.shields.io/badge/Tauri-v2-FFC107.svg?style=flat-square&logo=tauri)](https://tauri.app/)
[![Rust](https://img.shields.io/badge/Rust-Native%20Core-DEA584.svg?style=flat-square&logo=rust)](https://www.rust-lang.org/)
[![ONNX Runtime](https://img.shields.io/badge/ONNX%20Runtime-CPU%20%2F%20DirectML-8B5CF6.svg?style=flat-square)](https://onnxruntime.ai/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB.svg?style=flat-square&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6.svg?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![License](https://img.shields.io/badge/Research%20%26%20Educational-Use-blue.svg?style=flat-square)](#research-use--privacy)

[Overview](#overview) • [Key Modules](#key-modules) • [Bundled AI Model](#bundled-ai-model) • [Architecture](#architecture) • [Keyboard Shortcuts](#keyboard-shortcuts) • [Installation & Build](#installation--build)


<br />

<img src="./public/banner.jpg" alt="TissueAI — Digital Pathology Workstation Banner" width="100%" />

</div>

---

## Overview

**TissueAI** is an offline-first desktop workstation engineered in **Rust**, **Tauri 2**, and **React 19** for pathologists, histology researchers, and biomedical laboratories. It unifies pyramidal Whole Slide Imaging (WSI), ONNX neural detection, stain deconvolution, quantitative morphometry, on-device model training (`Burn ML`), interactive 3D cellular visualization, and an integrated local/cloud AI Pathology Copilot (`llama.cpp` + MCP) inside a single reproducible workspace.

Sensitive patient slides, ROI annotations, and API credentials stay strictly local — ONNX models run locally (CPU or GPU/DirectML), while cloud API keys are stored encrypted inside your **OS Keyring**.

---

## Key Modules

### 🔬 1. Cell Object Detection & Multi-Slide Batch Processing
- **Bundled Neural Model Ready Out-of-the-Box**: Ships with `brain_cerebellum_purkinje_v1.onnx` pre-packaged inside the desktop installer and automatically seeded into your models workspace on first launch.
- **ONNX Runtime Acceleration**: Supports Universal CPU and GPU/DirectML execution providers with configurable Confidence & NMS IoU thresholds, tiled inference for large fields, and direct sync to the central ROI Manager.
- **Multi-Slide Cohort Batch (`/multi-slide`)**: Queue whole directories of histology slides, monitor live ETA/progress per slide, compare cohort metrics in the Batch Dashboard, and export CSV/JSON reports.

### 🤖 2. Agent Workspace & Multimodal AI Chat (`/agent-workspace`)
- **Split-View WSI + AI Copilot**: Pan and zoom WSI slides alongside persistent multi-session AI conversations (switchable between Split, Full Chat, and Full Slide layouts).
- **Direct ROI Cropping to AI**: Spotlight individual cellular detections or send ROI crops straight into the prompt for AI-assisted morphological analysis.
- **Local & Cloud Flexibility**: Run quantized GGUF models locally via `llama.cpp` or connect 21+ cloud providers (OpenAI, Google Gemini, Anthropic, Groq, Mistral, xAI, OpenRouter, Azure OpenAI, custom OpenAI-compatible endpoints) with live connection testing.
- **Model & MCP Manager (`/llm`)**: Unified hub for Cloud Providers, Local GGUF Hub (HuggingFace search & download), Pathology ONNX Inspector, MCP Servers (stdio/HTTP + JSON import), and LAN/Usage Monitoring (`/llm/monitoring`).

### 🧬 3. Tissue Segmentation & Stain Color Analysis
- **Segmentation (`/segmentation`)**: Automatic Otsu thresholding, manual HSV/intensity slicing, Smart Seeds foreground/background growing, manual polygon drawing, morphological Open/Close/Erode/Dilate, and calibrated `µm/px` object measurements.
- **Color & Stain Deconvolution (`/color-analysis`)**: Ruifrok-Johnston matrix separation (`H&E`, `Masson's Trichrome`, `PAS`, `Giemsa`), K-Means color clustering, elliptical Region ROI analysis, centroid heatmaps, and mean-value artifact inpainting.

### 🖌️ 4. Medical Image Editor (`/editor`)
- **27 Interactive Canvas & Pathology Tools**: Multi-layer compositing with blend modes, brushes, lasso/magic wand, clone stamp, filters (`Gaussian`, `Unsharp`, `Sobel`, `Median`), calibrated distance measurement (`µm`/`mm`), manual Cell Counter, Annotation Pins, Stain OD region analysis, and Scale Bar burning.

### 📐 5. Spatial Analysis, Registration & Morphometry
- **Spatial Analysis (`/spatial-analysis`)**: Channel colocalization (`Pearson PCC`, `Manders M1/M2`, `Costes threshold`, Cytofluorogram), stromal fiber directionality (`Rose Plot` & anisotropy), and affine multi-image registration with checkerboard/difference inspection.
- **Morphometry & Reports (`/morphometry`)**: Medial-axis branch skeletonization (length, junctions, tortuosity), Watershed nuclear morphometry (area `µm²`, circularity, cell density/mm²), and audit-trailed Markdown / HTML / OME-XML / CSV report generation.

### 🧪 6. Trainable Classifier Studio (`/trainable`)
- **Native Rust Training**: Interactive LabelMe polygon/box annotation studio paired with on-device **Burn ML 0.21** training (`YOLOX` / `SSD`), live loss curves, and instant validation inference.

### 🧊 7. 3D Cellular Viewer & Anatomy Atelier (`/three` & `/anatomy`)
- **3D Cellular Workbench**: WebGL2 procedural organelles & cells (Erythrocyte, Neuron, Hepatocyte, Myocyte, etc.) + custom `OBJ`/`STL`/`glTF` import, Transform Gizmo (`Move`/`Rotate`/`Scale`), X/Y/Z Cross-Section clipping plane, 3D `µm` Distance Ruler, and 3D annotation pins.
- **Anatomy Atelier**: Interactive 3D human organs library with bookmarks, microscopic tissue cards, dynamic per-organ histology quizzes, and persistent study notes.

### ⚙️ 8. Unified Settings, System Diagnostics & Bilingual Help
- **Global Command Palette (`Ctrl+P`)**: Instant navigation across all modules, Model Manager tabs, and recent projects.
- **Unified Settings & Diagnostics (`/settings`)**: Live theme, accent color, font scale, default slide calibration (`µm/px`), dynamic WSI pyramidal tile cache budget & hit-rate telemetry (`Clear Cache`), background case auto-save interval, JSON config import/export, and subsystem health checks.

---

## Bundled & Standalone ONNX Models

Starting with **v1.0.1**, the desktop installers (**Windows** `.exe`/`.msi`, **macOS Apple Silicon** `.dmg`, and **Linux** `.AppImage`/`.deb`/`.rpm`) include the pre-trained cerebellum histology detector inside `models/detect/`.

You can also download standalone ONNX model weights directly from the dedicated **[ONNX Vision Models Release (`onnx-models-v1`)](https://github.com/amirrezamortazavifard/TissueAI/releases/tag/onnx-models-v1)**:

| Model Filename | Size | SHA-256 | Default Destination |
| :--- | :---: | :--- | :--- |
| `brain_cerebellum_purkinje_v1.onnx` | ~96.76 MiB (`101,457,998` bytes) | `7643766B7ED66548957BDA90916A8989E106B18191AB6945DA9C0E89ABB07D55` | `<AppData>/TissueAI/models/detect/` |

On first startup, TissueAI automatically detects and seeds bundled `.onnx` weights into your writable application data `models/detect/` folder (Windows: `%APPDATA%\TissueAI\models\detect\`, macOS: `~/Library/Application Support/TissueAI/models/detect/`, Linux: `~/.local/share/TissueAI/models/detect/`) so **Cell Detection**, **Multi-Slide Batch**, and **Pathology ONNX Inspector** work immediately after installation.

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│                   Frontend (React 19 + TypeScript)                   │
│   Tailwind CSS • Zustand • Radix UI • Three.js / R3F • Vercel AI SDK │
└─────────────────────────────────┬────────────────────────────────────┘
                                  │ Tauri 2 Typed IPC Commands & Events
┌─────────────────────────────────▼────────────────────────────────────┐
│                       Native Backend (Rust)                          │
│  ├── WSI Pyramidal Engine & LRU Cache    ├── ONNX Runtime (CPU/DML)  │
│  ├── Burn ML 0.21 Trainer (YOLOX/SSD)    ├── Ruifrok Stain & Color   │
│  ├── Spatial Colocalization & Registration├── Skeleton & Watershed   │
│  ├── llama.cpp Server + Axum LAN Proxy   ├── MCP Client (stdio/HTTP) │
│  └── OS Keyring Vault + Project / ROI / Workflow Audit Trail         │
└──────────────────────────────────────────────────────────────────────┘
```

---

## Keyboard Shortcuts

| Context | Shortcut | Action |
| :--- | :--- | :--- |
| Global | `Ctrl + P` | Open Command Palette |
| Global | `Ctrl + K` | Quick Palette (or Chat History Search in Agent Workspace) |
| Global | `Ctrl + S` | Save Active Case / Editor Document |
| Image Editor | `Ctrl + Z` / `Ctrl + Y` | Undo / Redo |
| Image Editor | `Ctrl + Shift + N` / `J` / `E` | New / Duplicate / Merge Layer |
| 3D Viewer | `W A S D` / `Q E` / `1–6` / `F` | Move Object / Vertical / Camera Views / Frame Selection |

---

## Installation & Build

### End Users (Windows Setup)
1. Download `TissueAI_1.0.1_x64-setup.exe` (or `.msi`) from the [Releases](https://github.com/amirrezamortazavifard/TissueAI/releases) page.
2. Run the installer — the bundled `.onnx` vision model is packaged directly inside the setup and automatically ready on launch.

### Developers (Build from Source)
Prerequisites: **Rust 1.78+**, **Node.js 20+**, **pnpm 9+**, **Git LFS** (for `.onnx` weights), and platform native build tools (VS 2022 C++ Build Tools on Windows).

```bash
git lfs install
git clone https://github.com/amirrezamortazavifard/TissueAI.git
cd TissueAI
git lfs pull

pnpm install
pnpm tauri dev      # Development mode
pnpm tauri build    # Production installer (.exe / .msi / .dmg / .AppImage)
```

---

## Documentation

- [Implementation Report](docs/IMPLEMENTATION_REPORT.md)
- [Competitive Feature Matrix](docs/COMPETITIVE_FEATURE_STATUS.md)
- [Architecture Status](docs/ARCHITECTURE_STATUS.md)
- [Remaining Work & Roadmap](docs/REMAINING_WORK.md)

---

## Research Use & Privacy

TissueAI is built strictly for **offline-first academic research, education, and computational histology prototyping**. All AI detections and LLM outputs should be independently verified by a qualified pathologist prior to any clinical decision.

---

<div align="center">

Developed by **Amirreza Mortazavi Fard** ([GitHub](https://github.com/amirrezamortazavifard) • [Telegram](https://t.me/reallyFard) • `mortazavi.a.stu@gmu.ac.ir`)

</div>
