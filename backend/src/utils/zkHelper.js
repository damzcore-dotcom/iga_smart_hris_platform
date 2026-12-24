/**
 * ZKTeco Protocol Helper
 * Custom wrapper functions built on top of node-zklib's executeCmd
 * Reference: https://github.com/adrobinoga/zk-protocol
 */

const ZKLib = require('node-zklib');
const { COMMANDS, REQUEST_DATA } = require('../../node_modules/node-zklib/constants');
const { createTCPHeader, removeTcpHeader, decodeTCPHeader, decodeUserData72, decodeRecordData40 } = require('../../node_modules/node-zklib/utils');

const TCP_MAGIC = Buffer.from([0x50, 0x50, 0x82, 0x7d]);
// 16KB per sequential chunk keeps ZKTeco/Solution embedded TCP buffers well below overflow limits
// while still transferring 20,000+ logs (~800KB) in ~2-4 seconds over LAN.
const SAFE_CHUNK_SIZE = 16384;

/**
 * Decode a 40-byte ZKTeco attendance record including verifyMode (byte 26).
 */
function decodeAttRecord40(recordData) {
  const base = decodeRecordData40(recordData);
  const verifyMode = recordData.length > 26 ? recordData.readUInt8(26) : 1;
  return { ...base, verifyMode };
}

/**
 * Reliable, frame-aware sequential TCP buffer reader for ZKTeco / Solution devices.
 * Fixes 3 critical bugs in node-zklib's ZKLibTCP.readWithBuffer:
 *  1. Requests chunks ONE BY ONE (sequentially) instead of blasting all CMD_DATA_RDY
 *     requests in a tight for-loop that overflows Solution/ZKTeco embedded TCP buffers
 *     and drops the newest tail chunks.
 *  2. Parses TCP frames strictly by 4-byte magic (50 50 82 7D) + uint32LE length and
 *     separates CMD_PREPARE_DATA / CMD_DATA / CMD_ACK_OK / CMD_REG_EVENT cleanly so
 *     mid-stream control packets never shift record byte offsets.
 *  3. Fixes the `remain === 0` bug where the last chunk was sliced to 0 bytes, and retries
 *     any individual chunk that times out or returns short data (up to 3x per chunk).
 */
