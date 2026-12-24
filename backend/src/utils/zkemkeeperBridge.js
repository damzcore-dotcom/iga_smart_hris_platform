/**
 * Native Windows 32-bit zkemkeeper.ZKEM.1 COM Bridge
 *
 * Uses the EXACT SAME official Solution / ZKTeco SDK DLL (`C:\Windows\SysWOW64\zkemkeeper.dll`)
 * that Solution's `Att.exe` uses — via 32-bit Windows PowerShell (`SysWOW64\WindowsPowerShell`).
 *
 * Benefits:
 *  - 100% identical attendance log retrieval to Solution Attendance Management (Fiska / Att.exe).
 *  - Works seamlessly from 64-bit Node.js without native C++ addons or temp files (uses -EncodedCommand).
 *  - Gracefully returns unavailable on Linux / Docker / Windows machines without zkemkeeper.dll so
 *    deviceSync automatically uses pure-Node sequential TCP (`zkHelper.getAttendancesReliable`).
 */

const fs = require('fs');
const { spawn } = require('child_process');

const PS32_PATH = 'C:\\Windows\\SysWOW64\\WindowsPowerShell\\v1.0\\powershell.exe';
const ZKEM_DLL_PATH = 'C:\\Windows\\SysWOW64\\zkemkeeper.dll';

let cachedAvailability = null;

function isZkemkeeperInstalled() {
  if (process.platform !== 'win32') return false;
  if (cachedAvailability !== null) return cachedAvailability;
  cachedAvailability = fs.existsSync(PS32_PATH) && fs.existsSync(ZKEM_DLL_PATH);
  return cachedAvailability;
}

function encodePsUtf16Base64(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

/**
 * Run a 32-bit PowerShell script using -EncodedCommand and collect stdout/stderr safely.
 */
function runPs32(script, timeoutMs = 180000) {
  return new Promise((resolve, reject) => {
    const encoded = encodePsUtf16Base64(script);
    const child = spawn(
      PS32_PATH,
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true }
    );

    const outChunks = [];
    const errChunks = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { child.kill('SIGKILL'); } catch (_) {}
        reject(new Error(`zkemkeeper bridge timeout after ${Math.round(timeoutMs / 1000)}s`));
      }
    }, timeoutMs);

    child.stdout.on('data', (d) => outChunks.push(d));
    child.stderr.on('data', (d) => errChunks.push(d));

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });

    child.on('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({
          code,
          stdout: Buffer.concat(outChunks).toString('utf8'),
          stderr: Buffer.concat(errChunks).toString('utf8'),
        });
      }
    });
  });
}

/**
 * Fetch ALL attendance logs from a ZKTeco / Solution device using official zkemkeeper.ZKEM.1 COM SDK.
 * Mirrors Solution `Att.exe`:
 *   Connect_Net(ip, port) -> DisableDeviceWithTimeOut(1, 30) -> GetDeviceStatus(1, 6)
 *   -> ReadGeneralLogData(1) -> SSR_GetGeneralLogData loop (fallback GetGeneralLogData)
 *   -> EnableDevice(1, true) -> Disconnect()
 *
 * @param {string} ipAddress
 * @param {number} port
 * @param {object} opts
 * @returns {Promise<{ data: Array, deviceReportedCount: number|null, complete: boolean, protocol: string, err: null }>}
 */
