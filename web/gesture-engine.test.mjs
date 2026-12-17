import assert from "node:assert/strict";
import test from "node:test";
import {
  closedFist,
  coastPitchSpeed,
  coastYawSpeed,
  nextOneHandSummon,
  nextTwoHandSummon,
  openPalm,
  pinchActive,
  pinchGap,
  swipeVelocity,
  twoFingersUp,
} from "./gesture-engine.js";

function makeHand({ pinch = true, fingersUp = false, open = false, fist = false } = {}) {
  const points = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  points[0] = { x: 0.5, y: 0.62 };
  points[9] = { x: 0.5, y: 0.46 };
  points[5] = { x: 0.5, y: 0.46 };
  points[13] = { x: 0.5, y: 0.46 };
  points[17] = { x: 0.5, y: 0.46 };

  if (pinch) {
    points[4] = { x: 0.49, y: 0.5 };
    points[8] = { x: 0.51, y: 0.5 };
  } else {
    points[4] = { x: 0.42, y: 0.5 };
    points[8] = { x: 0.65, y: 0.5 };
  }

  if (fingersUp) {
    points[6] = { x: 0.5, y: 0.4 };
    points[8] = { x: 0.5, y: 0.25 };
    points[10] = { x: 0.53, y: 0.4 };
    points[12] = { x: 0.53, y: 0.23 };
  }

  if (open) {
    const fingers = [[6, 8, 0.44], [10, 12, 0.47], [14, 16, 0.5], [18, 20, 0.53]];
    for (const [joint, tip, x] of fingers) {
      points[joint] = { x, y: 0.4 };
      points[tip] = { x, y: 0.2 };
    }
  }

  if (fist) {
    for (const tip of [8, 12, 16, 20]) points[tip] = { x: 0.5, y: 0.52 };
  }

  return points;
}

test("pinch detection uses enter/exit hysteresis", () => {
  const pinched = makeHand({ pinch: true });
  const relaxed = makeHand({ pinch: false });
  assert.ok(pinchGap(pinched, 1) < 0.35);
  assert.equal(pinchActive(pinchGap(pinched, 1), false), true);
  assert.equal(pinchActive(0.51, true), true, "an active pinch survives until the exit threshold");
  assert.equal(pinchActive(0.53, true), false);
  assert.equal(pinchActive(0.4, false), false, "a relaxed hand does not enter pinch at the exit threshold");
  assert.equal(pinchActive(pinchGap(relaxed, 1), false), false);
});

test("two-fingers-up mirrors the Python pointer pose", () => {
  assert.equal(twoFingersUp(makeHand({ pinch: false, fingersUp: true }), 1), true);
  assert.equal(twoFingersUp(makeHand({ pinch: false }), 1), false);

  const loweredMiddle = makeHand({ pinch: false, fingersUp: true });
  loweredMiddle[12] = { x: 0.53, y: 0.54 };
  assert.equal(twoFingersUp(loweredMiddle, 1), false);
});

test("open palm and closed fist use the Python pose distances", () => {
  assert.equal(openPalm(makeHand({ open: true }), 1), true);
  assert.equal(openPalm(makeHand({ pinch: false }), 1), false);
  assert.equal(closedFist(makeHand({ fist: true }), 1), true);
  assert.equal(closedFist(makeHand({ open: true }), 1), false);
});

test("two-hand summon requires together first, then apart", () => {
  let state = nextTwoHandSummon({}, 0.4, true);
  assert.deepEqual(state, { armed: false, summoned: false });

  state = nextTwoHandSummon(state, 0.17, true);
  assert.deepEqual(state, { armed: true, summoned: false });

  state = nextTwoHandSummon(state, 0.24, true);
  assert.deepEqual(state, { armed: true, summoned: false });

  state = nextTwoHandSummon(state, 0.26, true);
  assert.deepEqual(state, { armed: true, summoned: true });

  assert.deepEqual(nextTwoHandSummon(state, 0.26, false), { armed: false, summoned: false });
});

test("one-hand summon arms on pinch and triggers on pull toward camera", () => {
  let state = nextOneHandSummon({}, 0.16, true);
  assert.deepEqual(state, { armed: true, baselineSpan: 0.16, summoned: false });

  state = nextOneHandSummon(state, 0.18, true);
  assert.equal(state.summoned, false);

  state = nextOneHandSummon(state, 0.19, true);
  assert.equal(state.summoned, true);

  assert.equal(nextOneHandSummon(state, 0.19, false).armed, false);
});

test("swipe velocity follows the Python acceptance window and gain", () => {
  const right = swipeVelocity({ x: 0.5, y: 0.5 }, { x: 0.56, y: 0.5 }, 0.1, 1);
  assert.equal(right.accepted, true);
  assert.ok(Math.abs(right.spinYaw - 2.4) < 1e-9);

  const left = swipeVelocity({ x: 0.5, y: 0.5 }, { x: 0.44, y: 0.5 }, 0.1, 1);
  assert.ok(Math.abs(left.spinYaw + 2.4) < 1e-9);

  const tooFar = swipeVelocity({ x: 0.5, y: 0.5 }, { x: 0.71, y: 0.5 }, 0.1, 1);
  assert.equal(tooFar.spinYaw, null);

  const tooSlowWindow = swipeVelocity({ x: 0.5, y: 0.5 }, { x: 0.56, y: 0.5 }, 0.2, 1);
  assert.equal(tooSlowWindow.accepted, false);

  const upward = swipeVelocity({ x: 0.5, y: 0.55 }, { x: 0.5, y: 0.49 }, 0.1, 1);
  assert.ok(Math.abs(upward.spinPitch - 1.8) < 1e-9);
});

test("coast preserves direction while friction reduces speed", () => {
  const left = coastYawSpeed(-1.2, 0.1);
  assert.ok(left.displacement < 0);
  assert.ok(left.speed < 0 && Math.abs(left.speed) < 1.2);

  const right = coastYawSpeed(2, 0.1);
  assert.ok(right.displacement > 0);
  assert.ok(right.speed > 0 && right.speed < 2);

  const stopped = coastYawSpeed(-0.05, 1);
  assert.equal(stopped.speed, 0);

  const pitch = coastPitchSpeed(2, 0.1);
  assert.ok(pitch.displacement > 0);
  assert.ok(pitch.speed > 0 && pitch.speed < 2);
});