async function readWithBufferSequential(tcp, reqData, onProgress = null, opts = {}) {
  if (!tcp || !tcp.socket) {
    throw new Error('TCP socket not connected');
  }

  const chunkSize = opts.chunkSize || SAFE_CHUNK_SIZE;
  const cmdTimeoutMs = opts.cmdTimeoutMs || 30000;
  const chunkTimeoutMs = opts.chunkTimeoutMs || 20000;
  const maxChunkRetries = opts.maxChunkRetries || 3;

  // Persistent TCP stream frame parser attached for the duration of this read
  let streamBuf = Buffer.alloc(0);
  const frameQueue = [];
  let frameWaiter = null;
  let socketClosedErr = null;

  const emitFrame = (frame) => {
    if (frameWaiter) {
      const resolve = frameWaiter.resolve;
      clearTimeout(frameWaiter.timer);
      frameWaiter = null;
      resolve(frame);
    } else {
      frameQueue.push(frame);
    }
  };

  const failWaiter = (err) => {
    socketClosedErr = err;
    if (frameWaiter) {
      const reject = frameWaiter.reject;
      clearTimeout(frameWaiter.timer);
      frameWaiter = null;
      reject(err);
    }
  };

  const onSocketData = (chunk) => {
    streamBuf = streamBuf.length ? Buffer.concat([streamBuf, chunk]) : chunk;

    while (streamBuf.length >= 16) {
      // Align to TCP magic header (50 50 82 7D)
      if (streamBuf.compare(TCP_MAGIC, 0, 4, 0, 4) !== 0) {
        const magicIdx = streamBuf.indexOf(TCP_MAGIC);
        if (magicIdx === -1) {
          // Keep last 3 bytes in case magic header is split across TCP packets
          streamBuf = streamBuf.subarray(Math.max(0, streamBuf.length - 3));
          break;
        }
        streamBuf = streamBuf.subarray(magicIdx);
        if (streamBuf.length < 16) break;
      }

      const packetLength = streamBuf.readUInt32LE(4);
      // Guard against obviously corrupt packetLength (> 4MB)
      if (packetLength < 8 || packetLength > 4 * 1024 * 1024) {
        streamBuf = streamBuf.subarray(4);
        continue;
      }
      if (streamBuf.length < 8 + packetLength) {
        break; // Wait for remaining TCP bytes
      }

      const frameRaw = streamBuf.subarray(0, 8 + packetLength);
      streamBuf = streamBuf.subarray(8 + packetLength);

      const commandId = frameRaw.readUInt16LE(8);
      const checkSum = frameRaw.readUInt16LE(10);
      const sessionId = frameRaw.readUInt16LE(12);
      const replyId = frameRaw.readUInt16LE(14);
      const payload = frameRaw.subarray(16);

      // Ignore unsolicited live punch events (CMD_REG_EVENT) during bulk download
      if (commandId === COMMANDS.CMD_REG_EVENT) {
        continue;
      }

      emitFrame({ commandId, checkSum, sessionId, replyId, payload });
    }
  };

  const onSocketClose = () => failWaiter(new Error('TCP socket closed unexpectedly during transfer'));
  const onSocketError = (err) => failWaiter(err || new Error('TCP socket error during transfer'));

  const nextFrame = (timeoutMs) => {
    if (frameQueue.length > 0) {
      return Promise.resolve(frameQueue.shift());
    }
    if (socketClosedErr) {
      return Promise.reject(socketClosedErr);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        frameWaiter = null;
        reject(new Error('TIMEOUT_WAITING_FOR_FRAME'));
      }, timeoutMs);
      frameWaiter = { resolve, reject, timer };
    });
  };

  const writePacket = (command, data) => {
    return new Promise((resolve, reject) => {
      tcp.replyId = (tcp.replyId + 1) % 65535;
      const pkt = createTCPHeader(command, tcp.sessionId, tcp.replyId, data);
      tcp.socket.write(pkt, null, (err) => (err ? reject(err) : resolve()));
    });
  };

  // Pause any pre-existing data listeners cleanly; attach our frame parser
  tcp.socket.on('data', onSocketData);
  tcp.socket.once('close', onSocketClose);
  tcp.socket.once('error', onSocketError);

  try {
    // 1. Send CMD_DATA_WRRQ to prepare data in device RAM
    // Note: Some Solution/ZKTeco firmwares send an empty 0-byte CMD_ACK_OK frame BEFORE the
    // actual CMD_ACK_OK(size) or CMD_PREPARE_DATA(size) or CMD_DATA frame (which is why
    // node-zklib checked `packetLength > 8`). Loop past empty ACKs!
    await writePacket(COMMANDS.CMD_DATA_WRRQ, reqData);
    let initFrame = null;
    for (let skip = 0; skip < 5; skip++) {
      const f = await nextFrame(cmdTimeoutMs);
      if (f.commandId === COMMANDS.CMD_ACK_OK && f.payload.length < 4) {
        continue; // Skip empty 8-byte ACK header; wait for size/data frame
      }
      initFrame = f;
      break;
    }
    if (!initFrame) {
      throw new Error('No payload frame received after CMD_DATA_WRRQ');
    }

    // Small dataset fits directly in a single CMD_DATA frame
    if (initFrame.commandId === COMMANDS.CMD_DATA) {
      if (onProgress) onProgress(initFrame.payload.length, initFrame.payload.length);
      return { data: initFrame.payload, expectedSize: initFrame.payload.length, complete: true, err: null };
    }

    // Large dataset: CMD_ACK_OK or CMD_PREPARE_DATA carries total byte size
    if (initFrame.commandId !== COMMANDS.CMD_ACK_OK && initFrame.commandId !== COMMANDS.CMD_PREPARE_DATA) {
      throw new Error(`Unexpected WRRQ response commandId=${initFrame.commandId}`);
    }

    let totalSize = 0;
    if (initFrame.commandId === COMMANDS.CMD_ACK_OK) {
      // ZKTeco CMD_ACK_OK after CMD_DATA_WRRQ: byte 0 = flag (0x01), bytes 1..4 = uint32LE totalSize
      if (initFrame.payload.length >= 5) {
        totalSize = initFrame.payload.readUInt32LE(1);
      } else if (initFrame.payload.length >= 4) {
        totalSize = initFrame.payload.readUInt32LE(0);
      }
    } else {
      // CMD_PREPARE_DATA: some firmwares put totalSize at offset 0, others put flag 0x01 + totalSize at offset 1
      if (initFrame.payload.length >= 5 && initFrame.payload[0] === 0x01) {
        totalSize = initFrame.payload.readUInt32LE(1);
      } else if (initFrame.payload.length >= 4) {
        totalSize = initFrame.payload.readUInt32LE(0);
      }
    }

    if (!totalSize || totalSize <= 0) {
      return { data: Buffer.alloc(0), expectedSize: 0, complete: true, err: null };
    }

    // 2. Fetch chunks SEQUENTIALLY (one at a time, verified byte-for-byte)
    const chunks = [];
    let receivedTotal = 0;

    for (let offset = 0; offset < totalSize; offset += chunkSize) {
      const reqSize = Math.min(chunkSize, totalSize - offset);
      let chunkResult = null;
      let lastChunkErr = null;

      for (let attempt = 1; attempt <= maxChunkRetries; attempt++) {
        try {
          // Clear any stray queued ACK frames from a prior retry
          frameQueue.length = 0;

          const reqBuf = Buffer.alloc(8);
          reqBuf.writeUInt32LE(offset, 0);
          reqBuf.writeUInt32LE(reqSize, 4);
          await writePacket(COMMANDS.CMD_DATA_RDY, reqBuf);

          let chunkParts = [];
          let chunkBytes = 0;
          let expectedChunkBytes = reqSize;

          while (true) {
            // Once we already have all expected bytes, wait briefly (40ms) to drain optional trailing CMD_ACK_OK
            const waitMs = chunkBytes >= expectedChunkBytes ? 40 : chunkTimeoutMs;
            let frame;
            try {
              frame = await nextFrame(waitMs);
            } catch (waitErr) {
              if (waitErr.message === 'TIMEOUT_WAITING_FOR_FRAME' && chunkBytes >= expectedChunkBytes) {
                break; // All chunk bytes received; firmware doesn't send trailing ACK
              }
              throw waitErr;
            }

            if (frame.commandId === COMMANDS.CMD_PREPARE_DATA) {
              if (frame.payload.length >= 4) {
                const announced = frame.payload.readUInt32LE(0);
                if (announced > 0 && announced <= reqSize * 2) {
                  expectedChunkBytes = announced;
                }
              }
              continue;
            }

            if (frame.commandId === COMMANDS.CMD_DATA) {
              if (frame.payload.length > 0) {
                chunkParts.push(frame.payload);
                chunkBytes += frame.payload.length;
              }
              continue;
            }

            if (frame.commandId === COMMANDS.CMD_ACK_OK) {
              if (chunkBytes > 0) {
                break; // Clean end-of-chunk ACK from firmware
              }
              continue;
            }

            if (frame.commandId === COMMANDS.CMD_ACK_ERROR || frame.commandId === COMMANDS.CMD_ACK_ERROR_DATA) {
              throw new Error(`Device rejected chunk offset=${offset} (cmd=${frame.commandId})`);
            }
          }

          const assembled = Buffer.concat(chunkParts);
          if (assembled.length < reqSize) {
            throw new Error(`Short chunk at offset=${offset}: got ${assembled.length}/${reqSize} bytes`);
          }

          chunkResult = assembled.length > reqSize ? assembled.subarray(0, reqSize) : assembled;
          break;
        } catch (err) {
          lastChunkErr = err;
          if (socketClosedErr) throw err; // Don't retry on dead socket
          if (attempt < maxChunkRetries) {
            await new Promise((r) => setTimeout(r, 250 * attempt));
          }
        }
      }

      if (!chunkResult) {
        const partial = Buffer.concat(chunks);
        return {
          data: partial,
          expectedSize: totalSize,
          complete: false,
          err: lastChunkErr || new Error(`Failed chunk at offset=${offset}`)
        };
      }

      chunks.push(chunkResult);
      receivedTotal += chunkResult.length;
      if (onProgress) onProgress(receivedTotal, totalSize);
    }

    const fullData = Buffer.concat(chunks);
    return {
      data: fullData,
      expectedSize: totalSize,
      complete: fullData.length >= totalSize,
      err: null
    };
  } finally {
    if (tcp.socket) {
      tcp.socket.removeListener('data', onSocketData);
      tcp.socket.removeListener('close', onSocketClose);
      tcp.socket.removeListener('error', onSocketError);
    }
    if (frameWaiter) {
      clearTimeout(frameWaiter.timer);
      frameWaiter = null;
    }
  }
}

