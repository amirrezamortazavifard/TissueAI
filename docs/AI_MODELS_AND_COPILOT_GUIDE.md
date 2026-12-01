# AI Models, Dynamic ONNX Downloader & Pathology Copilot Guide

---

## 1. Dynamic ONNX Model Management (`/ai-apps` & `/llm?tab=pathology`)

TissueAI v2.0.0 supports dynamic ONNX model installation without rebuilding the application.

### Option A: Scan & Auto-Install from GitHub Releases (`onnx-models-v1`)
1. Open **AI Applications** (`/ai-apps`) or **Model & MCP Manager → Pathology ONNX Models** (`/llm?tab=pathology`).
2. Keep the release tag as `onnx-models-v1` (or enter another release tag) and click **Scan Release Models**.
3. Click **Download & Auto-Install** next to any available `.onnx` model.
4. TissueAI streams the file with a live progress bar (`%`, `MB`, `MB/s`), supports **Cancel**, and atomically installs the weights into your models directory.

### Option B: Install from a Local `.onnx` File
1. Click **Install Local .onnx File** in either `/ai-apps` or `/llm?tab=pathology`.
2. Select any `.onnx` file from your computer.
3. TissueAI copies it atomically into your models directory, computes its SHA-256 checksum, and makes it immediately available in **Detection**, **Multi-Slide**, and **Agent Workspace**.

### Planned Specialist Modules
In `/ai-apps`, organ-specific specialist suites without installed weights are clearly marked **`Not Installed`** (`Research Use Only` / roadmap boundaries). Only models with verified local weights can be executed.

---

## 2. Agent Workspace & Pathology Copilot (`/agent-workspace`)

- **Layouts:** Switch between **Split Studio** (WSI viewer + AI chat), **AI Chat**, and **Slide Lab**.
- **Case Context Integration:** When opened from a Case Workspace, click the **Case Context** pill in the header to insert verified case metadata (accession, clinical history, slide/stain, pathologist observations, and ancillary studies) into the prompt—instructing the assistant not to invent unverified findings.
- **ROI Crop-to-Prompt:** Select a detection or region on the slide and send the cropped ROI directly into the multimodal chat prompt.

---

## 3. Local GGUF, Cloud Providers, MCP & Monitoring (`/llm`)

- **Local GGUF Models (`Installed` / `Browse` / `Local Engine`):** Search and download GGUF models from HuggingFace, configure GPU offload/context/sampling, and run `llama.cpp` locally.
- **Cloud API Providers (`Remote`):** Connect OpenAI, Google Gemini, Anthropic, Groq, Mistral, xAI, OpenRouter, Azure OpenAI, or custom OpenAI-compatible endpoints. API keys are encrypted in your **OS Keyring**.
- **MCP Servers (`MCP`):** Configure stdio or HTTP Model Context Protocol servers and inspect available tools.
- **LAN & Usage Monitoring (`/llm/monitoring`):** Monitor local web server sessions, token usage, and hardware telemetry (bound to `127.0.0.1` loopback by default).
