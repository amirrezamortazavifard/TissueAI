import { useEffect, useRef, useCallback } from "react";
import { useWorkbenchContextStore } from "../stores/workbench-context-store";
import { useCaseContextStore } from "../stores/case-context-store";

/**
 * Unified Active Document Context synchronization hook for all 7 Slide Workbench tools.
 * - Subscribes to `useWorkbenchContextStore.activeDocument` & `documentVersion`
 * - Preserves compatibility with legacy `workbench:load-image` CustomEvents
 * - Provides `notifyDocumentOpened(path)` when a tool loads an image directly
 */
export function useActiveDocumentSync(
  currentToolImagePath: string | null | undefined,
  onLoadDocument: (path: string) => void | Promise<void>
) {
  const activeImagePath = useWorkbenchContextStore((s) => s.activeDocument.imagePath);
  const documentVersion = useWorkbenchContextStore((s) => s.documentVersion);
  const lastSyncedRef = useRef<{ path: string | null; version: number }>({
    path: currentToolImagePath ?? null,
    version: -1,
  });

  // Sync when the central Active Document changes
  useEffect(() => {
    if (!activeImagePath) return;
    if (
      lastSyncedRef.current.path === activeImagePath &&
      lastSyncedRef.current.version === documentVersion
    ) {
      return;
    }
    if (currentToolImagePath === activeImagePath && lastSyncedRef.current.version === -1) {
      lastSyncedRef.current = { path: activeImagePath, version: documentVersion };
      return;
    }
    lastSyncedRef.current = { path: activeImagePath, version: documentVersion };
    void onLoadDocument(activeImagePath);
  }, [activeImagePath, documentVersion, currentToolImagePath, onLoadDocument]);

  // Legacy compatibility adapter for `workbench:load-image`
  useEffect(() => {
    const handler = (ev: Event) => {
      const p = (ev as CustomEvent<{ path?: string }>).detail?.path;
      if (!p) return;
      const wb = useWorkbenchContextStore.getState();
      if (wb.activeDocument.imagePath !== p) {
        wb.openStandaloneDocument(p);
      }
    };
    window.addEventListener("workbench:load-image", handler);
    return () => window.removeEventListener("workbench:load-image", handler);
  }, []);

  const notifyDocumentOpened = useCallback((path: string) => {
    const wb = useWorkbenchContextStore.getState();
    const caseCtx = useCaseContextStore.getState().activeContext;
    if (caseCtx?.imagePath === path) {
      if (wb.activeDocument.sourceType !== "clinical" || wb.activeDocument.imagePath !== path) {
        wb.openClinicalDocument(caseCtx);
      }
      lastSyncedRef.current = {
        path,
        version: useWorkbenchContextStore.getState().documentVersion,
      };
      return;
    }

    // Opening a different image directly switches active document to standalone
    // while preserving previousClinicalContext in the workbench store
    if (caseCtx && caseCtx.imagePath !== path) {
      useCaseContextStore.getState().clearCaseContext();
    }
    wb.openStandaloneDocument(path);
    lastSyncedRef.current = {
      path,
      version: useWorkbenchContextStore.getState().documentVersion,
    };
  }, []);

  return {
    activeDocument: useWorkbenchContextStore((s) => s.activeDocument),
    notifyDocumentOpened,
  };
}
