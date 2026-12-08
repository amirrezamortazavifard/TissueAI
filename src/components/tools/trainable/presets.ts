import type { FeatureSettings, TrainArch } from "./types";

export interface TrainingPreset {
  id: string;
  title: string;
  subtitle: string;
  arch: TrainArch;
  recommendedTools: string;
  speedHint: string;
  yolox: {
    model_size: string;
    image_size: number;
    epochs: number;
    batch_size: number;
    learning_rate: number;
    optimizer: string;
    val_split: number;
    augment: boolean;
    patience: number;
  };
  pixel: {
    hiddenLayersStr: string;
    features: FeatureSettings;
  };
}

export const TRAINING_PRESETS: TrainingPreset[] = [
  {
    id: "yolo26-pretrained-best",
    title: "YOLO26-Nano (2026 Pretrained)",
    subtitle: "Latest Ultralytics COCO-pretrained detector with automatic CUDA GPU & ONNX export.",
    arch: "ultralytics",
    recommendedTools: "Box, Circle, Point",
    speedHint: "Fast GPU / Pretrained",
    yolox: {
      model_size: "yolo26n.pt",
      image_size: 640,
      epochs: 50,
      batch_size: 8,
      learning_rate: 0.001,
      optimizer: "adamw",
      val_split: 0.2,
      augment: true,
      patience: 15,
    },
    pixel: {
      hiddenLayersStr: "64, 32",
      features: {
        gaussian_enabled: true,
        gaussian_sigmas: [1.0, 2.0],
        sobel_enabled: true,
        sobel_sigmas: [1.0, 2.0],
        laplacian_enabled: false,
        laplacian_sigmas: [2.0],
        stain_od_enabled: true,
        structure_tensor_enabled: false,
      },
    },
  },
  {
    id: "histology-stain-rf",
    title: "Histology Random Forest (Pixel RF)",
    subtitle: "Ultra-fast, scale-invariant decision forest tuned for H&E tissue & stroma masks.",
    arch: "pixel_rf",
    recommendedTools: "Brush, Polygon, Circle",
    speedHint: "Instant (< 3 sec on CPU)",
    yolox: {
      model_size: "yolox-nano",
      image_size: 416,
      epochs: 28,
      batch_size: 32,
      learning_rate: 0.002,
      optimizer: "adamw",
      val_split: 0.2,
      augment: true,
      patience: 0,
    },
    pixel: {
      hiddenLayersStr: "64, 32",
      features: {
        gaussian_enabled: true,
        gaussian_sigmas: [1.0, 2.0],
        sobel_enabled: true,
        sobel_sigmas: [1.0, 2.0],
        laplacian_enabled: true,
        laplacian_sigmas: [2.0, 4.0],
        stain_od_enabled: true,
        structure_tensor_enabled: true,
      },
    },
  },
  {
    id: "histology-stain-mlp",
    title: "Histology Tissue & Stain (Pixel MLP)",
    subtitle: "Best for rapid region/stroma/tumor scribbles with H&E optical density normalization.",
    arch: "pixel_mlp",
    recommendedTools: "Brush, Polygon, Circle",
    speedHint: "Fast (~5–15 sec on CPU)",
    yolox: {
      model_size: "yolox-nano",
      image_size: 416,
      epochs: 45,
      batch_size: 32,
      learning_rate: 0.002,
      optimizer: "adamw",
      val_split: 0.2,
      augment: true,
      patience: 0,
    },
    pixel: {
      hiddenLayersStr: "64, 32",
      features: {
        gaussian_enabled: true,
        gaussian_sigmas: [1.0, 2.0],
        sobel_enabled: true,
        sobel_sigmas: [1.0, 2.0],
        laplacian_enabled: true,
        laplacian_sigmas: [2.0, 4.0],
        stain_od_enabled: true,
        structure_tensor_enabled: true,
      },
    },
  },
  {
    id: "nuclei-yolox-nano",
    title: "Fast Nuclei & Cell Detector (YOLOX Nano)",
    subtitle: "Focal-loss single-stage detector tuned for mitotic figures and compact cells.",
    arch: "yolox",
    recommendedTools: "Box, Circle, Point",
    speedHint: "Moderate CPU (recommended)",
    yolox: {
      model_size: "yolox-nano",
      image_size: 416,
      epochs: 30,
      batch_size: 4,
      learning_rate: 0.001,
      optimizer: "adamw",
      val_split: 0.2,
      augment: true,
      patience: 8,
    },
    pixel: {
      hiddenLayersStr: "64, 32",
      features: {
        gaussian_enabled: true,
        gaussian_sigmas: [1.0, 2.0],
        sobel_enabled: true,
        sobel_sigmas: [1.0, 2.0],
        laplacian_enabled: true,
        laplacian_sigmas: [2.0, 4.0],
        stain_od_enabled: true,
        structure_tensor_enabled: false,
      },
    },
  },
  {
    id: "balanced-yolox-s",
    title: "High-Res Gland / Tissue Detector (YOLOX-S)",
    subtitle: "Higher spatial detail (512px) for glomeruli, glands, and larger tissue architectures.",
    arch: "yolox",
    recommendedTools: "Box, Polygon",
    speedHint: "Slower CPU (higher precision)",
    yolox: {
      model_size: "yolox-s",
      image_size: 512,
      epochs: 35,
      batch_size: 2,
      learning_rate: 0.0008,
      optimizer: "adamw",
      val_split: 0.2,
      augment: true,
      patience: 10,
    },
    pixel: {
      hiddenLayersStr: "64, 32",
      features: {
        gaussian_enabled: true,
        gaussian_sigmas: [1.0, 2.0],
        sobel_enabled: true,
        sobel_sigmas: [1.0, 2.0],
        laplacian_enabled: true,
        laplacian_sigmas: [2.0, 4.0],
        stain_od_enabled: true,
        structure_tensor_enabled: false,
      },
    },
  },
  {
    id: "multibox-ssd300",
    title: "MultiBox Anchor Detector (SSD300 VGG16)",
    subtitle: "Classic 300×300 fixed multi-scale anchor box detector with hard-negative mining.",
    arch: "ssd",
    recommendedTools: "Box",
    speedHint: "Heavy CPU (micro-batch 1–2)",
    yolox: {
      model_size: "yolox-nano",
      image_size: 320,
      epochs: 25,
      batch_size: 2,
      learning_rate: 0.0005,
      optimizer: "adamw",
      val_split: 0.2,
      augment: true,
      patience: 8,
    },
    pixel: {
      hiddenLayersStr: "64, 32",
      features: {
        gaussian_enabled: true,
        gaussian_sigmas: [1.0, 2.0],
        sobel_enabled: true,
        sobel_sigmas: [1.0, 2.0],
        laplacian_enabled: true,
        laplacian_sigmas: [2.0, 4.0],
        stain_od_enabled: true,
        structure_tensor_enabled: false,
      },
    },
  },
];
