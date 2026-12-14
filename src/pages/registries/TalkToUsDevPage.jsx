import { useEffect, useState } from "react";
import { collection, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { useAuth } from "../../auth/useAuth";
import { db, functions } from "../../firebase";
import TalkToUsRegister from "./TalkToUsRegister";
import { canAccessTalkToUs, talkToUsBase, talkToUsViews } from "./talkToUsNavigation";
import "./talkToUsDev.css";
import TalkToUsOverview from "./TalkToUsOverview";

const formatDate = new Intl.DateTimeFormat("en-ZA", {
  timeZone: "Africa/Johannesburg", dateStyle: "medium", timeStyle: "short",
});
const reasons = {
  discussion: "Request a discussion", demo: "Request an iREPS demonstration",
  question: "Ask a question", feedback: "Provide feedback",
  partnership: "Explore a business partnership", other: "Other",
};

function dateText(timestamp) {
  return timestamp ? formatDate.format(timestamp.toDate()) : "";
}

function useRows(factory) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const stream = factory();
    return onSnapshot(stream, snapshot => {
      setError(false);
      setRows(snapshot.docs.map(snapshotDoc => ({ ...snapshotDoc.data(), id: snapshotDoc.id })));
    }, () => {
      setRows(null);
      setError(true);
    });
  }, [factory]);
  return { rows, error };
}

const registerPath = `${talkToUsBase}/enquiry-register`;

function enquiryLink(id) {
  return `${registerPath}?enquiry=${encodeURIComponent(id)}`;
}

function Summary({ items }) {
  return (
    <div className="talk-to-us-metrics">
      {items.map(([label, value]) => (
        <section className="panel" key={label}>
          <span>{label}</span>
          <strong>{value ?? "NAv"}</strong>
        </section>
      ))}
    </div>
  );
}

function EnquiryActivity({ rows, error }) {
  return (
    <section className="panel">
      <h2>Operational activity</h2>
      {error && <p role="alert">The enquiry register is unavailable.</p>}
      {!error && rows === null && <p role="status">Loading enquiries…</p>}
      {rows?.length === 0 && <p>No enquiries yet.</p>}
      {rows?.length > 0 && <ul className="talk-to-us-feed">
        {rows.map(row => (
          <li key={row.id}>
            <Link to={enquiryLink(row.id)}>{reasons[row.reasonCode]}</Link>
            <span>{row.organisation}</span>
            <time>{dateText(row.receivedAt)} SAST</time>
          </li>
        ))}
      </ul>}
    </section>
  );
}

function usePersonalAlerts(uid) {
  const [alerts, setAlerts] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => onSnapshot(query(collection(db, "talk_to_us_notifications"), where("recipientUid", "==", uid)),
    snapshot => {
      setError(false);
      setAlerts(snapshot.docs.map(item => ({ ...item.data(), id: item.id }))
        .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)));
    }, () => { setError(true); setAlerts(null); }), [uid]);

  return { alerts, error, setError };
}

function NotificationDelivery({ uid }) {
  const { alerts, error, setError } = usePersonalAlerts(uid);
  async function markRead(id) {
    try {
      await httpsCallable(functions, "markTalkToUsDevAlertRead")({ id });
      setError(false);
    } catch {
      setError(true);
    }
  }

  return (
    <>
      <Summary items={[["In-app", alerts?.length], ["Unread", alerts?.filter(alert => !alert.readAt).length]]} />
      <section className="panel">
        <h2>Delivery register</h2>
        {error && <p role="alert">Notifications are unavailable.</p>}
        {!error && alerts === null && <p role="status">Loading notifications…</p>}
        {alerts?.length === 0 && <p>No notifications yet.</p>}
        {alerts?.length > 0 && <ul className="talk-to-us-feed">
          {alerts.map(alert => (
            <li key={alert.id}>
              <Link to={enquiryLink(alert.enquiryId)}>{alert.title} · {alert.reason}</Link>
              <time>{dateText(alert.createdAt)} SAST</time>
              {!alert.readAt && <button type="button" onClick={() => markRead(alert.id)}>Mark read</button>}
            </li>
          ))}
        </ul>}
      </section>
    </>
  );
}

function WebsiteAnalytics() {
  return (
    <section className="panel">
      <h2>Reporting unavailable</h2>
      <p>GA4 data is unavailable in DEV.</p>
    </section>
  );
}

function enquiryQuery() {
  return query(collection(db, "talk_to_us_enquiries"), orderBy("receivedAt", "desc"));
}

function EnquiryView() {
  const { rows, error } = useRows(enquiryQuery);
  return <EnquiryActivity rows={rows} error={error} />;
}

function RegisterView({ uid }) {
  const { rows, error } = useRows(enquiryQuery);
  const { alerts } = usePersonalAlerts(uid);
  return <TalkToUsRegister rows={rows} error={error} alerts={alerts} reasons={reasons} enquiryLink={enquiryLink} />;
}
function OverviewView({ uid }) {
  const { rows, error } = useRows(enquiryQuery);
  const { alerts, error: alertError } = usePersonalAlerts(uid);
  return <TalkToUsOverview rows={rows} error={error} alerts={alerts} alertError={alertError} reasons={reasons} enquiryLink={enquiryLink} />;
}
export default function TalkToUsDevPage() {
  const { uid, profile } = useAuth();
  const { view } = useParams();
  const { search } = useLocation();
  if (!canAccessTalkToUs(profile, db.app.options.projectId)) return <Navigate to="/access-denied" replace />;

  const active = talkToUsViews.find(item => item.id === view);
  if (!active) {
    const target = !view && !new URLSearchParams(search).has("enquiry")
      ? talkToUsBase + "/overview"
      : registerPath;
    return <Navigate to={target + search} replace />;
  }

  if (view === "overview") return <OverviewView uid={uid} />;
  if (view === "enquiry-register") return <RegisterView uid={uid} />;

  return (
    <div className="talk-to-us-module">
      <h1>{active.label}</h1>
      {view === "notification-delivery" && <NotificationDelivery uid={uid} />}
      {view === "website-analytics" && <WebsiteAnalytics />}
      {view === "activity" && <EnquiryView />}
    </div>
  );
}
