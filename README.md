# ShastoScan BD (স্বাস্থ্যস্ক্যান বিডি)

[![License: MIT](https://img.shields.io/badge/License-MIT-0d7377.svg)](LICENSE)
[![Prototype Status](https://img.shields.io/badge/Status-Research%20Prototype-b45309.svg)](#disclaimer)
[![Privacy](https://img.shields.io/badge/Processing-100%25%20On--Device-0e7c58.svg)](#architecture)

A privacy-first, offline-capable **remote photoplethysmography (rPPG) telemedicine pre-consult screening prototype** engineered for low-bandwidth workflows and everyday Android smartphones in Bangladesh.

> [!IMPORTANT]
> **Disclaimer:** ShastoScan BD is an **experimental software prototype and non-diagnostic screening aid**. It is **not** a certified or DGDA-approved medical device and has **not** undergone clinical validation on real patients. All automated tests in this repository use **synthetic signals only**. Do not use this software to diagnose, treat, or replace a qualified clinician or calibrated pulse oximeter.

---

## Why This Project Exists

Many remote telemedicine visits and community clinics in Bangladesh lack access to wearables or dedicated pulse oximeters, while standard smartphones are widely available. ShastoScan BD explores how **on-device, contactless camera signal processing** can collect structured, resting pre-consult vitals (**heart rate** and **respiration rate**) with explicit quality gating—while keeping raw video strictly in device RAM to protect privacy and avoid uploading heavy video over weak 3G/4G connections.

---

## Key Features

- **100% On-Device Edge Processing:** Raw camera frames are processed in memory and discarded immediately; zero images or video clips are uploaded or stored.
- **Physics-Based rPPG Pipeline (`dsp.js`):**
  - Timestamp-aware uniform resampling for variable frame-rate mobile cameras.
  - **`FUSION` (default):** Runs `POS` (Plane-Orthogonal-to-Skin) and weight-normalized `CHROM` simultaneously with SNR-weighted consensus and disagreement downgrading (`> 12 BPM` divergence).
  - **`GREEN` baseline:** Included in Signal Lab to visualize motion-artifact vulnerability compared to `POS`/`CHROM`.
  - Harmonic-doubling guard in FFT cardiac peak estimation (`0.70–3.00 Hz`).
  - Differential RIIV respiration extraction (`0.13–0.60 Hz`, gated at `≥ 9s`).
  - Experimental resting HRV trend (`RMSSD` / `SDNN`, strictly gated at `≥ 12s`, `≥ 24 fps`, `high` SQI, `≥ 8` clean IBIs).
- **Bangladesh-Specific Quality Gate (`SQI 0–100`):** Continuously evaluates SNR, luminance, head motion, FPS jitter, inclusive YCbCr skin-pixel presence (`no_face` rejection), and **50 Hz / 100 Hz indoor LED flicker aliasing**. Suppresses unreliable vitals instead of guessing.
- **Mirrored Cover-Crop ROI + Tracking:** Aspect-ratio-matched canvas sampling with optional native `FaceDetector` tracking (where supported, e.g., Android Chrome) and visual forehead/cheek ROI overlays.
- **Bilingual EN / বাংলা UX & Voice Guide:** Instant language switching across every tab, control, and prompt, plus optional Web Speech coaching (`bn-BD` / `en-US`).
- **Symptom-Aware Triage & FHIR R4 Export:** Auditable rule-based triage (`ROUTINE` · `FOLLOW_UP` · `URGENT` · `RETRY`) combining resting vitals with optional symptom chips, plus one-click **HL7 FHIR R4 Bundle** export using LOINC codes (`8867-4`, `9279-1`, `80404-7`).
- **Offline-First Telemedicine Queue:** Saves compact numeric-only JSON packets to `localStorage` with filters, row deletion, RFC-4180 CSV export, and a live Bland-Altman validation plot.
- **Built-In Multi-Scenario Simulator:** Test `Daylight`, `Post-Walk`, `Head Motion`, and `50Hz Flicker` across `fair`, `medium` (South Asian), and `deep` skin-tone presets without a webcam.

---

## Repository Structure

```text
rppg-bd-triage/
├── index.html            # Zero-CDN, offline-first PWA entry point (recommended)
├── styles.css            # Vanilla CSS design system (light/dark + reduced motion)
├── dsp.js                # Zero-dependency UMD rPPG DSP, fusion, HRV, triage & FHIR engine
├── app.js                # Camera ROI pipeline, live canvases, EN/বাংলা UI & offline queue
├── manifest.json         # PWA manifest for installability on Android Chrome
├── sw.js                 # Stale-while-revalidate offline service worker (v3)
├── icon.svg              # Vector app icon / favicon
├── rppg_bd_triage.html   # Single-file standalone demo copy (see note below)
├── test_dsp.js           # Node.js automated DSP & safety-gate test suite (synthetic data)
├── validate.py           # Zero-dependency Python CSV analyzer & SVG Bland-Altman plotter
├── CHANGELOG.md          # Release history (v0.1.0)
├── LICENSE               # MIT License
└── README.md             # Project documentation
```

> **Note on `rppg_bd_triage.html` vs `index.html`:**
> - Use **`index.html`** for offline-first deployment, rural Android testing, and GitHub Pages—it has **zero external CDN dependencies**.
> - **`rppg_bd_triage.html`** bundles the app into one standalone file with embedded light/dark fallback tokens; it references a remote Tailwind script (`https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js`) for utility layout classes when online.

---

## Local Preview & Usage

### 1. Run Locally
Browsers require **HTTPS** (or `http://localhost`) for `getUserMedia` camera access.

```bash
git clone https://github.com/azmolhaque/rppg-bd-triage.git
cd rppg-bd-triage
python3 -m http.server 8080
```

Open `http://localhost:8080` in Chrome. Without a camera, the app runs seamlessly in **Demo Sim** mode so you can explore the DSP pipeline, Signal Lab FFT spectrum, and Offline Queue immediately.

### 2. Run Automated Synthetic DSP Tests
```bash
node test_dsp.js
```

### 3. Generate a Validation Report from Exported CSV
Export `shastoscan_bd_validation.csv` from **Offline Queue → Export CSV**, then run:
```bash
python3 validate.py shastoscan_bd_validation.csv --out-md report.md --out-svg bland_altman.svg
```

---

## High-Level Architecture

```text
[Phone Camera / Simulator]
        │  (raw frames in RAM — never stored or uploaded)
        ▼
[Mirrored Cover-Crop ROI + YCbCr Skin Mask]  ──►  low skinRatio → RETRY (no_face)
        │  (timestamped R, G, B, luma, motion)
        ▼
[Uniform Resampling (30 Hz)]
        │
        ├──► POS  ──┐
        ├──► CHROM ─┼──► [Adaptive FUSION + Harmonic Guard] ──► HR (BPM) + HRV (gated)
        └──► GREEN ─┘    (SNR-weighted consensus / disagreement gate)
        │
        └──► [Differential RIIV Bandpass (0.13–0.60 Hz)] ──► RR (br/m, gated ≥9s)
        │
        ▼
[SQI Quality Gate + 50/100 Hz Flicker Check] ──► Confidence (High / Medium / Retry)
        │
        ▼
[Symptom-Aware Rule Triage] ──► [Offline JSON Queue / HL7 FHIR R4 Bundle]
```

---

## Scope & Honest Limitations

- **Supported targets (prototype):** Resting heart rate and respiration rate trends in steady, well-lit conditions. HRV (`RMSSD` / `SDNN`) is strictly experimental and gated.
- **Explicitly out of scope:** Cuffless blood pressure, SpO₂, and blood glucose estimation are **not** claimed or implemented.
- **Real-world challenges requiring field validation:** Budget Android auto-exposure/auto-white-balance drift, darker skin-tone SNR variation, humid/sweaty skin, 50 Hz mains LED flicker, and subject motion.

---

## Roadmap

- [ ] **Phase 2 Validation Study:** Obtain IRB/ERC ethics approval (aligned with BMRC guidance) and benchmark against a calibrated fingertip pulse oximeter across stratified Bangladeshi skin tones, ages, and indoor lighting conditions.
- [ ] **Native Android Camera2 Wrapper:** Hard-lock exposure, white balance, and frame timing on mid/low-tier Android devices while retaining on-device inference.
- [ ] **Robust Face Landmark Tracking:** Integrate optional offline MediaPipe Face Landmarker WASM/TFLite for improved multi-ROI weighting under mild head movement.
- [ ] **Clinical Integration & Governance:** Partner with a local telehealth platform for supervised human-in-the-loop pilots and evaluate applicable regulatory requirements (e.g., DGDA) prior to any clinical claims.

---

## License

Released under the [MIT License](LICENSE).
