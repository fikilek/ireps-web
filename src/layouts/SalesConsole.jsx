import { NavLink, Outlet } from "react-router-dom";
import { signOut } from "firebase/auth";
import { auth } from "../firebase";
import { useAuth } from "../auth/useAuth";
import { enquiryRegisterPath } from "../pages/registries/talkToUsNavigation";
import { useTalkToUsAccess } from "../pages/registries/useTalkToUsAccess";
import { ConsoleBrand } from "./ConsoleLayout";

export default function SalesConsole() {
  const { uid, email, profile } = useAuth();
  const talkToUsAccess = useTalkToUsAccess(uid, profile);
  const displayName = profile?.profile?.displayName || email;

  return (
    <div className="console-shell">
      <aside className="sidebar">
        <div className="sidebar-menu-shell">
          <ConsoleBrand />
          {talkToUsAccess === "allowed" && (
            <nav aria-label="Sales">
              <NavLink to={enquiryRegisterPath}>Talk To Us</NavLink>
            </nav>
          )}
        </div>
        <div className="sidebar-footer">
          <div className="sidebar-user">
            <strong>{displayName}</strong>
            {email && email !== displayName && <span>{email}</span>}
          </div>
          <NavLink to="/profile" className="secondary-button">Profile</NavLink>
          <button type="button" className="secondary-button" onClick={() => signOut(auth)}>
            Sign out
          </button>
        </div>
      </aside>
      <main className="console-main" style={{ paddingTop: 0 }}>
        <header className="topbar">
          <div>
            <p className="eyebrow">iREPS Desktop</p>
            <h1>Talk To Us</h1>
          </div>
          <div className="topbar-right"><div className="role-pill">Sales</div></div>
        </header>
        <Outlet context={{ talkToUsAccess }} />
      </main>
    </div>
  );
}

export function SalesProfile() {
  const { email, profile } = useAuth();
  return (
    <section className="panel">
      <h1>Profile</h1>
      <div className="info-grid">
        <div><span>Name</span><strong>{profile?.profile?.displayName || email}</strong></div>
        <div><span>Email</span><strong>{email}</strong></div>
        <div><span>Role</span><strong>Sales</strong></div>
      </div>
    </section>
  );
}
