import test from "node:test";
import assert from "node:assert/strict";

import {
  validateMeterDisconnection,
  validateMeterReconnection,
} from "../meterLifecycle/helpers.js";
import { checkAmendedForm } from "../qa/amendmentPolicy.js";

const photo = (tag, url = `https://example.test/${tag}.jpg`) => ({
  tag,
  type: "PHOTO",
  url,
});

const meter = (state) => ({
  id: "AST_1",
  meterType: "electricity",
  status: { state },
  ast: { astData: { astNo: "04297700454", meter: { type: "prepaid" } } },
});

function baseDcn({
  hasAccess = "yes",
  media = [
    photo("disconnectionLevelEvidence"),
    photo("disconnectionNoticeDeliveryPhoto"),
  ],
} = {}) {
  return {
    id: "TRN_MDCN_1",
    trnType: "METER_DISCONNECTION",
    meterType: "electricity",
    origin: { channel: "OFFICE", source: "TRN_ORIGIN" },
    accessData: {
      trnType: "METER_DISCONNECTION",
      access:
        hasAccess === "no"
          ? {
              hasAccess: "no",
              reason: "Gate Locked",
              reasonCode: "GATE_LOCKED",
            }
          : { hasAccess: "yes" },
    },
    assignment: {
      instruction: {
        code: "METER_DISCONNECTION",
        text: "Non Payment",
        reason: { code: "CLIENT_INSTRUCTION", words: "Client instruction" },
      },
    },
    disconnection: {
      level: {
        code: "LEVEL_1_CB_ONLY",
        label: "Level 1 - Flip circuit breaker only",
      },
    },
    media,
  };
}

function baseRcn({
  hasAccess = "yes",
  anomalies = {
    anomaly: "Meter Ok",
    anomalyDetail: "Operationally Ok",
    otherAnomalies: [],
  },
  media = [
    photo("reconnectionEvidence"),
    photo("reconnectionNoticeDeliveryPhoto"),
  ],
} = {}) {
  return {
    id: "TRN_MRCN_1",
    trnType: "METER_RECONNECTION",
    meterType: "electricity",
    origin: { channel: "OFFICE", source: "TRN_ORIGIN" },
    accessData: {
      trnType: "METER_RECONNECTION",
      access:
        hasAccess === "no"
          ? {
              hasAccess: "no",
              reason: "Gate Locked",
              reasonCode: "GATE_LOCKED",
            }
          : { hasAccess: "yes" },
    },
    assignment: {
      instruction: {
        code: "METER_RECONNECTION",
        text: "Reconnect meter",
        reason: { code: "CLIENT_INSTRUCTION", words: "Client instruction" },
      },
    },
    ast: {
      anomalies,
    },
    reconnection: {
      supplyReconnected: { answer: "yes" },
    },
    media,
  };
}

