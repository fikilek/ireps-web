import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../../auth/useAuth";
import IrepsTable from "../../components/table/IrepsTable";
import { db, functions } from "../../firebase";
import ComingSoonPage from "../ComingSoonPage";
import { Empty, Icon } from "../registries/TalkToUsManagementParts";
import { hasManagedTalkToUsPush, canManageTalkToUsSettings, eligibleForTalkToUs, talkToUsReaderRoles } from "../registries/talkToUsNavigation";
import "../registries/talkToUsManagement.css";
import "./talkToUsSettings.css";

const settingsPath = "/admin/settings/talk-to-us";
const switchOptions = ["On", "Off"];
const switchText = value => value ? "On" : "Off";

export function AdminSettingsPage() {
  const { profile } = useAuth();
  if (!canManageTalkToUsSettings(profile, db.app.options.projectId)) {
    return <ComingSoonPage title="Settings" description="LM scope settings and configuration." />;
  }

  return (
    <section className="panel">
      <h1>Settings</h1>
      <div className="placeholder-grid">
        {hasManagedTalkToUsPush(db.app.options.projectId) ? (
          <Link className="placeholder-card talk-to-us-settings-link" to="/admin/settings/push-notifications">
            <h3>Push Notifications</h3>
            <p className="muted">Choose which users and devices iREPS can send push notifications to.</p>
          </Link>
        ) : (
          <Link className="placeholder-card talk-to-us-settings-link" to={settingsPath}>
            <h3>Talk To Us</h3>
            <p className="muted">Manage enquiry access and Android push notifications.</p>
          </Link>
        )}
      </div>
    </section>
  );
}

function userRow(document) {
  const data = document.data();
  const profile = data.profile ?? {};
  const email = profile.email || data.email || data.auth?.email || "";
  const displayName = profile.displayName?.trim() || [profile.name, profile.surname].filter(Boolean).join(" ").trim();
  return {
    id: document.id,
    displayName: displayName || email || document.id,
    email,
    role: data.employment?.role,
  };
}

function useAccessDirectory() {
  const [users, setUsers] = useState(null);
  const [grants, setGrants] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const scopedUsers = query(collection(db, "users"), where("employment.serviceProvider.id", "==", "smarsId"),
      where("employment.role", "in", talkToUsReaderRoles));
    const confirmed = { includeMetadataChanges: true };
    const stopUsers = onSnapshot(scopedUsers, confirmed, snapshot => {
      setUsers(snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites ? null : snapshot.docs
        .filter(document => eligibleForTalkToUs(document.data(), db.app.options.projectId))
        .map(userRow));
    }, () => { setUsers(null); setError(true); });
    const stopGrants = onSnapshot(collection(db, "talk_to_us_access"), confirmed, snapshot => {
      setGrants(snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites ? null :
        new Map(snapshot.docs.map(document => [document.id, document.data()])));
    }, () => { setGrants(null); setError(true); });
    return () => { stopUsers(); stopGrants(); };
  }, []);

  return { users, grants, error };
}

function PermissionSwitch({ label, value, disabled, onChange }) {
  return (
    <label className="talk-to-us-settings-switch">
      <input type="checkbox" role="switch" aria-label={label} disabled={disabled}
        checked={value} onChange={event => onChange(event.target.checked)} />
      <span>{switchText(value)}</span>
    </label>
  );
}

function deviceStatus(count, pushEnabled) {
  if (count === 1) return "1 Android device registered";
  if (count > 1) return count + " Android devices registered";
  return pushEnabled ? "Waiting for phone setup" : "No Android devices registered";
}

