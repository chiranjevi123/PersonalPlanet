import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSharedInviteUrl,
  formatRelativeTime,
  parseSharedInvite,
  parseSharedInviteFromHash,
  removeSharedEntry,
  sharedApi,
  sharedMemberCityLabel,
  upsertSharedEntry,
} from "./shared-globes.js";

test("builds and parses shared-globe invite links", () => {
  const url = buildSharedInviteUrl("http://localhost:8000", "/web/", "abc123", "code456");
  assert.equal(url, "http://localhost:8000/web/#shared=abc123.code456");
  assert.deepEqual(parseSharedInvite(url), { globeId: "abc123", inviteCode: "code456" });
  assert.deepEqual(parseSharedInviteFromHash("#shared=abc123.code456"), {
    globeId: "abc123",
    inviteCode: "code456",
  });
  assert.deepEqual(parseSharedInvite("abc123.code456"), {
    globeId: "abc123",
    inviteCode: "code456",
  });
  assert.equal(parseSharedInvite("not a link"), null);
  assert.equal(parseSharedInvite("#invite=abc"), null);
});

test("registry upsert replaces by globe and remove drops one entry", () => {
  const first = upsertSharedEntry([], { globeId: "g1", token: "t1" });
  const second = upsertSharedEntry(first, { globeId: "g1", token: "t2" });
  assert.equal(second.length, 1);
  assert.equal(second[0].token, "t2");
  assert.equal(removeSharedEntry(second, "g1").length, 0);
});

test("relative time labels stay readable and never negative", () => {
  const now = 1_700_000_000_000;
  assert.equal(formatRelativeTime(now, now), "just now");
  assert.equal(formatRelativeTime(now - 5000, now), "just now");
  assert.equal(formatRelativeTime(now - 45_000, now), "45s ago");
  assert.equal(formatRelativeTime(now - 4 * 60_000, now), "4 min ago");
  assert.equal(formatRelativeTime(now - 3 * 3_600_000, now), "3h ago");
  assert.equal(formatRelativeTime(now - 2 * 86_400_000, now), "2d ago");
  assert.equal(formatRelativeTime(now + 60_000, now), "just now");
  assert.equal(formatRelativeTime(null, now), "just now");
});

test("shared member labels respect visibility modes", () => {
  assert.equal(
    sharedMemberCityLabel({ mode: "city", cityKey: "Toronto|Canada" }),
    "Toronto, Canada",
  );
  assert.equal(sharedMemberCityLabel({ mode: "region", region: "Canada" }), "Canada");
  assert.equal(sharedMemberCityLabel({ mode: "paused" }), "Sharing paused");
});

test("sharedApi turns network failures into a friendly offline error", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  try {
    await assert.rejects(
      sharedApi("/api/globes/test"),
      /Shared globe service is unreachable/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("sharedApi surfaces server error messages and JSON payloads", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (path) => {
    if (String(path).includes("missing")) {
      return {
        ok: false,
        status: 404,
        json: async () => ({ error: "Globe not found." }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ id: "g1" }) };
  };
  try {
    assert.deepEqual(await sharedApi("/api/globes/g1"), { id: "g1" });
    await assert.rejects(sharedApi("/api/globes/missing"), /Globe not found\./);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
