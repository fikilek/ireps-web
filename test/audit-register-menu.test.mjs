import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { canAccessTalkToUs, canManageTalkToUsSettings, talkToUsBase } from "../src/pages/registries/talkToUsNavigation.js";

const source = await readFile(new URL("../src/layouts/ConsoleLayout.jsx", import.meta.url), "utf8");
const roles = source.slice(source.indexOf("const ALL_OPERATIONAL_ROLES"), source.indexOf("const APP_ENV_VALUE"));
const navigation = source.slice(source.indexOf("const navSections"), source.indexOf("const sidebarStyles"));
const visibility = source.slice(source.indexOf("function isItemAllowed"), source.indexOf("function getFlatNavItems"));
const { sections, getVisibleSections } = new Function(
  `${roles}\n${navigation}\n${visibility}\nreturn { sections: navSections, getVisibleSections };`,
)();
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

test("Talk To Us stays out of the operational navigation", () => {
  assert.equal(entries(sections).some(item => item.path?.startsWith(talkToUsBase)), false);
  assert.deepEqual(getVisibleSections("SALES"), []);
});

test("only active SMARS Sales with a grant can read Talk To Us and only SMARS SPU can manage settings", () => {
  const profile = (role, provider = "smarsId", accountStatus = "ACTIVE") => ({
    accountStatus, employment: { role, serviceProvider: { id: provider } },
  });
  const grant = { accessEnabled: true };
  for (const project of ["ireps2", "ireps-test", "ireps-5c3e9"]) {
    assert.equal(canAccessTalkToUs(profile("SALES"), project, grant), true);
    assert.equal(canAccessTalkToUs(profile("SALES"), project, null), false);
    assert.equal(canAccessTalkToUs(profile("SALES"), project, { pushEnabled: true }), false);
    assert.equal(canAccessTalkToUs(profile("SALES", "otherId"), project, grant), false);
    assert.equal(canAccessTalkToUs(profile("SALES", "smarsId", "PENDING"), project, grant), false);
    for (const role of ["SPU", "ADM", "MNG", "SPV", "FWR"]) {
      assert.equal(canAccessTalkToUs(profile(role), project, grant), false);
    }
    assert.equal(canManageTalkToUsSettings(profile("SPU"), project), true);
    assert.equal(canManageTalkToUsSettings(profile("SALES"), project), false);
    assert.equal(canManageTalkToUsSettings(profile("ADM"), project), false);
    assert.equal(canManageTalkToUsSettings(profile("SPU", "otherId"), project), false);
  }
  assert.equal(canAccessTalkToUs(profile("SALES"), "unknown-project", grant), false);
  assert.equal(canAccessTalkToUs(null, "ireps2", grant), false);
});