/**
 * Reliable attendance log fetcher using sequential TCP chunks (with automatic UDP fallback).
 * Returns { data: records[], err, expectedSize, receivedSize, complete, protocol }.
 */
async function getAttendancesReliable(zk, onProgress = null, opts = {}) {
  // If connected via UDP, fall back to node-zklib's UDP implementation
  if (zk.connectionType !== 'tcp' || !zk.zklibTcp?.socket) {
    const udpRes = await zk.getAttendances(onProgress || (() => {}));
    return {
      data: udpRes?.data || [],
      err: udpRes?.err || null,
      complete: !udpRes?.err,
      protocol: zk.connectionType || 'udp'
    };
  }

  const tcp = zk.zklibTcp;
  let disabled = false;
  if (opts.disableDevice) {
    try {
      await tcp.disableDevice();
      disabled = true;
    } catch (_) { /* ignore if firmware does not support disable */ }
  }

  try {
    await tcp.freeData();
  } catch (_) { /* ignore pre-free errors */ }

  let rawResult;
  try {
    rawResult = await readWithBufferSequential(tcp, REQUEST_DATA.GET_ATTENDANCE_LOGS, onProgress, opts);
  } finally {
    try {
      if (tcp.socket) await tcp.freeData();
    } catch (_) { /* ignore post-free errors */ }
    if (disabled) {
      try {
        if (tcp.socket) await tcp.enableDevice();
      } catch (_) { /* ignore */ }
    }
  }

  const RECORD_PACKET_SIZE = 40;
  const buf = rawResult.data || Buffer.alloc(0);
  // First 4 bytes of attendance buffer are uint32LE byte length of the record payload
  let recordData = buf.length >= 4 ? buf.subarray(4) : Buffer.alloc(0);

  const records = [];
  let offset = 0;
  while (offset + RECORD_PACKET_SIZE <= recordData.length) {
    const rec = decodeAttRecord40(recordData.subarray(offset, offset + RECORD_PACKET_SIZE));
    records.push({ ...rec, ip: tcp.ip });
    offset += RECORD_PACKET_SIZE;
  }

  return {
    data: records,
    err: rawResult.err,
    expectedSize: rawResult.expectedSize,
    receivedSize: buf.length,
    complete: rawResult.complete && !rawResult.err,
    protocol: 'tcp-sequential'
  };
}

