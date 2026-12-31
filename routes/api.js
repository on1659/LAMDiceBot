// HTTP API 라우트
const path = require('path');
const fs = require('fs');
const { getPool } = require('../db/pool');
const { loadFrequentMenus, getMergedFrequentMenus, loadEmojiConfigBase, getMergedEmojiConfig } = require('../db/menus');
const { getVisitorStats, getGameStatsByType, getRecentPlaysList } = require('../db/stats');
const { resolveShortcode } = require('../utils/shortcode');
const { renderFreeHtml } = require('../utils/og-meta');
const { getServerById } = require('../db/servers');
const { DEV_GAMES_ENABLED, IS_LOCAL_DEV } = require('../config');

// 데구리 에셋(assets/deguri/**) 브라우저 캐시 — URL 에 ?v= 이 붙어 있어(js/deguri-render.js ASSET_VER) 오래 캐시해도 된다.
// 기본값(max-age=0)이면 방에 들어올 때마다 시트 95개를 재검증(304)한다 (2026-09-22)
const DEGURI_ASSET_MAX_AGE_S = 7 * 24 * 3600;

// /free shortcode rate limiter — IP당 분당 15회 (shortcode 무차별 대입 방지).
// 2026-05-17 보안 패치: 30 → 15. 비공개 서버 방 보호 강화.
// express-rate-limit이 로드되지 않은 환경 (테스트 등)에서는 no-op으로 fallback.
let _rateLimit = null;
try { _rateLimit = require('express-rate-limit'); } catch (e) {}
const freeShortcodeLimiter = _rateLimit ? _rateLimit({
    windowMs: 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    // 실제로 있는 방 코드는 세지 않는다 — 한 사무실에서 여럿이 같은 링크를 누르면 8번째 사람부터 막혔다. 틀린 코드 대입은 그대로 센다.
    skipSuccessfulRequests: true,
    requestWasSuccessful: (req) => !!resolveShortcode(req.params.shortcode || req.params.code),
    message: { error: 'too_many_requests' }
}) : (req, res, next) => next();

const FREE_GAME_SLUGS = ['dice', 'roulette', 'horse', 'ladder', 'spin-arena', 'deguri', 'dodong', 'deris'];   // bridge·pirate 는 미사용 게임(CLAUDE.md) — 링크도 안 받는다. deguri = 데구리(gameType deguri)의 링크 슬러그, dodong = 둥둥라이더(gameType balloon)의 링크 슬러그

// 광고 노출 측정 — IP당 분당 60회 제한 (Phase D)
// 페이지 진입 시 1회 ping이지만 봇/연속 새로고침 등 대비.
const adImpressionLimiter = _rateLimit ? _rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: false,
    legacyHeaders: false,
    message: { error: 'too_many_requests' }
}) : (req, res, next) => next();

// 허용 origin whitelist — 외 값은 null로 정규화하여 저장.
const AD_IMPRESSION_ORIGINS = ['free', 'lobby', 'server'];

function getServerId() {
    return process.env.SERVER_ID || 'default';
}

