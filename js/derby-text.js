// 데리스 경주 화면 글자(실황 자막·도장·머리 위 배지·전광판) — js/derby-3d.js·js/derby-3d-world.js 가 읽는다.
// 정본은 데구리 단독판 js/i18n/ko/derby.js. 이름(window.DeguriI18n.t)과 키를 단독판과 같게 두어 다음 역반영 때 3D 파일을 그대로 대볼 수 있다.
// 방 게임(고르기·N등 투표·재경기)에만 있는 문구는 room 아래에 둔다.
(function (root) {
    'use strict';
    const DICT = {
        creature: { hedgehog: '고슴도치', turtle: '거북이', panda: '판다', hamster: '햄스터', pufferfish: '복어', raccoon: '너구리', rabbit: '토끼', ribbonpig: '돼지', cat: '고양이', penguin: '펭귄' },
        derby: {
            title: '데리스',
            canvas: '데리스 3D 동물 경주',
            course: { 0: '솔바람 주로', 1: '푸른 능선 주로', 2: '노을 숲 주로', 3: '솔바람 단거리', 4: '푸른 능선 단거리', 5: '노을 숲 단거리' },   // 3~5 = 단거리(js/derby-course.js COURSES)
            sky: { 0: '맑음', 1: '흐림', 2: '노을 · 진흙', 3: '맑음', 4: '흐림', 5: '노을 · 진흙' },
            skill: { lead: '앞자리 지키기', late: '막판 스퍼트', mid: '바람 타기', duel: '끝까지 힘내기', whim: '신나게 달리기', root: '꾸준한 걸음' },
            word: { rank: '{n}등', last: '꼴찌' },
            intro: { title: '데리스 경주', info: '{m}m · {sky} · {target} 당첨' },
            chip: { slot: '{target} 당첨' },
            place: { rank: '{n}등', win: '{n}등 ★당첨' },
            bar: { finish: '결승' },
            festival: {
                approach: {
                    ducks: '잠깐, 오리 가족이 건너요!', seesaw: '{name} 앞에 널빤지가…',
                    shot: '{other}, 갑자기 멈춥니다!', reflect: '{name}, 갑자기 멈춥니다!',
                    meteor: '주로에 저 그림자는 뭐죠?', cart: '{name}, 수레를 발견했습니다!',
                    ufo: '{name} 위에 비행접시가!', magnet: '{name}, 자석을 꺼냅니다!',
                    banana: '{name} 앞에 바나나 껍질!', fake: '벌써 결승선인가요?',
                    giant: '주로 한가운데 커다란 버섯!', portal: '{name} 앞에 문이 열립니다!',
                    drone: '드론이 내려옵니다!', skate: '누가 보드를 두고 갔죠?'
                },
                contact: {
                    ducks: '{name}, 오리 가족에게 양보!', seesaw: '주사위가 쿵! {name} 날아갑니다!',
                    shot: '{other}의 공에 {name} 명중!', reflect: '{other} 반사! {name}, 자기가 맞았어요!',
                    miss: '{name} 머리 위로 쏙! 빗나갔어요!', intercept: '웬걸, 지나가던 {name} 명중!',
                    meteor: '운석이 쿵! {name} 휘청!', cart: '{name}, 로켓 수레 발진!',
                    wheel: '잠깐, 바퀴만 앞서가요!', ufo: '{name}, 공중에 붙잡혔어요!',
                    magnet: '{name}, {other} 뒤로 쭉 당겨집니다!', banana: '{name} 미끌! 뒤에 {other}도!',
                    fake: '{name}, 세리머니가 너무 일렀어요!', giant: '{name} 쑥쑥! {other} 휘청!',
                    portal: '{name}, 지름길을 찾았어요!', missedPortal: '{name}, 문 안에서 길을 잃었어요!',
                    drone: '{name}, 드론 타고 추월 시도!', skate: '{name}, 보드 타고 질주!'
                }
            },
            stamp: {
                go: '출발!', throw: '휙!', hit: '데굴데굴!', dodge: '피했다!', late: '늦은 출발', photo: '사진 판정!', finalStretch: '마지막 직선',
                trip: '꽈당!', stumble: '휘청!', dizzy: '빙글빙글', knock: '쾅!', jump: '훌쩍!', boulder: '바위다!', taunt: '약 올리기', boost: '불꽃 질주!', leap: '훌쩍!'
            },
            badge: { bump: '밀림!', hit: '데굴', dodge: '피함', late: '늦음', trip: '꽈당', stumble: '휘청', dizzy: '빙글', knock: '쾅', jump: '훌쩍', taunt: '메롱', leap: '훌쩍' },
            cast: {
                run: '{course}, {n}마리가 달립니다.',
                rear: '꼬리가 들썩들썩… 출발을 기다립니다.',
                ready: '준비를 마쳤습니다…',
                go: '출발했습니다!',
                skill: '{name} 「{skill}」!',
                itemThrow: '{name}, 등 뒤에서 솔방울을 꺼냅니다!',
                itemOther: '{name}, 뭔가 꺼냅니다!',
                throw: '솔방울을 던졌습니다! {name}{eulreul} 노립니다!',
                hit: '{name}, 솔방울에 맞고 데굴데굴 굴러갑니다!',
                dodge: '{name}, 휙 피합니다!',
                miss: '솔방울이 빗나갑니다.',
                late: '{name} 출발이 늦었습니다!',
                lead: '선두가 바뀝니다! {name} 앞으로!',
                first: '{name} 1등으로 들어옵니다!',
                placed: '{n}등은 {name}.',
                winner: '{name}, 마지막으로 들어옵니다!',
                trip: '앗, {name} 돌멩이에 걸려 넘어졌습니다!',
                stumble: '{name} 돌멩이를 밟고 휘청!',
                dizzy: '{name} 어지러운지 비틀비틀 맴돕니다!',
                knock: '바위에 {name} 나가떨어집니다!',
                jump: '{name} 바위를 훌쩍 뛰어넘습니다!',
                boulder: '안쪽에서 바위가 굴러 나옵니다!',
                taunt: '{name} 멈춰 서서 뒤를 보고 약을 올립니다! 이래도 되나요?',
                tired: '{name} 다리가 무거워졌습니다.',
                boost: '{name}, 고추 한 입! 발에서 불꽃이 튑니다!',
                leap: '{name}, 훌쩍 날아올라 앞을 넘어갑니다!',
                leapHop: '{name}, 깡충 뛰며 속도를 냅니다!',
                pass: '{up}, {down}{eulreul} 제칩니다! 이제 {target}{eunneun} {slot}!',
                side: '{a}·{b}, 나란히 달립니다!',
                close: '선두 {a}, {b}{iga} 바짝 붙었습니다!',
                chase: '선두는 {a}! {b}{iga} 뒤를 쫓습니다.',
                behind: '{a} 앞, {b} 그 뒤!',
                alone: '{name}, 혼자 크게 앞서 나갑니다!',
                away: '{name}{iga} 저만치 달아납니다!',
                slotNow: '지금 {target}{eunneun} {name}!',
                finalStretch: '마지막 직선! 여기서부터 승부입니다!',
                battle: '{target} 자리를 두고 {a}·{b}! 누가 {target}일까요!',
                battleOne: '{name}, 이대로 {target}인가!'
            },
            board: { title: '{course} · {m}m', confirm: '확정', judge: '사진 판정 중', win: '★당첨', time: '{s}초', winner: '당첨 {name}', solo: '혼자 달렸어요' },
            // ─── 방 게임에만 있는 문구 ───
            room: {
                inset: '내 동물', mine: '내 {name}', me: '나', meTag: '(나)', lead: '선두!',
                others: '{name} 외 {n}명',
                goal: '목표 {target}', now: '지금 {n}위', done: '{n}등 확정',
                run: '{n}마리가 달립니다', runOf: '{all}마리 중 {n}마리가 달립니다',
                sprint: '단거리 경주', rematch: '단거리 재경기',
                long: '{course}, {run}.', short: '단거리! {run}. 바로 출발!', redist: '모두 같은 동물이라 무작위로 다시 나눴어요!',
                warm: '출발 전에 몸 풀기!',
                finish: '{n}등 {name}!', finishWin: '{n}등 {name}! {who}님 당첨입니다!', finishTie: '{n}등 {name}! {who}님 동점입니다!',
                meLead: '{name}{iga} 앞에서 끌고 갑니다!', meNear: '{name}{eunneun} 앞쪽에서 기회를 노립니다.', meClose: '{name}, 선두가 눈앞입니다!',
                meSlot: '{name}, 지금 {target}! 이대로면 당첨입니다!', meMid: '{name}{eunneun} 가운데서 힘을 아낍니다.', meBack: '{name}, 뒤에서 따라붙어야 합니다!',
                tie: '동점 {name} · 재경기', none: '{n}등은 고른 사람이 없어요 · 재경기'
            }
        }
    };
    function t(key, params) {
        const v = key.split('.').reduce((o, k) => (o == null ? o : o[k]), DICT);
        if (typeof v !== 'string') { console.warn('[데리스] 사전에 없는 글자:', key); return key; }
        return params ? v.replace(/\{(\w+)\}/g, (m, k) => (params[k] === undefined ? m : String(params[k]))) : v;
    }
    root.DeguriI18n = { t };
})(window);
