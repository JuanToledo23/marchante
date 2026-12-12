import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { installPrompt } from "./lib/install";
import "./fonts.css";
import "./styles.css";

// Before React renders: Chrome may offer installing the page right away (SPEC 06).
installPrompt();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
