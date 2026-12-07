/**
 * High-performance 60 FPS Thanos Disintegration & Particle Engine.
 *
 * Uses pre-allocated TypedArrays (zero GC during animation) to render up to
 * 20,000 ash/ember particles sampled directly from the user's segmented silhouette,
 * while revealing the clean background plate underneath.
 */

const MAX_PARTICLES = 20000;

export class ParticleEngine {
  constructor() {
    this.state = "LIVE"; // LIVE | DISINTEGRATING | DUSTED | REFORMING
    this.progress = 0;
    this.reformProgress = 0;
    this.stateEnteredAt = 0;
    this.snapOrigin = { x: 0.65, y: 0.55 };
    this.shockwaveAge = 999;

    // Pre-allocated particle pool
    this.count = 0;
    this.px = new Float32Array(MAX_PARTICLES);
    this.py = new Float32Array(MAX_PARTICLES);
    this.vx = new Float32Array(MAX_PARTICLES);
    this.vy = new Float32Array(MAX_PARTICLES);
    this.life = new Float32Array(MAX_PARTICLES);
    this.maxLife = new Float32Array(MAX_PARTICLES);
    this.size = new Float32Array(MAX_PARTICLES);
    this.seed = new Float32Array(MAX_PARTICLES);
    this.pr = new Uint8ClampedArray(MAX_PARTICLES);
    this.pg = new Uint8ClampedArray(MAX_PARTICLES);
    this.pb = new Uint8ClampedArray(MAX_PARTICLES);

    // Reusable output ImageData buffer
    this.outImageData = null;
    this.noiseGrid = null;
    this.noiseW = 0;
    this.noiseH = 0;

    this.autoReform = true;
    this.autoReformDelayMs = 4500;
    this.disintegrationDurationSec = 2.7;
  }

  ensureBuffers(width, height) {
    if (!this.outImageData || this.outImageData.width !== width || this.outImageData.height !== height) {
      this.outImageData = new ImageData(width, height);
    }
    // Precompute smooth-ish block noise grid at 1/4 resolution for organic crumble edge
    const nw = Math.ceil(width / 4);
    const nh = Math.ceil(height / 4);
    if (!this.noiseGrid || this.noiseW !== nw || this.noiseH !== nh) {
      this.noiseW = nw;
      this.noiseH = nh;
      this.noiseGrid = new Float32Array(nw * nh);
      for (let y = 0; y < nh; y++) {
        for (let x = 0; x < nw; x++) {
          // Multi-octave pseudo-noise
          const n1 = Math.sin(x * 0.17 + y * 0.11) * Math.cos(y * 0.19 - x * 0.08);
          const n2 = Math.sin(x * 0.43 - y * 0.37) * 0.5;
          const n3 = (Math.random() - 0.5) * 0.9;
          this.noiseGrid[y * nw + x] = (n1 * 0.5 + n2 * 0.3 + n3 * 0.4) * 0.14;
        }
      }
    }
  }

  triggerSnap(origin = null, now = performance.now()) {
    if (this.state === "DISINTEGRATING") return;
    this.state = "DISINTEGRATING";
    this.progress = 0;
    this.stateEnteredAt = now;
    this.shockwaveAge = 0;
    if (origin && Number.isFinite(origin.x) && Number.isFinite(origin.y)) {
      this.snapOrigin = {
        x: Math.min(0.95, Math.max(0.05, origin.x)),
        y: Math.min(0.95, Math.max(0.05, origin.y)),
      };
    } else {
      this.snapOrigin = { x: 0.62, y: 0.52 };
    }
  }

  triggerReform(now = performance.now()) {
    if (this.state === "LIVE") return;
    this.state = "REFORMING";
    this.reformProgress = 0;
    this.stateEnteredAt = now;
  }

  resetLive() {
    this.state = "LIVE";
    this.progress = 0;
    this.reformProgress = 0;
    this.count = 0;
    this.shockwaveAge = 999;
  }

