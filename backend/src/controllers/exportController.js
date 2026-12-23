const fs = require('fs');
const path = require('path');
const {
  fetchExportDataset,
  previewAttendanceExport,
  transformRowsByReportType
} = require('../services/export/queryBuilder');
const {
  buildSingleSheetWorkbook,
  buildMultiSheetWorkbook,
  buildZipPerDepartment
} = require('../services/export/excelBuilder');
const { buildCsvStream } = require('../services/export/csvBuilder');
const { getExportI18n } = require('../services/export/exportI18n');
const {
  createJob,
  getJob,
  updateJob,
  getJobFilePath
} = require('../services/export/jobManager');
const presetService = require('../services/export/presetService');
const { recordAuditLog } = require('./auditLogController');

/**
 * Helper to generate file name based on options, reportType, and period
 */
const generateFileName = ({ reportType, period, grouping, format, scope, uniqueDepartments, lang = 'id' }) => {
  const { meta } = getExportI18n(lang);
  const ext = grouping === 'ZIP_PER_DEPARTMENT' ? 'zip' : (format === 'csv' ? 'csv' : 'xlsx');

  let deptLabel = meta.allDeptsFile;
  if (scope.dept && typeof scope.dept === 'string') {
    deptLabel = scope.dept.replace(/[^a-zA-Z0-9_-]/g, '_');
  } else if (scope.departmentIds && Array.isArray(scope.departmentIds) && scope.departmentIds.length === 1 && uniqueDepartments.length === 1) {
    deptLabel = uniqueDepartments[0].replace(/[^a-zA-Z0-9_-]/g, '_');
  } else if (uniqueDepartments.length === 1) {
    deptLabel = uniqueDepartments[0].replace(/[^a-zA-Z0-9_-]/g, '_');
  }

  const cleanPeriod = `${period.startDate}_${period.endDate}`;
  const reportLabel = reportType.replace(/_/g, '-').toLowerCase();

  return `${meta.filePrefix}_${reportLabel}_${deptLabel}_${cleanPeriod}.${ext}`;
};

/**
 * POST /api/export/preview
 * Fast calculation of row and employee counts without file generation
 */
const preview = async (req, res) => {
  try {
    const { scope = {}, period = {}, reportType = 'DAILY_DETAIL', options = {} } = req.body;
    const result = await previewAttendanceExport({ scope, period, reportType, options, user: req.user });

    return res.json({
      success: true,
      data: result
    });
  } catch (err) {
    console.error('Export preview error:', err);
    const status = err.statusCode || 500;
    return res.status(status).json({
      success: false,
      message: err.message || 'Gagal menghitung pratinjau export.'
    });
  }
};

/**
 * POST /api/export/attendance
 * Main export endpoint (Direct streaming or Background Job)
 */
