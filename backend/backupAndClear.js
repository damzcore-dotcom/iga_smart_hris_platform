const { PrismaClient } = require('@prisma/client');
const fs = require('fs');
const path = require('path');
const backupService = require('./src/utils/backupService');

const prisma = new PrismaClient();

async function main() {
  console.log('Starting backup using backupService models list...');
  const data = {};
  
  // Use the complete, dependency-ordered model list from backupService
  const tables = backupService.models;

  for (const table of tables) {
    if (prisma[table]) {
      try {
        data[table] = await prisma[table].findMany();
        console.log(`[Backup] Read ${data[table].length} records from table: ${table}`);
      } catch (err) {
        console.warn(`[Backup Warning] Could not read from table ${table}:`, err.message);
      }
    }
  }

  const backupFile = `backup_${Date.now()}.json`;
  fs.writeFileSync(path.join(__dirname, backupFile), JSON.stringify(data, null, 2));
  console.log(`Backup saved to ${backupFile}`);

  console.log('Deleting transactional and employee data...');

  // Delete transactional data (ordered to respect foreign key constraints)
  const tablesToDelete = [
    'payrollDetail', 'bhlPayrollDetail', 'employeeSalary', 'payroll', 'bhlPayroll',
    'attendance', 'correctionRequest', 'leaveRequest', 'notification', 'auditLog',
    'announcement', 'massLeave', 'device', 'fingerTemplate', 'deviceUser',
    'employeeDocument', 'employeeShiftOverride', 'faceEvent', 'unknownFaceAlert',
    'chatLog', 'reimbursementClaim', 'profileUpdateRequest', 'employeeKPI',
    'pushToken', 'paklaring', 'warningLetter', 'contractHistory'
  ];

  for (const table of tablesToDelete) {
    if (prisma[table]) {
      try {
        await prisma[table].deleteMany();
        console.log(`[Clear] Deleted all records from table: ${table}`);
      } catch (err) {
        console.warn(`[Clear Warning] Could not clear table ${table}:`, err.message);
      }
    }
  }

  // Remove relationships from users to employees first
  if (prisma.user) {
    await prisma.user.updateMany({
      data: { employeeId: null }
    });
    console.log('[Clear] Unlinked users from employees.');
  }

  // Delete employees
  if (prisma.employee) {
    await prisma.employee.deleteMany();
    console.log('[Clear] Deleted all employees.');
  }

  // Delete structural configurations (location, shift, department, overtimeRule, positionAllowance)
  const configTables = ['location', 'shift', 'department', 'overtimeRule', 'positionAllowance'];
  for (const table of configTables) {
    if (prisma[table]) {
      try {
        await prisma[table].deleteMany();
        console.log(`[Clear] Deleted all records from table: ${table}`);
      } catch (err) {
        console.warn(`[Clear Warning] Could not clear table ${table}:`, err.message);
      }
    }
  }

  // Delete non-admin users (preserve ADMIN and SUPER_ADMIN users)
  if (prisma.user) {
    await prisma.user.deleteMany({
      where: {
        role: {
          notIn: ['ADMIN', 'SUPER_ADMIN']
        }
      }
    });
    console.log('[Clear] Deleted all non-admin users (kept ADMIN and SUPER_ADMIN).');
  }

  console.log('\n================================================================');
  console.log('Database cleared successfully.');
  console.log('Kept ADMIN and SUPER_ADMIN users, and system configs (Settings, SalaryComponent, etc).');
  console.log('================================================================');
}

main()
  .catch(e => {
    console.error('Error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
