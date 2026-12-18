import { useEffect, useRef, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { Link, Navigate, useParams } from "react-router-dom";
import { useAuth } from "../../auth/useAuth";
import IrepsTable from "../../components/table/IrepsTable";
import { db, functions } from "../../firebase";
import { formatSastDateTime } from "../../utils/formatSastDateTime";
import { canManageTalkToUsSettings, hasManagedTalkToUsPush } from "../registries/talkToUsNavigation";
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
  useEffect(() => {
    if (!path) return;
    const ref = collection(db, path);
    const source = path === "push_notification_devices" ? query(ref, where("pairingState", "==", "PAIRED")) : ref;
    return onSnapshot(source, { includeMetadataChanges: true }, result => {
      if (result.metadata.fromCache || result.metadata.hasPendingWrites) return;
      setSnapshot(result.docs.map(doc => ({ ...doc.data(), id: doc.id })));
      setError(false);
    }, () => setError(true));
  }, [path]);
  return { snapshot, error };
}

function accountName(row) {
  const profile = row.profile ?? {};
  return profile.displayName?.trim() || [profile.name, profile.surname].filter(Boolean).join(" ").trim()
    || profile.email || row.email || row.id;
}

function timestamp(value) {
  return value ? formatSastDateTime(value) + " SAST" : "";
}

function dateColumn(key, label, status) {
  return {
    key, label, filter: "text",
    value: row => [status(row), timestamp(row[key])].filter(Boolean).join(" "),
    sortValue: row => row[key]?.toMillis() ?? 0,
    render: row => <div className="talk-to-us-settings-user">
      <strong>{status(row)}</strong>{row[key] && <small>{timestamp(row[key])}</small>}
    </div>,
  };
}

