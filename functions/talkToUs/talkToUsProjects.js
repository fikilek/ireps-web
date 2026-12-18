import { devPreviewHosts } from "./devPreviewHosts.js";

export const talkToUsProjects = Object.freeze({
  ireps2: ["https://ireps2.web.app"],
  "ireps-test": ["https://ireps-test.web.app"],
  "ireps-5c3e9": ["https://ireps-5c3e9.web.app", "https://app.ireps.co.za"],
});

export function usesManagedTalkToUsPush(project) {
  return project === "ireps2" || project === "ireps-test";
}

export function talkToUsPushEnabledForProject(project) {
  return project === "ireps2";
}

export function talkToUsOrigins(project) {
  if (!Object.hasOwn(talkToUsProjects, project)) return [];
  const publicOrigin = "https://ireps.co.za";
  return project === "ireps2"
    ? [publicOrigin, ...devPreviewHosts.map(host => `https://${host}`)]
    : [publicOrigin];
}
