-- A Telegram chat can serve several people. Each link is one Telegram account in one chat, bound to one site user:
-- commands act on the sender's own account, and a user's alerts go to every chat they linked.
CREATE TABLE telegram_link (
    chat_id    bigint  NOT NULL,
    tg_user_id bigint  NOT NULL,
    user_id    integer NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    tg_name    text,
    linked_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (chat_id, tg_user_id),
    UNIQUE (chat_id, user_id)
);
CREATE INDEX telegram_link_user ON telegram_link (user_id);

-- In a private chat the chat id is the user's Telegram id, so those links carry over; group links must be redone.
INSERT INTO telegram_link (chat_id, tg_user_id, user_id, linked_at)
SELECT chat_id, chat_id, user_id, linked_at FROM telegram_chat WHERE chat_id > 0;

DROP TABLE telegram_chat;
