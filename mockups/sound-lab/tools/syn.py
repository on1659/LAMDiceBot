"""작은 합성 도구 — numpy 만 씀. 모든 함수는 mono float64 배열(-1~1)을 돌려준다."""
import numpy as np, wave, subprocess, json, os, re

SR = 44100
rng = np.random.default_rng(7)


def T(d):
    return np.arange(int(d * SR)) / SR


def note(n):  # 'A4' → Hz
    names = {'C': -9, 'D': -7, 'E': -5, 'F': -4, 'G': -2, 'A': 0, 'B': 2}
    m = re.match(r'([A-G])(#|b)?(\d)', n)
    s = names[m[1]] + (1 if m[2] == '#' else -1 if m[2] == 'b' else 0) + (int(m[3]) - 4) * 12
    return 440 * 2 ** (s / 12)


def osc(freq, d=None, shape='sine', phase=0.0):
    """freq: 숫자 또는 배열(시간 따라 바뀌는 음 높이)."""
    if np.isscalar(freq):
        freq = np.full(int(d * SR), float(freq))
    ph = 2 * np.pi * np.cumsum(freq) / SR + phase
    if shape == 'sine':
        return np.sin(ph)
    if shape == 'tri':
        return 2 / np.pi * np.arcsin(np.sin(ph))
    if shape == 'square':  # 부드러운 사각(고조파 몇 개만)
        return sum(np.sin(k * ph) / k for k in (1, 3, 5, 7)) * 0.9
    if shape == 'saw':
        return sum(np.sin(k * ph) / k for k in range(1, 12)) * 0.6
    if shape == 'pulse25':
        return sum(np.sin(k * ph) * np.sin(k * np.pi * 0.25) / k for k in range(1, 10)) * 1.2
    raise ValueError(shape)


def sweep(f0, f1, d, curve='exp'):
    t = np.linspace(0, 1, int(d * SR))
    if curve == 'exp':
        return f0 * (f1 / f0) ** t
    return f0 + (f1 - f0) * t


def dec(d, tau, attack=0.002):
    t = T(d)
    e = np.exp(-t / tau)
    a = int(attack * SR)
    if a > 0:
        e[:a] *= np.linspace(0, 1, a)
    return e


def env(d, pts):
    """pts=[(시간, 값), ...] 선형 구간."""
    t = T(d)
    xs, ys = zip(*pts)
    return np.interp(t, xs, ys)


def noise(d):
    return rng.standard_normal(int(d * SR))


def fft_filter(x, lo=None, hi=None, circular=False):
    """주파수 영역에서 자르는 고정 필터. circular=True 면 반복 이음매가 저절로 맞는다."""
    n = len(x)
    pad = 0 if circular else 4096
    X = np.fft.rfft(np.concatenate([x, np.zeros(pad)]))
    f = np.fft.rfftfreq(n + pad, 1 / SR)
    m = np.ones_like(f)
    if lo:
        m *= 1 / (1 + (lo / np.maximum(f, 1)) ** 4)
    if hi:
        m *= 1 / (1 + (f / hi) ** 4)
    y = np.fft.irfft(X * m, n + pad)
    return y[:n]


def svf(x, fc, q=0.7, mode='lp'):
    """시간 따라 바뀌는 상태변수 필터. fc: 숫자 또는 배열."""
    n = len(x)
    fc = np.broadcast_to(np.asarray(fc, float), (n,))
    g = np.tan(np.pi * np.clip(fc, 20, SR * 0.45) / SR)
    k = 1 / q
    ic1 = ic2 = 0.0
    out = np.empty(n)
    for i in range(n):
        gi = g[i]
        a1 = 1 / (1 + gi * (gi + k))
        v3 = x[i] - ic2
        v1 = a1 * ic1 + gi * a1 * v3
        v2 = ic2 + gi * v1
        ic1 = 2 * v1 - ic1
        ic2 = 2 * v2 - ic2
        out[i] = v2 if mode == 'lp' else v1 if mode == 'bp' else x[i] - k * v1 - v2
    return out


def modal(f0, ratios, decays, amps, d):
    """두드리는 물체(나무·쇠·종) — 감쇠하는 사인 여러 개."""
    t = T(d)
    y = np.zeros_like(t)
    for r, tau, a in zip(ratios, decays, amps):
        y += a * np.sin(2 * np.pi * f0 * r * t + rng.uniform(0, 6.28)) * np.exp(-t / tau)
    return y


def click(d=0.006, hi=6000):
    return fft_filter(noise(d), hi=hi) * np.linspace(1, 0, int(d * SR)) ** 2


def place(total, parts):
    """parts=[(시작초, 배열, 배율)] 을 한 배열에 섞는다."""
    y = np.zeros(int(total * SR))
    for t0, a, g in parts:
        i = int(t0 * SR)
        j = min(len(y), i + len(a))
        y[i:j] += a[:j - i] * g
    return y


