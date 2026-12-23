import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.tsx";
import "./styles.css";

// After an update, an open tab can ask for a file that no longer exists. Load the new version, once.
window.addEventListener("vite:preloadError", (event) => {
  if (sessionStorage.getItem("reloaded") === location.pathname) return;
  sessionStorage.setItem("reloaded", location.pathname);
  event.preventDefault();
  location.reload();
});

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
