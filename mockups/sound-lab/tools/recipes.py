"""1차 소리 합성 레시피. 모두 mono 배열을 돌려준다."""
from syn import *


# ── 데구리: 부딪침 ──
def marble_a():  # 단단한 구슬 톡
    d = 0.14
    return place(d, [(0, modal(2350, [1, 1.47, 2.9], [0.02, 0.012, 0.006], [1, .5, .25], d), 1), (0, click(0.004), 0.5)])

def marble_b():  # 둥글고 귀여운 톡(낮게)
    d = 0.16
    return place(d, [(0, modal(1650, [1, 1.52, 2.7], [0.026, 0.014, 0.007], [1, .4, .15], d), 1), (0, click(0.003, 4000), 0.35)])

def wood_a():  # 나무 판 툭
    d = 0.22
    body = modal(430, [1, 2.57, 4.1, 6.3], [0.05, 0.025, 0.012, 0.006], [1, .55, .3, .15], d)
    k = fft_filter(noise(0.02), lo=300, hi=3500) * dec(0.02, 0.004, 0.0005)
    return place(d, [(0, body, 1), (0, k, 0.7)])

def wood_b():  # 속 빈 통 소리에 가까운 툭
    d = 0.26
    t = T(d)
    f = 300 * (1 + 0.25 * np.exp(-t / 0.01))
    body = osc(f, shape='sine') * dec(d, 0.045) + modal(300, [2.2, 3.7], [0.02, 0.01], [.4, .2], d)
    k = fft_filter(noise(0.015), lo=500, hi=2500) * dec(0.015, 0.003, 0.0005)
    return place(d, [(0, body, 1), (0, k, 0.5)])

def peg_a():  # 높은 똑
    d = 0.14
    body = modal(1250, [1, 2.9, 5.2], [0.03, 0.012, 0.005], [1, .4, .15], d)
    return place(d, [(0, body, 1), (0, click(0.003), 0.4)])

def peg_b():  # 우드블록 똑(살짝 내려가는 음)
    d = 0.16
    t = T(d)
    f = 950 * (1 + 0.08 * np.exp(-t / 0.008))
    return osc(f, shape='sine') * dec(d, 0.035) + 0.3 * osc(f * 2.6, shape='sine') * dec(d, 0.012)


# ── 데구리: 반복 ──
def roll_a(L=3.0):  # 낮은 드르르(잔잔)
    n = int(L * SR)
    base = fft_filter(noise(L), lo=60, hi=260, circular=True)
    imp = np.zeros(n)
    k = int(L * 34)
    pos = rng.integers(0, n, k)
    imp[pos] = rng.uniform(0.3, 1, k)
    grains = fft_filter(imp, lo=150, hi=900, circular=True)
    y = base / np.std(base) + 0.8 * grains / np.std(grains)
    return y

def roll_b(L=3.0):  # 판 이음새를 넘는 또르르(밝게)
    n = int(L * SR)
    base = fft_filter(noise(L), lo=90, hi=420, circular=True)
    imp = np.zeros(n)
    step = n // int(L * 16)
    for i in range(0, n - step + 1, step):
        imp[(i + rng.integers(-150, 150)) % n] = rng.uniform(.6, 1)
    t = np.arange(400) / SR
    tick = np.sin(2 * np.pi * 700 * t) * np.exp(-t / 0.004)
    ticks = np.real(np.fft.ifft(np.fft.fft(imp) * np.fft.fft(tick, n)))
    return base / np.std(base) * 0.7 + ticks / np.std(ticks) * 0.6

def step_tap(f0, f1, d, nz=0.25, lo=1500):
    t = T(d)
    tone = osc(sweep(f0, f1, d), shape='sine') * dec(d, d / 3.5, 0.001)
    k = fft_filter(noise(0.01), lo=lo, hi=6000) * dec(0.01, 0.002, 0.0003)
    return place(d, [(0, tone, 1), (0, k, nz)])

def steps(L, rate, f0, f1, d, nz=0.25, lo=1500):
    n = int(L * SR)
    y = np.zeros(n)
    cnt = int(round(L * rate))
    for i in range(cnt):
        s = 1 + (0.06 if i % 2 else -0.04) + rng.uniform(-0.03, 0.03)
        tap = step_tap(f0 * s, f1 * s, d, nz, lo) * rng.uniform(.8, 1)
        p = int(i * n / cnt)
        idx = (p + np.arange(len(tap))) % n
        y[idx] += tap
    return y

def steps_light():
    return steps(2.0, 8, 620, 340, 0.05, 0.3, 2500)

