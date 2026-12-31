// Server HTTP API 라우트
const express = require('express');
const router = express.Router();
const { generateAdminToken, verifyAdminToken } = require('../utils/auth');
const {
    getServers, getServerById, deleteServer, getMyServers,
    getMembers, updateMemberApproval, removeMember, checkMember,
    getServerRecords, comparePassword
} = require('../db/servers');
const { register: authRegister, login: authLogin, getChatLayoutStats } = require('../db/auth');
const { issueToken, refreshToken } = require('../db/auth-tokens');
const { getOnlineMembers, getSocketIdByUser } = require('../socket/server');
const { getFullRanking, startNewSeason, getCurrentSeason, getSeasonList, getRankingPlayers, getWinnerCalendar } = require('../db/ranking');
const { getSeasonVehicleStats } = require('../db/vehicle-stats');
const { EVENTS, today, setEvent, findEvent, getEvents } = require('../db/event');
const { notifyEvent } = require('../utils/event-notify');
const { getAdminStats } = require('../db/admin-stats');
const { getRecap } = require('../db/recap');
const { loadSuggestions } = require('../db/suggestions');

// Rate Limiting (Server API 전용)
let rateLimit;
try {
    rateLimit = require('express-rate-limit');
} catch (e) {
    // express-rate-limit 없으면 패스스루
}

if (rateLimit) {
    const serverApiLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 100,
        // 이 라우터는 /api 전체를 거친다 — 페이지를 열 때마다 저절로 부르는 것까지 세면 한 사무실에서 금방 100을 넘긴다
        // 관리자 화면의 조회(GET)도 안 센다 — 방 목록만 5초마다 불러서 세면 8분 만에 저장·삭제가 막힌다. 로그인(POST)은 센다
        skip: (req) => /^\/(emoji-config|taglines|ad-impression|free\/resolve\/)/.test(req.path) || (req.method === 'GET' && req.path.startsWith('/admin/')),
        message: { error: 'Too many requests' }
    });
    router.use(serverApiLimiter);
}

// 관리자 인증 미들웨어
function adminAuth(req, res, next) {
    const token = req.headers['x-admin-token'];
    if (!verifyAdminToken(token)) {
        return res.status(401).json({ error: '관리자 인증이 필요합니다.' });
    }
    next();
}

// :id 파라미터 유효성 검증 미들웨어
router.param('id', (req, res, next, val) => {
    const id = parseInt(val);
    if (isNaN(id) || id <= 0) {
        return res.status(400).json({ error: '유효하지 않은 서버 ID입니다.' });
    }
    req.serverId = id;
    next();
});

// ─── 관리자 API ───

// 관리자 인증
router.post('/admin/verify', (req, res) => {
    const { id, password } = req.body || {};
    const token = generateAdminToken(id, password);
    if (!token) {
        return res.status(401).json({ error: '아이디 또는 비밀번호가 일치하지 않습니다.' });
    }
    res.json({ token });
});

// ─── 유저 인증 API ───

router.post('/auth/register', async (req, res) => {
    try {
        const { name, pin } = req.body || {};
        const result = await authRegister(name, pin);
        if (result.error) return res.status(400).json({ error: result.error });
        // 가입 직후에도 socket 인증되도록 토큰 발급 (로그인과 동일)
        const token = issueToken(result.user.id, result.user.name);
        res.json({ user: result.user, token });
    } catch (e) {
        res.status(500).json({ error: '회원가입 실패' });
    }
});

router.post('/auth/login', async (req, res) => {
    try {
        const { name, pin } = req.body || {};

        // 관리자 인증 체크
        const adminToken = generateAdminToken(name, pin);
        if (adminToken) {
            return res.json({ user: { name, isAdmin: true }, adminToken });
        }

        const result = await authLogin(name, pin);
        if (result.error) return res.status(401).json({ error: result.error });
        // socket 인증용 토큰 발급 (지갑/상점 신뢰 경계의 식별자)
        const token = issueToken(result.user.id, result.user.name);
        res.json({ user: result.user, token });
    } catch (e) {
        res.status(500).json({ error: '로그인 실패' });
    }
});

