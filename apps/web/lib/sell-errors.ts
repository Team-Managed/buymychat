/** A model route or publish error in plain words (Agent context §7.11). */
export function errorText(error: unknown, fallback = "Something went wrong."): string {
  const message = (error instanceof Error ? error.message : fallback).replace(/\.+$/, "");
  // 503 and 429: the daily token caps. 401 and 403: this browser's key isn't (or is no longer) connected to the name.
  if (/HTTP (?:503|429)\b|daily limit|daily cap/i.test(message)) return "Today's model limit is reached. Try again tomorrow.";
  if (/HTTP (?:401|403)\b/.test(message)) return "This browser isn't connected to your name any more. Open the wallet and connect this browser again.";
  if (/\b422\b/.test(message)) return `The model route refused this input: ${message}.`;
  return `${message}.`;
}
