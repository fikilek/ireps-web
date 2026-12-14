import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";

export default function useTalkToUsDevOverview(days, uid) {
  const [report, setReport] = useState(null);
  useEffect(() => {
    if (!uid || functions.app.options.projectId !== "ireps2") return;
    const read = httpsCallable(functions, "readTalkToUsDevVisits", { timeout: 30_000 });
    let closed = false;
    let pending = false;

    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const { data } = await read({ days, report: "overview" });
        if (!closed) setReport({ days, uid, data });
      } catch {
        if (!closed) setReport({ days, uid, data: null });
      } finally {
        pending = false;
      }
    }

    void refresh();
    const interval = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      closed = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [days, uid]);
  return report?.days === days && report.uid === uid ? report.data : null;
}