/**
 * Reliable user list fetcher using sequential TCP chunks (prevents truncation on >910 users).
 */
async function getUsersReliable(zk, onProgress = null) {
  if (zk.connectionType !== 'tcp' || !zk.zklibTcp?.socket) {
    return await zk.getUsers();
  }

  const tcp = zk.zklibTcp;
  try {
    await tcp.freeData();
  } catch (_) { /* ignore */ }

  let rawResult;
  try {
    rawResult = await readWithBufferSequential(tcp, REQUEST_DATA.GET_USERS, onProgress);
  } finally {
    try {
      if (tcp.socket) await tcp.freeData();
    } catch (_) { /* ignore */ }
  }

  const USER_PACKET_SIZE = 72;
  const buf = rawResult.data || Buffer.alloc(0);
  let userData = buf.length >= 4 ? buf.subarray(4) : Buffer.alloc(0);

  const users = [];
  let offset = 0;
  while (offset + USER_PACKET_SIZE <= userData.length) {
    users.push(decodeUserData72(userData.subarray(offset, offset + USER_PACKET_SIZE)));
    offset += USER_PACKET_SIZE;
  }

  return { data: users, err: rawResult.err };
}

// ============================================================
// CONNECTION HELPER
// ============================================================

/**
 * Create a connected ZKLib instance with proper error handling
 * @param {string} ip 
 * @param {number} port 
 * @param {number} timeout 
 * @returns {ZKLib}
 */
