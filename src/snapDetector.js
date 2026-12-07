/**
 * Biomechanical + Audio-Visual Finger Snap Detector.
 *
 * Tracks MediaPipe's 21 hand landmarks per hand using a state machine:
 *   IDLE -> COCKED (thumb tip & middle tip pinched) -> SNAPPED (rapid impulse release)
 * Optionally fuses high-frequency microphone transients for near-zero false positives.
 */

const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_MCP = 5;
const MIDDLE_MCP = 9;
const MIDDLE_TIP = 12;

function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export class AudioSnapListener {
  constructor() {
    this.ctx = null;
    this.analyser = null;
    this.freqData = null;
    this.stream = null;
    this.enabled = false;
    this.rollingEnergy = 0.01;
    this.lastSpikeAt = -Infinity;
    this.lastLevel = 0;
  }

  async start() {
    if (this.enabled) return true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      this.ctx = new AudioContext();
      const source = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.15;
      source.connect(this.analyser);
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.enabled = true;
      return true;
    } catch {
      this.enabled = false;
      return false;
    }
  }

  stop() {
    this.enabled = false;
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.analyser = null;
  }

  /**
   * Samples current audio spectrum and returns true if a crisp snap transient
   * was detected within the last `windowMs` milliseconds.
   */
  sample(now, windowMs = 180) {
    if (!this.enabled || !this.analyser || !this.ctx) return false;

    this.analyser.getByteFrequencyData(this.freqData);
    const nyquist = this.ctx.sampleRate / 2;
    const binHz = nyquist / this.freqData.length;
    const lowBin = Math.max(1, Math.floor(1800 / binHz));
    const highBin = Math.min(this.freqData.length - 1, Math.ceil(6500 / binHz));

    let sum = 0;
    let peak = 0;
    for (let i = lowBin; i <= highBin; i++) {
      const v = this.freqData[i] / 255;
      sum += v;
      if (v > peak) peak = v;
    }
    const avg = sum / Math.max(1, highBin - lowBin + 1);
    this.lastLevel = peak;

    // Detect sharp transient above adaptive noise floor
    if (peak > 0.14 && avg > this.rollingEnergy * 2.8) {
      this.lastSpikeAt = now;
    }

    // Slow adaptive baseline
    this.rollingEnergy = this.rollingEnergy * 0.92 + avg * 0.08;
    return now - this.lastSpikeAt <= windowMs;
  }
}

class SingleHandSnapTracker {
  constructor() {
    this.state = "IDLE"; // IDLE | COCKED | COOLDOWN
    this.cockedAt = 0;
    this.lastPinchAt = 0;
    this.cooldownUntil = 0;
    this.minPinchDist = 1;
    this.prevPinchDist = 1;
    this.prevTime = 0;
    this.cockedMiddleToWrist = 1;
    this.lastMetrics = {
      pinchDist: 1,
      state: "IDLE",
      velocity: 0,
    };
  }

