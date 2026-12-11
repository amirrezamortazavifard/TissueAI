import { Suspense, lazy, useEffect, useRef } from "react";
import { Routes, Route, Navigate, useParams, useLocation, useNavigate } from "react-router-dom";
import { NotificationProvider } from "./contexts/NotificationContext";
import ToastContainer from "./components/ToastContainer";
import { Toaster } from "./components/ui/sonner";
import MainLayout from "./components/Layout/MainLayout";
import ChatLayout from "./components/Layout/ChatLayout";
import Home from "./components/pages/Home";
import { useChatHydration } from "./hooks/useChatHydration";
import { useAppSettings } from "./hooks/useAppSettings";
import { useAppUpdaterStore } from "./hooks/useAppUpdater";
import { useInterfaceSettings } from "./hooks/useInterfaceSettings";
import { getSessionValue, setSessionValue } from "./lib/workspaceSession";
import { useWorkbenchContextStore } from "./stores/workbench-context-store";
import {
  APP_COMMANDS,
  executeCommand,
  matchCommandShortcut,
} from "./lib/commandRegistry";
import UpdateDialog from "./components/updater/UpdateDialog";
import ErrorDialog from "./containers/dialogs/ErrorDialog";
import OutOfContextPromiseModal from "./containers/dialogs/OutOfContextDialog";

const Settings = lazy(() => import("./components/pages/Settings"));
const ProviderDetail = lazy(() => import("./pages/settings/ProviderDetail"));
const About = lazy(() => import("./components/pages/About"));
const Help = lazy(() => import("./components/pages/Help"));
const SlideWorkbench = lazy(() => import("./components/tools/SlideWorkbench"));
const MultiSlide = lazy(() => import("./components/tools/MultiSlide"));
const Trainable = lazy(() => import("./components/tools/Trainable"));
const ThreeViewer = lazy(() => import("./components/tools/ThreeViewer/ThreeViewer"));
const AgentWorkspace = lazy(() => import("./components/tools/agent-workspace/index.tsx"));
const AnatomyApp = lazy(() => import("./components/anatomy/AnatomyApp").then(m => ({ default: m.AnatomyApp })));
const LlmModelsPage = lazy(() => import("./pages/llm/ModelsPage"));
const LlmMonitoring = lazy(() => import("./pages/llm/Monitoring"));
const LlmSettings = lazy(() => import("./pages/llm/Settings"));
const ProjectPage = lazy(() => import("./pages/project/ProjectPage"));
const WorklistPage = lazy(() => import("./pages/pathology/WorklistPage"));
const CaseWorkspacePage = lazy(() => import("./pages/pathology/CaseWorkspacePage"));
const KnowledgeLibraryPage = lazy(() => import("./pages/pathology/KnowledgeLibraryPage"));
const AiAppsPage = lazy(() => import("./pages/pathology/AiAppsPage"));

function LegacyChatThreadRedirect() {
  const { threadId } = useParams<{ threadId: string }>();
  return <Navigate to={threadId ? `/agent-workspace/${threadId}` : "/agent-workspace"} replace />;
}

function PageLoader() {
  return (
    <div className="h-full w-full flex items-center justify-center" style={{ background: "transparent" }}>
      <div className="spinner-lg" />
    </div>
  );
}

