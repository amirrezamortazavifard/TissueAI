# TissueAI Workbench Architecture Repair & Implementation Report

## 1. Summary of Changes
Following the initial Workspace-centric redesign, a targeted architecture repair pass was completed to eliminate split context state, duplicate polling, scattered shortcuts, worklist filter gaps, and missing integration test coverage — while preserving **100% of existing features, algorithms, legacy routes, and Rust backend services**.

Key repairs implemented:
1. **Single Source of Truth for Active Document Context (`P0`)**:
   - Upgraded `src/stores/workbench-context-store.ts` with an explicit `ActiveDocumentContext` model (`documentId`, `imagePath`, `sourceType: "standalone" | "clinical" | "research"`, `clinicalContext`, `projectId`, `projectName`, `updatedAt`), monotonic `documentVersion`, and `previousClinicalContext` preservation.
   - Synchronized `src/stores/case-context-store.ts` with `useWorkbenchContextStore` so clinical case selection (`openClinicalDocument`) and standalone slide opening (`openStandaloneDocument`) never conflict or leak clinical metadata onto standalone slides, while allowing one-click restoration of the previous clinical case.
   - Created `src/hooks/useActiveDocumentSync.ts` and connected **all 7 Slide Workbench tools** (`Detection.tsx`, `VisualIntelligence.tsx`, `Segmentation.tsx`, `ColorAnalysis.tsx`, `Editor.tsx`, `SpatialAnalysis.tsx`, `Morphometry.tsx`) to the shared document contract, keeping `workbench:load-image` as a legacy compatibility adapter.
2. **Centralized Background Job Polling (`P1`)**:
   - Refactored `src/stores/job-store.ts` into a singleton polling coordinator (`registerPollingConsumer`, `setFastPolling`, in-flight request deduplication, `lastUpdatedAt`, `loading`, `lastError`).
   - Removed independent `setInterval` polling loops from `src/components/Layout/Header.tsx` and `src/components/Layout/BottomStatusJobs.tsx`. Opening/closing the Jobs Drawer or Notifications popover adjusts polling cadence without spawning duplicate requests.
3. **Unified Command Registry & Keyboard Shortcuts (`P1`)**:
   - Upgraded `src/lib/commandRegistry.ts` with `kind` (`"navigation" | "action"`), structured `shortcutBinding` (including route exclusions such as `Ctrl+K` outside `/agent-workspace`), `isEnabled`, `matchCommandShortcut`, `findShortcutConflicts`, and `executeCommand`.
   - Moved global shortcut handling into `src/App.tsx` via `APP_COMMANDS`, removed the duplicate `keydown` listener from `src/components/Layout/Header.tsx`, and wired `src/components/Layout/CommandPaletteModal.tsx` directly to `executeCommand`.
4. **Worklist Recent Filter & Counts (`P1`)**:
   - Extracted pure filter/count logic into `src/pages/pathology/worklistFilters.ts` and updated `src/pages/pathology/WorklistPage.tsx`.
   - `recent` now filters non-archived cases by valid `modified_at` / `created_at` timestamps within the last 7 days (without fabricating missing dates) and matches `viewCounts.recent` to the filtered result count.
5. **Workbench Integration Test Suite (`P2`)**:
   - Added Vitest + React Testing Library (`vitest.config.ts`, `src/__tests__/workbench.integration.test.tsx`, `pnpm test`) covering Scenarios A–F (7-tool standalone sync, clinical workflow, clinical→standalone→restore context switching, single-poller job management & cancel/errors, all 7 legacy routes, session persistence safety, command registry conflicts/execution, and worklist recent filtering).
6. **Model Registry Audit (`P2`)**:
   - Audited `PathologyOnnxTab.tsx`, `AiAppsPage.tsx`, `Detection.tsx`, and `Trainable.tsx`. Confirmed that `PathologyOnnxTab` and `AiAppsPage` already read from the same Rust-managed `models_dir` (`get_models_directory`, `list_models_in_directory`, `inspect_detection_model`, `pathology_get_ai_registry`). No duplicate registry state was found that warranted risky refactoring.

## 2. Changed Files
- **Added**:
  - `src/hooks/useActiveDocumentSync.ts`
  - `src/pages/pathology/worklistFilters.ts`
  - `src/__tests__/workbench.integration.test.tsx`
  - `vitest.config.ts`
- **Modified**:
  - `package.json` (added `test` script and `vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom` devDependencies)
  - `src/stores/workbench-context-store.ts`
  - `src/stores/case-context-store.ts`
  - `src/stores/job-store.ts`
  - `src/lib/commandRegistry.ts`
  - `src/App.tsx`
  - `src/components/Layout/Header.tsx`
  - `src/components/Layout/BottomStatusJobs.tsx`
  - `src/components/Layout/CommandPaletteModal.tsx`
  - `src/components/tools/SlideWorkbench.tsx`
  - `src/components/tools/Detection.tsx`
  - `src/components/tools/VisualIntelligence.tsx`
  - `src/components/tools/Segmentation.tsx`
  - `src/components/tools/ColorAnalysis.tsx`
  - `src/components/tools/Editor.tsx`
  - `src/components/tools/SpatialAnalysis.tsx`
  - `src/components/tools/Morphometry.tsx`
  - `src/pages/pathology/WorklistPage.tsx`
  - `docs/architecture/TISSUEAI_FEATURE_PRESERVATION_MATRIX.md`
  - `docs/architecture/TISSUEAI_REDESIGN_IMPLEMENTATION_REPORT.md`

## 3. Verification & Build Results
- **Frontend Integration Tests (`pnpm test` / `vitest run`)**: **7 / 7 passed** in `419ms` (`src/__tests__/workbench.integration.test.tsx`).
- **TypeScript + Vite Production Build (`pnpm build` / `tsc && vite build`)**: **Passed with exit code 0** (`12677 modules transformed`, built in `1m 22s`).
- **Known Limitations / Not Tested in Headless CLI**:
  - Live Tauri desktop runtime tests (loading real `.svs`/`.ndpi` whole-slide images, executing live ONNX/DINOv3 inference, and running Rust `cargo test` in a live desktop session) were not executed in this headless environment; frontend integration tests use mocked `@tauri-apps/api/core` IPC responses.
