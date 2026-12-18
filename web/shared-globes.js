// Client helpers for backend-backed shared globes (see web/server.py).
//
// A shared globe is identified by a globe id plus a short invite code in
// the link. Joining returns a member token that only the member's browser
// stores; the owner additionally receives an owner token. City pins are
// chosen by each member — there is no GPS anywhere in this flow.

export const SHARED_REGISTRY_KEY = "personal-planet-shared-globes-v1";
export const ACTIVE_SHARED_KEY = "personal-planet-active-shared-globe-v1";

export function buildSharedInviteUrl(origin, pathname, globeId, inviteCode) {
  return `${origin}${pathname}#shared=${encodeURIComponent(globeId)}.${encodeURIComponent(inviteCode)}`;
}

export function parseSharedInvite(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;

  const hashMatch = raw.match(/#shared=([^&\s]+)/);
  const candidate = hashMatch ? decodeURIComponent(hashMatch[1]) : raw;
  const dot = candidate.indexOf(".");
  if (dot <= 0 || dot === candidate.length - 1) return null;
  const globeId = candidate.slice(0, dot).trim();
  const inviteCode = candidate.slice(dot + 1).trim();
  if (!globeId || !inviteCode) return null;
  return { globeId, inviteCode };
}

export function parseSharedInviteFromHash(hash) {
  return parseSharedInvite(hash || "");
}

export async function sharedApi(path, { method = "GET", token = null, body = null } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { "X-Globe-Token": token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Shared globe service is unreachable. Check your connection or start web/server.py, then try again.");
  }
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw new Error(payload?.error || `Shared globe request failed (${response.status}). Is web/server.py running?`);
  }
  return payload;
}

export function loadSharedRegistry(storage = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(storage?.getItem(SHARED_REGISTRY_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((entry) => entry?.globeId && entry?.token) : [];
  } catch {
    return [];
  }
}

export function saveSharedRegistry(entries, storage = globalThis.localStorage) {
  try {
    storage?.setItem(SHARED_REGISTRY_KEY, JSON.stringify(entries || []));
  } catch {
    // Storage may be unavailable in private modes; the in-memory flow still works.
  }
}

export function upsertSharedEntry(entries, entry) {
  const next = (entries || []).filter((candidate) => candidate.globeId !== entry.globeId);
  next.push(entry);
  return next;
}

export function removeSharedEntry(entries, globeId) {
  return (entries || []).filter((candidate) => candidate.globeId !== globeId);
}

export function formatRelativeTime(timestamp, now = Date.now()) {
  const value = Number(timestamp);
  if (!Number.isFinite(value) || value <= 0) return "just now";
  const seconds = Math.max(0, Math.floor((now - value) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function sharedMemberCityLabel(member) {
  if (!member) return "";
  if (member.mode === "paused") return "Sharing paused";
  if (member.mode === "region") return member.region || "Region only";
  return member.cityKey ? member.cityKey.replace("|", ", ") : member.region || "";
}