const exportAttendance = async (req, res) => {
  try {
    const {
      reportType = 'DAILY_DETAIL',
      period = {},
      scope = {},
      grouping = 'SINGLE_SHEET',
      columns: rawColumns,
      format = 'xlsx',
      lang: bodyLang,
      options: rawOptions = {}
    } = req.body;
    const lang = bodyLang || rawOptions.lang || 'id';
    const options = { ...rawOptions, lang };

    // Pilih kolom yang sesuai jenis laporan agar Summary tidak mencetak kolom kosong!
    const SUMMARY_EMP_COLS = ['nik', 'name', 'department', 'section', 'position', 'totalHadir', 'totalTelat', 'totalTidakLengkap', 'totalAlpa', 'totalSakit', 'totalIzin', 'totalCuti', 'totalDinas', 'totalMenitTelat', 'totalOvertimeHours', 'rate'];
    const SUMMARY_DEPT_COLS = ['department', 'totalEmployees', 'totalHadir', 'totalTelat', 'totalTidakLengkap', 'totalAlpa', 'totalSakit', 'totalIzin', 'totalCuti', 'totalDinas', 'totalMenitTelat', 'totalOvertimeHours', 'rate'];
    const DEFAULT_DAILY_COLS = ['nik', 'name', 'department', 'shift', 'date', 'checkIn', 'checkOut', 'lateMinutes', 'statusCategory', 'notes'];

    let columns = Array.isArray(rawColumns) && rawColumns.length > 0 ? rawColumns : DEFAULT_DAILY_COLS;
    if (reportType === 'EMPLOYEE_SUMMARY') {
      const hasSummaryKey = columns.some(c => c.startsWith('total') || c === 'rate');
      if (!hasSummaryKey) columns = SUMMARY_EMP_COLS;
    } else if (reportType === 'DEPARTMENT_SUMMARY') {
      const hasDeptKey = columns.some(c => c === 'totalEmployees' || c === 'totalHadir' || c === 'rate');
      if (!hasDeptKey) columns = SUMMARY_DEPT_COLS;
    }

    // Fetch and filter raw dataset
    const dataset = await fetchExportDataset({ scope, period, user: req.user, options });
    const transformedRows = transformRowsByReportType(reportType, dataset);

    // Empty dataset handling (TC-30)
    if (!transformedRows || transformedRows.length === 0) {
      return res.status(422).json({
        success: false,
        message: 'Tidak ada data pada cakupan ini. Ubah filter atau periode.'
      });
    }

    const fileName = generateFileName({
      reportType,
      period: dataset.period,
      grouping,
      format,
      scope,
      uniqueDepartments: dataset.uniqueDepartments,
      lang
    });

    const isLarge = transformedRows.length > 5000;

    // Async Background Job for > 5,000 rows (TC-24)
    if (isLarge) {
      const mimeType = grouping === 'ZIP_PER_DEPARTMENT'
        ? 'application/zip'
        : (format === 'csv' ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

      const job = createJob(req.user?.id, { fileName, mimeType, rowCount: transformedRows.length });

      // Run background task
      setImmediate(async () => {
        try {
          updateJob(job.jobId, { status: 'RUNNING', progress: 10 });
          const filePath = getJobFilePath(job.jobId, grouping === 'ZIP_PER_DEPARTMENT' ? 'zip' : format);

          if (format === 'csv') {
            const csvContent = buildCsvStream(transformedRows, columns, dataset.period, lang);
            fs.writeFileSync(filePath, csvContent, 'utf8');
          } else if (grouping === 'ZIP_PER_DEPARTMENT') {
            const zipStream = await buildZipPerDepartment({
              rows: transformedRows,
              columns,
              period: dataset.period,
              reportType,
              user: req.user,
              metadata: { ...scope, reportType },
              options
            });
            const out = fs.createWriteStream(filePath);
            await new Promise((resolve, reject) => {
              zipStream.pipe(out);
              out.on('finish', resolve);
              out.on('error', reject);
            });
          } else {
            const wb = grouping === 'SHEET_PER_DEPARTMENT'
              ? await buildMultiSheetWorkbook({
                  rows: transformedRows,
                  columns,
                  period: dataset.period,
                  employeeCount: dataset.employees.length,
                  reportType,
                  user: req.user,
                  metadata: { ...scope, reportType },
                  options
                })
              : await buildSingleSheetWorkbook({
                  rows: transformedRows,
                  columns,
                  period: dataset.period,
                  employeeCount: dataset.employees.length,
                  reportType,
                  user: req.user,
                  metadata: { ...scope, reportType },
                  options
                });

            await wb.xlsx.writeFile(filePath);
          }

          updateJob(job.jobId, {
            status: 'DONE',
            progress: 100,
            filePath
          });

          // Record audit log
          await recordAuditLog({
            userId: req.user?.id,
            username: req.user?.username || 'admin',
            role: req.user?.role || 'ADMIN',
            action: 'EXPORT',
            entity: 'Attendance',
            details: {
              jobId: job.jobId,
              reportType,
              rowCount: transformedRows.length,
              fileName,
              format,
              grouping
            },
            ipAddress: req.ip
          });
        } catch (jobErr) {
          console.error('Background export job error:', jobErr);
          updateJob(job.jobId, { status: 'FAILED', error: jobErr.message });
        }
      });

      return res.status(202).json({
        success: true,
        jobId: job.jobId,
        status: 'PENDING',
        message: `Laporan ini besar (${transformedRows.length.toLocaleString()} baris) dan akan diproses di latar belakang.`
      });
    }

    // Direct synchronous download for <= 5,000 rows
    await recordAuditLog({
      userId: req.user?.id,
      username: req.user?.username || 'admin',
      role: req.user?.role || 'ADMIN',
      action: 'EXPORT',
      entity: 'Attendance',
      details: {
        reportType,
        rowCount: transformedRows.length,
        fileName,
        format,
        grouping
      },
      ipAddress: req.ip
    });

    if (format === 'csv') {
      const csvContent = buildCsvStream(transformedRows, columns, dataset.period, lang);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      return res.send(csvContent);
    }

    if (grouping === 'ZIP_PER_DEPARTMENT') {
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      const zipStream = await buildZipPerDepartment({
        rows: transformedRows,
        columns,
        period: dataset.period,
        reportType,
        user: req.user,
        metadata: { ...scope, reportType },
        options
      });
      return zipStream.pipe(res);
    }

    // Single sheet or Multi-sheet Excel
    const wb = grouping === 'SHEET_PER_DEPARTMENT'
      ? await buildMultiSheetWorkbook({
          rows: transformedRows,
          columns,
          period: dataset.period,
          employeeCount: dataset.employees.length,
          reportType,
          user: req.user,
          metadata: { ...scope, reportType },
          options
        })
      : await buildSingleSheetWorkbook({
          rows: transformedRows,
          columns,
          period: dataset.period,
          employeeCount: dataset.employees.length,
          reportType,
          user: req.user,
          metadata: { ...scope, reportType },
          options
        });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);

    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('Export attendance error:', err);
    const status = err.statusCode || 500;
    return res.status(status).json({
      success: false,
      message: err.message || 'Gagal membuat file export.'
    });
  }
};

