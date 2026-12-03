-- Users (Google accounts), their sessions, push subscriptions and Telegram chats. Market data stays shared; the
-- profile and holdings become per user. User 1 is "local": it owns the data entered before sign-in existed and is
-- the user of a development host running with Ledger:AuthDisabled.
CREATE TABLE app_user (
    id           serial PRIMARY KEY,
    google_sub   text UNIQUE,           -- Google's stable account id; null only for the local user
    name         text NOT NULL DEFAULT '',
    created_at   timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO app_user (id, google_sub, name) VALUES (1, NULL, 'local');
SELECT setval(pg_get_serial_sequence('app_user', 'id'), 1);

ALTER TABLE profile DROP CONSTRAINT IF EXISTS profile_id_check;
ALTER TABLE profile ALTER COLUMN id TYPE integer;
ALTER TABLE profile RENAME COLUMN id TO user_id;
ALTER TABLE profile ADD CONSTRAINT profile_user_fk FOREIGN KEY (user_id) REFERENCES app_user (id) ON DELETE CASCADE;

ALTER TABLE holding ADD COLUMN user_id integer NOT NULL DEFAULT 1 REFERENCES app_user (id) ON DELETE CASCADE;
ALTER TABLE holding ALTER COLUMN user_id DROP DEFAULT;
ALTER TABLE holding DROP CONSTRAINT holding_pkey;
ALTER TABLE holding ADD PRIMARY KEY (user_id, item_id);

-- A signed-in browser: the cookie holds a random token, only its SHA-256 is stored. Deleting the row signs it out.
CREATE TABLE user_session (
    id           serial PRIMARY KEY,
    token_hash   bytea NOT NULL UNIQUE,
    user_id      integer NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    label        text NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now()
);

-- Web Push subscriptions, one per browser that turned notifications on.
CREATE TABLE push_subscription (
    endpoint   text PRIMARY KEY,
    p256dh     text NOT NULL,
    auth       text NOT NULL,
    user_id    integer NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    session_id integer REFERENCES user_session (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- The Telegram chat (private or group) linked to a user; one chat per user, one user per chat.
CREATE TABLE telegram_chat (
    chat_id   bigint PRIMARY KEY,
    user_id   integer NOT NULL UNIQUE REFERENCES app_user (id) ON DELETE CASCADE,
    linked_at timestamptz NOT NULL DEFAULT now()
);

-- Server-generated secrets that must survive restarts (the VAPID key pair).
CREATE TABLE app_secret (
    key        text PRIMARY KEY,
    value      text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