function App() {
  useChatHydration();
  const notificationPosition = useInterfaceSettings((s) => s.notificationPosition);
  const location = useLocation();
  const navigate = useNavigate();
  const restoredRouteRef = useRef(false);

  // Restore last active route on initial app startup (like VS Code reopen)
  useEffect(() => {
    if (restoredRouteRef.current) return;
    restoredRouteRef.current = true;
    const savedRoute = getSessionValue<string>("app:last_route", "/");
    if (
      savedRoute &&
      savedRoute !== "/" &&
      location.pathname === "/" &&
      !location.search
    ) {
      navigate(savedRoute, { replace: true });
    }
  }, []);

  // Continuously persist active route across all tabs & layouts
  useEffect(() => {
    if (!restoredRouteRef.current) return;
    const fullRoute = `${location.pathname}${location.search}`;
    setSessionValue("app:last_route", fullRoute, 200);
  }, [location.pathname, location.search]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const w = typeof window !== "undefined" ? (window as any) : null;
      try {
        w?.__splashStep?.(75, "Settings", "Loading user & AI configuration");
        await useAppSettings.getState().loadSettings();
        if (!cancelled) {
          w?.__splashStep?.(94, "Interface", "Hydrating React workspace");
        }
      } finally {
        if (!cancelled) {
          w?.__splashExit?.();
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Global Telegram-style App Updater lifecycle: event bridge, startup check, 4h polling & reconnect retry
  useEffect(() => {
    const store = useAppUpdaterStore.getState();
    const stopListener = store.initUpdaterListener();

    let startupTimer: number | null = null;
    if (useAppSettings.getState().settings.check_updates_on_startup) {
      startupTimer = window.setTimeout(() => {
        void useAppUpdaterStore.getState().checkForUpdate(false);
      }, 3500);
    }

    const periodicTimer = window.setInterval(() => {
      if (useAppSettings.getState().settings.check_updates_on_startup) {
        void useAppUpdaterStore.getState().checkForUpdate(false);
      }
    }, 4 * 60 * 60 * 1000);

    const onOnline = () => {
      const snap = useAppUpdaterStore.getState().snapshot;
      if (
        snap.phase === "error" &&
        (snap.error?.code === "network" || snap.error?.code === "timeout")
      ) {
        void useAppUpdaterStore.getState().checkForUpdate(false);
      }
    };
    window.addEventListener("online", onOnline);

    return () => {
      if (startupTimer !== null) window.clearTimeout(startupTimer);
      window.clearInterval(periodicTimer);
      window.removeEventListener("online", onOnline);
      stopListener();
    };
  }, []);

  // Desktop Keyboard Shortcuts & Context Menu Handlers (P0-07)
  useEffect(() => {
    const handleContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      // Allow context menu in text inputs, textareas, and explicitly selectable containers
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          target.closest("[data-allow-context-menu]"))
      ) {
        return;
      }
      // Prevent browser inspect context menu on canvas/system UI
      e.preventDefault();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // Disable F12 (Developer Tools in production desktop mode)
      if (e.key === "F12") {
        e.preventDefault();
      }

      // Central Command Registry keyboard shortcut dispatch
      for (const cmd of APP_COMMANDS) {
        if (matchCommandShortcut(e, cmd, location.pathname)) {
          e.preventDefault();
          executeCommand(cmd, {
            navigate,
            context: {
              pathname: location.pathname,
              hasActiveImage: Boolean(useWorkbenchContextStore.getState().activeDocument.imagePath),
            },
          });
          return;
        }
      }

      // Prevent accidental page source or browser print dialog
      if ((e.ctrlKey || e.metaKey) && (e.key === "u" || e.key === "U")) {
        e.preventDefault();
      }
    };

    window.addEventListener("contextmenu", handleContextMenu);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("contextmenu", handleContextMenu);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [location.pathname, navigate]);

  return (
    <NotificationProvider>
      <ToastContainer />
      <Toaster
        position={notificationPosition}
        offset={notificationPosition.startsWith("top") ? 56 : 38}
        closeButton
        richColors
      />
      <UpdateDialog />
      <Routes>
      <Route path="/" element={<MainLayout />}>
        <Route index element={<Home />} />
        <Route
          path="settings"
          element={
            <Suspense fallback={<PageLoader />}>
              <Settings />
            </Suspense>
          }
        />
        <Route
          path="settings/providers/:providerName"
          element={
            <Suspense fallback={<PageLoader />}>
              <ProviderDetail />
            </Suspense>
          }
        />
        <Route
          path="help"
          element={
            <Suspense fallback={<PageLoader />}>
              <Help />
            </Suspense>
          }
        />
        <Route
          path="about"
          element={
            <Suspense fallback={<PageLoader />}>
              <About />
            </Suspense>
          }
        />
        <Route path="chat" element={<Navigate to="/agent-workspace" replace />} />
        <Route path="llm/chat" element={<Navigate to="/agent-workspace" replace />} />
        <Route path="llm/chat/:threadId" element={<LegacyChatThreadRedirect />} />
        <Route
          path="workbench"
          element={
            <Suspense fallback={<PageLoader />}>
              <SlideWorkbench />
            </Suspense>
          }
        />
        <Route
          path="detection"
          element={
            <Suspense fallback={<PageLoader />}>
              <SlideWorkbench defaultTool="detection" />
            </Suspense>
          }
        />
        <Route
          path="multi-slide"
          element={
            <Suspense fallback={<PageLoader />}>
              <MultiSlide />
            </Suspense>
          }
        />
        <Route
          path="trainable"
          element={
            <Suspense fallback={<PageLoader />}>
              <Trainable />
            </Suspense>
          }
        />
        <Route
          path="color-analysis"
          element={
            <Suspense fallback={<PageLoader />}>
              <SlideWorkbench defaultTool="color-analysis" />
            </Suspense>
          }
        />
        <Route
          path="editor"
          element={
            <Suspense fallback={<PageLoader />}>
              <SlideWorkbench defaultTool="editor" />
            </Suspense>
          }
        />
        <Route
          path="three"
          element={
            <Suspense fallback={<PageLoader />}>
              <ThreeViewer />
            </Suspense>
          }
        />
        <Route
          path="anatomy"
          element={
            <Suspense fallback={<PageLoader />}>
              <AnatomyApp />
            </Suspense>
          }
        />
        <Route
          path="segmentation"
          element={
            <Suspense fallback={<PageLoader />}>
              <SlideWorkbench defaultTool="segmentation" />
            </Suspense>
          }
        />
        <Route
          path="visual-intelligence"
          element={
            <Suspense fallback={<PageLoader />}>
              <SlideWorkbench defaultTool="visual-intelligence" />
            </Suspense>
          }
        />
        <Route
          path="spatial-analysis"
          element={
            <Suspense fallback={<PageLoader />}>
              <SlideWorkbench defaultTool="spatial-analysis" />
            </Suspense>
          }
        />
        <Route
          path="morphometry"
          element={
            <Suspense fallback={<PageLoader />}>
              <SlideWorkbench defaultTool="morphometry" />
            </Suspense>
          }
        />
        <Route
          path="agent-workspace/:threadId?"
          element={
            <Suspense fallback={<PageLoader />}>
              <AgentWorkspace />
            </Suspense>
          }
        />
        <Route
          path="llm"
          element={
            <Suspense fallback={<PageLoader />}>
              <LlmModelsPage />
            </Suspense>
          }
        />
        <Route path="llm/models" element={<Navigate to="/llm" replace />} />
        <Route
          path="llm/monitoring"
          element={
            <Suspense fallback={<PageLoader />}>
              <LlmMonitoring />
            </Suspense>
          }
        />
        <Route
          path="llm/settings"
          element={
            <Suspense fallback={<PageLoader />}>
              <LlmSettings />
            </Suspense>
          }
        />
        <Route path="agent-settings" element={<Navigate to="/llm" replace />} />
        <Route path="mcp-settings" element={<Navigate to="/llm?tab=mcp" replace />} />
        <Route
          path="worklist"
          element={
            <Suspense fallback={<PageLoader />}>
              <WorklistPage />
            </Suspense>
          }
        />
        <Route path="pathologist" element={<Navigate to="/worklist" replace />} />
        <Route
          path="cases/:caseId"
          element={
            <Suspense fallback={<PageLoader />}>
              <CaseWorkspacePage />
            </Suspense>
          }
        />
        <Route
          path="knowledge"
          element={
            <Suspense fallback={<PageLoader />}>
              <KnowledgeLibraryPage />
            </Suspense>
          }
        />
        <Route
          path="ai-apps"
          element={
            <Suspense fallback={<PageLoader />}>
              <AiAppsPage />
            </Suspense>
          }
        />
      </Route>
      <Route path="/project/:projectId" element={<ChatLayout />}>
        <Route index element={
          <Suspense fallback={<PageLoader />}>
            <ProjectPage />
          </Suspense>
        } />
      </Route>
      </Routes>
      <ErrorDialog />
      <OutOfContextPromiseModal />
    </NotificationProvider>
  );
}

export default App;
