import { useEffect, useState } from "react";
import { collection, doc, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../../auth/useAuth";
import { db, functions } from "../../firebase";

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
      <h2>Enquiry details</h2>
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

function Register({ uid }) {
  const [params] = useSearchParams();
  const selected = params.get("enquiry");
  const { rows: enquiries, error } = useRows(enquiryQuery);
  const [alerts, setAlerts] = useState([]);
  const [alertError, setAlertError] = useState(false);
  useEffect(() => onSnapshot(query(collection(db, "talk_to_us_notifications"), where("recipientUid", "==", uid)),
    snapshot => {
      setAlertError(false);
      setAlerts(snapshot.docs.map(item => ({ ...item.data(), id: item.id }))
        .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)));
    }, () => { setAlertError(true); setAlerts([]); }), [uid]);

  return (
    <main>
      <h1>TalkToUs</h1>
      <details className="panel">
        <summary>Notifications ({alerts.filter(alert => !alert.readAt).length} unread)</summary>
        {alertError && <p role="alert">Notifications are unavailable.</p>}
        {alerts.map(alert => (
          <p key={alert.id}>
            <Link to={`?enquiry=${encodeURIComponent(alert.enquiryId)}`}>{alert.title} · {alert.reason}</Link>{" "}
            {!alert.readAt && <button type="button" onClick={async () => {
              try { await httpsCallable(functions, "markTalkToUsDevAlertRead")({ id: alert.id }); }
              catch { setAlertError(true); }
            }}>Mark read</button>}
          </p>
        ))}
      </details>
      <section className="panel">
        <h2>Enquiry Register</h2>
        {error && <p role="alert">The enquiry register is unavailable.</p>}
        {!error && enquiries === null && <p role="status">Loading enquiries…</p>}
        {enquiries?.length === 0 && <p>No enquiries yet.</p>}
        {enquiries?.length > 0 && (
          <ul>
            {enquiries.map(item => <li key={item.id}>
              <Link to={`?enquiry=${encodeURIComponent(item.id)}`}>
                {dateText(item.receivedAt)} · {reasons[item.reasonCode]} · {item.organisation}
              </Link>
            </li>)}
          </ul>
        )}
      </section>
      {selected && /^[a-z0-9]{20}$/iu.test(selected) && <EnquiryDetail id={selected} key={selected} />}
    </main>
  );
}

function enquiryQuery() {
  return query(collection(db, "talk_to_us_enquiries"), orderBy("receivedAt", "desc"));
}

export default function TalkToUsDevPage() {
  const { uid, profile } = useAuth();
  if (db.app.options.projectId !== "ireps2" || profile?.accountStatus !== "ACTIVE" ||
      profile?.employment?.serviceProvider?.id !== "smarsId") return <Navigate to="/access-denied" replace />;
  return <Register uid={uid} />;
}
