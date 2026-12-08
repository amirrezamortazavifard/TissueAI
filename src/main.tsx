import "./styles/index.css";
import "./styles/anatomy.css";
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ThemeProvider } from "./contexts/ThemeContext";
import { ErrorBoundary } from "./components/ErrorBoundary";
import App from "./App";
import { initializeServiceHubStore } from "./hooks/useServiceHub";
import { defaultServiceHub } from "./lib/serviceHub";
import {
  hydrateWorkspaceSession,
  initWorkspaceSessionLifecycle,
} from "./lib/workspaceSession";

initializeServiceHubStore(defaultServiceHub);
initWorkspaceSessionLifecycle();

async function bootstrap() {
  await hydrateWorkspaceSession().catch(() => {});

  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <ErrorBoundary>
        <ThemeProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </ThemeProvider>
      </ErrorBoundary>
    </React.StrictMode>
  );
}

void bootstrap();
