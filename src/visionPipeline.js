/**
 * MediaPipe Vision Pipeline:
 *  - Webcam capture (getUserMedia)
 *  - HandLandmarker (21-point 3D hand tracking for snap detection)
 *  - ImageSegmenter (Selfie Segmentation confidence mask for person-only disintegration)
 *  - Adaptive clean background plate maintenance
 */

const MEDIAPIPE_VERSION = "0.10.18";
const VISION_CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}`;

export class VisionPipeline {
  constructor() {
    this.handLandmarker = null;
    this.imageSegmenter = null;
    this.video = null;
    this.stream = null;
    this.ready = false;

    this.workCanvas = document.createElement("canvas");
    this.workCtx = this.workCanvas.getContext("2d", { willReadFrequently: true });

    this.bgCanvas = document.createElement("canvas");
    this.bgCtx = this.bgCanvas.getContext("2d", { willReadFrequently: true });
    this.bgPixels = null;
    this.hasBackgroundPlate = false;

    this.width = 960;
    this.height = 540;
    this.mirrored = true;
    this.lastVideoTime = -1;
  }

  async init(onStatus) {
    onStatus?.("Loading MediaPipe AI models...");

    const visionModule = await import(`${VISION_CDN}/+esm`);
    const { FilesetResolver, HandLandmarker, ImageSegmenter } = visionModule;

    const fileset = await FilesetResolver.forVisionTasks(`${VISION_CDN}/wasm`);

    onStatus?.("Initializing Hand Tracker...");
    this.handLandmarker = await HandLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath:
          "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
        delegate: "GPU",
      },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    });

    onStatus?.("Initializing Person Segmentation...");
    this.imageSegmenter = await ImageSegmenter.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath:
          "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite",
        delegate: "GPU",
      },
      runningMode: "VIDEO",
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    });

    this.ready = true;
  }

  async startCamera(videoEl, deviceId = null) {
    this.video = videoEl;
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
    }

    const constraints = {
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: "user" }),
      },
      audio: false,
    };

    this.stream = await navigator.mediaDevices.getUserMedia(constraints);
    this.video.srcObject = this.stream;
    await new Promise((resolve) => {
      this.video.onloadedmetadata = () => resolve();
    });
    await this.video.play();

    const vw = this.video.videoWidth || 1280;
    const vh = this.video.videoHeight || 720;
    // Keep internal processing crisp and fast (max 960px wide)
    const scale = Math.min(1, 960 / vw);
    this.width = Math.round(vw * scale);
    this.height = Math.round(vh * scale);

    this.workCanvas.width = this.width;
    this.workCanvas.height = this.height;
    this.bgCanvas.width = this.width;
    this.bgCanvas.height = this.height;
    this.bgPixels = null;
    this.hasBackgroundPlate = false;

    return { width: this.width, height: this.height };
  }

  async listCameras() {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === "videoinput");
  }

  /**
   * Draws current video frame into workCanvas (respecting mirror mode)
   * and returns the raw RGBA ImageData.
   */
  grabFrame() {
    const { workCtx, video, width, height, mirrored } = this;
    workCtx.save();
    if (mirrored) {
      workCtx.translate(width, 0);
      workCtx.scale(-1, 1);
    }
    workCtx.drawImage(video, 0, 0, width, height);
    workCtx.restore();
    return workCtx.getImageData(0, 0, width, height);
  }

  /**
   * Captures the current frame as the clean background plate.
   */
  captureCleanBackground() {
    if (!this.video || this.video.readyState < 2) return;
    const frame = this.grabFrame();
    this.bgPixels = new Uint8ClampedArray(frame.data);
    this.bgCtx.putImageData(frame, 0, 0);
    this.hasBackgroundPlate = true;
  }

  /**
   * Runs HandLandmarker + ImageSegmenter on the current frame.
   * Also adaptively updates background pixels where person confidence is very low
   * when `allowBgUpdate` is true.
   */
  processFrame(now, allowBgUpdate = true) {
    if (!this.ready || !this.video || this.video.readyState < 2) return null;

    const videoTime = this.video.currentTime;
    const frameImage = this.grabFrame();

    // Initialize background plate on first frame so there's always a fallback
    if (!this.bgPixels) {
      this.bgPixels = new Uint8ClampedArray(frameImage.data);
      this.bgCtx.putImageData(frameImage, 0, 0);
      this.hasBackgroundPlate = true;
    }

    // Run MediaPipe only when video frame actually advanced
    let handResult = null;
    let maskData = null;
    let maskWidth = 0;
    let maskHeight = 0;

    if (videoTime !== this.lastVideoTime) {
      this.lastVideoTime = videoTime;
      handResult = this.handLandmarker.detectForVideo(this.workCanvas, now);

      const segResult = this.imageSegmenter.segmentForVideo(this.workCanvas, now);
      if (segResult?.confidenceMasks?.length) {
        const mask = segResult.confidenceMasks[0];
        maskWidth = mask.width;
        maskHeight = mask.height;
        // Copy out float32 mask before closing
        maskData = new Float32Array(mask.getAsFloat32Array());
        segResult.close();
      }
    }

    // Adaptively learn clean background pixels when user is visible & not snapped
    if (allowBgUpdate && maskData) {
      const src = frameImage.data;
      const bg = this.bgPixels;
      const w = this.width;
      const h = this.height;
      const sx = maskWidth / w;
      const sy = maskHeight / h;

      // Sample stride=2 for speed (~120k pixels instead of 500k)
      for (let y = 0; y < h; y += 2) {
        const my = Math.min(maskHeight - 1, (y * sy) | 0);
        const mRow = my * maskWidth;
        const pRow = y * w;
        for (let x = 0; x < w; x += 2) {
          const mx = Math.min(maskWidth - 1, (x * sx) | 0);
          const conf = maskData[mRow + mx];
          if (conf < 0.14) {
            const idx = (pRow + x) * 4;
            // Fast EMA blend toward current background
            bg[idx] = (bg[idx] * 0.85 + src[idx] * 0.15) | 0;
            bg[idx + 1] = (bg[idx + 1] * 0.85 + src[idx + 1] * 0.15) | 0;
            bg[idx + 2] = (bg[idx + 2] * 0.85 + src[idx + 2] * 0.15) | 0;
            bg[idx + 3] = 255;

            // Fill 2x2 block neighbor for clean plate
            if (x + 1 < w) {
              const idxR = idx + 4;
              bg[idxR] = bg[idx];
              bg[idxR + 1] = bg[idx + 1];
              bg[idxR + 2] = bg[idx + 2];
              bg[idxR + 3] = 255;
            }
            if (y + 1 < h) {
              const idxD = idx + w * 4;
              bg[idxD] = bg[idx];
              bg[idxD + 1] = bg[idx + 1];
              bg[idxD + 2] = bg[idx + 2];
              bg[idxD + 3] = 255;
            }
          }
        }
      }
    }

    return {
      frameImage,
      hands: handResult?.landmarks || [],
      handedness: handResult?.handednesses || [],
      maskData,
      maskWidth,
      maskHeight,
      bgPixels: this.bgPixels,
      width: this.width,
      height: this.height,
    };
  }
}
