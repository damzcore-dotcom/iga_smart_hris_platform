const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Directory for temporary export files
const EXPORT_DIR = path.join(__dirname, '../../../temp_exports');
if (!fs.existsSync(EXPORT_DIR)) {
  try {
    fs.mkdirSync(EXPORT_DIR, { recursive: true });
  } catch (err) {
    console.error('Failed to create export directory:', err.message);
  }
}

// In-memory job store
const jobs = new Map();

/**
 * Clean up files and jobs older than 24 hours (Fase 4.5)
 */
const cleanupExpiredJobs = () => {
  const now = Date.now();
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  for (const [jobId, job] of jobs.entries()) {
    if (now - job.createdAt > ONE_DAY_MS) {
      if (job.filePath && fs.existsSync(job.filePath)) {
        try {
          fs.unlinkSync(job.filePath);
        } catch (e) {
          console.error(`Error deleting expired export file ${job.filePath}:`, e.message);
        }
      }
      jobs.delete(jobId);
    }
  }
};

// Run cleanup every 1 hour
setInterval(cleanupExpiredJobs, 60 * 60 * 1000).unref();

/**
 * Create a new background export job
 */
const createJob = (userId, meta = {}) => {
  const jobId = `job_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const job = {
    jobId,
    userId,
    status: 'PENDING',
    progress: 0,
    fileName: meta.fileName || 'export.xlsx',
    filePath: null,
    mimeType: meta.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    createdAt: Date.now(),
    error: null,
    meta
  };
  jobs.set(jobId, job);
  return job;
};

/**
 * Get job by ID
 */
const getJob = (jobId) => {
  return jobs.get(jobId) || null;
};

/**
 * Update job state
 */
const updateJob = (jobId, updates = {}) => {
  const job = jobs.get(jobId);
  if (!job) return null;
  Object.assign(job, updates);
  return job;
};

/**
 * Get the full filesystem path for storing a file
 */
const getJobFilePath = (jobId, extension = 'xlsx') => {
  return path.join(EXPORT_DIR, `${jobId}.${extension}`);
};

module.exports = {
  createJob,
  getJob,
  updateJob,
  getJobFilePath,
  cleanupExpiredJobs,
  EXPORT_DIR
};
