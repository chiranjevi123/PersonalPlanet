// Browser hand-tracking adapter.
//
// This is intentionally separate from the globe UI. It loads the MediaPipe
// Tasks HandLandmarker lazily, draws a skeleton-only overlay, and emits
// small pose features that the tutorial and globe controls can consume.
// Raw camera video may be shown locally in Hand mode, but shared exports
// use the skeleton rather than the face. Pose-feature math lives in
// gesture-engine.js so it can be unit-tested without a camera.

import {
  closedFist as detectClosedFist,
  openPalm as detectOpenPalm,
  palmSpan as calculatePalmSpan,
  pinchActive,
  pinchGap as calculatePinchGap,
  twoFingersUp as detectTwoFingersUp,
} from "./gesture-engine.js";

const TASKS_VISION_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.20/vision_bundle.mjs";
const TASKS_WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.20/wasm";
const LOCAL_MODEL_URL = "../models/hand_landmarker.task";
const REMOTE_MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

function distance(a, b, aspect = 1.333) {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

function toPoint(landmark) {
  // Display coordinates are mirrored for selfie-style camera use.
  return { x: 1 - landmark.x, y: landmark.y, z: landmark.z || 0 };
}

export function describeHand(landmarks, label, previousState, now) {
  const points = landmarks.map(toPoint);
  const rawPoints = landmarks;
  const rawPalmSpan = calculatePalmSpan(rawPoints);
  const span = previousState?.span ? previousState.span * 0.65 + rawPalmSpan * 0.35 : rawPalmSpan;
  const pinchGap = calculatePinchGap(rawPoints);
  const pinch = pinchActive(pinchGap, previousState?.pinch || false);
  const pinchPoint = {
    x: (points[4].x + points[8].x) / 2,
    y: (points[4].y + points[8].y) / 2,
  };
  const center = {
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
  };
  const indexCenter = {
    x: (points[8].x + points[12].x) / 2,
    y: (points[8].y + points[12].y) / 2,
  };
  const extended = (tip, joint) => {
    const wrist = rawPoints[0];
    return distance(rawPoints[tip], wrist) > 1.10 * Math.max(distance(rawPoints[joint], wrist), 0.001);
  };
  const twoFingersUp = detectTwoFingersUp(rawPoints);
  const open = detectOpenPalm(rawPoints);
  const fist = detectClosedFist(rawPoints);
  const point = extended(8, 6) && !extended(12, 10) && !extended(16, 14);

  const dt = previousState?.time ? (now - previousState.time) / 1000 : 0;
  const hasValidDt = dt > 0.001 && dt < 0.12;
  const rawVelocity = (current, previous, previousVelocity) => {
    if (!hasValidDt || !previous) return previousVelocity || { x: 0, y: 0 };
    const raw = {
      x: (current.x - previous.x) / dt,
      y: (current.y - previous.y) / dt,
    };
    return previousVelocity ? {
      x: previousVelocity.x * 0.45 + raw.x * 0.55,
      y: previousVelocity.y * 0.45 + raw.y * 0.55,
    } : raw;
  };
  const velocity = rawVelocity(center, previousState?.center, previousState?.velocity);
  const pointerVelocity = rawVelocity(indexCenter, previousState?.indexCenter, previousState?.pointerVelocity);
  const pinchVelocity = rawVelocity(pinchPoint, previousState?.pinchPoint, previousState?.pinchVelocity);

  return {
    label,
    points,
    rawPoints,
    pinch,
    pinchGap,
    pinchPoint,
    center,
    indexCenter,
    span,
    rawSpan: rawPalmSpan,
    open,
    fist,
    point,
    twoFingersUp,
    velocity,
    pointerVelocity,
    pinchVelocity,
  };
}

export class HandController {
  constructor({ video, canvas, onPose, onStatus }) {
    this.video = video;
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.onPose = onPose;
    this.onStatus = onStatus;
    this.landmarker = null;
    this.stream = null;
    this.running = false;
    this.frameId = 0;
    this.lastTimestamp = 0;
    this.lastVideoTime = -1;
    this.lastHandStates = new Map();
    this.lastHands = [];
    this.lastSeenAt = 0;
  }

  async createLandmarker(numHands) {
    const tasks = await import(TASKS_VISION_URL);
    const vision = await tasks.FilesetResolver.forVisionTasks(TASKS_WASM_URL);
    let lastError = null;
    for (const modelAssetPath of [LOCAL_MODEL_URL, REMOTE_MODEL_URL]) {
      for (const delegate of ["GPU", "CPU"]) {
        try {
          return await tasks.HandLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath, delegate },
            runningMode: "VIDEO",
            numHands,
            minHandDetectionConfidence: 0.5,
            minHandPresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          });
        } catch (error) {
          lastError = error;
        }
      }
    }
    throw lastError || new Error("Could not initialise hand tracking.");
  }

  async start() {
    if (this.running) return;
    this.onStatus?.("Loading the same HandLandmarker model used by the Python app…");
    const coarse = window.matchMedia?.("(pointer: coarse)")?.matches;
    this.landmarker = await this.createLandmarker(coarse ? 1 : 2);

    this.onStatus?.("Starting camera…");
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    this.video.srcObject = this.stream;
    await this.video.play().catch(() => undefined);
    this.running = true;
    this.lastTimestamp = 0;
    this.lastVideoTime = -1;
    this.loop();
    this.onStatus?.("Camera on. Show your hand inside the guide.");
  }

  loop() {
    if (!this.running) return;
    if (this.video.readyState >= 2 && this.landmarker && this.video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = this.video.currentTime;
      let timestamp = performance.now();
      if (timestamp <= this.lastTimestamp) timestamp = this.lastTimestamp + 1;
      this.lastTimestamp = timestamp;
      try {
        const result = this.landmarker.detectForVideo(this.video, timestamp);
        this.handleResults(result, timestamp);
      } catch {
        this.onStatus?.("Hand tracking hiccup — keep your hand in frame and try again.");
      }
    }
    this.frameId = requestAnimationFrame(() => this.loop());
  }

  handleResults(result, now = performance.now()) {
    const width = this.canvas.width;
    const height = this.canvas.height;
    const ctx = this.context;
    ctx.clearRect(0, 0, width, height);

    // Tasks Vision returns `landmarks`; legacy Hands used multiHandLandmarks.
    const landmarkGroups = result.landmarks || result.multiHandLandmarks || [];
    const handedness = result.handedness || result.multiHandedness || [];
    const hands = landmarkGroups.map((landmarks, index) => {
      const label = handedness[index]?.[0]?.categoryName || `Hand ${index + 1}`;
      const previous = this.lastHandStates.get(label);
      const described = describeHand(landmarks, label, previous, now);
      this.lastHandStates.set(label, {
        center: described.center,
        indexCenter: described.indexCenter,
        pinchPoint: described.pinchPoint,
        time: now,
        velocity: described.velocity,
        pointerVelocity: described.pointerVelocity,
        pinchVelocity: described.pinchVelocity,
        span: described.span,
        pinch: described.pinch,
      });

      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const [a, b] of CONNECTIONS) {
        ctx.beginPath();
        ctx.moveTo(landmarks[a].x * width, landmarks[a].y * height);
        ctx.lineTo(landmarks[b].x * width, landmarks[b].y * height);
        ctx.strokeStyle = "rgba(2, 6, 23, 0.85)";
        ctx.lineWidth = 7;
        ctx.stroke();
        ctx.strokeStyle = described.pinch ? "#fbbf24" : "#7dd3fc";
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      for (const point of landmarks) {
        ctx.beginPath();
        ctx.arc(point.x * width, point.y * height, 4, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      }
      if (described.pinch) {
        // Draw in raw canvas coordinates, exactly like the skeleton points.
        // `pinchPoint` is already mirrored for control math; using it here
        // on this CSS-mirrored canvas double-flipped the circle.
        const px = ((landmarks[4].x + landmarks[8].x) / 2) * width;
        const py = ((landmarks[4].y + landmarks[8].y) / 2) * height;
        ctx.beginPath();
        ctx.arc(px, py, 13, 0, Math.PI * 2);
        ctx.strokeStyle = "#fbbf24";
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      return described;
    });

    let poseHands = hands;
    let stale = false;
    if (hands.length) {
      this.lastHands = hands;
      this.lastSeenAt = now;
    } else if (this.lastHands.length && now - this.lastSeenAt <= 120) {
      // controls.py LANDMARK_GRACE: bridge very brief tracking dropouts,
      // but do not invent motion while stale.
      poseHands = this.lastHands.map((hand) => ({
        ...hand,
        velocity: { x: 0, y: 0 },
        pointerVelocity: { x: 0, y: 0 },
        pinchVelocity: { x: 0, y: 0 },
      }));
      stale = true;
    } else {
      this.lastHandStates.clear();
      this.lastHands = [];
    }

    const pose = {
      time: now,
      hands: poseHands,
      count: poseHands.length,
      stale,
      anyPinch: poseHands.some((hand) => hand.pinch),
      anyOpen: poseHands.some((hand) => hand.open),
      anyFist: poseHands.some((hand) => hand.fist),
      anyPoint: poseHands.some((hand) => hand.point),
      anyTwoFingersUp: poseHands.some((hand) => hand.twoFingersUp),
      primary: poseHands[0] || null,
    };

    if (poseHands.length === 2) {
      const [a, b] = poseHands;
      pose.twoPinch = a.pinch && b.pinch;
      pose.midpoint = {
        x: (a.pinchPoint.x + b.pinchPoint.x) / 2,
        y: (a.pinchPoint.y + b.pinchPoint.y) / 2,
      };
      pose.separation = Math.hypot((a.pinchPoint.x - b.pinchPoint.x) * 1.333, a.pinchPoint.y - b.pinchPoint.y);
    }

    this.onPose?.(pose);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.frameId);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    if (this.video) this.video.srcObject = null;
    try { this.landmarker?.close?.(); } catch { /* MediaPipe cleanup is best-effort. */ }
    this.landmarker = null;
    this.lastTimestamp = 0;
    this.lastVideoTime = -1;
    this.lastHands = [];
    this.lastSeenAt = 0;
    this.context?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.lastHandStates.clear();
  }

  get isRunning() {
    return this.running;
  }
}
