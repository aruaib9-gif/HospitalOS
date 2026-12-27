// The code scanned at the hospital entrance, kept on this phone for the day.
const KEY = "portal.entrance";
const HOURS = 2;

export function saveEntranceCode(token) {
  window.sessionStorage.setItem(KEY, JSON.stringify({ token: token.slice(0, 64), at: Date.now() }));
}

export function readEntranceCode() {
  const saved = JSON.parse(window.sessionStorage.getItem(KEY) || "null");
  return saved && Date.now() - saved.at < HOURS * 3_600_000 ? saved.token : "";
}
