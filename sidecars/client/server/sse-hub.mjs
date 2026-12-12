/**
 * Server-Sent Events (SSE) hub for Agy Bot sidecar.
 * Pure Node ESM, zero external dependencies.
 * Supports monotonic event IDs, Last-Event-ID ring buffer replay, and per-token revocation disconnects.
 */

import crypto from 'node:crypto';

const KEEPALIVE_INTERVAL_MS = 10_000;
const DEFAULT_MAX_CLIENTS_PER_PORT = 2;
const DEFAULT_REPLAY_BUFFER_SIZE = 250;

export function createSseHub({
  keepaliveMs = KEEPALIVE_INTERVAL_MS,
  maxClientsPerPort = DEFAULT_MAX_CLIENTS_PER_PORT,
  replayBufferSize = DEFAULT_REPLAY_BUFFER_SIZE,
  serverInstanceId = crypto.randomUUID(),
} = {}) {
  /** @type {Map<import('node:http').ServerResponse, { bucket: string, clientId: string, tokenId: string | null, cleanup: () => void }>} */
  const clients = new Map();
  const maxBuffer =
    Number.isFinite(replayBufferSize) && replayBufferSize > 0
      ? Math.floor(replayBufferSize)
      : DEFAULT_REPLAY_BUFFER_SIZE;
  /** @type {Array<{ id: number, event: string, frame: string }>} */
  const replayBuffer = [];
  let eventSeq = 0;

  function isResponseDead(res) {
    return Boolean(res.writableEnded || res.destroyed || res.socket?.destroyed);
  }

  function evictEntry(res, entry, reason = 'max_clients', eventName = 'superseded') {
    try {
      if (!isResponseDead(res)) {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify({ reason })}\n\n`);
        res.end();
        const sock = res.socket;
        if (sock && !sock.destroyed && typeof sock.destroy === 'function') {
          const t = setTimeout(() => {
            if (!sock.destroyed) sock.destroy();
          }, 250);
          if (typeof t.unref === 'function') t.unref();
        }
      }
    } catch {
      // ignore write/end failures during eviction
    }
    entry.cleanup();
  }

  function evictByClientId(bucket, clientId) {
    if (!clientId) return false;
    let evicted = false;
    for (const [res, entry] of Array.from(clients.entries())) {
      if (entry.bucket === bucket && entry.clientId === clientId) {
        evictEntry(res, entry, 'replaced');
        evicted = true;
      }
    }
    return evicted;
  }

  function evictOldestInBucket(bucket) {
    for (const [res, entry] of clients.entries()) {
      if (entry.bucket !== bucket) continue;
      evictEntry(res, entry, 'max_clients');
      return true;
    }
    return false;
  }

  function countBucket(bucket) {
    let count = 0;
    for (const entry of clients.values()) {
      if (entry.bucket === bucket) count += 1;
    }
    return count;
  }

  function parseLastEventId(raw) {
    const clean = String(raw ?? '').trim();
    if (!clean || !/^\d+$/.test(clean)) return null;
    const num = Number(clean);
    return Number.isSafeInteger(num) && num >= 0 ? num : null;
  }

  function computeReplayPlan(lastEventIdRaw) {
    const lastId = parseLastEventId(lastEventIdRaw);
    if (lastId === null) {
      return { frames: [], syncRequired: false };
    }
    if (lastId === eventSeq) {
      return { frames: [], syncRequired: false };
    }
    if (lastId > eventSeq) {
      // Client holds an event ID from a previous server process / restart
      return { frames: [], syncRequired: true };
    }
    if (replayBuffer.length === 0) {
      return { frames: [], syncRequired: true };
    }
    const oldestBufferedId = replayBuffer[0].id;
    if (lastId < oldestBufferedId - 1) {
      return { frames: [], syncRequired: true };
    }
    const frames = replayBuffer.filter((item) => item.id > lastId).map((item) => item.frame);
    return { frames, syncRequired: false };
  }

  const timer = setInterval(() => {
    for (const [res, entry] of Array.from(clients.entries())) {
      if (isResponseDead(res)) {
        entry.cleanup();
        continue;
      }
      try {
        res.write('event: ping\ndata: {}\n\n');
      } catch {
        entry.cleanup();
      }
    }
  }, keepaliveMs);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  function addClient(req, res, opts = {}) {
    const bucket = String(req.socket?.localPort || 'default');
    const clientId = String(opts?.clientId || '').trim().slice(0, 64);
    const tokenId = opts?.tokenId ? String(opts.tokenId) : null;
    const overrideCap =
      Number.isFinite(opts?.maxClients) && opts.maxClients > 0 ? Math.floor(opts.maxClients) : null;
    const defaultCap =
      Number.isFinite(maxClientsPerPort) && maxClientsPerPort > 0 ? Math.floor(maxClientsPerPort) : 0;
    const cap = overrideCap ?? defaultCap;

    if (clientId) {
      evictByClientId(bucket, clientId);
    }

    if (cap > 0) {
      while (countBucket(bucket) >= cap) {
        if (!evictOldestInBucket(bucket)) break;
      }
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const socket = req.socket;
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      clients.delete(res);
      req.off('close', cleanup);
      req.off('aborted', cleanup);
      res.off('close', cleanup);
      res.off('error', cleanup);
      if (socket) {
        socket.off('close', cleanup);
        socket.off('error', cleanup);
      }
    };

    clients.set(res, { bucket, clientId, tokenId, cleanup });

    req.on('close', cleanup);
    req.on('aborted', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
    if (socket) {
      socket.on('close', cleanup);
      socket.on('error', cleanup);
    }

    const lastEventIdRaw =
      opts?.lastEventId !== undefined && opts?.lastEventId !== null && String(opts.lastEventId).trim() !== ''
        ? opts.lastEventId
        : req.headers?.['last-event-id'];
    const { frames, syncRequired } = computeReplayPlan(lastEventIdRaw);

    const readyPayload = {
      ok: true,
      serverInstanceId,
      latestEventId: eventSeq,
      replayed: frames.length,
      syncRequired,
    };

    try {
      res.write(`event: ready\ndata: ${JSON.stringify(readyPayload)}\n\n`);
      for (const frame of frames) {
        res.write(frame);
      }
    } catch {
      cleanup();
    }
  }

  function broadcast(event, payload) {
    eventSeq += 1;
    const serialized = `id: ${eventSeq}\nevent: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    replayBuffer.push({ id: eventSeq, event, frame: serialized });
    if (replayBuffer.length > maxBuffer) {
      replayBuffer.splice(0, replayBuffer.length - maxBuffer);
    }

    for (const [res, entry] of Array.from(clients.entries())) {
      if (isResponseDead(res)) {
        entry.cleanup();
        continue;
      }
      try {
        res.write(serialized);
      } catch {
        entry.cleanup();
      }
    }
    return eventSeq;
  }

  function disconnectByTokenId(tokenId) {
    if (!tokenId) return 0;
    const target = String(tokenId);
    let disconnected = 0;
    for (const [res, entry] of Array.from(clients.entries())) {
      if (entry.tokenId === target) {
        evictEntry(res, entry, 'token_revoked', 'auth_revoked');
        disconnected += 1;
      }
    }
    return disconnected;
  }

  function clientCount() {
    return clients.size;
  }

  function getServerInstanceId() {
    return serverInstanceId;
  }

  function getLatestEventId() {
    return eventSeq;
  }

  function closeAll() {
    clearInterval(timer);
    for (const [res, entry] of Array.from(clients.entries())) {
      try {
        if (!res.writableEnded && !res.destroyed) {
          res.end();
        }
      } catch {
        // ignore close errors during shutdown
      }
      entry.cleanup();
    }
    clients.clear();
  }

  return {
    addClient,
    broadcast,
    disconnectByTokenId,
    clientCount,
    getServerInstanceId,
    getLatestEventId,
    closeAll,
  };
}
