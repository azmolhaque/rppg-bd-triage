# Changelog

All notable changes to **ShastoScan BD** (`rppg-bd-triage`) are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-30

### Added
- **Standalone & PWA Web Prototypes:**
  - Zero-CDN, offline-first Progressive Web App entry point (`index.html`, `styles.css`, `app.js`, `dsp.js`, `manifest.json`, `sw.js`, `icon.svg`).
  - Single-file standalone demo copy (`rppg_bd_triage.html`) with built-in light/dark CSS fallback tokens.
- **On-Device Edge rPPG DSP Engine (`dsp.js`):**
  - Timestamp-aware uniform resampling for variable frame-rate mobile cameras.
  - Classical physics-based extraction methods: `POS`, weight-normalized `CHROM`, and `GREEN` baseline.
  - Adaptive `FUSION` mode combining `POS` and `CHROM` via SNR-weighted consensus with disagreement downgrading.
  - Harmonic-doubling guard in FFT peak estimation (`0.70–3.00 Hz` cardiac band).
  - Differential RIIV respiration extraction (`0.13–0.60 Hz`, gated at `>= 9s`).
  - Strictly gated experimental HRV trend estimation (`RMSSD` / `SDNN`, gated at `>= 12s`, `>= 24 fps`, `high` SQI, `>= 8` clean IBIs).
  - Multi-factor Signal Quality Index (`SQI 0–100`) monitoring SNR, luminance, motion, FPS jitter, inclusive YCbCr skin-pixel presence (`no_face` gate), and aliased 50/100 Hz mains LED flicker.
  - Realistic synthetic RGB simulator for testing `Daylight`, `Post-Walk`, `Head Motion`, and `50Hz Flicker` across skin-tone presets (`fair`, `medium`, `deep`).
  - SQI-weighted MAD-robust scan aggregation across 30s/45s timed check-ins.
- **Clinical Pre-Consult Workflow & Localization:**
  - Full bilingual **English / বাংলা** UI with optional Web Speech voice prompts (`bn-BD` / `en-US`).
  - Transparent rule-based symptom-aware triage (`ROUTINE`, `FOLLOW_UP`, `URGENT`, `RETRY`).
  - Privacy-first RAM-only video processing with zero raw video storage or cloud upload.
  - Offline `localStorage` triage queue with filters, row deletion, RFC-4180 CSV export, and JSON packet preview.
  - HL7 FHIR R4 `Bundle` export using LOINC codes (`8867-4`, `9279-1`, `80404-7`).
  - Built-in Phase 2 validation analytics (MAE, RMSE, Bias, 95% Bland-Altman Limits of Agreement plot, `±5 BPM %`) with a labeled demo validation loader.
- **Verification & Analysis Tooling:**
  - Automated Node.js unit test suite (`test_dsp.js`) covering 11 DSP, safety-gate, triage, and FHIR test cases on synthetic data.
  - Zero-dependency Python validation report generator (`validate.py`) emitting Markdown metrics, subgroup breakdowns, and standalone Bland-Altman SVG plots.

### Notes
- This release is an **experimental research/portfolio prototype**. All verification metrics included in tests use synthetic signals; no real-patient clinical accuracy claims or regulatory clearances are made.
