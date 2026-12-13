# 데구리 3D 모델 사용법

Claude에게 줄 작업 범위는 완성된 캐릭터를 불러와 사용하는 것입니다. 원본 비율, 외곽선, 스킨, 종별 달리기와 승리 동작을 유지해 주세요.

**저장소 경로** `LAMDiceBot/tools/deguri3d/` · **Three.js** `0.187.0`

GLB에는 기본 걷기 또는 유영을 담은 `Walk`만 들어 있습니다. 전력질주와 승리 동작은 `race/motion.js`가 뼈대를 직접 움직입니다. GLB만 복사하면 이 동작과 스킨이 빠집니다.

## 1. 모델 확인

저장소 루트에서 아래 명령을 실행한 뒤 생성된 `tools/deguri3d/crew/Closet.html`을 브라우저에서 엽니다. 동물을 선택하고 스킨, 걷기, 달리기, 회전으로 확인할 수 있습니다.

```sh
cd tools/deguri3d/crew/viewer
npm ci
npm run build
```

| 상대 경로 | 용도 |
|---|---|
| `crew/catalog.json` | 동물 ID, 이름, 색상 팔레트와 장비 크기 |
| `crew/models/<id>.glb` | 뼈대와 기본 동작이 포함된 모델 10종 |
| `crew/gear/hat.glb`, `crew/gear/bow.glb` | 모자와 나비넥타이. 기본 스킨도 생성 시 두 파일이 필요 |
| `crew/viewer/character.js`, `headwear.js` | 모델 복제, 외곽선과 재질 처리, 장식 부착, 스킨 교체 |
| `race/motion.js` | 대기, 준비, 질주, 휴식, 승리 포즈 |
| `race/boosts.js`, `motifs.js`, `course.js` | 선택 사항. 동물별 부스터와 시연 시간 상수 |
| `crew/viewer/app.js` | 옷장에서 모델을 전환하고 자세를 초기화하는 사용 예시 |

## 2. 모델 한 마리 불러오기

아래는 `tools/deguri3d/` 기준 ES 모듈 예시입니다. 앱에서 `three`와 `three/addons/`를 같은 버전으로 해석하고, `crew/`의 JSON과 GLB가 아래 URL에서 제공되도록 설정하세요. `scene`은 호출하는 쪽의 Three.js 장면입니다. 이 예시처럼 fetch를 쓸 때는 HTTP 환경에서 실행하세요. 위의 옷장 빌드는 데이터를 내장하므로 오프라인에서도 열립니다.

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCharacter } from './crew/viewer/character.js';
import { makeMotion, STRIDE } from './race/motion.js';

const root = new URL('./crew/', import.meta.url);
const loader = new GLTFLoader();
const load = path => loader.loadAsync(new URL(path, root).href);
const [{ animals }, hat, bow] = await Promise.all([
  fetch(new URL('catalog.json', root)).then(r => r.json()),
  load('gear/hat.glb'),
  load('gear/bow.glb')
]);

const id = 'rabbit';
const spec = animals.find(a => a.id === id);
if (!spec) throw new Error('Unknown animal ' + id);
const file = await load('models/' + id + '.glb');
const actor = createCharacter(file, spec, { hat, bow });
const pose = makeMotion(actor.model, id, 0);
actor.setSkin('base');
scene.add(actor.model);

