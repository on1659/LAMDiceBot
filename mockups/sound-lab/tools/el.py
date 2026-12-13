"""ElevenLabs 효과음 API — 키는 LAMDiceBot/.env 에서 읽고 출력하지 않는다."""
import os, json, urllib.request, concurrent.futures as cf

KEY = next(l.split('=', 1)[1].strip().strip('"\'') for l in open('/Users/radar/Work/LAMDiceBot/.env') if l.startswith('ELEVENLABS_API_KEY='))
WORK = os.environ.get('SOUND_LAB_WORK', os.path.expanduser('~/.cache/lamdice-sound-lab'))
RAW = os.path.join(WORK, 'el')  # ElevenLabs 원본(다시 돌려도 크레딧 안 쓰게 캐시)
os.makedirs(RAW, exist_ok=True)


def credits():
    r = urllib.request.Request('https://api.elevenlabs.io/v1/user/subscription', headers={'xi-api-key': KEY})
    d = json.load(urllib.request.urlopen(r))
    return d['character_count'], d['character_limit']


def gen1(job):
    name, text, dur, infl, loop = job
    path = os.path.join(RAW, name + '.mp3')
    if os.path.exists(path):
        return name, path, 'cached'
    body = {'text': text, 'prompt_influence': infl, 'model_id': 'eleven_text_to_sound_v2'}
    if dur:
        body['duration_seconds'] = dur
    if loop:
        body['loop'] = True
    r = urllib.request.Request('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128',
                               data=json.dumps(body).encode(), method='POST',
                               headers={'xi-api-key': KEY, 'Content-Type': 'application/json'})
    try:
        data = urllib.request.urlopen(r, timeout=120).read()
    except urllib.error.HTTPError as e:
        return name, None, f'HTTP {e.code} {e.read()[:200]!r}'
    open(path, 'wb').write(data)
    return name, path, 'ok'


def gen(jobs):
    """jobs=[(이름, 문구, 길이초 또는 None, prompt_influence, loop)] — 동시 4개."""
    with cf.ThreadPoolExecutor(4) as ex:
        return list(ex.map(gen1, jobs))
