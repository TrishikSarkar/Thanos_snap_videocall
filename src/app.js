import { VisionPipeline } from "./visionPipeline.js";
import { SnapDetector } from "./snapDetector.js";
import { ParticleEngine } from "./particleEngine.js";

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const els = {
  video: document.getElementById("webcamVideo"),
  canvas: document.getElementById("stageCanvas"),
  loadingOverlay: document.getElementById("loadingOverlay"),
  statusText: document.getElementById("statusText"),
  startBtn: document.getElementById("startBtn"),
  stateDot: document.getElementById("stateDot"),
  stateLabel: document.getElementById("stateLabel"),
  fpsLabel: document.getElementById("fpsLabel"),
  cameraSelect: document.getElementById("cameraSelect"),
  guideBtn: document.getElementById("guideBtn"),
  guideDialog: document.getElementById("guideDialog"),
  closeGuideBtn: document.getElementById("closeGuideBtn"),
  debugPanel: document.getElementById("debugPanel"),
  dbgSnapState: document.getElementById("dbgSnapState"),
  dbgPinchBar: document.getElementById("dbgPinchBar"),
  sensitivitySlider: document.getElementById("sensitivitySlider"),
  snapBtn: document.getElementById("snapBtn"),
  reformBtn: document.getElementById("reformBtn"),
  bgBtn: document.getElementById("bgBtn"),
  debugBtn: document.getElementById("debugBtn"),
  micBtn: document.getElementById("micBtn"),
  autoReformBtn: document.getElementById("autoReformBtn"),
  cleanFeedBtn: document.getElementById("cleanFeedBtn"),
  cleanHint: document.getElementById("cleanHint"),
};

const ctx = els.canvas.getContext("2d", { alpha: false });
const vision = new VisionPipeline();
const snapDetector = new SnapDetector();
const particles = new ParticleEngine();

let showDebug = false;
let cleanFeed = false;
let lastFrameTime = performance.now();
let fpsFrames = 0;
let fpsLastTime = performance.now();