function setupRoutes(app) {
    // Server API 라우트 등록
    const serverRouter = require('./server');
    app.use('/api', serverRouter);

    // 정적 파일 제공 (캐시 방지 설정)
    const STATIC_ROOT = path.join(__dirname, '..');
    const staticFiles = require('express').static(STATIC_ROOT, {
        setHeaders: (res, filePath) => {
            if (filePath.endsWith('.html')) {
                res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
                res.setHeader('Pragma', 'no-cache');
                res.setHeader('Expires', '0');
            } else if (filePath.includes(path.sep + 'assets' + path.sep + 'deguri' + path.sep)
                || filePath.includes(path.sep + 'assets' + path.sep + 'horse-race' + path.sep + 'vehicles' + path.sep)
                || filePath.includes(path.sep + 'assets' + path.sep + 'sounds' + path.sep + 'derby' + path.sep)) {   // 소리가 장면에 늦지 않게(sound-config.json 이 ?v= 를 붙인다)
                res.setHeader('Cache-Control', 'public, max-age=' + DEGURI_ASSET_MAX_AGE_S);
            }
        }
    });
    // 미사용 게임(CLAUDE.md '미사용 게임')의 페이지·js·css·에셋은 정적 서빙에서 뺀다 → 라우트도 없으니 다른 없는 URL 과 똑같이 404.
    // 저장소 루트를 통째로 서빙하는 구조라 라우트만 지우면 *-multiplayer.html 이 정적 파일로 그대로 열린다. 삭제 전까지의 가림.
    const HIDDEN_GAME_FILES = /^\/(bridge-cross|pirate)-multiplayer\.html$|^\/(js|css)\/(bridge-cross|pirate)[^/]*$|^\/assets\/(bridge-cross|pirate)\//;
    // 공개 목록에 있는 것만 정적으로 내보낸다 — 정적 루트가 저장소 루트라 server.js·db/·.claude/ 까지 내려받을 수 있었다(2026-12-27).
    // 클라이언트가 직접 불러오는 파일을 새 위치에 두면 여기에 추가한다. 목록에 없으면 404.
    const PUBLIC_DIRS = ['css/', 'js/', 'assets/', 'pages/'];
    if (DEV_GAMES_ENABLED) PUBLIC_DIRS.push('mockups/');   // 홈 리뉴얼 목업 — 테스트 서버(DEV_GAMES)·로컬에서만
    if (IS_LOCAL_DEV) PUBLIC_DIRS.push('autotest/');       // devtools 페이지(start-test.bat) — 로컬에서만
    const PUBLIC_FILES = /^[^/]+\.html$|^(ads\.txt|robots\.txt|sitemap\.xml|update-log\.md)$|^config\/(client-config\.js|emoji-config\.json|[^/]+\/cosmetics\.json)$/;
    app.use((req, res, next) => {
        let rel;   // 정적 루트 기준 실제 경로. 디코드·정규화한 뒤 판정해야 /assets/%2e%2e/server.js 같은 우회가 안 된다
        try { rel = path.relative(STATIC_ROOT, path.join(STATIC_ROOT, decodeURIComponent(req.path))).split(path.sep).join('/').toLowerCase(); }
        catch (e) { return next(); }
        const isPublic = rel === '' || PUBLIC_DIRS.some(d => rel.startsWith(d)) || PUBLIC_FILES.test(rel);   // '' = '/' → index.html
        if (!isPublic || HIDDEN_GAME_FILES.test('/' + rel)) return next();
        staticFiles(req, res, next);
    });

    app.get('/', (req, res) => {
        res.redirect('/game');
    });

    // 홈 프로토타입(docs/goal/home-proto.prompt.md) — 목업 10번을 실제 방 생성·합류에 연결한 새 입구. `/` 는 바꾸지 않는다.
    // Live mobile lobby. Native game pages keep their desktop layout.
    app.get('/mobile', (req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(path.join(__dirname, '..', 'mobile.html'));
    });

    app.get('/home', (req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'home.html'));
    });

    app.get('/game', (req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'dice-game-multiplayer.html'));
    });

    app.get('/roulette', (req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'roulette-game-multiplayer.html'));
    });

    // 경마 (레거시 HTML)
    const legacyHorseHtml = path.join(__dirname, '..', 'horse-race-multiplayer.html');

    app.get('/horse-race', (req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        return res.sendFile(legacyHorseHtml);
    });

    // 사다리타기 (ladder)
    app.get('/ladder', (req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'ladder-multiplayer.html'));
    });

    // 회전 칼날 (spin-arena)
    app.get('/spin-arena', (req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'spin-arena-multiplayer.html'));
    });

    // 데구리 — gameType 은 deguri 그대로, 공개 경로·링크 슬러그만 deguri(사용자 2026-09-29: 직링크에 deguri 이 보인다)
    app.get('/deguri', (req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'deguri-multiplayer.html'));
    });
    // 둥둥라이더(docs/goal/balloon-climb.md) — 2026-10-19 실서버 베타 공개. gameType 은 balloon 그대로, 공개 경로·링크 슬러그만 dodong(사용자 2026-10-21)
    app.get('/dodong', (req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'balloon-multiplayer.html'));
    });
    // 데리스(docs/goal/deguri-race-3d.md) — gameType 은 derby, 공개 경로·링크 슬러그는 deris(2026-12-14, 옛 /race 는 301)
    app.get('/deris', (req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'derby-multiplayer.html'));
    });
    // 서버별 연말 결산(docs/goal/server-year-recap.md)
    app.get('/recap/:serverId(\\d+)', (req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'recap.html'));
    });
    // 옛 데구리 링크(/marble, /marble/:code, /free/marble/:code) → deguri 로 301. /free/:game 일반 라우트보다 먼저 걸어야 슬러그 검사에 안 걸린다
    app.get(['/marble', '/marble/:shortcode([A-Z0-9]{4,6})'], (req, res) => res.redirect(301, req.originalUrl.replace(/^\/marble/, '/deguri')));
    app.get('/free/marble/:shortcode([A-Z0-9]{4,6})', (req, res) => res.redirect(301, req.originalUrl.replace(/^\/free\/marble\//, '/free/deguri/')));
    // 옛 둥둥라이더 링크(/balloon, /balloon/:code, /free/balloon/:code) → dodong 으로 301. 같은 이유로 /free/:game 보다 먼저
    app.get(['/balloon', '/balloon/:shortcode([A-Z0-9]{4,6})'], (req, res) => res.redirect(301, req.originalUrl.replace(/^\/balloon/, '/dodong')));
    app.get('/free/balloon/:shortcode([A-Z0-9]{4,6})', (req, res) => res.redirect(301, req.originalUrl.replace(/^\/free\/balloon\//, '/free/dodong/')));
    // 옛 데리스 링크(/race, /race/:code, /free/race/:code) → deris 로 301(2026-12-14). 같은 이유로 /free/:game 보다 먼저
    app.get(['/race', '/race/:shortcode([A-Z0-9]{4,6})'], (req, res) => res.redirect(301, req.originalUrl.replace(/^\/race/, '/deris')));
    app.get('/free/race/:shortcode([A-Z0-9]{4,6})', (req, res) => res.redirect(301, req.originalUrl.replace(/^\/free\/race\//, '/free/deris/')));

    // 디자인 목업 (외부 리뷰용, 유저 동선과 무관) — /main 허브, /1 /2 … 각 목업. 파일은 mockups/ 정적 폴더.
    // 테스트 서버(DEV_GAMES)·로컬에서만 연다 — 실서버에서는 없는 URL 과 같은 404
    if (DEV_GAMES_ENABLED) {
        const MOCKUP_DIR = path.join(__dirname, '..', 'mockups');
        app.get('/main', (req, res) => {
            res.setHeader('Cache-Control', 'no-cache');
            res.sendFile(path.join(MOCKUP_DIR, 'index.html'));
        });
        app.get('/:mockupNo(\\d{1,2})', (req, res, next) => {
            const file = path.join(MOCKUP_DIR, req.params.mockupNo + '.html');
            if (!fs.existsSync(file)) return next();
            res.setHeader('Cache-Control', 'no-cache');
            res.sendFile(file);
        });
    }

    const freeHtmlPath = path.join(__dirname, '..', 'free.html');

    // 방 링크(자유 방·서버 방 공통) — free.html의 OG 메타를 방 정보로 교체해 내려준다.
    // 방이 만료됐거나 주입에 실패하면 기본 메타 그대로 나간다.
    function sendRoomHtml(req, res, game, urlPath, shortcode) {
        const rooms = req.app.get('rooms') || {};
        const roomId = resolveShortcode(shortcode);
        const room = roomId ? rooms[roomId] : null;
        try {
            return res.type('html').send(renderFreeHtml(freeHtmlPath, { game, urlPath, room }));
        } catch (e) {
            console.warn(`[${urlPath}] OG 메타 주입 실패:`, e.message);
            return res.sendFile(freeHtmlPath);
        }
    }

    // /free — 메인 페이지 [바로 플레이]와 동일한 흐름.
    // dice-game-multiplayer.html이 path === '/free' 감지 시 자유 모드 자동 진입.
    app.get('/free', (req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'dice-game-multiplayer.html'));
    });

    // /free/:game/:shortcode — 자유 방 다이렉트 링크 진입 (shortcode resolve wrapper).
    // shortcode 무차별 대입 방지 rate limit 적용.
    app.get('/free/:game/:shortcode', freeShortcodeLimiter, (req, res) => {
        const { game, shortcode } = req.params;
        if (!FREE_GAME_SLUGS.includes(game)) return res.redirect('/free');
        if (!/^[A-Z0-9]{4,6}$/.test(shortcode)) {
            return res.redirect(`/free?expired=true`);
        }
        // 실제 resolve는 클라가 /api/free/resolve로 호출, 게임 페이지로 자동 redirect.
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');

        // 링크 미리보기(카톡/텔레그램 등)용 OG 메타를 방 정보로 교체해서 내려준다.
        return sendRoomHtml(req, res, game, `/free/${game}/${shortcode}`, shortcode);
    });

    // /{game}/:shortcode — 비공개/공개 서버 방 다이렉트 링크 진입 (게임 경로 직접 사용).
    // 자유 방은 /free/:game/:shortcode 그대로, 서버 방은 /{game}/:shortcode 형식.
    // shortcode 정규식이 4-6자 영문대문자+숫자라 일반 페이지 URL과 충돌 없음.
    // 게임 페이지 경로 → OG 카드/문구에 쓸 게임 슬러그.
    const SERVER_ROOM_DIRECT_PATHS = {
        '/game':         'dice',
        '/roulette':     'roulette',
        '/horse-race':   'horse',
        '/ladder':       'ladder',
        '/spin-arena':   'spin-arena',
        '/deguri':       'deguri',
        '/dodong':       'dodong',
        '/deris':        'deris'
    };
    Object.entries(SERVER_ROOM_DIRECT_PATHS).forEach(([gamePath, game]) => {
        app.get(`${gamePath}/:shortcode([A-Z0-9]{4,6})`, freeShortcodeLimiter, (req, res) => {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
            const { shortcode } = req.params;
            return sendRoomHtml(req, res, game, `${gamePath}/${shortcode}`, shortcode);
        });
    });

    // shortcode → 방 정보 resolve REST endpoint
    // 서버 방(serverId 보유)도 지원. password_hash 등 민감 필드는 절대 노출 금지.
    app.get('/api/free/resolve/:code', freeShortcodeLimiter, async (req, res) => {
        const { code } = req.params;
        if (!code || !/^[A-Z0-9]{4,6}$/.test(code)) {
            return res.status(400).json({ error: 'invalid_code' });
        }
        const rooms = req.app.get('rooms') || {};
        const roomId = resolveShortcode(code);
        if (!roomId || !rooms[roomId]) {
            return res.status(404).json({ error: 'expired' });
        }
        const room = rooms[roomId];
        const gs = room.gameState || {};
        const isGameActive = !!(
            gs.isGameActive ||
            gs.isHorseRaceActive ||
            (gs.bridgeCross && gs.bridgeCross.phase && gs.bridgeCross.phase !== 'idle' && gs.bridgeCross.phase !== 'finished') ||
            (gs.ladder && gs.ladder.phase && gs.ladder.phase !== 'idle' && gs.ladder.phase !== 'finished') ||
            (gs.spinArena && gs.spinArena.phase === 'playing') ||
            (gs.deguri && gs.deguri.phase === 'playing') ||
            (gs.balloon && gs.balloon.phase === 'playing') ||
            (gs.derby && gs.derby.phase === 'playing')
        );

        // 서버 방이면 isPrivateServer만 조회 (참여코드 모달 분기에 필요).
        // 2026-05-17 보안 패치: 비공개 서버 정보 노출 방지를 위해
        //   서버 방의 hostName/serverName은 비인증 호출자에게 마스킹.
        //   serverName은 멤버 확인 통과 후 serverJoined.name으로 권위 있게 받는다.
        // roomName은 2026-08-24부터 마스킹하지 않는다 — 링크 미리보기(utils/og-meta.js)가
        //   같은 shortcode로 서버 방 제목을 이미 보여주므로, 여기서만 가려도
        //   링크 소지자에게는 아무것도 막지 못한다.
        let isPrivateServer = false;
        if (room.serverId) {
            try {
                const server = await getServerById(room.serverId);
                if (server) {
                    isPrivateServer = !!(server.password_hash && server.password_hash !== '');
                }
            } catch (e) {
                console.warn('[/api/free/resolve] 서버 메타 조회 실패:', e.message);
            }
        }

        // 명시적으로 선택 필드만 응답 — password_hash 등 절대 노출 금지.
        const baseResponse = {
            roomId,
            gameType: room.gameType,
            isGameActive,
            playerCount: Array.isArray(gs.users) ? gs.users.length : 0,
            serverId: room.serverId || null,
            isPrivateServer,
            roomName: room.roomName || null
        };

        if (room.serverId) {
            // 서버 방 — 서버의 존재·이름·호스트가 외부에 누설되지 않도록 마스킹.
            // 클라이언트는 check-member 통과 후 joinServer → serverJoined 응답에서 serverName 획득.
            res.json({
                ...baseResponse,
                hostName: null,
                serverName: null
            });
        } else {
            // 자유 방 — 기존대로 모든 메타 공개 (서버 종속이 없으므로 정보 가치 없음).
            res.json({
                ...baseResponse,
                hostName: room.hostName,
                serverName: null
            });
        }
    });

    // 광고 노출 측정 ping (Phase D)
    // /free origin과 기존 dice 로비 origin의 광고 노출을 비교해 카니발리제이션을 측정.
    // DB 없으면 graceful skip, 실패해도 페이지 동작 무영향.
    app.post('/api/ad-impression', adImpressionLimiter, async (req, res) => {
        try {
            const { recordAdImpression } = require('../db/ad-impression');
            const body = req.body || {};
            const rawGameType = typeof body.gameType === 'string' ? body.gameType : null;
            const rawPage     = typeof body.page === 'string' ? body.page : null;
            const rawOrigin   = typeof body.origin === 'string' ? body.origin : null;
            if (!rawGameType && !rawPage) {
                return res.status(400).json({ error: 'invalid' });
            }

            const safeGameType = rawGameType ? rawGameType.slice(0, 32) : null;
            const safePage     = rawPage ? rawPage.slice(0, 64) : null;
            const safeOrigin   = AD_IMPRESSION_ORIGINS.includes(rawOrigin) ? rawOrigin : null;

            await recordAdImpression({
                gameType: safeGameType,
                page: safePage,
                origin: safeOrigin,
                ip: req.ip
            });
            res.json({ ok: true });
        } catch (e) {
            console.warn('[/api/ad-impression] 처리 실패:', e.message);
            res.status(500).json({ error: 'internal' });
        }
    });

    // 기존 .html URL 301 리디렉트 (SEO: 구 URL → 현재 URL)
    app.get('/dice-game-multiplayer.html', (req, res) => {
        const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        return res.redirect(301, `/game${query}`);
    });

    app.get('/roulette-game-multiplayer.html', (req, res) => {
        const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        return res.redirect(301, `/roulette${query}`);
    });

    app.get('/horse-race-multiplayer.html', (req, res) => {
        const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        return res.redirect(301, `/horse-race${query}`);
    });

    app.get('/ladder-multiplayer.html', (req, res) => {
        const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        return res.redirect(301, `/ladder${query}`);
    });

    app.get('/spin-arena-multiplayer.html', (req, res) => {
        const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        return res.redirect(301, `/spin-arena${query}`);
    });

    app.get('/balloon-multiplayer.html', (req, res) => {
        const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        return res.redirect(301, `/dodong${query}`);
    });

    app.get('/derby-multiplayer.html', (req, res) => {
        const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        return res.redirect(301, `/deris${query}`);
    });

    app.get('/marble-multiplayer.html', (req, res) => {
        const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        return res.redirect(301, `/deguri${query}`);
    });

    // SEO 페이지 구 URL 301 리디렉트 (루트 → /pages/)
    const seoPages = [
        'about-us', 'changelog', 'contact',
        'dice-history', 'dice-rules-guide', 'disclaimer', 'faq',
        'fairness-rng', 'game-guides', 'horse-race-guide',
        'privacy-policy', 'probability-analysis', 'probability-education',
        'roulette-guide', 'server-members', 'statistics', 'terms-of-service'
    ];
    seoPages.forEach(page => {
        app.get(`/${page}.html`, (req, res) => {
            return res.redirect(301, `/pages/${page}.html`);
        });
    });

    app.get('/admin', (req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(path.join(__dirname, '..', 'admin.html'));
    });

    // 이모지 설정 API
    app.get('/api/emoji-config', async (req, res) => {
        try {
            const serverId = getServerId();
            const config = await getMergedEmojiConfig(serverId);
            res.json(config);
        } catch (e) {
            console.error('이모지 설정 API 오류:', e);
            res.status(500).json(loadEmojiConfigBase());
        }
    });

    app.post('/api/emoji-config', async (req, res) => {
        try {
            const { emoji_key: emojiKey, label } = req.body || {};
            if (!emojiKey || typeof emojiKey !== 'string' || emojiKey.trim().length === 0) {
                return res.status(400).json({ error: 'emoji_key가 필요합니다.' });
            }
            const pool = getPool();
            const serverId = getServerId();
            if (!pool) {
                return res.status(503).json({ error: 'DB가 연결되지 않아 서버별 이모지를 추가할 수 없습니다.' });
            }
            await pool.query(
                'INSERT INTO emoji_config (server_id, emoji_key, label) VALUES ($1, $2, $3) ON CONFLICT (server_id, emoji_key) DO UPDATE SET label = EXCLUDED.label',
                [serverId, emojiKey.trim(), (label && String(label).trim()) || emojiKey.trim()]
            );
            const config = await getMergedEmojiConfig(serverId);
            res.json(config);
        } catch (e) {
            console.error('이모지 추가 오류:', e);
            res.status(500).json({ error: '이모지 추가 중 오류가 발생했습니다.' });
        }
    });

    app.delete('/api/emoji-config', async (req, res) => {
        try {
            const { emoji_key: emojiKey } = req.body || {};
            if (!emojiKey || typeof emojiKey !== 'string' || emojiKey.trim().length === 0) {
                return res.status(400).json({ error: 'emoji_key가 필요합니다.' });
            }
            const pool = getPool();
            const serverId = getServerId();
            if (!pool) {
                return res.status(503).json({ error: 'DB가 연결되지 않아 이모지를 삭제할 수 없습니다.' });
            }
            const base = loadEmojiConfigBase();
            if (base[emojiKey.trim()]) {
                return res.status(400).json({ error: '기본 이모지는 삭제할 수 없습니다.' });
            }
            await pool.query(
                'DELETE FROM emoji_config WHERE server_id = $1 AND emoji_key = $2',
                [serverId, emojiKey.trim()]
            );
            const config = await getMergedEmojiConfig(serverId);
            res.json(config);
        } catch (e) {
            console.error('이모지 삭제 오류:', e);
            res.status(500).json({ error: '이모지 삭제 중 오류가 발생했습니다.' });
        }
    });

    // 통계 API
    app.get('/api/statistics', async (req, res) => {
        try {
            const pool = getPool();
            const visitorStats = getVisitorStats();
            const defaultGameStats = { dice: { count: 0, totalParticipants: 0 }, roulette: { count: 0, totalParticipants: 0 }, 'horse-race': { count: 0, totalParticipants: 0 }, ladder: { count: 0, totalParticipants: 0 }, 'spin-arena': { count: 0, totalParticipants: 0 }, 'pirate': { count: 0, totalParticipants: 0 }, 'deguri': { count: 0, totalParticipants: 0 }, 'balloon': { count: 0, totalParticipants: 0 }, 'derby': { count: 0, totalParticipants: 0 } };
            let gameStats = { ...defaultGameStats };
            let recentPlays = [];
            if (pool) {
                try {
                    const summary = await pool.query(`
                        SELECT game_type, COUNT(*) AS play_count, COALESCE(SUM(participant_count), 0)::bigint AS total_participants
                        FROM game_records
                        GROUP BY game_type
                    `);
                    summary.rows.forEach(row => {
                        const key = row.game_type || 'dice';
                        if (!gameStats[key]) gameStats[key] = { count: 0, totalParticipants: 0 };
                        gameStats[key].count = parseInt(row.play_count, 10) || 0;
                        gameStats[key].totalParticipants = parseInt(row.total_participants, 10) || 0;
                    });
                    try {
                        const recent = await pool.query(`
                            SELECT game_type, participant_count, played_at
                            FROM game_records
                            ORDER BY played_at DESC NULLS LAST
                            LIMIT 50
                        `);
                        recentPlays = (recent.rows || []).map(row => ({
                            gameType: row.game_type,
                            participantCount: row.participant_count,
                            playedAt: row.played_at ? new Date(row.played_at).toISOString() : null
                        }));
                    } catch (recentErr) {
                        const fallback = await pool.query(`
                            SELECT id, game_type, participant_count
                            FROM game_records
                            ORDER BY id DESC
                            LIMIT 50
                        `);
                        recentPlays = (fallback.rows || []).map(row => ({
                            gameType: row.game_type,
                            participantCount: row.participant_count,
                            playedAt: null
                        }));
                    }
                } catch (dbErr) {
                    console.warn('통계 DB 조회:', dbErr.message);
                    recentPlays = [];
                }
            } else {
                const gameStatsByType = getGameStatsByType();
                Object.keys(defaultGameStats).forEach(k => {
                    if (gameStatsByType[k]) gameStats[k] = { count: gameStatsByType[k].count, totalParticipants: gameStatsByType[k].totalParticipants };
                });
                recentPlays = getRecentPlaysList().map(p => ({ gameType: p.gameType, participantCount: p.participantCount, playedAt: p.playedAt || null }));
            }

            const serverId = getServerId();
            const frequentMenusBase = loadFrequentMenus();
            const mergedMenus = await getMergedFrequentMenus(serverId);
            let frequentMenusServerCount = 0;
            if (pool) {
                try {
                    const r = await pool.query('SELECT COUNT(*) AS cnt FROM frequent_menus WHERE server_id = $1', [serverId]);
                    frequentMenusServerCount = parseInt(r.rows[0]?.cnt, 10) || 0;
                } catch (_) {}
            }
            const emojiBase = loadEmojiConfigBase();
            const mergedEmoji = await getMergedEmojiConfig(serverId);
            let emojiServerCount = 0;
            if (pool) {
                try {
                    const r = await pool.query('SELECT COUNT(*) AS cnt FROM emoji_config WHERE server_id = $1', [serverId]);
                    emojiServerCount = parseInt(r.rows[0]?.cnt, 10) || 0;
                } catch (_) {}
            }

            res.json({
                todayVisitors: visitorStats.todayVisitors,
                todayPlays: visitorStats.todayPlays,
                totalPlays: visitorStats.totalPlays,
                gameStats,
                recentPlays,
                frequentMenus: { total: mergedMenus.length, baseCount: frequentMenusBase.length, serverCount: frequentMenusServerCount },
                emoji: { total: Object.keys(mergedEmoji).length, baseCount: Object.keys(emojiBase).length, serverCount: emojiServerCount }
            });
        } catch (e) {
            console.error('통계 API 오류:', e);
            res.status(500).json({ error: '통계를 불러올 수 없습니다.' });
        }
    });

    // ─── 태그라인 API ───
    app.get('/api/taglines', async (req, res) => {
        const pool = getPool();
        const type = req.query.type || 'tagline';
        if (!pool) return res.json(type === 'free_sub' ? ['회원가입 없이 바로 시작'] : ['오늘 커피는 누가 쏠까?']);
        try {
            const { rows } = await pool.query('SELECT text FROM taglines WHERE is_active = true AND type = $1 ORDER BY RANDOM()', [type]);
            res.json(rows.map(r => r.text));
        } catch {
            res.json(type === 'free_sub' ? ['회원가입 없이 바로 시작'] : ['오늘 커피는 누가 쏠까?']);
        }
    });
}

module.exports = { setupRoutes, getServerId };
