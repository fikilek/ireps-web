import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { createServer } from "vite";
import { canAccessTalkToUs } from "../src/pages/registries/talkToUsNavigation.js";

test("an ungranted SPU can reach both settings, with enquiry access still denied", async t => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null } });
  t.after(() => server.close());
  const { default: Links } = await server.ssrLoadModule("/src/pages/admin/SettingsLinks.jsx");
  for (const projectId of ["ireps2", "ireps-test", "ireps-5c3e9", "unknown"]) {
    for (const role of ["SPU", "SALES", "ADM"]) {
      const profile = { accountStatus: "ACTIVE", employment: { role, serviceProvider: { id: "smarsId" } } };
      const html = renderToStaticMarkup(createElement(MemoryRouter, {}, createElement(Links, { profile, projectId })));
      const allowed = projectId !== "unknown" && role === "SPU";
      assert.equal(html.includes('href="/admin/settings/talk-to-us"'), allowed);
      assert.equal(html.includes("Talk To Us Access"), allowed);
      assert.equal(html.includes('href="/admin/settings/push-notifications"'), allowed);
      assert.equal(canAccessTalkToUs(profile, projectId, { talkToUs: true }), false);
      assert.equal(canAccessTalkToUs(profile, projectId, { accessEnabled: true }), projectId !== "unknown" && role !== "ADM");
    }
  }
});
