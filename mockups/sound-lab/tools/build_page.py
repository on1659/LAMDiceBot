"""manifest.json + 목록 자료(data.js) → mockups/sound-lab/index.html"""
import json, os, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
LAB = os.path.abspath(os.path.join(HERE, '..'))
WORK = os.environ.get('SOUND_LAB_WORK', os.path.expanduser('~/.cache/lamdice-sound-lab'))
man = json.load(open(os.path.join(WORK, 'manifest.json')))
R = json.loads(subprocess.run(['node', '-e', '''
const fs=require("fs");const m={};new Function("m",fs.readFileSync(process.argv[1],"utf8")+";m.R=R;m.GR=GR")(m);
process.stdout.write(JSON.stringify({R:m.R.map(r=>({g:r[0],scene:r[1],name:r[2],when:r[3],feel:r[4],vol:r[5],kind:r[6],st:r[7],key:r[8]||"",ord:r[9]||0,grp:r.grp})),GR:m.GR}))''',
    os.path.join(HERE, 'data.js')], capture_output=True, text=True, check=True).stdout)
rows, GR = R['R'], R['GR']


def members(first):
    g = rows[first].get('grp')
    ids = GR[g][2] if g is not None else [first]
    return dict(group=GR[g][0] if g is not None else '', how=GR[g][1] if g is not None else '',
                rows=[dict(n=n, g=rows[n]['g'], name=rows[n]['name'], ord=rows[n]['ord'], st=rows[n]['st'], key=rows[n]['key']) for n in ids])


def head(n):
    r = rows[n]
    return dict(g=r['g'], name=r['name'], when=r['when'], feel=r['feel'], vol=r['vol'], kind=r['kind'], st=r['st'], key=r['key'])


data = dict(sounds=[], fills=[])
for s in man['sounds']:
    d = dict(id=s['id'], head=[head(n) for n in s['rows']], loop=s.get('loop', False), tip=s.get('tip', ''), vars=s.get('vars', []),
             cands=[dict(label=c['label'], m=c['m'], file=c.get('wav') or c.get('file'), mp3=c.get('file'), dur=c.get('meas', {}).get('dur'),
                         prompt=c.get('text') or '') for c in s['cands'] if not c.get('fail')])
    d.update(members(s['rows'][0]))
    data['sounds'].append(d)
for f in man['fills']:
    d = dict(id=f['id'], head=[head(n) for n in f['rows']], key=f['key'], file=f['file'], vars=f.get('vars', []))
    d.update(members(f['rows'][0]))
    data['fills'].append(d)

# EL 문구는 cmp_* 재사용분에 안 들어 있으니 비교 스크립트의 문구를 채워 넣는다
CMP = {'cmp_tok_b': 'one small wooden toy bead tap, clean short tick, cartoon game sound effect, loud and close',
       'cmp_boing_a': 'two rubber party balloons bumping together, bouncy boing squeak, cute cartoon game sound',
       'cmp_whee_a': 'slide whistle falling down in pitch, cartoon falling sound, cute, 1 second',
       'cmp_whee_b': 'cartoon character falling whistle, descending wheee, playful children game',
       'cmp_thunder_a': 'cartoon lightning strike, sharp electric crack then short thunder boom, cute game sound, not scary',
       'cmp_thunder_b': 'lightning bolt zap and thunder clap, punchy, short, arcade game'}
for s, d in zip(man['sounds'], data['sounds']):
    ok = [c for c in s['cands'] if not c.get('fail')]
    for c, dc in zip(ok, d['cands']):
        if c['m'] == 'el' and not dc['prompt']:
            dc['prompt'] = CMP.get(c['job'], '')

json.dump(dict(data, credits=man['credits']), open(os.path.join(LAB, 'sounds.json'), 'w'), ensure_ascii=False, indent=1)

HTML = open(os.path.join(HERE, 'page.html')).read().replace('/*DATA*/', json.dumps(data, ensure_ascii=False))
open(os.path.join(LAB, 'index.html'), 'w').write(HTML)
print('ok', len(data['sounds']), 'sounds', sum(len(s['cands']) for s in data['sounds']), 'cands', len(data['fills']), 'fills')