def steps_mid():
    return steps(2.0, 6, 340, 190, 0.07, 0.25, 1500)

def steps_heavy():
    return steps(2.0, 4, 170, 90, 0.11, 0.2, 700)


# ── 둥둥라이더 ──
def boing_a():
    d = 0.42
    t = T(d)
    f = 260 * (1 + 0.55 * np.exp(-t / 0.05)) * (1 + 0.12 * np.sin(2 * np.pi * 17 * t) * np.exp(-t / 0.18))
    y = osc(f, shape='tri') * env(d, [(0, 0), (0.006, 1), (0.12, .7), (d, 0)])
    return y + 0.3 * osc(f * 2, shape='sine') * dec(d, 0.06)

def boing_b():  # 더 높은 뾰잉 + 고무 끽
    d = 0.36
    t = T(d)
    f = 420 * (1 - 0.25 * np.exp(-t / 0.03)) * (1 + 0.09 * np.sin(2 * np.pi * 22 * t) * np.exp(-t / 0.12))
    y = osc(f, shape='sine') * env(d, [(0, 0), (0.004, 1), (0.1, .6), (d, 0)])
    sq = svf(noise(0.05), 2200, q=6, mode='bp') * dec(0.05, 0.015)
    return place(d, [(0, y, 1), (0, sq, 0.5)])

def whee_a(d=1.0):
    t = T(d)
    f = sweep(1500, 380, d) * (1 + 0.012 * np.sin(2 * np.pi * 6 * t))
    y = osc(f, shape='sine') * env(d, [(0, 0), (0.04, 1), (d * 0.8, .8), (d, 0)])
    return y + 0.08 * svf(noise(d), f, q=4, mode='bp') * env(d, [(0, 0), (0.04, 1), (d, 0)])

def ding(f, d, tau=0.35, amp=1.0):
    return modal(f, [1, 2.0, 3.01, 4.2], [tau, tau * .5, tau * .3, tau * .2], [amp, amp * .35, amp * .18, amp * .08], d)

def blip(f0, f1, d=0.035):
    return osc(sweep(f0, f1, d), shape='sine') * env(d, [(0, 0), (0.003, 1), (d, 0)])

def shield_a():  # 띵 + 비눗방울 뽀록
    d = 0.9
    parts = [(0, ding(1319, d, 0.3), 0.8)]
    for i, t0 in enumerate([0.05, 0.12, 0.2, 0.27, 0.36]):
        f = rng.uniform(600, 900)
        parts.append((t0, blip(f, f * 2.2), 0.5 - i * 0.05))
    return place(d, parts)

def shield_b():  # 두 음 띵딩 + 감싸는 반짝임
    d = 1.0
    t = T(d)
    sh = svf(noise(d), sweep(1500, 4500, d), q=3, mode='bp') * env(d, [(0, 0), (0.15, 1), (d, 0)]) * (0.6 + 0.4 * np.sin(2 * np.pi * 14 * t))
    return place(d, [(0, ding(1047, d, 0.25), .7), (0.09, ding(1568, d - .09, 0.3), .7), (0, sh, 0.25)])

def super_a():  # 빠른 올라가는 아르페지오
    notes = ['C5', 'E5', 'G5', 'C6', 'E6', 'G6', 'C7']
    st = 0.055
    d = st * len(notes) + 0.25
    parts = []
    for i, n in enumerate(notes):
        f = note(n)
        nd = 0.12 if i < len(notes) - 1 else 0.3
        tone = (osc(f, nd, 'tri') * 0.8 + osc(f, nd, 'pulse25') * 0.25) * dec(nd, nd / 2.5, 0.002)
        parts.append((i * st, tone, 0.8))
    return place(d, parts)

def super_b():  # 떨리며 올라가는 파워업
    d = 0.75
    t = T(d)
    f = sweep(300, 1250, d) * (1 + 0.06 * np.sign(np.sin(2 * np.pi * 24 * t)))
    y = osc(f, shape='tri') * env(d, [(0, 0), (0.02, 1), (d * 0.85, 1), (d, 0)])
    return place(d + 0.3, [(0, y, .8), (d - 0.05, ding(note('C7'), 0.35, 0.15), .5)])

def heavy_a():  # 뚜—웅 내려감
    d = 0.8
    t = T(d)
    f = sweep(520, 170, d) * (1 + 0.04 * np.sin(2 * np.pi * sweep(9, 4, d, 'lin') * t))
    y = osc(f, shape='tri') * env(d, [(0, 0), (0.02, 1), (0.6, .8), (d, 0)])
    return y + 0.25 * osc(f / 2, shape='sine') * env(d, [(0, 0), (0.1, 1), (d, 0)])

