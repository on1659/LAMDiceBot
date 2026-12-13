"""1차 소리 후보 만들기 → mockups/sound-lab/snd/ + manifest.json"""
import sys, os, json, shutil, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from syn import *
import recipes as rc
import el

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
OUT = os.path.join(REPO, 'mockups/sound-lab/snd')
TMP = os.path.join(el.WORK, 'tmp')
os.makedirs(OUT, exist_ok=True); os.makedirs(TMP, exist_ok=True)

S = lambda fn, label, **kw: dict(m='syn', fn=fn, label=label, **kw)
E = lambda job, label, text=None, dur=1.0, infl=0.6, loop=False, **kw: dict(m='el', job=job, text=text, dur=dur, infl=infl, loop=loop, label=label, **kw)

# 소리 하나 = 묶음 하나(또는 묶음 없는 줄 하나). rows 는 R 줄 번호(1차 줄 먼저).
SOUNDS = [
 dict(id='marble_tok', rows=[9], cands=[
   S(rc.marble_a, '단단한 구슬 톡'), S(rc.marble_b, '둥글고 낮은 톡'),
   E('cmp_tok_b', '나무 구슬 톡 (ElevenLabs)')],
   tip='세기 3단은 같은 파일을 음량만 바꿔 틉니다. 아래 "세기 3단" 버튼으로 미리 들어 보세요.',
   vars=[dict(label='세기 3단', seq=[[0, 1, .35], [.25, 1, .65], [.5, 1, 1]])]),
 dict(id='wood_tok', rows=[10, 12], cands=[
   S(rc.wood_a, '나무 판 툭'), S(rc.wood_b, '속 빈 통 소리'),
   E('wood_el_a', '나무 판 툭 (ElevenLabs)', 'loud close-up knock: a wooden ball hits a wooden plank once, single hollow tock, toy, cartoon', 1.0),
   E('wood_el_b', '나무 블록 툭 (ElevenLabs)', 'loud wooden block hit, one clear thock, cute cartoon game sound, close mic', 1.0)],
   vars=[dict(label='낮게 — 통나무', seq=[[0, .68, 1]])]),
 dict(id='peg_tok', rows=[11], cands=[
   S(rc.peg_a, '높은 똑'), S(rc.peg_b, '우드블록 똑'),
   E('peg_el_a', '말뚝 똑 (ElevenLabs)', 'tiny high pitched wooden peg tick, pinball bumper tock, cute cartoon, single hit', 0.5)],
   vars=[dict(label='음 높이 섞어 3번 — 핀볼처럼', seq=[[0, 1, 1], [.13, 1.26, .9], [.26, .89, 1]])]),
 dict(id='roll_loop', rows=[8], loop=True, cands=[
   S(rc.roll_a, '낮은 드르르 (잔잔)'), S(rc.roll_b, '판 이음새 또르르 (밝게)'),
   E('roll_el_a', '나무 위 구슬 구르기 (ElevenLabs)', 'a wooden marble rolling continuously on a long wooden track, steady low rumble, seamless loop', 4.0, 0.5, True)],
   tip='빠를수록 크게: 게임에서 음량·빠르기만 바꿉니다. "빠르게" 버튼으로 들어 보세요.',
   vars=[dict(label='빠르게 구를 때', seq=[[0, 1.35, 1]])]),
 dict(id='steps_loop', rows=[67], loop=True, cands=[
   S(rc.steps_light, '가벼운 동물 (토끼·고슴도치)'), S(rc.steps_mid, '보통 동물'), S(rc.steps_heavy, '무거운 동물 (곰·판다)'),
   E('steps_el_a', '총총 발소리 (ElevenLabs)', 'tiny cute animal footsteps, quick pitter patter on a wooden boardwalk, continuous walking, seamless loop', 3.0, 0.5, True)],
   tip='무게별로 2~3가지를 같이 쓰려면 위 합성 3개를 한 세트로 고르면 됩니다.'),
 dict(id='balloon_boing', rows=[95], cands=[
   S(rc.boing_a, '뽀잉 (낮게 출렁)'), S(rc.boing_b, '뾰잉 + 고무 끽'),
   E('cmp_boing_a', '풍선 부딪침 (ElevenLabs)')]),
 dict(id='whee_down', rows=[107, 173], cands=[
   S(rc.whee_a, '슬라이드 휘슬 휘이~'),
   E('cmp_whee_a', '떨어지는 휘슬 A (ElevenLabs)'), E('cmp_whee_b', '떨어지는 휘슬 B (ElevenLabs)')],
   vars=[dict(label='길게 — 낙하산 없이 추락', seq=[[0, .6, 1]])]),
 dict(id='shield_get', rows=[150], cands=[
   S(rc.shield_a, '띵 + 방울 뽀록'), S(rc.shield_b, '띵딩 + 감싸는 반짝임'),
   E('shield_el_a', '비눗방울 방패 (ElevenLabs)', 'magical soap bubble shield forming around a character, soft shimmering ding, cute game power up', 1.2)]),
 dict(id='super_balloon', rows=[151], cands=[
   S(rc.super_a, '빠르게 올라가는 음계'), S(rc.super_b, '떨리며 올라가는 파워업'),
   E('super_el_a', '파워업 (ElevenLabs)', 'cute arcade power up sound, quick rising sparkly tones, cartoon game', 1.0)]),
 dict(id='heavy_balloon', rows=[155], cands=[
   S(rc.heavy_a, '뚜—웅 미끄러져 내려감'), S(rc.heavy_b, '두 음 뚜-웅'),
   E('heavy_el_a', '힘 빠지는 소리 (ElevenLabs)', 'cartoon power down sound, descending heavy wah tone, game debuff, cute', 1.0)]),
 dict(id='bomb_surprise', rows=[157], cands=[
   S(rc.bomb_a, '치지직 + 만화 쾅'),
   E('bomb_el_a', '도화선 + 쾅 (ElevenLabs)', 'cartoon bomb, short fuse sizzle then a punchy comic boom, game sound', 1.6),
   E('bomb_el_b', '귀여운 폭탄 펑 (ElevenLabs)', 'comic bomb explosion poof after a sparkly fuse hiss, cute not scary, cartoon', 1.6)]),
 dict(id='rocket_whoosh', rows=[162, 106], cands=[
   S(rc.rocket_a, '올라가는 바람 슈우웅'),
   E('rocket_el_a', '로켓 슈우웅 (ElevenLabs)', 'cartoon rocket whoosh zooming away upward, quick shoooom, cute game', 1.0),
   E('rocket_el_b', '빠른 쉭 (ElevenLabs)', 'fast whoosh zoom swish, cute game speed booster', 0.8)],
   tip='풍선 놓침은 지금 쓰는 쿵(balloon_bonk) 뒤에 이 소리를 이어 붙이는 자리입니다.'),
 dict(id='thunder_warn', rows=[120], cands=[
   S(rc.warn_a, '지지직 (점점 세게)', gain=3),
   E('warn_el_a', '정전기 지지직 (ElevenLabs)', 'electric static crackle buzz building up, short sparking zzzt, cartoon', 0.8),
   E('warn_el_b', '전기 모으는 소리 (ElevenLabs)', 'cartoon electricity charging up crackle before a lightning strike, short', 0.8)]),
 dict(id='thunder_strike', rows=[121], cands=[
   E('cmp_thunder_a', '찌직 + 쾅 (ElevenLabs A)'), E('cmp_thunder_b', '번개 콰쾅 (ElevenLabs B)'),
   S(rc.strike_syn, '합성 콰쾅', gain=3)]),
 dict(id='big_thud', rows=[174], cands=[
   S(rc.thud_a, '낮은 쿵 + 흙먼지'),
   E('thud_el_a', '큰 쿵 (ElevenLabs)', 'big cartoon thud, heavy body landing on dirt ground, boomy, game sound', 0.8),
   E('thud_el_b', '쿵 + 먼지 퍽 (ElevenLabs)', 'comic heavy fall thump on the ground with a small dust puff, cartoon', 0.8)]),
 dict(id='gravestone', rows=[175], cands=[
   S(rc.grave_a, '쿵 + 낮은 종 뎅'), S(rc.grave_b, '작은 쿵 + 높은 종 뗑'),
   E('grave_el_a', '돌 쿵 + 종 (ElevenLabs)', 'small stone tombstone slamming into the ground followed by a single church bell dong, cartoon, funny', 2.0)]),
 dict(id='winner_tease', rows=[73], cands=[
   S(rc.tease_a, '얼레리 꼴레리 (실로폰)'), S(rc.tease_b, '따-라-란~ (마지막 음 흔들기)'),
   E('tease_el_a', '놀리는 짧은 곡 (ElevenLabs)', 'short playful teasing cartoon jingle, ta-da-daaa, xylophone and kazoo, funny, 2 seconds', 2.0)]),
 dict(id='gate_open', rows=[6], cands=[
   E('gate_el_a', '나무 문 덜컹 (ElevenLabs A)', 'small wooden gate latch unlocking and swinging open with a clunk, cartoon toy', 1.0),
   E('gate_el_b', '나무 뚜껑 탁 (ElevenLabs B)', 'small wooden trapdoor clacking open, single clunk, toy, cartoon', 0.8),
   S(rc.gate_syn, '걸쇠 딸깍 + 삐걱 + 덜컹')]),
 dict(id='marbles_pour', rows=[7], cands=[
   E('pour_el_a', '구슬 쏟아짐 (ElevenLabs A)', 'dozens of marbles pouring out at once and clattering onto a wooden floor', 1.6),
   E('pour_el_b', '나무 구슬 와르르 (ElevenLabs B)', 'a bag of small wooden beads spilling out, many little clicks rolling away, cute', 1.6),
   S(rc.pour_syn, '합성 와르르 (작은 톡 140개)')]),
 dict(id='ready_ding', rows=[183], cands=[
   S(rc.ready_a, '두 음 띵↗'), S(rc.ready_b, '위로 휘는 띠잉'),
   E('ready_el_a', '확인 차임 (ElevenLabs)', 'cute UI confirm sound, two rising chime notes, soft and short', 0.6)],
   vars=[dict(label='거꾸로 — 준비 취소', seq=[[0, 1, 1]], rev=True)]),
 dict(id='card_snap', rows=[193], cands=[
   S(rc.card_a, '슉 착'), S(rc.card_b, '스윽 톡 (부드럽게)'),
   E('card_el_a', '카드 슉 착 (ElevenLabs)', 'quick UI card swoosh up then soft snap into place, cute game', 0.6)]),
]

