# Creative Tech Lab — Architecture & Game Context Documentation

This repository contains modular interactive camera-driven games and spatial computing tools running completely client-side in the browser at 60 FPS.

---

## 🏓 1. Module: Ping Pong (AR Hand Keep-Up)
**Route / File:** `/#/pingpong` • [`index.html`](file:///c:/Users/basit/Dropbox/My%20PC%20(LAPTOP-L7PDQOB1)/Downloads/Code/pingpong/index.html) • [`sketch.js`](file:///c:/Users/basit/Dropbox/My%20PC%20(LAPTOP-L7PDQOB1)/Downloads/Code/pingpong/sketch.js)

### How AI Detects the Hands:
- **Model / Tool:** **Google MediaPipe Hands** (`@mediapipe/hands` v0.4 via WebAssembly SIMD & WebGL).
- **Landmark Mesh:** Tracks 21 3D joints per hand across palm, knuckles, and all 5 fingertips.
- **Hitbox Math:** Euclidean distance calculation $\sqrt{(x_1 - x_2)^2 + (y_1 - y_2)^2} < r_{\text{ball}} + r_{\text{node}}$ checked on all 21 keypoints.
- **Two-Hand Smash:** Detects proximity between both hands ($|y_1 - y_2| < 80\text{px} \land |x_1 - x_2| < 200\text{px}$) for $+135\%$ velocity boost.
- **Audio:** Web Audio API synthesizer with harmonic chord progressions on 5-hit streaks.

---

## 🖊️ 2. Module: Smart Wall Neon Marker & Giant Pen Tracker
**Route / File:** [`neon-marker.html`](file:///c:/Users/basit/Dropbox/My%20PC%20(LAPTOP-L7PDQOB1)/Downloads/Code/pingpong/neon-marker.html) • [`neon-marker.js`](file:///c:/Users/basit/Dropbox/My%20PC%20(LAPTOP-L7PDQOB1)/Downloads/Code/pingpong/neon-marker.js) • [`camera-stream.html`](file:///c:/Users/basit/Dropbox/My%20PC%20(LAPTOP-L7PDQOB1)/Downloads/Code/pingpong/camera-stream.html)

### How the Model / Vision Pipeline Detects the 17cm Giant Pen:

```
[ Physical 17cm Pen (Baby Blue Cap / Tip) ]
                       │ (Webcam / USB-C Phone Stream)
                       ▼
       [ 1. Color Segmentation & Centroid Finder ]
          - RGB Euclidean & HSV Distance Matching
          - Locates Tip (X, Y) Centroid & Pixel Mass Area
                       │
                       ▼
       [ 2. Hover vs. Touch Proximity Detection ]
          - Hovering (Low Mass/Dispersed): Renders glowing laser guide cursor
          - Touching (High Mass / Contact): Emits neon crayon drawing stroke
                       │
                       ▼
       [ 3. 4-Point Homography Warp Matrix (H) ]
          - Maps Camera Angle -> TV/Projector Screen Space
                       │
                       ▼
       [ 4. Glowing Neon Crayon Drawing Canvas ]
```

### Open Source Tools & Repositories for Giant Pen / Stylus Tracking:

1. **OpenCV.js / WebGL Color & Contour Segmentation** *(Current lightweight & zero-latency implementation)*:
   - Tracks the distinctive **Baby Blue (or wrapped neon cap)** color of the 17cm Hauser container pen.
   - Extracts bounding circle centroid $(x, y)$ and contour area at 60 FPS directly in the browser with 0ms neural inference lag.

2. **MediaPipe Objectron / 3D Bounding Box**:
   - Google's open-source 3D object detection pipeline for cylindrical everyday objects (pens, bottles, cups) estimating 6-DOF orientation in space.

3. **YOLOv8-Nano / YOLOv11 Web (ONNX.js / TensorFlow.js)**:
   - High-speed neural object detection model trained to detect bounding boxes of pens/markers in hand.

4. **WebRTC Local Video Ingestion**:
   - Connects Phone Camera via native USB-C webcam mode or wireless local WebRTC stream ([`camera-stream.html`](file:///c:/Users/basit/Dropbox/My%20PC%20(LAPTOP-L7PDQOB1)/Downloads/Code/pingpong/camera-stream.html)).

### Screen Perspective Calibration:
- **Homography Matrix ($H$)**: Solves an $8 \times 8$ Direct Linear Transform (DLT) matrix from 4 tapped screen corners:
  $$u = \frac{h_{00}x + h_{01}y + h_{02}}{h_{20}x + h_{21}y + 1}, \quad v = \frac{h_{10}x + h_{11}y + h_{12}}{h_{20}x + h_{21}y + 1}$$
- Allows the camera to be positioned at any angle (beside the TV or on a tripod) while strokes align with sub-pixel precision.

---

## 📁 Repository Structure & Routing

```
pingpong/
├── index.html            # Main Lab Hub & AR Ping Pong Game (/#/home, /#/pingpong)
├── sketch.js             # Ping Pong Engine (MediaPipe Hands + Web Audio)
├── neon-marker.html      # Smart Wall Neon Marker Studio
├── neon-marker.js        # Color Segmentation, Homography DLT Math, & Neon Engine
├── camera-stream.html    # Mobile Camera Streamer
├── favicon.svg           # Project SVG Favicon
├── vercel.json           # Vercel Deployment Configuration
└── context.md            # Modular Architecture & Game Context
```
