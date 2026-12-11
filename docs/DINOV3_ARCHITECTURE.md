# DINOv3 Visual Intelligence Engine in TissueAI

## 1. Overview
TissueAI integrates **DINOv3 ViT-S/16** (`dinov3-vits16-pretrain-lvd1689m-ONNX`) natively in Rust via `ort` (ONNX Runtime) for offline, zero-shot visual similarity search, tissue region discovery, WSI tile scanning, patch retrieval, and PCA/K-Means feature exploration.

## 2. Model Variants & External Weights
Placed in `models/DinoV3/` (customizable via UI / `dinov3_set_models_dir`):
- `model.onnx` + `model.onnx_data`: Full FP32 ONNX weights (~86.3 MB)
- `model_quantized.onnx` + `model_quantized.onnx_data`: INT8 Quantized weights (~21.8 MB)
- `model_q4.onnx` + `model_q4.onnx_data`: 4-bit Quantized weights (~14.7 MB)

Sessions are loaded via `Session::builder()?.commit_from_file(...)` so ONNX Runtime automatically resolves the `.onnx_data` external weights file in the same directory.

## 3. Preprocessing & Tensor Contract (WPF Reference Parity)
- **Patch Size**: `16 × 16` (`PatchSize = 16`)
- **Spatial Cropping**: Dimensions are scaled and floored to multiples of `16` (`(dim / 16) * 16`) using `FilterType::Lanczos3`.
- **Input Tensor**: `[1, 3, H, W]` (NCHW, RGB) normalized with ImageNet `mean = [0.485, 0.456, 0.406]`, `std = [0.229, 0.224, 0.225]`.
- **Output Tensor**: `"last_hidden_state"` of shape `[1, 5 + (H/16)*(W/16), 384]`.
  - Token `0`: CLS embedding
  - Tokens `1..=4`: 4 Register tokens
  - Tokens `5..`: Spatial Patch Tokens (`FeatureDimension = 384`), each L2-normalized.

## 4. Similarity Engine, Caching & WSI Pipeline
- **Prompts**: Point, Box, Brush, and Polygon (positive & negative) are pooled into L2-normalized prototypes and scored via cosine similarity `(q · x) / (||q|| ||x||)`.
- **Feature Cache**: Bounded LRU cache (`DinoV3FeatureCache`) keyed by `(SHA-256 image hash, model_id, model_variant, scale)` enables real-time (<1 ms) mouse-hover similarity without re-running ONNX.
- **WSI Pipeline**: Streams overlapping tiles from `PyramidalSlideReader` with `JobManager` progress events and `AtomicBool` cancellation, mapping detections back to Level-0 WSI coordinates.
- **Disclaimer**: DINOv3 is a general-purpose vision foundation model; cosine similarity scores reflect visual feature similarity and are **not** clinical diagnostic probabilities.
