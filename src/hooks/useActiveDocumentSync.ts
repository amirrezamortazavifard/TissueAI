import { useEffect, useRef, useCallback } from "react";
import { useWorkbenchContextStore } from "../stores/workbench-context-store";
import { useCaseContextStore } from "../stores/case-context-store";

export interface DocumentLoadGuard {
  isCurrent: () => boolean;
}

/**
 * Unified Active Document Context synchronization hook for all 7 Slide Workbench tools.
 * Supports:
 * 1. Open Document
 * 2. Switch Active Document
 * 3. Clear Active Document (via `onClearDocument`)
 * 4. Async Race Protection via monotonic request tokens (`DocumentLoadGuard`)
 * 5. Idempotent `notifyDocumentOpened(path)`
 * 6. Legacy `workbench:load-image` CustomEvent compatibility
 */
export function useActiveDocumentSync(
  currentToolImagePath: string | null | undefined,
  onLoadDocument: (path: string, guard: DocumentLoadGuard) => void | Promise<void>,
  onClearDocument?: () => void
) {
  const activeImagePath = useWorkbenchContextStore((s) => s.activeDocument.imagePath);
  const documentVersion = useWorkbenchContextStore((s) => s.documentVersion);

  const mountedRef = useRef(true);
  const requestTokenRef = useRef(0);
  const lastSyncedRef = useRef<{ path: string | null; version: number }>({
    path: currentToolImagePath ?? null,
    version: -1,
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestTokenRef.current += 1;
    };
  }, []);

  // Sync when the central Active Document changes (Open, Switch, or Clear)
  useEffect(() => {
    if (
      lastSyncedRef.current.path === activeImagePath &&
      lastSyncedRef.current.version === documentVersion
    ) {
      return;
    }

    // Handle Clear Active Document
    if (!activeImagePath) {
      const hadSyncedDoc =
        lastSyncedRef.current.path !== null || Boolean(currentToolImagePath);
      lastSyncedRef.current = { path: null, version: documentVersion };
      // Invalidate any in-flight async load immediately
      requestTokenRef.current += 1;
      if (hadSyncedDoc) {
        onClearDocument?.();
      }
      return;
    }

    // Initial mount where tool already restored the exact same image from its own session
    if (currentToolImagePath === activeImagePath && lastSyncedRef.current.version === -1) {
      lastSyncedRef.current = { path: activeImagePath, version: documentVersion };
      return;
    }

    const token = ++requestTokenRef.current;
    const guard: DocumentLoadGuard = {
      isCurrent: () => mountedRef.current && requestTokenRef.current === token,
    };

    lastSyncedRef.current = { path: activeImagePath, version: documentVersion };

    Promise.resolve(onLoadDocument(activeImagePath, guard)).catch(() => {
      // If the active request failed, allow retry on next explicit change
      if (guard.isCurrent()) {
        lastSyncedRef.current = { path: null, version: documentVersion };
      }
    });
  }, [activeImagePath, documentVersion, currentToolImagePath, onLoadDocument, onClearDocument]);

  // Legacy compatibility adapter for `workbench:load-image`
  useEffect(() => {
    const handler = (ev: Event) => {
      const p = (ev as CustomEvent<{ path?: string }>).detail?.path;
      if (!p) return;
      useWorkbenchContextStore.getState().openStandaloneDocument(p);
    };
    window.addEventListener("workbench:load-image", handler);
    return () => window.removeEventListener("workbench:load-image", handler);
  }, []);

  const notifyDocumentOpened = useCallback((path: string) => {
    const wb = useWorkbenchContextStore.getState();
    const caseCtx = useCaseContextStore.getState().activeContext;

    // Advance request token so any older external load cannot race with direct selection
    requestTokenRef.current += 1;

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

    // Idempotent check: already active as standalone with same path
    if (wb.activeDocument.sourceType === "standalone" && wb.activeDocument.imagePath === path) {
      lastSyncedRef.current = {
        path,
        version: wb.documentVersion,
      };
      return;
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
