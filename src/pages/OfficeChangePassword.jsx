import { useLayoutEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { finishOfficeInvitation } from "../auth/officeInvitation";

const PASSWORD_MIN_LENGTH = 8;
const INVALID_LINK = "This setup link is invalid or expired. Ask your iREPS Super User for a new link.";

function readSetupToken(hash) {
  const params = new URLSearchParams(hash.slice(1));
  const tokens = params.getAll("token");
  return tokens.length === 1 && /^[A-Za-z0-9_-]{43}$/.test(tokens[0]) ? tokens[0] : "";
}

export default function OfficeChangePassword() {
  const { hash } = useLocation();
  return <OfficePasswordForm key={hash} hash={hash} />;
}

function OfficePasswordForm({ hash }) {
  const [setupToken, setSetupToken] = useState(() => readSetupToken(hash));
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [saving, setSaving] = useState(false);
  const [activated, setActivated] = useState(false);
  const [message, setMessage] = useState("");

  useLayoutEffect(() => {
    if (window.location.hash) {
      const { pathname, search } = window.location;
      window.history.replaceState(window.history.state, "", pathname + search);
    }
  }, []);

  async function savePassword(event) {
    event.preventDefault();
    if (saving || !setupToken) return;
    const newPassword = password.trim();
    if (newPassword.length < PASSWORD_MIN_LENGTH) {
      setMessage(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
      return;
    }
    if (newPassword !== confirmation.trim()) {
      setMessage("The two passwords are not the same.");
      return;
    }

    setMessage("");
    setSaving(true);
    try {
      await finishOfficeInvitation(setupToken, newPassword);
      setActivated(true);
      setSetupToken("");
      setPassword("");
      setConfirmation("");
    } catch (error) {
      if (error.code === "functions/permission-denied") {
        setSetupToken("");
        setPassword("");
        setConfirmation("");
      } else if (error.code === "functions/invalid-argument") {
        setMessage("Choose a password that meets the password requirements.");
      } else {
        setMessage("Could not save your password. Try again or reopen the original link.");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-center">
      <div className="login-card">
        <div className="brand-block">
          <h1>{activated ? "Account activated" : "Set your password"}</h1>
          {activated ? (
            <p className="muted">Sign in with your email address and the password you chose.</p>
          ) : setupToken ? (
            <p className="muted">Choose a password to activate your iREPS account.</p>
          ) : (
            <p className="error-text" role="alert">{INVALID_LINK}</p>
          )}
        </div>
        {setupToken && (
          <form onSubmit={savePassword} className="form-stack">
            <label>
              New password
              <input type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH}
                value={password} onChange={event => setPassword(event.target.value)} required disabled={saving} />
            </label>
            <label>
              Confirm new password
              <input type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH}
                value={confirmation} onChange={event => setConfirmation(event.target.value)} required disabled={saving} />
            </label>
            {message && <p className="error-text" role="alert">{message}</p>}
            <button type="submit" disabled={saving}>{saving ? "Saving…" : "Save new password"}</button>
          </form>
        )}
        {!saving && <Link to="/login" replace>Sign in</Link>}
      </div>
    </div>
  );
}
