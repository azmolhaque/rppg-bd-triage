#!/usr/bin/env node
/**
 * ShastoScan BD v2.0 — Automated DSP, Fusion, HRV, Triage & FHIR Test Suite
 * Run: node test_dsp.js
 */
'use strict';

const assert = require('assert');
const Dsp = require('./dsp.js');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS [${passed}] ${name}`);
}

test('FUSION consensus across fair, medium (South Asian), and deep skin tones (daylight)', () => {
  for (const tone of ['fair', 'medium', 'deep']) {
    const sim = Dsp.createSimulator({ hrBpm: 74, rrBpm: 15, skinTone: tone, scenario: 'daylight' });
    const samples = Array.from({ length: 480 }, () => sim.step(33.33));
    const res = Dsp.analyze(samples, { algorithm: 'FUSION', fs: 30 });
    assert.strictEqual(res.ready, true);
    assert.strictEqual(res.fusionState, 'consensus', `${tone} expected consensus, got ${res.fusionState}`);
    assert(Math.abs(res.hrBpmExact - 74) < 1.5, `${tone} HR=${res.hrBpmExact}`);
    assert(Math.abs(res.rrBpmExact - 15) < 1.0, `${tone} RR=${res.rrBpmExact}`);
    assert.strictEqual(res.confidence, 'high');
    assert.strictEqual(res.hrv.hrvReady, true, `${tone} HRV should be ready at 16s high-SQI`);
    assert(res.hrv.rmssdMs >= 10 && res.hrv.rmssdMs <= 200, `${tone} RMSSD out of bounds: ${res.hrv.rmssdMs}`);
  }
});

test('FUSION rejects motion artifacts on deep skin tone while raw GREEN fails', () => {
  const sim = Dsp.createSimulator({ skinTone: 'deep', scenario: 'motion' });
  const samples = Array.from({ length: 450 }, () => sim.step(33.33));
  const fusion = Dsp.analyze(samples, { algorithm: 'FUSION', fs: 30 });
  const green = Dsp.analyze(samples, { algorithm: 'GREEN', fs: 30 });
  assert(Math.abs(fusion.hrBpmExact - 78) < 1.5, `FUSION HR=${fusion.hrBpmExact}`);
  assert(Math.abs(green.hrBpmExact - 78) > 5, `Expected GREEN to suffer motion shift, got ${green.hrBpmExact}`);
  assert.strictEqual(fusion.issue, 'motion');
});

test('FUSION downgrades confidence cleanly on POS vs CHROM disagreement (>12 BPM)', () => {
  const fakePos = {
    ready: true, rrReady: true, algorithm: 'POS', durSec: 15, measuredFps: 30,
    hrBpm: 72, hrBpmExact: 72.0, rrBpm: 15, rrBpmExact: 15.0, snrDb: 1.5, rrSnrDb: 4,
    sqi: 75, confidence: 'high', issue: 'ok', avgLuma: 140, avgMotion: 0.05, avgSkinRatio: 0.9,
    flickerSeverity: 0.1, lastPulse: 0.2, normBvp: [], normResp: [], spectrumBins: [],
    components: { snr: 70, light: 100, motion: 100, flicker: 90, fps: 100 },
  };
  const fakeChrom = Object.assign({}, fakePos, { algorithm: 'CHROM', hrBpm: 96, hrBpmExact: 96.0, snrDb: 1.2 });
  const res = Dsp.analyze([], { algorithm: 'FUSION', precomputed: { POS: fakePos, CHROM: fakeChrom } });
  assert.strictEqual(res.fusionState, 'disagreement');
  assert.strictEqual(res.issue, 'disagreement');
  assert.strictEqual(res.confidence, 'retry');
  assert(res.sqi <= 48);
});

test('Harmonic-doubling guard prefers true fundamental over stronger 2x harmonic', () => {
  const fs = 30;
  const N = 450;
  const sig = [];
  for (let i = 0; i < N; i++) {
    const t = i / fs;
    // Fundamental 1.20 Hz (72 BPM) + slightly stronger 2nd harmonic 2.40 Hz (144 BPM)
    sig.push(0.8 * Math.sin(2 * Math.PI * 1.20 * t) + 1.0 * Math.sin(2 * Math.PI * 2.40 * t));
  }
  const spec = Dsp.estimateSpectrum(sig, fs, 0.7, 3.0, 1024, true);
  assert(Math.abs(spec.bpm - 72) < 2.5, `Expected fundamental ~72 BPM, got ${spec.bpm.toFixed(1)}`);
});

test('Dim + 50/100 Hz flicker caps SQI and flags lighting/flicker issue', () => {
  const sim = Dsp.createSimulator({ skinTone: 'medium', scenario: 'flicker' });
  const samples = Array.from({ length: 450 }, () => sim.step(33.33));
  const res = Dsp.analyze(samples, { algorithm: 'FUSION', fs: 30 });
  assert(res.sqi <= 62, `SQI should be capped under heavy flicker, got ${res.sqi}`);
  assert(res.confidence !== 'high');
  assert(['flicker', 'low_light'].includes(res.issue), `Unexpected issue: ${res.issue}`);
});

test('no_face skin-ratio gate rejects empty frame cleanly', () => {
  const sim = Dsp.createSimulator({ skinTone: 'medium', scenario: 'daylight' });
  const samples = Array.from({ length: 300 }, () => ({ ...sim.step(33.33), skinRatio: 0.03 }));
  const res = Dsp.analyze(samples, { algorithm: 'FUSION', fs: 30 });
  assert.strictEqual(res.issue, 'no_face');
  assert.strictEqual(res.confidence, 'retry');
  assert(res.sqi <= 24);
});

test('rrReady and hrvReady gate short captures honestly', () => {
  const sim = Dsp.createSimulator({ skinTone: 'medium', scenario: 'daylight' });
  const shortSamples = Array.from({ length: 195 }, () => sim.step(33.33)); // 6.5s
  const rShort = Dsp.analyze(shortSamples, { algorithm: 'FUSION', fs: 30 });
  assert.strictEqual(rShort.rrReady, false);
  assert.strictEqual(rShort.hrv.hrvReady, false);
});

test('Symptom-aware triage rules elevate urgent cases deterministically', () => {
  const normalRes = { ready: true, rrReady: true, hrBpm: 76, rrBpm: 15, confidence: 'high', issue: 'ok' };
  const t1 = Dsp.evaluateTriage(normalRes, {});
  assert.strictEqual(t1.level, 'ROUTINE');

  const fastRes = { ready: true, rrReady: true, hrBpm: 108, rrBpm: 23, confidence: 'high', issue: 'ok' };
  const t2 = Dsp.evaluateTriage(fastRes, { fever: true, cough: true });
  assert.strictEqual(t2.level, 'FOLLOW_UP');
  assert(t2.reasons.includes('fever_tachycardia'));

  const t3 = Dsp.evaluateTriage(fastRes, { breathless: true });
  assert.strictEqual(t3.level, 'URGENT');
  assert(t3.reasons.includes('breathless_with_vitals'));

  const retryRes = { ready: true, rrReady: false, hrBpm: 90, rrBpm: 16, confidence: 'retry', issue: 'motion' };
  assert.strictEqual(Dsp.evaluateTriage(retryRes, { breathless: true }).level, 'RETRY');
});

test('HL7 FHIR R4 Bundle includes valid LOINC codes (8867-4, 9279-1, 80404-7)', () => {
  const bundle = Dsp.buildFhirBundle({
    id: 'SS-TEST1',
    timestamp: '2026-12-30T07:00:00Z',
    patient_ref: 'BD-TM-999',
    algorithm: 'FUSION',
    triage_flag: 'ROUTINE',
    vitals: { hr_bpm: 74, rr_bpm: 15, hrv_rmssd_ms: 42, sqi: 92, confidence: 'high' },
  });
  assert.strictEqual(bundle.resourceType, 'Bundle');
  assert.strictEqual(bundle.type, 'collection');
  const codes = bundle.entry.map((e) => e.resource.code.coding[0].code);
  assert.deepStrictEqual(codes, ['8867-4', '9279-1', '80404-7']);
});

test('MAD-robust scan aggregation ignores transient outlier', () => {
  const snaps = [
    { ready: true, confidence: 'high', hrBpmExact: 74, rrBpmExact: 15, rrReady: true, sqi: 92, snrDb: 12 },
    { ready: true, confidence: 'high', hrBpmExact: 75, rrBpmExact: 15, rrReady: true, sqi: 90, snrDb: 11 },
    { ready: true, confidence: 'medium', hrBpmExact: 121, rrBpmExact: 25, rrReady: true, sqi: 44, snrDb: 1.5 },
    { ready: true, confidence: 'high', hrBpmExact: 74, rrBpmExact: 16, rrReady: true, sqi: 95, snrDb: 13 },
    { ready: true, confidence: 'retry', hrBpmExact: 145, rrBpmExact: 30, rrReady: true, sqi: 18, snrDb: -2 },
  ];
  const agg = Dsp.aggregateScan(snaps, snaps[0]);
  assert.strictEqual(agg.hrBpm, 74);
  assert.strictEqual(agg.confidence, 'high');
  assert(agg.hrJitterBpm <= 2.0, `Expected low MAD spread, got ${agg.hrJitterBpm}`);
  assert.strictEqual(agg.coveragePct, 80);
});

test('Validation statistics compute exact MAE, RMSE, Bias, and Bland-Altman LoA', () => {
  const recs = [
    { patient_ref: 'P1', vitals: { hr_bpm: 74 }, validation: { ref_oximeter_bpm: 72 } },
    { patient_ref: 'P2', vitals: { hr_bpm: 80 }, validation: { ref_oximeter_bpm: 82 } },
    { patient_ref: 'P3', vitals: { hr_bpm: 95 }, validation: { ref_oximeter_bpm: 91 } },
    { patient_ref: 'P4', vitals: { hr_bpm: 68 }, validation: { ref_oximeter_bpm: 68 } },
  ];
  const st = Dsp.computeValidationStats(recs);
  assert.strictEqual(st.count, 4);
  assert.strictEqual(st.mae, 2);
  assert.strictEqual(st.bias, 1);
  assert.strictEqual(st.rmse, 2.45);
  assert.strictEqual(st.within5Pct, 100);
});

console.log(`\nALL ${passed} TEST SUITES PASSED (ShastoScan BD v2.0).`);
