# 소리 실험실 도구

`../index.html`(듣기 페이지)과 `../snd/`(후보 mp3, 반복 소리는 이음매 확인용 wav 도 같이)를 만든 스크립트.
게임 코드·`assets/sounds/`·`sound-config.json` 은 건드리지 않는다.

- `data.js` — 소리 목록 원본(R 줄·P 만들 순서·GR 묶음). 소리 목록 아티팩트에서 가져온 사본.
- `syn.py` — numpy 합성 도구 + 다듬기(앞뒤 무음 제거·최대 -1.5dB·평균 -15dB 상한·mp3 128k).
- `recipes.py` — 1차 소리 합성 레시피.
- `el.py` — ElevenLabs 효과음 API. 키는 `LAMDiceBot/.env` 의 `ELEVENLABS_API_KEY` 를 읽는다. 원본은 `~/.cache/lamdice-sound-lab/el/` 에 캐시(같은 이름이면 다시 안 뽑음).
- `make1.py` — 1차 후보 만들기. `build_page.py` — `page.html` 틀에 자료를 넣어 `../index.html` 생성.
- `ana.py` — 파일별 길이·딸깍 수·음 높이 흐름을 숫자로 보는 분석(귀 대신 쓰는 점검).

```
/opt/homebrew/bin/python3.14 make1.py && /opt/homebrew/bin/python3.14 build_page.py
```