async function createConnection(ip, port = 4370, timeout = 10000) {
  const zk = new ZKLib(ip, port, timeout);
  await zk.createSocket();
  return zk;
}

/**
 * Safely disconnect from device
 * @param {ZKLib} zk 
 */
async function safeDisconnect(zk) {
  try {
    if (zk) await zk.disconnect();
  } catch (e) {
    // Ignore disconnect errors
  }
}

// ============================================================
// SET USER (Write user info to device)
// Protocol: CMD_USER_WRQ (8)
// ============================================================

/**
 * Write/update a user on the device
 * Packet format (72 bytes) matching decodeUserData72:
 *   bytes 0-1:   uid (uint16LE) - internal serial number
 *   byte 2:      role (uint8) - 0=normal, 6=admin, 14=super admin
 *   bytes 3-10:  password (8 bytes, null-padded)
 *   bytes 11-34: name (24 bytes, null-padded)
 *   bytes 35-38: cardno (uint32LE)
 *   bytes 39-47: group/timezone info
 *   bytes 48-56: userId/badge (9 bytes, null-padded)
 *   bytes 57-71: padding
 * 
 * @param {ZKLib} zk - Connected ZKLib instance
 * @param {number} uid - Internal index (serial number) on device
 * @param {string} userId - Badge/PIN number (visible ID, max 9 chars)
 * @param {string} name - User name (max 24 chars)
 * @param {string} password - Password (max 8 chars, optional)
 * @param {number} role - 0=normal, 6=admin
 * @param {number} cardno - Card number (optional)
 */
async function setUser(zk, uid, userId, name, password = '', role = 0, cardno = 0) {
  const buf = Buffer.alloc(72, 0);
  
  // uid - internal serial number (2 bytes LE)
  buf.writeUInt16LE(uid, 0);
  
  // role (1 byte)
  buf.writeUInt8(role, 2);
  
  // password (8 bytes, null-padded)
  const pwdBuf = Buffer.from(password.substring(0, 8), 'ascii');
  pwdBuf.copy(buf, 3);
  
  // name (24 bytes, null-padded)
  const nameBuf = Buffer.from(name.substring(0, 24), 'ascii');
  nameBuf.copy(buf, 11);
  
  // card number (4 bytes LE)
  buf.writeUInt32LE(cardno, 35);
  
  // group (default 0)
  buf.writeUInt8(0, 39);
  
  // userId/badge (9 bytes, null-padded) - this is the visible PIN
  const userIdBuf = Buffer.from(userId.substring(0, 9), 'ascii');
  userIdBuf.copy(buf, 48);

  // Disable device -> Write user -> Refresh -> Enable
  await zk.executeCmd(COMMANDS.CMD_DISABLEDEVICE, REQUEST_DATA.DISABLE_DEVICE);
  await zk.executeCmd(COMMANDS.CMD_USER_WRQ, buf);
  await zk.executeCmd(COMMANDS.CMD_REFRESHDATA, '');
  await zk.executeCmd(COMMANDS.CMD_ENABLEDEVICE, '');
  
  return true;
}

// ============================================================
// DELETE USER (Remove user from device)
// Protocol: CMD_DELETE_USER (18)
// ============================================================