async function fetchAttendancesViaZkemkeeper(ipAddress, port = 4370, opts = {}) {
  if (!isZkemkeeperInstalled()) {
    throw new Error('ZKEMKEEPER_NOT_INSTALLED');
  }

  // Sanitize IP & port strictly before embedding into script
  const safeIp = String(ipAddress || '').trim();
  if (!/^[a-zA-Z0-9._:-]+$/.test(safeIp)) {
    throw new Error(`Invalid device IP address: ${ipAddress}`);
  }
  const safePort = parseInt(port, 10) || 4370;
  const calibrate = opts.calibrate === true;
  const timeoutMs = opts.timeoutMs || 180000;

  const psScript = `
$ErrorActionPreference = 'Stop'
$ip = '${safeIp}'
$port = ${safePort}
$doCalibrate = $${calibrate ? 'true' : 'false'}

try {
  $zk = New-Object -ComObject zkemkeeper.ZKEM.1
} catch {
  Write-Output 'ERR:COM_NOT_REGISTERED'
  exit 2
}

$connected = $false
try {
  $connected = $zk.Connect_Net($ip, $port)
  if (-not $connected) {
    $errCode = 0
    $zk.GetLastError([ref]$errCode)
    Write-Output "ERR:CONNECT_FAILED:$errCode"
    exit 3
  }

  # Pause device writes briefly (auto-releases after 30s even if interrupted)
  $zk.DisableDeviceWithTimeOut(1, 30) | Out-Null

  if ($doCalibrate) {
    try { $zk.SetDeviceTime(1) | Out-Null } catch {}
  }

  $logCount = 0
  $hasCount = $zk.GetDeviceStatus(1, 6, [ref]$logCount)
  if ($hasCount) {
    Write-Output "META:COUNT=$logCount"
  }

  $readOk = $zk.ReadGeneralLogData(1)
  if (-not $readOk) {
    $errCode = 0
    $zk.GetLastError([ref]$errCode)
    # Error 0 or -1 on empty machine means 0 logs
    if ($hasCount -and $logCount -eq 0) {
      Write-Output 'META:DONE=0'
      exit 0
    }
    Write-Output "ERR:READ_FAILED:$errCode"
    exit 4
  }

  $sb = New-Object System.Text.StringBuilder
  $count = 0

  # Primary: SSR_GetGeneralLogData (modern Solution / ZKTeco 40-byte records with string PIN + seconds)
  $enroll = ''
  $verify = 0
  $inOut = 0
  $yr = 0; $mo = 0; $dy = 0; $hr = 0; $mn = 0; $sc = 0; $wc = 0
  while ($zk.SSR_GetGeneralLogData(1, [ref]$enroll, [ref]$verify, [ref]$inOut, [ref]$yr, [ref]$mo, [ref]$dy, [ref]$hr, [ref]$mn, [ref]$sc, [ref]$wc)) {
    [void]$sb.AppendFormat("REC:{0}\`t{1}\`t{2}\`t{3:D4}-{4:D2}-{5:D2} {6:D2}:{7:D2}:{8:D2}\`n", $enroll, $verify, $inOut, $yr, $mo, $dy, $hr, $mn, $sc)
    $count++
  }

  # Fallback: legacy GetGeneralLogData (for very old non-SSR firmware)
  if ($count -eq 0 -and (-not $hasCount -or $logCount -gt 0)) {
    $tMach = 0; $enrollInt = 0; $eMach = 0; $verify = 0; $inOut = 0
    $yr = 0; $mo = 0; $dy = 0; $hr = 0; $mn = 0
    while ($zk.GetGeneralLogData(1, [ref]$tMach, [ref]$enrollInt, [ref]$eMach, [ref]$verify, [ref]$inOut, [ref]$yr, [ref]$mo, [ref]$dy, [ref]$hr, [ref]$mn)) {
      [void]$sb.AppendFormat("REC:{0}\`t{1}\`t{2}\`t{3:D4}-{4:D2}-{5:D2} {6:D2}:{7:D2}:00\`n", $enrollInt, $verify, $inOut, $yr, $mo, $dy, $hr, $mn)
      $count++
    }
  }

  if ($sb.Length -gt 0) {
    [Console]::Out.Write($sb.ToString())
  }
  Write-Output "META:DONE=$count"
} finally {
  if ($connected) {
    try { $zk.EnableDevice(1, $true) | Out-Null } catch {}
    try { $zk.Disconnect() } catch {}
  }
}
`;

  const res = await runPs32(psScript, timeoutMs);
  const lines = res.stdout.split(/\r?\n/);

  let deviceReportedCount = null;
  let errorTag = null;
  let doneCount = null;
  const records = [];

  for (const line of lines) {
    if (!line) continue;
    if (line.startsWith('ERR:')) {
      errorTag = line.slice(4).trim();
    } else if (line.startsWith('META:COUNT=')) {
      const n = parseInt(line.slice(11), 10);
      if (!Number.isNaN(n)) deviceReportedCount = n;
    } else if (line.startsWith('META:DONE=')) {
      const n = parseInt(line.slice(10), 10);
      if (!Number.isNaN(n)) doneCount = n;
    } else if (line.startsWith('REC:')) {
      const parts = line.slice(4).split('\t');
      if (parts.length >= 4) {
        const pin = parts[0].trim();
        const verifyMode = parseInt(parts[1], 10);
        const inOutMode = parseInt(parts[2], 10);
        const ts = parts[3].trim(); // "YYYY-MM-DD HH:mm:ss" wall-clock WIB from device
        const m = ts.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
        if (m && pin) {
          const recordTime = new Date(
            parseInt(m[1], 10),
            parseInt(m[2], 10) - 1,
            parseInt(m[3], 10),
            parseInt(m[4], 10),
            parseInt(m[5], 10),
            parseInt(m[6], 10)
          );
          records.push({
            userSn: records.length + 1,
            deviceUserId: pin,
            verifyMode: Number.isNaN(verifyMode) ? 1 : verifyMode,
            inOutMode: Number.isNaN(inOutMode) ? 0 : inOutMode,
            recordTime,
            ip: safeIp,
          });
        }
      }
    }
  }

  if (errorTag) {
    if (errorTag === 'COM_NOT_REGISTERED') {
      cachedAvailability = false;
    }
    throw new Error(`zkemkeeper error: ${errorTag}`);
  }

  if (res.code !== 0 && doneCount === null) {
    throw new Error(`zkemkeeper bridge exited with code ${res.code}: ${res.stderr.trim() || 'unknown error'}`);
  }

  return {
    data: records,
    deviceReportedCount,
    complete: deviceReportedCount == null || records.length >= deviceReportedCount,
    protocol: 'zkemkeeper-sdk',
    err: null,
  };
}

module.exports = {
  isZkemkeeperInstalled,
  fetchAttendancesViaZkemkeeper,
};
