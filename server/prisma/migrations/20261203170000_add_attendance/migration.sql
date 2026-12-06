CREATE TYPE "AttendanceStatus" AS ENUM ('present', 'late');

CREATE TYPE "AttendanceMethod" AS ENUM ('manual', 'qr');

CREATE TABLE "Attendance" (
    "id" VARCHAR(24) NOT NULL,
    "gymId" VARCHAR(24) NOT NULL,
    "memberId" VARCHAR(24) NOT NULL,
    "attendanceDate" DATE NOT NULL,
    "checkInAt" TIMESTAMPTZ(3) NOT NULL,
    "checkOutAt" TIMESTAMPTZ(3),
    "status" "AttendanceStatus" NOT NULL DEFAULT 'present',
    "method" "AttendanceMethod" NOT NULL DEFAULT 'manual',
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "markedBy" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Attendance_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Attendance_gymId_memberId_attendanceDate_key"
    ON "Attendance"("gymId", "memberId", "attendanceDate");
CREATE UNIQUE INDEX "Attendance_gymId_id_key"
    ON "Attendance"("gymId", "id");
CREATE INDEX "Attendance_gymId_attendanceDate_status_idx"
    ON "Attendance"("gymId", "attendanceDate", "status");
CREATE INDEX "Attendance_gymId_memberId_attendanceDate_idx"
    ON "Attendance"("gymId", "memberId", "attendanceDate");
CREATE INDEX "Attendance_gymId_status_attendanceDate_idx"
    ON "Attendance"("gymId", "status", "attendanceDate");
CREATE INDEX "Attendance_gymId_checkInAt_idx"
    ON "Attendance"("gymId", "checkInAt");

ALTER TABLE "Attendance"
    ADD CONSTRAINT "Attendance_gymId_fkey"
    FOREIGN KEY ("gymId") REFERENCES "Gym"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Attendance"
    ADD CONSTRAINT "Attendance_gymId_memberId_fkey"
    FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Attendance"
    ADD CONSTRAINT "Attendance_gymId_markedBy_fkey"
    FOREIGN KEY ("gymId", "markedBy") REFERENCES "User"("gymId", "id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
