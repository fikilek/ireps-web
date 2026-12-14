const timeZone = "Africa/Johannesburg";
const day = 86_400_000;
const sastOffset = 7_200_000;
export const dateLabel = new Intl.DateTimeFormat("en-ZA", { timeZone, day: "2-digit", month: "short" });
export const yearLabel = new Intl.DateTimeFormat("en-ZA", { timeZone, year: "numeric" });
export const receiptLabel = new Intl.DateTimeFormat("en-ZA", { timeZone, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const formatNumber = new Intl.NumberFormat("en-ZA");

export function inPeriod(value, start, end) {
  const millis = value?.toMillis();
  return millis >= start && millis < end;
}

export function periodBounds(period) {
  const today = Math.floor((Date.now() + sastOffset) / day) * day - sastOffset;
  const start = today - (period - 1) * day;
  const end = today + day;
  return { today, start, end };
}

export function enquiryDate(timestamp) {
  return timestamp ? receiptLabel.format(timestamp.toDate()) + " SAST" : "NAv";
}
