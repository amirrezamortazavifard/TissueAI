1


[![Release](https://img.shields.io/badge/release-v2.5.0-32D5E8.svg?style=flat-square)](https://github.com/amirrezamortazavifard/TissueAI/releases)
[![Tauri 2](https://img.shields.io/badge/Tauri-v2-FFC107.svg?style=flat-square&logo=tauri)](https://tauri.app/)
[![Rust](https://img.shields.io/badge/Rust-Native%20Core-DEA584.svg?style=flat-square&logo=rust)](https://www.rust-lang.org/)
[![ONNX Runtime](https://img.shields.io/badge/ONNX%20Runtime-CPU%20%2F%20DirectML-8B5CF6.svg?style=flat-square)](https://onnxruntime.ai/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB.svg?style=flat-square&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6.svg?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-20C997.svg?style=flat-square)](./LICENSE)

[Overview](#overview) • [What's New in v2.5.0](#whats-new-in-v250) • [Key Modules](#key-modules) • [ONNX Models](#dynamic--bundled-onnx-models) • [Documentation](#documentation) • [Installation & Build](#installation--build)

<br />

<img src="./public/banner.jpg" alt="TissueAI — Digital Pathology Workstation Banner" width="100%" />

</div>

---

## Overview

**TissueAI v2.5.0** is an offline-first desktop workstation engineered in **Rust**, **Tauri 2**, and **React 19** for pathologists, histology researchers, and biomedical laboratories. It unifies case-centric pathology workflows, native multi-IFD pyramidal Whole Slide Imaging (WSI) with OME-XML calibration, dynamic ONNX neural detection, Macenko & Ruifrok stain deconvolution, nuclear-level IHC scoring, quantitative morphometry & biostatistics, on-device `Burn ML` + isolated Ultralytics YOLO training, interactive 3D cellular visualization, and an integrated local/cloud Pathology Copilot (`llama.cpp` + MCP) inside a single persistent workspace.

Sensitive patient slides, case records, ROI annotations, and API credentials stay strictly local — ONNX models run locally (CPU or GPU/DirectML), while cloud API keys are stored encrypted inside your **OS Keyring**.

---

## What's New in v2.5.0

- **Native Multi-IFD WSI Pyramids & OME-XML Calibration**: On-demand per-IFD pyramid decoding for `.svs` and `.tiff`/`.ome.tiff` slides (avoiding upfront full-resolution RAM loads) with automatic `PhysicalSizeX/Y` and `NominalMagnification` extraction.
- **Macenko Stain Normalization & Nuclear-Level IHC Scoring**: Adaptive SVD/Jacobi optical-density H&E stain normalization (`histo_macenko_normalize`) plus per-nucleus DAB H-score and Allred scoring (`histo_score_nuclei_ihc`).
- **Extended Morphometry & Biostatistics Engine**: Analytical 2nd-order central-moment `eccentricity`, `major_axis_px`, `minor_axis_px`, convex-hull `solidity`, plus `Welch's t-test`, `Mann-Whitney U`, and `Spearman rank correlation` (`spatial_biostats_compare`).
- **QuPath GeoJSON Round-Trip & Lab Exports**: Full QuPath-compatible GeoJSON import/export (`objectType: "annotation"`, `classification`), `TSV`, `CSV`, and `OME-XML` annotation export, with deterministic `StdRng` seeding across ML training pipelines.
- **Isolated Python/`uv` + YOLO11/12/26 Training Studio**: Automated isolated environment provisioning and ONNX export alongside native Rust `Burn ML` (`YOLOX` / `SSD` / `Random Forest` / `MLP`).

- **Pathologist Worklist (`/worklist`)**: Organize cases across 8 operational views (`All`, `My / Recent`, `Received / Unassigned`, `In Review`, `Awaiting Tests / Stains`, `Draft Reports`, `Ready for Sign-out`, `Signed Out / Archived`), search, filter, sort, create synthetic demo cases, and archive non-destructively.
- **Case Workspace (`/cases/:caseId`)**: Manage the full `PatientReference → Encounter → Case → Specimen → Part → Block → Slide → ImageAsset` hierarchy (zero-copy file references), track observations and ancillary studies, and launch any slide directly into existing analysis tools via the **Case Context Bridge**.
- **Specialist & Biomarker Workflows**:
  - **IHC & Biomarkers**: Marker-specific, versioned scoring rules (`ER`, `PR`, `HER2`, `Ki-67`, `PD-L1`) separating pixel-level DAB+ quantification from cell counts and pathologist interpretation.
  - **Molecular & Clinical Lab**: Structured tracking for NGS/PCR/FISH variants (`HGVS`, `VAF%`) and distinct clinical lab streams (`CBC`, `Flow Cytometry`, `Cytogenetics`, `Chemistry`).
  - **Cytopathology**: Specimen-specific reporting systems (`Bethesda Thyroid 2023`, `Bethesda Cervical`, `Paris Urine`, `Serous Fluid`).
  - **Structured Synoptic Reports & Human Sign-Out**: Versioned report drafts with synoptic templates, Markdown/HTML/HL7 FHIR Bundle exports, and mandatory human confirmation before sign-out.
  - **AI Output QC & Consultations**: Accept/Reject AI runs with audit provenance and record Second Opinion / Peer Review / Tumor Board consultations.
- **Pathology Knowledge Library (`/knowledge`)**: Official reference registry (WHO/IARC, CAP, ICCR, DICOM WSI, HL7 FHIR, IHE AP, OpenSlide, OME) plus local offline document indexing & search.
- **Dynamic ONNX Model Installer & Release Downloader (`/ai-apps`, `/llm?tab=pathology`)**: Install `.onnx` models directly from disk or scan and stream-download official assets from GitHub Releases (`onnx-models-v1`) with live progress and auto-installation.
- **Keep-Alive Persistent Tabs**: Switch freely between any modules (e.g., start a Multi-Slide batch run and work in Detection or Case Workspace) without losing UI state or interrupting background listeners.

---

## Key Modules

1. **Pathologist Workstation (`/worklist`, `/cases/:caseId`, `/knowledge`, `/ai-apps`)**: Case-centric workflow, specimens, reporting, IHC, molecular/lab, cytology, QC, and FHIR interoperability.
2. **Cell Object Detection & Multi-Slide Batch (`/detection`, `/multi-slide`)**: Bundled & downloadable ONNX models, Exemplar Cell Finder, tiled WSI inference, ROI sync, and cohort batch processing with CSV/JSON/HTML exports.
3. **Agent Workspace & Pathology Copilot (`/agent-workspace`)**: Split/Full-Chat/Full-Slide WSI viewer + multimodal AI chat with grounded Case Context insertion, ROI crop-to-prompt, local GGUF (`llama.cpp`), 21+ cloud providers, and MCP servers (`/llm`, `/llm/monitoring`).
4. **Tissue Segmentation & Stain/Color Analysis (`/segmentation`, `/color-analysis`)**: Otsu/Triangle/HSV thresholding, Smart Seeds, manual polygons, morphology, Ruifrok-Johnston stain deconvolution (`H&E`, `Masson's Trichrome`, `PAS`, `Giemsa`), K-Means clustering, heatmaps, and artifact inpainting.
5. **Medical Image Editor (`/editor`)**: 27 interactive canvas tools, layers, blend modes, filters, calibrated measurement (`µm`/`mm`), Cell Counter, annotation pins, stain OD, and scale bars.
6. **Spatial Analysis, Registration & Morphometry (`/spatial-analysis`, `/morphometry`)**: Colocalization (`Pearson PCC`, `Manders M1/M2`), fiber directionality (`Rose Plot`), affine registration, Zhang-Suen skeletonization, watershed nuclear morphometry, and OME-XML / CSV / HTML reports.
7. **Trainable Classifier Studio (`/trainable`)**: LabelMe annotation studio paired with on-device **Burn ML** (`YOLOX` / `SSD`) training and validation inference.
8. **3D Cellular Viewer & Anatomy Atelier (`/three`, `/anatomy`)**: WebGL2 cellular models, `OBJ`/`STL`/`glTF` import, transform gizmo, cross-section clipping, 3D `µm` ruler, and interactive 3D organ atlas with histology quizzes.
9. **Settings, Diagnostics & Global Palette (`/settings`, `Ctrl+P`, `Ctrl+K`, `Ctrl+S`)**: Live themes, calibration, WSI tile cache telemetry, auto-save, and subsystem diagnostics.

---

## Dynamic & Bundled ONNX Models

TissueAI v2.0.0 includes `brain_cerebellum_purkinje_v1.onnx` pre-packaged inside the installer and automatically seeded into `<AppData>/TissueAI/models/detect/` on startup.

You can also **scan and auto-install** additional models directly inside TissueAI from the **[ONNX Vision Models Release (`onnx-models-v1`)](https://github.com/amirrezamortazavifard/TissueAI/releases/tag/onnx-models-v1)** or install any local `.onnx` file from your computer.

| Model Filename | Size | SHA-256 | Default Destination |
| :--- | :---: | :--- | :--- |
| `brain_cerebellum_purkinje_v1.onnx` | ~96.76 MiB (`101,457,998` bytes) | `7643766B7ED66548957BDA90916A8989E106B18191AB6945DA9C0E89ABB07D55` | `<AppData>/TissueAI/models/detect/` |

---

## Architecture

```text
┌──────────────────────────────────────────────────────────────────────┐
│                   Frontend (React 19 + TypeScript)                   │
│   Keep-Alive Workspace • Tailwind • Zustand • Radix • Three.js/R3F   │
└─────────────────────────────────┬────────────────────────────────────┘
                                  │ Tauri 2 Typed IPC Commands & Events
┌─────────────────────────────────▼────────────────────────────────────┐
│                       Native Backend (Rust)                          │
│  ├── Pathology Case Store, IHC Rules, Synoptic Reports & FHIR Export │
│  ├── Dynamic ONNX Release Downloader & Local Model Installer         │
│  ├── WSI Pyramidal Engine & LRU Cache    ├── ONNX Runtime (CPU/DML)  │
│  ├── Burn ML 0.21 Trainer (YOLOX/SSD)    ├── Ruifrok Stain & Color   │
│  ├── Spatial Colocalization & Registration├── Skeleton & Watershed   │
│  ├── llama.cpp Server + Axum LAN Proxy   ├── MCP Client (stdio/HTTP) │
│  └── OS Keyring Vault + Project / ROI / Workflow Audit Trail         │
└──────────────────────────────────────────────────────────────────────┘
```

---

## Documentation

Complete user documentation is available in the `docs/` directory:

- [Getting Started & Keyboard Shortcuts](docs/GETTING_STARTED.md)
- [Pathologist Workstation Guide (Cases, IHC, Molecular, Cytology, Reports, Knowledge)](docs/PATHOLOGIST_WORKSTATION_GUIDE.md)
- [Image Analysis, WSI, Editor & 3D Tools Guide](docs/IMAGE_ANALYSIS_AND_TOOLS_GUIDE.md)
- [AI Models, Dynamic ONNX Downloader & Pathology Copilot Guide](docs/AI_MODELS_AND_COPILOT_GUIDE.md)

---

## Installation & Build

### End Users
Download the latest `v2.0.0` installer for **Windows** (`.exe`/`.msi`), **macOS Apple Silicon** (`.dmg`), or **Linux** (`.AppImage`/`.deb`) from the [Releases](https://github.com/amirrezamortazavifard/TissueAI/releases) page.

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

## Research Use & Privacy

TissueAI is built strictly for **offline-first academic research, education, and computational histology prototyping**. All AI detections, IHC rules, and LLM outputs are **Research Use Only (RUO)** and must be independently verified by a qualified pathologist prior to any clinical decision.

---

<div align="center">

Developed by **Amirreza Mortazavi Fard** ([GitHub](https://github.com/amirrezamortazavifard) • [Telegram](https://t.me/reallyFard) • `mortazavi.a.stu@gmu.ac.ir`)

</div>
