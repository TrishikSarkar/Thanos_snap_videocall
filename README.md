# Thanos Snap Cam

Real-time webcam filter that tracks your hand movements, detects a **Thanos finger snap** (using MediaPipe Hand Landmarker + optional microphone snap transient detection), and disintegrates **you** (via real-time person segmentation) into drifting ash/dust particles while keeping your room background intact.

## Quick Start

```bash
npm start
```

Then open **http://localhost:5173** in Chrome/Edge and allow **Camera** (and optionally **Microphone** for audio-boosted snap detection).

## How to Use in a Live Video Call (Zoom / Google Meet / Discord)

1. Open **http://localhost:5173** in Chrome and click **Clean Feed (`H`)** to hide all buttons and overlays.
2. Open **OBS Studio** and add a **Browser Source** (pointing to `http://localhost:5173`) or **Window Capture** (capturing the Chrome tab/window).
3. Click **Start Virtual Camera** in OBS.
4. In **Zoom / Google Meet / Discord / Teams**, select **OBS Virtual Camera** as your camera!

## Controls & Shortcuts

- **Snap your fingers** on camera -> Triggers the disintegration wave from your hand!
- **`Space`** -> Manual Test Snap
- **`R`** -> Reform / Reset (Time Stone reverse)
- **`H`** -> Toggle Clean Feed (hide UI for video calls)
- **`D`** -> Toggle Hand Skeleton & Snap Meter debug overlay
- **`B`** -> Capture / Refresh clean background plate
