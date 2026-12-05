#!/usr/bin/env python3
"""Fetch the high-confidence CC0 / PD / CC BY recordings listed in docs/review/LIBRARY_CANDIDATES.md for LOCAL ML
training only (fixtures/datasets/ is git-ignored; nothing here is redistributed until Astra's licence audit and the
owner approve the public library). Only the first MAX_BYTES of each file are requested (HTTP Range) to bound disk I/O;
up to 60 s is decoded to 48 kHz / 24-bit stereo FLAC with ffmpeg. Writes MANIFEST.json with source URL, licence,
author, SHA-256 of the downloaded bytes and the exact ffmpeg command."""
import hashlib, json, os, subprocess, sys, time, urllib.request
OUT = 'fixtures/datasets/real'
MAX_BYTES = 12 * 1024 * 1024
UA = 'LabSound-dataset-fetch/0.1 (+https://github.com/bask209/labsound)'
ITEMS = [
  ('piano-bach-ishizaka', 'https://upload.wikimedia.org/wikipedia/commons/c/c3/Kimiko_Ishizaka_-_J.S._Bach%2C_The_Art_of_Fugue%2C_BWV_1080_-_01_Contrapunctus_1.flac', 'CC0-1.0', 'Kimiko Ishizaka', 'piano'),
  ('harpsichord-scarlatti-k10', 'https://upload.wikimedia.org/wikipedia/commons/0/06/Domenico_Scarlatti_Sonata_K10.wav', 'CC0-1.0', 'David Joseph Stith (uploader FrancoisCouperin)', 'harpsichord'),
  ('guitar-spanish-chords-08', 'https://upload.wikimedia.org/wikipedia/commons/b/b6/Audio_files_of_spanish_guitar_chords_08.wav', 'CC0-1.0', 'Wilfredo R. Rodriguez H.', 'guitar'),
  ('orchestra-figaro-musopen', 'https://upload.wikimedia.org/wikipedia/commons/d/d2/Mozart_-_Le_nozze_di_Figaro%2C_K492_-_Overture_%28Musopen_Symphony%29.flac', 'PD (Musopen recording)', 'Musopen Symphony', 'orchestra'),
  ('strings-suk-musopen', 'https://upload.wikimedia.org/wikipedia/commons/1/1f/Suk_-_Meditation_on_the_Old_Czech_Chorale_Saint_Wenceslas%2C_Op._35a_%28Musopen_String_Quartet%29.flac', 'PD (Musopen recording)', 'Musopen String Quartet', 'strings'),
  ('trumpet-figaro-stem', 'https://upload.wikimedia.org/wikipedia/commons/1/1c/Trumpet_02.wav', 'CC0-1.0', 'Musopen', 'brass'),
  ('jazz-revolution-void', 'https://upload.wikimedia.org/wikipedia/commons/5/5b/Revolution_Void_-_As_We_May_Think.flac', 'CC-BY-3.0', 'Revolution Void (Jonah Dempcy)', 'jazz'),
  ('electronic-xedone-inter1', 'https://upload.wikimedia.org/wikipedia/commons/3/3e/Inter_Album_-_Track_1.flac', 'CC0-1.0', 'Xedone', 'electronic'),
  ('ambient-rain-street', 'https://upload.wikimedia.org/wikipedia/commons/8/8c/Urban_Street_on_a_Rainy_Afternoon.flac', 'CC0-1.0', 'Extemporalist', 'ambient'),
]
manifest = []
os.makedirs(OUT, exist_ok=True)
for id_, url, lic, author, kind in ITEMS:
    d = os.path.join(OUT, id_); os.makedirs(d, exist_ok=True)
    raw = os.path.join(d, 'download' + os.path.splitext(url)[1])
    if not os.path.exists(raw):
        req = urllib.request.Request(url, headers={'User-Agent': UA, 'Range': f'bytes=0-{MAX_BYTES - 1}'})
        with urllib.request.urlopen(req, timeout=120) as r, open(raw, 'wb') as f:
            f.write(r.read(MAX_BYTES))
        time.sleep(2)  # be polite to Wikimedia
    data = open(raw, 'rb').read()
    sha = hashlib.sha256(data).hexdigest()
    src = os.path.join(d, 'source.flac')
    cmd = ['ffmpeg', '-v', 'error', '-y', '-i', raw, '-t', '60', '-ac', '2', '-ar', '48000', '-af', 'aresample=resampler=soxr:precision=28', '-sample_fmt', 's32', '-bits_per_raw_sample', '24', src]
    p = subprocess.run(cmd, capture_output=True, text=True)
    dur = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src], capture_output=True, text=True).stdout.strip() if p.returncode == 0 else None
    manifest.append(dict(id=id_, kind=kind, url=url, license=lic, author=author, downloadedBytes=len(data), truncated=len(data) >= MAX_BYTES,
                         sha256=sha, ffmpeg=' '.join(cmd), ok=p.returncode == 0, error=p.stderr[-300:] if p.returncode else None, seconds=dur,
                         use='LOCAL TRAINING ONLY until licence audit + owner approval'))
    print(id_, 'ok' if p.returncode == 0 else 'FAIL', dur, len(data))
json.dump({'note': 'Local ML training data. Not redistributed. See docs/review/LIBRARY_CANDIDATES.md.', 'items': manifest}, open(os.path.join(OUT, 'MANIFEST.json'), 'w'), indent=2)
