import { useCallback, useEffect, useRef, useState } from "react";
import { request } from "../services/atlas";

export default function useAtlasStartup(revision) {
  const [bootstrap, setBootstrap] = useState(null);
  const [bootstrapError, setBootstrapError] = useState("");
  const [sessionError, setSessionError] = useState("");
  const [user, setSessionUser] = useState(null);
  const sessionRevision = useRef(0);
  const setUser = useCallback((user) => {
    sessionRevision.current++;
    setSessionUser(user);
    setSessionError("");
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const expectedSessionRevision = sessionRevision.current;

    request("/bootstrap", { signal }).then(
      (data) => {
        if (signal.aborted) return;
        setBootstrap(data);
        setBootstrapError("");
      },
      (error) => {
        if (!signal.aborted) setBootstrapError(error.message);
      },
    );
    request("/session", { signal }).then(
      (data) => {
        if (
          signal.aborted ||
          sessionRevision.current !== expectedSessionRevision
        )
          return;
        setSessionUser(data.user);
        setSessionError("");
      },
      (error) => {
        if (
          !signal.aborted &&
          sessionRevision.current === expectedSessionRevision
        )
          setSessionError(error.message);
      },
    );

    return () => controller.abort();
  }, [revision]);

  return { bootstrap, bootstrapError, sessionError, user, setUser };
}
