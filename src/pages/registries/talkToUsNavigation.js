export const talkToUsBase = "/talk-to-us";
export const talkToUsViews = [
  { id: "overview", label: "Overview" },
  { id: "enquiry-register", label: "Enquiry Register" },
  { id: "activity", label: "Activity" },
  { id: "website-analytics", label: "Website Analytics" },
  { id: "notification-delivery", label: "Notification Delivery" },
];

export function canAccessTalkToUs(profile, projectId) {
  const employment = profile?.employment;
  return ["ireps2", "ireps-test", "ireps-5c3e9"].includes(projectId) && profile?.accountStatus === "ACTIVE"
    && employment?.serviceProvider?.id === "smarsId"
    && ["SPU", "ADM"].includes(employment?.role);
}
