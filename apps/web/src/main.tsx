import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { HostProvider } from "@earendil-works/chord/react";
import { host, startChord } from "./lib/chord";
void startChord();
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("Root element not found");

createRoot(root).render(
  <StrictMode>
    <HostProvider host={host}>
      <App />
    </HostProvider>
  </StrictMode>,
);
