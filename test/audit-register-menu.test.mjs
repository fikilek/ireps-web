import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { canAccessTalkToUs, canManageTalkToUsSettings, talkToUsBase } from "../src/pages/registries/talkToUsNavigation.js";

const source = await readFile(new URL("../src/layouts/ConsoleLayout.jsx", import.meta.url), "utf8");
const roles = source.slice(source.indexOf("const ALL_OPERATIONAL_ROLES"), source.indexOf("const APP_ENV_VALUE"));
const navigation = source.slice(source.indexOf("const navSections"), source.indexOf("const sidebarStyles"));
const visibility = source.slice(source.indexOf("function isItemAllowed"), source.indexOf("function getFlatNavItems"));
const { sections, getVisibleSections } = new Function(
  "talkToUsBase",
  `${roles}\n${navigation}\n${visibility}\nreturn { sections: navSections, getVisibleSections };`,
)(talkToUsBase);
const enquiryRegisterPath = `${talkToUsBase}/enquiry-register`;
function entries(value) {
  if (!value || typeof value !== "object") return [];
  return [value, ...Object.values(value).flatMap(entries)];
}
for (const [path, label] of [["/operations/bgo", "Sweep Audit Register"], ["/operations/targeted-batches", "Targeted Audit Register"]]) {
  test(`${label} retains its existing destination and management visibility`, () => {
    const matches = entries(sections).filter(item => item.path === path);
    assert.equal(matches.length, 1);
    assert.equal(matches[0].label, label);
    assert.deepEqual(matches[0].allowedRoles, ["SPU", "ADM", "MNG", "SPV"]);
  });
}
test("TRN BGO keeps its approved Adhoc Workorders label", () => {
  assert.equal(entries(sections).find(item => item.path === "/operations/trn-bgo").label, "Adhoc Workorders (Bulk)");
});

test("Talk To Us is the only enquiry link and follows Account Registry", () => {
  const groups = sections.flatMap(section => section.groups || []);
  assert.equal(groups.some(group => group.label.toLowerCase() === "talk to us"), false);
  const registries = groups.find(group => group.label === "Registries");
  const accounts = registries.items.findIndex(item => item.label === "Account Registry");
  assert.notEqual(accounts, -1);
  const link = registries.items[accounts + 1];
  assert.equal(link.label, "Talk To Us");
  assert.equal(link.path, enquiryRegisterPath);
  assert.deepEqual(entries(sections).filter(item => item.path?.startsWith(talkToUsBase)), [link]);
});

test("Talk To Us requires an active SMARS SPU or Admin with a grant", () => {
  const profile = (role, provider = "smarsId", accountStatus = "ACTIVE") => ({
    accountStatus, employment: { role, serviceProvider: { id: provider } },
  });
  const visible = (role, user, project, grant = { accessEnabled: true }) => {
    const allowed = canAccessTalkToUs(user, project, grant);
    return entries(getVisibleSections(role, allowed)).some(item => item.path === enquiryRegisterPath);
  };
  for (const project of ["ireps2", "ireps-test", "ireps-5c3e9"]) {
    for (const role of ["SPU", "ADM"]) {
      assert.equal(visible(role, profile(role), project), true);
      assert.equal(visible(role, profile(role), project, null), false);
      assert.equal(visible(role, profile(role), project, { accessEnabled: false, pushEnabled: true }), false);
      assert.equal(visible(role, profile(role, "otherId"), project), false);
      assert.equal(visible(role, profile(role, "smarsId", "INACTIVE"), project), false);
    }
    for (const role of ["MNG", "SPV", "FWR", "Sales"]) {
      assert.equal(visible(role, profile(role), project), false);
    }
  }
  assert.equal(visible("SPU", profile("SPU"), "unknown-project"), false);
  assert.equal(visible("SPU", null, "ireps2"), false);
  assert.equal(canManageTalkToUsSettings(profile("SPU"), "ireps2"), true);
  assert.equal(canManageTalkToUsSettings(profile("ADM"), "ireps2"), false);
  assert.equal(canManageTalkToUsSettings(profile("SPU", "otherId"), "ireps2"), false);
});