/**
 * GET /api/export/jobs/:jobId
 * Check status of background export job
 */
const getJobStatus = async (req, res) => {
  const { jobId } = req.params;
  const job = getJob(jobId);

  if (!job) {
    return res.status(404).json({
      success: false,
      message: 'Job export tidak ditemukan atau sudah kadaluarsa.'
    });
  }

  return res.json({
    success: true,
    data: {
      jobId: job.jobId,
      status: job.status,
      progress: job.progress,
      fileName: job.fileName,
      error: job.error,
      createdAt: job.createdAt
    }
  });
};

/**
 * GET /api/export/jobs/:jobId/download
 * Download finished background export file
 */
const downloadJob = async (req, res) => {
  const { jobId } = req.params;
  const job = getJob(jobId);

  if (!job) {
    return res.status(404).json({
      success: false,
      message: 'Job export tidak ditemukan atau sudah kadaluarsa.'
    });
  }

  if (job.status !== 'DONE' || !job.filePath || !fs.existsSync(job.filePath)) {
    return res.status(400).json({
      success: false,
      message: 'File export belum selesai diproses atau gagal dibuat.'
    });
  }

  res.setHeader('Content-Type', job.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${job.fileName}"`);

  const fileStream = fs.createReadStream(job.filePath);
  fileStream.pipe(res);
};

/**
 * GET /api/export/presets
 */
const getPresets = async (req, res) => {
  try {
    const list = await presetService.getPresets(req.user?.id);
    return res.json({ success: true, data: list });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * POST /api/export/presets
 */
const savePreset = async (req, res) => {
  try {
    const newPreset = await presetService.savePreset(req.user?.id, req.body);
    return res.json({ success: true, data: newPreset });
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({ success: false, message: err.message });
  }
};

/**
 * DELETE /api/export/presets/:id
 */
const deletePreset = async (req, res) => {
  try {
    const { id } = req.params;
    await presetService.deletePreset(req.user?.id, id);
    return res.json({ success: true, message: 'Preset berhasil dihapus.' });
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({ success: false, message: err.message });
  }
};

module.exports = {
  preview,
  exportAttendance,
  getJobStatus,
  downloadJob,
  getPresets,
  savePreset,
  deletePreset
};