// ── 토큰 연장 (만료 토큰 → 새 토큰, PIN 없이) ──
// 서명이 유효한 토큰은 우리 서버가 발급한 것이 확실하므로, 만료 후 유예 기간
// (REFRESH_GRACE_MS) 안이면 같은 계정으로 새 토큰을 준다. 클라(js/shared/auth-token-shared.js)가
// socket:authenticate 실패 시 자동 호출 → 플레이 중인 유저는 재로그인 없이 상점을 계속 쓴다.
router.post('/auth/refresh', (req, res) => {
    const { token } = req.body || {};
    const renewed = refreshToken(token);
    if (!renewed) return res.status(401).json({ error: '로그인이 만료되었어요. 다시 로그인해 주세요.' });
    res.json({ user: { id: renewed.userId, name: renewed.name }, token: renewed.token });
});

// 토큰은 로그인·가입(PIN 확인) 응답과 위 연장으로만 나온다. 이름만으로 발급하던 /auth/token 은
// 2026-10-09 닫았다(데구리 스킨 계정 귀속 — 이름은 방에서 다 보여 남의 코인을 쓸 수 있었다).
// 토큰 없는 구세대 userAuth 는 클라가 로그아웃시키고 PIN 으로 한 번 다시 로그인하게 한다.

// 전체 서버 목록 (관리자)
router.get('/admin/servers', adminAuth, async (req, res) => {
    try {
        const servers = await getServers({ activeOnly: false });
        res.json(servers);
    } catch (e) {
        res.status(500).json({ error: '서버 목록 조회 실패' });
    }
});

// 서버 삭제 (관리자)
router.delete('/admin/servers/:id', adminAuth, async (req, res) => {
    try {
        const success = await deleteServer(req.serverId);
        if (!success) return res.status(404).json({ error: '서버를 찾을 수 없습니다.' });
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: '서버 삭제 실패' });
    }
});

// 서버 일괄 삭제 (관리자)
router.post('/admin/servers/bulk-delete', adminAuth, async (req, res) => {
    try {
        const { ids } = req.body;
        if (!Array.isArray(ids) || ids.length === 0) {
            return res.status(400).json({ error: '삭제할 서버 ID 목록이 필요합니다.' });
        }
        let deleted = 0;
        for (const id of ids) {
            const numId = parseInt(id);
            if (!isNaN(numId) && numId > 0) {
                const success = await deleteServer(numId);
                if (success) deleted++;
            }
        }
        res.json({ success: true, deleted });
    } catch (e) {
        res.status(500).json({ error: '일괄 삭제 실패' });
    }
});

