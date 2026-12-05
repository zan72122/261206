#!/usr/bin/env python3
"""Colab生成zip(irodori_okinawafull.zip)を受け取った後の後処理。
使い方: python3 postprocess.py <zip_path>
- full_outputs/ へ展開し、production_manifest.json の59本と突き合わせて検証
  (存在・サイズ・ffprobeで再生時間>0)
- full_mp3/ へ 48kHz モノラル 64kbps MP3 を生成 (日本版と同じ変換)
- 結果を verification_report.json に書く
"""
import json, os, subprocess, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
man = json.load(open(os.path.join(HERE, "..", "production_manifest.json"))) \
    if os.path.exists(os.path.join(HERE, "..", "production_manifest.json")) else \
    json.load(open(os.path.join(HERE, "production_manifest.json")))

expected = []
for m in man["municipalities"]:
    expected += [m["hold_file"], m["placed_file"]]
for e in man["encouragements"]:
    expected.append(e["file"])
for c in man["complete_candidates"]:
    if c["label"].startswith("案A"):
        expected.append(c["file"])
assert len(expected) == 59, len(expected)

zip_path = sys.argv[1]
out_dir = os.path.join(HERE, "full_outputs")
mp3_dir = os.path.join(HERE, "full_mp3")
os.makedirs(out_dir, exist_ok=True)
os.makedirs(mp3_dir, exist_ok=True)
with zipfile.ZipFile(zip_path) as z:
    z.extractall(out_dir)

def dur(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                        "-of", "csv=p=0", path], capture_output=True, text=True)
    try:
        return float(r.stdout.strip())
    except ValueError:
        return 0.0

report = {"total_expected": 59, "files": [], "missing": [], "bad": []}
total_mp3 = 0
for f in expected:
    wav = os.path.join(out_dir, f)
    if not os.path.exists(wav):
        report["missing"].append(f)
        continue
    d = dur(wav)
    size = os.path.getsize(wav)
    ok = d > 0.3 and size > 5000
    mp3 = os.path.join(mp3_dir, f[:-4] + ".mp3")
    if ok:
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", wav,
                        "-ar", "48000", "-ac", "1", "-b:a", "64k", mp3], check=True)
        total_mp3 += os.path.getsize(mp3)
    else:
        report["bad"].append(f)
    report["files"].append({"file": f, "duration_sec": round(d, 2), "bytes": size, "ok": ok})
report["verified_ok"] = len(report["files"]) - len(report["bad"])
report["mp3_total_bytes"] = total_mp3
json.dump(report, open(os.path.join(HERE, "verification_report.json"), "w"),
          ensure_ascii=False, indent=2)
print(json.dumps({k: report[k] for k in ("total_expected", "verified_ok", "missing", "bad", "mp3_total_bytes")},
                 ensure_ascii=False))
