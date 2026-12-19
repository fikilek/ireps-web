const labels = new Map([["ireps2", "DEV"], ["ireps-test", "TEST"], ["ireps-5c3e9", "LIVE"]]);
export const pushEnvironment = projectId => labels.get(projectId);
export const hasManagedTalkToUsPush = projectId => labels.has(projectId);
export const talkToUsBase = "/talk-to-us";
export const enquiryRegisterPath = talkToUsBase + "/enquiry-register";
export const talkToUsReaderRoles = ["SPU", "SALES"];
export const talkToUsViews = [
  { id: "enquiry-register", label: "Enquiry Register" },
  { id: "activity", label: "Activity" },
  { id: "notification-delivery", label: "Notification Delivery" },
];

function activeSmarsAccount(profile, projectId) {
  const employment = profile?.employment;
  return labels.has(projectId) && profile?.accountStatus === "ACTIVE"
    && employment?.serviceProvider?.id === "smarsId";
}

export function eligibleForTalkToUs(profile, projectId) {
  return activeSmarsAccount(profile, projectId) && talkToUsReaderRoles.includes(profile.employment.role);
}

export function canManageTalkToUsSettings(profile, projectId) {
  return activeSmarsAccount(profile, projectId) && profile.employment.role === "SPU";
}

export function canAccessTalkToUs(profile, projectId, grant) {
  return eligibleForTalkToUs(profile, projectId) && grant?.accessEnabled === true;
}
