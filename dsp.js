/**
 * Edge rPPG Digital Signal Processing Engine (v2.0)
 * ------------------------------------------------
 * Zero-dependency, on-device signal pipeline tailored for telemedicine
 * pre-consult screening in Bangladesh:
 *   - Uniform timestamp resampling (handles variable FPS on budget Android)
 *   - Adaptive POS + CHROM Multi-Algorithm Fusion with disagreement safety gate
 *   - Harmonic-doubling guard in FFT spectral peak selection
 *   - Differential RIIV respiration extraction (with readiness gating >= 9s)
 *   - Strictly gated resting HRV trend estimation (RMSSD & SDNN via parabolic IBIs)
 *   - 50 Hz / 100 Hz Bangladesh AC mains LED flicker detection
 *   - Inclusive skin-pixel presence gate (rejects empty / non-face frames)
 *   - Transparent rule-based symptom-aware clinical triage engine
 *   - HL7 FHIR R4 Bundle generator (LOINC 8867-4, 9279-1, 80404-7)
 *   - SQI-weighted MAD-robust scan aggregation & Bland-Altman validation stats
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RPPGDsp = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const HR_MIN_HZ = 0.70; // 42 BPM
  const HR_MAX_HZ = 3.00; // 180 BPM
  const RR_MIN_HZ = 0.13; // 7.8 breaths/min
  const RR_MAX_HZ = 0.60; // 36 breaths/min

  function mean(arr) {
    if (!arr.length) return 0;
    let s = 0;
    for (let i = 0; i < arr.length; i++) s += arr[i];
    return s / arr.length;
  }

  function median(arr) {
    if (!arr.length) return 0;
    const sorted = arr.slice().sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function std(arr, mu) {
    if (arr.length < 2) return 0;
    const m = mu === undefined ? mean(arr) : mu;
    let s = 0;
    for (let i = 0; i < arr.length; i++) {
      const d = arr[i] - m;
      s += d * d;
    }
    return Math.sqrt(s / arr.length);
  }

  function weightedMedian(pairs) {
    const valid = pairs.filter((p) => Number.isFinite(p.value) && p.weight > 0);
    if (!valid.length) return null;
    valid.sort((a, b) => a.value - b.value);
    const totalW = valid.reduce((acc, p) => acc + p.weight, 0);
    let cum = 0;
    for (let i = 0; i < valid.length; i++) {
      cum += valid[i].weight;
      if (cum >= totalW * 0.5) return valid[i].value;
    }
    return valid[valid.length - 1].value;
  }

  function linearDetrend(arr) {
    const n = arr.length;
    if (n < 3) return arr.slice();
    const xMean = (n - 1) / 2;
    const yMean = mean(arr);
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      const dx = i - xMean;
      num += dx * (arr[i] - yMean);
      den += dx * dx;
    }
    const slope = den > 1e-12 ? num / den : 0;
    const intercept = yMean - slope * xMean;
    const out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = arr[i] - (slope * i + intercept);
    return out;
  }

  function applyHannWindow(arr) {
    const n = arr.length;
    const out = new Array(n);
    if (n <= 1) return arr.slice();
    for (let i = 0; i < n; i++) out[i] = arr[i] * 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    return out;
  }

  function nextPow2(n) {
    let p = 1;
    while (p < n) p <<= 1;
    return p;
  }

  function fft(re, im, inverse) {
    const n = re.length;
    let j = 0;
    for (let i = 1; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
        tmp = im[i]; im[i] = im[j]; im[j] = tmp;
      }
    }
    const sign = inverse ? 1 : -1;
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (sign * 2 * Math.PI) / len;
      const wlenRe = Math.cos(ang);
      const wlenIm = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let wRe = 1;
        let wIm = 0;
        const half = len >> 1;
        for (let k = 0; k < half; k++) {
          const uRe = re[i + k];
          const uIm = im[i + k];
          const vRe = re[i + k + half] * wRe - im[i + k + half] * wIm;
          const vIm = re[i + k + half] * wIm + im[i + k + half] * wRe;
          re[i + k] = uRe + vRe;
          im[i + k] = uIm + vIm;
          re[i + k + half] = uRe - vRe;
          im[i + k + half] = uIm - vIm;
          const nextWRe = wRe * wlenRe - wIm * wlenIm;
          wIm = wRe * wlenIm + wIm * wlenRe;
          wRe = nextWRe;
        }
      }
    }
    if (inverse) {
      for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
    }
  }

  function bandpassFilter(signal, fs, fLow, fHigh, taperHz) {
    const n = signal.length;
    if (n < 8) return signal.slice();
    const det = linearDetrend(signal);
    const N = nextPow2(Math.max(n * 2, 256));
    const re = new Float64Array(N);
    const im = new Float64Array(N);
    for (let i = 0; i < n; i++) re[i] = det[i];

    fft(re, im, false);
    const df = fs / N;
    const taper = taperHz !== undefined ? taperHz : Math.max(0.08, (fHigh - fLow) * 0.12);

    for (let k = 0; k < N; k++) {
      const f = k <= N / 2 ? k * df : (N - k) * df;
      let g = 1;
      if (f < fLow - taper || f > fHigh + taper) g = 0;
      else if (f < fLow) g = 0.5 * (1 - Math.cos(Math.PI * (f - (fLow - taper)) / taper));
      else if (f > fHigh) g = 0.5 * (1 + Math.cos(Math.PI * (f - fHigh) / taper));
      re[k] *= g;
      im[k] *= g;
    }

    fft(re, im, true);
    const out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = re[i];
    return out;
  }

  function resampleSamples(samples, targetFs) {
    if (samples.length < 16) return null;
    const t0 = samples[0].t;
    const tEnd = samples[samples.length - 1].t;
    const durSec = (tEnd - t0) / 1000;
    if (durSec < 4) return null;

    const n = Math.floor(durSec * targetFs);
    if (n < 32) return null;

    const r = new Array(n);
    const g = new Array(n);
    const b = new Array(n);
    const dtMs = 1000 / targetFs;

    let srcIdx = 0;
    for (let i = 0; i < n; i++) {
      const targetT = t0 + i * dtMs;
      while (srcIdx < samples.length - 2 && samples[srcIdx + 1].t < targetT) srcIdx++;
      const s0 = samples[srcIdx];
      const s1 = samples[Math.min(srcIdx + 1, samples.length - 1)];
      const span = s1.t - s0.t;
      const frac = span > 1e-6 ? Math.max(0, Math.min(1, (targetT - s0.t) / span)) : 0;
      r[i] = s0.r + (s1.r - s0.r) * frac;
      g[i] = s0.g + (s1.g - s0.g) * frac;
      b[i] = s0.b + (s1.b - s0.b) * frac;
    }

    const intervals = [];
    for (let i = 1; i < samples.length; i++) {
      const d = samples[i].t - samples[i - 1].t;
      if (d > 2 && d < 500) intervals.push(d);
    }
    const avgDt = intervals.length ? mean(intervals) : 33.3;
    const measuredFps = 1000 / avgDt;
    const jitterRatio = avgDt > 0 ? std(intervals, avgDt) / avgDt : 0;

    return { r, g, b, fs: targetFs, durSec, measuredFps, jitterRatio };
  }

  function extractPOSWindow(r, g, b, start, len) {
    let mR = 0, mG = 0, mB = 0;
    for (let i = 0; i < len; i++) {
      mR += r[start + i];
      mG += g[start + i];
      mB += b[start + i];
    }
    mR = mR / len || 1; mG = mG / len || 1; mB = mB / len || 1;
    const s1 = new Array(len);
    const s2 = new Array(len);
    for (let i = 0; i < len; i++) {
      const rn = r[start + i] / mR;
      const gn = g[start + i] / mG;
      const bn = b[start + i] / mB;
      s1[i] = gn - bn;
      s2[i] = gn + bn - 2 * rn;
    }
    const sd2 = std(s2);
    const alpha = sd2 > 1e-8 ? std(s1) / sd2 : 0;
    const h = new Array(len);
    let mh = 0;
    for (let i = 0; i < len; i++) { h[i] = s1[i] + alpha * s2[i]; mh += h[i]; }
    mh /= len;
    for (let i = 0; i < len; i++) h[i] -= mh;
    return h;
  }

  function extractPOS(r, g, b, fs) {
    const N = r.length;
    const l = Math.max(16, Math.round(1.6 * fs));
    if (N <= l) return extractPOSWindow(r, g, b, 0, N);
    const H = new Float64Array(N);
    const W = new Float64Array(N);
    for (let t = 0; t <= N - l; t++) {
      const seg = extractPOSWindow(r, g, b, t, l);
      for (let k = 0; k < l; k++) { H[t + k] += seg[k]; W[t + k] += 1; }
    }
    const out = new Array(N);
    for (let i = 0; i < N; i++) out[i] = W[i] > 0 ? H[i] / W[i] : 0;
    return out;
  }

  function extractCHROM(r, g, b, fs) {
    const N = r.length;
    const l = Math.max(16, Math.round(1.6 * fs));
    const H = new Float64Array(N);
    const W = new Float64Array(N);
    const winLen = Math.min(N, l);
    const step = Math.max(1, Math.round(winLen * 0.5));
    const starts = [];
    for (let start = 0; start <= N - winLen; start += step) starts.push(start);
    if (starts.length && starts[starts.length - 1] !== N - winLen) starts.push(N - winLen);

    for (const start of starts) {
      let mR = 0, mG = 0, mB = 0;
      for (let i = 0; i < winLen; i++) {
        mR += r[start + i]; mG += g[start + i]; mB += b[start + i];
      }
      mR = mR / winLen || 1; mG = mG / winLen || 1; mB = mB / winLen || 1;
      const xs = new Array(winLen);
      const ys = new Array(winLen);
      for (let i = 0; i < winLen; i++) {
        const rn = r[start + i] / mR;
        const gn = g[start + i] / mG;
        const bn = b[start + i] / mB;
        xs[i] = 3 * rn - 2 * gn;
        ys[i] = 1.5 * rn + gn - 1.5 * bn;
      }
      const xf = bandpassFilter(xs, fs, HR_MIN_HZ, HR_MAX_HZ, 0.12);
      const yf = bandpassFilter(ys, fs, HR_MIN_HZ, HR_MAX_HZ, 0.12);
      const sdy = std(yf);
      const alpha = sdy > 1e-8 ? std(xf) / sdy : 0;
      for (let i = 0; i < winLen; i++) {
        const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winLen - 1))) + 1e-4;
        H[start + i] += w * (xf[i] - alpha * yf[i]);
        W[start + i] += w;
      }
    }
    const out = new Array(N);
    for (let i = 0; i < N; i++) out[i] = W[i] > 0 ? H[i] / W[i] : 0;
    return out;
  }

  function extractGREEN(g) {
    const mg = mean(g) || 1;
    return linearDetrend(g.map((v) => -(v / mg - 1)));
  }

  /**
   * Zero-padded power spectrum with parabolic peak interpolation
   * and optional harmonic-doubling guard (for cardiac HR band).
   */
  function estimateSpectrum(signal, fs, fMin, fMax, padSize, guardHarmonic) {
    const N = padSize || Math.max(1024, nextPow2(signal.length * 4));
    const windowed = applyHannWindow(linearDetrend(signal));
    const re = new Float64Array(N);
    const im = new Float64Array(N);
    for (let i = 0; i < windowed.length; i++) re[i] = windowed[i];
    fft(re, im, false);

    const df = fs / N;
    const half = Math.floor(N / 2);
    const power = new Array(half);
    for (let k = 0; k < half; k++) power[k] = re[k] * re[k] + im[k] * im[k];

    const kMin = Math.max(1, Math.floor(fMin / df));
    const kMax = Math.min(half - 2, Math.ceil(fMax / df));

    let peakIdx = kMin;
    let peakVal = -1;
    for (let k = kMin; k <= kMax; k++) {
      if (power[k] > peakVal) { peakVal = power[k]; peakIdx = k; }
    }

    // Harmonic-doubling guard: if peak is near 2x a strong fundamental in band, prefer fundamental
    if (guardHarmonic) {
      const halfHz = (peakIdx * df) / 2;
      if (halfHz >= fMin + 0.05) {
        const hkMin = Math.max(kMin, Math.floor((halfHz - 0.12) / df));
        const hkMax = Math.min(kMax, Math.ceil((halfHz + 0.12) / df));
        let subIdx = hkMin;
        let subVal = -1;
        for (let k = hkMin; k <= hkMax; k++) {
          if (power[k] > subVal) { subVal = power[k]; subIdx = k; }
        }
        if (subVal >= peakVal * 0.38) {
          peakIdx = subIdx;
          peakVal = subVal;
        }
      }
    }

    const pL = power[peakIdx - 1] || 0;
    const pC = power[peakIdx] || 0;
    const pR = power[peakIdx + 1] || 0;
    const denom = pL - 2 * pC + pR;
    const delta = Math.abs(denom) > 1e-12 ? Math.max(-0.5, Math.min(0.5, 0.5 * (pL - pR) / denom)) : 0;
    const peakHz = (peakIdx + delta) * df;

    let sigPower = 0;
    let noisePower = 0;
    for (let k = kMin; k <= kMax; k++) {
      const f = k * df;
      const nearFund = Math.abs(f - peakHz) <= 0.14;
      const nearHarm = Math.abs(f - 2 * peakHz) <= 0.16 && 2 * peakHz <= fMax;
      if (nearFund || nearHarm) sigPower += power[k];
      else noisePower += power[k];
    }
    const snrDb = noisePower > 1e-12 ? 10 * Math.log10(Math.max(1e-12, sigPower) / noisePower) : 20;

    return { power, df, half, peakHz, bpm: peakHz * 60, snrDb, peakVal };
  }

  /**
   * Strictly gated resting HRV (RMSSD & SDNN) using parabolic-interpolated
   * systolic BVP peaks and outlier-rejected inter-beat intervals (IBIs).
   */
  function estimateHRV(bvp, fs, expectedHrBpm, confidence, measuredFps, durSec) {
    const empty = { hrvReady: false, rmssdMs: null, sdnnMs: null, meanIbiMs: null, beatCount: 0 };
    if (!bvp || bvp.length < Math.round(fs * 10) || !Number.isFinite(expectedHrBpm) || expectedHrBpm <= 0) {
      return empty;
    }

    const expectedPeriodSamples = (60 / expectedHrBpm) * fs;
    const minDist = Math.max(8, Math.round(expectedPeriodSamples * 0.62));
    const ampStd = std(bvp);
    const minHeight = ampStd * 0.35;

    // Detect local maxima with sub-sample parabolic refinement
    const peakTimesMs = [];
    let lastPeakIdx = -minDist;
    for (let i = 2; i < bvp.length - 2; i++) {
      if (bvp[i] > bvp[i - 1] && bvp[i] >= bvp[i + 1] && bvp[i] > minHeight) {
        if (i - lastPeakIdx < minDist) {
          if (peakTimesMs.length && bvp[i] > bvp[lastPeakIdx]) {
            const pL = bvp[i - 1], pC = bvp[i], pR = bvp[i + 1];
            const den = pL - 2 * pC + pR;
            const d = Math.abs(den) > 1e-12 ? Math.max(-0.5, Math.min(0.5, 0.5 * (pL - pR) / den)) : 0;
            peakTimesMs[peakTimesMs.length - 1] = ((i + d) / fs) * 1000;
            lastPeakIdx = i;
          }
          continue;
        }
        const pL = bvp[i - 1], pC = bvp[i], pR = bvp[i + 1];
        const den = pL - 2 * pC + pR;
        const d = Math.abs(den) > 1e-12 ? Math.max(-0.5, Math.min(0.5, 0.5 * (pL - pR) / den)) : 0;
        peakTimesMs.push(((i + d) / fs) * 1000);
        lastPeakIdx = i;
      }
    }

    if (peakTimesMs.length < 6) return empty;
    const rawIbis = [];
    for (let i = 1; i < peakTimesMs.length; i++) {
      const ibi = peakTimesMs[i] - peakTimesMs[i - 1];
      if (ibi >= 330 && ibi <= 1500) rawIbis.push(ibi);
    }
    if (rawIbis.length < 5) return empty;

    const medIbi = median(rawIbis);
    const cleanIbis = rawIbis.filter((x) => Math.abs(x - medIbi) / medIbi <= 0.25);
    if (cleanIbis.length < 8) {
      return { hrvReady: false, rmssdMs: null, sdnnMs: null, meanIbiMs: Math.round(medIbi), beatCount: cleanIbis.length };
    }

    const sdnnMs = std(cleanIbis);
    let sqDiffSum = 0;
    for (let i = 1; i < cleanIbis.length; i++) {
      const d = cleanIbis[i] - cleanIbis[i - 1];
      sqDiffSum += d * d;
    }
    const rmssdMs = Math.sqrt(sqDiffSum / (cleanIbis.length - 1));
    const hrvReady = confidence === 'high' && durSec >= 12.0 && measuredFps >= 24;

    return {
      hrvReady,
      rmssdMs: hrvReady ? Math.round(Math.min(200, Math.max(5, rmssdMs))) : null,
      sdnnMs: hrvReady ? Math.round(Math.min(220, Math.max(5, sdnnMs))) : null,
      meanIbiMs: Math.round(mean(cleanIbis)),
      beatCount: cleanIbis.length,
    };
  }

  function estimateFlickerScore(r, g, b, fs) {
    const N = Math.min(r.length, 300);
    if (N < 60) return 0;
    const lum = new Array(N);
    const start = r.length - N;
    for (let i = 0; i < N; i++) {
      lum[i] = 0.299 * r[start + i] + 0.587 * g[start + i] + 0.114 * b[start + i];
    }
    const spec = estimateSpectrum(lum, fs, 0.5, Math.min(14.5, fs * 0.48), 512, false);
    const kMin = Math.floor(4.5 / spec.df);
    const kMax = Math.min(spec.half - 1, Math.ceil(13.5 / spec.df));
    let hfPower = 0;
    let basePower = 0;
    for (let k = Math.floor(0.7 / spec.df); k <= Math.ceil(3.0 / spec.df); k++) basePower += spec.power[k] || 0;
    for (let k = kMin; k <= kMax; k++) hfPower += spec.power[k] || 0;
    const ratio = basePower > 1e-12 ? hfPower / basePower : 0;
    return Math.max(0, Math.min(1, (ratio - 0.35) / 2.2));
  }

  function analyzeSingle(samples, algo, targetFs) {
    const resampled = resampleSamples(samples, targetFs);
    if (!resampled) {
      return { ready: false, progress: Math.min(1, samples.length / (targetFs * 5)) };
    }

    const { r, g, b, fs, durSec, measuredFps, jitterRatio } = resampled;

    let rawBvp;
    if (algo === 'CHROM') rawBvp = extractCHROM(r, g, b, fs);
    else if (algo === 'GREEN') rawBvp = extractGREEN(g);
    else rawBvp = extractPOS(r, g, b, fs);

    const bvp = bandpassFilter(rawBvp, fs, HR_MIN_HZ, HR_MAX_HZ, 0.14);
    const hrSpec = estimateSpectrum(bvp, fs, HR_MIN_HZ, HR_MAX_HZ, 1024, true);

    const mr = mean(r) || 1;
    const mg = mean(g) || 1;
    const mb = mean(b) || 1;
    const riiv = g.map((v, i) => -(v / mg - 0.55 * (r[i] / mr) - 0.45 * (b[i] / mb)));
    const respWave = bandpassFilter(riiv, fs, RR_MIN_HZ, RR_MAX_HZ, 0.05);
    const rrSpec = estimateSpectrum(respWave, fs, RR_MIN_HZ, RR_MAX_HZ, 1024, false);
    const rrReady = durSec >= 9.0;

    const recentCount = Math.min(samples.length, Math.round(Math.max(10, measuredFps) * 8));
    const recent = samples.slice(-recentCount);
    const avgLuma = mean(recent.map((s) => (s.luma !== undefined ? s.luma : 0.299 * s.r + 0.587 * s.g + 0.114 * s.b)));
    const avgMotion = mean(recent.map((s) => s.motion || 0));
    const skinVals = recent.filter((s) => typeof s.skinRatio === 'number').map((s) => s.skinRatio);
    const avgSkinRatio = skinVals.length ? mean(skinVals) : 1.0;
    const flickerSeverity = estimateFlickerScore(r, g, b, fs);

    const snrScore = Math.max(0, Math.min(100, ((hrSpec.snrDb + 4.5) / 13.5) * 100));
    let lightScore = 100;
    if (avgLuma < 55) lightScore = Math.max(8, (avgLuma / 55) * 60);
    else if (avgLuma > 222) lightScore = Math.max(12, ((255 - avgLuma) / 33) * 70);
    else if (avgLuma < 85) lightScore = 60 + ((avgLuma - 55) / 30) * 40;

    const motionScore = Math.max(0, Math.min(100, (1 - Math.max(0, avgMotion - 0.06) / 0.5) * 100));
    const fpsScore = Math.max(0, Math.min(100, (1 - Math.max(0, jitterRatio - 0.08) / 0.35) * 100));
    const flickerScore = Math.max(0, Math.min(100, (1 - flickerSeverity) * 100));

    let rawSqi =
      snrScore * 0.42 +
      lightScore * 0.20 +
      motionScore * 0.20 +
      (fpsScore * 0.4 + flickerScore * 0.6) * 0.18;

    if (avgSkinRatio < 0.22) rawSqi = Math.min(rawSqi, 24);
    else if (avgLuma < 55 || avgLuma > 225) rawSqi = Math.min(rawSqi, 58);
    if (flickerSeverity > 0.65) rawSqi = Math.min(rawSqi, 62);
    if (avgMotion > 0.36) rawSqi = Math.min(rawSqi, 64);

    const sqi = Math.round(Math.max(0, Math.min(100, rawSqi)));

    let confidence = 'retry';
    if (avgSkinRatio >= 0.22 && sqi >= 68 && hrSpec.snrDb >= 1.0 && durSec >= 7) confidence = 'high';
    else if (avgSkinRatio >= 0.22 && sqi >= 42 && durSec >= 5.5) confidence = 'medium';

    let issue = 'ok';
    if (avgSkinRatio < 0.22) issue = 'no_face';
    else if (avgLuma < 55) issue = 'low_light';
    else if (avgLuma > 225) issue = 'bright_light';
    else if (avgMotion > 0.34) issue = 'motion';
    else if (flickerSeverity > 0.55) issue = 'flicker';
    else if (measuredFps < 18) issue = 'low_fps';
    else if (confidence === 'retry') issue = 'weak_signal';

    const hrv = estimateHRV(bvp, fs, hrSpec.bpm, confidence, measuredFps, durSec);

    const tailLen = Math.min(bvp.length, Math.round(fs * 8));
    const bvpTail = bvp.slice(-tailLen);
    const bvpSd = std(bvpTail) || 1;
    const normBvp = bvpTail.map((v) => Math.max(-3.5, Math.min(3.5, v / bvpSd)));
    const respTail = respWave.slice(-Math.min(respWave.length, Math.round(fs * 12)));
    const respSd = std(respTail) || 1;
    const normResp = respTail.map((v) => Math.max(-3, Math.min(3, v / respSd)));

    const spectrumBins = [];
    const kMin = Math.floor(HR_MIN_HZ / hrSpec.df);
    const kMax = Math.min(hrSpec.half - 1, Math.ceil(HR_MAX_HZ / hrSpec.df));
    let maxP = 1e-12;
    for (let k = kMin; k <= kMax; k++) if (hrSpec.power[k] > maxP) maxP = hrSpec.power[k];
    for (let k = kMin; k <= kMax; k++) spectrumBins.push({ bpm: k * hrSpec.df * 60, mag: hrSpec.power[k] / maxP });

    return {
      ready: true,
      rrReady,
      algorithm: algo,
      durSec,
      measuredFps: Number(measuredFps.toFixed(1)),
      hrBpm: Math.round(hrSpec.bpm),
      hrBpmExact: Number(hrSpec.bpm.toFixed(1)),
      rrBpm: Math.round(rrSpec.bpm),
      rrBpmExact: Number(rrSpec.bpm.toFixed(1)),
      snrDb: Number(hrSpec.snrDb.toFixed(1)),
      rrSnrDb: Number(rrSpec.snrDb.toFixed(1)),
      sqi,
      confidence,
      issue,
      avgLuma: Math.round(avgLuma),
      avgMotion: Number(avgMotion.toFixed(2)),
      avgSkinRatio: Number(avgSkinRatio.toFixed(2)),
      flickerSeverity: Number(flickerSeverity.toFixed(2)),
      lastPulse: Number((normBvp[normBvp.length - 1] || 0).toFixed(2)),
      hrv,
      normBvp,
      normResp,
      spectrumBins,
      components: {
        snr: Math.round(snrScore),
        light: Math.round(lightScore),
        motion: Math.round(motionScore),
        flicker: Math.round(flickerScore),
        fps: Math.round(fpsScore),
      },
    };
  }

  /**
   * Adaptive POS + CHROM consensus fusion.
   * Uses SNR weighting when both agree, and downgrades on strong disagreement.
   */
  function analyzeFusion(samples, targetFs, precomputed) {
    const pos = (precomputed && precomputed.POS) || analyzeSingle(samples, 'POS', targetFs);
    if (!pos.ready) return pos;
    const chrom = (precomputed && precomputed.CHROM) || analyzeSingle(samples, 'CHROM', targetFs);

    const diff = Math.abs(pos.hrBpmExact - chrom.hrBpmExact);
    const wPos = Math.pow(10, Math.max(-6, pos.snrDb) / 10);
    const wChr = Math.pow(10, Math.max(-6, chrom.snrDb) / 10);
    const primary = pos.snrDb >= chrom.snrDb ? pos : chrom;

    let hrExact = primary.hrBpmExact;
    let sqi = primary.sqi;
    let confidence = primary.confidence;
    let issue = primary.issue;
    let fusionState = 'best_snr';

    if (diff <= 5.0) {
      hrExact = (pos.hrBpmExact * wPos + chrom.hrBpmExact * wChr) / (wPos + wChr);
      fusionState = 'consensus';
      if (primary.issue === 'ok') sqi = Math.min(100, Math.round(Math.max(pos.sqi, chrom.sqi) + 3));
    } else if (diff <= 12.0) {
      hrExact = primary.hrBpmExact;
      fusionState = 'best_snr';
      sqi = Math.max(0, primary.sqi - 6);
    } else {
      fusionState = 'disagreement';
      sqi = Math.min(primary.sqi, 48);
      if (issue === 'ok') issue = 'disagreement';
      confidence = primary.snrDb >= 2.0 ? 'medium' : 'retry';
    }

    // Re-apply physical safety caps so fusion bonus never overrides darkness/no_face
    if (primary.avgSkinRatio < 0.22) { sqi = Math.min(sqi, 24); confidence = 'retry'; issue = 'no_face'; }
    else if (primary.avgLuma < 55 || primary.avgLuma > 225) { sqi = Math.min(sqi, 58); if (confidence === 'high') confidence = 'medium'; }
    if (primary.flickerSeverity > 0.65) { sqi = Math.min(sqi, 62); if (confidence === 'high') confidence = 'medium'; }
    if (primary.avgMotion > 0.36) { sqi = Math.min(sqi, 64); if (confidence === 'high') confidence = 'medium'; }

    if (fusionState !== 'disagreement') {
      if (primary.avgSkinRatio >= 0.22 && sqi >= 68 && primary.snrDb >= 1.0 && primary.durSec >= 7) confidence = 'high';
      else if (primary.avgSkinRatio >= 0.22 && sqi >= 42 && primary.durSec >= 5.5) confidence = 'medium';
      else confidence = 'retry';
    }

    const bestSnr = Number(Math.max(pos.snrDb, chrom.snrDb).toFixed(1));
    return Object.assign({}, primary, {
      algorithm: 'FUSION',
      fusionState,
      fusionAgreementBpm: Number(diff.toFixed(1)),
      selectedBranch: primary.algorithm,
      hrBpm: Math.round(hrExact),
      hrBpmExact: Number(hrExact.toFixed(1)),
      snrDb: bestSnr,
      sqi,
      confidence,
      issue,
    });
  }

  function analyze(samples, options) {
    const opts = options || {};
    const algo = (opts.algorithm || 'FUSION').toUpperCase();
    const targetFs = opts.fs || 30;
    if (algo === 'FUSION' || algo === 'AUTO') {
      return analyzeFusion(samples, targetFs, opts.precomputed);
    }
    return analyzeSingle(samples, algo, targetFs);
  }

  /**
   * Auditable WHO/CHW-inspired clinical triage priority combining vitals + symptom context.
   */
  function evaluateTriage(res, symptoms) {
    const sym = symptoms || {};
    if (!res || !res.ready || res.confidence === 'retry') {
      return { level: 'RETRY', tone: 'warning', reasons: ['low_sqi'] };
    }

    const reasons = [];
    const hr = res.hrBpm;
    const rr = res.rrReady ? res.rrBpm : null;

    const severeHr = hr >= 120 || hr < 50;
    const modHr = (hr > 100 && hr < 120) || (hr >= 50 && hr < 55);
    const severeRr = rr !== null && (rr >= 25 || rr < 10);
    const modRr = rr !== null && ((rr > 20 && rr < 25) || (rr >= 10 && rr < 12));

    if (sym.breathless && (severeRr || modRr || severeHr || modHr)) {
      reasons.push('breathless_with_vitals');
      return { level: 'URGENT', tone: 'error', reasons };
    }
    if (sym.dizziness && (severeHr || hr < 55)) {
      reasons.push('dizziness_with_hr');
      return { level: 'URGENT', tone: 'error', reasons };
    }
    if (severeHr) reasons.push('hr_marked');
    if (severeRr) reasons.push('rr_marked');
    if (severeHr || severeRr) {
      return { level: sym.exertion && !sym.breathless && !sym.dizziness ? 'FOLLOW_UP' : 'URGENT', tone: sym.exertion && !sym.breathless && !sym.dizziness ? 'warning' : 'error', reasons: sym.exertion ? [...reasons, 'post_exertion'] : reasons };
    }

    if (modHr) reasons.push('hr_elevated');
    if (modRr) reasons.push('rr_elevated');
    if (sym.fever && modHr) reasons.push('fever_tachycardia');
    if (sym.breathless) reasons.push('breathless_reported');
    if (sym.dizziness) reasons.push('dizziness_reported');
    if (sym.cough && modRr) reasons.push('cough_fast_rr');
    if (res.issue === 'disagreement') reasons.push('algo_disagreement');

    if (reasons.length > 0) {
      return { level: 'FOLLOW_UP', tone: 'warning', reasons };
    }
    return { level: 'ROUTINE', tone: 'success', reasons: ['typical_range'] };
  }

  /**
   * Build HL7 FHIR R4 Bundle JSON with LOINC-coded Vital Signs Observations.
   */
  function buildFhirBundle(record) {
    const entries = [];
    const baseSubj = { display: record.patient_ref || 'Anonymous Patient' };
    const ts = record.timestamp || new Date().toISOString();

    const makeObs = (idSuffix, loincCode, display, value, unit, ucumCode) => ({
      fullUrl: `urn:uuid:${record.id}-${idSuffix}`,
      resource: {
        resourceType: 'Observation',
        id: `${record.id}-${idSuffix}`,
        status: 'preliminary',
        category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'vital-signs', display: 'Vital Signs' }] }],
        code: { coding: [{ system: 'http://loinc.org', code: loincCode, display }], text: display },
        subject: baseSubj,
        effectiveDateTime: ts,
        valueQuantity: { value, unit, system: 'http://unitsofmeasure.org', code: ucumCode },
        method: { text: `On-device rPPG (${record.algorithm}) — non-diagnostic screening` },
        note: [{ text: `SQI ${record.vitals.sqi}/100 (${record.vitals.confidence}), triage=${record.triage_flag}, raw_video_stored=false` }],
      },
    });

    if (typeof record.vitals.hr_bpm === 'number') {
      entries.push(makeObs('hr', '8867-4', 'Heart rate', record.vitals.hr_bpm, 'beats/minute', '/min'));
    }
    if (typeof record.vitals.rr_bpm === 'number') {
      entries.push(makeObs('rr', '9279-1', 'Respiratory rate', record.vitals.rr_bpm, 'breaths/minute', '/min'));
    }
    if (record.vitals.hrv_rmssd_ms !== null && record.vitals.hrv_rmssd_ms !== undefined) {
      entries.push(makeObs('hrv', '80404-7', 'R-R interval.standard deviation / RMSSD trend', record.vitals.hrv_rmssd_ms, 'ms', 'ms'));
    }

    return {
      resourceType: 'Bundle',
      type: 'collection',
      timestamp: ts,
      meta: { tag: [{ system: 'urn:shastoscan:bd', code: 'on-device-rppg-v2' }] },
      entry: entries,
    };
  }

  /**
   * SQI-weighted MAD-robust scan aggregation across 30s/45s timed check-in.
   */
  function aggregateScan(snapshots, fallback) {
    const valid = (snapshots || []).filter((s) => s && s.ready && s.confidence !== 'retry');
    if (!valid.length) return fallback || null;

    const hrMed = weightedMedian(valid.map((s) => ({ value: s.hrBpmExact, weight: Math.max(1, s.sqi) })));
    const rrValid = valid.filter((s) => s.rrReady);
    const rrMed = rrValid.length
      ? weightedMedian(rrValid.map((s) => ({ value: s.rrBpmExact, weight: Math.max(1, s.sqi) })))
      : (fallback ? fallback.rrBpmExact : null);

    const hrvValid = valid.filter((s) => s.hrv && s.hrv.hrvReady && s.hrv.rmssdMs !== null);
    const rmssdMed = hrvValid.length
      ? Math.round(weightedMedian(hrvValid.map((s) => ({ value: s.hrv.rmssdMs, weight: Math.max(1, s.sqi) }))))
      : null;
    const sdnnMed = hrvValid.length
      ? Math.round(weightedMedian(hrvValid.map((s) => ({ value: s.hrv.sdnnMs, weight: Math.max(1, s.sqi) }))))
      : null;

    const absDevs = valid.map((s) => Math.abs(s.hrBpmExact - hrMed)).sort((a, b) => a - b);
    const mad = absDevs.length ? absDevs[Math.floor(absDevs.length / 2)] : 0;
    const hrSpread = 1.4826 * mad;
    const avgSqi = Math.round(mean(valid.map((s) => s.sqi)));
    const avgSnr = Number(mean(valid.map((s) => s.snrDb)).toFixed(1));
    const base = fallback || valid[valid.length - 1];
    const coveragePct = Math.round((valid.length / Math.max(1, (snapshots || []).length)) * 100);

    let confidence = 'medium';
    if (avgSqi >= 68 && avgSnr >= 1.0 && hrSpread <= 4.5 && coveragePct >= 65) confidence = 'high';
    else if (avgSqi < 42 || coveragePct < 35) confidence = 'retry';

    return Object.assign({}, base, {
      hrBpm: Math.round(hrMed),
      hrBpmExact: Number(hrMed.toFixed(1)),
      rrBpm: rrMed !== null ? Math.round(rrMed) : base.rrBpm,
      rrBpmExact: rrMed !== null ? Number(rrMed.toFixed(1)) : base.rrBpmExact,
      rrReady: rrValid.length > 0 || base.rrReady,
      hrv: hrvValid.length
        ? Object.assign({}, base.hrv, { hrvReady: true, rmssdMs: rmssdMed, sdnnMs: sdnnMed })
        : base.hrv,
      sqi: avgSqi,
      snrDb: avgSnr,
      confidence,
      aggregated: true,
      windowsUsed: valid.length,
      windowsTotal: (snapshots || []).length,
      coveragePct,
      hrJitterBpm: Number(hrSpread.toFixed(1)),
    });
  }

  function computeValidationStats(records) {
    const paired = (records || []).filter(
      (r) =>
        r &&
        r.vitals &&
        typeof r.vitals.hr_bpm === 'number' &&
        r.validation &&
        typeof r.validation.ref_oximeter_bpm === 'number'
    );
    if (!paired.length) {
      return { count: 0, mae: null, rmse: null, bias: null, loaLow: null, loaHigh: null, within5Pct: null, points: [] };
    }
    const diffs = paired.map((r) => r.vitals.hr_bpm - r.validation.ref_oximeter_bpm);
    const absErrs = diffs.map((d) => Math.abs(d));
    const mae = mean(absErrs);
    const rmse = Math.sqrt(mean(diffs.map((d) => d * d)));
    const bias = mean(diffs);
    const sdDiff = std(diffs, bias);
    const within5 = (absErrs.filter((e) => e <= 5).length / paired.length) * 100;
    const points = paired.map((r, i) => ({
      avg: (r.vitals.hr_bpm + r.validation.ref_oximeter_bpm) / 2,
      diff: diffs[i],
      ref: r.validation.ref_oximeter_bpm,
      est: r.vitals.hr_bpm,
      id: r.patient_ref || r.id,
    }));
    return {
      count: paired.length,
      mae: Number(mae.toFixed(2)),
      rmse: Number(rmse.toFixed(2)),
      bias: Number(bias.toFixed(2)),
      loaLow: Number((bias - 1.96 * sdDiff).toFixed(2)),
      loaHigh: Number((bias + 1.96 * sdDiff).toFixed(2)),
      within5Pct: Math.round(within5),
      points,
    };
  }

  function createSimulator(initialOpts) {
    const state = Object.assign(
      { hrBpm: 74, rrBpm: 15, skinTone: 'medium', scenario: 'daylight', t: 0, phaseHr: 0, phaseRr: 0, seed: 1337 },
      initialOpts || {}
    );
    function rand() { state.seed = (state.seed * 1664525 + 1013904223) >>> 0; return state.seed / 4294967296 - 0.5; }
    const SKIN_BASE = {
      fair: { r: 205, g: 162, b: 140, amp: 1.0 },
      medium: { r: 170, g: 122, b: 92, amp: 0.72 },
      deep: { r: 122, g: 82, b: 60, amp: 0.48 },
    };
    function step(dtMs) {
      state.t += dtMs;
      const tSec = state.t / 1000;
      const skin = SKIN_BASE[state.skinTone] || SKIN_BASE.medium;
      const targetHr = state.scenario === 'postwalk' ? 112 : state.scenario === 'motion' ? 78 : state.hrBpm;
      const targetRr = state.scenario === 'postwalk' ? 23 : state.scenario === 'motion' ? 16 : state.rrBpm;

      state.phaseRr += (2 * Math.PI * (targetRr / 60)) * (dtMs ? dtMs / 1000 : 1 / 30);
      const rsaMod = 3.2 * Math.sin(state.phaseRr);
      const instHr = targetHr + rsaMod + 0.7 * Math.sin(2 * Math.PI * 0.08 * tSec);
      state.phaseHr += (2 * Math.PI * (instHr / 60)) * (dtMs ? dtMs / 1000 : 1 / 30);

      const p = state.phaseHr;
      const bvpShape = -0.78 * Math.cos(p) - 0.26 * Math.cos(2 * p - 0.65) - 0.08 * Math.cos(3 * p - 1.1);
      const respWave = Math.sin(state.phaseRr);
      const ampMod = 1 + 0.14 * respWave;

      let lumScale = 1.0, flicker = 0, motion = 0.03 + Math.abs(rand()) * 0.03, motionShift = 0, sensorNoise = 0.16;
      if (state.scenario === 'flicker') {
        lumScale = 0.42;
        flicker = 8.5 * Math.sin(2 * Math.PI * 10.0 * tSec + 0.4) + 3.0 * Math.sin(2 * Math.PI * 5.0 * tSec);
        sensorNoise = 0.55;
      } else if (state.scenario === 'motion') {
        lumScale = 0.92;
        const burst = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.35 * tSec);
        motion = 0.18 + burst * 0.38;
        motionShift = (2.6 * Math.sin(2 * Math.PI * 1.48 * tSec) + 2.0 * Math.sin(2 * Math.PI * 0.9 * tSec)) * (0.5 + burst);
        sensorNoise = 0.38;
      } else if (state.scenario === 'postwalk') {
        lumScale = 0.95;
        motion = 0.08 + Math.abs(rand()) * 0.05;
      }

      const pulseBase = 0.95 * skin.amp * lumScale * ampMod * bvpShape;
      const respBase = 0.72 * skin.amp * lumScale * respWave;
      const rVal = Math.max(5, Math.min(252, skin.r * lumScale + pulseBase * 0.38 + respBase * 0.55 + flicker + motionShift * 1.05 + rand() * sensorNoise * 2));
      const gVal = Math.max(5, Math.min(252, skin.g * lumScale + pulseBase * 1.35 + respBase * 1.15 + flicker + motionShift * 0.95 + rand() * sensorNoise * 2));
      const bVal = Math.max(5, Math.min(252, skin.b * lumScale + pulseBase * 0.58 + respBase * 0.65 + flicker + motionShift * 0.98 + rand() * sensorNoise * 2));
      return { t: state.t, r: rVal, g: gVal, b: bVal, luma: 0.299 * rVal + 0.587 * gVal + 0.114 * bVal, motion, skinRatio: 0.94 };
    }
    return { state, step };
  }

  return {
    HR_MIN_HZ,
    HR_MAX_HZ,
    RR_MIN_HZ,
    RR_MAX_HZ,
    analyze,
    analyzeFusion,
    evaluateTriage,
    buildFhirBundle,
    aggregateScan,
    computeValidationStats,
    createSimulator,
    extractPOS,
    extractCHROM,
    extractGREEN,
    bandpassFilter,
    estimateSpectrum,
    estimateHRV,
  };
});
