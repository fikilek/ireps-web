const REASONS = new Set(["discussion", "demo", "question", "feedback", "partnership", "other"]);
const REFERRAL_LABELS = new Map([
  ["google", "Google"],
  ["linkedin", "LinkedIn"],
  ["facebook", "Facebook"],
  ["instagram", "Instagram"],
  ["conference_or_industry_event", "Conference or industry event"],
  ["ireps_demo_or_training", "iREPS demo or training"],
  ["municipality_utility_or_partner_organisation", "Municipality, utility or partner organisation"],
  ["specific_individual", "Specific individual"],
  ["other", "Other"],
]);

const INPUT_FIELDS = new Set([
  "reasonCode", "otherReason", "name", "surname", "organisation", "email",
  "voiceCallNumber", "whatsAppNumber", "message", "referralSource", "referralSourceDetails",
]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const PHONE = /^\+?[0-9(). -]+$/u;

export class InvalidEnquiry extends Error {
  constructor(fields) {
    super("Check the highlighted enquiry fields.");
    this.name = "InvalidEnquiry";
    this.fields = fields;
  }
}

export function validateEnquiry(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new InvalidEnquiry({ form: "Invalid enquiry." });
  }

  const issues = {};
  const enquiry = {};
  if (Object.keys(input).some(key => !INPUT_FIELDS.has(key))) issues.form = "Unexpected enquiry fields.";

  function read(field, required = false, limit = Infinity) {
    const value = input[field];
    if (value !== undefined && typeof value !== "string") {
      issues[field] = "Enter text.";
      return "";
    }
    const trimmed = value?.trim() ?? "";
    if (required && !trimmed) issues[field] = "This field is required.";
    if (trimmed.length > limit) issues[field] = `Use no more than ${limit} characters.`;
    if (trimmed) enquiry[field] = trimmed;
    return trimmed;
  }

  const reason = read("reasonCode", true);
  if (reason && !REASONS.has(reason)) issues.reasonCode = "Choose an enquiry reason.";
  if (reason === "other") read("otherReason", true, 200);

  read("name", true);
  read("surname", true);
  read("organisation", true);
  const email = read("email", true);
  if (email && !EMAIL.test(email)) issues.email = "Enter a valid email address.";

  for (const field of ["voiceCallNumber", "whatsAppNumber"]) {
    const number = read(field);
    if (number && (!PHONE.test(number) || !/\d/u.test(number))) issues[field] = "Enter a valid phone number.";
  }

  read("message", false, 2000);

  const source = read("referralSource");
  const label = REFERRAL_LABELS.get(source);
  if (source && !label) issues.referralSource = "Choose how you heard about iREPS.";
  const requiresDetails = source === "municipality_utility_or_partner_organisation" || source === "specific_individual";
  const details = read("referralSourceDetails", requiresDetails, 160);
  if (details && !requiresDetails && source !== "other") {
    issues.referralSourceDetails = "This choice does not accept extra details.";
  }

  if (Object.keys(issues).length) throw new InvalidEnquiry(issues);
  const { referralSource: _source, referralSourceDetails: _details, ...fields } = enquiry;
  if (label) fields.referralSource = details ? label + " - " + details : label;
  return fields;
}
