-- Each user's language for messages written away from the browser (Telegram replies and alerts, push). The site
-- itself sends its language with every request; it stores the pick here when the user switches.
ALTER TABLE app_user ADD COLUMN lang text NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'ru'));