def heavy_b():  # 두 음 '뚜-웅'
    a = osc(note('G4'), 0.18, 'pulse25') * env(0.18, [(0, 0), (0.01, 1), (0.15, .8), (0.18, 0)])
    d2 = 0.55
    t = T(d2)
    f2 = sweep(note('D4'), note('G3'), d2) * (1 + 0.03 * np.sin(2 * np.pi * 6 * t))
    b = osc(f2, shape='pulse25') * env(d2, [(0, 0), (0.02, 1), (0.4, .7), (d2, 0)])
    return fft_filter(place(0.8, [(0, a, .8), (0.2, b, .9)]), hi=2500)

def fuse(d):
    t = T(d)
    y = fft_filter(noise(d), lo=3000, hi=9000) * 0.25
    n = int(d * 60)
    for p in rng.integers(0, len(t) - 400, n):
        y[p:p + 400] += fft_filter(noise(400 / SR), lo=1500) * np.exp(-np.arange(400) / 40) * rng.uniform(.5, 1.5)
    return y

def boom(d=0.9, f0=120):
    nb = fft_filter(noise(d), hi=500) * env(d, [(0, 0), (0.005, 1), (0.12, .5), (d, 0)]) * 2
    low = osc(sweep(f0, 38, d), shape='sine') * dec(d, 0.22, 0.003)
    puff = fft_filter(noise(0.25), lo=800, hi=4000) * dec(0.25, 0.06, 0.002) * .6
    return place(d, [(0, nb, 1), (0, low, 1.1), (0, puff, 1)])

def bomb_a():
    return place(1.45, [(0, fuse(0.5), .5), (0.5, boom(0.95), 1)])

def rocket_a():
    d = 0.85
    t = T(d)
    fc = sweep(400, 3500, d)
    y = svf(noise(d), fc, q=2.5, mode='bp') * env(d, [(0, 0), (0.35, 1), (0.7, .8), (d, 0)])
    tone = osc(sweep(300, 1100, d), shape='sine') * env(d, [(0, 0), (0.3, .4), (0.7, .3), (d, 0)])
    return y + tone * 0.35

def warn_a():  # 지지직
    d = 0.7
    t = T(d)
    gate = np.resize((rng.uniform(0, 1, int(d * 90)) > 0.45).repeat(int(SR / 90) + 1), len(t)).astype(float)
    buzz = osc(110, d, 'saw') * gate
    buzz = svf(buzz, 1800, q=1.5, mode='bp')
    sp = np.zeros(len(t))
    for p in rng.integers(0, len(t) - 300, 25):
        sp[p:p + 300] += fft_filter(noise(300 / SR), lo=2500) * np.exp(-np.arange(300) / 25)
    return (buzz * 0.8 + sp * 0.5) * env(d, [(0, .3), (0.5, 1), (0.66, 1), (d, 0)])

def strike_syn():
    d = 1.6
    crack = fft_filter(noise(0.18), lo=1500) * dec(0.18, 0.03, 0.0005)
    zap = osc(sweep(1800, 300, 0.12), shape='saw') * dec(0.12, 0.05) * 0.35
    bm = fft_filter(noise(d), hi=220) * env(d, [(0, 0), (0.03, 1), (0.25, .6), (d, 0)]) * 2.5
    low = osc(sweep(70, 38, d), shape='sine') * dec(d, 0.35, 0.01) * 0.8
    return place(d, [(0, zap, 1), (0.01, crack, 1), (0.04, bm, 1), (0.04, low, 1)])

def thud_a():
    d = 0.7
    low = osc(sweep(110, 42, 0.5), shape='sine') * dec(0.5, 0.12, 0.002)
    nb = fft_filter(noise(0.3), hi=300) * dec(0.3, 0.06, 0.001) * 1.5
    dust = fft_filter(noise(0.4), lo=1500, hi=6000) * env(0.4, [(0, 0), (0.03, 1), (0.4, 0)]) * 0.15
    return place(d, [(0, low, 1), (0, nb, 1), (0.02, dust, 1)])

def bell(f, d, tau=1.2):
    return modal(f, [1, 2.0, 2.76, 4.07, 5.4], [tau, tau * .7, tau * .4, tau * .25, tau * .15], [1, .5, .45, .2, .1], d)

def grave_a():  # 쿵 + 뎅(낮은 종)
    d = 1.9
    stone = modal(180, [1, 2.3, 3.6], [0.06, 0.03, 0.015], [1, .5, .3], 0.4) + fft_filter(noise(0.4), hi=400) * dec(0.4, 0.05, 0.001)
    return place(d, [(0, stone, 1), (0, thud_a()[:int(0.4 * SR)], 0.6), (0.14, bell(523, d - 0.14), 0.55)])

