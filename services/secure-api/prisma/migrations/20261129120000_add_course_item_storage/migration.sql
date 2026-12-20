-- No foreign key to "User": like user_storage, these rows are keyed by the
-- auth user id and may exist for users backfilled from Firestore.
CREATE TABLE "user_course_storage_state" (
    "userId" TEXT NOT NULL,
    "lastRev" BIGINT NOT NULL DEFAULT 0,
    "legacyImported" BOOLEAN NOT NULL DEFAULT FALSE,

    CONSTRAINT "user_course_storage_state_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE "user_course_storage_items" (
    "userId" TEXT NOT NULL,
    "semester" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "rev" BIGINT NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "modifiedAt" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "user_course_storage_items_pkey" PRIMARY KEY ("userId", "semester", "courseId")
);

CREATE INDEX "user_course_storage_items_userId_rev_idx" ON "user_course_storage_items"("userId", "rev");
