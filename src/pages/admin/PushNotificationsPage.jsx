import { useEffect, useRef, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { Link, Navigate, useParams } from "react-router-dom";
import { useAuth } from "../../auth/useAuth";
import IrepsTable from "../../components/table/IrepsTable";
import { db, functions } from "../../firebase";
import { canManageTalkToUsSettings } from "../registries/talkToUsNavigation";
import "../registries/talkToUsManagement.css";
import "./talkToUsSettings.css";

const base = "/admin/settings/push-notifications";
const writeDestinations = httpsCallable(functions, "setSpuPushDestinations");
const featureOptions = ["On", "Off"];
const featureText = on => on ? "On" : "Off";
const roleText = role => role === "SALES" ? "Sales" : role || "NAv";

function useDirectory(path) {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => path ? onSnapshot(collection(db, path), { includeMetadataChanges: true }, result => {
    if (result.metadata.fromCache || result.metadata.hasPendingWrites) return;
    setSnapshot(result.docs.map(doc => ({ ...doc.data(), id: doc.id })));
    setError(false);
  }, () => setError(true)) : undefined, [path]);
  return { snapshot, error };
}

function PushDirectory({ devices }) {
  const directory = useDirectory(devices ? "push_notification_devices" : "users");
  const policies = useDirectory(devices ? null : "push_notification_users");
  const [changes, setChanges] = useState(new Map());
  const [selected, setSelected] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const modal = useRef(null);
  const title = devices ? "Devices" : "Users";
  const loading = !directory.snapshot || (!devices && !policies.snapshot);
  const error = directory.error || (!devices && policies.error);
  const grants = new Map((policies.snapshot ?? []).map(row => [row.id, row.talkToUs === true]));
  const rows = (loading ? [] : directory.snapshot).map(row => {
    const profile = row.profile ?? {};
    const name = profile.displayName?.trim() || [profile.name, profile.surname].filter(Boolean).join(" ").trim()
      || profile.email || row.email || row.id;
    const previous = devices ? row.talkToUs === true : grants.get(row.id) === true;
    return { ...row, name, role: roleText(row.employment?.role ?? row.role), previous, on: changes.get(row.id)?.on ?? previous };
  });
  const current = rows.find(row => row.id === selected);

  useEffect(() => {
    if (dialog && !modal.current.open) modal.current.showModal();
    if (!dialog && modal.current.open) modal.current.close();
  }, [dialog]);

  async function submit(payload, success) {
    setBusy(true);
    setNotice(null);
    try {
      const { data } = await writeDestinations(payload);
      success(data);
    } catch (failure) {
      const expected = ["functions/already-exists", "functions/invalid-argument", "functions/aborted",
        "functions/permission-denied", "functions/not-found"].includes(failure.code);
      setNotice({ error: true, message: expected ? failure.message : "Could not save. Try again." });
    } finally {
      setBusy(false);
    }
  }

  function edit(row, on) {
    setNotice(null);
    setChanges(existing => {
      const next = new Map(existing);
      const previous = next.get(row.id)?.previous ?? row.previous;
      if (on === previous) next.delete(row.id);
      else next.set(row.id, { id: row.id, on, previous });
      return next;
    });
  }

  function save() {
    void submit({ action: devices ? "devices" : "users", changes: [...changes.values()] }, () => {
      setChanges(new Map());
      setNotice({ message: "Changes saved." });
    });
  }

  function editDevice(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const action = dialog.action;
    if (action === "add") {
      void submit({ action, mobileNumber: values.get("number") }, ({ code }) => setDialog({ action: "showCode", code }));
    } else if (action === "confirm") {
      void submit({ action, id: dialog.id, confirmation: values.get("confirmation") }, () => {
        setDialog(null);
        setNotice({ message: "Device paired." });
      });
    } else if (action === "remove") {
      void submit({ action, id: dialog.id }, () => {
        setDialog(null);
        setSelected(null);
        setChanges(existing => {
          const next = new Map(existing);
          next.delete(dialog.id);
          return next;
        });
        setNotice({ message: "Device removed." });
      });
    }
  }

  const featureColumn = {
    key: "talkToUs", label: "Talk To Us", filter: "select", filterOptions: featureOptions,
    value: row => featureText(row.on),
    render: row => <label className="talk-to-us-settings-switch">
      <input type="checkbox" role="switch" aria-label={"Talk To Us for " + (devices ? row.mobileNumber : row.name)}
        checked={row.on} disabled={busy} onChange={event => edit(row, event.target.checked)} />
      <span>{featureText(row.on)}</span>
    </label>,
  };
  const columns = devices ? [{
    key: "mobileNumber", label: "Mobile number", filter: "text", value: row => row.mobileNumber,
    render: row => <div className="talk-to-us-settings-user">
      <button type="button" className="btn" aria-pressed={selected === row.id}
        onClick={() => setSelected(id => id === row.id ? null : row.id)}>{row.mobileNumber}</button>
      {row.pairingState === "PENDING" && <small>Waiting for pairing</small>}
      {row.pairingState === "CLAIMED" && <small>Waiting for confirmation</small>}
    </div>,
  }, featureColumn] : [
    { key: "name", label: "User", filter: "text", value: row => row.name,
      render: row => <strong>{row.name}</strong> },
    { key: "role", label: "Role", filter: "select", filterOptions: [...new Set(rows.map(row => row.role))].sort(),
      value: row => row.role },
    featureColumn,
  ];

  const actions = devices && <div className="talk-to-us-settings-actions">
    {current?.pairingState === "CLAIMED" && (
      <button className="btn" type="button" disabled={busy}
        onClick={() => setDialog({ action: "confirm", id: current.id })}>Confirm pairing</button>
    )}
    {current && current.pairingState !== "PAIRED" && (
      <button className="btn" type="button" disabled={busy} onClick={() => {
        void submit({ action: "code", id: current.id }, ({ code }) => setDialog({ action: "showCode", code }));
      }}>New pairing code</button>
    )}
    <button className="btn" type="button" disabled={!current || busy}
      onClick={() => setDialog({ action: "remove", id: current.id, number: current.mobileNumber })}>Remove device</button>
    <button className="btn" type="button" disabled={busy}
      onClick={() => setDialog({ action: "add" })}>Add device</button>
  </div>;

  return (
    <>
      <Link className="btn link talk-to-us-settings-back" to={base}>Back to Push Notifications</Link>
      <header className="header">
        <div><h1>{title}</h1><p>{devices
          ? "Choose which push notifications iREPS can send to each handset."
          : "Choose which push notifications iREPS can send to each account."}</p></div>
        <div className="talk-to-us-settings-actions">
          <button className="btn" type="button" disabled={busy || !changes.size} onClick={() => setChanges(new Map())}>Cancel</button>
          <button className="btn blue" type="button" disabled={busy || loading || error || !changes.size} onClick={save}>Save changes</button>
        </div>
      </header>
      {notice && !dialog && <p role={notice.error ? "alert" : "status"}>{notice.message}</p>}
      {error ? <p role="alert">Could not load {title.toLowerCase()}.</p> : (
        <IrepsTable title={title} rows={rows} columns={columns} loading={loading}
          showDownloads={false} toolbar={actions} emptyText={devices ? "No devices registered." : "No users match the filters."} />
      )}
      <dialog ref={modal} className="panel" style={{ width: "min(420px, 92%)" }} onCancel={() => setDialog(null)}>
        {dialog && <form onSubmit={editDevice} key={dialog.action}>
          <h2>{({ add: "Add device", showCode: "Pair this phone", confirm: "Confirm pairing", remove: "Remove device?" })[dialog.action]}</h2>
          {dialog.action === "add" && <label>Mobile number <input name="number" type="tel" required aria-label="Mobile number" /></label>}
          {dialog.action === "showCode" && <p>Enter <strong>{dialog.code}</strong> in <strong>Register this device</strong> on iREPS DEV.</p>}
          {dialog.action === "confirm" && <label>Confirmation code from the phone <input name="confirmation" inputMode="numeric" required minLength={6} maxLength={6} /></label>}
          {dialog.action === "remove" && <p>{dialog.number}</p>}
          {notice?.error && <p role="alert">{notice.message}</p>}
          <div className="talk-to-us-settings-actions">
            <button className="btn" type="button" disabled={busy} onClick={() => { setDialog(null); setNotice(null); }}>
              {dialog.action === "showCode" ? "Done" : "Cancel"}
            </button>
            {dialog.action !== "showCode" && <button className="btn blue" type="submit" disabled={busy}>
              {({ add: "Add device", confirm: "Confirm pairing", remove: "Remove device" })[dialog.action]}
            </button>}
          </div>
        </form>}
      </dialog>
    </>
  );
}

export default function PushNotificationsPage() {
  const { profile } = useAuth();
  const { section } = useParams();
  if (db.app.options.projectId !== "ireps2" || !canManageTalkToUsSettings(profile, "ireps2")) {
    return <Navigate replace to="/access-denied" />;
  }
  if (section && section !== "users" && section !== "devices") return <Navigate replace to={base} />;
  return (
    <section className="talk-to-us-management talk-to-us-settings">
      {section ? <PushDirectory key={section} devices={section === "devices"} /> : <>
        <Link className="btn link talk-to-us-settings-back" to="/admin/settings">Back to Settings</Link>
        <h1>Push Notifications</h1>
        <div className="placeholder-grid">
          <Link className="placeholder-card talk-to-us-settings-link" to={base + "/users"}>
            <h3>Users</h3><p className="muted">Choose accounts from the iREPS Users directory.</p>
          </Link>
          <Link className="placeholder-card talk-to-us-settings-link" to={base + "/devices"}>
            <h3>Devices</h3><p className="muted">Register handsets and manage push notifications by feature.</p>
          </Link>
        </div>
      </>}
    </section>
  );
}
