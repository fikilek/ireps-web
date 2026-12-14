import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";

export default function useTalkToUsDevVisits(days, uid) {
  const [report, setReport] = useState(null);
  useEffect(() => {
    if (!uid) return;
    const read = httpsCallable(functions, "readTalkToUsDevVisits", { timeout: 30_000 });
    let closed = false;
    let pending = false;

    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const { data } = await read({ days });
        if (!closed) setReport({ days, uid, count: Number.isSafeInteger(data?.count) && data.count >= 0 ? data.count : null });
      } catch {
        if (!closed) setReport({ days, uid, count: null });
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
  return report?.days === days && report.uid === uid ? report.count : null;
}
