const { PORT } = require('./config');
const express = require('express');
const http = require('http');
const path = require('path');
const socketIo = require('socket.io');
const rateLimit = require('express-rate-limit');
const compression = require('compression');

// 모듈 임포트
const { initPool } = require('./db/pool');
const { initDatabase } = require('./db/init');
const { loadSuggestions } = require('./db/suggestions');
const { setupRoutes } = require('./routes/api');
const { setupSocketHandlers } = require('./socket/index');
const { deleteRoom } = require('./utils/room-helpers');

// Express & HTTP 서버 생성
const app = express();
app.set('trust proxy', 1);
// Railway 에서는 X-Forwarded-For 끝이 손님이 아니라 중간 서버 주소라 req.ip 가 여러 손님에게 같았다 → 접속 제한을 전체가 나눠 썼다(2026-12-23).
// 손님 주소는 Railway 앞단이 X-Real-IP 로 준다. 로컬에는 이 헤더가 없어 그대로 지나간다.
app.get('/api/_my-address', (req, res) => res.json({ real: req.headers['x-real-ip'] || null, forwarded: req.headers['x-forwarded-for'] || null, before: req.ip }));   // 확인용 — 곧 뺀다
app.use((req, res, next) => {
    if (req.headers['x-real-ip']) req.headers['x-forwarded-for'] = req.headers['x-real-ip'];
    next();
});
const server = http.createServer(app);
const SOCKET_MAX_BUFFER = 6e6;   // 소켓 최대 버퍼 크기 (bytes)
const SOCKET_PING_TIMEOUT = 60000;  // 핑 타임아웃 (ms)
const SOCKET_PING_INTERVAL = 25000; // 핑 인터벌 (ms)
const ROOM_CLEANUP_INTERVAL = 60000; // 빈 방 자동 삭제 체크 주기 (ms)

const io = socketIo(server, {
    maxHttpBufferSize: SOCKET_MAX_BUFFER,
    pingTimeout: SOCKET_PING_TIMEOUT,
    pingInterval: SOCKET_PING_INTERVAL,
    connectionStateRecovery: {
        maxDisconnectionDuration: 5 * 60 * 1000,  // 5분간 세션 유지 (transport close 복구)
    }
});

// Rate Limiting 설정
const RATE_WINDOW_MS = 1 * 60 * 1000;
const RATE_MAX = 300;
const limiter = rateLimit({
    windowMs: RATE_WINDOW_MS,
    max: RATE_MAX,
    message: '너무 많은 요청을 보냈습니다. 잠시 후 다시 시도해주세요.',
    standardHeaders: true,
    legacyHeaders: false,
    // 그림·js·css 같은 파일은 세지 않는다 — 방 하나 들어가는 데 100개가 넘어, 한 사무실(주소 하나)에서 셋만 들어와도 300을 넘긴다.
    // 로컬 개발(localhost)은 레이트리밋 제외 — 모든 탭이 127.0.0.1 한 버킷을 공유해 2탭 테스트가 막히는 문제 회피. 운영(외부 IP)엔 무영향.
    skip: (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip) || (!req.path.startsWith('/api/') && path.extname(req.path) !== ''),
});
console.log('ℹ️  Rate Limiting 설정 완료:', RATE_WINDOW_MS, 'ms 윈도우,', RATE_MAX, '회/분');
app.use(limiter);

// 응답 gzip 압축 — 정적 서빙·라우트보다 먼저. 기본 필터(compressible)가 webp/png/mp3 등 이미 압축된 형식은 건너뛴다.
// socket.io 요청(/socket.io/)은 socket.io 가 http 서버 단에서 먼저 가로채므로 express 를 거치지 않는다.
app.use(compression());

// JSON 파싱 미들웨어
app.use(express.json());

// 방 관리 시스템
const rooms = Object.create(null);   // 클라가 보낸 roomId 로 찾으므로 'constructor' 같은 내장 이름이 걸리지 않게 빈 바탕에서 시작한다

// HTTP 라우트 설정 (io / rooms 를 app에 저장하여 라우트에서 접근 가능)
app.set('io', io);
app.set('rooms', rooms);
setupRoutes(app);

// WebSocket 핸들러 설정
const { updateRoomsList } = setupSocketHandlers(io, rooms);

// 서버 시작    
async function startServer() {
    await initPool();
    await initDatabase();

    await new Promise((resolve, reject) => {
        server.once('error', (err) => {
            if (err.code === 'EADDRINUSE') {
                console.error(`\n❌ 포트 ${PORT}가 이미 사용 중입니다. 이전 서버가 떠 있거나 다른 프로그램이 사용 중일 수 있습니다.`);
                console.error(`   해결: 터미널에서 실행 후 다시 시도 → npx kill-port ${PORT}\n`);
            }
            reject(err);
        });
        server.listen(PORT, '0.0.0.0', () => resolve());
    });

    // 요청 하나가 낸 오류로 서버가 꺼지면 열려 있는 방이 전부 사라진다 — 기록만 남기고 계속 돈다(처리 안 된 Promise 거절도 여기로 온다)
    process.on('uncaughtException', (error) => console.error('[처리 안 된 오류]', error));

    console.log('=================================');
    console.log(`🎲 주사위 게임 서버 시작!`);
    console.log(`포트: ${PORT}`);
    console.log('=================================');

    try {
        const suggestions = await loadSuggestions();
        const dbType = process.env.DATABASE_URL ? 'Postgres' : '파일 시스템';
        console.log(`📋 게시판 데이터 로드 완료: ${suggestions.length}개 게시글 (${dbType})`);
    } catch (error) {
        console.error('게시판 데이터 로드 오류:', error);
    }

    // 방 유지 시간에 따른 자동 방 삭제 체크 (1분마다)
    setInterval(() => {
        const now = new Date();
        Object.keys(rooms).forEach(roomId => {
            const room = rooms[roomId];
            if (room && room.createdAt && room.expiryHours) {
                const createdAt = new Date(room.createdAt);
                const elapsed = now - createdAt;
                const expiryHoursInMs = room.expiryHours * 60 * 60 * 1000;
                if (elapsed >= expiryHoursInMs) {
                    const hasUsers = room.gameState.users.length > 0;
                    if (hasUsers) {
                        io.to(roomId).emit('roomDeleted', {
                            reason: `방이 ${room.expiryHours}시간 경과로 자동 삭제되었습니다.`
                        });
                    }
                    deleteRoom(rooms, roomId);
                    // 소켓별 서버 소속으로 필터해서 보낸다 —
                    // 전체 목록을 그대로 뿌리면 남의 서버 방이 로비에 뜬다
                    updateRoomsList();
                }
            }
        });
    }, ROOM_CLEANUP_INTERVAL);
}

// 종료 시그널 처리
const { getPool } = require('./db/pool');
function shutdown(signal) {
    console.log(`\n${signal} 수신, 서버 종료 중...`);
    server.close(() => {
        console.log('서버 종료 완료.');
        const pool = getPool();
        if (pool) pool.end().catch(() => {}).finally(() => process.exit(0));
        else process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// 서버 시작
startServer().catch((error) => {
    if (error.code !== 'EADDRINUSE') console.error('서버 시작 오류:', error);
    process.exit(1);
});
 