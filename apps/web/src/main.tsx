import { StrictMode, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/bricolage-grotesque/standard.css";
import "@fontsource-variable/jetbrains-mono";
import "./index.css";
import { App } from "./app";

const Rigor = lazy(() => import("./rigor-page").then((m) => ({ default: m.RigorPage })));
const path = location.pathname.replace(/\/$/, "");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {path === "/rigor" ? (
      <Suspense fallback={null}>
        <Rigor />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);
