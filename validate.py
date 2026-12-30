#!/usr/bin/env python3
"""
ShastoScan BD v2.0 — Phase 2 Clinical Validation Report Generator
-----------------------------------------------------------------
Zero external dependencies (Python 3 stdlib only).
Reads an exported `shastoscan_bd_validation.csv` file and computes:
  - Coverage / retry rate (% of scans accepted by SQI gate)
  - Overall MAE, RMSE, Bias, Pearson r, 95% Bland-Altman LoA, ±3 / ±5 BPM accuracy
  - Subgroup equity breakdown by `age_group`, `algorithm`, `source`, and `skin_tone` (if present)
  - Clean Markdown report (`--out-md`) and standalone SVG Bland-Altman plot (`--out-svg`)

Usage:
  python3 validate.py shastoscan_bd_validation.csv --out-md report.md --out-svg bland_altman.svg
"""

import argparse
import csv
import math
import statistics
import sys
from collections import defaultdict
from pathlib import Path


def parse_float(val):
    if val is None:
        return None
    s = str(val).strip()
    if s == "":
        return None
    try:
        return float(s)
    except ValueError:
        return None


def compute_metrics(pairs):
    """pairs: list of (est_hr, ref_hr)"""
    n = len(pairs)
    if n == 0:
        return None
    diffs = [est - ref for est, ref in pairs]
    abs_err = [abs(d) for d in diffs]
    mae = sum(abs_err) / n
    rmse = math.sqrt(sum(d * d for d in diffs) / n)
    bias = sum(diffs) / n
    sd_diff = statistics.pstdev(diffs) if n > 1 else 0.0
    loa_low = bias - 1.96 * sd_diff
    loa_high = bias + 1.96 * sd_diff
    within3 = 100.0 * sum(1 for e in abs_err if e <= 3.0) / n
    within5 = 100.0 * sum(1 for e in abs_err if e <= 5.0) / n

    r_val = None
    if n >= 3:
        ests = [e for e, _ in pairs]
        refs = [r for _, r in pairs]
        me, mr = sum(ests) / n, sum(refs) / n
        num = sum((e - me) * (r - mr) for e, r in pairs)
        den_e = math.sqrt(sum((e - me) ** 2 for e in ests))
        den_r = math.sqrt(sum((r - mr) ** 2 for r in refs))
        if den_e > 1e-12 and den_r > 1e-12:
            r_val = num / (den_e * den_r)

    return {
        "n": n,
        "mae": mae,
        "rmse": rmse,
        "bias": bias,
        "sd": sd_diff,
        "loa_low": loa_low,
        "loa_high": loa_high,
        "within3": within3,
        "within5": within5,
        "r": r_val,
        "pairs": pairs,
    }


def render_bland_altman_svg(metrics, out_path):
    w, h = 680, 360
    pl, pr, pt, pb = 62, 28, 36, 48
    pw, ph = w - pl - pr, h - pt - pb

    points = [((e + r) / 2.0, e - r) for e, r in metrics["pairs"]]
    avgs = [x for x, _ in points]
    min_x = max(40.0, math.floor(min(avgs) - 6))
    max_x = min(190.0, math.ceil(max(avgs) + 6))
    max_y = max(
        10.0,
        math.ceil(max(abs(metrics["loa_low"]), abs(metrics["loa_high"]), max(abs(y) for _, y in points)) + 2),
    )

    def x_of(v):
        return pl + ((v - min_x) / max(1.0, max_x - min_x)) * pw

    def y_of(v):
        return pt + ph / 2.0 - (v / max_y) * (ph / 2.0)

    lines = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">',
        '<rect width="100%" height="100%" fill="#ffffff" rx="8"/>',
        f'<text x="{pl}" y="22" font-family="sans-serif" font-size="14" font-weight="600" fill="#122120">Bland-Altman Agreement Plot (ShastoScan BD v2.0, n={metrics["n"]})</text>',
        f'<rect x="{pl}" y="{pt}" width="{pw}" height="{ph}" fill="#f7faf9" stroke="#d5e0de"/>',
        f'<line x1="{pl}" y1="{y_of(0):.1f}" x2="{w - pr}" y2="{y_of(0):.1f}" stroke="#cbd5e1" stroke-width="1"/>',
        f'<line x1="{pl}" y1="{y_of(metrics["bias"]):.1f}" x2="{w - pr}" y2="{y_of(metrics["bias"]):.1f}" stroke="#0d7377" stroke-width="1.8" stroke-dasharray="6,4"/>',
        f'<line x1="{pl}" y1="{y_of(metrics["loa_high"]):.1f}" x2="{w - pr}" y2="{y_of(metrics["loa_high"]):.1f}" stroke="#b45309" stroke-width="1.5" stroke-dasharray="4,4"/>',
        f'<line x1="{pl}" y1="{y_of(metrics["loa_low"]):.1f}" x2="{w - pr}" y2="{y_of(metrics["loa_low"]):.1f}" stroke="#b45309" stroke-width="1.5" stroke-dasharray="4,4"/>',
    ]

    for yv in (-max_y, 0.0, max_y):
        lines.append(f'<text x="{pl - 8}" y="{y_of(yv) + 4:.1f}" text-anchor="end" font-family="monospace" font-size="11" fill="#526866">{yv:+.0f}</text>')
    for xv in (min_x, round((min_x + max_x) / 2), max_x):
        lines.append(f'<text x="{x_of(xv):.1f}" y="{h - 22}" text-anchor="middle" font-family="monospace" font-size="11" fill="#526866">{xv:.0f}</text>')

    lines.append(f'<text x="{pl + pw / 2:.1f}" y="{h - 6}" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#526866">Mean of rPPG &amp; Pulse Oximeter HR (BPM)</text>')
    lines.append(f'<text x="{w - pr - 4}" y="{y_of(metrics["bias"]) - 5:.1f}" text-anchor="end" font-family="monospace" font-size="10" fill="#0d7377">Bias {metrics["bias"]:+.2f}</text>')
    lines.append(f'<text x="{w - pr - 4}" y="{y_of(metrics["loa_high"]) - 5:.1f}" text-anchor="end" font-family="monospace" font-size="10" fill="#b45309">+1.96 SD {metrics["loa_high"]:+.2f}</text>')
    lines.append(f'<text x="{w - pr - 4}" y="{y_of(metrics["loa_low"]) + 12:.1f}" text-anchor="end" font-family="monospace" font-size="10" fill="#b45309">-1.96 SD {metrics["loa_low"]:+.2f}</text>')

    for xv, yv in points:
        lines.append(f'<circle cx="{x_of(xv):.1f}" cy="{y_of(yv):.1f}" r="4.5" fill="#0d7377" fill-opacity="0.82"/>')
    lines.append("</svg>")

    Path(out_path).write_text("\n".join(lines), encoding="utf-8")