// 채팅 레이아웃(rail/overlay) 사용 분포 (관리자)
router.get('/admin/chat-layout-stats', adminAuth, async (req, res) => {
    try {
        const stats = await getChatLayoutStats();
        res.json({ success: true, stats });
    } catch (e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

// 켜진 이벤트 목록 (관리자)
router.get('/admin/event', adminAuth, (req, res) => {
    res.json({ success: true, data: getEvents() });
});

// 이벤트 추가·제거 (관리자) — { value: 이벤트 문자열, on, start, end }. 날짜는 'YYYY-MM-DD'(한국), 비우면 제한 없음. 이미 켜진 이벤트를 다시 추가하면 기간만 바뀐다
const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
router.post('/admin/event', adminAuth, async (req, res) => {
    try {
        const { value, on } = req.body || {}, start = req.body?.start || null, end = req.body?.end || null;
        const event = typeof value === 'string' && findEvent(value.trim());
        if (!event || typeof on !== 'boolean') {
            return res.status(400).json({ success: false, error: '없는 이벤트예요. 넣을 수 있는 문자열: ' + EVENTS.map(e => `${e.value}(${e.name})`).join(', ') });
        }
        if ((start && !isDay(start)) || (end && !isDay(end))) return res.status(400).json({ success: false, error: '날짜를 다시 확인해 주세요.' });
        if (start && end && end < start) return res.status(400).json({ success: false, error: '종료일이 시작일보다 빨라요.' });
        if (end && end < today()) return res.status(400).json({ success: false, error: '종료일이 이미 지났어요.' });
        const { getPool } = require('../db/pool');
        if (!getPool()) return res.status(503).json({ success: false, error: 'DB 미연결' });
        await setEvent(event, on, start, end);
        notifyEvent(req.app.get('io'), req.app.get('rooms') || {});
        res.json({ success: true, data: getEvents() });
    } catch (e) {
        res.status(500).json({ success: false, error: '이벤트 저장 실패' });
    }
});

// 통계 (관리자) — 최근 7·30·90일
const STATS_DAYS = [7, 30, 90];
router.get('/admin/stats', adminAuth, async (req, res) => {
    try {
        const { getPool } = require('../db/pool');
        if (!getPool()) return res.status(503).json({ success: false, error: 'DB 미연결' });
        const days = Number(req.query.days);
        res.json({ success: true, data: await getAdminStats(STATS_DAYS.includes(days) ? days : 30) });
    } catch (e) {
        console.error('관리자 통계 조회 오류:', e);
        res.status(500).json({ success: false, error: '통계 조회 실패' });
    }
});

// 게시판 글 (관리자) — 읽기만
router.get('/admin/board', adminAuth, async (req, res) => {
    res.json({ success: true, data: await loadSuggestions() });
});

// 진행 상태를 gameState 안 자기 칸의 phase 로 갖는 게임들
const PHASE_KEYS = { deguri: 'deguri', balloon: 'balloon', derby: 'derby', ladder: 'ladder', 'spin-arena': 'spinArena' };

// 지금 연결된 화면 수 — 기기 판정은 채팅 배지(socket/chat.js)와 같다
function countScreens(io) {
    const screens = { total: 0, ios: 0, android: 0, pc: 0 };
    for (const socket of io.of('/').sockets.values()) {
        const ua = socket.handshake.headers['user-agent'] || '';
        screens.total++;
        screens[/iPhone|iPad|iPod/i.test(ua) ? 'ios' : /Android/i.test(ua) ? 'android' : 'pc']++;
    }
    return screens;
}

// 활성 방 목록 (관리자) — 인메모리 rooms 스냅샷
router.get('/admin/rooms', adminAuth, (req, res) => {
    try {
        const rooms = req.app.get('rooms') || {};
        const now = Date.now();
        const list = Object.entries(rooms).map(([roomId, r]) => {
            const gs = r.gameState || {};
            const bc = gs.bridgeCross || {};
            const gameType = r.gameType || 'dice';

            // 게임별 진행 여부 통합 판정
            let isPlaying = false;
            let phase = 'idle';
            if (gameType === 'dice') {
                isPlaying = !!gs.isGameActive;
                phase = gs.isOrderActive ? 'order' : (gs.isGameActive ? 'playing' : 'idle');
            } else if (gameType === 'roulette') {
                isPlaying = !!gs.isRouletteSpinning;
                phase = gs.isRouletteSpinning ? 'spinning' : 'idle';
            } else if (gameType === 'horse-race') {
                isPlaying = !!gs.isHorseRaceActive;
                phase = gs.isHorseRaceActive ? 'racing' : 'idle';
            } else if (gameType === 'bridge' || gameType === 'bridge-cross') {
                isPlaying = !!bc.isBridgeCrossActive;
                phase = bc.phase || 'idle';
            } else if (PHASE_KEYS[gameType]) {
                phase = (gs[PHASE_KEYS[gameType]] || {}).phase || 'idle';
                isPlaying = phase === 'playing' || phase === 'revealing';
            }

            const createdAt = r.createdAt || null;
            const ageMs = createdAt ? (now - new Date(createdAt).getTime()) : null;

            return {
                roomId,
                roomName: r.roomName || '',
                gameType,
                hostName: r.hostName || '',
                isPrivate: !!r.isPrivate,
                serverId: r.serverId || null,
                playerCount: Array.isArray(gs.users) ? gs.users.length : 0,
                userNames: Array.isArray(gs.users) ? gs.users.map(u => u && u.name).filter(Boolean) : [],
                readyCount: Array.isArray(gs.readyUsers) ? gs.readyUsers.length : 0,
                isPlaying,
                phase,
                createdAt,
                ageMs,
                expiryHours: r.expiryHours || null,
                historyCount: (Array.isArray(gs.history) ? gs.history.length : 0)
                    + (Array.isArray(gs.rouletteHistory) ? gs.rouletteHistory.length : 0)
                    + (Array.isArray(gs.horseRaceHistory) ? gs.horseRaceHistory.length : 0)
                    + (Array.isArray(bc.bridgeCrossHistory) ? bc.bridgeCrossHistory.length : 0)
            };
        });
        list.sort((a, b) => {
            // 진행중 먼저, 그 다음 최신 생성 순
            if (a.isPlaying !== b.isPlaying) return a.isPlaying ? -1 : 1;
            const at = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const bt = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return bt - at;
        });
        res.json({
            total: list.length,
            playing: list.filter(r => r.isPlaying).length,
            screens: countScreens(req.app.get('io')),
            rooms: list
        });
    } catch (e) {
        res.status(500).json({ error: '활성 방 조회 실패' });
    }
});

// 유저 목록 (관리자)
router.get('/admin/users', adminAuth, async (req, res) => {
    try {
        const { getPool } = require('../db/pool');
        const pool = getPool();
        if (!pool) return res.status(503).json({ error: 'DB 미연결' });
        const result = await pool.query('SELECT id, name, is_admin, created_at, last_login_at FROM users ORDER BY id ASC');
        res.json(result.rows);
    } catch (e) {
        res.status(500).json({ error: '유저 목록 조회 실패' });
    }
});

// 유저 삭제 (관리자)
router.delete('/admin/users/:id', adminAuth, async (req, res) => {
    try {
        const { getPool } = require('../db/pool');
        const pool = getPool();
        if (!pool) return res.status(503).json({ error: 'DB 미연결' });
        const userId = parseInt(req.params.id);
        if (isNaN(userId) || userId <= 0) return res.status(400).json({ error: '유효하지 않은 유저 ID' });
        // 유저의 서버 멤버십도 삭제
        const user = await pool.query('SELECT name FROM users WHERE id = $1', [userId]);
        if (user.rows.length > 0) {
            await pool.query('DELETE FROM server_members WHERE user_name = $1', [user.rows[0].name]);
        }
        const result = await pool.query('DELETE FROM users WHERE id = $1', [userId]);
        if (result.rowCount === 0) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: '유저 삭제 실패' });
    }
});

// ─── 내 서버 관리 API ───

// 내가 만든 서버 목록
router.get('/my-servers', async (req, res) => {
    try {
        const { userName } = req.query;
        if (!userName) return res.status(400).json({ error: 'userName 필요' });
        const servers = await getMyServers(userName);
        res.json(servers);
    } catch (e) {
        res.status(500).json({ error: '내 서버 목록 조회 실패' });
    }
});

// 호스트가 자기 서버 삭제
router.delete('/my-servers/:id', async (req, res) => {
    try {
        const server = await getServerById(req.serverId);
        if (!server) return res.status(404).json({ error: '서버를 찾을 수 없습니다.' });
        const { userName } = req.body || {};
        if (server.host_name !== userName) {
            return res.status(403).json({ error: '서버 호스트만 삭제할 수 있습니다.' });
        }
        const success = await deleteServer(req.serverId);
        if (!success) return res.status(500).json({ error: '삭제 실패' });

        // 서버 룸 전체에 삭제 알림
        const io = req.app.get('io');
        if (io) {
            io.to(`server:${req.serverId}`).emit('serverDeleted', { serverId: req.serverId, serverName: server.name });
        }
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: '서버 삭제 실패' });
    }
});

