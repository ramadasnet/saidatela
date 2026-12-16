// Idempotent D1 schema. Applied on startup; expired rows are deleted by purgeExpired because SQLite has no TTL indexes.

// Equality columns come before the date range so a per-app lookup does not scan every app in the period.
export const appUsageLookupColumns = ["child_id", "app_id", "date"] as const

export const schemaStatements = [
    `CREATE TABLE IF NOT EXISTS families (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        owner_user_id TEXT NOT NULL,
        timezone TEXT NOT NULL,
        plan TEXT NOT NULL,
        stripe_customer_id TEXT UNIQUE,
        stripe_subscription_id TEXT UNIQUE,
        stripe_subscription_status TEXT,
        stripe_product_id TEXT,
        stripe_subscription_read_at TEXT,
        plan_period_end TEXT,
        promo_ends_at TEXT,
        promo_expired_at TEXT,
        promo_expiry_claimed_at TEXT,
        ai_advice_enabled INTEGER NOT NULL DEFAULT 0,
        ai_advice_pending_since TEXT,
        timeline_retention_days INTEGER NOT NULL DEFAULT 90,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        display_name TEXT,
        avatar_url TEXT,
        family_id TEXT NOT NULL,
        providers TEXT NOT NULL DEFAULT '[]',
        preferences TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_login_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS users_family ON users (family_id)`,
    `CREATE TABLE IF NOT EXISTS family_invites (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        email TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        invited_by_user_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS family_invites_family_email ON family_invites (family_id, email)`,
    `CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)`,
    `CREATE TABLE IF NOT EXISTS app_lock_credentials (
        session_id TEXT PRIMARY KEY REFERENCES sessions (id) ON DELETE CASCADE,
        credential_id TEXT NOT NULL,
        public_key TEXT NOT NULL,
        counter INTEGER NOT NULL,
        unlock_hash TEXT,
        unlock_expires_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS app_lock_challenges (
        session_id TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
        purpose TEXT NOT NULL,
        challenge TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        PRIMARY KEY (session_id, purpose)
    )`,
    `CREATE TABLE IF NOT EXISTS login_tokens (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        redirect TEXT,
        invite_token TEXT,
        timezone TEXT,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS oauth_transactions (
        id TEXT PRIMARY KEY,
        state_hash TEXT NOT NULL UNIQUE,
        provider TEXT NOT NULL,
        code_verifier TEXT NOT NULL,
        nonce TEXT,
        redirect TEXT,
        invite_token TEXT,
        timezone TEXT,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS children (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        name TEXT NOT NULL,
        age INTEGER,
        birth_year INTEGER,
        birth_month INTEGER,
        color TEXT NOT NULL,
        config TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS children_family ON children (family_id, created_at, id)`,
    `CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        child_id TEXT NOT NULL,
        name TEXT NOT NULL,
        platform TEXT NOT NULL,
        model TEXT,
        os_version TEXT,
        app_version TEXT,
        status TEXT NOT NULL,
        pairing_code_hash TEXT,
        pairing_code_expires_at TEXT,
        token_hash TEXT UNIQUE,
        push_token TEXT,
        push_provider TEXT,
        protection TEXT NOT NULL,
        last_seen_at TEXT,
        last_heartbeat TEXT,
        last_location TEXT,
        location_requested_at TEXT,
        last_auto_location_at TEXT,
        last_ssid TEXT,
        apps TEXT NOT NULL,
        apps_synced_at TEXT,
        paired_at TEXT,
        allow_all_apps_until TEXT,
        force_blocked INTEGER NOT NULL DEFAULT 0,
        force_blocked_until TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS devices_family_child ON devices (family_id, child_id, created_at, id)`,
    `CREATE INDEX IF NOT EXISTS devices_child ON devices (child_id, status)`,
    `CREATE INDEX IF NOT EXISTS devices_pairing ON devices (pairing_code_hash)`,
    `CREATE TABLE IF NOT EXISTS usage_days (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        child_id TEXT NOT NULL,
        date TEXT NOT NULL,
        devices TEXT NOT NULL,
        extra_minutes INTEGER NOT NULL DEFAULT 0,
        extra_time_request_ids TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL,
        UNIQUE (child_id, date)
    )`,
    `CREATE TABLE IF NOT EXISTS app_usage (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        child_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        date TEXT NOT NULL,
        app_id TEXT NOT NULL,
        used_seconds INTEGER NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (child_id, device_id, date, app_id)
    )`,
    `CREATE INDEX IF NOT EXISTS app_usage_lookup ON app_usage (${appUsageLookupColumns.join(", ")})`,
    `CREATE INDEX IF NOT EXISTS usage_days_updated ON usage_days (updated_at)`,
    `CREATE INDEX IF NOT EXISTS app_usage_updated ON app_usage (updated_at)`,
    `CREATE TABLE IF NOT EXISTS device_commands (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        type TEXT NOT NULL,
        payload TEXT NOT NULL,
        time_request_id TEXT,
        dedupe_key TEXT UNIQUE,
        created_at TEXT NOT NULL,
        acked_at TEXT,
        result TEXT,
        error TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS device_commands_pending ON device_commands (device_id, acked_at, created_at)`,
    `CREATE INDEX IF NOT EXISTS device_commands_created ON device_commands (created_at)`,
    `CREATE TABLE IF NOT EXISTS time_requests (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        child_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        date TEXT NOT NULL,
        minutes INTEGER NOT NULL,
        status TEXT NOT NULL,
        pending_date TEXT,
        token_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        decided_at TEXT,
        decided_by_user_id TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS time_requests_lookup ON time_requests (family_id, child_id, date, status)`,
    // One pending request per child and day. NULL pending_date (decided or expired) is not unique.
    `CREATE UNIQUE INDEX IF NOT EXISTS time_requests_one_pending ON time_requests (child_id, pending_date) WHERE pending_date IS NOT NULL`,
    // Time bonuses a child used, counted per family-local date to enforce the weekly or monthly and daily limits.
    `CREATE TABLE IF NOT EXISTS bonus_uses (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        child_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        date TEXT NOT NULL,
        minutes INTEGER NOT NULL,
        created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS bonus_uses_child ON bonus_uses (child_id, date)`,
    `CREATE INDEX IF NOT EXISTS bonus_uses_created ON bonus_uses (created_at)`,
    `CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        child_id TEXT NOT NULL,
        device_id TEXT,
        type TEXT NOT NULL,
        data TEXT NOT NULL,
        at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        dedupe_key TEXT UNIQUE
    )`,
    `CREATE INDEX IF NOT EXISTS events_child ON events (family_id, child_id, at)`,
    `CREATE INDEX IF NOT EXISTS events_device ON events (device_id, at)`,
    `CREATE INDEX IF NOT EXISTS events_at ON events (at)`,
    `CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        i18n TEXT,
        child_id TEXT,
        device_id TEXT,
        created_at TEXT NOT NULL,
        read_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS notifications_family ON notifications (family_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS notifications_created ON notifications (created_at)`,
    `CREATE INDEX IF NOT EXISTS notifications_read ON notifications (read_at)`,
    `CREATE TABLE IF NOT EXISTS push_subscriptions (
        endpoint TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS push_subscriptions_user ON push_subscriptions (user_id)`,
    `CREATE TABLE IF NOT EXISTS app_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS webhook_events (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL UNIQUE,
        processed_at TEXT NOT NULL
    )`,
    // MCP OAuth clients: "dcr" rows come from dynamic registration, "cimd" rows cache a Client ID
    // Metadata Document fetched from the https client_id until metadata_expires_at.
    `CREATE TABLE IF NOT EXISTS oauth_clients (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        client_name TEXT NOT NULL,
        client_uri TEXT,
        redirect_uris TEXT NOT NULL,
        token_endpoint_auth_method TEXT NOT NULL,
        client_secret_hash TEXT,
        created_at TEXT NOT NULL,
        metadata_expires_at TEXT
    )`,
    // Pending consent requests that become single-use authorization codes on approval; request_hash
    // is cleared then so the consent URL stops working.
    `CREATE TABLE IF NOT EXISTS oauth_authorizations (
        id TEXT PRIMARY KEY,
        request_hash TEXT UNIQUE,
        client_id TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        state TEXT,
        code_challenge TEXT NOT NULL,
        scope TEXT,
        resource TEXT,
        user_id TEXT,
        code_hash TEXT UNIQUE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS oauth_authorizations_client ON oauth_authorizations (client_id)`,
    // Approved MCP connections with rotating refresh tokens. previous_refresh_token_hash lets a
    // client retry a rotation once after losing the token response.
    `CREATE TABLE IF NOT EXISTS mcp_connections (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        client_id TEXT NOT NULL,
        client_name TEXT NOT NULL,
        scope TEXT,
        resource TEXT,
        access_token_hash TEXT NOT NULL UNIQUE,
        access_expires_at TEXT NOT NULL,
        refresh_token_hash TEXT NOT NULL UNIQUE,
        previous_refresh_token_hash TEXT,
        refresh_expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_used_at TEXT
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS mcp_connections_user_client ON mcp_connections (user_id, client_id)`,
    `CREATE INDEX IF NOT EXISTS mcp_connections_refresh ON mcp_connections (previous_refresh_token_hash)`,
    // Weekly AI recommendations for a child (one latest row per child, enforced by child_id UNIQUE).
    `CREATE TABLE IF NOT EXISTS ai_recommendations (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        child_id TEXT NOT NULL UNIQUE,
        child_age INTEGER NOT NULL,
        locale TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        lookback_days INTEGER NOT NULL,
        summary TEXT NOT NULL,
        insights TEXT NOT NULL,
        actions TEXT NOT NULL,
        created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS ai_recommendations_family ON ai_recommendations (family_id)`
]

// Columns added after a table was first created. CREATE TABLE IF NOT EXISTS skips existing tables, so these are added when missing.
export const addedColumns = [
    {table: "children", column: "birth_year", definition: "INTEGER"},
    {table: "children", column: "birth_month", definition: "INTEGER"},
    {table: "devices", column: "force_blocked", definition: "INTEGER NOT NULL DEFAULT 0"},
    {table: "devices", column: "force_blocked_until", definition: "TEXT"},
    // Families created before per-family retention kept events for devices.retention.eventsDays (180 days), so they
    // start at 180 and only their plan cap applies; new families are inserted with 90 explicitly. The plan cap still
    // purges Free/Plus events older than 90 days on the first startup, so back up D1 (or note its Time Travel bookmark)
    // before deploying. Rollback: deploy the previous build (it ignores the column), optionally followed by
    // `ALTER TABLE families DROP COLUMN timeline_retention_days`; purged events cannot be restored from the app itself.
    {table: "families", column: "timeline_retention_days", definition: "INTEGER NOT NULL DEFAULT 180"}
]