function drawHandDebug(hands, width, height, snapState) {
  if (!hands?.length) return;
  ctx.save();

  for (const lm of hands) {
    // Connections
    ctx.strokeStyle = snapState === "COCKED" ? "rgba(245, 185, 66, 0.85)" : "rgba(52, 211, 153, 0.7)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.moveTo(lm[a].x * width, lm[a].y * height);
      ctx.lineTo(lm[b].x * width, lm[b].y * height);
    }
    ctx.stroke();

    // Landmarks
    for (let i = 0; i < lm.length; i++) {
      const x = lm[i].x * width;
      const y = lm[i].y * height;
      const isSnapFinger = i === 4 || i === 12;
      ctx.fillStyle = isSnapFinger ? "#ff9f1c" : "#ffffff";
      ctx.beginPath();
      ctx.arc(x, y, isSnapFinger ? 5.5 : 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pinch line between thumb tip (4) and middle tip (12)
    ctx.strokeStyle = snapState === "COCKED" ? "#ff5400" : "rgba(255, 255, 255, 0.45)";
    ctx.lineWidth = snapState === "COCKED" ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(lm[4].x * width, lm[4].y * height);
    ctx.lineTo(lm[12].x * width, lm[12].y * height);
    ctx.stroke();
  }

  ctx.restore();
}

function updateHud(now) {
  fpsFrames++;
  if (now - fpsLastTime >= 500) {
    const fps = Math.round((fpsFrames * 1000) / (now - fpsLastTime));
    els.fpsLabel.textContent = `${fps} FPS`;
    fpsFrames = 0;
    fpsLastTime = now;
  }

  const dbg = snapDetector.lastDebug;
  const engState = particles.state;

  let label = "READY";
  let dotClass = "dot dot-idle";

  if (engState === "DISINTEGRATING") {
    label = "SNAPPED!";
    dotClass = "dot dot-snapped";
  } else if (engState === "DUSTED") {
    label = "DUSTED";
    dotClass = "dot dot-snapped";
  } else if (engState === "REFORMING") {
    label = "REFORMING";
    dotClass = "dot dot-idle";
  } else if (dbg.state === "COCKED") {
    label = "PINCHED — SNAP!";
    dotClass = "dot dot-cocked";
  }

  els.stateLabel.textContent = label;
  els.stateDot.className = dotClass;

  if (showDebug) {
    els.dbgSnapState.textContent = `${dbg.state} (${dbg.handCount} hand${dbg.handCount === 1 ? "" : "s"})`;
    // Closer pinch = fuller meter
    const closeness = Math.max(0, Math.min(1, 1 - (dbg.pinchDist - 0.15) / 0.85));
    els.dbgPinchBar.style.width = `${Math.round(closeness * 100)}%`;
  }
}

function loop(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
  lastFrameTime = now;

  const allowBgUpdate = particles.state === "LIVE";
  const frameData = vision.processFrame(now, allowBgUpdate);

  if (frameData) {
    if (els.canvas.width !== frameData.width || els.canvas.height !== frameData.height) {
      els.canvas.width = frameData.width;
      els.canvas.height = frameData.height;
    }

    // Only detect new snaps when LIVE (or allow re-snap if REFORMING)
    const snapResult = snapDetector.process(frameData.hands, now);
    if (snapResult.snapped && particles.state === "LIVE") {
      particles.triggerSnap(snapResult.origin, now);
    }

    particles.render(ctx, frameData, dt, now);

    if (showDebug && !cleanFeed) {
      drawHandDebug(frameData.hands, frameData.width, frameData.height, snapDetector.lastDebug.state);
    }
  }

  updateHud(now);
  requestAnimationFrame(loop);
}

async function populateCameras() {
  try {
    const cams = await vision.listCameras();
    els.cameraSelect.innerHTML = "";
    cams.forEach((cam, idx) => {
      const opt = document.createElement("option");
      opt.value = cam.deviceId;
      opt.textContent = cam.label || `Camera ${idx + 1}`;
      els.cameraSelect.appendChild(opt);
    });
  } catch {
    // Ignore if enumerateDevices is restricted
  }
}

async function bootstrap() {
  try {
    els.statusText.textContent = "Requesting camera access...";
    await vision.startCamera(els.video);
    await populateCameras();

    await vision.init((msg) => {
      els.statusText.textContent = msg;
    });

    els.loadingOverlay.hidden = true;
    lastFrameTime = performance.now();
    requestAnimationFrame(loop);
  } catch (err) {
    console.error(err);
    els.statusText.textContent =
      "Camera permission or model load failed. Click Enable Camera to retry.";
    els.startBtn.hidden = false;
  }
}

function toggleCleanFeed() {
  cleanFeed = !cleanFeed;
  document.body.classList.toggle("clean-feed", cleanFeed);
  els.cleanFeedBtn.classList.toggle("is-active", cleanFeed);
  if (cleanFeed) {
    els.cleanHint.hidden = false;
    // Re-trigger CSS animation
    els.cleanHint.style.animation = "none";
    void els.cleanHint.offsetWidth;
    els.cleanHint.style.animation = "";
  } else {
    els.cleanHint.hidden = true;
  }
}

function toggleDebug() {
  showDebug = !showDebug;
  els.debugPanel.hidden = !showDebug;
  els.debugBtn.classList.toggle("is-active", showDebug);
}

// UI Event Listeners
els.startBtn.addEventListener("click", () => {
  els.startBtn.hidden = true;
  bootstrap();
});

els.snapBtn.addEventListener("click", () => {
  particles.triggerSnap(null, performance.now());
});

els.reformBtn.addEventListener("click", () => {
  particles.triggerReform(performance.now());
});

els.bgBtn.addEventListener("click", () => {
  vision.captureCleanBackground();
});

els.debugBtn.addEventListener("click", toggleDebug);
els.cleanFeedBtn.addEventListener("click", toggleCleanFeed);

els.micBtn.addEventListener("click", async () => {
  if (snapDetector.audio.enabled) {
    snapDetector.audio.stop();
    els.micBtn.textContent = "Mic Boost: Off";
    els.micBtn.classList.remove("is-active");
  } else {
    const ok = await snapDetector.audio.start();
    if (ok) {
      els.micBtn.textContent = "Mic Boost: On";
      els.micBtn.classList.add("is-active");
    } else {
      els.micBtn.textContent = "Mic Denied";
    }
  }
});

els.autoReformBtn.addEventListener("click", () => {
  particles.autoReform = !particles.autoReform;
  els.autoReformBtn.textContent = `Auto Reform: ${particles.autoReform ? "On" : "Off"}`;
  els.autoReformBtn.classList.toggle("is-active", particles.autoReform);
});

els.sensitivitySlider.addEventListener("input", (e) => {
  snapDetector.sensitivity = Number(e.target.value);
});

els.cameraSelect.addEventListener("change", async (e) => {
  if (e.target.value) {
    await vision.startCamera(els.video, e.target.value);
  }
});

els.guideBtn.addEventListener("click", () => {
  els.guideDialog.showModal();
});

els.closeGuideBtn.addEventListener("click", () => {
  els.guideDialog.close();
});

els.guideDialog.addEventListener("click", (e) => {
  if (e.target === els.guideDialog) {
    els.guideDialog.close();
  }
});

window.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  if (e.code === "Space") {
    e.preventDefault();
    particles.triggerSnap(null, performance.now());
  } else if (e.key === "r" || e.key === "R") {
    particles.triggerReform(performance.now());
  } else if (e.key === "b" || e.key === "B") {
    vision.captureCleanBackground();
  } else if (e.key === "d" || e.key === "D") {
    toggleDebug();
  } else if (e.key === "h" || e.key === "H") {
    toggleCleanFeed();
  }
});

bootstrap();
