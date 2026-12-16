import { useEffect, useMemo, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../../firebase";
import { canAccessTalkToUs, eligibleForTalkToUs } from "./talkToUsNavigation";

export function useTalkToUsAccess(uid, profile) {
  const projectId = db.app.options.projectId;
  const eligibleUid = uid && eligibleForTalkToUs(profile, projectId) ? uid : null;
  const subscription = useMemo(() => eligibleUid ? { uid: eligibleUid } : null, [eligibleUid]);
  const [grant, setGrant] = useState(null);

  useEffect(() => {
    if (!subscription) return;
    return onSnapshot(
      doc(db, "talk_to_us_access", subscription.uid),
      { includeMetadataChanges: true },
      snapshot => setGrant({
        subscription,
        pending: snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites,
        data: snapshot.data(),
      }),
      () => setGrant({ subscription, pending: false, data: null }),
    );
  }, [subscription]);

  if (!subscription) return "denied";
  if (grant?.subscription !== subscription || grant.pending) return "loading";
  return canAccessTalkToUs(profile, projectId, grant.data) ? "allowed" : "denied";
}
