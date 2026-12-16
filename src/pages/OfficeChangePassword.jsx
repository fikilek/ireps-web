import { useId, useLayoutEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { finishOfficeInvitation } from "../auth/officeInvitation";

const PASSWORD_MIN_LENGTH = 8;
const INVALID_LINK = "This setup link is invalid or expired. Ask your iREPS Super User for a new link.";

function PasswordField({ label, visibilityLabel, value, onChange, disabled }) {
  const id = useId();
  const [visible, setVisible] = useState(false);

  return (
    <div className="office-password-field">
      <label htmlFor={id}>{label}</label>
      <div className="office-password-input">
        <input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete="new-password"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          minLength={PASSWORD_MIN_LENGTH}
          value={value}
          onChange={onChange}
          required
          disabled={disabled}
        />
        <button
          type="button"
          className="password-visibility-button"
          aria-label={`${visible ? "Hide" : "Show"} ${visibilityLabel}`}
          aria-controls={id}
          disabled={disabled}
          onClick={() => setVisible(current => !current)}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none"
            stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" />
            <circle cx="12" cy="12" r="3" />
            {visible && <path d="M4 4l16 16" />}
          </svg>
        </button>
      </div>
    </div>
  );
}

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
            <PasswordField
              label="New password"
              visibilityLabel="new password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              disabled={saving}
            />
            <PasswordField
              label="Confirm new password"
              visibilityLabel="password confirmation"
              value={confirmation}
              onChange={event => setConfirmation(event.target.value)}
              disabled={saving}
            />
            {message && <p className="error-text" role="alert">{message}</p>}
            <button type="submit" disabled={saving}>{saving ? "Saving…" : "Save new password"}</button>
          </form>
        )}
        {!saving && <Link to="/login" replace>Sign in</Link>}
      </div>
    </div>
  );
}