def build_markdown_report(csv_path, total_rows, accepted_rows, overall, subgroups):
    cov = (100.0 * accepted_rows / total_rows) if total_rows else 0.0
    r_str = f"{overall['r']:.3f}" if overall and overall["r"] is not None else "n/a"

    md = [
        "# ShastoScan BD — Phase 2 Clinical Validation Report",
        "",
        f"- **Source CSV:** `{csv_path}`",
        f"- **Total scans:** {total_rows}",
        f"- **Accepted (non-RETRY) scans:** {accepted_rows} ({cov:.1f}% coverage)",
        f"- **Oximeter-paired HR samples:** {overall['n'] if overall else 0}",
        "",
    ]

    if overall:
        go_mae = "PASS" if overall["mae"] <= 4.0 else "BELOW TARGET"
        go_cov = "PASS" if cov >= 80.0 else "BELOW TARGET"
        md.extend([
            "## Overall Heart Rate Accuracy vs Pulse Oximeter",
            "",
            "| Metric | Value | Screening Target | Status |",
            "|---|---:|---|---|",
            f"| MAE | {overall['mae']:.2f} BPM | ≤ 4.00 BPM | {go_mae} |",
            f"| RMSE | {overall['rmse']:.2f} BPM | ≤ 5.00 BPM | {'PASS' if overall['rmse'] <= 5.0 else 'BELOW TARGET'} |",
            f"| Bias (rPPG − Ox) | {overall['bias']:+.2f} BPM | near 0 | — |",
            f"| 95% Bland-Altman LoA | [{overall['loa_low']:+.2f}, {overall['loa_high']:+.2f}] BPM | within ±10 BPM | — |",
            f"| Within ±3 BPM | {overall['within3']:.1f}% | — | — |",
            f"| Within ±5 BPM | {overall['within5']:.1f}% | — | — |",
            f"| Pearson r | {r_str} | — | — |",
            f"| SQI Acceptance Coverage | {cov:.1f}% | ≥ 80.0% | {go_cov} |",
            "",
        ])

        for group_col, buckets in subgroups.items():
            if not buckets:
                continue
            md.extend([
                f"## Subgroup Breakdown — `{group_col}`",
                "",
                f"| {group_col} | n | MAE (BPM) | RMSE (BPM) | Bias (BPM) | ±5 BPM % |",
                "|---|---:|---:|---:|---:|---:|",
            ])
            for key in sorted(buckets.keys()):
                m = compute_metrics(buckets[key])
                if not m:
                    continue
                md.append(f"| `{key}` | {m['n']} | {m['mae']:.2f} | {m['rmse']:.2f} | {m['bias']:+.2f} | {m['within5']:.1f}% |")
            md.append("")
    else:
        md.append("No oximeter-paired heart rate rows were found in the CSV.")

    md.append("> Reminder: Verify subgroup parity across Bangladeshi skin tones and 50 Hz indoor lighting before clinical pilot approval.")
    return "\n".join(md) + "\n"


def main():
    parser = argparse.ArgumentParser(description="Analyze exported ShastoScan BD validation CSV.")
    parser.add_argument("csv_file", help="Path to shastoscan_bd_validation.csv")
    parser.add_argument("--out-md", help="Optional path to write Markdown report")
    parser.add_argument("--out-svg", help="Optional path to write Bland-Altman SVG chart")
    args = parser.parse_args()

    path = Path(args.csv_file)
    if not path.is_file():
        print(f"Error: file not found: {path}", file=sys.stderr)
        sys.exit(1)

    with path.open("r", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))

    total_rows = len(rows)
    accepted_rows = sum(1 for r in rows if (r.get("confidence") or "").lower() != "retry")

    pairs = []
    group_cols = ["age_group", "algorithm", "source"]
    if rows and "skin_tone" in rows[0]:
        group_cols.append("skin_tone")
    subgroups = {col: defaultdict(list) for col in group_cols}

    for row in rows:
        est = parse_float(row.get("hr_bpm"))
        ref = parse_float(row.get("ref_oximeter_bpm"))
        if est is None or ref is None:
            continue
        pairs.append((est, ref))
        for col in group_cols:
            key = (row.get(col) or "unknown").strip() or "unknown"
            subgroups[col][key].append((est, ref))

    overall = compute_metrics(pairs)
    report = build_markdown_report(path.name, total_rows, accepted_rows, overall, subgroups)
    print(report)

    if args.out_md:
        Path(args.out_md).write_text(report, encoding="utf-8")
    if args.out_svg and overall:
        render_bland_altman_svg(overall, args.out_svg)


if __name__ == "__main__":
    main()
