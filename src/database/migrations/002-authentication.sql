-- Migration 002: Cloud account and authentication session support

-- 1. Cloud accounts registered on this installation.
CREATE TABLE IF NOT EXISTS cloud_accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    display_name TEXT,
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'pending', 'disabled')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_authenticated_at TEXT
);

-- 2. Link local users to multiple cloud accounts.
CREATE TABLE IF NOT EXISTS local_user_cloud_accounts (
    local_user_id TEXT NOT NULL,
    cloud_account_id TEXT NOT NULL,
    linked_at TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0
        CHECK (is_default IN (0, 1)),

    PRIMARY KEY (local_user_id, cloud_account_id),

    FOREIGN KEY (local_user_id)
        REFERENCES users(id) ON DELETE CASCADE,

    FOREIGN KEY (cloud_account_id)
        REFERENCES cloud_accounts(id) ON DELETE CASCADE
);

-- Only one default cloud account per local user.
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_default_cloud_account
    ON local_user_cloud_accounts(local_user_id)
    WHERE is_default = 1;

-- 3. Authentication sessions.
CREATE TABLE IF NOT EXISTS auth_sessions (
    id TEXT PRIMARY KEY,
    cloud_account_id TEXT NOT NULL,
    device_id TEXT,
    refresh_token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_used_at TEXT,
    revoked_at TEXT,

    FOREIGN KEY (cloud_account_id)
        REFERENCES cloud_accounts(id) ON DELETE CASCADE,

    FOREIGN KEY (device_id)
        REFERENCES devices(id) ON DELETE SET NULL
);

-- Indexes for account and session lookups.
CREATE INDEX IF NOT EXISTS idx_local_cloud_accounts_account
    ON local_user_cloud_accounts(cloud_account_id);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_account
    ON auth_sessions(cloud_account_id);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_device
    ON auth_sessions(device_id);