  spawnParticle(x, y, r, g, b, isEmber = false) {
    if (this.count >= MAX_PARTICLES) return;
    const i = this.count++;
    this.px[i] = x;
    this.py[i] = y;

    // Drift up and right like Infinity War dust
    const speedBoost = 0.6 + Math.random() * 1.1;
    this.vx[i] = (55 + Math.random() * 115) * speedBoost;
    this.vy[i] = (-35 - Math.random() * 95) * speedBoost;

    const maxL = 0.9 + Math.random() * 1.6;
    this.life[i] = maxL;
    this.maxLife[i] = maxL;
    this.size[i] = isEmber ? 1.8 + Math.random() * 2.2 : 1.5 + Math.random() * 2.8;
    this.seed[i] = Math.random() * Math.PI * 2;

    if (isEmber) {
      this.pr[i] = 255;
      this.pg[i] = 155 + ((Math.random() * 65) | 0);
      this.pb[i] = 45;
    } else {
      // Desaturate slightly toward warm ash
      const lum = (r * 0.3 + g * 0.59 + b * 0.11) | 0;
      this.pr[i] = Math.min(255, ((r * 0.55 + lum * 0.45) + 12) | 0);
      this.pg[i] = Math.min(255, ((g * 0.55 + lum * 0.45) + 4) | 0);
      this.pb[i] = Math.max(0, ((b * 0.5 + lum * 0.5) - 6) | 0);
    }
  }

  updateParticles(dt, nowSec) {
    let i = 0;
    while (i < this.count) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        // Swap-remove with last active particle
        const last = --this.count;
        if (i < last) {
          this.px[i] = this.px[last];
          this.py[i] = this.py[last];
          this.vx[i] = this.vx[last];
          this.vy[i] = this.vy[last];
          this.life[i] = this.life[last];
          this.maxLife[i] = this.maxLife[last];
          this.size[i] = this.size[last];
          this.seed[i] = this.seed[last];
          this.pr[i] = this.pr[last];
          this.pg[i] = this.pg[last];
          this.pb[i] = this.pb[last];
        }
        continue;
      }

      const x = this.px[i];
      const y = this.py[i];
      const s = this.seed[i];

      // Curl-like wind turbulence
      const turbX = Math.sin(y * 0.022 + nowSec * 3.1 + s) * 42;
      const turbY = Math.cos(x * 0.018 + nowSec * 2.6 + s) * 34 - 18;

