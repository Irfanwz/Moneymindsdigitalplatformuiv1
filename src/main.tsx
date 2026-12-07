
  import { createRoot } from "react-dom/client";
  import App from "./app/App.tsx";
  import { AppErrorBoundary } from "./app/components/AppErrorBoundary.tsx";
  import "./styles/index.css";

  // After a redeploy, a tab that is still open asks for page chunks that no longer
  // exist. Reload once to pick up the new build.
  window.addEventListener("vite:preloadError", (event) => {
    const last = Number(sessionStorage.getItem("mm-chunk-reload") || 0);
    if (Date.now() - last < 10_000) return;
    sessionStorage.setItem("mm-chunk-reload", String(Date.now()));
    event.preventDefault();
    window.location.reload();
  });

  createRoot(document.getElementById("root")!).render(<AppErrorBoundary><App /></AppErrorBoundary>);
  