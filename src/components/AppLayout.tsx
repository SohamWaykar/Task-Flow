import { Sidebar } from "./Sidebar";
import { Outlet } from "react-router-dom";

export const AppLayout = () => (
  <div className="flex h-screen w-full overflow-hidden bg-background">
    <Sidebar />
    <main className="flex-1 overflow-hidden">
      <Outlet />
    </main>
  </div>
);