test("DCN completed submission requires disconnectionNoticeDeliveryPhoto with url", () => {
  const missing = validateMeterDisconnection({
    data: baseDcn({ media: [photo("disconnectionLevelEvidence")] }),
    astDoc: meter("CONNECTED"),
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "MISSING_DISCONNECTION_NOTICE_DELIVERY_PHOTO");

  const emptyUrl = validateMeterDisconnection({
    data: baseDcn({
      media: [
        photo("disconnectionLevelEvidence"),
        photo("disconnectionNoticeDeliveryPhoto", ""),
      ],
    }),
    astDoc: meter("CONNECTED"),
  });
  assert.equal(emptyUrl.ok, false);
  assert.equal(emptyUrl.code, "MISSING_DISCONNECTION_NOTICE_DELIVERY_PHOTO");

  const valid = validateMeterDisconnection({
    data: baseDcn(),
    astDoc: meter("CONNECTED"),
  });
  assert.equal(valid.ok, true, valid.message);
  assert.equal(valid.nextAstState, "DISCONNECTED");
});

test("DCN No Access does not require disconnectionNoticeDeliveryPhoto", () => {
  const result = validateMeterDisconnection({
    data: baseDcn({ hasAccess: "no", media: [photo("noAccessPhoto")] }),
    astDoc: meter("CONNECTED"),
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.nextAstState, "CONNECTED");
});

test("RCN completed submission requires reconnectionNoticeDeliveryPhoto (not DCN notice)", () => {
  const missing = validateMeterReconnection({
    data: baseRcn({ media: [photo("reconnectionEvidence")] }),
    astDoc: meter("DISCONNECTED"),
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "MISSING_RECONNECTION_NOTICE_DELIVERY_PHOTO");

  const wrongNotice = validateMeterReconnection({
    data: baseRcn({
      media: [
        photo("reconnectionEvidence"),
        photo("disconnectionNoticeDeliveryPhoto"),
      ],
    }),
    astDoc: meter("DISCONNECTED"),
  });
  assert.equal(wrongNotice.ok, false);
  assert.equal(wrongNotice.code, "MISSING_RECONNECTION_NOTICE_DELIVERY_PHOTO");

  const valid = validateMeterReconnection({
    data: baseRcn(),
    astDoc: meter("DISCONNECTED"),
  });
  assert.equal(valid.ok, true, valid.message);
  assert.equal(valid.nextAstState, "CONNECTED");
});

test("RCN No Access does not require reconnectionNoticeDeliveryPhoto", () => {
  const result = validateMeterReconnection({
    data: baseRcn({ hasAccess: "no", media: [photo("noAccessPhoto")] }),
    astDoc: meter("DISCONNECTED"),
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.nextAstState, "DISCONNECTED");
});

test("Historical DCN and RCN records without notice delivery photo or anomaly remain QA-amendable", () => {
  const historicalDcn = baseDcn({ media: [photo("disconnectionLevelEvidence")] });
  const historicalRcn = baseRcn({
    anomalies: {},
    media: [photo("reconnectionEvidence")],
  });

  assert.equal(
    checkAmendedForm(historicalDcn, meter("CONNECTED")).ok,
    true,
  );
  assert.equal(
    checkAmendedForm(historicalRcn, meter("DISCONNECTED")).ok,
    true,
  );
});

test("RCN completed submission requires Meter Anomaly and updates ast.anomalies via astPatch", () => {
  const missingAnomaly = validateMeterReconnection({
    data: baseRcn({ anomalies: {} }),
    astDoc: meter("DISCONNECTED"),
  });
  assert.equal(missingAnomaly.ok, false);
  assert.equal(missingAnomaly.code, "RECONNECTION_ANOMALY_REQUIRED");

  const missingDetail = validateMeterReconnection({
    data: baseRcn({ anomalies: { anomaly: "Meter Ok", anomalyDetail: "" } }),
    astDoc: meter("DISCONNECTED"),
  });
  assert.equal(missingDetail.ok, false);
  assert.equal(missingDetail.code, "RECONNECTION_ANOMALY_DETAIL_REQUIRED");

  const needsPhoto = validateMeterReconnection({
    data: baseRcn({
      anomalies: {
        anomaly: "Meter Faulty",
        anomalyDetail: "Meter Damaged",
        otherAnomalies: [],
      },
    }),
    astDoc: meter("DISCONNECTED"),
  });
  assert.equal(needsPhoto.ok, false);
  assert.equal(needsPhoto.code, "MISSING_RECONNECTION_ANOMALY_PHOTO");

  const validOk = validateMeterReconnection({
    data: baseRcn(),
    astDoc: meter("DISCONNECTED"),
  });
  assert.equal(validOk.ok, true, validOk.message);
  assert.equal(validOk.astDataChanged, true);
  assert.deepEqual(validOk.astPatch, {
    "ast.anomalies.anomaly": "Meter Ok",
    "ast.anomalies.anomalyDetail": "Operationally Ok",
    "ast.anomalies.otherAnomalies": [],
  });
});