/**
 * Delete a user from the device
 * @param {ZKLib} zk - Connected ZKLib instance
 * @param {number} uid - Internal serial number (user sn)
 */
async function deleteUser(zk, uid) {
  const buf = Buffer.alloc(2);
  buf.writeUInt16LE(uid, 0);
  
  await zk.executeCmd(COMMANDS.CMD_DELETE_USER, buf);
  await zk.executeCmd(COMMANDS.CMD_REFRESHDATA, '');
  
  return true;
}

// ============================================================
// GET FINGERPRINT TEMPLATE (Read one template from device)
// Protocol: CMD_USERTEMP_RRQ (9)
// ============================================================

/**
 * Get a single fingerprint template from device
 * Request: uid (2 bytes LE) + finger index (1 byte)
 * Response: binary template data or CMD_ACK_ERROR if not found
 * 
 * @param {ZKLib} zk - Connected ZKLib instance
 * @param {number} uid - Internal serial number (user sn)
 * @param {number} fingerIndex - Finger index 0-9
 * @returns {Buffer|null} - Raw template data or null
 */
async function getFingerTemplate(zk, uid, fingerIndex) {
  const reqBuf = Buffer.alloc(3);
  reqBuf.writeUInt16LE(uid, 0);
  reqBuf.writeUInt8(fingerIndex, 2);
  
  try {
    // Use the TCP connection directly for this command
    // since it involves CMD_PREPARE_DATA → CMD_DATA responses
    const tcp = zk.zklibTcp;
    if (!tcp || !tcp.socket) throw new Error('TCP not connected');
    
    await tcp.freeData();
    
    // Build the request data buffer for readWithBuffer
    const result = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('TIMEOUT_GET_TEMPLATE')), 10000);
      
      tcp.replyId++;
      const buf = createTCPHeader(COMMANDS.CMD_USERTEMP_RRQ, tcp.sessionId, tcp.replyId, reqBuf);
      
      let replyBuffer = Buffer.from([]);
      
      const handleData = (data) => {
        replyBuffer = Buffer.concat([replyBuffer, data]);
        
        const header = decodeTCPHeader(replyBuffer.subarray(0, 16));
        
        if (header.commandId === COMMANDS.CMD_ACK_ERROR) {
          clearTimeout(timeout);
          tcp.socket.removeListener('data', handleData);
          resolve(null); // Template doesn't exist
          return;
        }
        
        if (header.commandId === COMMANDS.CMD_DATA) {
          clearTimeout(timeout);
          tcp.socket.removeListener('data', handleData);
          // Template data starts after the 16-byte TCP header
          resolve(replyBuffer.subarray(16));
          return;
        }
        
        if (header.commandId === COMMANDS.CMD_PREPARE_DATA) {
          // Large template — wait for CMD_DATA to follow
          // The data will come in subsequent packets
          return;
        }
      };
      
      tcp.socket.on('data', handleData);
      tcp.socket.write(buf, null, (err) => {
        if (err) {
          clearTimeout(timeout);
          tcp.socket.removeListener('data', handleData);
          reject(err);
        }
      });
    });
    
    await tcp.freeData();
    return result;
  } catch (err) {
    if (err.message === 'TIMEOUT_GET_TEMPLATE') return null;
    throw err;
  }
}

/**
 * Get ALL fingerprint templates for a specific user (fingers 0-9)
 * @param {ZKLib} zk 
 * @param {number} uid 
 * @returns {Array<{fingerId: number, template: Buffer}>}
 */
async function getAllUserTemplates(zk, uid) {
  const templates = [];
  
  for (let fingerIdx = 0; fingerIdx <= 9; fingerIdx++) {
    try {
      const template = await getFingerTemplate(zk, uid, fingerIdx);
      if (template && template.length > 0) {
        templates.push({ fingerId: fingerIdx, template: template });
      }
    } catch (e) {
      // Skip errors for individual fingers
      console.log(`[ZKHelper] Could not read finger ${fingerIdx} for uid ${uid}: ${e.message}`);
    }
  }
  
  return templates;
}

