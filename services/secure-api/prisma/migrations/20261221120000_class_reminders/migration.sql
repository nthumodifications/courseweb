ALTER TABLE "push_subscriptions"
    ADD COLUMN "classReminderMinutes" INTEGER CHECK ("classReminderMinutes" IN (5, 10, 15, 30)),
    ADD COLUMN "classEndReminder" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "reminderDate" TEXT,
    ADD COLUMN "reminderKeys" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

INSERT INTO "push_notifier_lease" ("id", "locked_until", "holder")
VALUES (2, CURRENT_TIMESTAMP, '')
ON CONFLICT ("id") DO NOTHING;
