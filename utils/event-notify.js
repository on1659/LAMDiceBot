// 이벤트가 켜지거나 꺼질 때(관리자 저장, 시작일·종료일이 됐을 때) 열려 있는 화면에 알린다
const { getEvents, getLobbyEvent, isRecap } = require('../db/event');

const CHECK_MS = 30 * 1000;
const snapshot = () => JSON.stringify([getEvents().filter(e => e.state === 'on').map(e => e.no), getLobbyEvent()]);
let last = null;

function notifyEvent(io, rooms) {
    last = snapshot();
    io.emit('lobbyEvent', getLobbyEvent());
    io.emit('recapEvent', isRecap());
    // 이미 열려 있는 방의 화면이 상태를 다시 받게 한다(경주 중인 화면은 무시하고 끝난 뒤 받는다)
    for (const [roomId, r] of Object.entries(rooms)) {
        if (r.gameType === 'balloon') io.to(roomId).emit('balloon:stateUpdated', { picks: r.gameState.balloon.picks });
        else if (r.gameType === 'derby') io.to(roomId).emit('derby:stateUpdated', { refresh: true });
    }
}

// 날짜가 바뀌어 이벤트가 시작·종료되거나 남은 날이 줄면 알린다
function watchEvent(io, rooms) {
    last = snapshot();
    setInterval(() => { if (snapshot() !== last) notifyEvent(io, rooms); }, CHECK_MS);
}

module.exports = { notifyEvent, watchEvent };
