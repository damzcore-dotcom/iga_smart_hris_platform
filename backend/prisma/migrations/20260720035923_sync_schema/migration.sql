-- CreateEnum
CREATE TYPE "PayrollStatus" AS ENUM ('DRAFT', 'AWAITING_APPROVAL', 'APPROVED', 'COMPLETED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ClaimCategory" AS ENUM ('MEDICAL', 'TRAVEL', 'MEAL', 'OPERATIONAL', 'OTHER');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AttStatus" ADD VALUE 'MANGKIR';
ALTER TYPE "AttStatus" ADD VALUE 'SAKIT';
ALTER TYPE "AttStatus" ADD VALUE 'IZIN';
ALTER TYPE "AttStatus" ADD VALUE 'CUTI';
ALTER TYPE "AttStatus" ADD VALUE 'HOLIDAY';
ALTER TYPE "AttStatus" ADD VALUE 'HALF_DAY';
ALTER TYPE "AttStatus" ADD VALUE 'EARLY_DEPARTURE';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "Role" ADD VALUE 'SUPER_ADMIN';
ALTER TYPE "Role" ADD VALUE 'ACCOUNTING';
ALTER TYPE "Role" ADD VALUE 'DIREKTUR';
ALTER TYPE "Role" ADD VALUE 'MANAGER';

-- AlterTable
ALTER TABLE "Attendance" ADD COLUMN     "checkinCameraId" TEXT,
ADD COLUMN     "checkinPhotoUrl" TEXT,
ADD COLUMN     "checkinSimilarity" DOUBLE PRECISION,
ADD COLUMN     "checkoutCameraId" TEXT,
ADD COLUMN     "checkoutPhotoUrl" TEXT,
ADD COLUMN     "checkoutSimilarity" DOUBLE PRECISION,
ADD COLUMN     "overtimeAttachment" TEXT,
ADD COLUMN     "overtimeHours" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "photoUrl" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'manual',
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "address" TEXT,
ADD COLUMN     "bankAccountNumber" TEXT,
ADD COLUMN     "bankName" TEXT,
ADD COLUMN     "birthDate" TIMESTAMP(3),
ADD COLUMN     "birthPlace" TEXT,
ADD COLUMN     "bpjsKesehatan" TEXT,
ADD COLUMN     "bpjsKesehatanFaskes" TEXT,
ADD COLUMN     "bpjsTk" TEXT,
ADD COLUMN     "cardNo" TEXT,
ADD COLUMN     "contractDuration" TEXT,
ADD COLUMN     "contractEnd" TIMESTAMP(3),
ADD COLUMN     "division" TEXT,
ADD COLUMN     "education" TEXT,
ADD COLUMN     "emergencyContact" TEXT,
ADD COLUMN     "employmentStatus" TEXT,
ADD COLUMN     "faceDescriptor" JSONB,
ADD COLUMN     "faceEmbeddingV2" JSONB,
ADD COLUMN     "faceEnrolledAt" TIMESTAMP(3),
ADD COLUMN     "faceId" TEXT,
ADD COLUMN     "facePhoto" TEXT,
ADD COLUMN     "faceSamples" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "fatherName" TEXT,
ADD COLUMN     "fingerPrintId" TEXT,
ADD COLUMN     "gender" TEXT,
ADD COLUMN     "grade" TEXT,
ADD COLUMN     "idNumber" TEXT,
ADD COLUMN     "joinDate" TIMESTAMP(3),
ADD COLUMN     "kkNumber" TEXT,
ADD COLUMN     "leaveQuota" INTEGER NOT NULL DEFAULT 12,
ADD COLUMN     "locationId" TEXT,
ADD COLUMN     "major" TEXT,
ADD COLUMN     "maritalStatus" TEXT,
ADD COLUMN     "motherName" TEXT,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "npwp" TEXT,
ADD COLUMN     "numberOfChildren" INTEGER,
ADD COLUMN     "profilePhoto" TEXT,
ADD COLUMN     "ptkpStatus" TEXT,
ADD COLUMN     "religion" TEXT,
ADD COLUMN     "remainingLeave" INTEGER NOT NULL DEFAULT 12,
ADD COLUMN     "salaryCategory" TEXT DEFAULT 'UMK/UMR',
ADD COLUMN     "section" TEXT,
ADD COLUMN     "spouseName" TEXT,
ADD COLUMN     "terminationDate" TIMESTAMP(3),
ADD COLUMN     "terminationReason" TEXT,
ADD COLUMN     "verifyCode" TEXT,
ALTER COLUMN "email" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Shift" ADD COLUMN     "saturdayEndTime" TEXT DEFAULT '13:00',
ADD COLUMN     "saturdayType" TEXT NOT NULL DEFAULT 'HALF_DAY';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "ManagerAccess" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "managedDeptId" INTEGER,
    "manageAllDepts" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ManagerAccess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuPermission" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "menuKey" TEXT NOT NULL,
    "canRead" BOOLEAN NOT NULL DEFAULT true,
    "canCreate" BOOLEAN NOT NULL DEFAULT false,
    "canUpdate" BOOLEAN NOT NULL DEFAULT false,
    "canDelete" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "MenuPermission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeDocument" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "expiryDate" TIMESTAMP(3),
    "physicalLocator" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeShiftOverride" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "shiftId" INTEGER NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeShiftOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveRequest" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "type" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ReqStatus" NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "medicalAttachment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Announcement" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'General',
    "author" TEXT NOT NULL DEFAULT 'HR Admin',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Announcement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MassLeave" (
    "id" SERIAL NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "type" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MassLeave_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Device" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "ipAddress" TEXT NOT NULL,
    "port" INTEGER NOT NULL DEFAULT 4370,
    "locationId" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'OFFLINE',
    "lastSync" TIMESTAMP(3),
    "autoSyncEnabled" BOOLEAN NOT NULL DEFAULT false,
    "autoSyncTime" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FingerTemplate" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "fingerId" INTEGER NOT NULL,
    "templateData" BYTEA NOT NULL,
    "templateSize" INTEGER NOT NULL DEFAULT 0,
    "quality" INTEGER,
    "enrolledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enrolledFrom" INTEGER,

    CONSTRAINT "FingerTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceUser" (
    "id" SERIAL NOT NULL,
    "deviceId" INTEGER NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "uid" INTEGER NOT NULL,
    "acNo" TEXT NOT NULL,
    "fpCount" INTEGER NOT NULL DEFAULT 0,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeviceUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "username" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" INTEGER,
    "details" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollConfig" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "description" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalaryComponent" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "isFixed" BOOLEAN NOT NULL DEFAULT true,
    "defaultValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "calculationType" TEXT NOT NULL DEFAULT 'FIXED_MONTHLY',
    "isTaxable" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalaryComponent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PositionAllowance" (
    "id" SERIAL NOT NULL,
    "position" TEXT NOT NULL,
    "salaryComponentId" INTEGER NOT NULL,
    "nominal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PositionAllowance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OvertimeRule" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "dayType" TEXT NOT NULL,
    "hourFrom" DOUBLE PRECISION NOT NULL,
    "hourTo" DOUBLE PRECISION NOT NULL,
    "multiplier" DOUBLE PRECISION NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OvertimeRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeSalary" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "employmentType" TEXT NOT NULL DEFAULT 'TETAP',
    "salaryType" TEXT NOT NULL DEFAULT 'MONTHLY',
    "baseSalary" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "components" JSONB,
    "contractNumber" TEXT,
    "contractStart" DATE,
    "contractEnd" DATE,
    "contractDuration" TEXT,
    "contractRenewalCount" INTEGER NOT NULL DEFAULT 0,
    "dailyRate" DOUBLE PRECISION,
    "minWorkingDays" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeSalary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payroll" (
    "id" SERIAL NOT NULL,
    "period" TEXT NOT NULL,
    "periodName" TEXT NOT NULL,
    "status" "PayrollStatus" NOT NULL DEFAULT 'DRAFT',
    "totalEmployees" INTEGER NOT NULL DEFAULT 0,
    "totalGross" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalDeductions" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalNet" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalOvertime" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "generatedBy" TEXT,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectedBy" TEXT,
    "rejectionNote" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payroll_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollDetail" (
    "id" SERIAL NOT NULL,
    "payrollId" INTEGER NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "employeeName" TEXT NOT NULL,
    "employeeCode" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "employmentType" TEXT NOT NULL,
    "salaryType" TEXT NOT NULL,
    "workingDays" INTEGER NOT NULL DEFAULT 0,
    "daysPresent" INTEGER NOT NULL DEFAULT 0,
    "daysAbsent" INTEGER NOT NULL DEFAULT 0,
    "daysLate" INTEGER NOT NULL DEFAULT 0,
    "totalLateMinutes" INTEGER NOT NULL DEFAULT 0,
    "baseSalary" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "proRatedSalary" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "allowances" JSONB,
    "deductions" JSONB,
    "attendancePenalty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "overtimeHours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "overtimePay" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "grossPay" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalDeduction" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "netPay" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollDetail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BhlPayroll" (
    "id" SERIAL NOT NULL,
    "period" TEXT NOT NULL,
    "periodName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "totalEmployees" INTEGER NOT NULL DEFAULT 0,
    "totalWage" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalDays" INTEGER NOT NULL DEFAULT 0,
    "generatedBy" TEXT,
    "finalizedBy" TEXT,
    "finalizedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BhlPayroll_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BhlPayrollDetail" (
    "id" SERIAL NOT NULL,
    "bhlPayrollId" INTEGER NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "employeeName" TEXT NOT NULL,
    "employeeCode" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "dailyRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "workingDays" INTEGER NOT NULL DEFAULT 0,
    "halfDays" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "sickDays" INTEGER NOT NULL DEFAULT 0,
    "leaveDays" INTEGER NOT NULL DEFAULT 0,
    "absentDays" INTEGER NOT NULL DEFAULT 0,
    "effectiveDays" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalWage" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BhlPayrollDetail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyCalendar" (
    "id" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "type" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyCalendar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Camera" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "location" TEXT,
    "ipAddress" TEXT,
    "rtspUrl" TEXT,
    "direction" TEXT NOT NULL DEFAULT 'BOTH',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "detectUnknown" BOOLEAN NOT NULL DEFAULT true,
    "captureInStart" TEXT DEFAULT '06:00',
    "captureInEnd" TEXT DEFAULT '10:00',
    "captureOutStart" TEXT DEFAULT '15:00',
    "captureOutEnd" TEXT DEFAULT '21:00',
    "lastSeen" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Camera_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FaceEvent" (
    "id" SERIAL NOT NULL,
    "cameraId" TEXT NOT NULL,
    "employeeId" INTEGER,
    "eventTime" TIMESTAMP(3) NOT NULL,
    "similarity" DOUBLE PRECISION,
    "livenessScore" DOUBLE PRECISION,
    "isUnknown" BOOLEAN NOT NULL DEFAULT false,
    "isSpoof" BOOLEAN NOT NULL DEFAULT false,
    "photoUrl" TEXT,
    "processed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FaceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UnknownFaceAlert" (
    "id" SERIAL NOT NULL,
    "cameraId" TEXT NOT NULL,
    "eventTime" TIMESTAMP(3) NOT NULL,
    "photoUrl" TEXT,
    "similarity" DOUBLE PRECISION,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "resolvedBy" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UnknownFaceAlert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatLog" (
    "id" SERIAL NOT NULL,
    "username" TEXT NOT NULL,
    "userRole" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "detectedIntent" TEXT,
    "confidenceScore" DOUBLE PRECISION,
    "response" TEXT,
    "feedback" TEXT,
    "feedbackNote" TEXT,
    "responseTimeMs" INTEGER,
    "mode" TEXT NOT NULL DEFAULT 'local',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NlpKeywordConfig" (
    "id" SERIAL NOT NULL,
    "intent" TEXT NOT NULL,
    "keyword" TEXT NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NlpKeywordConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReimbursementClaim" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "category" "ClaimCategory" NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "receiptUrl" TEXT NOT NULL,
    "status" "ReqStatus" NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "payrollId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReimbursementClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProfileUpdateRequest" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "fieldName" TEXT NOT NULL,
    "oldValue" TEXT,
    "newValue" TEXT NOT NULL,
    "documentUrl" TEXT,
    "status" "ReqStatus" NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProfileUpdateRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeKPI" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "period" TEXT NOT NULL,
    "targetKPI" JSONB NOT NULL,
    "finalScore" DOUBLE PRECISION,
    "reviewNote" TEXT,
    "evaluatedBy" TEXT NOT NULL,
    "status" "ReqStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeKPI_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushToken" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "token" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PushToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Paklaring" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "certificateNumber" TEXT NOT NULL,
    "issuedDate" TIMESTAMP(3) NOT NULL,
    "issuedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Paklaring_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Translation" (
    "id" SERIAL NOT NULL,
    "lang" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Translation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContractHistory" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "action" TEXT NOT NULL DEFAULT 'RENEW',
    "contractNumber" TEXT,
    "duration" TEXT,
    "startDate" TIMESTAMP(3),
    "previousEndDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "notes" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContractHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WarningLetter" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "spNumber" TEXT NOT NULL,
    "spLevel" TEXT NOT NULL,
    "issuedDate" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "description" TEXT,
    "issuedBy" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "documentPath" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WarningLetter_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ManagerAccess_userId_key" ON "ManagerAccess"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "MenuPermission_userId_menuKey_key" ON "MenuPermission"("userId", "menuKey");

-- CreateIndex
CREATE INDEX "EmployeeDocument_employeeId_idx" ON "EmployeeDocument"("employeeId");

-- CreateIndex
CREATE INDEX "EmployeeShiftOverride_employeeId_startDate_endDate_idx" ON "EmployeeShiftOverride"("employeeId", "startDate", "endDate");

-- CreateIndex
CREATE INDEX "LeaveRequest_employeeId_idx" ON "LeaveRequest"("employeeId");

-- CreateIndex
CREATE INDEX "LeaveRequest_status_idx" ON "LeaveRequest"("status");

-- CreateIndex
CREATE INDEX "FingerTemplate_employeeId_idx" ON "FingerTemplate"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "FingerTemplate_employeeId_fingerId_key" ON "FingerTemplate"("employeeId", "fingerId");

-- CreateIndex
CREATE INDEX "DeviceUser_deviceId_idx" ON "DeviceUser"("deviceId");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceUser_deviceId_employeeId_key" ON "DeviceUser"("deviceId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceUser_deviceId_uid_key" ON "DeviceUser"("deviceId", "uid");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollConfig_key_key" ON "PayrollConfig"("key");

-- CreateIndex
CREATE UNIQUE INDEX "SalaryComponent_name_key" ON "SalaryComponent"("name");

-- CreateIndex
CREATE UNIQUE INDEX "PositionAllowance_position_salaryComponentId_key" ON "PositionAllowance"("position", "salaryComponentId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeSalary_employeeId_key" ON "EmployeeSalary"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "Payroll_period_key" ON "Payroll"("period");

-- CreateIndex
CREATE UNIQUE INDEX "BhlPayroll_period_key" ON "BhlPayroll"("period");

-- CreateIndex
CREATE INDEX "BhlPayrollDetail_bhlPayrollId_idx" ON "BhlPayrollDetail"("bhlPayrollId");

-- CreateIndex
CREATE INDEX "BhlPayrollDetail_employeeId_idx" ON "BhlPayrollDetail"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyCalendar_date_key" ON "CompanyCalendar"("date");

-- CreateIndex
CREATE INDEX "FaceEvent_eventTime_idx" ON "FaceEvent"("eventTime");

-- CreateIndex
CREATE INDEX "FaceEvent_employeeId_idx" ON "FaceEvent"("employeeId");

-- CreateIndex
CREATE INDEX "FaceEvent_isUnknown_idx" ON "FaceEvent"("isUnknown");

-- CreateIndex
CREATE INDEX "ChatLog_username_idx" ON "ChatLog"("username");

-- CreateIndex
CREATE INDEX "ChatLog_detectedIntent_idx" ON "ChatLog"("detectedIntent");

-- CreateIndex
CREATE INDEX "ChatLog_createdAt_idx" ON "ChatLog"("createdAt");

-- CreateIndex
CREATE INDEX "NlpKeywordConfig_intent_idx" ON "NlpKeywordConfig"("intent");

-- CreateIndex
CREATE UNIQUE INDEX "NlpKeywordConfig_intent_keyword_key" ON "NlpKeywordConfig"("intent", "keyword");

-- CreateIndex
CREATE INDEX "ReimbursementClaim_employeeId_idx" ON "ReimbursementClaim"("employeeId");

-- CreateIndex
CREATE INDEX "ReimbursementClaim_payrollId_idx" ON "ReimbursementClaim"("payrollId");

-- CreateIndex
CREATE INDEX "ReimbursementClaim_status_idx" ON "ReimbursementClaim"("status");

-- CreateIndex
CREATE INDEX "ProfileUpdateRequest_employeeId_idx" ON "ProfileUpdateRequest"("employeeId");

-- CreateIndex
CREATE INDEX "ProfileUpdateRequest_status_idx" ON "ProfileUpdateRequest"("status");

-- CreateIndex
CREATE INDEX "EmployeeKPI_employeeId_idx" ON "EmployeeKPI"("employeeId");

-- CreateIndex
CREATE INDEX "EmployeeKPI_status_idx" ON "EmployeeKPI"("status");

-- CreateIndex
CREATE INDEX "EmployeeKPI_period_idx" ON "EmployeeKPI"("period");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeKPI_employeeId_period_key" ON "EmployeeKPI"("employeeId", "period");

-- CreateIndex
CREATE INDEX "PushToken_employeeId_idx" ON "PushToken"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "Paklaring_employeeId_key" ON "Paklaring"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "Paklaring_certificateNumber_key" ON "Paklaring"("certificateNumber");

-- CreateIndex
CREATE INDEX "Paklaring_employeeId_idx" ON "Paklaring"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "Translation_lang_key_key" ON "Translation"("lang", "key");

-- CreateIndex
CREATE INDEX "ContractHistory_employeeId_idx" ON "ContractHistory"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "WarningLetter_spNumber_key" ON "WarningLetter"("spNumber");

-- CreateIndex
CREATE INDEX "WarningLetter_employeeId_idx" ON "WarningLetter"("employeeId");

-- CreateIndex
CREATE INDEX "Attendance_date_idx" ON "Attendance"("date");

-- CreateIndex
CREATE INDEX "Attendance_status_idx" ON "Attendance"("status");

-- CreateIndex
CREATE INDEX "Attendance_date_status_idx" ON "Attendance"("date", "status");

-- CreateIndex
CREATE INDEX "CorrectionRequest_employeeId_idx" ON "CorrectionRequest"("employeeId");

-- CreateIndex
CREATE INDEX "CorrectionRequest_status_idx" ON "CorrectionRequest"("status");

-- CreateIndex
CREATE INDEX "Employee_departmentId_idx" ON "Employee"("departmentId");

-- CreateIndex
CREATE INDEX "Employee_status_idx" ON "Employee"("status");

-- CreateIndex
CREATE INDEX "Employee_employmentStatus_idx" ON "Employee"("employmentStatus");

-- CreateIndex
CREATE INDEX "Employee_status_departmentId_idx" ON "Employee"("status", "departmentId");

-- CreateIndex
CREATE INDEX "Employee_locationId_idx" ON "Employee"("locationId");

-- AddForeignKey
ALTER TABLE "ManagerAccess" ADD CONSTRAINT "ManagerAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuPermission" ADD CONSTRAINT "MenuPermission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeDocument" ADD CONSTRAINT "EmployeeDocument_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeShiftOverride" ADD CONSTRAINT "EmployeeShiftOverride_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeShiftOverride" ADD CONSTRAINT "EmployeeShiftOverride_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FingerTemplate" ADD CONSTRAINT "FingerTemplate_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceUser" ADD CONSTRAINT "DeviceUser_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceUser" ADD CONSTRAINT "DeviceUser_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionAllowance" ADD CONSTRAINT "PositionAllowance_salaryComponentId_fkey" FOREIGN KEY ("salaryComponentId") REFERENCES "SalaryComponent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeSalary" ADD CONSTRAINT "EmployeeSalary_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollDetail" ADD CONSTRAINT "PayrollDetail_payrollId_fkey" FOREIGN KEY ("payrollId") REFERENCES "Payroll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollDetail" ADD CONSTRAINT "PayrollDetail_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BhlPayrollDetail" ADD CONSTRAINT "BhlPayrollDetail_bhlPayrollId_fkey" FOREIGN KEY ("bhlPayrollId") REFERENCES "BhlPayroll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BhlPayrollDetail" ADD CONSTRAINT "BhlPayrollDetail_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceEvent" ADD CONSTRAINT "FaceEvent_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "Camera"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnknownFaceAlert" ADD CONSTRAINT "UnknownFaceAlert_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "Camera"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReimbursementClaim" ADD CONSTRAINT "ReimbursementClaim_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReimbursementClaim" ADD CONSTRAINT "ReimbursementClaim_payrollId_fkey" FOREIGN KEY ("payrollId") REFERENCES "Payroll"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfileUpdateRequest" ADD CONSTRAINT "ProfileUpdateRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeKPI" ADD CONSTRAINT "EmployeeKPI_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushToken" ADD CONSTRAINT "PushToken_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Paklaring" ADD CONSTRAINT "Paklaring_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContractHistory" ADD CONSTRAINT "ContractHistory_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WarningLetter" ADD CONSTRAINT "WarningLetter_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
