CREATE TABLE "nthumods-auth"."user_course_storage_state" (
    "userId" TEXT NOT NULL,
    "lastRev" BIGINT NOT NULL DEFAULT 0,
    "legacyImported" BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT "user_course_storage_state_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "user_course_storage_state_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "nthumods-auth"."User"("userId")
        ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "nthumods-auth"."user_course_storage_items" (
    "userId" TEXT NOT NULL,
    "semester" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "rev" BIGINT NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "modifiedAt" DOUBLE PRECISION NOT NULL,
    CONSTRAINT "user_course_storage_items_pkey"
        PRIMARY KEY ("userId", "semester", "courseId"),
    CONSTRAINT "user_course_storage_items_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "nthumods-auth"."User"("userId")
        ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "user_course_storage_items_userId_rev_idx"
    ON "nthumods-auth"."user_course_storage_items"("userId", "rev");