// ─── 서버/멤버 API ───

// 서버 정보
router.get('/server/:id/info', async (req, res) => {
    try {
        const server = await getServerById(req.serverId);
        if (!server) return res.status(404).json({ error: '서버를 찾을 수 없습니다.' });
        res.json({
            id: server.id,
            name: server.name,
            description: server.description,
            hostName: server.host_name,
            isPrivate: !!server.password_hash,
            createdAt: server.created_at
        });
    } catch (e) {
        res.status(500).json({ error: '서버 정보 조회 실패' });
    }
});

// 멤버 상태 확인
router.get('/server/:id/check-member', async (req, res) => {
    try {
        const { userName } = req.query;
        if (!userName) return res.status(400).json({ error: 'userName 필요' });
        const member = await checkMember(req.serverId, userName);
        res.json({ isMember: !!member, isApproved: member?.is_approved || false });
    } catch (e) {
        res.status(500).json({ error: '멤버 확인 실패' });
    }
});

// 멤버 목록
router.get('/server/:id/members', async (req, res) => {
    try {
        const serverId = req.serverId;
        const members = await getMembers(serverId);
        const online = getOnlineMembers(serverId);
        const membersWithStatus = members.map(m => ({
            ...m,
            isOnline: online.includes(m.user_name)
        }));
        res.json(membersWithStatus);
    } catch (e) {
        res.status(500).json({ error: '멤버 목록 조회 실패' });
    }
});