def grave_b():  # 작은 쿵 + 높은 뗑(귀엽게)
    d = 1.5
    return place(d, [(0, thud_a()[:int(0.35 * SR)], 0.6), (0.1, bell(784, d - 0.1, 0.8), 0.6)])

def xylo(f, d=0.35):
    return modal(f, [1, 3.93, 9.2], [d / 3, d / 10, d / 25], [1, .25, .08], d)

def tease_a():  # 얼레리 꼴레리 (솔미라솔미)
    seq = [('G5', 0.0), ('E5', 0.22), ('A5', 0.44), ('G5', 0.66), ('E5', 0.88)]
    return place(1.4, [(t0, xylo(note(n), 0.45), 1) for n, t0 in seq])

def tease_b():  # 따-라-란~ (마지막 음 와와 흔들기)
    parts = [(0.0, xylo(note('C6'), 0.3), .8), (0.14, xylo(note('G5'), 0.3), .8)]
    d = 0.9
    t = T(d)
    f = note('C5') * (1 + 0.025 * np.sin(2 * np.pi * 7 * t))
    w = osc(f, shape='saw') * env(d, [(0, 0), (0.02, 1), (0.6, .8), (d, 0)])
    w = svf(w, 900 + 700 * (0.5 + 0.5 * np.sin(2 * np.pi * 3.5 * t - 1.5)), q=2.5, mode='lp')
    parts.append((0.3, w, .7))
    return place(1.25, parts)

def gate_syn():
    latch = modal(2600, [1, 1.9], [0.012, 0.006], [1, .4], 0.05)
    clunk = place(0.3, [(0, modal(220, [1, 2.4, 3.9], [0.06, 0.03, 0.015], [1, .5, .3], 0.3), 1),
                        (0, fft_filter(noise(0.03), lo=200, hi=2000) * dec(0.03, 0.006, 0.0005), .8)])
    d = 0.35
    t = T(d)
    cr = svf(osc(85 * (1 + 0.3 * rng.standard_normal(len(t)).cumsum() / 300 % 1), shape='saw'), 900, q=4, mode='bp') * env(d, [(0, 0), (0.05, 1), (d, 0)])
    return place(0.75, [(0, latch, .6), (0.05, cr, .3), (0.32, clunk, 1)])

def pour_syn():
    d = 1.5
    parts = []
    for i in range(140):
        t0 = 1.3 * rng.beta(1.2, 3.5)
        f = rng.uniform(1700, 4200)
        parts.append((t0, modal(f, [1, 1.5], [0.012, 0.006], [1, .3], 0.05), rng.uniform(.15, .45)))
    rumble = fft_filter(noise(d), lo=60, hi=300) * env(d, [(0, 0), (0.1, 1), (0.6, .6), (d, 0)]) * 0.6
    parts.append((0, rumble, 1))
    return place(d, parts)

def ready_a():  # 띵↗ 두 음
    return place(0.6, [(0, ding(note('C6'), 0.3, 0.12), .8), (0.08, ding(note('G6'), 0.5, 0.2), .8)])

def ready_b():  # 한 음이 위로 휘는 띠잉
    d = 0.45
    f = 880 * (1.5 ** np.clip(T(d) / 0.07, 0, 1))
    return osc(f, shape='sine') * dec(d, 0.12, 0.002) + 0.2 * osc(f * 2, shape='sine') * dec(d, 0.05)

def card_a():  # 슉 착
    d = 0.32
    sw = svf(noise(0.14), sweep(800, 3200, 0.14), q=2, mode='bp') * env(0.14, [(0, 0), (0.1, 1), (0.14, 0)])
    snap = place(0.15, [(0, modal(1500, [1, 2.4], [0.012, 0.006], [1, .4], 0.15), .7),
                        (0, osc(sweep(220, 140, 0.1), shape='sine') * dec(0.1, 0.03), .9)])
    return place(d, [(0, sw, .6), (0.13, snap, 1)])

def card_b():  # 스윽 톡(부드럽게)
    d = 0.4
    sw = svf(noise(0.22), sweep(500, 1800, 0.22), q=1.2, mode='bp') * env(0.22, [(0, 0), (0.18, 1), (0.22, 0)])
    tap = place(0.15, [(0, osc(sweep(300, 180, 0.1), shape='sine') * dec(0.1, 0.035), 1), (0, click(0.003, 3000), 0.2)])
    return place(d, [(0, sw, .5), (0.21, tap, 1)])
