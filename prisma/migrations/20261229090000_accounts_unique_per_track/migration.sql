-- CreateIndex
CREATE UNIQUE INDEX "LapRecord_trackId_userId_key" ON "LapRecord"("trackId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Like_trackId_userId_key" ON "Like"("trackId", "userId");

