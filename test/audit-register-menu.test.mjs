import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { canAccessTalkToUs, canManageTalkToUsSettings, enquiryRegisterPath } from "../src/pages/registries/talkToUsNavigation.js";

const source = await readFile(new URL("../src/layouts/ConsoleLayout.jsx", import.meta.url), "utf8");
const roles = source.slice(source.indexOf("const ALL_OPERATIONAL_ROLES"), source.indexOf("const APP_ENV_VALUE"));
const navigation = source.slice(source.indexOf("const navSections"), source.indexOf("const sidebarStyles"));
const visibility = source.slice(source.indexOf("function isItemAllowed"), source.indexOf("function getFlatNavItems"));
const { sections, getVisibleSections } = new Function(
  "enquiryRegisterPath",
  `${roles}\n${navigation}\n${visibility}\nreturn { sections: navSections, getVisibleSections };`,
)(enquiryRegisterPath);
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

test("Talk To Us follows Account Registry for SPU with a grant", () => {
  const registry = entries(getVisibleSections("SPU", true)).find(item => item.label === "Registries");
  const accountIndex = registry.items.findIndex(item => item.path === "/registries/accounts");
  assert.equal(registry.items[accountIndex + 1].path, enquiryRegisterPath);

  assert.equal(entries(getVisibleSections("SPU", false)).some(item => item.path === enquiryRegisterPath), false);
  assert.equal(entries(getVisibleSections("ADM", true)).some(item => item.path === enquiryRegisterPath), false);
  assert.deepEqual(getVisibleSections("SALES", true), []);
});

test("only active SMARS Sales and SPU with a grant can read Talk To Us and only SMARS SPU can manage settings", () => {
  const profile = (role, provider = "smarsId", accountStatus = "ACTIVE") => ({
    accountStatus, employment: { role, serviceProvider: { id: provider } },
  });
  const grant = { accessEnabled: true };
  for (const project of ["ireps2", "ireps-test", "ireps-5c3e9"]) {
    for (const role of ["SALES", "SPU"]) {
      assert.equal(canAccessTalkToUs(profile(role), project, grant), true);
      assert.equal(canAccessTalkToUs(profile(role), project, null), false);
      assert.equal(canAccessTalkToUs(profile(role), project, { pushEnabled: true }), false);
      assert.equal(canAccessTalkToUs(profile(role, "otherId"), project, grant), false);
      assert.equal(canAccessTalkToUs(profile(role, "smarsId", "PENDING"), project, grant), false);
    }
    for (const role of ["ADM", "MNG", "SPV", "FWR"]) {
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