# 이미 있는 소리로 채우는 1차 줄 — 새로 안 만들고 지금 파일을 들어 보게만 둔다
FILLS = [
 dict(id='fill_inflate', rows=[90], key='balloon_inflate', src='balloon/inflate.mp3',
      vars=[dict(label='출발 때 세 번 점점 높게', seq=[[0, 1, 1], [1, 1.12, 1], [2, 1.26, 1]])]),
 dict(id='fill_pop', rows=[105, 172], key='balloon_pop', src='balloon/pop.mp3',
      vars=[dict(label='느리고 낮게 — 마지막 풍선', seq=[[0, .7, 1]])]),
 dict(id='fill_land', rows=[65], key='balloon_land', src='balloon/land.mp3',
      vars=[dict(label='낮게 — 높은 데서 떨어져 닿음', seq=[[0, .75, 1]])]),
 dict(id='fill_click', rows=[179], key='deguri_bump', src='deguri/bump.mp3'),
 dict(id='fill_coin', rows=[195], key='deguri_gacha_coin', src='deguri/gacha-coin.mp3',
      vars=[dict(label='두 번 겹쳐 — 매일 코인', seq=[[0, 1, 1], [.12, 1.06, .9]])]),
]


def run():
    c0 = el.credits()
    jobs = [(c['job'], c['text'], c['dur'], c['infl'], c['loop']) for s in SOUNDS for c in s['cands'] if c['m'] == 'el' and c['text']]
    for r in el.gen(jobs):
        if r[2] not in ('ok', 'cached'):
            print('EL FAIL', r)
    c1 = el.credits()
    man = []
    for s in SOUNDS:
        loop = s.get('loop', False)
        for i, c in enumerate(s['cands']):
            fid = f"{s['id']}_{'abcd'[i]}"
            dst = os.path.join(OUT, fid + '.mp3')
            if c['m'] == 'syn':
                x = c['fn']()
                x = room(x, 0.1 if loop else 0.12, circular=loop)
                w = os.path.join(TMP, fid + '.wav')
                write_wav(w, x, 0.3, circular=loop)
                src = w
            else:
                src = os.path.join(el.RAW, c['job'] + '.mp3')
                if not os.path.exists(src) or measure(src)['max'] < -25:
                    c['fail'] = True
                    print(fid, 'EL 거의 무음 → 빠짐')
                    continue
                if loop:  # ElevenLabs 반복도 이음매를 직접 겹쳐 맞춘다
                    x = load(src)
                    xf = int(0.25 * SR)
                    L = len(x) - xf - int(0.02 * SR)
                    w = os.path.join(TMP, fid + '.wav')
                    write_wav(w, loop_xfade(x, L, xf))
                    src = w
            c['file'] = fid + '.mp3'
            c['meas'] = finish(src, dst, loop=loop, gain_db=c.get('gain', 0), mono=(c['m'] == 'el' and not loop))
            if loop:
                c['wav'] = fid + '.wav'
                # 이음매 튐 검사: 끝 샘플 → 첫 샘플 차이를 보통 샘플 간 차이와 비교
                y = load(os.path.join(OUT, fid + '.wav'))
                dif = np.abs(np.diff(y))
                c['seam'] = round(float(abs(y[0] - y[-1]) / (np.percentile(dif, 99) + 1e-9)), 2)
            print(fid, c['m'], c['meas'], c.get('seam', ''))
        man.append(s)
    for f in FILLS:
        data = subprocess.run(['git', '-C', REPO, 'show', 'origin/main:assets/sounds/' + f['src']], capture_output=True, check=True).stdout
        p = os.path.join(OUT, 'now_' + f['key'] + '.mp3')
        open(p, 'wb').write(data)
        f['file'] = os.path.basename(p)
        f['meas'] = measure(p)
    # 함수는 JSON 에 못 넣으니 지운다
    for s in SOUNDS:
        for c in s['cands']:
            c.pop('fn', None)
    json.dump(dict(sounds=SOUNDS, fills=FILLS, credits=dict(before=c0, after=c1)),
              open(os.path.join(el.WORK, 'manifest.json'), 'w'), ensure_ascii=False, indent=1)
    print('credits', c0, '→', c1)


if __name__ == '__main__':
    run()
