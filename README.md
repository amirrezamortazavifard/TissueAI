<div align="center">

<img src="./public/logo.svg" alt="TissueAI Logo" width="100" height="100" />

# TissueAI

**Professional Desktop Digital Pathology, Whole Slide Imaging (WSI), and AI Histological Analysis Workstation**

[![Release](https://img.shields.io/badge/release-v1.0.0-00E5FF.svg?style=flat-square)](https://github.com/amirrezamortazavifard/TissueAI/releases)
[![Tauri 2](https://img.shields.io/badge/Tauri-v2-FFC107.svg?style=flat-square&logo=tauri)](https://tauri.app/)
[![Rust](https://img.shields.io/badge/Rust-1.78+-DEA584.svg?style=flat-square&logo=rust)](https://www.rust-lang.org/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB.svg?style=flat-square&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6.svg?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![License](https://img.shields.io/badge/License-Proprietary%20%2F%20Research-blue.svg?style=flat-square)](#license)

[Overview](#overview) • [Key Features](#key-features) • [Architecture](#architecture) • [Supported Platforms](#supported-platforms) • [Installation & Build](#installation--build) • [Documentation](#documentation)


<br />

<img src="./public/banner.jpg" alt="TissueAI — Digital Pathology Workstation Banner" width="100%" />

</div>

---

## Overview

**TissueAI** is an advanced desktop workstation engineered specifically for pathologists, histology researchers, and biomedical laboratories. Built on top of **Tauri 2**, **Rust**, and **React 19**, TissueAI combines high-performance native image processing with deep learning models to inspect, annotate, and quantitatively analyze microscopic tissue sections and gigapixel Whole Slide Images (WSI) in real time.

All computations run locally on the workstation—guaranteeing complete data privacy, HIPAA/GDPR readiness, and offline operational stability without transmitting sensitive patient or research specimens to third-party cloud servers.

---

## Key Features

### 🔬 1. Whole Slide Imaging (WSI) & Deep Zoom Engine
- **Pyramidal Tile Streaming**: Interactive multi-resolution visualization of gigapixel slide formats (`.svs`, `.ndpi`, `.mrxs`, `.tiff`, `.ome-tiff`).
- **Sub-Millisecond Viewport Caching**: Native Rust cache manager for smooth zooming, panning, and overview navigator tracking.
- **Microscopic Scale Calibration**: Precise spatial calibration ($\mu m/\text{px}$) with physical measurement scales and dynamic scale bars.

### 🧠 2. AI Cell Detection & Nuclei Segmentation
- **ONNX Runtime Deep Learning**: Native hardware-accelerated inference supporting CPU, CUDA, and DirectML.
- **Cell & Nuclei Detection**: Pre-trained and custom models for cellular morphology (Purkinje cells, lymphocytes, mitotic figures, tumor nests).
- **StarDist Polygonal Segmentation**: Star-convex polygon decoding for accurate boundary segmentation of clustered cell nuclei.
- **Quantitative Export**: Instant CSV and OME-XML export of cellular counts, areas, perimeters, and circularity metrics.

### 🎨 3. Optical Stain Deconvolution & Color Analysis
- **Ruifrok-Johnston Matrix Separation**: Mathematical deconvolution of histological stains (Hematoxylin & Eosin, DAB, Feulgen, Giemsa, PAS).
- **H-Score & IHC Quantification**: Automated positivity scoring and percentage breakdown for immunohistochemical chromogens.
- **Inpainting & Artifact Removal**: Smart morphological filling of tissue folds, air bubbles, and slide debris.

### 🖌️ 4. Medical Image Editor & Scientific Annotation
- **Photoshop-Grade Scientific Tools**: 27 specialized tools including ROI marquees, polygon lassos, magic wand, cell counter pins, and distance rulers.
- **Multi-Layer Composite Engine**: Non-destructive layer management with blend modes, opacity controls, and layer masks.
- **Histopathology Swatch Palette**: 1-click clinical presets for Hematoxylin, Eosin, DAB brown, DAPI blue, and FITC green.
- **Dynamic Adjustments**: Non-destructive adjustment of brightness, contrast, exposure, gamma, and H&E stain intensity.

### 📐 5. Spatial Analysis, Colocalization & Morphometry
- **Colocalization Analysis**: Pearson correlation coefficient, Manders overlap coefficients, and Costes PDM mapping.
- **Spatial Directionality**: FFT-based 2D directional frequency distribution of collagen fibers and tissue orientation.
- **Skeletonization & Filament Graphs**: Medial-axis thinning, branch node identification, and arborization length metrics.

### 🧪 6. Trainable Classifier Studio
- **Custom Model Training**: Interactive polygon labeling and continuous training with YOLOX, SSD, and custom feature extractors.
- **Standard Dataset Exports**: LabelMe JSON, YOLO format, and PyTorch checkpoints for seamless research integration.

### 🌐 7. AI Pathology Assistant & Model Context Protocol (MCP)
- **Local LLM Copilot**: Built-in GGUF server runtime for offline AI pathology consultation and report generation.
- **Cloud Provider Integration**: Connect seamlessly to OpenAI, Anthropic Claude, Google Gemini, Mistral, and xAI.
- **MCP Client**: Interoperable Model Context Protocol client allowing AI agents to directly query slide metadata and execute image analysis tasks.

---

## Architecture

TissueAI is structured into a clean decoupled architecture separating heavy computational math from responsive interface rendering:

```
┌───────────────────────────────────────────────────────────────┐
│                     Frontend (React 19)                       │
│  Tailwind CSS • Zustand • Radix UI • Three.js • Lucide Icons │
└──────────────────────────────┬────────────────────────────────┘
                               │ IPC (JSON-RPC via Tauri 2)
┌──────────────────────────────▼────────────────────────────────┐
│                   Native Backend (Rust)                       │
│  ├── WSI Pyramidal Cache      ├── StarDist & YOLO Engine     │
│  ├── ONNX Runtime (CUDA/DirectML) ├── Stain Deconvolution    │
│  ├── Image Processing (image-rs)  ├── Spatial & Morphometry  │
│  └── Local LLM & MCP Client   └── Job Queue & File I/O       │
└───────────────────────────────────────────────────────────────┘
```

---

## Supported Platforms

| Operating System | Architecture | Supported Formats |
| :--- | :--- | :--- |
| **Windows** | x86_64 / x64 | `.msi`, `.exe` installer |
| **Linux** | x86_64 | `.AppImage`, `.deb` |
| **macOS** | Apple Silicon (`aarch64`) & Intel (`x86_64`) | `.dmg` |

---

## Installation & Build

### Prerequisites
1. **Rust**: Version 1.78 or higher (`rustup default stable`)
2. **Node.js**: Version 20.x or higher
3. **pnpm**: Version 9.x (`npm install -g pnpm`)
4. **Platform Build Tools**:
   - **Windows**: Visual Studio 2022 C++ Build Tools
   - **Linux**: `libwebkit2gtk-4.1-dev`, `build-essential`, `libssl-dev`, `libayatana-appindicator3-dev`
   - **macOS**: Xcode Command Line Tools

### Clone and Setup
```bash
git clone https://github.com/amirrezamortazavifard/TissueAI.git
cd TissueAI

# Install frontend dependencies
pnpm install
```

### Development Run
```bash
# Start Vite development server and launch the desktop application
pnpm tauri dev
```

### Production Build
```bash
# Compile and package native desktop binaries
pnpm tauri build
```
The compiled binaries will be output to:
- Windows: `src-tauri/target/release/bundle/msi/` and `nsis/`
- Linux: `src-tauri/target/release/bundle/appimage/` and `deb/`
- macOS: `src-tauri/target/release/bundle/dmg/`

---

## Documentation

- [Competitive Feature Audit](docs/COMPETITIVE_FEATURE_STATUS.md)
- [Implementation Report](docs/IMPLEMENTATION_REPORT.md)
- [Architecture Status](docs/ARCHITECTURE_STATUS.md)
- [System Requirements & Configuration](docs/REMAINING_WORK.md)

---

## Privacy & Security

TissueAI is designed strictly for offline-first workstation environments. It executes all deep learning neural inferences and image manipulations locally. No medical images, slides, or patient metadata are transmitted across external networks.

---

## License

Copyright © 2024–2026 TissueAI Team. All rights reserved.
Distributed under research and scientific evaluation licensing terms.