def fade(x, fin=0.0, fout=0.01):
    x = x.copy()
    a, b = int(fin * SR), int(fout * SR)
    if a:
        x[:a] *= np.linspace(0, 1, a)
    if b:
        x[-b:] *= np.linspace(1, 0, b)
    return x


def write_wav(path, x, stereo_width=0.0, circular=False):
    x = np.asarray(x, float)
    x = x / (np.max(np.abs(x)) + 1e-9) * 0.89
    if stereo_width:
        d = int(0.0004 * SR)
        L, R = x, (np.roll(x, d) if circular else np.concatenate([np.zeros(d), x[:-d]]))
        st = np.stack([L * (1 - stereo_width / 2) + R * stereo_width / 2, R * (1 - stereo_width / 2) + L * stereo_width / 2], 1)
    else:
        st = np.stack([x, x], 1)
    pcm = (np.clip(st, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())


# ───────── 다듬기·측정 (ffmpeg) ─────────
def measure(path):
    o = subprocess.run(['ffmpeg', '-hide_banner', '-i', path, '-af', 'volumedetect', '-f', 'null', '-'],
                       capture_output=True, text=True).stderr
    mean = float(re.search(r'mean_volume: (-?[\d.]+)', o)[1])
    mx = float(re.search(r'max_volume: (-?[\d.]+)', o)[1])
    dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path],
                               capture_output=True, text=True).stdout.strip())
    return {'mean': mean, 'max': mx, 'dur': round(dur, 3)}


PEAK = -1.5     # 지금 게임 소리들의 최대 음량이 -2~0 dB
MEAN_CAP = -15  # 평균은 -16~-24 dB 범위 → 이보다 시끄러우면 낮춘다


def finish(src, dst, loop=False, trim=True, maxdur=None, gain_db=0.0, mono=False):
    """앞뒤 무음 제거 → (길이 자르기) → 끝 살짝 줄이기 → 최대 -1.5dB 로 맞춤 → mp3 128k 스테레오."""
    tmp = dst + '.tmp.wav'
    af = ['pan=mono|c0=0.5*c0+0.5*c1'] if mono else []
    if trim and not loop:
        af += ['silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.003',
               'areverse', 'silenceremove=start_periods=1:start_threshold=-52dB:start_silence=0.01', 'areverse']
    if maxdur:
        af += [f'atrim=0:{maxdur}']
    if not loop:
        af += ['afade=t=in:d=0.002']
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', src] + (['-af', ','.join(af)] if af else []) +
                   ['-ar', '44100', '-ac', '2', tmp], check=True)
    if not loop:  # 끝 20ms 줄이기(뚝 끊김 방지)
        d = measure(tmp)['dur']
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', tmp, '-af', f'afade=t=out:st={max(0, d - 0.02)}:d=0.02',
                        tmp + '2.wav'], check=True)
        os.replace(tmp + '2.wav', tmp)
    m = measure(tmp)
    g = PEAK - m['max']
    if m['mean'] + g > MEAN_CAP:
        g = MEAN_CAP - m['mean']
    g += gain_db
    if loop:
        wav_out = dst[:-4] + '.wav'
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', tmp, '-af', f'volume={g}dB', '-c:a', 'pcm_s16le', wav_out], check=True)
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', tmp, '-af', f'volume={g}dB', '-c:a', 'libmp3lame', '-b:a', '128k', dst], check=True)
    os.remove(tmp)
    return measure(dst)


def room(x, mix=0.12, t=0.07, circular=False):
    """아주 짧은 방 울림 — 합성 소리들이 한 가족처럼 들리게 똑같이 입힌다."""
    n = int(t * 4 * SR)
    ir = rng.standard_normal(n) * np.exp(-np.arange(n) / (t * SR))
    ir = fft_filter(ir, hi=5000)
    ir /= np.sqrt((ir ** 2).sum())
    L = len(x) if circular else len(x) + n
    wet = np.fft.irfft(np.fft.rfft(x, L) * np.fft.rfft(ir, L), L)
    y = np.concatenate([x, np.zeros(L - len(x))]) if not circular else x.copy()
    w = wet * (np.max(np.abs(x)) / (np.max(np.abs(wet)) + 1e-9))
    return y * (1 - mix) + w * mix


def loop_xfade(x, length, xf):
    """x 에서 length 샘플짜리 이음매 없는 반복을 만든다(끝을 앞머리에 겹쳐 섞음)."""
    a = x[:length + xf].copy()
    y = a[:length].copy()
    r = np.linspace(0, 1, xf)
    y[:xf] = a[:xf] * np.sqrt(r) + a[length:length + xf] * np.sqrt(1 - r)
    return y


def load(path, sr=SR):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(sr), '-f', 'f64le', '-'],
                         capture_output=True).stdout
    return np.frombuffer(raw, np.float64).copy()
