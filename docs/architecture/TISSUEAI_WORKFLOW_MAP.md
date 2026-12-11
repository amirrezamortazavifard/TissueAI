# TissueAI Workflow Map

## 1. Quick Standalone Image Workflow
`Home (Open Slide) or Workbench (Open Image) → Slide Workbench (/workbench) → Select Tool in Left Rail → Configure Parameters → Run Analysis → Review Overlay & Results → Save / Export (CSV, GeoJSON, OME-XML, HTML)`
- No Case or Project creation required.
- Active image path is stored in `useWorkbenchContextStore` so switching between Detection, Segmentation, Color Analysis, Visual Intelligence, Editor, Spatial Analysis, and Morphometry preserves the active image context.

## 2. Clinical Case Workflow
`Worklist (/worklist) → Select or Create Case → Case Workspace (/cases/:caseId) → Specimen / Block / Slide → Launch into Slide Workbench → Run Analysis / Observations → QC Review (Human Accept/Reject) → Synoptic Report → Sign-out / Export (Markdown, HTML, FHIR)`
- Clinical status and terminology remain strictly separated from Research/AI outputs.
- `CaseContextBanner` / Workbench Context Bar keeps the active Case Accession and Slide visible and allows one-click return to `/cases/:caseId`.

## 3. Research & Batch Workflow
`Home (Create/Open Project) → Batch Processing (/multi-slide) → Scan Folder → Configure ONNX Model & Thresholds → Enqueue Batch → Monitor in Bottom Jobs Drawer → Inspect Slide Results → Export CSV / HTML / ROIs`
- Background jobs run in Rust independent of page navigation.

## 4. AI Model & Training Workflow
- **Inference & Registry**: `AI Studio → Model & MCP Registry (/llm)` or `AI Applications (/ai-apps)` → Inspect Local GGUF / ONNX / Cloud Providers → Select active model → Use in Slide Workbench or AI Copilot.
- **Training**: `AI Studio → Model Training (/trainable)` → Annotate (or import ROIs) → Train (Pixel RF/MLP, Burn SSD/YOLOX, Ultralytics) → Evaluate & Predict → Export to ONNX / Model Directory.
- **Privacy**: Local models (GGUF/ONNX/DINOv3) are clearly distinguished from Cloud API providers; no slide image or case data is sent to cloud providers without explicit user action in AI Copilot.

## 5. 3D Visualization & Learning Workflow
- **3D Cellular Studio (`/three`)**: Load biological or GLB/GLTF models → Transform/Section Cut/µm Measure → Export PNG/HTML.
- **Anatomy 3D Atlas (`/anatomy`)**: Explore organs & hotspots → Compare pathology profiles → Launch directly into Slide Workbench tools.
- **Reference Library (`/knowledge`)**: Search WHO/CAP/ICCR/DICOM/FHIR standards and local institutional SOPs.
