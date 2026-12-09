import subprocess, numpy as np, json, os
m = json.load(open('public/audio/manifest.json'))
def edge(path):
    raw = subprocess.run(['ffmpeg','-v','error','-i',path,'-ac','1','-ar','48000','-f','f32le','-'],capture_output=True).stdout
    x = np.frombuffer(raw, np.float32).astype(np.float64)
    N, H = 4096, 1024; w = np.hanning(N+1)[:-1]  # periodic Hann
    frames = [x[i:i+N]*w for i in range(0, len(x)-N, H)]
    P = np.mean(np.abs(np.fft.rfft(frames, axis=1))**2, axis=0)
    db = 10*np.log10(P+1e-30); mx = db[1:].max(); f = np.arange(len(db))*48000/N
    idx = np.where(db[1:] >= mx-60)[0]; return f[idx[-1]+1]/1000
rows = {}
for c in m['clips']:
    for v in ['flac','mp3-128','mp3-320','aac-128','opus-64','vorbis-q3']:
        p = f"public/audio/{c['id']}/" + {'flac':'master.flac','mp3-128':'mp3-128.mp3','mp3-320':'mp3-320.mp3','aac-128':'aac-128.m4a','opus-64':'opus-64.opus','vorbis-q3':'vorbis-q3.ogg'}[v]
        if os.path.exists(p): rows.setdefault(v, []).append(round(edge(p),1))
for v, e in rows.items(): print(f"{v:10s}", e)
