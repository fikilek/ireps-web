import { useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { Link } from "react-router-dom";
import { functions } from "../../firebase";
import { enquiryRegisterPath } from "./talkToUsNavigation";

const submit = httpsCallable(functions, "submitTalkToUsTestEnquiry");

export default function TalkToUsTestEnquiry() {
  const attempt = useRef(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState(null);

  async function send(event) {
    event.preventDefault();
    if (pending) return;

    const form = event.currentTarget;
    const fields = new FormData(form);
    const name = fields.get("name").trim();
    if (!name) {
      setError("Enter an enquiry name.");
      return;
    }

    const message = fields.get("message").trim();
    const fingerprint = JSON.stringify([name, message]);
    if (attempt.current?.fingerprint !== fingerprint) {
      attempt.current = { fingerprint, submissionKey: crypto.randomUUID() };
    }

    setPending(true);
    setError("");
    setReceipt(null);
    try {
      const result = await submit({ name, message, submissionKey: attempt.current.submissionKey });
      setReceipt(result.data.enquiryId);
      form.reset();
      attempt.current = null;
    } catch (err) {
      setError(err.code === "functions/invalid-argument" ? err.message : "Could not confirm the TEST enquiry. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="page" aria-labelledby="test-enquiry-heading">
      <Link to={enquiryRegisterPath}>Back to Enquiry Register</Link>
      <form className="panel talk-to-us-test-form" onSubmit={send}>
        <h1 id="test-enquiry-heading">Send a TEST enquiry</h1>
        <p>Use sample information to test Talk To Us push delivery.</p>
        <label>Enquiry name <input name="name" maxLength={100} required disabled={pending} /></label>
        <label>Message <textarea name="message" maxLength={2000} rows={4} disabled={pending} /></label>
        {error && <p role="alert">{error}</p>}
        {receipt && <p role="status">Enquiry received. <Link to={enquiryRegisterPath + "?enquiry=" + receipt}>Open enquiry</Link></p>}
        <button className="btn btn-primary" disabled={pending}>{pending ? "Sending…" : "Send TEST enquiry"}</button>
      </form>
    </section>
  );
}
