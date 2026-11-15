import { Outlet } from "react-router-dom";
import Sidebar from "./Sidebar";
import Header from "./Header";
import BottomStatusJobs from "./BottomStatusJobs";

export default function MainLayout() {
  return (
    <div className="app-layout">
      <div className="app-bg-orb app-bg-orb-1" />
      <div className="app-bg-orb app-bg-orb-2" />
      <div className="app-bg-orb app-bg-orb-3" />

      {/* Top Header / App Titlebar */}
      <Header />

      {/* Workstation Inner Stage with Docked Sidebar & Workspace Canvas */}
      <div className="app-layout-inner flex flex-1 min-h-0 overflow-hidden">
        <Sidebar />
        <main className="app-main page-enter flex-1 min-w-0 min-h-0 overflow-hidden relative">
          <Outlet />
        </main>
      </div>

      {/* Persistent Scientific Status & Background Jobs Bar */}
      <BottomStatusJobs />
    </div>
  );
}
