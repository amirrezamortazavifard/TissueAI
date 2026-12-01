# Image Analysis, WSI, Editor & 3D Tools Guide

All quantitative imaging modules in TissueAI work both **standalone** and **case-linked** (when launched from a Case Workspace).

---

## 1. Cell Object Detection (`/detection`)
- **Engines:** Run local **ONNX** models (including the bundled `brain_cerebellum_purkinje_v1.onnx` or any model installed via `/ai-apps`) or use the interactive **Exemplar Cell Finder** (draw positive/negative boxes to find similar cells without training).
- **Controls:** Adjust Confidence threshold, NMS IoU threshold, and **Tiled Inference** (tile size & overlap) for large WSIs.
- **Outputs:** Filter classes, spotlight detections, sync to the central **ROI Manager**, and export CSV/JSON/HTML reports. When a Case Context is active, completed runs automatically record provenance in the case.

## 2. Multi-Slide Batch Processing (`/multi-slide`)
- Queue an entire directory of histology slides (`PNG`, `JPG`, `TIFF`, `SVS`, `NDPI`).
- Monitor live progress, ETA, and per-slide counts in the **Batch Dashboard**.
- Because tabs use Keep-Alive persistence, you can start a batch run, switch to other tabs, and return later to inspect completed results and export cohort CSV/JSON/HTML reports.

## 3. Tissue Segmentation (`/segmentation`)
- **Modes:** Automatic Otsu/Triangle thresholding, manual HSV/intensity slicing, **Smart Seeds** foreground/background region growing, and manual polygon drawing.
- **Post-Processing:** Morphological `Open`, `Close`, `Erode`, `Dilate`, hole filling, border clearing, and watershed splitting.
- **Calibration & Export:** Calibrate `µm/px` scale, inspect object measurements, send ROIs to the ROI Manager (auto-linked to active case if set), and export CSV results.

## 4. Stain & Color Deconvolution (`/color-analysis`)
- **Stain Deconvolution:** Ruifrok-Johnston matrix separation for `H&E`, `Masson's Trichrome`, `PAS`, `Giemsa`, or custom stain vectors.
- **Clustering & Inpainting:** K-Means color clustering, seed-color isolation, elliptical ROI comparison, centroid heatmaps, and mean-value artifact inpainting.
- **Outputs:** Send detected objects to ROI Manager (auto-linked to active case if set) and export CSV/HTML reports.

## 5. Medical Image Editor (`/editor`)
- **27 Interactive Tools:** Multi-layer compositing with blend modes, brushes, lasso/magic wand, clone stamp, filters (`Gaussian`, `Unsharp`, `Sobel`, `Median`), calibrated distance measurement (`µm`/`mm`), manual **Cell Counter**, annotation pins, stain OD region analysis, and scale bar burning.

## 6. Spatial Analysis & Registration (`/spatial-analysis`)
- **Colocalization:** Pearson's `PCC`, Manders `M1/M2`, Costes auto-threshold, and Cytofluorogram.
- **Directionality:** FFT stromal fiber orientation & Rose Plot anisotropy.
- **Registration:** Landmark-based affine multi-image alignment with checkerboard and difference inspection.

## 7. Morphometry & Branch Analysis (`/morphometry`)
- **Skeletonization:** Zhang-Suen medial-axis thinning and topological branch graph analysis (length, junctions, endpoints, tortuosity).
- **Nuclear Morphometry:** Seeded watershed segmentation with calibrated area (`µm²`), perimeter, circularity, and cell density.
- **Reports:** Export OME-XML ROI annotations, RFC-4180 CSV, and Markdown/HTML audit reports.

## 8. Trainable Classifier Studio (`/trainable`)
- Annotate images with LabelMe-compatible polygons/boxes and train custom **Burn ML** (`YOLOX` / `SSD`) models directly on-device with live loss curves, validation inference, and YOLO/PyTorch/COCO export.

## 9. 3D Cellular Viewer (`/three`) & Anatomy Atlas (`/anatomy`)
- **3D Cellular Viewer:** Explore procedural organelles/cells or import `OBJ`/`STL`/`glTF` meshes with Move/Rotate/Scale gizmos, X/Y/Z cross-section clipping, 3D `µm` distance ruler, and 3D annotation pins.
- **Anatomy Atlas:** Interactive 3D organ library with bookmarks, histology reference cards, quizzes, and study notes.