  update(landmarks, now, sensitivity = 1.0, audioTransient = false) {
    const wrist = landmarks[WRIST];
    const thumbTip = landmarks[THUMB_TIP];
    const indexMcp = landmarks[INDEX_MCP];
    const middleMcp = landmarks[MIDDLE_MCP];
    const middleTip = landmarks[MIDDLE_TIP];

    const handScale = Math.max(0.04, dist2D(wrist, middleMcp));
    const pinchDist = dist2D(thumbTip, middleTip) / handScale;
    const middleToWrist = dist2D(middleTip, wrist) / handScale;
    const middleToMcp = dist2D(middleTip, middleMcp) / handScale;
    const thumbToIndexMcp = dist2D(thumbTip, indexMcp) / handScale;

    const dt = Math.max(0.008, (now - (this.prevTime || now)) / 1000);
    const velocity = (pinchDist - this.prevPinchDist) / dt;
    this.prevPinchDist = pinchDist;
    this.prevTime = now;

    // Sensitivity scales thresholds (higher sensitivity = easier trigger)
    const pinchEnterThresh = 0.36 * (0.85 + 0.3 * sensitivity);
    const pinchStayThresh = 0.42 * (0.85 + 0.3 * sensitivity);
    const releaseDeltaThresh = 0.22 / (0.75 + 0.25 * sensitivity);
    const velocityThresh = 2.0 / (0.7 + 0.3 * sensitivity);

    let snapped = false;

    if (this.state === "COOLDOWN") {
      if (now >= this.cooldownUntil) {
        this.state = "IDLE";
      }
    } else if (this.state === "IDLE") {
      if (pinchDist < pinchEnterThresh) {
        this.state = "COCKED";
        this.cockedAt = now;
        this.lastPinchAt = now;
        this.minPinchDist = pinchDist;
        this.cockedMiddleToWrist = middleToWrist;
      }
    } else if (this.state === "COCKED") {
      if (pinchDist < pinchStayThresh) {
        this.lastPinchAt = now;
        if (pinchDist < this.minPinchDist) {
          this.minPinchDist = pinchDist;
          this.cockedMiddleToWrist = middleToWrist;
        }
      } else {
        const elapsedSincePinch = now - this.lastPinchAt;
        const pinchDelta = pinchDist - this.minPinchDist;
        const middleSnappedDown =
          middleToWrist < this.cockedMiddleToWrist - 0.12 || middleToMcp < 0.72;
        const thumbMovedOut = thumbToIndexMcp > 0.38;

        const fastVisualSnap =
          pinchDelta > releaseDeltaThresh &&
          pinchDist > 0.48 &&
          (velocity > velocityThresh || (middleSnappedDown && thumbMovedOut));

        const audioAssistedSnap =
          audioTransient && pinchDelta > releaseDeltaThresh * 0.65 && pinchDist > 0.42;

        if (elapsedSincePinch <= 300 && (fastVisualSnap || audioAssistedSnap)) {
          snapped = true;
          this.state = "COOLDOWN";
          this.cooldownUntil = now + 950;
        } else if (elapsedSincePinch > 360) {
          this.state = "IDLE";
        }
      }
    }

    this.lastMetrics = {
      pinchDist,
      state: this.state,
      velocity,
      handOrigin: {
        x: (thumbTip.x + middleTip.x) * 0.5,
        y: (thumbTip.y + middleTip.y) * 0.5,
      },
    };

    return snapped;
  }
}

export class SnapDetector {
  constructor() {
    this.trackers = [new SingleHandSnapTracker(), new SingleHandSnapTracker()];
    this.audio = new AudioSnapListener();
    this.sensitivity = 1.0;
    this.lastDebug = {
      state: "IDLE",
      pinchDist: 1,
      velocity: 0,
      audioLevel: 0,
      handCount: 0,
    };
  }

  /**
   * Evaluates all detected hands for the current frame.
   * Returns `{ snapped: boolean, origin: { x, y } | null, hands: [...] }`.
   */
  process(handLandmarksList, now) {
    const audioTransient = this.audio.sample(now);
    const hands = handLandmarksList || [];
    let snapped = false;
    let snapOrigin = null;
    let primaryDebug = {
      state: "IDLE",
      pinchDist: 1,
      velocity: 0,
    };

    for (let i = 0; i < Math.min(hands.length, 2); i++) {
      const tracker = this.trackers[i];
      const didSnap = tracker.update(hands[i], now, this.sensitivity, audioTransient);
      if (didSnap && !snapped) {
        snapped = true;
        snapOrigin = tracker.lastMetrics.handOrigin;
      }
      if (i === 0 || tracker.lastMetrics.state === "COCKED") {
        primaryDebug = tracker.lastMetrics;
      }
    }

    this.lastDebug = {
      ...primaryDebug,
      audioLevel: this.audio.lastLevel,
      audioEnabled: this.audio.enabled,
      handCount: hands.length,
    };

    return {
      snapped,
      origin: snapOrigin,
      hands,
    };
  }
}
