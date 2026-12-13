const REASONS = new Set(["discussion", "demo", "question", "feedback", "partnership", "other"]);
const INPUT_FIELDS = new Set([
  "reasonCode", "otherReason", "name", "surname", "organisation", "email",
  "voiceCallNumber", "whatsAppNumber", "message",
]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const PHONE = /^\+?[0-9(). \-]+$/u;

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
  if (Object.keys(issues).length) throw new InvalidEnquiry(issues);
  return enquiry;
}
