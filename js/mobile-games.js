// 모바일에 공개한 순서대로 표시한다. 키는 서버의 gameType이며, 경로와 저장 키는 각 게임의 실제 진입 계약을 따른다.
const MOBILE_GAMES = {
  'horse-race': {
    name: '경마', icon: 'ui-horse', path: '/horse-race',
    nameKey: 'horseRaceUserName', createKey: 'pendingHorseRaceRoom', joinKey: 'pendingHorseRaceJoin'
  },
  dice: { name: '주사위', icon: 'ui-dice', path: '/game' }, // 로비 소켓에서 생성·합류 후 diceActiveRoom으로 인계
  roulette: {
    name: '룰렛', icon: 'ui-target', path: '/roulette-game-multiplayer.html',
    nameKey: 'rouletteUserName', createKey: 'pendingRouletteRoom', joinKey: 'pendingRouletteJoin'
  },
  deguri: {
    name: '데구리', icon: 'ui-paw', path: '/deguri',
    nameKey: 'deguriUserName', createKey: 'pendingDeguriRoom', joinKey: 'pendingDeguriJoin'
  },
  balloon: { // 공개 주소는 /dodong (gameType 은 balloon 그대로)
    name: '둥둥라이더', icon: 'ui-balloon', path: '/dodong',
    nameKey: 'balloonUserName', createKey: 'pendingBalloonRoom', joinKey: 'pendingBalloonJoin'
  }
};
// 데리스(derby)는 아직 실서버에 안 연다 — 로컬·같은 망 개발 서버·테스트 서버(lamtest) 주소에서만 목록에 넣는다.
// 실서버는 방 생성 자체를 거부한다(config DEV_GATED_GAMES). 공개 주소는 /race
if (/^(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|lamtest/.test(location.hostname)) {
  MOBILE_GAMES.derby = {
    name: '데리스', icon: 'ui-horse', path: '/deris',
    nameKey: 'derbyUserName', createKey: 'pendingDerbyRoom', joinKey: 'pendingDerbyJoin'
  };
}
