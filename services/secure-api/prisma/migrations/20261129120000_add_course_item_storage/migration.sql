-- No foreign key to "User": like user_storage, these rows are keyed by the
-- auth user id and may exist for users backfilled from Firestore.
CREATE TABLE "user_storage_item_state" (
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "lastRev" BIGINT NOT NULL DEFAULT 0,
    "legacyImported" BOOLEAN NOT NULL DEFAULT FALSE,

    CONSTRAINT "user_storage_item_state_pkey" PRIMARY KEY ("userId", "key")
);

CREATE TABLE "user_storage_items" (
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "position" INTEGER,
    "rev" BIGINT NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "modifiedAt" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "user_storage_items_pkey" PRIMARY KEY ("userId", "key", "itemId")
);

CREATE INDEX "user_storage_items_userId_key_rev_idx" ON "user_storage_items"("userId", "key", "rev");
