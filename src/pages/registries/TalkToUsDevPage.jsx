import { useEffect, useRef, useState } from "react";
import { collection, doc, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "../../auth/useAuth";
import { db, functions } from "../../firebase";
import IrepsTable from "../../components/table/IrepsTable";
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

function VoiceClip({ enquiryId }) {
  const [clip, setClip] = useState(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!clip) return;
    const objectUrl = URL.createObjectURL(clip);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [clip]);

  async function load() {
    setLoading(true);
    setError(false);
    try {
      const { data } = await httpsCallable(functions, "openTalkToUsDevVoice")({ enquiryId });
      const bytes = Uint8Array.from(atob(data.data), letter => letter.charCodeAt(0));
      setClip(new Blob([bytes], { type: data.contentType }));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }
  return (
    <div>
      {url ? <audio src={url} controls aria-label="Voice clip" /> :
        <button type="button" disabled={loading} onClick={load}>Play voice clip</button>}
      {error && <p role="alert">The voice clip could not be opened.</p>}
    </div>
  );
}

function EnquiryDetail({ id }) {
  const [item, setItem] = useState(undefined);
  const [error, setError] = useState(false);
  useEffect(() => onSnapshot(doc(db, "talk_to_us_enquiries", id),
    snapshot => setItem(snapshot.data() ?? null), () => setError(true)), [id]);
  if (error) return <p role="alert">The enquiry could not be opened.</p>;
  if (item === undefined) return <p role="status">Loading enquiry…</p>;
  if (!item) return <p>Enquiry unavailable.</p>;
  return (
    <section className="panel">
      <dl>
        <dt>Received</dt><dd>{dateText(item.receivedAt)} SAST</dd>
        <dt>Reason</dt><dd>{reasons[item.reasonCode]}</dd>
        {item.otherReason && <><dt>Please specify</dt><dd>{item.otherReason}</dd></>}
        <dt>Name</dt><dd>{item.name} {item.surname}</dd>
        <dt>Municipality / Organisation</dt><dd>{item.organisation}</dd>
        <dt>Email</dt><dd>{item.email}</dd>
        {item.voiceCallNumber && <><dt>Voice-call number</dt><dd>{item.voiceCallNumber}</dd></>}
        {item.whatsAppNumber && <><dt>WhatsApp number</dt><dd>{item.whatsAppNumber}</dd></>}
        {item.message && <><dt>Message</dt><dd style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.message}</dd></>}
      </dl>
      {item.voiceClip && <VoiceClip enquiryId={id} />}
    </section>
  );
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

function contentKind(item) {
  if (item.message && item.voiceClip) return "Text and voice";
  if (item.voiceClip) return "Voice only";
  if (item.message) return "Text only";
  return "Contact only";
}

const enquiryColumns = [
  {
    key: "received", label: "Enquiry / received",
    value: row => row.receivedAt?.toMillis(),
    render: row => <><Link to={enquiryLink(row.id)}>{row.id}</Link><small>{dateText(row.receivedAt)} SAST</small></>,
  },
  {
    key: "visitor", label: "Visitor / organisation",
    value: row => `${row.name} ${row.surname}`,
    render: row => <><strong>{row.name} {row.surname}</strong><small>{row.organisation}</small></>,
  },
  { key: "reason", label: "Enquiry reason", value: row => reasons[row.reasonCode] },
  { key: "content", label: "Message / voice", value: contentKind },
];

function EnquiryDrawer({ id }) {
  const navigate = useNavigate();
  const dialog = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    const element = dialog.current;
    element.showModal();
    return () => {
      element.close();
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  function close() {
    navigate(registerPath, { replace: true });
  }

  return (
    <dialog
      ref={dialog}
      className="talk-to-us-drawer"
      aria-label="Enquiry details"
      onCancel={event => { event.preventDefault(); close(); }}
    >
      <header><h2>Enquiry details</h2><button type="button" onClick={close} aria-label="Close enquiry details">Close</button></header>
      <EnquiryDetail id={id} />
    </dialog>
  );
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

function EnquiryRegister({ rows, error }) {
  const [params] = useSearchParams();
  const selected = params.get("enquiry");
  return (
    <>
      <Summary items={[
        ["Accepted enquiries", rows?.length],
        ["With voice clip", rows?.filter(row => row.voiceClip).length],
        ["Contact only", rows?.filter(row => contentKind(row) === "Contact only").length],
      ]} />
      <section className="panel">
        {error ? <p role="alert">The enquiry register is unavailable.</p> : (
          <IrepsTable
            title="Submitted enquiries"
            columns={enquiryColumns}
            rows={rows ?? []}
            loading={rows === null}
            showLoadingSpinner
            loadingText="Loading enquiries…"
            emptyText="No enquiries found."
            defaultSort={{ key: "received", direction: "desc" }}
            maxHeight="34rem"
            showRowCount={false}
            showClearFilters={false}
          />
        )}
      </section>
      {selected && /^[a-z0-9]{20}$/iu.test(selected) && <EnquiryDrawer id={selected} key={selected} />}
    </>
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

function EnquiryView({ view }) {
  const { rows, error } = useRows(enquiryQuery);
  return view === "activity"
    ? <EnquiryActivity rows={rows} error={error} />
    : <EnquiryRegister rows={rows} error={error} />;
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

  return (
    <div className="talk-to-us-module">
      <h1>{active.label}</h1>
      {view === "notification-delivery" && <NotificationDelivery uid={uid} />}
      {view === "website-analytics" && <WebsiteAnalytics />}
      {["enquiry-register", "activity"].includes(view) && <EnquiryView view={view} />}
    </div>
  );
}
