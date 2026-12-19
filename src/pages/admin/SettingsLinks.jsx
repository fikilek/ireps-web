import React from "react";
import { Link } from "react-router-dom";
import ComingSoonPage from "../ComingSoonPage";
import { canManageTalkToUsSettings, hasManagedTalkToUsPush } from "../registries/talkToUsNavigation";

const settingsPath = "/admin/settings/talk-to-us";

export default function SettingsLinks({ profile, projectId }) {
  if (!canManageTalkToUsSettings(profile, projectId)) {
    return <ComingSoonPage title="Settings" description="LM scope settings and configuration." />;
  }

  return (
    <section className="panel">
      <h1>Settings</h1>
      <div className="placeholder-grid">
        <Link className="placeholder-card talk-to-us-settings-link" to={settingsPath}>
          <h3>Talk To Us Access</h3>
          <p>Choose which Sales and SPU users can open enquiries.</p>
        </Link>
        {hasManagedTalkToUsPush(projectId) && (
          <Link className="placeholder-card talk-to-us-settings-link" to="/admin/settings/push-notifications">
            <h3>Push Notifications</h3>
            <p>Choose which users and devices iREPS can send push notifications to.</p>
          </Link>
        )}
      </div>
    </section>
  );
}