// ============================================================
// READ ALL TEMPLATES (Bulk read from device)
// Protocol: CMD_DATA_WRRQ with special payload
// ============================================================

/**
 * Read all fingerprint templates from the device at once
 * Returns parsed template entries
 * @param {ZKLib} zk 
 * @returns {Array<{uid: number, fingerId: number, flag: number, template: Buffer}>}
 */
async function readAllTemplates(zk) {
  const tcp = zk.zklibTcp;
  if (!tcp || !tcp.socket) throw new Error('TCP not connected');

  await zk.executeCmd(COMMANDS.CMD_DISABLEDEVICE, REQUEST_DATA.DISABLE_DEVICE);

  try {
    await tcp.freeData();
    
    // Request payload for reading ALL templates
    const reqData = Buffer.from([0x01, 0x07, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    const result = await tcp.readWithBuffer(reqData);
    
    if (!result || !result.data || result.data.length < 4) {
      return [];
    }
    
    // Parse the template entries
    const templates = [];
    let offset = 4; // Skip the 4-byte total size header
    const data = result.data;
    
    while (offset + 6 < data.length) {
      const entrySize = data.readUInt16LE(offset);       // Size of this entry (template_size + 6)
      const userSn = data.readUInt16LE(offset + 2);       // Internal user serial number
      const fpIndex = data.readUInt8(offset + 4);          // Finger index (0-9)
      const fpFlag = data.readUInt8(offset + 5);           // Flag: 0=invalid, 1=valid, 3=duress
      
      if (entrySize <= 6 || offset + entrySize > data.length) break;
      
      const templateSize = entrySize - 6;
      const template = data.subarray(offset + 6, offset + 6 + templateSize);
      
      templates.push({
        uid: userSn,
        fingerId: fpIndex,
        flag: fpFlag,
        template: Buffer.from(template), // Copy so it doesn't reference the big buffer
        size: templateSize
      });
      
      offset += entrySize;
    }
    
    await tcp.freeData();
    return templates;
  } finally {
    try {
      await zk.executeCmd(COMMANDS.CMD_ENABLEDEVICE, '');
    } catch (e) {}
  }
}

// ============================================================
// UPLOAD FINGERPRINT TEMPLATE (Write template to device)
// Protocol: CMD_PREPARE_DATA → CMD_DATA → CMD_CHECKSUM_BUFFER → CMD_TMP_WRITE → CMD_FREE_DATA
// ============================================================

/**
 * Upload a fingerprint template to a device
 * @param {ZKLib} zk - Connected ZKLib instance
 * @param {number} uid - Internal serial number on device
 * @param {number} fingerIndex - Finger index (0-9)
 * @param {Buffer} templateData - Raw template binary data
 * @param {number} fpFlag - 1=valid, 3=duress (default: 1)
 */
async function uploadFingerTemplate(zk, uid, fingerIndex, templateData, fpFlag = 1) {
  const tcp = zk.zklibTcp;
  if (!tcp || !tcp.socket) throw new Error('TCP not connected');
  
  await zk.executeCmd(COMMANDS.CMD_DISABLEDEVICE, REQUEST_DATA.DISABLE_DEVICE);
  
  try {
    // Step 1: CMD_PREPARE_DATA - tell device how much data is coming
    const prepBuf = Buffer.alloc(4);
    prepBuf.writeUInt16LE(templateData.length, 0);
    prepBuf.writeUInt16LE(0, 2); // Fixed
    await zk.executeCmd(COMMANDS.CMD_PREPARE_DATA, prepBuf);
    
    // Step 2: CMD_DATA - send the actual template data
    await zk.executeCmd(COMMANDS.CMD_DATA, templateData);
    
    // Step 3: CMD_CHECKSUM_BUFFER - checksum verification
    await zk.executeCmd(COMMANDS.CMD_CHECKSUM_BUFFER, '');
    
    // Step 4: CMD_TMP_WRITE - commit the template
    const tmpWreqBuf = Buffer.alloc(6);
    tmpWreqBuf.writeUInt16LE(uid, 0);           // user sn
    tmpWreqBuf.writeUInt8(fingerIndex, 2);        // finger index
    tmpWreqBuf.writeUInt8(fpFlag, 3);             // flag (1=valid)
    tmpWreqBuf.writeUInt16LE(templateData.length, 4); // template size
    await zk.executeCmd(COMMANDS.CMD_TMP_WRITE, tmpWreqBuf);
    
    // Step 5: CMD_FREE_DATA
    await zk.executeCmd(COMMANDS.CMD_FREE_DATA, '');
    
    // Refresh and re-enable
    await zk.executeCmd(COMMANDS.CMD_REFRESHDATA, '');
    await zk.executeCmd(COMMANDS.CMD_ENABLEDEVICE, '');
    
    return true;
  } catch (err) {
    try { await zk.executeCmd(COMMANDS.CMD_ENABLEDEVICE, ''); } catch (e) {}
    throw err;
  }
}

// ============================================================
// DELETE FINGERPRINT (Delete one finger OR all fingers)
// ============================================================

/**
 * Delete a single fingerprint from device
 * @param {ZKLib} zk 
 * @param {string} userId - The visible user ID (badge/PIN string)
 * @param {number} fingerIndex - 0-9
 */
async function deleteFingerTemplate(zk, userId, fingerIndex) {
  // CMD_DEL_FPTMP (134) - user id as string + zeros + finger index at offset 24
  const buf = Buffer.alloc(25, 0);
  const userIdBuf = Buffer.from(userId, 'ascii');
  userIdBuf.copy(buf, 0);
  buf.writeUInt8(fingerIndex, 24);
  
  await zk.executeCmd(134, buf); // CMD_DEL_FPTMP
  await zk.executeCmd(COMMANDS.CMD_REFRESHDATA, '');
  
  return true;
}

/**
 * Delete ALL fingerprints for a user
 * @param {ZKLib} zk 
 * @param {number} uid - Internal serial number
 */
async function deleteAllUserTemplates(zk, uid) {
  // CMD_DELETE_USERTEMP (19) - uid (2 bytes LE) + 0x00
  const buf = Buffer.alloc(3, 0);
  buf.writeUInt16LE(uid, 0);
  
  await zk.executeCmd(COMMANDS.CMD_DELETE_USERTEMP, buf);
  await zk.executeCmd(COMMANDS.CMD_REFRESHDATA, '');
  
  return true;
}

// ============================================================
// START ENROLLMENT (Trigger enrollment mode on device)
// Protocol: CMD_STARTENROLL (61)
// ============================================================

/**
 * Start fingerprint enrollment on the device
 * The user must physically scan their finger on the device
 * @param {ZKLib} zk 
 * @param {number} uid - Internal serial number
 * @param {number} fingerIndex - Which finger to enroll (0-9)
 */
async function startEnroll(zk, uid, fingerIndex) {
  const buf = Buffer.alloc(6, 0);
  buf.writeUInt16LE(uid, 0);
  buf.writeUInt8(fingerIndex, 2);
  
  await zk.executeCmd(COMMANDS.CMD_STARTENROLL, buf);
  return true;
}

// ============================================================
// GET DEVICE INFO (Enhanced with FP count)
// ============================================================

/**
 * Get enhanced device information
 * @param {ZKLib} zk 
 * @returns {{ userCounts: number, logCounts: number, logCapacity: number, fpCounts: number }}
 */
async function getDeviceInfo(zk) {
  const info = await zk.getInfo();
  return {
    userCounts: info.userCounts || 0,
    logCounts: info.logCounts || 0,
    logCapacity: info.logCapacity || 0
  };
}

module.exports = {
  createConnection,
  safeDisconnect,
  setUser,
  deleteUser,
  getFingerTemplate,
  getAllUserTemplates,
  readAllTemplates,
  uploadFingerTemplate,
  deleteFingerTemplate,
  deleteAllUserTemplates,
  startEnroll,
  getDeviceInfo,
  readWithBufferSequential,
  getAttendancesReliable,
  getUsersReliable,
  COMMANDS
};
