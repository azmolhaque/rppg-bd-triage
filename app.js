/**
 * ShastoScan BD v1.1 — On-Device rPPG Telemedicine Pre-Consult Controller
 * ----------------------------------------------------------------------
 * Key fixes & enhancements:
 *   - Mirrored aspect-ratio-matched cover-crop sampling (fixes 16:9 ROI drift)
 *   - Optional native FaceDetector API tracking (EMA-smoothed) on Android Chrome
 *   - Inclusive YCbCr skin-ratio gate (`no_face` rejection)
 *   - SQI-weighted median scan aggregation across 30s/45s check-in window
 *   - Respiration readiness gating (`rrReady` >= 9s)
 *   - Full EN / বাংলা localization across every tab, option, table, and alert
 *   - Offline queue filtering, per-row delete, CSV escaping, clipboard fallback
 *   - Phase 2 Bland-Altman validation plot (MAE, RMSE, Bias, 95% LoA, ±5 BPM %)
 *   - Resize redraw & tab-visibility timing guard
 */
(function () {
  'use strict';

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  const I18N = {
    en: {
      title: 'ShastoScan BD',
      subtitle: 'On-device rPPG pre-consult screening · Bangladesh telemedicine',
      voiceOn: 'Voice: On',
      voiceOff: 'Voice: Off',
      consentBtn: 'I Understand',
      consentHtml: '<strong>100% On-Device &amp; Non-Diagnostic:</strong> Video frames stay in device RAM and are never uploaded or stored. Results are a pre-consult screening aid only — confirm abnormal readings with a clinician or pulse oximeter.',
      tabScan: 'Pre-Consult Scan',
      tabLab: 'Signal Lab (POS vs CHROM)',
      tabQueue: 'Offline Queue',
      srcSim: 'Demo Sim',
      srcCam: 'Live Camera',
      lblAlgo: 'Algorithm',
      algoFusion: 'FUSION (Auto: POS+CHROM)',
      algoPos: 'POS',
      algoChrom: 'CHROM',
      algoGreen: 'GREEN (Baseline)',
      btnStart: (s) => `Start ${s}s Check-In`,
      btnCancel: 'Stop Scan',
      btnReset: 'Reset',
      lblScenario: 'Test Scenario (Bangladesh Real-World)',
      scDaylight: 'Daylight', scPostwalk: 'Post-Walk', scMotion: 'Head Motion', scFlicker: '50Hz Flicker',
      toneFair: 'Tone: Fair', toneMed: 'Tone: Medium (South Asian)', toneDeep: 'Tone: Deep Brown',
      lblHr: 'Heart Rate', lblRr: 'Respiration', lblSqi: 'Signal Quality',
      lblBvp: 'Filtered Pulse Waveform (BVP · 0.7–3.0 Hz)',
      lblQSnr: 'SNR', lblQLight: 'Lighting', lblQMotion: 'Stability', lblQFlicker: 'Anti-Flicker',
      lblHrvTitle: 'HRV Trend (RMSSD / SDNN · gated ≥12s high-SQI)',
      hrvGated: 'Need ≥12s high-SQI',
      lblTriage: 'Pre-Consult Triage Card',
      lblPatientId: 'Patient Ref ID', lblAge: 'Age Group', lblRefOx: 'Oximeter BPM (Optional)',
      age1: 'Adult (18–39)', age2: 'Adult (40–59)', age3: 'Senior (60+)',
      symFever: 'Fever', symCough: 'Cough', symBreathless: 'Breathless', symDizziness: 'Dizziness', symExertion: 'Recent walk',
      triageLevels: { ROUTINE: 'Routine Range', FOLLOW_UP: 'Follow-Up Advised', URGENT: 'Urgent Referral', RETRY: 'Retry Needed' },
      triageReasons: {
        typical_range: 'Typical adult resting vitals',
        low_sqi: 'Signal quality too low to classify',
        breathless_with_vitals: 'Breathlessness with abnormal HR/RR',
        dizziness_with_hr: 'Dizziness with low/marked HR',
        hr_marked: 'Markedly abnormal HR',
        rr_marked: 'Markedly abnormal RR',
        post_exertion: 'Recent exertion noted — recheck at rest',
        hr_elevated: 'Resting HR outside 55–100 BPM',
        rr_elevated: 'RR outside 12–20 br/m',
        fever_tachycardia: 'Fever with elevated HR',
        breathless_reported: 'Breathlessness reported',
        dizziness_reported: 'Dizziness reported',
        cough_fast_rr: 'Cough with elevated RR',
        algo_disagreement: 'POS & CHROM diverged — hold steady & recheck',
      },
      btnSave: 'Save to Offline Queue', btnCopy: 'Copy JSON Packet', btnCopyFhir: 'Copy FHIR R4',
      copiedOk: 'Copied ✓', copyFail: 'Copy blocked',
      savedOk: 'Saved ✓',
      confHigh: 'High Confidence', confMedium: 'Medium Confidence', confRetry: 'Retry Recommended',
      hrNormal: 'Typical resting range', hrHigh: 'Elevated — review', hrLow: 'Below typical range',
      rrNormal: 'Typical adult range', rrHigh: 'Fast breathing — review', rrLow: 'Slow breathing — review',
      rrCalib: 'Collecting breaths…',
      calibrating: 'Calibrating…', waiting: 'Waiting…',
      monitoring: 'Monitoring', locked: 'Scan Locked', leftSec: (n) => `${n}s left`,
      pendingScan: 'Pending scan',
      // Signal Lab
      fftTitle: 'Live FFT Power Spectrum Comparison (42–180 BPM)',
      fftDesc: 'POS, CHROM, and GREEN computed simultaneously on the exact same RGB buffer. Switch to “Head Motion” to see POS reject motion artifacts that fool raw GREEN.',
      compareTitle: 'Algorithm Benchmark (Current Buffer)',
      thAlgo: 'Algorithm', thHr: 'HR (BPM)', thRr: 'RR (br/m)', thSnr: 'SNR (dB)', thSqi: 'SQI', thStatus: 'Status',
      diagTitle: 'Imaging & Environment Diagnostics',
      dLuma: 'Avg Luma (0–255)', dFps: 'Measured FPS', dMotion: 'Motion Index', dFlicker: '50/100Hz Flicker',
      flickerNote: 'Bangladesh AC mains run at <strong>50 Hz</strong>; full-wave LED bulbs ripple at 100 Hz, aliasing near 10 Hz at 30 fps. The SQI gate monitors that band continuously.',
      rrWaveTitle: 'Differential Respiration Waveform (RIIV · 0.13–0.60 Hz)',
      // Queue
      queueTitle: 'Offline Telemedicine Queue (Numeric Only)',
      queueDesc: 'Built for low-bandwidth rural clinics. Zero video or images ever stored.',
      btnSeedVal: 'Load Demo Validation', btnExportJson: 'Export JSON', btnExportCsv: 'Export CSV',
      btnMarkSynced: 'Mark Synced', btnClear: 'Clear',
      stTotal: 'Total Scans', stPending: 'Pending Sync', stPaired: 'Oximeter-Paired', stMae: 'MAE / RMSE',
      fAll: 'All', fPending: 'Pending', fPaired: 'Oximeter-Paired', fReview: 'Review / Retry',
      qthTime: 'Time', qthRef: 'Patient Ref', qthHrrr: 'HR / RR', qthOx: 'Ref Ox', qthSqi: 'SQI / Algo', qthFlag: 'Flag', qthSync: 'Sync',
      emptyQueue: 'No matching triage packets. Save a scan or load demo validation data.',
      baTitle: 'Phase 2 Validation — Bland-Altman Agreement Plot (HR vs Oximeter)',
      baEmpty: 'Add records with Reference Oximeter BPM (or click “Load Demo Validation”) to inspect Bias, 95% Limits of Agreement, and ±5 BPM accuracy.',
      payloadTitle: 'Telemedicine API Payload Preview (FHIR-Inspired JSON)',
      footer: 'Screening aid only (not DGDA-approved medical diagnosis). Process locally · Never record or upload faces.',
      camUnavailable: 'Camera API requires HTTPS (or localhost) in Chrome/Android. Use Demo Sim mode to test without a camera.',
      camDenied: (name) => `Camera access unavailable (${name}). Returning to Demo Sim mode so you can keep testing.`,
      coach: {
        calibrating: 'Collecting initial 5s signal buffer — hold still…',
        ok: 'Signal clear — keep face inside the oval and breathe naturally.',
        no_face: 'No face skin detected in the oval — center your face facing the camera.',
        low_light: 'Low light detected — move closer to a window or brighter lamp.',
        bright_light: 'Too bright / glare detected — avoid direct harsh sunlight.',
        motion: 'Movement detected — hold your head steady and avoid talking.',
        flicker: '50 Hz indoor LED flicker detected — shift toward natural window light.',
        low_fps: 'Low camera frame rate — close background apps for smoother capture.',
        disagreement: 'POS & CHROM disagree (>12 BPM) — hold still and improve lighting.',
        weak_signal: 'Weak pulse signal — adjust angle, lighting, and hold still.',
        done: 'Check-in complete — review aggregated triage card and save to queue.',
      },
      voiceStart: 'Starting scan. Please face the light, stay still, and do not speak.',
      voiceDone: 'Scan complete. Please review your pre-consult screening result.',
      voiceOnMsg: 'Voice guide enabled.',
    },
    bn: {
      title: 'স্বাস্থ্যস্ক্যান বিডি',
      subtitle: 'অন-ডিভাইস rPPG প্রি-কনসাল্ট স্ক্রিনিং · বাংলাদেশ টেলিমেডিসিন',
      voiceOn: 'ভয়েস: চালু',
      voiceOff: 'ভয়েস: বন্ধ',
      consentBtn: 'বুঝেছি',
      consentHtml: '<strong>১০০% অন-ডিভাইস ও প্রাথমিক স্ক্রিনিং:</strong> ভিডিও ফ্রেম শুধু আপনার ডিভাইসের RAM-এ প্রসেস হয়—কোথাও আপলোড বা সংরক্ষণ করা হয় না। এটি রোগ নির্ণয়ের বিকল্প নয়; অস্বাভাবিক রিডিং হলে চিকিৎসক বা পালস অক্সিমিটারে নিশ্চিত করুন।',
      tabScan: 'প্রি-কনসাল্ট স্ক্যান',
      tabLab: 'সিগন্যাল ল্যাব',
      tabQueue: 'অফলাইন কিউ',
      srcSim: 'ডেমো সিমুলেশন',
      srcCam: 'লাইভ ক্যামেরা',
      lblAlgo: 'অ্যালগরিদম',
      algoFusion: 'FUSION (অটো: POS+CHROM)',
      algoPos: 'POS',
      algoChrom: 'CHROM',
      algoGreen: 'GREEN (বেসলাইন)',
      btnStart: (s) => `${s} সেকেন্ড স্ক্যান শুরু`,
      btnCancel: 'স্ক্যান বন্ধ করুন',
      btnReset: 'রিসেট',
      lblScenario: 'বাংলাদেশের বাস্তব পরিস্থিতি (সিমুলেশন)',
      scDaylight: 'দিনের আলো', scPostwalk: 'হাঁটার পর', scMotion: 'নড়াচড়া', scFlicker: '৫০Hz ফ্লিকার',
      toneFair: 'ত্বক: উজ্জ্বল', toneMed: 'ত্বক: মাঝারি (দক্ষিণ এশীয়)', toneDeep: 'ত্বক: গাঢ় বাদামী',
      lblHr: 'হৃদস্পন্দন', lblRr: 'শ্বাস-প্রশ্বাস', lblSqi: 'সিগন্যাল মান',
      lblBvp: 'পালস ওয়েভফর্ম (BVP · ০.৭–৩.০ Hz)',
      lblQSnr: 'SNR', lblQLight: 'আলো', lblQMotion: 'স্থিরতা', lblQFlicker: 'ফ্লিকার রোধ',
      lblHrvTitle: 'HRV ট্রেন্ড (RMSSD / SDNN · ≥১২ সে. উচ্চ-SQI)',
      hrvGated: '≥১২ সে. উচ্চ-SQI প্রয়োজন',
      lblTriage: 'প্রি-কনসাল্ট ট্রায়াজ কার্ড',
      lblPatientId: 'রোগীর রেফ আইডি', lblAge: 'বয়স গ্রুপ', lblRefOx: 'অক্সিমিটার BPM (ঐচ্ছিক)',
      age1: 'প্রাপ্তবয়স্ক (১৮–৩৯)', age2: 'প্রাপ্তবয়স্ক (৪০–৫৯)', age3: 'প্রবীণ (৬০+)',
      symFever: 'জ্বর', symCough: 'কাশি', symBreathless: 'শ্বাসকষ্ট', symDizziness: 'মাথা ঘোরা', symExertion: 'মাত্র হাঁটা-চলা',
      triageLevels: { ROUTINE: 'স্বাভাবিক পরিসর', FOLLOW_UP: 'ফলো-আপ পরামর্শ', URGENT: 'জরুরি পরামর্শ', RETRY: 'পুনরায় স্ক্যান' },
      triageReasons: {
        typical_range: 'স্বাভাবিক বিশ্রামকালীন ভাইটালস',
        low_sqi: 'সিগন্যাল মান কম হওয়ায় যাচাই হয়নি',
        breathless_with_vitals: 'শ্বাসকষ্টের সাথে অস্বাভাবিক HR/RR',
        dizziness_with_hr: 'মাথা ঘোরা ও অস্বাভাবিক HR',
        hr_marked: 'অতিরিক্ত অস্বাভাবিক HR',
        rr_marked: 'অতিরিক্ত অস্বাভাবিক RR',
        post_exertion: 'মাত্র হাঁটা-চলা — বিশ্রামে পুনরায় মাপুন',
        hr_elevated: 'বিশ্রামে HR ৫৫–১০০ BPM এর বাইরে',
        rr_elevated: 'RR ১২–২০ br/m এর বাইরে',
        fever_tachycardia: 'জ্বরের সাথে দ্রুত HR',
        breathless_reported: 'শ্বাসকষ্টের লক্ষণ রয়েছে',
        dizziness_reported: 'মাথা ঘোরার লক্ষণ রয়েছে',
        cough_fast_rr: 'কাশির সাথে দ্রুত শ্বাস',
        algo_disagreement: 'POS ও CHROM ভিন্ন মান — স্থির থেকে পুনরায় নিন',
      },
      btnSave: 'অফলাইন কিউতে সেভ করুন', btnCopy: 'JSON কপি করুন', btnCopyFhir: 'FHIR R4 কপি',
      copiedOk: 'কপি হয়েছে ✓', copyFail: 'কপি ব্লকড',
      savedOk: 'সেভ হয়েছে ✓',
      confHigh: 'উচ্চ নির্ভরযোগ্যতা', confMedium: 'মাঝারি নির্ভরযোগ্যতা', confRetry: 'আবার চেষ্টা করুন',
      hrNormal: 'স্বাভাবিক বিশ্রাম রেঞ্জ', hrHigh: 'বেশি — ডাক্তার দেখান', hrLow: 'কম — পর্যবেক্ষণ প্রয়োজন',
      rrNormal: 'স্বাভাবিক প্রাপ্তবয়স্ক রেঞ্জ', rrHigh: 'দ্রুত শ্বাস — যাচাই করুন', rrLow: 'ধীর শ্বাস — যাচাই করুন',
      rrCalib: 'শ্বাস গণনা হচ্ছে…',
      calibrating: 'ক্যালিব্রেট হচ্ছে…', waiting: 'অপেক্ষা…',
      monitoring: 'মনিটরিং', locked: 'স্ক্যান লকড', leftSec: (n) => `বাকি ${n} সে.`,
      pendingScan: 'স্ক্যান অপেক্ষমাণ',
      // Signal Lab
      fftTitle: 'লাইভ FFT পাওয়ার স্পেকট্রাম তুলনা (৪২–১৮০ BPM)',
      fftDesc: 'একই RGB বাফারে POS, CHROM ও GREEN একসাথে বিশ্লেষণ করা হচ্ছে। “নড়াচড়া” মোডে দেখুন কীভাবে GREEN ভুল সিগন্যাল ধরে কিন্তু POS সঠিক পালস রাখে।',
      compareTitle: 'অ্যালগরিদম বেঞ্চমার্ক (বর্তমান বাফার)',
      thAlgo: 'অ্যালগরিদম', thHr: 'HR (BPM)', thRr: 'RR (br/m)', thSnr: 'SNR (dB)', thSqi: 'SQI', thStatus: 'অবস্থা',
      diagTitle: 'ইমেজিং ও পরিবেশ ডায়াগনস্টিকস',
      dLuma: 'গড় আলো (০–২৫৫)', dFps: 'পরিমাপকৃত FPS', dMotion: 'নড়াচড়া সূচক', dFlicker: '৫০/১০০Hz ফ্লিকার',
      flickerNote: 'বাংলাদেশে এসি বিদ্যুৎ <strong>৫০ Hz</strong>; সাধারণ এলইডি বাল্ব ১০০ Hz-এ কাঁপে যা ৩০ fps ক্যামেরায় ১০ Hz-এর কাছাকাছি ইন্টারফেয়ার করে। SQI গেট এটি নিয়মিত পর্যবেক্ষণ করে।',
      rrWaveTitle: 'ডিফারেন্সিয়াল শ্বাস-প্রশ্বাস ওয়েভফর্ম (RIIV · ০.১৩–০.৬০ Hz)',
      // Queue
      queueTitle: 'অফলাইন টেলিমেডিসিন কিউ (শুধু সংখ্যা)',
      queueDesc: 'দুর্বল ইন্টারনেটের গ্রামীণ ক্লিনিকের জন্য। কোনো ভিডিও বা ছবি সংরক্ষণ করা হয় না।',
      btnSeedVal: 'ডেমো ভ্যালিডেশন লোড', btnExportJson: 'JSON ডাউনলোড', btnExportCsv: 'CSV ডাউনলোড',
      btnMarkSynced: 'সিঙ্কড চিহ্নিত', btnClear: 'মুছে ফেলুন',
      stTotal: 'মোট স্ক্যান', stPending: 'সিঙ্ক বাকি', stPaired: 'অক্সিমিটার-পেয়ার্ড', stMae: 'MAE / RMSE',
      fAll: 'সব', fPending: 'বাকি', fPaired: 'অক্সিমিটার-পেয়ার্ড', fReview: 'যাচাই / রিট্রাই',
      qthTime: 'সময়', qthRef: 'রেফ আইডি', qthHrrr: 'HR / RR', qthOx: 'অক্সিমিটার', qthSqi: 'SQI / অ্যালগো', qthFlag: 'ফ্ল্যাগ', qthSync: 'সিঙ্ক',
      emptyQueue: 'কোনো রেকর্ড পাওয়া যায়নি। একটি স্ক্যান সেভ করুন বা ডেমো ভ্যালিডেশন ডেটা লোড করুন।',
      baTitle: 'ফেজ ২ ভ্যালিডেশন — Bland-Altman গ্রাফ (HR বনাম অক্সিমিটার)',
      baEmpty: 'Bias, 95% Limits of Agreement ও ±৫ BPM নির্ভুলতা দেখতে অক্সিমিটার BPM-সহ রেকর্ড যোগ করুন অথবা “ডেমো ভ্যালিডেশন লোড” চাপুন।',
      payloadTitle: 'টেলিমেডিসিন API পেলোড প্রিভিউ (FHIR-ধাঁচের JSON)',
      footer: 'শুধুমাত্র প্রাথমিক স্ক্রিনিং সহায়ক (DGDA-অনুমোদিত রোগ নির্ণয় নয়)। লোকাল প্রসেসিং · মুখের ভিডিও কখনোই আপলোড হয় না।',
      camUnavailable: 'ক্যামেরা API চালু করতে HTTPS (বা localhost) প্রয়োজন। ক্যামেরা ছাড়া টেস্ট করতে ডেমো সিমুলেশন ব্যবহার করুন।',
      camDenied: (name) => `ক্যামেরা চালু করা যায়নি (${name})। টেস্ট চালিয়ে যেতে ডেমো সিমুলেশনে ফিরে যাচ্ছি।`,
      coach: {
        calibrating: 'প্রাথমিক ৫ সেকেন্ড সিগন্যাল সংগ্রহ হচ্ছে — স্থির থাকুন…',
        ok: 'সিগন্যাল পরিষ্কার — মুখ ওভালের ভেতরে রেখে স্বাভাবিকভাবে শ্বাস নিন।',
        no_face: 'ওভালের ভেতরে মুখের ত্বক পাওয়া যায়নি — ক্যামেরার সামনে মুখ আনুন।',
        low_light: 'আলো কম — জানালার পাশে বা উজ্জ্বল আলোর দিকে মুখ করুন।',
        bright_light: 'অতিরিক্ত আলো বা গ্লেয়ার — সরাসরি রোদ এড়িয়ে বসুন।',
        motion: 'মাথা নড়ছে — অনুগ্রহ করে স্থির থাকুন ও কথা বলবেন না।',
        flicker: '৫০ Hz এলইডি ফ্লিকার শনাক্ত হয়েছে — প্রাকৃতিক আলোর কাছে যান।',
        low_fps: 'ক্যামেরার FPS কম — ব্যাকগ্রাউন্ড অ্যাপ বন্ধ করে চেষ্টা করুন।',
        disagreement: 'POS ও CHROM ভিন্ন মান দেখাচ্ছে — স্থির থেকে ভালো আলোতে চেষ্টা করুন।',
        weak_signal: 'সিগন্যাল দুর্বল — আলো ও দূরত্ব ঠিক করে স্থির থাকুন।',
        done: 'স্ক্যান সম্পন্ন — সমন্বিত ট্রায়াজ কার্ড দেখে সেভ করুন।',
      },
      voiceStart: 'স্ক্যান শুরু হচ্ছে। অনুগ্রহ করে আলোর দিকে মুখ করে স্থির থাকুন এবং কথা বলবেন না।',
      voiceDone: 'স্ক্যান সম্পন্ন হয়েছে। অনুগ্রহ করে আপনার ফলাফল দেখুন।',
      voiceOnMsg: 'ভয়েস গাইড চালু হয়েছে।',
    },
  };

  const STORAGE_KEY = 'shastoscan_bd_queue_v1';
  const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const state = {
    lang: 'en',
    voiceEnabled: false,
    source: 'sim',
    algorithm: 'FUSION',
    scenario: 'daylight',
    skinTone: 'medium',
    symptoms: { fever: false, cough: false, breathless: false, dizziness: false, exertion: false },
    samples: [],
    maxSamples: 480,
    sim: window.RPPGDsp.createSimulator({ hrBpm: 74, rrBpm: 15, skinTone: 'medium', scenario: 'daylight' }),
    lastAnalysis: null,
    lastCompare: null,
    scanning: false,
    scanDuration: 30,
    scanStartMs: 0,
    scanSnapshots: [],
    frozenResult: null,
    stream: null,
    prevFrameGray: null,
    faceDetector: null,
    trackedBox: null, // smoothed normalized [0..1] { x, y, w, h }
    lastDetectMs: 0,
    detectInFlight: false,
    exposureLocked: false,
    queue: loadQueue(),
    queueFilter: 'all',
    activeTab: 'scan',
    paused: false,
  };

  const $ = (id) => document.getElementById(id);

  function loadQueue() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch (e) { return []; }
  }
  function persistQueue() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.queue)); } catch (e) {}
  }
  function cssVar(name, fallback) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function csvCell(v) {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }
  function speak(text) {
    if (!state.voiceEnabled || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = state.lang === 'bn' ? 'bn-BD' : 'en-US';
      u.rate = 0.96;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }
  async function copyTextSafe(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e) {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) {
      return false;
    }
  }

  function triageEvaluate(res) {
    const t = I18N[state.lang];
    const out = window.RPPGDsp.evaluateTriage(res, state.symptoms);
    return {
      flag: out.level,
      label: t.triageLevels[out.level] || out.level,
      tone: out.tone,
      reasons: out.reasons || [],
    };
  }

  function buildPayload(res) {
    const patientRef = ($('input-patient-id').value || 'BD-TM-101').trim();
    const ageGroup = $('input-age').value;
    const refRaw = $('input-ref-ox').value.trim();
    const refOx = refRaw ? Number(refRaw) : null;
    const tr = triageEvaluate(res);
    const activeSymptoms = Object.keys(state.symptoms).filter((k) => state.symptoms[k]);
    return {
      schema: 'shastoscan.bd.triage.v2',
      id: 'SS-' + Date.now().toString(36).toUpperCase(),
      timestamp: new Date().toISOString(),
      patient_ref: patientRef,
      age_group: ageGroup,
      source: state.source === 'cam' ? 'edge_camera_ram' : `sim_${state.scenario}`,
      algorithm: res.algorithm,
      fusion_state: res.fusionState || null,
      symptoms: activeSymptoms,
      vitals: {
        hr_bpm: res.confidence === 'retry' ? null : res.hrBpm,
        rr_bpm: res.confidence === 'retry' || !res.rrReady ? null : res.rrBpm,
        hrv_rmssd_ms: res.hrv && res.hrv.hrvReady ? res.hrv.rmssdMs : null,
        hrv_sdnn_ms: res.hrv && res.hrv.hrvReady ? res.hrv.sdnnMs : null,
        sqi: res.sqi,
        snr_db: res.snrDb,
        confidence: res.confidence,
        scan_coverage_pct: res.coveragePct !== undefined ? res.coveragePct : null,
        hr_jitter_bpm: res.hrJitterBpm !== undefined ? res.hrJitterBpm : null,
      },
      validation: refOx && Number.isFinite(refOx) ? {
        ref_oximeter_bpm: refOx,
        abs_error_bpm: res.confidence === 'retry' ? null : Math.abs(res.hrBpm - refOx),
      } : null,
      environment: {
        avg_luma: res.avgLuma,
        measured_fps: res.measuredFps,
        flicker_severity: res.flickerSeverity,
        motion_index: res.avgMotion,
        skin_ratio: res.avgSkinRatio,
        issue_code: res.issue,
      },
      triage_flag: tr.flag,
      triage_reasons: tr.reasons,
      privacy: { raw_video_stored: false, cloud_video_upload: false, on_device_only: true },
      synced: false,
    };
  }

  function seedSimulatorBuffer() {
    state.samples = [];
    state.scanSnapshots = [];
    state.sim = window.RPPGDsp.createSimulator({ hrBpm: 74, rrBpm: 15, skinTone: state.skinTone, scenario: state.scenario });
    for (let i = 0; i < 310; i++) {
      state.samples.push(state.sim.step(33.33 + (i % 3 === 0 ? 1.2 : -0.6)));
    }
    runAnalysis();
  }

  /* ---- Aspect-ratio-matched mirrored cover-crop sampling ---- */
  const offscreen = document.createElement('canvas');
  offscreen.width = 160;
  offscreen.height = 120;
  const offCtx = offscreen.getContext('2d', { willReadFrequently: true });

  function getActiveRoisNorm() {
    // Uses smoothed FaceDetector box if available, otherwise calibrated center oval
    const fb = state.trackedBox || { x: 0.25, y: 0.14, w: 0.50, h: 0.66 };
    return [
      { x0: fb.x + fb.w * 0.26, y0: fb.y + fb.h * 0.10, x1: fb.x + fb.w * 0.74, y1: fb.y + fb.h * 0.28 }, // forehead
      { x0: fb.x + fb.w * 0.12, y0: fb.y + fb.h * 0.44, x1: fb.x + fb.w * 0.36, y1: fb.y + fb.h * 0.66 }, // left cheek
      { x0: fb.x + fb.w * 0.64, y0: fb.y + fb.h * 0.44, x1: fb.x + fb.w * 0.88, y1: fb.y + fb.h * 0.66 }, // right cheek
    ];
  }

  function drawMirroredCover(ctx, video, destW, destH) {
    const vw = video.videoWidth || destW;
    const vh = video.videoHeight || destH;
    const vr = vw / vh;
    const cr = destW / destH;
    let dw = destW, dh = destH, dx = 0, dy = 0;
    if (vr > cr) { dw = destH * vr; dx = (destW - dw) / 2; }
    else { dh = destW / vr; dy = (destH - dh) / 2; }
    ctx.save();
    ctx.translate(destW, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, dx, dy, dw, dh);
    ctx.restore();
  }

  function maybeDetectFace(now) {
    if (!state.faceDetector || state.detectInFlight || now - state.lastDetectMs < 180) return;
    state.lastDetectMs = now;
    state.detectInFlight = true;
    state.faceDetector.detect(offscreen)
      .then((faces) => {
        if (faces && faces.length > 0) {
          const b = faces[0].boundingBox;
          const next = {
            x: Math.max(0.02, b.x / offscreen.width),
            y: Math.max(0.02, b.y / offscreen.height),
            w: Math.min(0.92, b.width / offscreen.width),
            h: Math.min(0.92, b.height / offscreen.height),
          };
          if (!state.trackedBox) state.trackedBox = next;
          else {
            const a = 0.25;
            state.trackedBox = {
              x: state.trackedBox.x + (next.x - state.trackedBox.x) * a,
              y: state.trackedBox.y + (next.y - state.trackedBox.y) * a,
              w: state.trackedBox.w + (next.w - state.trackedBox.w) * a,
              h: state.trackedBox.h + (next.h - state.trackedBox.h) * a,
            };
          }
        }
      })
      .catch(() => {})
      .finally(() => { state.detectInFlight = false; });
  }

  async function startCamera() {
    const t = I18N[state.lang];
    $('cam-error').classList.add('hidden');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showCamError(t.camUnavailable);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, min: 20 } },
        audio: false,
      });
      state.stream = stream;
      state.exposureLocked = false;
      state.trackedBox = null;
      const track = stream.getVideoTracks()[0];
      // Attempt gentle exposure lock after 1.5s settle when device supports manual mode
      setTimeout(async () => {
        if (state.stream !== stream || state.exposureLocked) return;
        try {
          const caps = track.getCapabilities ? track.getCapabilities() : {};
          const adv = {};
          if (caps.exposureMode && caps.exposureMode.includes('manual')) adv.exposureMode = 'manual';
          if (caps.whiteBalanceMode && caps.whiteBalanceMode.includes('manual')) adv.whiteBalanceMode = 'manual';
          if (Object.keys(adv).length && track.applyConstraints) {
            await track.applyConstraints({ advanced: [adv] });
            state.exposureLocked = true;
          }
        } catch (e) {}
      }, 1500);

      const video = $('video-el');
      video.srcObject = stream;
      await video.play();
      if ('FaceDetector' in window) {
        try { state.faceDetector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 }); } catch (e) {}
      }
      state.samples = [];
      state.scanSnapshots = [];
      state.prevFrameGray = null;
      state.source = 'cam';
      updateSourceUI();
    } catch (err) {
      showCamError(t.camDenied(err.name || 'Error'));
      stopCamera();
      state.source = 'sim';
      updateSourceUI();
    }
  }

  function stopCamera() {
    if (state.stream) {
      state.stream.getTracks().forEach((tr) => tr.stop());
      state.stream = null;
    }
    state.trackedBox = null;
    state.exposureLocked = false;
    $('video-el').srcObject = null;
  }

  function showCamError(msg) {
    $('cam-error').textContent = msg;
    $('cam-error').classList.remove('hidden');
  }

  function sampleVideoFrame(video, now) {
    if (!video || video.readyState < 2) return null;
    drawMirroredCover(offCtx, video, offscreen.width, offscreen.height);
    maybeDetectFace(now);
    const d = offCtx.getImageData(0, 0, offscreen.width, offscreen.height).data;
    const rois = getActiveRoisNorm().map((b) => ({
      x0: Math.max(0, Math.floor(b.x0 * offscreen.width)),
      y0: Math.max(0, Math.floor(b.y0 * offscreen.height)),
      x1: Math.min(offscreen.width, Math.ceil(b.x1 * offscreen.width)),
      y1: Math.min(offscreen.height, Math.ceil(b.y1 * offscreen.height)),
    }));

    let rSum = 0, gSum = 0, bSum = 0, skinCount = 0;
    let allR = 0, allG = 0, allB = 0, allCount = 0;
    const grayNow = [];
    for (const box of rois) {
      for (let y = box.y0; y < box.y1; y++) {
        for (let x = box.x0; x < box.x1; x++) {
          const i = (y * offscreen.width + x) * 4;
          const R = d[i], G = d[i + 1], B = d[i + 2];
          const Y = 0.299 * R + 0.587 * G + 0.114 * B;
          const Cb = 128 - 0.168736 * R - 0.331264 * G + 0.5 * B;
          const Cr = 128 + 0.5 * R - 0.418688 * G - 0.081312 * B;
          allR += R; allG += G; allB += B; allCount++;
          grayNow.push(Y);
          if (Y > 22 && Cb >= 72 && Cb <= 132 && Cr >= 130 && Cr <= 178) {
            rSum += R; gSum += G; bSum += B; skinCount++;
          }
        }
      }
    }
    const skinRatio = allCount > 0 ? skinCount / allCount : 0;
    const useSkin = skinCount > 60;
    const r = useSkin ? rSum / skinCount : allR / Math.max(1, allCount);
    const g = useSkin ? gSum / skinCount : allG / Math.max(1, allCount);
    const b = useSkin ? bSum / skinCount : allB / Math.max(1, allCount);
    let motion = 0;
    if (state.prevFrameGray && state.prevFrameGray.length === grayNow.length) {
      let diff = 0;
      for (let i = 0; i < grayNow.length; i += 2) diff += Math.abs(grayNow[i] - state.prevFrameGray[i]);
      motion = Math.min(1, (diff / Math.max(1, grayNow.length / 2)) / 24);
    }
    state.prevFrameGray = grayNow;
    return { t: now, r, g, b, luma: 0.299 * r + 0.587 * g + 0.114 * b, motion, skinRatio };
  }

  /* ---- Canvas Helpers & Rendering ---- */
  function fitCanvas(canvas) {
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(rect.width * dpr), h = Math.round(rect.height * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: rect.width, h: rect.height };
  }

  function drawCaptureViewport() {
    const fit = fitCanvas($('capture-canvas'));
    if (!fit) return;
    const { ctx, w, h } = fit;
    ctx.clearRect(0, 0, w, h);

    const bg = cssVar('--bg', '#0c1414');
    const surf = cssVar('--surface', '#131f1f');
    const fg = cssVar('--text', '#e8f1f0');
    const primary = cssVar('--primary', '#0d7377');
    const success = cssVar('--success', '#0e7c58');
    const warning = cssVar('--warning', '#b45309');
    const error = cssVar('--error', '#b91c1c');
    const res = state.frozenResult || state.lastAnalysis;
    const ringColor = !res || !res.ready ? '#94a3b8' : res.confidence === 'high' ? success : res.confidence === 'medium' ? warning : error;

    if (state.source === 'cam') {
      const video = $('video-el');
      if (video.readyState >= 2) {
        drawMirroredCover(ctx, video, w, h);
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(0, 0, w, h);
        // Overlay actual live-sampled ROI boxes so alignment is transparent
        ctx.strokeStyle = primary;
        ctx.fillStyle = 'rgba(13,115,119,0.18)';
        ctx.lineWidth = 1.5;
        getActiveRoisNorm().forEach((b) => {
          ctx.fillRect(b.x0 * w, b.y0 * h, (b.x1 - b.x0) * w, (b.y1 - b.y0) * h);
          ctx.strokeRect(b.x0 * w, b.y0 * h, (b.x1 - b.x0) * w, (b.y1 - b.y0) * h);
        });
      }
    } else {
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
      const latest = state.samples[state.samples.length - 1] || { r: 170, g: 122, b: 92, t: 0 };
      const tSec = (latest.t || 0) / 1000;
      const bobX = state.scenario === 'motion' && !prefersReducedMotion ? Math.sin(tSec * 9.2) * 5.5 : 0;
      const bobY = state.scenario === 'motion' && !prefersReducedMotion ? Math.cos(tSec * 5.6) * 3.5 : 0;
      const cx = w / 2 + bobX, cy = h * 0.47 + bobY;
      const rx = Math.min(w, h) * 0.22, ry = Math.min(w, h) * 0.29;
      ctx.beginPath(); ctx.ellipse(cx, cy + ry * 1.48, rx * 1.65, ry * 0.85, 0, Math.PI, 0, false);
      ctx.fillStyle = surf; ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${Math.round(latest.r)},${Math.round(latest.g)},${Math.round(latest.b)},0.88)`;
      ctx.fill();
      ctx.strokeStyle = primary; ctx.fillStyle = 'rgba(13,115,119,0.16)'; ctx.lineWidth = 1.25;
      [
        [cx - rx * 0.34, cy - ry * 0.56, rx * 0.68, ry * 0.28],
        [cx - rx * 0.58, cy + ry * 0.02, rx * 0.34, ry * 0.28],
        [cx + rx * 0.24, cy + ry * 0.02, rx * 0.34, ry * 0.28],
      ].forEach(([x, y, pw, ph]) => { ctx.fillRect(x, y, pw, ph); ctx.strokeRect(x, y, pw, ph); });
      ctx.fillStyle = fg; ctx.globalAlpha = 0.72; ctx.font = '12px ui-monospace, monospace';
      ctx.fillText(`R ${Math.round(latest.r)}  G ${Math.round(latest.g)}  B ${Math.round(latest.b)}`, 12, h - 52);
      ctx.globalAlpha = 1;
    }

    const fb = state.source === 'cam' && state.trackedBox ? state.trackedBox : null;
    const cx = fb ? (fb.x + fb.w / 2) * w : w / 2;
    const cy = fb ? (fb.y + fb.h / 2) * h : h * 0.47;
    const rx = fb ? fb.w * w * 0.52 : Math.min(w, h) * 0.25;
    const ry = fb ? fb.h * h * 0.52 : Math.min(w, h) * 0.33;

    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.lineWidth = 2; ctx.setLineDash([6, 6]); ctx.strokeStyle = ringColor; ctx.stroke(); ctx.setLineDash([]);
    if (state.scanning) {
      const frac = Math.min(1, (performance.now() - state.scanStartMs) / 1000 / state.scanDuration);
      ctx.beginPath(); ctx.ellipse(cx, cy, rx + 6, ry + 6, 0, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
      ctx.lineWidth = 4; ctx.strokeStyle = primary; ctx.stroke();
    }
  }

  function drawWaveform(id, data, colorVar) {
    const fit = fitCanvas($(id));
    if (!fit) return;
    const { ctx, w, h } = fit;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = cssVar('--border', '#d5e0de');
    ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke(); ctx.setLineDash([]);
    if (!data || data.length < 4) return;
    ctx.beginPath();
    const usableH = h - 22;
    for (let i = 0; i < data.length; i++) {
      const x = (i / (data.length - 1)) * w;
      const y = h / 2 - (data[i] / 3.2) * (usableH / 2);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = cssVar(colorVar, '#0d7377'); ctx.lineWidth = 2; ctx.stroke();
  }

  function drawFFTSpectrum() {
    const fit = fitCanvas($('fft-canvas'));
    if (!fit) return;
    const { ctx, w, h } = fit;
    ctx.clearRect(0, 0, w, h);
    const padL = 32, padR = 12, padT = 14, padB = 26, plotW = w - padL - padR, plotH = h - padT - padB;
    ctx.font = '12px ui-monospace, monospace'; ctx.textAlign = 'center';
    for (const bpm of [60, 90, 120, 150]) {
      const x = padL + ((bpm - 42) / 138) * plotW;
      ctx.strokeStyle = cssVar('--border', '#d5e0de');
      ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + plotH); ctx.stroke();
      ctx.fillStyle = cssVar('--text-muted', '#526866');
      ctx.fillText(String(bpm), x, h - 8);
    }
    if (!state.lastCompare) return;
    [
      ['GREEN', cssVar('--chart-green', '#d97706'), [4, 3], 1.75],
      ['CHROM', cssVar('--chart-chrom', '#2563eb'), [], 1.85],
      ['POS', cssVar('--chart-pos', '#0d7377'), [], 2.5],
    ].forEach(([k, color, dash, width]) => {
      const r = state.lastCompare[k];
      if (!r || !r.ready) return;
      ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
      ctx.beginPath();
      r.spectrumBins.forEach((bin, i) => {
        const x = padL + ((bin.bpm - 42) / 138) * plotW;
        const y = padT + plotH - bin.mag * plotH;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke(); ctx.restore();
    });
  }

  function drawBlandAltman(stats) {
    const fit = fitCanvas($('ba-canvas'));
    if (!fit) return;
    const { ctx, w, h } = fit;
    ctx.clearRect(0, 0, w, h);

    const border = cssVar('--border', '#d5e0de');
    const muted = cssVar('--text-muted', '#526866');
    const primary = cssVar('--primary', '#0d7377');
    const warning = cssVar('--warning', '#b45309');

    if (!stats || !stats.count) {
      ctx.fillStyle = muted;
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('No oximeter-paired records yet', w / 2, h / 2 + 4);
      return;
    }

    const padL = 42, padR = 16, padT = 18, padB = 26;
    const plotW = w - padL - padR, plotH = h - padT - padB;
    const avgs = stats.points.map((p) => p.avg);
    const minX = Math.max(40, Math.floor(Math.min(...avgs) - 6));
    const maxX = Math.min(180, Math.ceil(Math.max(...avgs) + 6));
    const maxAbsY = Math.max(8, Math.ceil(Math.max(Math.abs(stats.loaLow), Math.abs(stats.loaHigh), ...stats.points.map((p) => Math.abs(p.diff))) + 2));

    const xOf = (v) => padL + ((v - minX) / Math.max(1, maxX - minX)) * plotW;
    const yOf = (v) => padT + plotH / 2 - (v / maxAbsY) * (plotH / 2);

    // Zero line
    ctx.strokeStyle = border; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padL, yOf(0)); ctx.lineTo(w - padR, yOf(0)); ctx.stroke();

    // Bias & 95% LoA dashed lines
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = primary;
    ctx.beginPath(); ctx.moveTo(padL, yOf(stats.bias)); ctx.lineTo(w - padR, yOf(stats.bias)); ctx.stroke();
    ctx.strokeStyle = warning;
    [stats.loaHigh, stats.loaLow].forEach((lv) => {
      ctx.beginPath(); ctx.moveTo(padL, yOf(lv)); ctx.lineTo(w - padR, yOf(lv)); ctx.stroke();
    });
    ctx.setLineDash([]);

    // Y labels
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillStyle = muted;
    ctx.textAlign = 'right';
    ctx.fillText(`+${maxAbsY}`, padL - 6, padT + 4);
    ctx.fillText('0', padL - 6, yOf(0) + 4);
    ctx.fillText(`-${maxAbsY}`, padL - 6, padT + plotH + 3);

    // X ticks
    ctx.textAlign = 'center';
    [minX, Math.round((minX + maxX) / 2), maxX].forEach((xv) => {
      ctx.fillText(`${xv}`, xOf(xv), h - 8);
    });

    // Scatter points
    ctx.fillStyle = primary;
    stats.points.forEach((pt) => {
      ctx.beginPath();
      ctx.arc(xOf(pt.avg), yOf(pt.diff), 4.5, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /* ---- Analysis & UI Update ---- */
  function runAnalysis() {
    if (state.samples.length < 40) {
      state.lastAnalysis = { ready: false };
      updateUI();
      return;
    }
    const pos = window.RPPGDsp.analyze(state.samples, { algorithm: 'POS', fs: 30 });
    const chrom = window.RPPGDsp.analyze(state.samples, { algorithm: 'CHROM', fs: 30 });
    const green = window.RPPGDsp.analyze(state.samples, { algorithm: 'GREEN', fs: 30 });
    const fusion = window.RPPGDsp.analyze(state.samples, { algorithm: 'FUSION', fs: 30, precomputed: { POS: pos, CHROM: chrom } });
    state.lastCompare = { FUSION: fusion, POS: pos, CHROM: chrom, GREEN: green };
    state.lastAnalysis = state.lastCompare[state.algorithm] || fusion;
    if (state.scanning && state.lastAnalysis.ready) {
      state.scanSnapshots.push(state.lastAnalysis);
    }
    updateUI();
  }

  function updateUI() {
    const t = I18N[state.lang];
    const res = state.frozenResult || state.lastAnalysis;
    $('source-badge').textContent = state.source === 'cam'
      ? (res && res.ready ? `${t.srcCam} · ${res.measuredFps} fps${state.exposureLocked ? ' · AE lock' : ''}` : t.srcCam)
      : `Sim (${state.scenario}) · 30 fps`;
    $('scan-timer-badge').textContent = state.scanning
      ? t.leftSec(Math.max(0, Math.ceil(state.scanDuration - (performance.now() - state.scanStartMs) / 1000)))
      : (state.frozenResult ? t.locked : t.monitoring);

    if (!res || !res.ready) {
      $('val-hr').textContent = '--'; $('val-rr').textContent = '--'; $('val-sqi').textContent = '--';
      $('val-hrv').textContent = '--';
      $('note-hr').textContent = t.calibrating; $('note-rr').textContent = t.calibrating; $('note-conf').textContent = t.waiting;
      $('coach-text').textContent = t.coach.calibrating;
      $('beat-dot').classList.remove('pulse');
      drawWaveform('bvp-canvas', null, '--primary');
      return;
    }

    const showHr = res.confidence !== 'retry';
    const showRr = showHr && res.rrReady;
    $('val-hr').textContent = showHr ? res.hrBpm : '--';
    $('val-rr').textContent = showRr ? res.rrBpm : '--';
    $('val-sqi').textContent = res.sqi;
    const fusionMeta = res.algorithm === 'FUSION' && res.fusionState ? ` · ${res.fusionState}` : '';
    $('meta-snr').textContent = `SNR: ${res.snrDb >= 0 ? '+' : ''}${res.snrDb.toFixed(1)} dB${fusionMeta}`;
    $('note-hr').textContent = !showHr ? t.confRetry : (res.hrBpm > 100 ? t.hrHigh : res.hrBpm < 55 ? t.hrLow : t.hrNormal);
    $('note-rr').textContent = !showHr ? t.confRetry : (!res.rrReady ? t.rrCalib : (res.rrBpm > 20 ? t.rrHigh : res.rrBpm < 12 ? t.rrLow : t.rrNormal));
    $('note-conf').textContent = res.confidence === 'high' ? t.confHigh : res.confidence === 'medium' ? t.confMedium : t.confRetry;
    $('note-conf').className = 'kpi-note ' + (res.confidence === 'high' ? 'text-success' : res.confidence === 'medium' ? 'text-warning' : 'text-error');
    $('coach-dot').className = 'dot ' + (res.confidence === 'high' ? '' : res.confidence === 'medium' ? 'warning' : 'error');
    $('coach-text').textContent = t.coach[state.frozenResult ? 'done' : (res.issue || 'ok')] || t.coach.ok;

    if (res.hrv && res.hrv.hrvReady) {
      $('val-hrv').textContent = `${res.hrv.rmssdMs} / ${res.hrv.sdnnMs} ms`;
    } else {
      $('val-hrv').textContent = t.hrvGated;
    }

    if (!prefersReducedMotion && showHr && res.lastPulse > 0.75) {
      $('beat-dot').classList.add('pulse');
      setTimeout(() => $('beat-dot').classList.remove('pulse'), 140);
    }

    ['snr', 'light', 'motion', 'flicker'].forEach((k) => {
      $(`val-q-${k}`).textContent = res.components[k];
      $(`bar-q-${k}`).style.width = `${res.components[k]}%`;
    });

    const tr = triageEvaluate(res);
    $('triage-status-pill').textContent = tr.label;
    $('triage-status-pill').className = `pill ${tr.tone}`;
    const reasonText = tr.reasons.map((r) => t.triageReasons[r] || r).join(' · ');
    const refRaw = $('input-ref-ox').value.trim();
    const refNote = refRaw && showHr ? ` · Ref Δ: ${Math.abs(res.hrBpm - Number(refRaw))} BPM` : '';
    const aggNote = res.aggregated ? ` · ${res.coveragePct}% valid (±${res.hrJitterBpm} BPM)` : '';

    if (!showHr) {
      $('triage-summary-text').textContent = state.lang === 'bn'
        ? `সিগন্যাল মান পর্যাপ্ত নয় (SQI ${res.sqi})। ${t.coach[res.issue] || ''}`
        : `Signal quality too low (SQI ${res.sqi}). ${t.coach[res.issue] || ''}`;
    } else {
      const rrTxt = showRr ? `${res.rrBpm} br/m` : t.rrCalib;
      const algoTag = res.algorithm === 'FUSION' && res.fusionAgreementBpm !== undefined
        ? `FUSION (Δ${res.fusionAgreementBpm})`
        : res.algorithm;
      $('triage-summary-text').textContent = state.lang === 'bn'
        ? `${algoTag}: HR ${res.hrBpm} BPM, RR ${rrTxt}, SQI ${res.sqi}/100 — ${tr.label} (${reasonText})${aggNote}${refNote}`
        : `${algoTag}: HR ${res.hrBpm} BPM, RR ${rrTxt}, SQI ${res.sqi}/100 — ${tr.label} (${reasonText})${aggNote}${refNote}`;
    }

    drawWaveform('bvp-canvas', res.normBvp, res.confidence === 'high' ? '--success' : '--primary');

    if (state.activeTab === 'lab') {
      drawFFTSpectrum();
      drawWaveform('rr-canvas', res.normResp, '--chart-chrom');
      $('meta-rr-snr').textContent = `RR SNR: ${res.rrSnrDb >= 0 ? '+' : ''}${res.rrSnrDb.toFixed(1)} dB`;
      $('diag-luma').textContent = res.avgLuma;
      $('diag-fps').textContent = res.measuredFps;
      $('diag-motion').textContent = res.avgMotion.toFixed(2);
      $('diag-flicker').textContent = `${Math.round(res.flickerSeverity * 100)}%`;
      $('compare-tbody').innerHTML = ['FUSION', 'POS', 'CHROM', 'GREEN'].map((k) => {
        const r = state.lastCompare[k];
        const cls = r.confidence === 'high' ? 'text-success' : r.confidence === 'medium' ? 'text-warning' : 'text-error';
        return `<tr><td><strong>${k}${k === state.algorithm ? ' *' : ''}</strong></td><td>${r.hrBpmExact.toFixed(1)}</td><td>${r.rrReady ? r.rrBpmExact.toFixed(1) : '--'}</td><td>${r.snrDb >= 0 ? '+' : ''}${r.snrDb.toFixed(1)}</td><td>${r.sqi}</td><td class="${cls}">${r.confidence}</td></tr>`;
      }).join('');
    }
  }

  function filteredQueue() {
    if (state.queueFilter === 'pending') return state.queue.filter((x) => !x.synced);
    if (state.queueFilter === 'paired') return state.queue.filter((x) => x.validation && x.validation.ref_oximeter_bpm !== null);
    if (state.queueFilter === 'review') return state.queue.filter((x) => x.triage_flag !== 'NORMAL' && x.triage_flag !== 'ROUTINE');
    return state.queue;
  }

  function renderQueue() {
    const t = I18N[state.lang];
    $('queue-badge').textContent = state.queue.length;
    $('stat-total').textContent = state.queue.length;
    $('stat-pending').textContent = state.queue.filter((x) => !x.synced).length;

    const stats = window.RPPGDsp.computeValidationStats(state.queue);
    $('stat-paired').textContent = stats.count;
    $('stat-mae').textContent = stats.count ? `${stats.mae} / ${stats.rmse}` : '--';
    $('ba-within5').textContent = stats.count ? `${stats.within5Pct}% ±5 BPM` : '--';
    $('lbl-ba-meta').textContent = stats.count
      ? `n=${stats.count} · Bias ${stats.bias >= 0 ? '+' : ''}${stats.bias} BPM · 95% LoA [${stats.loaLow}, ${stats.loaHigh}] BPM`
      : t.baEmpty;

    const rows = filteredQueue().slice().reverse();
    $('queue-tbody').innerHTML = rows.length
      ? rows.map((r) => {
        const ts = new Date(r.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const hrStr = r.vitals.hr_bpm !== null ? `${r.vitals.hr_bpm} / ${r.vitals.rr_bpm ?? '--'}` : 'RETRY';
        const oxStr = r.validation ? `${r.validation.ref_oximeter_bpm} (±${r.validation.abs_error_bpm ?? '-'})` : '—';
        const cls = (r.triage_flag === 'NORMAL' || r.triage_flag === 'ROUTINE') ? 'text-success' : (r.triage_flag === 'URGENT' ? 'text-error' : 'text-warning');
        return `<tr>
          <td class="mono">${ts}</td>
          <td class="mono">${escapeHtml(r.patient_ref)}</td>
          <td class="mono"><strong>${hrStr}</strong></td>
          <td class="mono">${oxStr}</td>
          <td class="mono">${r.vitals.sqi} · ${escapeHtml(r.algorithm)}</td>
          <td class="${cls}"><strong>${escapeHtml(r.triage_flag)}</strong></td>
          <td>${r.synced ? (state.lang === 'bn' ? 'সিঙ্কড' : 'Synced') : (state.lang === 'bn' ? 'বাকি' : 'Queued')}</td>
          <td><button class="row-del" data-del-id="${escapeHtml(r.id)}" title="Delete record" aria-label="Delete ${escapeHtml(r.patient_ref)}">✕</button></td>
        </tr>`;
      }).join('')
      : `<tr><td colspan="8" style="text-align:center; color:var(--text-muted); padding:20px;">${escapeHtml(t.emptyQueue)}</td></tr>`;

    if (state.activeTab === 'queue') drawBlandAltman(stats);

    const latest = state.queue.length ? state.queue[state.queue.length - 1] : (state.lastAnalysis && state.lastAnalysis.ready ? buildPayload(state.lastAnalysis) : {});
    const jsonPretty = JSON.stringify(latest, null, 2);
    $('payload-preview').textContent = jsonPretty;
    $('payload-bytes').textContent = `${new Blob([JSON.stringify(latest)]).size} bytes`;
  }

  function applyLanguage() {
    const t = I18N[state.lang];
    document.documentElement.lang = state.lang === 'bn' ? 'bn' : 'en';
    $('app-title').textContent = t.title; $('app-subtitle').textContent = t.subtitle;
    $('voice-label').textContent = state.voiceEnabled ? t.voiceOn : t.voiceOff;
    $('voice-icon').textContent = state.voiceEnabled ? '🔊' : '🔇';
    $('btn-voice').setAttribute('aria-pressed', String(state.voiceEnabled));
    $('consent-text').innerHTML = t.consentHtml; $('btn-consent').textContent = t.consentBtn;
    $('tab-scan').textContent = t.tabScan; $('tab-lab').textContent = t.tabLab; $('tab-queue-label').textContent = t.tabQueue;
    $('src-sim').textContent = t.srcSim; $('src-cam').textContent = t.srcCam; $('lbl-algo').textContent = t.lblAlgo;
    const algoSel = $('algo-select');
    algoSel.options[0].text = t.algoFusion; algoSel.options[1].text = t.algoPos; algoSel.options[2].text = t.algoChrom; algoSel.options[3].text = t.algoGreen;
    $('btn-start-scan').textContent = state.scanning ? t.btnCancel : t.btnStart(state.scanDuration);
    $('btn-reset').textContent = t.btnReset; $('lbl-scenario').textContent = t.lblScenario;
    const toneSel = $('sim-tone');
    toneSel.options[0].text = t.toneFair; toneSel.options[1].text = t.toneMed; toneSel.options[2].text = t.toneDeep;
    $('lbl-hr').textContent = t.lblHr; $('lbl-rr').textContent = t.lblRr; $('lbl-sqi').textContent = t.lblSqi;
    $('lbl-bvp').textContent = t.lblBvp; $('lbl-q-snr').textContent = t.lblQSnr; $('lbl-q-light').textContent = t.lblQLight;
    $('lbl-q-motion').textContent = t.lblQMotion; $('lbl-q-flicker').textContent = t.lblQFlicker;
    $('lbl-hrv-title').textContent = t.lblHrvTitle;
    $('lbl-triage-title').textContent = t.lblTriage; $('lbl-patient-id').textContent = t.lblPatientId;
    $('lbl-age-group').textContent = t.lblAge; $('lbl-ref-ox').textContent = t.lblRefOx;
    const ageSel = $('input-age');
    ageSel.options[0].text = t.age1; ageSel.options[1].text = t.age2; ageSel.options[2].text = t.age3;
    $('sym-fever').textContent = t.symFever; $('sym-cough').textContent = t.symCough;
    $('sym-breathless').textContent = t.symBreathless; $('sym-dizziness').textContent = t.symDizziness;
    $('sym-exertion').textContent = t.symExertion;
    $('btn-save-record').textContent = t.btnSave; $('btn-copy-json').textContent = t.btnCopy;
    $('btn-copy-fhir').textContent = t.btnCopyFhir;
    const scMap = { daylight: t.scDaylight, postwalk: t.scPostwalk, motion: t.scMotion, flicker: t.scFlicker };
    document.querySelectorAll('.sc-btn').forEach((b) => { b.textContent = scMap[b.dataset.scenario]; });
    // Signal Lab
    $('lbl-fft-title').textContent = t.fftTitle; $('lbl-fft-desc').textContent = t.fftDesc;
    $('lbl-compare-title').textContent = t.compareTitle;
    $('th-algo').textContent = t.thAlgo; $('th-hr').textContent = t.thHr; $('th-rr').textContent = t.thRr;
    $('th-snr').textContent = t.thSnr; $('th-sqi').textContent = t.thSqi; $('th-status').textContent = t.thStatus;
    $('lbl-diag-title').textContent = t.diagTitle;
    $('lbl-d-luma').textContent = t.dLuma; $('lbl-d-fps').textContent = t.dFps;
    $('lbl-d-motion').textContent = t.dMotion; $('lbl-d-flicker').textContent = t.dFlicker;
    $('lbl-flicker-note').innerHTML = t.flickerNote; $('lbl-rr-wave').textContent = t.rrWaveTitle;
    // Queue
    $('lbl-queue-title').textContent = t.queueTitle; $('lbl-queue-desc').textContent = t.queueDesc;
    $('btn-seed-val').textContent = t.btnSeedVal; $('btn-export-json').textContent = t.btnExportJson;
    $('btn-export-csv').textContent = t.btnExportCsv; $('btn-mark-synced').textContent = t.btnMarkSynced;
    $('btn-clear-queue').textContent = t.btnClear;
    $('lbl-st-total').textContent = t.stTotal; $('lbl-st-pending').textContent = t.stPending;
    $('lbl-st-paired').textContent = t.stPaired; $('lbl-st-mae').textContent = t.stMae;
    const fMap = { all: t.fAll, pending: t.fPending, paired: t.fPaired, review: t.fReview };
    document.querySelectorAll('.filter-btn').forEach((b) => { b.textContent = fMap[b.dataset.filter]; });
    $('qth-time').textContent = t.qthTime; $('qth-ref').textContent = t.qthRef; $('qth-hrrr').textContent = t.qthHrrr;
    $('qth-ox').textContent = t.qthOx; $('qth-sqi').textContent = t.qthSqi; $('qth-flag').textContent = t.qthFlag; $('qth-sync').textContent = t.qthSync;
    $('lbl-ba-title').textContent = t.baTitle; $('lbl-payload-title').textContent = t.payloadTitle;
    $('footer-note').textContent = t.footer;

    $('lang-en').classList.toggle('active', state.lang === 'en');
    $('lang-bn').classList.toggle('active', state.lang === 'bn');
    updateUI();
    renderQueue();
  }

  function updateSourceUI() {
    $('src-sim').classList.toggle('active', state.source === 'sim');
    $('src-cam').classList.toggle('active', state.source === 'cam');
    $('sim-controls').classList.toggle('hidden', state.source !== 'sim');
  }

  function downloadFile(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  }

  function loadDemoValidationSet() {
    const samples = [
      ['BD-VAL-01', '18-39', 72, 73, 15, 44, 94, 'ROUTINE'],
      ['BD-VAL-02', '18-39', 68, 67, 14, 51, 96, 'ROUTINE'],
      ['BD-VAL-03', '40-59', 84, 86, 16, 36, 88, 'ROUTINE'],
      ['BD-VAL-04', '40-59', 79, 77, 15, 39, 81, 'ROUTINE'],
      ['BD-VAL-05', '60+',   91, 94, 18, 28, 74, 'ROUTINE'],
      ['BD-VAL-06', '18-39', 108, 106, 22, 22, 91, 'FOLLOW_UP'],
      ['BD-VAL-07', '40-59', 64, 65, 13, 56, 93, 'ROUTINE'],
      ['BD-VAL-08', '60+',   76, 80, 17, null, 63, 'ROUTINE'],
    ];
    const now = Date.now();
    samples.forEach(([ref, age, ox, est, rr, rmssd, sqi, flag], i) => {
      state.queue.push({
        schema: 'shastoscan.bd.triage.v2',
        id: 'DEMO-' + (now + i).toString(36).toUpperCase(),
        timestamp: new Date(now - (samples.length - i) * 60000).toISOString(),
        patient_ref: ref,
        age_group: age,
        source: 'demo_validation',
        algorithm: 'FUSION',
        fusion_state: 'consensus',
        symptoms: flag === 'FOLLOW_UP' ? ['fever'] : [],
        vitals: { hr_bpm: est, rr_bpm: rr, hrv_rmssd_ms: rmssd, hrv_sdnn_ms: rmssd ? Math.round(rmssd * 1.15) : null, sqi, snr_db: Number((sqi / 7 - 2).toFixed(1)), confidence: sqi >= 68 ? 'high' : 'medium' },
        validation: { ref_oximeter_bpm: ox, abs_error_bpm: Math.abs(est - ox) },
        environment: { avg_luma: 132, measured_fps: 29.8, flicker_severity: 0.14, motion_index: 0.08, skin_ratio: 0.91, issue_code: 'ok' },
        triage_flag: flag,
        triage_reasons: flag === 'FOLLOW_UP' ? ['hr_elevated', 'rr_elevated', 'fever_tachycardia'] : ['typical_range'],
        privacy: { raw_video_stored: false, cloud_video_upload: false, on_device_only: true },
        synced: i < 3,
      });
    });
    persistQueue();
    renderQueue();
  }

  // Event bindings
  $('lang-en').addEventListener('click', () => { state.lang = 'en'; applyLanguage(); });
  $('lang-bn').addEventListener('click', () => { state.lang = 'bn'; applyLanguage(); });
  $('btn-voice').addEventListener('click', () => {
    state.voiceEnabled = !state.voiceEnabled;
    applyLanguage();
    if (state.voiceEnabled) speak(I18N[state.lang].voiceOnMsg);
  });
  $('btn-consent').addEventListener('click', () => $('consent-banner').classList.add('hidden'));

  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.tab;
      document.querySelectorAll('.tab').forEach((b) => {
        const act = b.dataset.tab === state.activeTab;
        b.classList.toggle('active', act);
        b.setAttribute('aria-selected', String(act));
      });
      ['scan', 'lab', 'queue'].forEach((id) => $(`panel-${id}`).classList.toggle('hidden', id !== state.activeTab));
      if (state.activeTab === 'lab') runAnalysis();
      if (state.activeTab === 'queue') renderQueue();
      if (state.activeTab === 'scan') drawCaptureViewport();
    });
  });

  $('src-sim').addEventListener('click', () => { stopCamera(); $('cam-error').classList.add('hidden'); state.source = 'sim'; state.frozenResult = null; updateSourceUI(); seedSimulatorBuffer(); });
  $('src-cam').addEventListener('click', () => { state.frozenResult = null; startCamera(); });
  $('algo-select').addEventListener('change', (e) => {
    state.algorithm = e.target.value;
    if (state.lastCompare && state.lastCompare[state.algorithm]) { state.lastAnalysis = state.lastCompare[state.algorithm]; updateUI(); }
  });
  $('sim-tone').addEventListener('change', (e) => { state.skinTone = e.target.value; state.frozenResult = null; seedSimulatorBuffer(); });
  document.querySelectorAll('.sc-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.scenario = btn.dataset.scenario; state.frozenResult = null;
      document.querySelectorAll('.sc-btn').forEach((b) => b.classList.toggle('active', b.dataset.scenario === state.scenario));
      seedSimulatorBuffer();
    });
  });
  $('scan-duration').addEventListener('change', (e) => { state.scanDuration = Number(e.target.value); if (!state.scanning) applyLanguage(); });
  $('btn-start-scan').addEventListener('click', () => {
    if (state.scanning) { state.scanning = false; state.scanSnapshots = []; applyLanguage(); return; }
    state.frozenResult = null; state.scanSnapshots = []; state.scanning = true; state.scanStartMs = performance.now();
    speak(I18N[state.lang].voiceStart); applyLanguage();
  });
  $('btn-reset').addEventListener('click', () => {
    state.scanning = false; state.frozenResult = null; state.scanSnapshots = [];
    if (state.source === 'sim') seedSimulatorBuffer(); else state.samples = [];
    applyLanguage();
  });
  $('input-ref-ox').addEventListener('input', updateUI);
  $('btn-save-record').addEventListener('click', () => {
    const res = state.frozenResult || state.lastAnalysis;
    if (!res || !res.ready) return;
    state.queue.push(buildPayload(res)); persistQueue(); renderQueue();
    const pid = $('input-patient-id');
    const m = pid.value.match(/^(.*?)(\d+)$/);
    if (m) pid.value = m[1] + String(Number(m[2]) + 1).padStart(m[2].length, '0');
    $('save-toast').textContent = I18N[state.lang].savedOk;
    $('save-toast').classList.remove('hidden');
    setTimeout(() => $('save-toast').classList.add('hidden'), 1800);
  });
  $('btn-copy-json').addEventListener('click', async () => {
    const res = state.frozenResult || state.lastAnalysis;
    if (!res || !res.ready) return;
    const ok = await copyTextSafe(JSON.stringify(buildPayload(res), null, 2));
    const t = I18N[state.lang];
    $('btn-copy-json').textContent = ok ? t.copiedOk : t.copyFail;
    setTimeout(() => { $('btn-copy-json').textContent = I18N[state.lang].btnCopy; }, 1600);
  });

  $('btn-copy-fhir').addEventListener('click', async () => {
    const res = state.frozenResult || state.lastAnalysis;
    if (!res || !res.ready) return;
    const bundle = window.RPPGDsp.buildFhirBundle(buildPayload(res));
    const ok = await copyTextSafe(JSON.stringify(bundle, null, 2));
    const t = I18N[state.lang];
    $('btn-copy-fhir').textContent = ok ? t.copiedOk : t.copyFail;
    setTimeout(() => { $('btn-copy-fhir').textContent = I18N[state.lang].btnCopyFhir; }, 1600);
  });

  $('symptom-row').addEventListener('change', (e) => {
    const cb = e.target.closest('input[data-sym]');
    if (!cb) return;
    state.symptoms[cb.dataset.sym] = cb.checked;
    const chip = cb.closest('.sym-chip');
    if (chip) chip.classList.toggle('checked', cb.checked);
    updateUI();
  });

  document.querySelectorAll('.filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.queueFilter = btn.dataset.filter;
      document.querySelectorAll('.filter-btn').forEach((b) => b.classList.toggle('active', b.dataset.filter === state.queueFilter));
      renderQueue();
    });
  });

  $('queue-tbody').addEventListener('click', (e) => {
    const delBtn = e.target.closest('.row-del');
    if (!delBtn) return;
    const id = delBtn.dataset.delId;
    state.queue = state.queue.filter((r) => r.id !== id);
    persistQueue();
    renderQueue();
  });

  $('btn-seed-val').addEventListener('click', loadDemoValidationSet);
  $('btn-export-json').addEventListener('click', () => downloadFile('shastoscan_bd_queue.json', JSON.stringify(state.queue, null, 2), 'application/json'));
  $('btn-export-csv').addEventListener('click', () => {
    const header = ['id', 'timestamp', 'patient_ref', 'age_group', 'source', 'algorithm', 'fusion_state', 'hr_bpm', 'rr_bpm', 'hrv_rmssd_ms', 'hrv_sdnn_ms', 'ref_oximeter_bpm', 'abs_error_bpm', 'sqi', 'snr_db', 'confidence', 'avg_luma', 'flicker_severity', 'skin_ratio', 'triage_flag', 'triage_reasons', 'synced'];
    const rows = state.queue.map((r) => [
      r.id, r.timestamp, r.patient_ref, r.age_group, r.source, r.algorithm, r.fusion_state ?? '',
      r.vitals.hr_bpm ?? '', r.vitals.rr_bpm ?? '',
      r.vitals.hrv_rmssd_ms ?? '', r.vitals.hrv_sdnn_ms ?? '',
      r.validation ? r.validation.ref_oximeter_bpm : '',
      r.validation ? (r.validation.abs_error_bpm ?? '') : '',
      r.vitals.sqi, r.vitals.snr_db, r.vitals.confidence,
      r.environment.avg_luma, r.environment.flicker_severity, r.environment.skin_ratio ?? '',
      r.triage_flag, Array.isArray(r.triage_reasons) ? r.triage_reasons.join('|') : '', r.synced,
    ].map(csvCell).join(','));
    downloadFile('shastoscan_bd_validation.csv', [header.join(','), ...rows].join('\n'), 'text/csv');
  });
  $('btn-mark-synced').addEventListener('click', () => { state.queue = state.queue.map((r) => ({ ...r, synced: true })); persistQueue(); renderQueue(); });
  $('btn-clear-queue').addEventListener('click', () => { state.queue = []; persistQueue(); renderQueue(); });

  window.addEventListener('resize', () => {
    if (state.activeTab === 'scan') drawCaptureViewport();
    updateUI();
    if (state.activeTab === 'queue') drawBlandAltman(window.RPPGDsp.computeValidationStats(state.queue));
  });

  document.addEventListener('visibilitychange', () => {
    state.paused = document.hidden;
    if (!state.paused) lastFrameMs = performance.now();
  });

  let lastFrameMs = 0, lastAnalyzeMs = 0;
  function tick(now) {
    if (!state.paused && now - lastFrameMs >= 32) {
      const dt = lastFrameMs ? Math.max(16, Math.min(66, now - lastFrameMs)) : 33.33;
      lastFrameMs = now;
      if (!state.frozenResult) {
        if (state.source === 'sim') state.samples.push(state.sim.step(dt));
        else if (state.source === 'cam') {
          const s = sampleVideoFrame($('video-el'), now);
          if (s) state.samples.push(s);
        }
        if (state.samples.length > state.maxSamples) state.samples.splice(0, state.samples.length - state.maxSamples);
      }
      if (state.activeTab === 'scan') drawCaptureViewport();
      if (state.scanning && (now - state.scanStartMs) / 1000 >= state.scanDuration) {
        state.scanning = false;
        runAnalysis();
        const agg = window.RPPGDsp.aggregateScan(state.scanSnapshots, state.lastAnalysis);
        if (agg && agg.ready) state.frozenResult = agg;
        speak(I18N[state.lang].voiceDone);
        applyLanguage();
      }
    }
    if (!state.paused && !state.frozenResult && now - lastAnalyzeMs >= 420) {
      lastAnalyzeMs = now;
      runAnalysis();
    }
    requestAnimationFrame(tick);
  }

  seedSimulatorBuffer();
  applyLanguage();
  requestAnimationFrame(tick);
})();