function PushDirectory({ devices }) {
  const directory = useDirectory(devices ? "push_notification_devices" : "users");
  const policies = useDirectory(devices ? null : "push_notification_users");
  const actors = useDirectory(devices ? "users" : null);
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
  const names = new Map((actors.snapshot ?? []).map(actor => [actor.id, accountName(actor)]));
  const rows = (loading ? [] : directory.snapshot).map(row => {
    const previous = devices ? row.talkToUs === true : grants.get(row.id) === true;
    const legacyCreation = !row.createdByUid && row.createdAt && row.updatedAt
      && row.createdAt.isEqual(row.updatedAt);
    const creator = row.createdByUid || (legacyCreation ? row.updatedByUid : null);
    return {
      ...row,
      name: accountName(row), role: roleText(row.employment?.role ?? row.role),
      previous, on: devices ? previous : changes.get(row.id)?.on ?? previous,
      smsDeliveredAt: row.smsDeliveredAt ?? (row.verificationMethod === "CARRIER_SMS" ? row.createdAt : null),
      createdByName: names.get(creator) ?? creator ?? "Unavailable",
      lastSettingsChangeAt: legacyCreation ? null : row.updatedAt,
      updatedByName: names.get(row.updatedByUid) ?? row.updatedByUid ?? "Unavailable",
    };
  });
  const current = rows.find(row => row.id === selected);
  const switching = dialog?.action === "switch";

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
        "functions/permission-denied", "functions/not-found", "functions/failed-precondition",
        "functions/deadline-exceeded", "functions/unavailable"].includes(failure.code);
      setNotice({ error: true, message: expected ? failure.message : "Could not save. Try again." });
    } finally {
      setBusy(false);
    }
  }

  function edit(row, on) {
    setNotice(null);
    if (devices) {
      setDialog({ action: "switch", id: row.id, number: row.mobileNumber, on, previous: row.previous });
      return;
    }
    setChanges(existing => {
      const next = new Map(existing);
      const previous = next.get(row.id)?.previous ?? row.previous;
      if (on === previous) next.delete(row.id);
      else next.set(row.id, { id: row.id, on, previous });
      return next;
    });
  }

  function saveUsers() {
    void submit({ action: "users", changes: [...changes.values()] }, () => {
      setChanges(new Map());
      setNotice({ message: "Changes saved." });
    });
  }

  function closeDialog() {
    setDialog(null);
    setNotice(null);
  }

  function editDevice(event) {
    event.preventDefault();
    if (busy) return;
    const { action, id, number, on, previous } = dialog;
    if (action === "switch") {
      void submit({ action: "devices", changes: [{ id, on, previous }] }, () => {
        setDialog(null);
        setNotice({ message: `Talk To Us is now ${featureText(on)} for ${number}.` });
      });
    } else if (action === "add") {
      const values = new FormData(event.currentTarget);
      void submit({ action, mobileNumber: values.get("number") }, result => {
        setDialog(null);
        setNotice({ message: result.resent
          ? "New confirmation link sent. SMS delivery confirmed."
          : "Device added. SMS delivery confirmed." });
      });
    } else if (action === "remove") {
      void submit({ action, id }, () => {
        setDialog(null);
        setSelected(null);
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
    </div>,
  },
  dateColumn("smsDeliveredAt", "SMS delivery", row => row.smsDeliveredAt ? "Delivered" : "Unavailable"),
  dateColumn("pushConfirmedAt", "Ready for push", row => row.pushConfirmedAt ? "Ready" : "Awaiting confirmation"),
  featureColumn,
  dateColumn("createdAt", "Created", row => row.createdByName),
  dateColumn("lastSettingsChangeAt", "Last updated", row =>
    row.lastSettingsChangeAt ? row.updatedByName : "No settings changes yet"),
  ] : [
    { key: "name", label: "User", filter: "text", value: row => row.name,
      render: row => <strong>{row.name}</strong> },
    { key: "role", label: "Role", filter: "select", filterOptions: [...new Set(rows.map(row => row.role))].sort(),
      value: row => row.role },
    featureColumn,
  ];

  const actions = devices && <div className="talk-to-us-settings-actions">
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
        {!devices && <div className="talk-to-us-settings-actions">
          <button className="btn" type="button" disabled={busy || !changes.size} onClick={() => setChanges(new Map())}>Cancel</button>
          <button className="btn blue" type="button" disabled={busy || loading || error || !changes.size} onClick={saveUsers}>Save changes</button>
        </div>}
      </header>
      {notice && !dialog && <p role={notice.error ? "alert" : "status"}>{notice.message}</p>}
      {error ? <p role="alert">Could not load {title.toLowerCase()}.</p> : (
        <IrepsTable title={title} rows={rows} columns={columns} loading={loading}
          showDownloads={false} toolbar={actions} emptyText={devices ? "No devices registered." : "No users match the filters."} />
      )}
      <dialog ref={modal} className={switching ? "talk-to-us-switch-dialog" : "panel"}
        style={switching ? undefined : { width: "min(420px, 92%)" }}
        aria-labelledby="push-device-dialog-title" aria-describedby={switching ? "push-device-switch-effect" : undefined}
        onCancel={event => {
          if (busy) event.preventDefault();
          else closeDialog();
        }}>
        {dialog && <form onSubmit={editDevice} key={dialog.action} aria-busy={busy}>
          <h2 id="push-device-dialog-title">{switching ? `Turn Talk To Us ${featureText(dialog.on)}?`
            : dialog.action === "add" ? "Add device" : "Remove device?"}</h2>
          {switching && <p id="push-device-switch-effect">
            {dialog.on ? "Send new Talk To Us push notifications to" : "Stop sending new Talk To Us push notifications to"}{" "}
            <strong>{dialog.number}</strong>?
          </p>}
          {dialog.action === "add" && <label>Mobile number <input name="number" type="tel" required disabled={busy} /></label>}
          {dialog.action === "remove" && <p>{dialog.number}</p>}
          {busy && dialog.action === "add" && <p role="status">Waiting for the carrier to confirm SMS delivery…</p>}
          {notice?.error && <p role="alert">{notice.message}</p>}
          <div className="talk-to-us-settings-actions">
            <button className="btn" type="button" disabled={busy} onClick={closeDialog}>
              {switching ? "No" : "Cancel"}
            </button>
            <button className="btn blue" type="submit" disabled={busy}>
              {switching ? "Yes" : dialog.action === "add" ? "Add device" : "Remove device"}
            </button>
          </div>
        </form>}
      </dialog>
    </>
  );
}

export default function PushNotificationsPage() {
  const { profile } = useAuth();
  const { section } = useParams();
  if (!hasManagedTalkToUsPush(db.app.options.projectId) || !canManageTalkToUsSettings(profile, db.app.options.projectId)) {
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