// 멤버 승인/거절 (호스트 전용)
router.post('/server/:id/members/:name/approve', async (req, res) => {
    try {
        const serverId = req.serverId;
        const userName = req.params.name;
        const { isApproved, hostName } = req.body || {};

        // 호스트 확인
        const server = await getServerById(serverId);
        if (!server) return res.status(404).json({ error: '서버를 찾을 수 없습니다.' });
        if (server.host_name !== hostName) {
            return res.status(403).json({ error: '서버 호스트만 멤버를 관리할 수 있습니다.' });
        }

        const success = await updateMemberApproval(serverId, userName, isApproved);
        if (!success) return res.status(404).json({ error: '멤버를 찾을 수 없습니다.' });

        // 실시간 알림: 대상 유저 소켓에 승인/거절 이벤트 emit
        const io = req.app.get('io');
        if (io) {
            const targetSocketId = getSocketIdByUser(serverId, userName);
            const eventName = isApproved ? 'serverApproved' : 'serverRejected';
            const payload = { serverId, serverName: server.name };
            if (targetSocketId) {
                io.to(targetSocketId).emit(eventName, payload);
            }
            // 서버 룸 전체에 멤버 변경 알림
            io.to(`server:${serverId}`).emit('memberUpdated', {
                type: isApproved ? 'approved' : 'rejected',
                userName,
                serverId
            });
        }

        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: '멤버 상태 변경 실패' });
    }
});

// 멤버 강퇴 (호스트 전용)
router.delete('/server/:id/members/:name', async (req, res) => {
    try {
        const serverId = req.serverId;
        const userName = req.params.name;
        const { hostName } = req.body || {};

        const server = await getServerById(serverId);
        if (!server) return res.status(404).json({ error: '서버를 찾을 수 없습니다.' });
        if (server.host_name !== hostName) {
            return res.status(403).json({ error: '서버 호스트만 멤버를 강퇴할 수 있습니다.' });
        }

        // 강퇴 전 소켓 ID 확보 (멤버 삭제 후엔 찾을 수 없으므로)
        const io = req.app.get('io');
        const targetSocketId = io ? getSocketIdByUser(serverId, userName) : null;

        const success = await removeMember(serverId, userName);
        if (!success) return res.status(404).json({ error: '멤버를 찾을 수 없습니다.' });

        // 실시간 알림: 대상 유저 소켓에 강퇴 이벤트 emit
        if (io) {
            if (targetSocketId) {
                io.to(targetSocketId).emit('serverKicked', { serverId, serverName: server.name });
            }
            io.to(`server:${serverId}`).emit('memberUpdated', {
                type: 'kicked',
                userName,
                serverId
            });
        }

        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: '멤버 강퇴 실패' });
    }
});

