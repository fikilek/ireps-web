import { useEffect, useRef, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { Link } from "react-router-dom";
import { db, functions } from "../../firebase";
import { Icon, ManagementPanel } from "./TalkToUsManagementParts";
import { enquiryDate } from "./talkToUsReporting";
import { talkToUsBase } from "./talkToUsNavigation";

function VoiceClip({ enquiryId }) {
  const [clip, setClip] = useState(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const player = useRef(null);
  useEffect(() => {
    if (!clip) return;
    const objectUrl = URL.createObjectURL(clip);
    const audio = player.current;
    audio.src = objectUrl;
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
    <>
      {clip ? <audio ref={player} controls preload="metadata" aria-label="Voice clip" /> :
        <button className="btn" type="button" disabled={loading} onClick={load}>{loading ? "Opening voice clip…" : "Open voice clip"}</button>}
      {error && <p role="alert">The voice clip could not be opened.</p>}
    </>
  );
}

function Field({ label, value, wide }) {
  return <div className={wide ? "detail-wide" : undefined}><dt>{label}</dt><dd>{value || "Not supplied"}</dd></div>;
}

function EnquiryDetails({ id, reasons, alert }) {
  const [record, setRecord] = useState(undefined);
  const [error, setError] = useState(false);
  useEffect(() => onSnapshot(doc(db, "talk_to_us_enquiries", id),
    snapshot => setRecord(snapshot.data() ?? null), () => setError(true)), [id]);
  if (error) return <p role="alert">The enquiry could not be opened.</p>;
  if (record === undefined) return <p role="status">Loading enquiry…</p>;
  if (!record) return <p>Enquiry unavailable.</p>;
  const received = enquiryDate(record.receivedAt);
  const reason = reasons[record.reasonCode];
  return (
    <>
      <ManagementPanel title="Submission" subtitle={"Received " + received} source="Firestore">
        <div className="status ok">Accepted enquiry</div>
        <dl className="detailgrid">
          <Field label="Enquiry reason" value={reason} />
          <Field label="Received" value={received} />
          {record.otherReason && <Field label="Please specify" value={record.otherReason} wide />}
        </dl>
      </ManagementPanel>
      <ManagementPanel title="Contact information" subtitle="Private submitted data">
        <dl className="detailgrid">
          <Field label="Name" value={record.name} />
          <Field label="Surname" value={record.surname} />
          <Field label="Municipality / Organisation" value={record.organisation} />
          <Field label="Email address" value={record.email} />
          <Field label="Voice-call number" value={record.voiceCallNumber} />
          <Field label="WhatsApp number" value={record.whatsAppNumber} />
        </dl>
      </ManagementPanel>
      <ManagementPanel title="Written message" subtitle="Optional field">
        <p className="message">{record.message || "No written message supplied."}</p>
      </ManagementPanel>
      <ManagementPanel title="Voice clip" subtitle="Optional · private audio">
        {record.voiceClip ? <VoiceClip enquiryId={id} /> : <div className="subtle">No voice clip attached.</div>}
      </ManagementPanel>
      <ManagementPanel title="Notification outcomes" subtitle="Independent records · new-enquiry alerts" source="Firestore">
        {alert ? <div className="feedrow">
          <div className="feedbody"><strong>In-app</strong><p><span className="status ok">Recorded</span></p></div>
          <Link className="btn link" to={talkToUsBase + "/notification-delivery"}>Inspect <Icon name="arrow" /></Link>
        </div> : <div className="subtle">No in-app alert record is available to this account for this enquiry.</div>}
      </ManagementPanel>
      <ManagementPanel title="Recorded activity" subtitle="Enquiry and alert records" source="Firestore">
        <div className="feedrow">
          <div className="feedico teal"><Icon name="inbox" /></div>
          <div className="feedbody"><strong>Enquiry accepted</strong><p>{reason}</p></div>
          <time>{received}</time>
        </div>
      </ManagementPanel>
    </>
  );
}

export default function TalkToUsEnquiryDrawer({ id, reasons, alert, close, fallbackFocusId = "enquiry-register-title" }) {
  const dialog = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    const element = dialog.current;
    element.showModal();
    return () => {
      element.close();
      if (previous instanceof HTMLElement && previous !== document.body && previous.isConnected) previous.focus();
      else document.getElementById(fallbackFocusId)?.focus();
    };
  }, [fallbackFocusId]);

  return (
    <dialog ref={dialog} className="talk-to-us-register talk-to-us-management drawer" aria-labelledby="enquiry-drawer-title"
      onCancel={event => { event.preventDefault(); close(); }}>
      <header className="drawerhead">
        <div className="spacer"><div className="eyebrow">PRIVATE ENQUIRY</div><h2 id="enquiry-drawer-title">{id}</h2></div>
        <button className="iconbtn" type="button" aria-label="Close details" onClick={close}>✕</button>
      </header>
      <div className="drawerbody"><EnquiryDetails id={id} reasons={reasons} alert={alert} /></div>
    </dialog>
  );
}
