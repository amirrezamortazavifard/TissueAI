# Getting Started with TissueAI v2.5.0

Welcome to **TissueAI v2.5.0**, an offline-first Pathologist Workstation and computational digital pathology platform.

---

## 1. Installation & First Launch

### Desktop Installers
Download the installer for your operating system from the [GitHub Releases](https://github.com/amirrezamortazavifard/TissueAI/releases) page:
- **Windows:** `.exe` setup or `.msi`
- **macOS (Apple Silicon):** `.dmg`
- **Linux:** `.AppImage`, `.deb`, or `.rpm`

On first startup, TissueAI automatically seeds the bundled `brain_cerebellum_purkinje_v1.onnx` model into your local models folder:
- **Windows:** `%APPDATA%\TissueAI\models\detect\`
- **macOS:** `~/Library/Application Support/TissueAI/models/detect/`
- **Linux:** `~/.local/share/TissueAI/models/detect/`

### Local Data & Privacy
All cases, projects, ROI annotations, and ONNX inference run **100% locally** by default. Cloud AI provider API keys are optional and stored encrypted in your operating system's **Keyring**.

---

## 2. Navigation & Persistent Tabs (Keep-Alive)

### Sidebar & Command Palette
- Use the left **Sidebar** (expandable/collapsible) to jump between **Workspace**, **Image Analysis**, **AI & Models**, **Visualization**, and **System** modules.
- Press **`Ctrl + P`** anywhere (or **`Ctrl + K`** outside Agent Workspace) to open the **Command Palette** and search for any module, model tab, or recent project.

### Keep-Alive Tab Persistence
Every visited workspace tab stays **mounted in the background** when you switch to another module:
- Your loaded slides, zoom/pan position, detections, segmentation masks, editor layers, and form drafts are **preserved** when switching tabs.
- Background jobs—such as **Multi-Slide Batch Detection**—continue running and updating live while you work in other tabs.

---

## 3. Keyboard Shortcuts

| Context | Shortcut | Action |
| :--- | :--- | :--- |
| Global | `Ctrl + P` | Open Command Palette |
| Global | `Ctrl + K` | Quick Palette (or Chat History Search in Agent Workspace) |
| Global | `Ctrl + S` | Save Active Project / Document |
| Image Editor | `Ctrl + Z` / `Ctrl + Y` | Undo / Redo |
| Image Editor | `Ctrl + Shift + N` / `J` / `E` | New / Duplicate / Merge Layer |
| 3D Viewer | `W A S D` / `Q E` / `1–6` / `F` | Move Object / Vertical / Camera Views / Frame Selection |

---

## 4. Settings & Diagnostics (`/settings`)
Open **Settings** from the sidebar to configure:
- **Appearance:** Theme, accent color, and font scale.
- **Scientific Defaults:** Default slide calibration (`µm/px`), WSI pyramidal tile cache budget, and cache telemetry (`Clear Cache`).
- **Inference & Storage:** Default ONNX execution provider (`CPU` / `GPU DirectML`), confidence/NMS defaults, custom models directory, and auto-save interval.
- **Diagnostics:** Subsystem health checks and JSON configuration import/export.
