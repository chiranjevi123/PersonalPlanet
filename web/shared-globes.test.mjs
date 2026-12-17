import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSharedInviteUrl,
  formatRelativeTime,
  parseSharedInvite,
  parseSharedInviteFromHash,
  removeSharedEntry,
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
