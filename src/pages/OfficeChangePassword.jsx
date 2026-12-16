import { useState } from "react";
import { signInWithEmailAndPassword } from "firebase/auth";
import { finishOfficeInvitation } from "../auth/officeInvitation";
import { auth } from "../firebase";

const PASSWORD_MIN_LENGTH = 8;

export default function OfficeChangePassword({ setup, onExit }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [step, setStep] = useState("form");
  const [message, setMessage] = useState("");
  const saving = step === "saving";

  function confirmChange(event) {
    event.preventDefault();
    if (password.trim().length < PASSWORD_MIN_LENGTH) {
      setMessage(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
    } else if (password.trim() !== confirmation.trim()) {
      setMessage("The two passwords are not the same.");
    } else {
      setMessage("");
      setStep("confirm");
    }
  }

  async function savePassword() {
    if (saving) return;
    setStep("saving");
    try {
      await finishOfficeInvitation(setup, password.trim());
    } catch (error) {
      setStep("form");
      setMessage(error.code === "functions/invalid-argument"
        ? "Choose a new password that differs from your one-time password."
        : "Could not confirm the password change. Try again or return to Sign in.");
      return;
    }

    try {
      await signInWithEmailAndPassword(auth, setup.email, password.trim());
      onExit();
    } catch {
      onExit("Password changed. Sign in with your new password.");
    }
  }

  return (
    <div className="page-center">
      <div className="login-card">
        <div className="brand-block">
          <p className="eyebrow">iREPS Desktop</p>
          <h1>Change your password</h1>
          <p className="muted">Set a personal password to activate your account.</p>
          <p>{setup.email}</p>
        </div>
        {step === "form" ? (
          <form onSubmit={confirmChange} className="form-stack">
            <label>New password
              <input type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH}
                value={password} onChange={event => setPassword(event.target.value)} required />
            </label>
            <label>Confirm new password
              <input type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH}
                value={confirmation} onChange={event => setConfirmation(event.target.value)} required />
            </label>
            {message && <p className="error-text" role="alert">{message}</p>}
            <button type="submit">Save new password</button>
            <button type="button" className="secondary-button" onClick={() => onExit()}>Back to Sign in</button>
          </form>
        ) : (
          <div className="form-stack">
            <p>Use your personal password the next time you sign in. Change it now?</p>
            <button type="button" onClick={savePassword} disabled={saving}>
              {saving ? "Saving…" : "Change my password"}
            </button>
            <button type="button" className="secondary-button" onClick={() => setStep("form")} disabled={saving}>
              Go back
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
