"""Original synthetic lossless files. Decoder hashes use native signed PCM codes."""
import hashlib
import json
import struct
import subprocess

import numpy as np
import soundfile as sf


def make_codes(bits, channels):
    rng = np.random.default_rng(17705)
    n = 8207  # crosses codec block boundaries and ends in a partial block
    full = 2**(bits-1)
    codes = rng.integers(-full, full, size=(n,channels), dtype=np.int32)
    edge = [-full, -full+1, -1, 0, 1, full-2, full-1]
    for ch in range(channels):
        codes[:len(edge),ch] = np.roll(edge, ch)
    # Predictable/correlated and constant passages exercise lossless predictors.
    if channels == 2:
        codes[100:4000,1] = codes[100:4000,0]//2
    codes[4000:6000] = 0
    return codes


def float_wav(path, x, fs):
    # Fixed RIFF chunks avoid the wall-clock timestamp some writers put in PEAK.
    ch = x.shape[1]
    fmt = struct.pack("<HHIIHHH", 3, ch, fs, fs*ch*4, ch*4, 32, 0)
    fact = b"fact" + struct.pack("<II", 4, len(x))
    data = x.astype("<f4").tobytes()
    payload = b"WAVEfmt " + struct.pack("<I",len(fmt)) + fmt + fact + b"data" + struct.pack("<I",len(data)) + data
    path.write_bytes(b"RIFF"+struct.pack("<I",len(payload))+payload)


def media_cases(folder):
    folder.mkdir(exist_ok=True)
    for container,bits,ch,fs,level in [
        ("wav",16,1,44100,None), ("wav",24,2,96000,None), ("wav",32,2,192000,None),
        ("wav-float",32,2,44100,None), ("aiff",16,2,44100,None), ("aiff",24,1,96000,None),
        ("aiff",32,2,192000,None), ("flac",16,1,44100,0), ("flac",24,2,96000,0),
        ("flac",24,2,96000,8), ("flac",32,2,192000,8),
    ]:
        label = f"{container}-{bits}-{ch}ch-{fs}" + (f"-level{level}" if level is not None else "")
        path = folder/(label+"."+container.split("-")[0])
        codes = make_codes(bits,ch)
        is_float = container == "wav-float"
        if is_float:
            # Exactly representable grid. Include +1-2^-24 and negative zero.
            codes = ((codes>>8)<<8).astype(np.int32)
            codes[1,0] = 0
            x = (codes.astype(np.float64)/2**31).astype("<f4")
            x[1,0] = -0.
            float_wav(path, x, fs)
        else:
            left = (codes.astype(np.int64) * 2**(32-bits)).astype("<i4")
            if container == "flac":
                # Seekable output lets the encoder finalize STREAMINFO MD5.
                cmd = ["ffmpeg", "-nostdin", "-v", "error", "-y", "-threads", "1",
                       "-f", "s32le", "-ar", str(fs), "-ac", str(ch), "-i", "pipe:0",
                       "-map_metadata", "-1", "-filter_threads", "1", "-c:a", "flac",
                       "-threads", "1", "-sample_fmt", "s16" if bits == 16 else "s32",
                       "-bits_per_raw_sample", str(bits), "-strict", "experimental",
                       "-compression_level", str(level), "-fflags", "+bitexact", str(path)]
                subprocess.run(cmd, input=left.tobytes(), check=True)
            else:
                sf.write(path, left, fs, subtype=f"PCM_{bits}")
        if container == "flac" and bits == 32:
            # libsndfile 1.2.2 refuses 32-bit FLAC. Verify FFmpeg's decode
            # against the independent codes read from the sibling soundfile WAV.
            sibling = folder/f"wav-{bits}-{ch}ch-{fs}.wav"
            observed = sf.read(sibling, dtype="int32", always_2d=True)[0].astype("<i4")
            probe = ["ffprobe", "-v", "error", "-show_entries",
                     "stream=sample_rate,channels,bits_per_raw_sample,duration_ts,time_base", "-of", "json", str(path)]
            stream = json.loads(subprocess.check_output(probe))["streams"][0]
            assert (int(stream["sample_rate"]),stream["channels"],int(stream["bits_per_raw_sample"]),
                    stream["duration_ts"],stream["time_base"]) == (fs,ch,bits,len(codes),f"1/{fs}")
            decode = ["ffmpeg", "-v", "error", "-threads", "1", "-i", str(path), "-filter_threads", "1",
                      "-threads", "1", "-f", "s32le", "pipe:1"]
            assert subprocess.check_output(decode) == observed.tobytes(), label
        else:
            info = sf.info(path)
            assert (info.samplerate, info.channels, info.frames) == (fs,ch,len(codes))
        if is_float:
            native = sf.read(path, dtype="float32", always_2d=True)[0]
            assert native.astype("<f4").tobytes() == x.tobytes()
            observed = np.rint(native.astype(np.float64)*2**31).astype("<i4")
        elif container != "flac" or bits != 32:
            assert info.subtype == f"PCM_{bits}", (label,info.subtype)
            native = sf.read(path, dtype="int32", always_2d=True)[0]
            observed = (native >> (32-bits)).astype("<i4")
        assert np.array_equal(observed, codes), label
        sha = lambda data: hashlib.sha256(data).hexdigest()
        yield dict(id=label, file=path.name, container=container.split("-")[0], bits=bits,
                   floating=is_float, channels=ch, fs=fs, frames=len(codes), level=level, absTol=0,
                   byteSha256=sha(path.read_bytes()), integerSha256=sha(observed.tobytes()),
                   floatSha256=sha(native.astype("<f4").tobytes()) if is_float else None)
