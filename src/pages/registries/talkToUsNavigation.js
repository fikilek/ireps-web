export const talkToUsBase = "/talk-to-us";
export const talkToUsViews = [
  { id: "enquiry-register", label: "Enquiry Register" },
  { id: "activity", label: "Activity" },
  { id: "notification-delivery", label: "Notification Delivery" },
];

export function eligibleForTalkToUs(profile, projectId) {
  const employment = profile?.employment;
  return ["ireps2", "ireps-test", "ireps-5c3e9"].includes(projectId) && profile?.accountStatus === "ACTIVE"
    && employment?.serviceProvider?.id === "smarsId"
    && ["SPU", "ADM"].includes(employment?.role);
}

export function canManageTalkToUsSettings(profile, projectId) {
  return eligibleForTalkToUs(profile, projectId) && profile.employment.role === "SPU";
}

export function canAccessTalkToUs(profile, projectId, grant) {
  return eligibleForTalkToUs(profile, projectId) && grant?.accessEnabled === true;
}
