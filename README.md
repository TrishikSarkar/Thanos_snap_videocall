# Thanos Snap Cam 🫰✨

A real-time webcam & live video-call filter that tracks your hand movements, detects a **Thanos finger snap**, and disintegrates **only you** into drifting ash and ember particles while leaving your room background intact.

![Thanos Snap Cam Preview](./assets/preview.png)

---

## Features

- **Biomechanical Finger-Snap Detection** (`src/snapDetector.js`)
  - Tracks 21 MediaPipe hand landmarks per hand using a state machine:
    `IDLE` → `COCKED` (thumb tip & middle finger tip pinched) → `SNAPPED` (rapid separation impulse).
  - Optional **Mic Boost** (Web Audio API high-frequency transient detector in the `1.8–6.5 kHz` band) for audio-visual snap fusion.
- **Real-Time Person Segmentation & Adaptive Background** (`src/visionPipeline.js`)
  - Powered by `@mediapipe/tasks-vision` (`HandLandmarker` + `ImageSegmenter` `selfie_segmenter`) running on GPU in the browser.
  - Continuously learns a clean background plate of your room when you're live (or snapshot manually with `B`), so only your silhouette vanishes.
- **60 FPS Particle Disintegration Engine** (`src/particleEngine.js`)
  - Pre-allocated `TypedArray` pool for up to **20,000** ash & ember particles sampled directly from your video pixels.
  - Golden Infinity Gauntlet shockwave radiating from your snapping hand, organic noise-edged crumble wave, turbulent curl wind field, and automatic or manual **Time Stone Reform**.
- **Zero-Dependency Local Server** (`server.mjs`)
  - Runs directly on Node.js with no `npm install` or build step required.

---

## Quick Start

### Prerequisites
- **Node.js** (v18+ recommended)
- **Google Chrome** or **Microsoft Edge** (for WebGL/GPU MediaPipe & `getUserMedia`)

### Run Locally

```bash
git clone https://github.com/TrishikSarkar/Thanos_snap_videocall.git
cd Thanos_snap_videocall
npm start
```

Open **http://localhost:5173** in Chrome and allow **Camera** access (and optionally **Microphone** if you enable **Mic Boost**).

---

## Use in Google Meet, Zoom, or Discord (OBS Virtual Camera)

Browsers cannot register as a system virtual camera directly, so you can route **Thanos Snap Cam** into any video call using **OBS Studio** (free):

1. **Open Thanos Snap Cam in its own Chrome window:**
   - Press `Cmd + N` (Mac) / `Ctrl + N` (Windows) and open `http://localhost:5173`.
   - Keep this window un-minimized so Chrome renders at full FPS.
   - Press **`H`** to enable **Clean Feed** (hides all HUD and buttons).
   - *(Optional)* Step out of frame for 1 second and press **`B`** to capture an ultra-clean background plate.

2. **Capture the window in OBS Studio:**
   - Under **Sources**, click **`+`** → **macOS Screen Capture** (or **Window Capture** on Windows).
   - Set **Method** to **Window Capture** and select **`[Google Chrome] Thanos Snap Cam`**.
   - Uncheck **Show cursor** and click **OK**.
   - *(Tip to crop Chrome's address bar)*: Select the source in OBS, press **`Cmd + E`** (`Transform → Edit Transform`), set **Crop → Top** to `90` (adjust as needed), close, then press **`Cmd + F`** (`Fit to screen`).

3. **Start OBS Virtual Camera:**
   - Click **Start Virtual Camera** in the bottom-right **Controls** panel of OBS.
   - *(macOS one-time setup)*: If prompted for the Camera System Extension, open **System Settings → General → Login Items & Extensions → Camera Extensions (`ⓘ`)**, toggle **OBS** ON, and restart OBS.

4. **Select it in your Video Call:**
   - In **Google Meet / Zoom / Discord**, open camera settings (e.g. the `^` arrow next to the Camera button in Meet) and choose **OBS Virtual Camera**.

---

## Controls & Keyboard Shortcuts

| Shortcut / Button | Action |
| :--- | :--- |
| **Snap fingers on camera** | Triggers the disintegration wave from your snapping hand |
| `Space` / **Snap Now** | Manual test snap |
| `R` / **Reform** | Reform back into frame (or toggle **Auto Reform** after 4.5s) |
| `B` / **Refresh BG** | Capture / refresh the clean room background plate |
| `D` / **Hand Debug** | Toggle hand skeleton, thumb-middle pinch meter, and sensitivity slider |
| `H` / **Clean Feed** | Hide all UI controls for OBS / video call capture |
| **Mic Boost** | Toggle microphone transient detection for audio-visual snap fusion |

---

## Project Structure

```text
Thanos_snap_videocall/
├── assets/
│   └── preview.png          # App preview screenshot
├── src/
│   ├── app.js               # Main loop, HUD, shortcuts, and UI wiring
│   ├── particleEngine.js    # 20k TypedArray particle pool & disintegration shader
│   ├── snapDetector.js      # 21-landmark snap state machine + Web Audio listener
│   └── visionPipeline.js    # MediaPipe HandLandmarker, ImageSegmenter & BG plate
├── index.html               # App shell & OBS setup dialog
├── styles.css               # Dark glassmorphic UI & Clean Feed mode
├── server.mjs               # Zero-dependency Node static server (port 5173)
└── package.json
```