      this.vx[i] += turbX * dt;
      this.vy[i] += turbY * dt;
      this.px[i] = x + this.vx[i] * dt;
      this.py[i] = y + this.vy[i] * dt;
      i++;
    }
  }

  /**
   * Composites the current frame onto `ctx` (at width x height),
   * applying the disintegration mask + particles when active.
   */
  render(ctx, frameData, dt, now) {
    const { frameImage, maskData, maskWidth, maskHeight, bgPixels, width, height } = frameData;
    this.ensureBuffers(width, height);

    this.shockwaveAge += dt;
    const nowSec = now * 0.001;

    // Advance state machine
    if (this.state === "DISINTEGRATING") {
      this.progress += dt / this.disintegrationDurationSec;
      if (this.progress >= 1.15) {
        this.progress = 1.15;
        this.state = "DUSTED";
        this.stateEnteredAt = now;
      }
    } else if (this.state === "DUSTED") {
      if (this.autoReform && now - this.stateEnteredAt >= this.autoReformDelayMs) {
        this.triggerReform(now);
      }
    } else if (this.state === "REFORMING") {
      this.reformProgress += dt / 1.35;
      if (this.reformProgress >= 1) {
        this.state = "LIVE";
        this.progress = 0;
        this.reformProgress = 0;
      }
    }

    // 1. Draw base video / composited background-person layer
    if (this.state === "LIVE") {
      ctx.putImageData(frameImage, 0, 0);
    } else if (this.state === "DUSTED") {
      this.outImageData.data.set(bgPixels);
      ctx.putImageData(this.outImageData, 0, 0);
    } else {
      // DISINTEGRATING or REFORMING: pixel-level mask + crumble edge
      const src = frameImage.data;
      const dst = this.outImageData.data;
      const bg = bgPixels;
      const nw = this.noiseW;
      const nh = this.noiseH;
      const noise = this.noiseGrid;

      const hasMask = Boolean(maskData && maskWidth > 0 && maskHeight > 0);
      const sx = hasMask ? maskWidth / width : 0;
      const sy = hasMask ? maskHeight / height : 0;

      const ox = this.snapOrigin.x;
      const oy = this.snapOrigin.y;
      const prog = this.state === "REFORMING" ? 1 - this.reformProgress : this.progress;
      const edgeBand = 0.075;
      const spawnStride = 3; // Spawn particles on a sparse grid for speed & crisp look

      for (let y = 0; y < height; y++) {
        const rowOffset = y * width;
        const ny = (y >> 2) < nh ? y >> 2 : nh - 1;
        const nRow = ny * nw;
        const my = hasMask ? Math.min(maskHeight - 1, (y * sy) | 0) : 0;
        const mRow = my * maskWidth;
        const normY = y / height;

        for (let x = 0; x < width; x++) {
          const idx = (rowOffset + x) * 4;
          const personConf = hasMask ? maskData[mRow + Math.min(maskWidth - 1, (x * sx) | 0)] : 1.0;

          // Pure background pixel
          if (personConf < 0.35) {
            dst[idx] = src[idx];
            dst[idx + 1] = src[idx + 1];
            dst[idx + 2] = src[idx + 2];
            dst[idx + 3] = 255;
            continue;
          }

          // Compute organic disintegration threshold for this pixel:
          // Sweeps from top-right & snapOrigin outward
          const normX = x / width;
          const distFromHand = Math.hypot(normX - ox, normY - oy) * 0.55;
          const sweep = (1 - normX) * 0.25 + normY * 0.25 + distFromHand;
          const nx = (x >> 2) < nw ? x >> 2 : nw - 1;
          const threshold = sweep * 0.92 + noise[nRow + nx];

          if (threshold < prog - edgeBand) {
            // Already disintegrated -> show clean background plate
            dst[idx] = bg[idx];
            dst[idx + 1] = bg[idx + 1];
            dst[idx + 2] = bg[idx + 2];
            dst[idx + 3] = 255;
          } else if (threshold < prog) {
            // Active crumbling edge!
            const blend = (prog - threshold) / edgeBand; // 0..1
            if (
              this.state === "DISINTEGRATING" &&
              x % spawnStride === 0 &&
              y % spawnStride === 0 &&
              Math.random() < 0.42
            ) {
              const isEmber = Math.random() < 0.16;
              this.spawnParticle(
                x + (Math.random() - 0.5) * 3,
                y + (Math.random() - 0.5) * 3,
                src[idx],
                src[idx + 1],
                src[idx + 2],
                isEmber
              );
            }

            // Ember/ash tint along the crumbling edge
            const ember = this.state === "REFORMING" ? 0 : Math.sin(blend * Math.PI) * 0.45;
            const r = Math.min(255, src[idx] + ember * 160);
            const g = Math.min(255, src[idx + 1] + ember * 70);
            const b = Math.max(0, src[idx + 2] - ember * 40);

            const inv = 1 - blend;
            dst[idx] = (r * inv + bg[idx] * blend) | 0;
            dst[idx + 1] = (g * inv + bg[idx + 1] * blend) | 0;
            dst[idx + 2] = (b * inv + bg[idx + 2] * blend) | 0;
            dst[idx + 3] = 255;
          } else {
            // Not yet reached by wave -> live person
            dst[idx] = src[idx];
            dst[idx + 1] = src[idx + 1];
            dst[idx + 2] = src[idx + 2];
            dst[idx + 3] = 255;
          }
        }
      }

      ctx.putImageData(this.outImageData, 0, 0);
    }

    // 2. Update & draw drifting ash/ember particles
    this.updateParticles(dt, nowSec);
    if (this.count > 0) {
      for (let i = 0; i < this.count; i++) {
        const alpha = Math.max(0, Math.min(1, this.life[i] / this.maxLife[i]));
        const sz = this.size[i] * (0.5 + 0.5 * alpha);
        ctx.fillStyle = `rgba(${this.pr[i]},${this.pg[i]},${this.pb[i]},${(alpha * 0.92).toFixed(2)})`;
        ctx.fillRect(this.px[i], this.py[i], sz, sz);
      }
    }

    // 3. Draw Infinity Gauntlet snap shockwave flash
    if (this.shockwaveAge < 0.55) {
      const t = this.shockwaveAge / 0.55;
      const sx = this.snapOrigin.x * width;
      const sy = this.snapOrigin.y * height;
      const radius = 16 + t * Math.max(width, height) * 0.42;
      const alpha = (1 - t) * 0.75;

      ctx.save();
      const grad = ctx.createRadialGradient(sx, sy, radius * 0.65, sx, sy, radius);
      grad.addColorStop(0, "rgba(255, 210, 90, 0)");
      grad.addColorStop(0.75, `rgba(255, 175, 55, ${(alpha * 0.55).toFixed(3)})`);
      grad.addColorStop(1, "rgba(255, 130, 30, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.fill();

      // Brief core flash
      if (t < 0.25) {
        const coreAlpha = (1 - t / 0.25) * 0.85;
        ctx.fillStyle = `rgba(255, 245, 200, ${coreAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, 22 * (1 - t), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}
