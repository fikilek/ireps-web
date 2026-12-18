import { useEffect, useState } from "react";
import { collection, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { Link, Navigate, useLocation, useOutletContext, useParams } from "react-router-dom";
import { useAuth } from "../../auth/useAuth";
import { db } from "../../firebase";
import TalkToUsActivity from "./TalkToUsActivity";
import TalkToUsRegister from "./TalkToUsRegister";
import { hasManagedTalkToUsPush, canManageTalkToUsSettings, enquiryRegisterPath, talkToUsViews } from "./talkToUsNavigation";
import TalkToUsNotificationDelivery from "./TalkToUsNotificationDelivery";
import "./talkToUsManagement.css";

const reasons = {
  discussion: "Request a discussion", demo: "Request an iREPS demonstration",
  question: "Ask a question", feedback: "Provide feedback",
  partnership: "Explore a business partnership", other: "Other",
};

function useRows(factory) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!factory) return;
    const stream = factory();
    return onSnapshot(stream, { includeMetadataChanges: true }, snapshot => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
      setError(false);
      setRows(snapshot.docs.map(snapshotDoc => ({ ...snapshotDoc.data(), id: snapshotDoc.id })));
    }, () => {
      setRows(null);
      setError(true);
    });
  }, [factory]);
  return { rows, error };
}

function enquiryLink(id) {
  return `${enquiryRegisterPath}?enquiry=${encodeURIComponent(id)}`;
}

function usePersonalAlerts(uid) {
  const [alerts, setAlerts] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => onSnapshot(query(collection(db, "talk_to_us_notifications"), where("recipientUid", "==", uid)),
    { includeMetadataChanges: true }, snapshot => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
      setError(false);
      setAlerts(snapshot.docs.map(item => ({ ...item.data(), id: item.id }))
        .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)));
    }, () => { setError(true); setAlerts(null); }), [uid]);

  return { alerts, error };
}

function NotificationDeliveryView({ uid }) {
  const { alerts, error } = usePersonalAlerts(uid);
  const records = alerts?.map(alert => ({
    id: alert.id, enquiryId: alert.enquiryId, createdAt: alert.createdAt, channel: "In-app",
    outcome: "Available", recipient: "Signed-in recipient", attempts: null,
  }));
  return <TalkToUsNotificationDelivery records={records} error={error} availableChannels={["In-app"]} reasons={reasons} />;
}

function enquiryQuery() {
  return query(collection(db, "talk_to_us_enquiries"), orderBy("receivedAt", "desc"));
}

function ActivityView({ uid }) {
  const { rows, error: rowError } = useRows(enquiryQuery);
  const { alerts, error: alertError } = usePersonalAlerts(uid);
  return <TalkToUsActivity rows={rows} rowError={rowError} alerts={alerts} alertError={alertError} reasons={reasons} />;
}

function deliveryQuery() {
  return collection(db, "talk_to_us_push_deliveries");
}

function RegisterView({ uid, showDeliveries }) {
  const { rows, error } = useRows(enquiryQuery);
  const { alerts } = usePersonalAlerts(uid);
  const deliveries = useRows(showDeliveries ? deliveryQuery : null);
  return <>
    {showDeliveries && db.app.options.projectId === "ireps-test"
      && <Link className="btn btn-secondary" to="/talk-to-us/test-enquiry">Send a TEST enquiry</Link>}
    <TalkToUsRegister rows={rows} error={error} alerts={alerts} reasons={reasons} enquiryLink={enquiryLink}
      deliveries={showDeliveries ? deliveries : null} />
  </>;
}

export default function TalkToUsDevPage() {
  const { uid, profile } = useAuth();
  const { talkToUsAccess } = useOutletContext() || {};
  const { view } = useParams();
  const { search } = useLocation();
  if (talkToUsAccess === "loading") return <p role="status">Checking Talk To Us access…</p>;
  if (talkToUsAccess !== "allowed") return <Navigate to="/access-denied" replace />;

  if (!talkToUsViews.some(item => item.id === view)) {
    return <Navigate to={enquiryRegisterPath + search} replace />;
  }

  if (view === "activity") return <ActivityView uid={uid} />;
  if (view === "enquiry-register") {
    const project = db.app.options.projectId;
    return <RegisterView uid={uid} showDeliveries={hasManagedTalkToUsPush(project) && canManageTalkToUsSettings(profile, project)} />;
  }

  return <NotificationDeliveryView uid={uid} />;
}
