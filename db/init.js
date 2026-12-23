// 데이터베이스 테이블 초기화
const { getPool, clearPool } = require('./pool');
const { loadVisitorStatsFromDB, loadPlayStatsFromDB } = require('./stats');
const { initAuthSecret } = require('./auth-tokens');
const { loadEvent } = require('./event');

async function initDatabase() {
    const pool = getPool();
    if (!pool) {
        console.log('ℹ️  DATABASE_URL이 설정되지 않았습니다. 파일 시스템을 사용합니다.');
        return;
    }

    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS suggestions (
                id SERIAL PRIMARY KEY,
                user_name VARCHAR(50) NOT NULL,
                title VARCHAR(100) NOT NULL,
                content TEXT NOT NULL,
                password VARCHAR(100) NOT NULL,
                date VARCHAR(10) NOT NULL,
                time VARCHAR(20) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        await pool.query(`
            CREATE INDEX IF NOT EXISTS idx_suggestions_created_at
            ON suggestions(created_at DESC)
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS visitor_total (
                id INT PRIMARY KEY DEFAULT 1,
                total_participations INT NOT NULL DEFAULT 0
            )
        `);
        await pool.query(`
            INSERT INTO visitor_total (id, total_participations) VALUES (1, 0)
            ON CONFLICT (id) DO NOTHING
        `);
        await pool.query(`
            CREATE TABLE IF NOT EXISTS visitor_today (
                event_date DATE NOT NULL,
                ip VARCHAR(45) NOT NULL,
                PRIMARY KEY (event_date, ip)
            )
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS game_records (
                id SERIAL PRIMARY KEY,
                game_type VARCHAR(20) NOT NULL,
                participant_count INT NOT NULL,
                played_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        await pool.query(`
            CREATE INDEX IF NOT EXISTS idx_game_records_played_at ON game_records(played_at DESC)
        `);

        // ─── 광고 노출 측정 테이블 (Phase D) ───
        // /free origin vs 기존 dice 로비 origin 비교용 ping 저장.
        await pool.query(`
            CREATE TABLE IF NOT EXISTS ad_impression (
                id BIGSERIAL PRIMARY KEY,
                game_type VARCHAR(32),
                page VARCHAR(64),
                origin VARCHAR(16),
                ip VARCHAR(64),
                created_at TIMESTAMP DEFAULT NOW()
            )
        `);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_ad_impression_created ON ad_impression(created_at DESC)`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_ad_impression_origin_game ON ad_impression(origin, game_type)`);

        // ─── 서버 시스템 테이블 ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS servers (
                id SERIAL PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                description TEXT,
                host_id VARCHAR(255) NOT NULL,
                host_name VARCHAR(50) NOT NULL,
                password_hash VARCHAR(255) DEFAULT '',
                host_code VARCHAR(10) DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                is_active BOOLEAN DEFAULT true
            )
        `);
        // 기존 테이블에 누락된 컬럼 보정 (CREATE TABLE IF NOT EXISTS는 기존 테이블 미수정)
        await pool.query(`DO $$ BEGIN ALTER TABLE servers ADD COLUMN password_hash VARCHAR(255) DEFAULT ''; EXCEPTION WHEN duplicate_column THEN NULL; END $$`);
        await pool.query(`DO $$ BEGIN ALTER TABLE servers ADD COLUMN host_code VARCHAR(10) DEFAULT ''; EXCEPTION WHEN duplicate_column THEN NULL; END $$`);
        await pool.query(`DO $$ BEGIN ALTER TABLE servers ADD COLUMN is_active BOOLEAN DEFAULT true; EXCEPTION WHEN duplicate_column THEN NULL; END $$`);
        await pool.query(`DO $$ BEGIN ALTER TABLE servers ADD COLUMN current_season INTEGER DEFAULT 1; EXCEPTION WHEN duplicate_column THEN NULL; END $$`);

        await pool.query(`CREATE INDEX IF NOT EXISTS idx_servers_host_id ON servers(host_id)`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_servers_is_active ON servers(is_active)`);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS server_members (
                id SERIAL PRIMARY KEY,
                server_id INTEGER REFERENCES servers(id) ON DELETE CASCADE,
                user_name VARCHAR(50) NOT NULL,
                joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                is_approved BOOLEAN DEFAULT true,
                last_seen_at TIMESTAMP,
                UNIQUE(server_id, user_name)
            )
        `);
        // server_members 누락 컬럼 보정
        await pool.query(`DO $$ BEGIN ALTER TABLE server_members ADD COLUMN is_approved BOOLEAN DEFAULT true; EXCEPTION WHEN duplicate_column THEN NULL; END $$`);
        await pool.query(`DO $$ BEGIN ALTER TABLE server_members ADD COLUMN last_seen_at TIMESTAMP; EXCEPTION WHEN duplicate_column THEN NULL; END $$`);

        await pool.query(`CREATE INDEX IF NOT EXISTS idx_server_members_server_id ON server_members(server_id)`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_server_members_user_name ON server_members(user_name)`);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS server_game_records (
                id SERIAL PRIMARY KEY,
                server_id INTEGER REFERENCES servers(id) ON DELETE CASCADE,
                user_name VARCHAR(50) NOT NULL,
                result INTEGER NOT NULL,
                game_type VARCHAR(20) NOT NULL,
                is_winner BOOLEAN DEFAULT false,
                game_session_id VARCHAR(100),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_sgr_server_id ON server_game_records(server_id)`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_sgr_user_name ON server_game_records(user_name)`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_sgr_created_at ON server_game_records(created_at)`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_sgr_server_user ON server_game_records(server_id, user_name)`);

        // server_game_records 추가 컬럼 (범위, 룰, 등수)
        await pool.query(`DO $$ BEGIN ALTER TABLE server_game_records ADD COLUMN range_min INTEGER; EXCEPTION WHEN duplicate_column THEN NULL; END $$`);
        await pool.query(`DO $$ BEGIN ALTER TABLE server_game_records ADD COLUMN range_max INTEGER; EXCEPTION WHEN duplicate_column THEN NULL; END $$`);
        await pool.query(`DO $$ BEGIN ALTER TABLE server_game_records ADD COLUMN game_rules TEXT; EXCEPTION WHEN duplicate_column THEN NULL; END $$`);
        await pool.query(`DO $$ BEGIN ALTER TABLE server_game_records ADD COLUMN game_rank INTEGER; EXCEPTION WHEN duplicate_column THEN NULL; END $$`);

        // ─── 시즌 아카이브 테이블 ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS season_archives (
                id SERIAL PRIMARY KEY,
                server_id INTEGER REFERENCES servers(id) ON DELETE CASCADE,
                season INTEGER NOT NULL,
                user_name VARCHAR(50) NOT NULL,
                result INTEGER NOT NULL,
                game_type VARCHAR(20) NOT NULL,
                is_winner BOOLEAN DEFAULT false,
                game_session_id VARCHAR(100),
                range_min INTEGER,
                range_max INTEGER,
                game_rules TEXT,
                game_rank INTEGER,
                created_at TIMESTAMP,
                archived_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_sa_server_season ON season_archives(server_id, season)`);

        // ─── 게임 세션 테이블 ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS game_sessions (
                id SERIAL PRIMARY KEY,
                server_id INTEGER REFERENCES servers(id) ON DELETE CASCADE,
                session_id VARCHAR(100) UNIQUE NOT NULL,
                game_type VARCHAR(20) NOT NULL,
                game_rules TEXT,
                winner_name VARCHAR(50),
                winner_result INTEGER,
                started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                ended_at TIMESTAMP,
                participant_count INTEGER DEFAULT 0
            )
        `);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_game_sessions_server_id ON game_sessions(server_id)`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_game_sessions_session_id ON game_sessions(session_id)`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_game_sessions_game_type ON game_sessions(game_type)`);

        // game_records에 server_id 컬럼 추가 (기존 데이터는 NULL)
        await pool.query(`
            DO $$ BEGIN
                ALTER TABLE game_records ADD COLUMN server_id INTEGER REFERENCES servers(id) ON DELETE SET NULL;
            EXCEPTION WHEN duplicate_column THEN NULL;
            END $$
        `);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_game_records_server_id ON game_records(server_id)`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_game_records_game_type ON game_records(game_type)`);

        // ─── 기존 테이블 ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS frequent_menus (
                id SERIAL PRIMARY KEY,
                server_id VARCHAR(50) NOT NULL DEFAULT 'default',
                menu_text VARCHAR(200) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(server_id, menu_text)
            )
        `);
        await pool.query(`
            CREATE INDEX IF NOT EXISTS idx_frequent_menus_server ON frequent_menus(server_id)
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS emoji_config (
                id SERIAL PRIMARY KEY,
                server_id VARCHAR(50) NOT NULL DEFAULT 'default',
                emoji_key VARCHAR(20) NOT NULL,
                label VARCHAR(100) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(server_id, emoji_key)
            )
        `);
        await pool.query(`
            CREATE INDEX IF NOT EXISTS idx_emoji_config_server ON emoji_config(server_id)
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS vehicle_stats (
                id SERIAL PRIMARY KEY,
                server_id VARCHAR(50) NOT NULL DEFAULT 'default',
                vehicle_id VARCHAR(20) NOT NULL,
                appearance_count INT NOT NULL DEFAULT 0,
                pick_count INT NOT NULL DEFAULT 0,
                rank_1 INT NOT NULL DEFAULT 0,
                rank_2 INT NOT NULL DEFAULT 0,
                rank_3 INT NOT NULL DEFAULT 0,
                rank_4 INT NOT NULL DEFAULT 0,
                rank_5 INT NOT NULL DEFAULT 0,
                rank_6 INT NOT NULL DEFAULT 0,
                UNIQUE(server_id, vehicle_id)
            )
        `);
        await pool.query(`
            CREATE INDEX IF NOT EXISTS idx_vehicle_stats_server ON vehicle_stats(server_id)
        `);

        // ─── 유저 인증 테이블 ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                name VARCHAR(50) UNIQUE NOT NULL,
                pin_hash VARCHAR(255) NOT NULL,
                is_admin BOOLEAN DEFAULT false,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                last_login_at TIMESTAMP
            )
        `);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_users_name ON users(name)`);
        await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS flags INTEGER DEFAULT 0`);
        await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS prefs JSONB DEFAULT '{}'::jsonb`);

        // ─── 코인 지갑 (계정당 1행) ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS user_coins (
                user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                balance    INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
                updated_at TIMESTAMP DEFAULT NOW()
            )
        `);

        // ─── 코인 원장 (모든 적립/소비/충전 감사 추적) ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS coin_ledger (
                id         SERIAL PRIMARY KEY,
                user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                delta      INTEGER NOT NULL,
                reason     VARCHAR(40) NOT NULL,
                ref        VARCHAR(80),
                created_at TIMESTAMP DEFAULT NOW()
            )
        `);
        // 게임 적립 멱등성: 같은 (user, ref, reason)은 1회만
        await pool.query(`
            CREATE UNIQUE INDEX IF NOT EXISTS coin_ledger_idem
                ON coin_ledger (user_id, ref, reason) WHERE ref IS NOT NULL
        `);

        // ─── 소유 꾸미기 인벤토리 ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS user_cosmetics (
                user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                cosmetic_id VARCHAR(40) NOT NULL,
                acquired_at TIMESTAMP DEFAULT NOW(),
                PRIMARY KEY (user_id, cosmetic_id)
            )
        `);

        // ─── 데구리 서버별 지갑 (docs/goal/deguri-per-server-wallet.md) ───
        // scope: 0 = 자유플레이·다른 게임 상점, N = 커뮤니티 서버 id. 서버마다 코인·소유·장착이 따로다.
        // initDatabase 의 바깥 catch 는 어떤 오류든 삼키므로 단계마다 따로 잡는다. 전부 멱등 — 부팅마다 돌아도 새로 넣는 게 없다.
        const walletScopeSteps = [
            ['scope 칸(user_coins)', `ALTER TABLE user_coins ADD COLUMN IF NOT EXISTS scope INTEGER NOT NULL DEFAULT 0`],
            ['scope 칸(user_cosmetics)', `ALTER TABLE user_cosmetics ADD COLUMN IF NOT EXISTS scope INTEGER NOT NULL DEFAULT 0`],
            ['PK(user_coins)', `DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM information_schema.key_column_usage WHERE table_name = 'user_coins' AND constraint_name = 'user_coins_pkey' AND column_name = 'scope') THEN
                    ALTER TABLE user_coins DROP CONSTRAINT user_coins_pkey;
                    ALTER TABLE user_coins ADD PRIMARY KEY (user_id, scope);
                END IF;
            END $$`],
            ['PK(user_cosmetics)', `DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM information_schema.key_column_usage WHERE table_name = 'user_cosmetics' AND constraint_name = 'user_cosmetics_pkey' AND column_name = 'scope') THEN
                    ALTER TABLE user_cosmetics DROP CONSTRAINT user_cosmetics_pkey;
                    ALTER TABLE user_cosmetics ADD PRIMARY KEY (user_id, cosmetic_id, scope);
                END IF;
            END $$`],
            // 자유이용권(docs/goal/deguri-free-pass-tickets.md): 뽑기 실패 게이지·이용권 — 지갑 행과 같이 (유저, scope)마다 따로
            ['게이지 칸(user_coins)', `ALTER TABLE user_coins ADD COLUMN IF NOT EXISTS gauge INTEGER NOT NULL DEFAULT 0`],
            ['이용권 칸(user_coins)', `ALTER TABLE user_coins ADD COLUMN IF NOT EXISTS tickets INTEGER NOT NULL DEFAULT 0 CHECK (tickets >= 0)`],
            ['표식 테이블', `CREATE TABLE IF NOT EXISTS migration_marks (name VARCHAR(80) PRIMARY KEY, applied_at TIMESTAMP DEFAULT NOW())`],
            // 한 번만: 지금까지 계정에 쌓인 데구리 소유·코인·장착을 이 시점의 모든 활성 서버 칸에 복사한다(사용자 2026-10-15).
            // 이후 만든 서버는 빈 칸으로 시작하고, 복사 뒤 서버마다 따로 쌓인 것은 다시 덮어쓰지 않는다(표식 + ON CONFLICT DO NOTHING).
            ['기존 지갑 복사', `DO $$ DECLARE sid INTEGER; BEGIN
                IF NOT EXISTS (SELECT 1 FROM migration_marks WHERE name = 'deguri-per-server-wallet') THEN
                    FOR sid IN SELECT id FROM servers WHERE is_active LOOP
                        INSERT INTO user_cosmetics (user_id, cosmetic_id, scope)
                            SELECT user_id, cosmetic_id, sid FROM user_cosmetics WHERE scope = 0 AND cosmetic_id LIKE 'deguri\\_%'
                            ON CONFLICT DO NOTHING;
                        INSERT INTO user_coins (user_id, balance, scope)
                            SELECT user_id, balance, sid FROM user_coins WHERE scope = 0
                            ON CONFLICT DO NOTHING;
                        UPDATE users SET prefs = jsonb_set(prefs, '{equipped}', (prefs->'equipped') || jsonb_strip_nulls(jsonb_build_object(
                                'deguri_skin@' || sid, prefs->'equipped'->'deguri_skin',
                                'deguri_balloon@' || sid, prefs->'equipped'->'deguri_balloon')))
                            WHERE jsonb_typeof(prefs->'equipped') = 'object'
                              AND (prefs->'equipped' ? 'deguri_skin' OR prefs->'equipped' ? 'deguri_balloon')
                              AND NOT (prefs->'equipped' ? ('deguri_skin@' || sid) OR prefs->'equipped' ? ('deguri_balloon@' || sid));
                    END LOOP;
                    INSERT INTO migration_marks (name) VALUES ('deguri-per-server-wallet');
                END IF;
            END $$`],
        ];
        for (const [label, sql] of walletScopeSteps) {
            try { await pool.query(sql); }
            catch (e) { console.error('[DB] 데구리 서버별 지갑 마이그레이션 실패 (' + label + '):', e.message); }
        }

        // ─── 데구리 Jev 하이라이트 반응(👍/👎·GIF 저장) — 코드 점수 가중치 배율용(db/deguri-highlight-feedback.js). 한 판(rid) × 보는 사람 한 줄, 장면 사실은 사건 수만 ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS deguri_highlight_feedback (
                rid        VARCHAR(32) NOT NULL,
                viewer     VARCHAR(64) NOT NULL,
                arm        VARCHAR(16) NOT NULL,
                mode       VARCHAR(8)  NOT NULL,
                facts      JSONB       NOT NULL,
                vote       SMALLINT,
                saved      BOOLEAN     NOT NULL DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT NOW(),
                updated_at TIMESTAMP DEFAULT NOW(),
                PRIMARY KEY (rid, viewer)
            )
        `);

        // ─── 둥둥라이더 Jev 하이라이트 반응 — 데구리와 같은 모양(db/balloon-highlight-feedback.js) ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS balloon_highlight_feedback (
                rid        VARCHAR(32) NOT NULL,
                viewer     VARCHAR(64) NOT NULL,
                arm        VARCHAR(16) NOT NULL,
                mode       VARCHAR(8)  NOT NULL,
                facts      JSONB       NOT NULL,
                vote       SMALLINT,
                saved      BOOLEAN     NOT NULL DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT NOW(),
                updated_at TIMESTAMP DEFAULT NOW(),
                PRIMARY KEY (rid, viewer)
            )
        `);

        // ─── 앱 비밀값 영속 (key/value) — 토큰 서명키 등을 env 없이 DB에 유지 ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS app_secrets (
                key        VARCHAR(40) PRIMARY KEY,
                value      TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT NOW()
            )
        `);

        // ─── 관리자가 바꾸는 설정 (key/value) — 이벤트 문자열 ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS app_settings (
                key        VARCHAR(40) PRIMARY KEY,
                value      TEXT NOT NULL,
                updated_at TIMESTAMP DEFAULT NOW()
            )
        `);

        // ─── 주문 통계 테이블 (랭킹용) ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS order_stats (
                id SERIAL PRIMARY KEY,
                server_id INTEGER NOT NULL DEFAULT 0,
                user_name VARCHAR(50) NOT NULL,
                menu_text VARCHAR(100) NOT NULL,
                order_count INTEGER DEFAULT 1,
                UNIQUE(server_id, user_name, menu_text)
            )
        `);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_order_stats_server ON order_stats(server_id)`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_order_stats_user ON order_stats(server_id, user_name)`);

        // ─── 디폴트 주문 테이블 (비공개 서버 단골 메뉴) ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS default_orders (
                id SERIAL PRIMARY KEY,
                server_id INTEGER NOT NULL,
                user_name VARCHAR(50) NOT NULL,
                menu_text VARCHAR(100) NOT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(server_id, user_name)
            )
        `);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_default_orders_server ON default_orders(server_id)`);
        // mode 컬럼 추가 (fixed=고정 메뉴 / random=매번 랜덤). 기존 row는 DEFAULT 'fixed'로 호환
        await pool.query(`DO $$ BEGIN ALTER TABLE default_orders ADD COLUMN mode VARCHAR(10) DEFAULT 'fixed'; EXCEPTION WHEN duplicate_column THEN NULL; END $$`);

        // ─── 주문 이력 테이블 (비공개 서버 시계열) ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS order_history (
                id BIGSERIAL PRIMARY KEY,
                server_id INTEGER NOT NULL,
                user_name VARCHAR(50) NOT NULL,
                menu_text VARCHAR(100) NOT NULL,
                game_type VARCHAR(20),
                game_session_id VARCHAR(100),
                source VARCHAR(20) NOT NULL,
                ordered_at TIMESTAMP DEFAULT NOW()
            )
        `);
        // idx_order_history_user(server_id, user_name, ordered_at DESC) 가 server_id 단독 조회도 커버 (leftmost prefix)
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_order_history_user ON order_history(server_id, user_name, ordered_at DESC)`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_order_history_session ON order_history(game_session_id)`);

        // ─── 경마 픽 이력 테이블 (비공개 서버 시계열) ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS vehicle_picks (
                id BIGSERIAL PRIMARY KEY,
                server_id INTEGER NOT NULL,
                user_name VARCHAR(50) NOT NULL,
                vehicle_id VARCHAR(20) NOT NULL,
                rank INTEGER,
                is_winner BOOLEAN DEFAULT false,
                game_session_id VARCHAR(100),
                picked_at TIMESTAMP DEFAULT NOW()
            )
        `);
        // idx_vehicle_picks_user(server_id, user_name, picked_at DESC) 가 server_id 단독 조회도 커버
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_vehicle_picks_user ON vehicle_picks(server_id, user_name, picked_at DESC)`);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_vehicle_picks_vehicle ON vehicle_picks(server_id, vehicle_id, picked_at DESC)`);

        // ─── 시즌별 탈것 통계 테이블 (비공개 서버 시즌 단위 집계) ───
        // 기존 vehicle_stats(배포 단위 전체 누적, VARCHAR server_id)와 별개 — 시즌 우승 탈것 표시용
        await pool.query(`
            CREATE TABLE IF NOT EXISTS vehicle_season_stats (
                id SERIAL PRIMARY KEY,
                server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
                season INTEGER NOT NULL,
                vehicle_id VARCHAR(20) NOT NULL,
                appearance_count INT NOT NULL DEFAULT 0,
                pick_count INT NOT NULL DEFAULT 0,
                rank_1 INT NOT NULL DEFAULT 0,
                rank_2 INT NOT NULL DEFAULT 0,
                rank_3 INT NOT NULL DEFAULT 0,
                rank_4 INT NOT NULL DEFAULT 0,
                rank_5 INT NOT NULL DEFAULT 0,
                rank_6 INT NOT NULL DEFAULT 0,
                UNIQUE(server_id, season, vehicle_id)
            )
        `);
        await pool.query(`CREATE INDEX IF NOT EXISTS idx_vss_server_season ON vehicle_season_stats(server_id, season)`);

        // ─── 태그라인 테이블 ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS taglines (
                id SERIAL PRIMARY KEY,
                text VARCHAR(100) NOT NULL UNIQUE,
                is_active BOOLEAN DEFAULT true,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        await pool.query(`
            ALTER TABLE taglines ADD COLUMN IF NOT EXISTS type VARCHAR(20) NOT NULL DEFAULT 'tagline'
        `);

        // 기본 태그라인 시드 (테이블 비어있을 때만)
        const { rows: existing } = await pool.query("SELECT COUNT(*) FROM taglines WHERE type = 'tagline'");
        if (parseInt(existing[0].count) === 0) {
            const seeds = [
                '오늘 커피는 누가 쏠까?','누가 쏘는지 주사위에 맡겨','오늘도 누군가는 쏜다',
                '운빨로 승부하자','한 판에 모든 걸 건다','오늘의 운은 내 편일까?',
                '실력? 여기선 운이 전부야','변명 불가, 결과는 하나','누구도 피할 수 없는 한 판',
                '운에 맡기면 공평하잖아','이건 실력이 아니야, 운이야','오늘의 운명을 굴려보세요',
                '굴려라! 운명이 정해진다','지금 바로 한판 굴려','클릭 한 번에 승부 끝',
                '주사위는 거짓말 안 해','한번 굴리면 돌이킬 수 없다','시작은 가볍게, 결과는 잔인하게',
                '굴리기 전엔 다 자신만만','마지막에 웃는 자가 승자','결과에 승복하세요',
                '어차피 한 명은 쏜다'
            ];
            const values = seeds.map((t, i) => `($${i + 1}, 'tagline')`).join(',');
            await pool.query(`INSERT INTO taglines (text, type) VALUES ${values} ON CONFLICT (text) DO NOTHING`, seeds);
        }

        // free_sub 시드 (없을 때만)
        const { rows: existingFreeSub } = await pool.query("SELECT COUNT(*) FROM taglines WHERE type = 'free_sub'");
        if (parseInt(existingFreeSub[0].count) === 0) {
            const freeSubSeeds = [
                '회원가입 없이 바로 시작',
                '얼른 참여하세요 🔥',
                '지금 바로 한판 어때요?',
                '기다리는 방이 있어요!',
                '로그인 없이 5초 입장',
                '지금 가장 핫한 방 🎲',
                '자리 있을 때 들어오세요',
                '눈치 보지 말고 입장!',
                '빈 방 있어요, 먼저 잡아요',
                '방장 되면 규칙 내 마음대로',
            ];
            const freeSubValues = freeSubSeeds.map((t, i) => `($${i + 1}, 'free_sub')`).join(',');
            await pool.query(`INSERT INTO taglines (text, type) VALUES ${freeSubValues} ON CONFLICT (text) DO NOTHING`, freeSubSeeds);
        }

        // 게임 이름 변경(2026-10-04, docs/goal/deguri-rename.md) — 옛 이름으로 저장된 값을 deguri 로. 한 번 돌고 나면 바꿀 행이 없다
        const LEGACY_GAME_NAME = 'marble';
        // 하나가 실패해도(오래된 DB 에 그 열이 없는 경우 등) 아래 catch 의 "연결 실패 → DB 없이 진행"으로 떨어지지 않게 따로 잡는다
        const renameQuery = (sql, params) => pool.query(sql, params).catch(e => console.warn('⚠️  이름 변경 마이그레이션 한 건 건너뜀:', e.message));
        for (const table of ['game_records', 'ad_impression', 'server_game_records', 'season_archives', 'game_sessions', 'order_history']) {
            await renameQuery(`UPDATE ${table} SET game_type = 'deguri' WHERE game_type = $1`, [LEGACY_GAME_NAME]);
        }
        // 세션 id(`<게임>_<서버>_<시각>`)·코인 상점 항목 id·장착 기록의 접두어 — 옛 이름과 글자 수가 같아 자리만 바꾼다
        const legacyPrefix = LEGACY_GAME_NAME + '\\_%';
        for (const [table, column] of [['game_sessions', 'session_id'], ['server_game_records', 'game_session_id'], ['season_archives', 'game_session_id'], ['user_cosmetics', 'cosmetic_id']]) {
            await renameQuery(`UPDATE ${table} SET ${column} = 'deguri' || substr(${column}, ${LEGACY_GAME_NAME.length + 1}) WHERE ${column} LIKE $1`, [legacyPrefix]);
        }
        await renameQuery(`UPDATE users SET prefs = replace(prefs::text, $1::text, 'deguri_')::jsonb WHERE prefs::text LIKE $2`, [LEGACY_GAME_NAME + '_', '%' + legacyPrefix]);

        await loadVisitorStatsFromDB();
        await loadPlayStatsFromDB();

        // 토큰 서명키 영속 로드/생성 (env 미설정 시 DB에서 1회 생성 → 재시작에도 유지)
        await initAuthSecret(pool);

        // 이벤트를 못 읽어도 아래 catch 의 "연결 실패 → DB 없이 진행"으로 떨어지지 않게 따로 잡는다
        await loadEvent().catch(e => console.warn('⚠️  이벤트 문자열을 못 읽어 이벤트 없이 시작:', e.message));

        console.log('✅ 데이터베이스 테이블 초기화 완료');
    } catch (error) {
        const msg = error && (error.message || String(error));
        console.warn('⚠️  Postgres 연결 실패 — 파일 시스템으로 진행합니다.', msg.includes('ECONNREFUSED') ? '(로컬에 DB 없음 또는 DATABASE_URL 확인)' : msg);
        clearPool();
    }
}

module.exports = { initDatabase };