// ─── 랭킹 API ───

// 자유 플레이 랭킹 (free를 먼저 등록하여 :serverId와 충돌 방지)
router.get('/ranking/free', async (req, res) => {
    try {
        const userName = req.query.userName || null;
        const ranking = await getFullRanking(null, userName, false);
        res.json(ranking);
    } catch (e) {
        res.status(500).json({ error: '랭킹 조회 실패' });
    }
});

// 서버별 랭킹 (숫자만 매칭)
router.get('/ranking/:serverId(\\d+)', async (req, res) => {
    try {
        const serverId = parseInt(req.params.serverId);
        if (isNaN(serverId) || serverId <= 0) {
            return res.status(400).json({ error: '유효하지 않은 서버 ID' });
        }
        const server = await getServerById(serverId);
        if (!server) return res.status(404).json({ error: '서버를 찾을 수 없습니다.' });

        const isPrivate = !!(server.password_hash && server.password_hash !== '');
        const userName = req.query.userName || null;
        const ranking = await getFullRanking(serverId, userName, isPrivate);
        ranking.currentSeason = await getCurrentSeason(serverId);
        res.json(ranking);
    } catch (e) {
        res.status(500).json({ error: '랭킹 조회 실패' });
    }
});

// 새 시즌 시작 (호스트 전용)
router.post('/ranking/:serverId(\\d+)/new-season', async (req, res) => {
    try {
        const serverId = parseInt(req.params.serverId);
        if (isNaN(serverId) || serverId <= 0) {
            return res.status(400).json({ success: false, error: '유효하지 않은 서버 ID' });
        }

        const { hostName } = req.body || {};
        if (!hostName) {
            return res.status(400).json({ success: false, error: 'hostName 필요' });
        }

        const server = await getServerById(serverId);
        if (!server) return res.status(404).json({ success: false, error: '서버를 찾을 수 없습니다.' });
        if (server.host_name !== hostName) {
            return res.status(403).json({ success: false, error: '서버 호스트만 새 시즌을 시작할 수 있습니다.' });
        }

        const newSeason = await startNewSeason(serverId);
        console.log(`[newSeason] serverId=${serverId}, host=${hostName}, season=${newSeason}`);

        const io = req.app.get('io');
        if (io) {
            io.to(`server:${serverId}`).emit('newSeason', { serverId, newSeason });
        }

        res.json({ success: true, newSeason });
    } catch (e) {
        res.status(500).json({ success: false, error: '새 시즌 시작 실패' });
    }
});

// 현재 시즌 조회
router.get('/ranking/:serverId(\\d+)/season', async (req, res) => {
    try {
        const serverId = parseInt(req.params.serverId);
        if (isNaN(serverId) || serverId <= 0) {
            return res.status(400).json({ error: '유효하지 않은 서버 ID' });
        }
        const season = await getCurrentSeason(serverId);
        res.json({ season });
    } catch (e) {
        res.status(500).json({ error: '시즌 조회 실패' });
    }
});

// 시즌 목록 조회
router.get('/ranking/:serverId(\\d+)/seasons', async (req, res) => {
    try {
        const serverId = parseInt(req.params.serverId);
        if (isNaN(serverId) || serverId <= 0) {
            return res.status(400).json({ error: '유효하지 않은 서버 ID' });
        }
        const seasons = await getSeasonList(serverId);
        res.json({ seasons });
    } catch (e) {
        res.status(500).json({ error: '시즌 목록 조회 실패' });
    }
});