function update(seconds, distance) {
  actor.model.position.z = distance;
  pose('run', seconds, distance * STRIDE, 1, 1);
}
```

렌더링 직전에 매 프레임 `update(경과초, 누적이동거리)`를 호출합니다. 기본 축은 Y가 위, +Z가 전방, 바닥이 Y=0입니다. 모델의 이동과 방향은 바깥 그룹으로 제어해도 됩니다. 제자리 미리보기에서는 `pose('run', seconds, seconds * 2.8, 1, 1)`을 사용하세요.

로드한 GLTF는 캐시해도 됩니다. 같은 동물이 두 마리라면 각각 `createCharacter`와 `makeMotion`을 호출하세요. 모델마다 독립된 뼈대가 필요합니다. 세 번째 인수인 0은 발걸음 타이밍을 구분하는 인덱스입니다. 두 함수 모두 생성할 때 한 번만 호출합니다.

## 3. 스킨과 크기

| 동물 | 모델 ID | 전용 색상 ID | 기존 시연 배율 |
|---|---|---|---:|
| 펭귄 | penguin | strawberry | 1.21 |
| 고양이 | cat | icicle | 1.06 |
| 판다 | panda | brown | 1.11 |
| 돼지 | ribbonpig | gold | 1.21 |
| 토끼 | rabbit | sky | 1.18 |
| 햄스터 | hamster | choco | 1.07 |
| 너구리 | raccoon | white | 1.15 |
| 고슴도치 | hedgehog | blueberry | 1.04 |
| 거북이 | turtle | mint | 1.12 |
| 복어 | pufferfish | blue | 1.10 |

```js
actor.model.scale.setScalar(1.18);       // 토끼 시연 배율
actor.setSkin(spec.skin);               // 토끼면 sky
actor.setSkin('bloom', { bow: true });  // 벚꽃과 나비넥타이
actor.setSkin('gentleman');             // 모자와 나비넥타이
actor.setSkin('base');                  // 기본으로 복원
```

각 줄은 별도 선택 예시입니다. 공통 장식은 `bloom`, `sprout`, `royal`입니다. `hat: true`를 지정하면 다른 머리 장식은 숨겨집니다. 장비는 `slot_hat`, `slot_neck`에 자동 부착됩니다. 외곽선용 `_ink` 메시와 원래 뼈 이름을 유지하세요.

## 4. 동작 전환

`pose(mode, seconds, cycles, intensity, load)`를 매 프레임 호출합니다. `seconds`는 해당 동작이 시작된 뒤 누적한 초, `cycles`는 누적 보폭입니다. `intensity`와 `load`는 0~1 범위의 힘과 몸 기울기입니다. 동물별 발놀림 배율은 내부에서 적용합니다.

| 동작 | 호출 예시 |
|---|---|
| 대기 | `pose('idle', t, 0, 0)` |
| 출발 준비 | `pose('ready', t, 0, 0)` |
| 전력질주 | `pose('run', t, distance * STRIDE, 1, 1)` |
| 숨 고르기 | `pose('rest', t, 0, 0)` |
| 승리 | `pose('win', t, 0, 0)`으로 진입 시 t를 0부터 증가 |

기본 걷기는 `actor.action.reset().play()` 후 프레임마다 `actor.mixer.update(deltaSeconds)`를 호출합니다. 수동 포즈로 넘어갈 때는 `actor.action.stop()` 후 믹서 갱신을 멈춥니다. 다시 걷기로 돌아갈 때는 생성 직후 저장한 각 뼈의 위치·회전·크기를 복원하고 햄스터의 `SprintBrows`를 숨깁니다. `crew/viewer/app.js`의 `resetPose` 구현을 참고하세요.

- 펭귄·판다·고슴도치·햄스터는 두 발이 잠시 뜨는 빠른 교차 보폭을 씁니다.
- 고양이·너구리는 네 발을 모았다가 뻗습니다. 토끼는 앞발을 모으고 높이 뜁니다.
- 거북이는 대각선으로 발을 밀고 돼지는 짧은 보폭으로 뜁니다. 복어는 속도가 붙으면 몸을 낮추고 꼬리로 추진합니다.

## 5. 선택 사항인 부스터

`makeBoosts(scene)`는 장면당 한 번 생성합니다. 반환된 함수에는 매 프레임 선수 배열, 시연 경과 초, 동작 줄이기 여부를 전달합니다. 아래는 위 토끼를 원점에서 +Z 방향으로 이동시키는 사용 예시입니다.

```js
import { makeBoosts } from './race/boosts.js';

const boosts = makeBoosts(scene);
const path = { distance: t => Math.max(0, t) * 4.6 };
const runner = { spec, i: 0, path, x: 0, z: 0, distance: 0 };
function preview(t) {
  runner.distance = runner.z = path.distance(t);
  update(t, runner.distance);
  boosts([runner], t, false);
}
```

`path.distance(t)`는 지정한 시각의 누적 이동거리를 돌려줍니다. `x, z`는 장면 좌표입니다. 시연용 부스터는 18초 기준으로 세 구간에서 자동 발동하고 동물 ID별로 효과 하나를 재사용합니다. 같은 종을 동시에 여러 마리 표시할 경우 효과 캐시 키를 개체별로 구분해야 합니다. 부스터 자체는 모델의 위치나 속도를 바꾸지 않습니다.
