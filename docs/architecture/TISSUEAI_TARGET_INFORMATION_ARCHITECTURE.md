# TissueAI Target Information Architecture

## 1. Architectural Direction
TissueAI is organized as a **Workspace-centric, IDE-style, Context-aware Digital Pathology Workbench** with:
1. **Constant Application Shell (`MainLayout`)**:
   - **Top Bar (`Header.tsx`)**: Brand, Workspace/Context breadcrumb, Workspace/Case indicator, `Ctrl+P` Command Palette trigger, Notifications & Jobs popover, App Updater badge, Window controls.
   - **Collapsible Grouped Sidebar (`Sidebar.tsx`)**: Semantic workspace groups with persisted collapse state (`ui:sidebar_groups_collapsed` and `ui:sidebar_collapsed`).
   - **Central Work Area**: Active Workspace or Document Canvas without retaining multiple heavy WebGL/WSI Viewers mounted in memory.
   - **Contextual Tooling & Slide Workbench (`/workbench`)**: Left Tool Rail + Central Tool Viewport/Canvas + Contextual Context Bar + Shared Bottom Status & Jobs Drawer.
   - **Bottom Status & Activity Bar (`BottomStatusJobs.tsx`)**: Active Project/Case, expandable Background Jobs Drawer (`job_list` + `job_cancel`), Shared ROI Manager (`RoiManagerModal`), Active AI Model, and Execution Provider / Local Engine status.

## 2. Target Navigation Hierarchy
| Group | Label | Target Route | Legacy / Alias Routes Preserved |
|---|---|---|---|
| **Overview** | Home | `/` | — |
| **Clinical** | Pathologist Worklist | `/worklist` | `/pathologist` |
| **Clinical** | Active Case Workspace | `/cases/:caseId` (contextual) | — |
| **Slide Lab** | Slide Workbench | `/workbench` | `/detection`, `/visual-intelligence`, `/segmentation`, `/color-analysis`, `/editor`, `/spatial-analysis`, `/morphometry` |
| **Slide Lab** | Batch Processing | `/multi-slide` | — |
| **AI Studio** | Model & MCP Registry | `/llm` | `/llm/models`, `/agent-settings`, `/mcp-settings` |
| **AI Studio** | AI Applications | `/ai-apps` | — |
| **AI Studio** | Model Training | `/trainable` | — |
| **AI Studio** | AI Copilot | `/agent-workspace` | `/chat`, `/llm/chat`, `/llm/chat/:threadId` |
| **Visualization & Learning** | 3D Cellular Studio | `/three` | — |
| **Visualization & Learning** | Anatomy 3D Atlas | `/anatomy` | — |
| **Visualization & Learning** | Reference Library | `/knowledge` | — |
| **Platform** | Settings | `/settings` | `/settings/providers/:providerName` |
| **Platform** | Help & Shortcuts | `/help` | — |
| **Platform** | About | `/about` | — |

## 3. Unified Slide Workbench (`/workbench`)
Instead of 7 isolated top-level sidebar pages, all single-slide/image analysis tools live inside **Slide Workbench**:
- **Navigate & WSI / Detection** (`detection`): ONNX / YOLOX / Exemplar object detection
- **Visual Intelligence** (`visual-intelligence`): DINOv3 zero-shot & similarity search
- **Segmentation & Calibration** (`segmentation`): Thresholding, Smart Seed, StarDist, µm/px Calibration
- **Stain & Color** (`color-analysis`): H&E / DAB deconvolution, clustering, IHC scoring
- **Image Editor** (`editor`): 27-tool multi-layer image editor
- **Spatial & Registration** (`spatial-analysis`): Colocalization, directionality, alignment
- **Morphometry & Pipeline** (`morphometry`): Skeleton graph, watershed, scientific histology & workflow reports

### Key Workbench Guarantees
1. **Shared Context Bar**: Displays Active Case (if linked), Active Slide/Image filename & path, Active Tool, Calibration (µm/px), Quick "Open Image", "ROI Manager", and "Clear Context".
2. **Zero Feature Loss**: Each tool mounts its full existing component and viewport with all parameters, advanced settings, and exports intact.
3. **Cross-Tool Image Continuity**: Opening an image in one tool (or from Home / Case Workspace) updates `useWorkbenchContextStore.activeImagePath`, making it immediately available to other tools in the Workbench without re-browsing.
4. **Legacy Route Compatibility**: Navigating to `/detection`, `/segmentation`, `/color-analysis`, `/visual-intelligence`, `/editor`, `/spatial-analysis`, or `/morphometry` directly renders `SlideWorkbench` pre-selected to that tool, preserving `location.state` and query parameters.

## 4. State Separation Model
- **Domain Context (`useCaseContextStore` + `useWorkbenchContextStore`)**: Active workspace type, case ID/accession, project name, active slide/image path, active tool ID, selected ROI ID, active model ID, last analysis run metadata.
- **UI Layout State (`workspaceSession`)**: Sidebar collapsed state, collapsed nav groups, active drawer/panel visibility, per-tool preferences.
- **Job State (`useJobStore` backed by Rust `job_list` / `job_cancel`)**: Independent of React component mount lifecycle, polled globally and surfaced in `Header.tsx` and the expandable `BottomStatusJobs` Jobs Drawer.
