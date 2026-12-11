# TissueAI Current Information Architecture (As-Is Baseline)

**Captured:** Phase 0/1 Repository Audit  
**App Version:** `2.5.0` (`package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`)

## 1. Tech Stack (Verified from Manifests)
- **Desktop Shell:** Tauri `2.x` (`tauri = "2"`, plugins: `opener`, `dialog`, `shell`, `updater`, `process`, `http`)
- **Frontend:** React `19.2.7`, TypeScript `~5.6.2`, Vite `6.4.3`, React Router `6.30.4`, Tailwind CSS `3.4.19`, Zustand `5.0.14`, Radix UI, Lucide React `1.24.0`, Tabler Icons, Three.js `0.185.1` + `@react-three/fiber` `9.6.1` + `@react-three/drei` `10.7.7`, Vercel AI SDK (`ai` `7.0.42`, `@ai-sdk/*`)
- **Backend:** Rust (`edition = "2021"`), `ort = "=2.0.0-rc.12"` (ONNX Runtime with DirectML on Windows), `burn = "0.21.0"`, `image = "0.25"`, `tiff = "0.11.3"`, `tokio = "1"`, `axum = "0.7"`, `keyring = "3"`, `reqwest = "0.12"`, plus Python ML runner (`ultralytics_runner.py` for optional Ultralytics training/export).
- **IPC:** 435+ registered `#[tauri::command]` handlers in `src-tauri/src/lib.rs`.

## 2. Current Shell & Layout (`src/components/Layout/`)
- **`MainLayout.tsx`**:
  - Top: `Header.tsx` (Logo, single route label, `Ctrl+P` Command Palette button, Notifications & Jobs bell popover, App Updater badge, custom window controls).
  - Left: `Sidebar.tsx` (collapsible 68px/240px rail with 5 flat groups and 18 top-level links, plus Updater banner).
  - Center: `CaseContextBanner.tsx` (rendered only when `useCaseContextStore.activeContext != null` and not on `/cases/*`, `/worklist`, `/knowledge`, `/ai-apps`) + cached `Outlet` map (`cachedOutletsRef` keeps every visited route mounted in DOM with `hidden` class).
  - Bottom: `BottomStatusJobs.tsx` (Active Project link to `/`, Queue Idle / Running count, ROI count opening `RoiManagerModal`, Selected AI Model link to `/llm`, Execution Provider / Engine status link to `/llm?tab=local`).
- **`ChatLayout.tsx`**: Separate layout used only for `/project/:projectId` (`ProjectPage.tsx`).

## 3. Current Sidebar Navigation (`src/components/Layout/Sidebar.tsx`)
1. **Workspace**: Home (`/`), Pathologist Worklist (`/worklist`), Knowledge Library (`/knowledge`), AI Applications (`/ai-apps`)
2. **Image Analysis**: Detection (`/detection`), Visual Intelligence (`/visual-intelligence`), Segmentation (`/segmentation`), Color Analysis (`/color-analysis`), Trainable (`/trainable`), Multi-Slide (`/multi-slide`), Editor (`/editor`), Spatial Analysis (`/spatial-analysis`), Morphometry (`/morphometry`)
3. **AI & Models**: Model & MCP Manager (`/llm`), Agent & AI Chat (`/agent-workspace`)
4. **Visualization**: 3D Viewer (`/three`), Anatomy Atlas (`/anatomy`)
5. **System**: Settings (`/settings`), Help (`/help`), About (`/about`)

## 4. Current Route Map (`src/App.tsx`)
- `/` → `Home`
- `/worklist` (alias `/pathologist`) → `WorklistPage`
- `/cases/:caseId` → `CaseWorkspacePage`
- `/knowledge` → `KnowledgeLibraryPage`
- `/ai-apps` → `AiAppsPage`
- `/detection` → `Detection`
- `/visual-intelligence` → `VisualIntelligence`
- `/segmentation` → `Segmentation`
- `/color-analysis` → `ColorAnalysis`
- `/trainable` → `Trainable`
- `/multi-slide` → `MultiSlide`
- `/editor` → `Editor`
- `/spatial-analysis` → `SpatialAnalysis`
- `/morphometry` → `Morphometry`
- `/agent-workspace/:threadId?` (aliases `/chat`, `/llm/chat`, `/llm/chat/:threadId`) → `AgentWorkspace`
- `/llm` (aliases `/llm/models`, `/agent-settings`, `/mcp-settings` → `/llm?tab=mcp`) → `LlmModelsPage`
- `/llm/monitoring` → `LlmMonitoring`
- `/llm/settings` → `LlmSettings`
- `/three` → `ThreeViewer`
- `/anatomy` → `AnatomyApp`
- `/settings` → `Settings`
- `/settings/providers/:providerName` → `ProviderDetail`
- `/help` → `Help`
- `/about` → `About`
- `/project/:projectId` (`ChatLayout`) → `ProjectPage`

## 5. Key Architectural Observations & Pain Points
1. **Fragmented Image Tool Workflows**: 9 separate image analysis routes (`Detection`, `VisualIntelligence`, `Segmentation`, `ColorAnalysis`, `Trainable`, `MultiSlide`, `Editor`, `SpatialAnalysis`, `Morphometry`) each maintain independent `imagePath` state, independent Viewports (`DetectionViewport`, `SegmentationViewport`, `ColorAnalysisViewport`, `WsiViewer`, `DrawingCanvas`), and independent session keys. Switching tools does not automatically carry over the active slide/image unless bridged via `CaseContextBanner`.
2. **Flat 18-item Sidebar**: 9 individual image tools sit at top-level alongside Clinical Worklist, Knowledge Library, and AI Applications, making the primary navigation noisy and blurring the distinction between Workspaces, Documents, Tools, and Platform Services.
3. **Memory Retention Anti-pattern**: `MainLayout.tsx` caches every visited route in `cachedOutletsRef` forever with `hidden` class, keeping heavy Three.js/Canvas/WSI components mounted simultaneously in memory.
4. **Split Model Registry Entry Points**: Pathology ONNX models appear in `/ai-apps` (`AiAppsPage` + `OnnxDynamicCatalogPanel` + `pathology_get_ai_registry`), `/llm?tab=pathology` (`PathologyOnnxTab`), `/detection` (`list_models_in_directory`), and `/trainable` (`list_trainable_models`), without a unified workspace-level model selector/context.
5. **Command System**: `CommandPaletteModal.tsx` (`Ctrl+P` / `Ctrl+K`) is a static list of route jumps + recent projects; it is not yet a unified Command Registry shared with menus, shortcuts, and contextual workbench actions.
6. **Job Visibility**: `job_list` is polled only as a count in `Header.tsx` and `BottomStatusJobs.tsx` without a dedicated expandable Bottom Jobs/Activity drawer showing per-job progress, errors, and cancellation.