function AccessSettings() {
  const { users, grants, error } = useAccessDirectory();
  const [draft, setDraft] = useState(() => new Map());
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);
  const loading = !users || !grants;
  const changes = [...draft.values()];
  const signedOutPush = hasManagedTalkToUsPush(db.app.options.projectId);

  const rows = loading ? [] : users.map(user => {
    const grant = grants.get(user.id);
    const accessEnabled = grant?.accessEnabled === true;
    const pushEnabled = accessEnabled && grant?.pushEnabled === true;
    const edit = draft.get(user.id);
    return {
      ...user,
      savedAccess: accessEnabled,
      savedPush: pushEnabled,
      accessEnabled: edit?.accessEnabled ?? accessEnabled,
      pushEnabled: edit?.pushEnabled ?? pushEnabled,
      deviceStatus: deviceStatus(grant?.androidDeviceCount, pushEnabled),
    };
  });

  function changePermission(row, permission, enabled) {
    setNotice(null);
    setDraft(current => {
      const previous = current.get(row.id);
      const accessEnabled = permission === "access" ? enabled : row.accessEnabled;
      const pushEnabled = accessEnabled && (permission === "push" ? enabled : row.pushEnabled);
      const originalAccess = previous?.previousAccessEnabled ?? row.savedAccess;
      const originalPush = previous?.previousPushEnabled ?? row.savedPush;
      const next = new Map(current);
      if (accessEnabled === originalAccess && pushEnabled === originalPush) {
        next.delete(row.id);
      } else {
        next.set(row.id, {
          uid: row.id, accessEnabled, pushEnabled,
          previousAccessEnabled: originalAccess, previousPushEnabled: originalPush,
        });
      }
      return next;
    });
  }

  async function saveChanges() {
    if (loading || error || saving || !changes.length) return;
    setSaving(true);
    setNotice(null);
    try {
      await httpsCallable(functions, "saveTalkToUsSettings")({ changes });
      setDraft(new Map());
      setNotice({ text: "Talk To Us settings saved." });
    } catch (saveError) {
      setNotice({
        error: true,
        text: saveError.code === "functions/aborted"
          ? "These settings changed while you were editing. Cancel to review the latest settings, then try again."
          : saveError.code === "functions/permission-denied"
            ? "Your access or a selected account's eligibility changed. Review the accounts before trying again."
            : "Could not save Talk To Us settings. Try again.",
      });
    } finally {
      setSaving(false);
    }
  }

  const columns = [
    { key: "user", label: "User", filter: "text", minWidth: 195,
      value: row => row.displayName + " " + row.email, sortValue: row => row.displayName,
      render: row => <div className="talk-to-us-settings-user"><strong>{row.displayName}</strong>
        {row.email && row.email !== row.displayName && <small>{row.email}</small>}</div> },
    { key: "role", label: "Role", filter: "select", filterOptions: ["SPU", "Sales"],
      value: row => row.role === "SALES" ? "Sales" : "SPU" },
    { key: "access", label: "Talk To Us access", filter: "select", filterOptions: switchOptions,
      value: row => switchText(row.accessEnabled),
      render: row => <PermissionSwitch label={"Talk To Us access for " + row.displayName}
        value={row.accessEnabled} disabled={saving} onChange={value => changePermission(row, "access", value)} /> },
  ];
  if (!signedOutPush) columns.push(
    { key: "push", label: "Android push", filter: "select", filterOptions: switchOptions,
      value: row => switchText(row.pushEnabled),
      render: row => <PermissionSwitch label={"Android push for " + row.displayName}
        value={row.pushEnabled} disabled={saving || !row.accessEnabled}
        onChange={value => changePermission(row, "push", value)} /> },
    { key: "devices", label: "Device status", filter: "text", minWidth: 185,
      value: row => row.deviceStatus },
  );

  return (
    <section className="talk-to-us-management talk-to-us-settings">
      <Link className="btn link talk-to-us-settings-back" to="/admin/settings">Back to Settings</Link>
      <header className="header">
        <div>
          <h1>Talk To Us</h1>
          <p>{signedOutPush
            ? "Choose which Sales and SPU users can open enquiries."
            : "Choose which Sales and SPU users can open enquiries and receive Android push notifications."}</p>
        </div>
        <div className="talk-to-us-settings-actions">
          <button type="button" className="btn" disabled={saving || !changes.length}
            onClick={() => { setDraft(new Map()); setNotice(null); }}>Cancel</button>
          <button type="button" className="btn blue" disabled={loading || error || saving || !changes.length}
            onClick={saveChanges}>{saving ? "Saving…" : "Save changes"}</button>
        </div>
      </header>
      <div className="notice"><Icon name="info" />
        <span>{signedOutPush
          ? <Link to="/admin/settings/push-notifications">Manage destinations in Push Notifications.</Link>
          : "Android push requires Talk To Us access and opt-in on each phone."}</span>
      </div>
      {notice && <p className="talk-to-us-settings-notice" role={notice.error ? "alert" : "status"}>{notice.text}</p>}
      {error ? <div role="alert"><Empty title="Talk To Us settings unavailable" icon="inbox">
        Reload the page to try again.
      </Empty></div> :
        <IrepsTable title="Talk To Us users" rows={rows} columns={columns}
          loading={loading} loadingText="Loading Talk To Us users…" showLoadingSpinner
          showDownloads={false} emptyText="No eligible users match the current filters." />}
    </section>
  );
}

export default function TalkToUsSettingsPage() {
  const { uid, profile } = useAuth();
  if (!canManageTalkToUsSettings(profile, db.app.options.projectId)) {
    return <Navigate to="/access-denied" replace />;
  }
  return <AccessSettings key={uid} />;
}
