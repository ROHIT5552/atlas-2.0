import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Info, X } from "lucide-react";
import { NotificationContext } from "./notificationContext";
import "./notifications.css";

const MAX_NOTIFICATIONS = 3;
const DISPLAY_MS = 6500;

function Toast({ item, dismiss }) {
  useEffect(() => {
    const timer = setTimeout(() => dismiss(item.id), DISPLAY_MS);
    return () => clearTimeout(timer);
  }, [dismiss, item.id]);
  const Icon = item.tone === "success" ? CheckCircle2 : Info;
  return (
    <div className="atlas-toast" data-tone={item.tone}>
      <Icon size={18} aria-hidden="true" />
      <span>{item.message}</span>
      <button
        type="button"
        aria-label={`Dismiss notification: ${item.message}`}
        onClick={() => dismiss(item.id)}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

export function Notifications({ children }) {
  const [items, setItems] = useState([]);
  const nextId = useRef(0);
  const notify = useCallback((message, tone = "success") => {
    const item = { id: nextId.current++, message, tone };
    setItems((current) => [
      ...current
        .filter((entry) => entry.message !== message)
        .slice(-(MAX_NOTIFICATIONS - 1)),
      item,
    ]);
  }, []);
  const dismiss = useCallback((id) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);
  useEffect(() => {
    const onExport = () => notify("Export started.");
    window.addEventListener("atlas:export-started", onExport);
    return () => window.removeEventListener("atlas:export-started", onExport);
  }, [notify]);

  return (
    <NotificationContext.Provider value={notify}>
      {children}
      <div className="atlas-notifications" aria-label="Notifications">
        {items.map((item) => (
          <Toast key={item.id} item={item} dismiss={dismiss} />
        ))}
      </div>
      <span className="atlas-sr-only" role="status" aria-live="polite">
        {items.at(-1)?.message}
      </span>
    </NotificationContext.Provider>
  );
}
