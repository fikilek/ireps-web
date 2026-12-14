import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { canAccessTalkToUs, talkToUsBase, talkToUsViews } from "../src/pages/registries/talkToUsNavigation.js";

const source = await readFile(new URL("../src/layouts/ConsoleLayout.jsx", import.meta.url), "utf8");
const roles = source.slice(source.indexOf("const ALL_OPERATIONAL_ROLES"), source.indexOf("const APP_ENV_VALUE"));
const navigation = source.slice(source.indexOf("const navSections"), source.indexOf("const sidebarStyles"));
const sections = new Function("talkToUsBase", "talkToUsViews", `${roles}\n${navigation}\nreturn navSections;`)(talkToUsBase, talkToUsViews);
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
test("TRN BGO Register keeps its existing label", () => {
  assert.equal(entries(sections).find(item => item.path === "/operations/trn-bgo").label, "TRN BGO Register");
});

test("Talk to Us is the first group after Map with five approved destinations", () => {
  const { items, groups } = sections[0];
  assert.equal(items.at(-1).label, "Map");
  assert.equal(groups[0].label, "Talk to Us");
  assert.equal(groups[1].label, "Sales");
  assert.deepEqual(groups[0].items.map(({ label, path }) => [label, path]), [
    ["Overview", "/talk-to-us/overview"],
    ["Enquiry Register", "/talk-to-us/enquiry-register"],
    ["Activity", "/talk-to-us/activity"],
    ["Website Analytics", "/talk-to-us/website-analytics"],
    ["Notification Delivery", "/talk-to-us/notification-delivery"],
  ]);
});

test("Talk to Us access requires active SMARS SPU or Admin on DEV", () => {
  const profile = (role, provider = "smarsId", accountStatus = "ACTIVE") => ({
    accountStatus, employment: { role, serviceProvider: { id: provider } },
  });
  for (const role of ["SPU", "ADM"]) {
    assert.equal(canAccessTalkToUs(profile(role), "ireps2"), true);
    assert.equal(canAccessTalkToUs(profile(role, "otherId"), "ireps2"), false);
    assert.equal(canAccessTalkToUs(profile(role, "smarsId", "INACTIVE"), "ireps2"), false);
    assert.equal(canAccessTalkToUs(profile(role), "ireps-test"), false);
    assert.equal(canAccessTalkToUs(profile(role), "ireps-5c3e9"), false);
  }
  for (const role of ["MNG", "SPV", "FWR", "Sales"]) {
    assert.equal(canAccessTalkToUs(profile(role), "ireps2"), false);
  }
  assert.equal(canAccessTalkToUs(null, "ireps2"), false);
});
