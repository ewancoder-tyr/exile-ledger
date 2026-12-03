-- Small key/value state for the Telegram bot (e.g. which one-off notices were already sent).
CREATE TABLE bot_state (
    key        text PRIMARY KEY,
    value      text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);
