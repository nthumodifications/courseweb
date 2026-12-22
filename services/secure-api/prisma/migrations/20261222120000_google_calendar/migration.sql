CREATE TABLE "GoogleCalendarConnection" (
    "userId" TEXT NOT NULL PRIMARY KEY REFERENCES "User"("userId") ON DELETE CASCADE ON UPDATE CASCADE,
    "encryptedToken" TEXT NOT NULL,
    "scopes" TEXT[] NOT NULL,
    "email" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'connected',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
