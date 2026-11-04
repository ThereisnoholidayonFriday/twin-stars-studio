import { useEffect, useState } from "react";
import { useProjectSessionVisibility } from "../projectActivity";

/** Local clock only: never persists ticks or imposes a request deadline. */
export default function RequestElapsed({ startedAt }: { startedAt: number }) {
  const visible = useProjectSessionVisibility();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!visible) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [visible, startedAt]);
  return (
    <small className="request-elapsed">
      已用时 {Math.max(0, Math.floor((now - startedAt) / 1000))} s
    </small>
  );
}
