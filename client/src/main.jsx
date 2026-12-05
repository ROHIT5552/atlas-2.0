import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./atlas/base.css";
import App from "./App.jsx";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import { Notifications } from "./atlas/Notifications.jsx";

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <ErrorBoundary>
        <Notifications>
          <App />
        </Notifications>
      </ErrorBoundary>
    </StrictMode>,
  );
}
