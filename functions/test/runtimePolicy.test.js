import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const expected = read("./fixtures/runtimePolicy.expected.json");
const baseline = read("./fixtures/runtimePolicy.baseline.json");
const env = { ...process.env,
  GCLOUD_PROJECT: "ireps2",
  GOOGLE_CLOUD_PROJECT: "ireps2",
  FIREBASE_CONFIG: JSON.stringify({ projectId: "ireps2", storageBucket: "ireps2.appspot.com" }),
};
for (const key of ["GOOGLE_APPLICATION_CREDENTIALS", "FIREBASE_TOKEN", "FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST", "FIREBASE_STORAGE_EMULATOR_HOST"]) delete env[key];
const result = spawnSync(process.execPath, [fileURLToPath(new URL("./support/runtimeDiscovery.cjs", import.meta.url))], {
  env, encoding: "utf8", timeout: 30000, maxBuffer: 2 * 1024 * 1024,
});
assert.equal(result.status, 0, result.stderr || result.error?.message);
const discovered = JSON.parse(result.stdout);
const { stack } = discovered;
const addedEndpoints = {
  beginOfficeInvitationSetup: { maxInstances: 2, concurrency: 4, timeoutSeconds: 60, type: "callableTrigger" },
  cancelOfficeInvitation: { maxInstances: 2, concurrency: 4, timeoutSeconds: 60, type: "callableTrigger" },
  completeOfficeInvitationSetup: { maxInstances: 2, concurrency: 4, timeoutSeconds: 60, type: "callableTrigger" },
  deliverTalkToUsAcknowledgement: { maxInstances: 2, concurrency: 4, timeoutSeconds: 120, type: "eventTrigger" },
  deliverTalkToUsDevAlert: { maxInstances: 2, concurrency: 4, timeoutSeconds: 60, type: "eventTrigger" },
  deliverTalkToUsPush: { maxInstances: 2, concurrency: 4, timeoutSeconds: 60, type: "eventTrigger" },
  markTalkToUsDevAlertRead: { maxInstances: 10, concurrency: 80, timeoutSeconds: 60, type: "callableTrigger" },
  openTalkToUsDevVoice: { maxInstances: 2, concurrency: 4, timeoutSeconds: 60, type: "callableTrigger" },
  pairSpuPushDevice: { maxInstances: 2, concurrency: 4, timeoutSeconds: 60, type: "callableTrigger" },
  setSpuPushDestinations: { maxInstances: 2, concurrency: 4, timeoutSeconds: 65, type: "callableTrigger" },
  verifySpuPushDevice: { maxInstances: 2, concurrency: 8, timeoutSeconds: 60, type: "callableTrigger" },
  recordTalkToUsPushReceipt: { maxInstances: 2, concurrency: 8, timeoutSeconds: 60, type: "callableTrigger" },
  receiveDevSmsDelivery: { maxInstances: 2, concurrency: 8, timeoutSeconds: 20, type: "httpsTrigger" },
  saveTalkToUsSettings: { maxInstances: 2, concurrency: 4, timeoutSeconds: 60, type: "callableTrigger" },
  setTalkToUsPushRegistration: { maxInstances: 2, concurrency: 4, timeoutSeconds: 60, type: "callableTrigger" },
  submitTalkToUsTestEnquiry: { maxInstances: 2, concurrency: 4, timeoutSeconds: 60, type: "callableTrigger" },
  submitTalkToUsDev: { maxInstances: 2, concurrency: 4, timeoutSeconds: 45, type: "httpsTrigger" },
};
const talkToUsParams = [
  { name: "TALK_TO_US_ACKNOWLEDGEMENT_ENABLED", type: "boolean", default: false },
  { name: "TALK_TO_US_ACKNOWLEDGEMENT_TEST_RECIPIENTS", type: "string", default: "" },
  { name: "TALK_TO_US_APP_CHECK_APP_ID", type: "string", default: "" },
  { name: "TALK_TO_US_DEV_SMSPORTAL_CREDENTIALS", type: "secret", format: "json" },
  { name: "TALK_TO_US_REGISTER_URL", type: "string", default: "" },
];
const talkToUsParamNames = new Set(talkToUsParams.map(param => param.name));
const originalStack = {
  ...stack,
  endpoints: Object.fromEntries(Object.entries(stack.endpoints).filter(([name]) => !Object.hasOwn(addedEndpoints, name))),
  params: stack.params.filter(param => !talkToUsParamNames.has(param.name)),
};
const memoryMb = { "256MiB": 256, "512MiB": 512, "1GiB": 1024 };
const runtimeFields = new Set(["region", "availableMemoryMb", "cpu", "timeoutSeconds", "concurrency", "minInstances", "maxInstances"]);
const withoutRuntime = value => ({ ...value, endpoints: Object.fromEntries(Object.entries(value.endpoints).map(([name, endpoint]) => [name,
  Object.fromEntries(Object.entries(endpoint).filter(([field]) => !runtimeFields.has(field))),
])) });