// 특정 시즌 랭킹 조회
router.get('/ranking/:serverId(\\d+)/season/:season(\\d+)', async (req, res) => {
    try {
        const serverId = parseInt(req.params.serverId);
        const season = parseInt(req.params.season);
        if (isNaN(serverId) || serverId <= 0) {
            return res.status(400).json({ error: '유효하지 않은 서버 ID' });
        }
        if (isNaN(season) || season <= 0) {
            return res.status(400).json({ error: '유효하지 않은 시즌 번호' });
        }
        const players = await getRankingPlayers(serverId, season);
        res.json({ players, season });
    } catch (e) {
        res.status(500).json({ error: '시즌 랭킹 조회 실패' });
    }
});

// 시즌별 탈것 통계 조회 (상위 3개 — 시즌 우승 탈것 표시용)
router.get('/ranking/:serverId(\\d+)/vehicles', async (req, res) => {
    try {
        const serverId = parseInt(req.params.serverId);
        if (isNaN(serverId) || serverId <= 0) {
            return res.status(400).json({ error: '유효하지 않은 서버 ID' });
        }
        let season;
        if (req.query.season !== undefined) {
            season = parseInt(req.query.season);
            if (isNaN(season) || season <= 0) {
                return res.status(400).json({ error: '유효하지 않은 시즌 번호' });
            }
        } else {
            season = await getCurrentSeason(serverId);
        }
        const rows = await getSeasonVehicleStats(serverId, season);
        const vehicles = rows.slice(0, 3).map(v => ({
            ...v,
            win_rate: v.appearance_count > 0 ? v.rank_1 / v.appearance_count : 0
        }));
        res.json({ success: true, season, vehicles });
    } catch (e) {
        res.status(500).json({ error: '탈것 통계 조회 실패' });
    }
});

// 날짜별 당첨자 달력 (현재 시즌)
router.get('/ranking/:serverId(\\d+)/calendar', async (req, res) => {
    try {
        const serverId = parseInt(req.params.serverId);
        if (isNaN(serverId) || serverId <= 0) {
            return res.status(400).json({ error: '유효하지 않은 서버 ID' });
        }
        const data = await getWinnerCalendar(serverId, null);
        res.json({ success: true, ...data });
    } catch (e) {
        res.status(500).json({ error: '달력 조회 실패' });
    }
});

// 날짜별 당첨자 달력 (지난 시즌)
router.get('/ranking/:serverId(\\d+)/season/:season(\\d+)/calendar', async (req, res) => {
    try {
        const serverId = parseInt(req.params.serverId);
        const season = parseInt(req.params.season);
        if (isNaN(serverId) || serverId <= 0) {
            return res.status(400).json({ error: '유효하지 않은 서버 ID' });
        }
        if (isNaN(season) || season <= 0) {
            return res.status(400).json({ error: '유효하지 않은 시즌 번호' });
        }
        const data = await getWinnerCalendar(serverId, season);
        res.json({ success: true, season, ...data });
    } catch (e) {
        res.status(500).json({ error: '달력 조회 실패' });
    }
});

// 서버별 연말 결산 조회
router.get('/recap/:serverId(\\d+)', async (req, res) => {
    try {
        const serverId = parseInt(req.params.serverId);
        if (isNaN(serverId) || serverId <= 0) {
            return res.status(400).json({ error: '유효하지 않은 서버 ID' });
        }
        const server = await getServerById(serverId);
        if (!server) return res.status(404).json({ error: '서버를 찾을 수 없습니다.' });
        const recap = await getRecap(serverId);
        res.json({ serverName: server.name, ...recap });
    } catch (e) {
        res.status(500).json({ error: '결산 조회 실패' });
    }
});

// 게임 기록 조회
router.get('/server/:id/records', async (req, res) => {
    try {
        const serverId = req.serverId;
        const limit = Math.min(parseInt(req.query.limit) || 50, 100);
        const offset = parseInt(req.query.offset) || 0;
        const gameType = req.query.gameType;

        const result = await getServerRecords(serverId, { limit, offset, gameType });
        res.json(result);
    } catch (e) {
        res.status(500).json({ error: '기록 조회 실패' });
    }
});

module.exports = router;
