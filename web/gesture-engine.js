// Pure gesture math shared by the web Hand mode.
//
// This module intentionally mirrors the constants and formulas in the
// original Python controller (`controls.py`) wherever they were already
// proven, instead of inventing browser-specific approximations. DOM and
// Three.js code should call these helpers and only handle rendering.

export const GESTURE_CONSTANTS = Object.freeze({
  PINCH_ENTER: 0.35,
  PINCH_EXIT: 0.52,
  SUMMON_ARM_SEPARATION: 0.18,
  SUMMON_RELEASE_SEPARATION: 0.25,
  SUMMON_ONE_HAND_RATIO: 1.18,
  SWIPE_GAIN: 4.0,
  MAX_SPIN_SPEED: 9.0,
  DEFAULT_SPIN_SPEED: -1.2,
  MAX_SWIPE_DT: 0.15,
  MAX_SWIPE_DX: 0.15,
  MIN_SWIPE_VELOCITY: 0.08,
  SPIN_DRAG: 0.45,
  SPIN_FRICTION: 0.18,
  VERTICAL_GAIN: 3.0,
  MAX_PITCH_SPEED: 5.0,
});

export function metricDistance(a, b, aspect = 1.333) {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

export function palmSpan(points, aspect = 1.333) {
  return Math.max(metricDistance(points[0], points[9], aspect), 0.025);
}

export function pinchGap(points, aspect = 1.333) {
  return metricDistance(points[4], points[8], aspect) / palmSpan(points, aspect);
}

export function pinchActive(gap, wasPinching = false) {
  return wasPinching ? gap < GESTURE_CONSTANTS.PINCH_EXIT : gap < GESTURE_CONSTANTS.PINCH_ENTER;
}

export function twoFingersUp(points, aspect = 1.333) {
  const palm = palmSpan(points, aspect);
  const raised = (tip, joint) => (
    metricDistance(points[tip], points[0], aspect)
      > 1.08 * Math.max(metricDistance(points[joint], points[0], aspect), 0.001)
    && points[tip].y < points[joint].y - 0.03 * palm
  );
  return raised(8, 6) && raised(12, 10);
}

export function openPalm(points, aspect = 1.333) {
  const wristDistance = (index) => metricDistance(points[index], points[0], aspect);
  return [[8, 6], [12, 10], [16, 14], [20, 18]].every(([tip, joint]) => (
    wristDistance(tip) > 1.12 * Math.max(wristDistance(joint), 0.001)
  ));
}

export function closedFist(points, aspect = 1.333) {
  const palmCenter = {
    x: (points[5].x + points[9].x + points[13].x + points[17].x) / 4,
    y: (points[5].y + points[9].y + points[13].y + points[17].y) / 4,
  };
  const palmLength = Math.max(metricDistance(points[0], points[9], aspect), 0.025);
  return [8, 12, 16, 20].every((tip) => metricDistance(points[tip], palmCenter, aspect) < 0.65 * palmLength);
}

export function nextTwoHandSummon(state = {}, separation, bothPinching) {
  let armed = Boolean(state.armed);
  if (!bothPinching || !Number.isFinite(separation)) {
    return { armed: false, summoned: false };
  }
  if (!armed && separation < GESTURE_CONSTANTS.SUMMON_ARM_SEPARATION) armed = true;
  return {
    armed,
    summoned: armed && separation > GESTURE_CONSTANTS.SUMMON_RELEASE_SEPARATION,
  };
}

export function nextOneHandSummon(state = {}, span, pinching) {
  if (!pinching || !Number.isFinite(span)) {
    return { armed: false, baselineSpan: 0, summoned: false };
  }
  if (!state.armed) {
    return { armed: true, baselineSpan: span, summoned: false };
  }
  const baselineSpan = state.baselineSpan || span;
  return {
    armed: true,
    baselineSpan,
    summoned: span > baselineSpan * GESTURE_CONSTANTS.SUMMON_ONE_HAND_RATIO,
  };
}

export function swipeVelocity(anchor, current, dtSeconds, aspect = 1.333) {
  const rejected = { accepted: false, dx: 0, dy: 0, vx: 0, vy: 0, spinYaw: null, spinPitch: null };
  if (!anchor || !current || !(dtSeconds > 0) || dtSeconds > GESTURE_CONSTANTS.MAX_SWIPE_DT) {
    return rejected;
  }
  const dx = current.x - anchor.x;
  const dy = current.y - anchor.y;
  const vx = dx / dtSeconds * aspect;
  const vy = dy / dtSeconds;
  const horizontalInWindow = (dx > -GESTURE_CONSTANTS.MAX_SWIPE_DX && dx < 0)
    || (dx > 0 && dx < GESTURE_CONSTANTS.MAX_SWIPE_DX);
  return {
    accepted: true,
    dx,
    dy,
    vx,
    vy,
    spinYaw: horizontalInWindow && Math.abs(vx) > GESTURE_CONSTANTS.MIN_SWIPE_VELOCITY
      ? Math.max(-GESTURE_CONSTANTS.MAX_SPIN_SPEED, Math.min(GESTURE_CONSTANTS.MAX_SPIN_SPEED, GESTURE_CONSTANTS.SWIPE_GAIN * vx))
      : null,
    spinPitch: Math.max(-GESTURE_CONSTANTS.MAX_PITCH_SPEED, Math.min(GESTURE_CONSTANTS.MAX_PITCH_SPEED, -GESTURE_CONSTANTS.VERTICAL_GAIN * vy)),
  };
}

export function coastYawSpeed(speed, dtSeconds) {
  const absolute = Math.abs(speed);
  if (!absolute || !(dtSeconds > 0)) return { displacement: 0, speed };
  const drag = GESTURE_CONSTANTS.SPIN_DRAG;
  const offset = GESTURE_CONSTANTS.SPIN_FRICTION / GESTURE_CONSTANTS.SPIN_DRAG;
  const stopTime = Math.log1p(absolute / offset) / drag;
  const elapsed = Math.min(dtSeconds, stopTime);
  const decay = Math.exp(-drag * elapsed);
  const displacement = ((absolute + offset) * (1 - decay)) / drag - offset * elapsed;
  const sign = Math.sign(speed);
  return {
    displacement: sign * displacement,
    speed: dtSeconds >= stopTime ? 0 : sign * ((absolute + offset) * decay - offset),
  };
}

export function coastPitchSpeed(speed, dtSeconds) {
  if (!speed || !(dtSeconds > 0)) return { displacement: 0, speed };
  const decayRate = 2.4;
  const decay = Math.exp(-decayRate * dtSeconds);
  const nextSpeed = speed * decay;
  return {
    displacement: speed * (1 - decay) / decayRate,
    speed: Math.abs(nextSpeed) < 0.01 ? 0 : nextSpeed,
  };
}