test("real SDK discovery preserves exactly the approved 126 exports and excludes retained legacy", () => {
  assert.equal(Object.keys(expected).length, 126);
  assert.deepEqual(Object.keys(originalStack.endpoints).sort(), Object.keys(expected).sort());
  assert.equal(stack.endpoints.recordTargetedBatchNoAccessCallable, undefined);
  assert.deepEqual(discovered.deniedEffectAttempts, []);
});

test("all effective endpoint runtime descriptors match the owner-approved contract", () => {
  for (const [name, options] of Object.entries(expected)) {
    const actual = stack.endpoints[name];
    assert.equal(actual.platform, "gcfv2", name);
    assert.deepEqual(actual.region, [options.region], name + " region");
    for (const [field, value] of Object.entries({ availableMemoryMb: memoryMb[options.memory], cpu: options.cpu,
      timeoutSeconds: options.timeoutSeconds, concurrency: options.concurrency,
      minInstances: options.minInstances, maxInstances: options.maxInstances })) {
      assert.equal(actual[field], value, name + " " + field);
    }
  }
});

test("trigger, security, secret, schedule and other non-runtime descriptors remain unchanged", () => {
  assert.deepEqual(withoutRuntime(originalStack), withoutRuntime(baseline));
});

test("Talk To Us and office setup add only their bounded endpoints and project configuration", () => {
  for (const [name, { type, ...runtime }] of Object.entries(addedEndpoints)) {
    const endpoint = stack.endpoints[name];
    assert.ok(endpoint?.[type], name);
    assert.deepEqual(endpoint.region, ["us-central1"]);
    assert.equal(endpoint.minInstances, 0);
    for (const [key, value] of Object.entries(runtime)) assert.equal(endpoint[key], value, name + " " + key);
  }
  assert.equal(stack.endpoints.deliverTalkToUsDevAlert.eventTrigger.eventFilterPathPatterns.document, "talk_to_us_alert_outbox/{id}");
  assert.equal(stack.endpoints.deliverTalkToUsPush.eventTrigger.eventFilterPathPatterns.document, "talk_to_us_push_outbox/{id}");
  assert.equal(stack.endpoints.deliverTalkToUsAcknowledgement.eventTrigger.eventFilterPathPatterns.document,
    "talk_to_us_acknowledgement_outbox/{id}");
  assert.deepEqual(stack.endpoints.deliverTalkToUsDevAlert.secretEnvironmentVariables ?? [], []);
  assert.deepEqual(stack.endpoints.deliverTalkToUsPush.secretEnvironmentVariables ?? [], []);
  assert.deepEqual(stack.endpoints.verifySpuPushDevice.secretEnvironmentVariables ?? [], []);
  assert.deepEqual(stack.endpoints.setSpuPushDestinations.secretEnvironmentVariables?.map(secret => secret.key),
    ["TALK_TO_US_DEV_SMSPORTAL_CREDENTIALS"]);
  assert.deepEqual(stack.endpoints.deliverTalkToUsAcknowledgement.secretEnvironmentVariables?.map(secret => secret.key),
    ["TALK_TO_US_ACKNOWLEDGEMENT_SMTP_PASSWORD"]);
  assert.deepEqual(stack.params.filter(param => talkToUsParamNames.has(param.name)).sort((a, b) => a.name.localeCompare(b.name)),
    talkToUsParams);
});

for (const [projectId, keys] of [
  ["ireps-test", ["TALK_TO_US_TEST_SMSPORTAL_CREDENTIALS"]],
  ["ireps-5c3e9", ["TALK_TO_US_LIVE_SMSPORTAL_CREDENTIALS"]],
  ["demo-unknown", []],
]) test("isolated SMSPortal credential discovery in " + projectId, () => {
  const check = spawnSync(process.execPath, [fileURLToPath(new URL("./support/runtimeDiscovery.cjs", import.meta.url))], {
    env: { ...env, GCLOUD_PROJECT: projectId, GOOGLE_CLOUD_PROJECT: projectId,
      FIREBASE_CONFIG: JSON.stringify({ projectId, storageBucket: projectId + ".appspot.com" }) },
    encoding: "utf8", timeout: 30000, maxBuffer: 2 * 1024 * 1024,
  });
  assert.equal(check.status, 0, check.stderr || check.error?.message);
  const { stack: testStack } = JSON.parse(check.stdout);
  assert.deepEqual(testStack.endpoints.setSpuPushDestinations.secretEnvironmentVariables?.map(secret => secret.key) ?? [], keys);
});

test("Batch Stats keeps its bounded high-memory single-request profile", () => {
  const actual = stack.endpoints.getBatchStatsCallable;
  assert.equal(actual.availableMemoryMb, 1024);
  assert.equal(actual.timeoutSeconds, 300);
  assert.equal(actual.concurrency, 1);
  assert.equal(actual.maxInstances, 5);
  assert.equal(Object.values(originalStack.endpoints).filter(e => e.maxInstances === 10).length, 125);
});

test("Node runtime remains the approved Node.js 22 engine", () => {
  assert.equal(read("../package.json").engines.node, "22");
});
