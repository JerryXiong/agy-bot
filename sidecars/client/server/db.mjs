import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { INITIAL_BOTS, writeBotPromptFile } from './prompts.mjs';
import {
  computeNextRunIso,
  parseRoutineSchedule,
  validateAndNormalizeSchedule,
} from './schedule-parser.mjs';

const CUSTOM_BOT_PALETTES = [
  ['#10B981', '#133A2E', '#0A211A'],
  ['#F472B6', '#461C36', '#291020'],
  ['#60A5FA', '#1B365D', '#0E1E36'],
  ['#F59E0B', '#422C10', '#271908'],
  ['#A78BFA', '#2E1F4F', '#1B1130'],
  ['#2DD4BF', '#153A39', '#0B2222'],
];

export function resolveLegacyPluginDataDir() {
  return (
    process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR ||
    path.join(os.homedir(), '.gemini', 'antigravity', 'sidecar_data', 'agy-bot', 'client', 'data')
  );
}

function cleanupTempSqliteFiles(basePath) {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    try {
      fs.unlinkSync(`${basePath}${suffix}`);
    } catch {
      // Ignore missing temp files
    }
  }
}

function copyLegacySqliteAtomically(legacyDbPath, targetDbPath) {
  const tmpDbPath = path.join(
    path.dirname(targetDbPath),
    `.agy-bot.db.migrating.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}`
  );
  const runVacuum = (readOnly) => {
    let srcDb = null;
    try {
      srcDb = readOnly
        ? new DatabaseSync(legacyDbPath, { readOnly: true })
        : new DatabaseSync(legacyDbPath);
      srcDb.exec('PRAGMA busy_timeout = 5000');
      srcDb.prepare('VACUUM INTO ?').run(tmpDbPath);
    } finally {
      if (srcDb) {
        try {
          srcDb.close();
        } catch {
          // Ignore close failure
        }
      }
    }
  };

  try {
    try {
      runVacuum(true);
    } catch {
      cleanupTempSqliteFiles(tmpDbPath);
      runVacuum(false);
    }
    fs.renameSync(tmpDbPath, targetDbPath);
  } finally {
    cleanupTempSqliteFiles(tmpDbPath);
  }
}

/**
 * Default persistent data directory lives in ~/.agy-bot/data so uninstalling or reinstalling
 * the Antigravity IDE plugin NEVER wipes user bots, history, sessions, or avatars.
 * On first boot without ~/.agy-bot/data/agy-bot.db, existing plugin data is safely copied over
 * using an atomic SQLite `VACUUM INTO` snapshot so live WAL frames are never dropped or corrupted.
 */
export function resolveDataDir({ homeDir = os.homedir(), legacyDir = null } = {}) {
  if (process.env.AGY_BOT_DATA_DIR) {
    return process.env.AGY_BOT_DATA_DIR;
  }
  const targetDir = path.join(homeDir, '.agy-bot', 'data');
  const sourceLegacyDir = legacyDir || resolveLegacyPluginDataDir();
  try {
    const targetDb = path.join(targetDir, 'agy-bot.db');
    const legacyDb = path.join(sourceLegacyDir, 'agy-bot.db');
    if (sourceLegacyDir !== targetDir && !fs.existsSync(targetDb) && fs.existsSync(legacyDb)) {
      fs.mkdirSync(targetDir, { recursive: true });
      copyLegacySqliteAtomically(legacyDb, targetDb);
      for (const entryName of fs.readdirSync(sourceLegacyDir)) {
        if (
          /^agy-bot\.db(?:-wal|-shm|-journal)?$/i.test(entryName) ||
          entryName.startsWith('.agy-bot.db.migrating.')
        ) {
          continue;
        }
        const srcEntry = path.join(sourceLegacyDir, entryName);
        const dstEntry = path.join(targetDir, entryName);
        fs.cpSync(srcEntry, dstEntry, { recursive: true, force: false, errorOnExist: false });
      }
    }
  } catch (err) {
    console.warn('[agy-bot] Legacy DB migration failed:', err?.message || err);
  }
  return targetDir;
}

export function normalizeEngineKind(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean === 'local' || clean === 'omlx' || clean === 'lmstudio' || clean === 'ollama') {
    return 'local';
  }
  return 'acp';
}

function nowHHMM(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function safeParseJson(raw, fallback) {
  if (raw == null || raw === '') return fallback;
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function toIntBool(val, defaultVal = 0) {
  if (val === undefined || val === null) return defaultVal;
  return val ? 1 : 0;
}

function formatPreview(text, maxLen = 64) {
  const singleLine = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (singleLine.length <= maxLen) return singleLine;
  return `${singleLine.slice(0, maxLen - 1)}…`;
}

const AUTO_GROUP_SUBTITLE_RE = /^\d+\s*(members?|位成员)$/i;

function isAutoOrEmptyGroupSubtitle(subtitle) {
  const clean = String(subtitle || '').trim();
  return !clean || AUTO_GROUP_SUBTITLE_RE.test(clean);
}

function makeShortLabel(name, explicitShort = '') {
  const cleanShort = String(explicitShort || '').trim();
  if (cleanShort) return cleanShort.slice(0, 2);
  const cleanName = String(name || '').trim();
  if (!cleanName) return 'BT';
  if (/^[A-Za-z0-9]/.test(cleanName)) {
    const words = cleanName.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return cleanName.slice(0, 2).toUpperCase();
  }
  return cleanName.slice(0, 2);
}

function normalizePausedRoutines(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const clean = item.trim();
      if (clean) {
        out.push({ title: clean.slice(0, 120), schedule: '', description: clean, status: 'paused' });
      }
      continue;
    }
    if (item && typeof item === 'object') {
      const title = String(item.title || item.name || '').trim();
      const schedule = String(item.schedule || item.cadence || item.cron || '').trim();
      const description = String(item.description || item.prompt || item.instructions || '').trim();
      if (title || description || schedule) {
        out.push({
          title: title || description.slice(0, 80) || schedule || 'Routine',
          schedule,
          description,
          status: 'paused',
        });
      }
    }
  }
  return out.slice(0, 50);
}

function rowToEntity(row) {
  if (!row) return null;
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    short: row.short,
    role: row.role || '',
    subtitle: row.subtitle || '',
    color: row.color || '#5EB5F7',
    bg1: row.bg1 || '#1E3A5F',
    bg2: row.bg2 || '#0F223A',
    avatarUrl: row.avatar_url || '',
    pinned: Boolean(row.pinned),
    unread: Number(row.unread || 0),
    lastTime: row.last_time || '',
    lastPreview: row.last_preview || '',
    lastMessageAt: row.last_message_at || row.created_at || '',
    engine: normalizeEngineKind(row.engine),
    model: row.model || 'gemini-4-hydrogen-medium',
    tone: row.tone || '',
    instructions: row.instructions || '',
    memory: row.memory || '',
    pausedRoutines: normalizePausedRoutines(safeParseJson(row.paused_routines_json, [])),
    sandbox: Boolean(row.sandbox),
    skills: safeParseJson(row.skills_json, []),
    keywords: row.keywords || '',
    members: safeParseJson(row.members_json, []),
    agyConversationId: row.agy_conversation_id || null,
    clearedSeq: Number(row.cleared_seq || 0),
    custom: Boolean(row.custom),
    createdAt: row.created_at,
  };
}

function rowToMessage(row) {
  if (!row) return null;
  return {
    id: row.id,
    seq: Number(row.seq || 0),
    updatedSeq: Number(row.updated_seq || 0),
    threadId: row.thread_id,
    role: row.role,
    senderId: row.sender_id || null,
    type: row.type || 'text',
    text: row.text ?? '',
    meta: safeParseJson(row.meta_json, null),
    time: row.time || '',
    createdAt: row.created_at,
  };
}

function rowToClientToken(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    platform: row.platform || 'unknown',
    tokenPrefix: row.token_prefix || '',
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at || null,
    revokedAt: row.revoked_at || null,
    active: !row.revoked_at,
  };
}

function rowToDispatchRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    threadId: row.thread_id,
    botId: row.bot_id || null,
    status: row.status,
    summary: row.summary || '',
    tasks: safeParseJson(row.tasks_json, []),
    error: row.error || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToScheduledJob(row) {
  if (!row) return null;
  return {
    id: row.id,
    botId: row.bot_id,
    targetThreadId: row.target_thread_id || row.bot_id,
    title: row.title || '',
    prompt: row.prompt || '',
    scheduleKind: row.schedule_kind || 'daily',
    scheduleExpr: row.schedule_expr || '09:00',
    originalSchedule: row.original_schedule || '',
    enabled: Boolean(row.enabled),
    missedPolicy: row.missed_policy || 'skip',
    notifyPolicy: row.notify_policy || 'always',
    escalateToChief: Boolean(row.escalate_to_chief),
    timeoutMs: Number(row.timeout_ms || 600000),
    source: row.source || 'manual',
    sourceMeta: safeParseJson(row.source_meta_json, {}),
    nextRunAt: row.next_run_at || null,
    lastRunAt: row.last_run_at || null,
    lastStatus: row.last_status || '',
    lastError: row.last_error || '',
    lastDurationMs: Number(row.last_duration_ms || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToScheduledJobRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    jobId: row.job_id,
    botId: row.bot_id,
    targetThreadId: row.target_thread_id || row.bot_id,
    triggerType: row.trigger_type || 'schedule',
    slotKey: row.slot_key || '',
    status: row.status || 'running',
    suppressedSilent: Boolean(row.suppressed_silent),
    configSnapshot: safeParseJson(row.config_snapshot_json, {}),
    outputPreview: row.output_preview || '',
    outputMessageId: row.output_message_id || null,
    chiefMessageId: row.chief_message_id || null,
    error: row.error || '',
    durationMs: Number(row.duration_ms || 0),
    startedAt: row.started_at,
    finishedAt: row.finished_at || null,
  };
}

function rowToScheduledJobApproval(row) {
  if (!row) return null;
  return {
    id: row.id,
    jobId: row.job_id,
    runId: row.run_id,
    botId: row.bot_id,
    targetThreadId: row.target_thread_id || row.bot_id,
    summary: row.summary || '',
    payload: safeParseJson(row.payload_json, {}),
    status: row.status || 'pending',
    createdAt: row.created_at,
    resolvedAt: row.resolved_at || null,
  };
}

export function createDatabase(dataDir = resolveDataDir()) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'agy-bot.db');
  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS bots (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT 'bot',
      name TEXT NOT NULL,
      short TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT '',
      subtitle TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '#5EB5F7',
      bg1 TEXT NOT NULL DEFAULT '#1E3A5F',
      bg2 TEXT NOT NULL DEFAULT '#0F223A',
      avatar_url TEXT NOT NULL DEFAULT '',
      pinned INTEGER NOT NULL DEFAULT 0,
      unread INTEGER NOT NULL DEFAULT 0,
      last_time TEXT NOT NULL DEFAULT '',
      last_preview TEXT NOT NULL DEFAULT '',
      last_message_at TEXT NOT NULL DEFAULT '',
      engine TEXT NOT NULL DEFAULT 'acp',
      model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen-medium',
      tone TEXT NOT NULL DEFAULT '',
      instructions TEXT NOT NULL DEFAULT '',
      memory TEXT NOT NULL DEFAULT '',
      paused_routines_json TEXT NOT NULL DEFAULT '[]',
      sandbox INTEGER NOT NULL DEFAULT 1,
      skills_json TEXT NOT NULL DEFAULT '[]',
      keywords TEXT NOT NULL DEFAULT '',
      members_json TEXT NOT NULL DEFAULT '[]',
      agy_conversation_id TEXT,
      cleared_seq INTEGER NOT NULL DEFAULT 0,
      custom INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 100,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      role TEXT NOT NULL,
      sender_id TEXT,
      type TEXT NOT NULL DEFAULT 'text',
      text TEXT NOT NULL DEFAULT '',
      meta_json TEXT,
      time TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      seq INTEGER NOT NULL DEFAULT 0,
      updated_seq INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_messages_thread_created
      ON messages (thread_id, created_at);

    CREATE TABLE IF NOT EXISTS dispatch_runs (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      bot_id TEXT,
      status TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      tasks_json TEXT NOT NULL DEFAULT '[]',
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_dispatch_runs_thread
      ON dispatch_runs (thread_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS active_interactive_runs (
      run_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      bot_id TEXT NOT NULL,
      bot_name TEXT NOT NULL DEFAULT '',
      started_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS client_tokens (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'unknown',
      token_hash TEXT NOT NULL UNIQUE,
      token_prefix TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      last_seen_at TEXT,
      revoked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS pairing_codes (
      id TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      consumed_at TEXT,
      consumed_by_token_id TEXT
    );

    CREATE TABLE IF NOT EXISTS bot_sessions (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      agy_conversation_id TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      context_used INTEGER NOT NULL DEFAULT 0,
      context_window INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS group_bot_sessions (
      group_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      bot_id TEXT NOT NULL,
      agy_conversation_id TEXT,
      last_synced_seq INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (group_id, session_id, bot_id)
    );

    CREATE TABLE IF NOT EXISTS permission_grants (
      id TEXT PRIMARY KEY,
      signature TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'global',
      scope_id TEXT NOT NULL DEFAULT '',
      tool_name TEXT NOT NULL DEFAULT '',
      display_label TEXT NOT NULL DEFAULT '',
      match_kind TEXT NOT NULL DEFAULT 'cmd',
      sample_detail TEXT NOT NULL DEFAULT '',
      hit_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      last_used_at TEXT,
      UNIQUE(signature, scope, scope_id)
    );

    CREATE TABLE IF NOT EXISTS scheduled_jobs (
      id TEXT PRIMARY KEY,
      bot_id TEXT NOT NULL,
      target_thread_id TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      prompt TEXT NOT NULL,
      schedule_kind TEXT NOT NULL DEFAULT 'daily',
      schedule_expr TEXT NOT NULL DEFAULT '09:00',
      original_schedule TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      missed_policy TEXT NOT NULL DEFAULT 'skip',
      notify_policy TEXT NOT NULL DEFAULT 'always',
      escalate_to_chief INTEGER NOT NULL DEFAULT 0,
      timeout_ms INTEGER NOT NULL DEFAULT 600000,
      source TEXT NOT NULL DEFAULT 'manual',
      source_meta_json TEXT NOT NULL DEFAULT '{}',
      next_run_at TEXT,
      last_run_at TEXT,
      last_status TEXT NOT NULL DEFAULT '',
      last_error TEXT NOT NULL DEFAULT '',
      last_duration_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_bot
      ON scheduled_jobs (bot_id, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_due
      ON scheduled_jobs (enabled, next_run_at);

    CREATE TABLE IF NOT EXISTS scheduled_job_runs (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL,
      bot_id TEXT NOT NULL,
      target_thread_id TEXT NOT NULL DEFAULT '',
      trigger_type TEXT NOT NULL DEFAULT 'schedule',
      slot_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'running',
      suppressed_silent INTEGER NOT NULL DEFAULT 0,
      config_snapshot_json TEXT NOT NULL DEFAULT '{}',
      output_preview TEXT NOT NULL DEFAULT '',
      output_message_id TEXT,
      chief_message_id TEXT,
      error TEXT NOT NULL DEFAULT '',
      duration_ms INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      UNIQUE(job_id, slot_key)
    );

    CREATE INDEX IF NOT EXISTS idx_scheduled_job_runs_job_started
      ON scheduled_job_runs (job_id, started_at DESC);

    CREATE TABLE IF NOT EXISTS scheduled_job_approvals (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL,
      run_id TEXT NOT NULL,
      bot_id TEXT NOT NULL,
      target_thread_id TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_scheduled_job_approvals_status
      ON scheduled_job_approvals (status, created_at DESC);
  `);

  const botCols = db.prepare('PRAGMA table_info(bots)').all();
  if (!botCols.some((c) => c.name === 'avatar_url')) {
    db.exec("ALTER TABLE bots ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''");
  }
  if (!botCols.some((c) => c.name === 'last_message_at')) {
    db.exec("ALTER TABLE bots ADD COLUMN last_message_at TEXT NOT NULL DEFAULT ''");
    db.exec(`
      UPDATE bots
      SET last_message_at = COALESCE(
        (SELECT MAX(created_at) FROM messages WHERE messages.thread_id = bots.id),
        created_at
      )
      WHERE last_message_at = ''
    `);
  }
  if (!botCols.some((c) => c.name === 'cleared_seq')) {
    db.exec('ALTER TABLE bots ADD COLUMN cleared_seq INTEGER NOT NULL DEFAULT 0');
  }
  if (!botCols.some((c) => c.name === 'instructions')) {
    db.exec("ALTER TABLE bots ADD COLUMN instructions TEXT NOT NULL DEFAULT ''");
  }
  if (!botCols.some((c) => c.name === 'memory')) {
    db.exec("ALTER TABLE bots ADD COLUMN memory TEXT NOT NULL DEFAULT ''");
  }
  if (!botCols.some((c) => c.name === 'paused_routines_json')) {
    db.exec("ALTER TABLE bots ADD COLUMN paused_routines_json TEXT NOT NULL DEFAULT '[]'");
  }

  const gbsCols = db.prepare('PRAGMA table_info(group_bot_sessions)').all();
  if (!gbsCols.some((c) => c.name === 'last_synced_seq')) {
    db.exec('ALTER TABLE group_bot_sessions ADD COLUMN last_synced_seq INTEGER NOT NULL DEFAULT 0');
  }

  const msgCols = db.prepare('PRAGMA table_info(messages)').all();
  if (!msgCols.some((c) => c.name === 'seq')) {
    db.exec('ALTER TABLE messages ADD COLUMN seq INTEGER NOT NULL DEFAULT 0');
  }
  if (!msgCols.some((c) => c.name === 'updated_seq')) {
    db.exec('ALTER TABLE messages ADD COLUMN updated_seq INTEGER NOT NULL DEFAULT 0');
  }
  if (!msgCols.some((c) => c.name === 'session_id')) {
    db.exec('ALTER TABLE messages ADD COLUMN session_id TEXT');
  }

  // Initialize and backfill monotonic global sync sequence (immune to SQLite VACUUM rowid renumbering)
  const storedSeqRow = db.prepare("SELECT value_json FROM app_settings WHERE key = 'sync_seq'").get();
  const storedSeqParsed = storedSeqRow ? Number(safeParseJson(storedSeqRow.value_json, 0)) : 0;
  const maxMsgSeqRow = db
    .prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq, COALESCE(MAX(updated_seq), 0) AS max_upd FROM messages')
    .get();
  const maxClearedRow = db.prepare('SELECT COALESCE(MAX(cleared_seq), 0) AS max_clr FROM bots').get();
  let currentSyncSeq = Math.max(
    Number.isFinite(storedSeqParsed) && storedSeqParsed > 0 ? Math.floor(storedSeqParsed) : 0,
    Number(maxMsgSeqRow?.max_seq || 0),
    Number(maxMsgSeqRow?.max_upd || 0),
    Number(maxClearedRow?.max_clr || 0)
  );

  const unsequencedRows = db.prepare('SELECT id FROM messages WHERE seq = 0 ORDER BY rowid ASC').all();
  if (unsequencedRows.length > 0) {
    const stmtBackfill = db.prepare('UPDATE messages SET seq = ?, updated_seq = ? WHERE id = ?');
    db.exec('BEGIN');
    try {
      for (const row of unsequencedRows) {
        currentSyncSeq += 1;
        stmtBackfill.run(currentSyncSeq, currentSyncSeq, row.id);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  // Ensure any row with seq > 0 but updated_seq = 0 is aligned
  db.exec('UPDATE messages SET updated_seq = seq WHERE seq > 0 AND updated_seq = 0');

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_seq
      ON messages (seq) WHERE seq > 0;
    CREATE INDEX IF NOT EXISTS idx_messages_thread_seq
      ON messages (thread_id, seq);
    CREATE INDEX IF NOT EXISTS idx_messages_thread_session_seq
      ON messages (thread_id, session_id, seq);
    CREATE INDEX IF NOT EXISTS idx_messages_updated_seq
      ON messages (updated_seq);
    CREATE INDEX IF NOT EXISTS idx_bot_sessions_bot
      ON bot_sessions (bot_id, is_active DESC, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_client_tokens_hash
      ON client_tokens (token_hash);
    CREATE INDEX IF NOT EXISTS idx_pairing_codes_expires
      ON pairing_codes (expires_at);
  `);

  // Heal stale auto-generated group role/subtitle counts on startup (preserving custom descriptions).
  const existingGroups = db.prepare("SELECT id, role, subtitle, members_json FROM bots WHERE kind = 'group'").all();
  for (const grpRow of existingGroups) {
    const members = safeParseJson(grpRow.members_json, []);
    const countLabel = `${Array.isArray(members) ? members.length : 0} members`;
    const nextRole = isAutoOrEmptyGroupSubtitle(grpRow.role) ? countLabel : grpRow.role;
    const nextSubtitle = isAutoOrEmptyGroupSubtitle(grpRow.subtitle) ? countLabel : grpRow.subtitle;
    if (nextRole !== grpRow.role || nextSubtitle !== grpRow.subtitle) {
      db.prepare('UPDATE bots SET role = ?, subtitle = ? WHERE id = ?').run(nextRole, nextSubtitle, grpRow.id);
    }
  }

  const stmtCountBots = db.prepare('SELECT COUNT(*) AS cnt FROM bots');
  const stmtListEntities = db.prepare(`
    SELECT * FROM bots
    ORDER BY
      pinned DESC,
      CASE kind WHEN 'chief' THEN 0 WHEN 'bot' THEN 1 ELSE 2 END ASC,
      COALESCE(NULLIF(last_message_at, ''), created_at) DESC,
      sort_order ASC,
      created_at ASC
  `);
  const stmtGetEntity = db.prepare('SELECT * FROM bots WHERE id = ?');
  const stmtInsertBot = db.prepare(`
    INSERT INTO bots (
      id, kind, name, short, role, subtitle, color, bg1, bg2, avatar_url,
      pinned, unread, last_time, last_preview, last_message_at, engine, model, tone,
      instructions, memory, paused_routines_json,
      sandbox, skills_json, keywords, members_json, agy_conversation_id,
      custom, sort_order, created_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?
    )
  `);
  const stmtDeleteBot = db.prepare('DELETE FROM bots WHERE id = ?');
  const stmtDeleteBotSessions = db.prepare('DELETE FROM bot_sessions WHERE bot_id = ?');
  const stmtDeleteThreadMessages = db.prepare('DELETE FROM messages WHERE thread_id = ?');
  const stmtMarkRead = db.prepare('UPDATE bots SET unread = 0 WHERE id = ?');
  const stmtResetConversation = db.prepare('UPDATE bots SET agy_conversation_id = NULL WHERE id = ?');

  const stmtInsertMessage = db.prepare(`
    INSERT INTO messages (id, thread_id, role, sender_id, type, text, meta_json, time, created_at, seq, updated_seq, session_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtGetMessage = db.prepare('SELECT * FROM messages WHERE id = ?');
  const stmtGetMessageSeqById = db.prepare('SELECT seq FROM messages WHERE thread_id = ? AND id = ?');
  const stmtGetThreadSeqStats = db.prepare(
    'SELECT COUNT(*) AS cnt, MIN(seq) AS min_seq, MAX(seq) AS max_seq FROM messages WHERE thread_id = ? AND session_id = ?'
  );
  const stmtUpdateThreadPreview = db.prepare(
    'UPDATE bots SET last_time = ?, last_preview = ?, last_message_at = ? WHERE id = ?'
  );
  const stmtIncrementUnread = db.prepare(
    'UPDATE bots SET unread = unread + 1 WHERE id = ?'
  );

  const stmtInsertDispatchRun = db.prepare(`
    INSERT INTO dispatch_runs (id, thread_id, bot_id, status, summary, tasks_json, error, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtGetDispatchRun = db.prepare('SELECT * FROM dispatch_runs WHERE id = ?');

  const stmtGetSetting = db.prepare('SELECT value_json FROM app_settings WHERE key = ?');
  const stmtSetSetting = db.prepare(`
    INSERT INTO app_settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_at = excluded.updated_at
  `);

  function persistSyncSeq(val) {
    stmtSetSetting.run('sync_seq', JSON.stringify(val), new Date().toISOString());
  }

  if (currentSyncSeq > storedSeqParsed) {
    persistSyncSeq(currentSyncSeq);
  }

  function nextSyncSeq() {
    currentSyncSeq += 1;
    persistSyncSeq(currentSyncSeq);
    return currentSyncSeq;
  }

  function getSyncCursor() {
    return currentSyncSeq;
  }

  const stmtInsertClientToken = db.prepare(`
    INSERT INTO client_tokens (id, name, platform, token_hash, token_prefix, created_at, last_seen_at, revoked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
  `);
  const stmtGetClientTokenById = db.prepare('SELECT * FROM client_tokens WHERE id = ?');
  const stmtFindActiveTokenByHash = db.prepare(
    'SELECT * FROM client_tokens WHERE token_hash = ? AND revoked_at IS NULL'
  );
  const stmtListClientTokens = db.prepare(
    'SELECT * FROM client_tokens ORDER BY (revoked_at IS NOT NULL) ASC, created_at DESC'
  );
  const stmtTouchClientToken = db.prepare('UPDATE client_tokens SET last_seen_at = ? WHERE id = ?');
  const stmtRevokeClientToken = db.prepare(
    'UPDATE client_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL'
  );

  const stmtInsertPairingCode = db.prepare(`
    INSERT INTO pairing_codes (id, code_hash, label, created_at, expires_at, consumed_at, consumed_by_token_id)
    VALUES (?, ?, ?, ?, ?, NULL, NULL)
  `);
  const stmtPrunePairingCodes = db.prepare(
    'DELETE FROM pairing_codes WHERE expires_at <= ? OR consumed_at IS NOT NULL'
  );
  const stmtGetPairingCodeByHash = db.prepare('SELECT * FROM pairing_codes WHERE code_hash = ?');
  const stmtConsumePairingCode = db.prepare(
    'UPDATE pairing_codes SET consumed_at = ?, consumed_by_token_id = ? WHERE id = ? AND consumed_at IS NULL'
  );

  function seedIfEmpty() {
    const row = stmtCountBots.get();
    if (Number(row?.cnt || 0) > 0) return;

    const baseTime = Date.now() - 60_000;
    let msgOffset = 0;

    db.exec('BEGIN');
    try {
      INITIAL_BOTS.forEach((bot, idx) => {
        const createdAt = new Date(baseTime + idx * 1000).toISOString();
        stmtInsertBot.run(
          bot.id,
          bot.kind || 'bot',
          bot.name,
          makeShortLabel(bot.name, bot.short),
          bot.role || '',
          bot.subtitle || '',
          bot.color || '#5EB5F7',
          bot.bg1 || '#1E3A5F',
          bot.bg2 || '#0F223A',
          String(bot.avatarUrl || '').trim(),
          toIntBool(bot.pinned, 0),
          Number(bot.unread || 0),
          bot.lastTime || nowHHMM(),
          bot.lastPreview || '',
          bot.lastMessageAt || createdAt,
          normalizeEngineKind(bot.engine),
          bot.model || 'gemini-4-neon-medium',
          bot.tone || '',
          String(bot.instructions || '').trim(),
          String(bot.memory || '').trim(),
          JSON.stringify(normalizePausedRoutines(bot.pausedRoutines)),
          toIntBool(bot.sandbox, 1),
          JSON.stringify(Array.isArray(bot.skills) ? bot.skills : []),
          bot.keywords || '',
          JSON.stringify(Array.isArray(bot.members) ? bot.members : []),
          bot.agyConversationId || null,
          toIntBool(bot.custom, 0),
          idx,
          createdAt
        );

        const seedMsgs = Array.isArray(bot.messages) ? bot.messages : [];
        seedMsgs.forEach((m) => {
          msgOffset += 1;
          const mCreatedAt = new Date(baseTime + msgOffset * 1000).toISOString();
          const seq = nextSyncSeq();
          stmtInsertMessage.run(
            m.id || `seed_${bot.id}_${msgOffset}`,
            bot.id,
            m.role || 'bot',
            m.senderId ?? (m.role === 'user' ? null : bot.id),
            m.type || 'text',
            m.text || '',
            m.meta ? JSON.stringify(m.meta) : null,
            m.time || bot.lastTime || nowHHMM(),
            mCreatedAt,
            seq,
            seq,
            null
          );
        });
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    for (const bot of INITIAL_BOTS) {
      if (bot.kind !== 'group') {
        try {
          writeBotPromptFile(dataDir, bot);
        } catch {
          // Best-effort prompt snapshot during seed
        }
      }
    }
  }

  seedIfEmpty();

  function ensureActiveSession(threadId) {
    const tid = String(threadId);
    let row = db
      .prepare('SELECT * FROM bot_sessions WHERE bot_id = ? AND is_active = 1 LIMIT 1')
      .get(tid);
    if (!row) {
      const botRow = stmtGetEntity.get(tid);
      const nowIso = new Date().toISOString();
      const sessId = `sess_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const firstUser = db
        .prepare("SELECT text FROM messages WHERE thread_id = ? AND session_id IS NULL AND role = 'user' ORDER BY seq ASC LIMIT 1")
        .get(tid);
      const title = firstUser?.text ? formatPreview(firstUser.text, 64) : '';
      const createdAt = botRow?.created_at || nowIso;
      const updatedAt = botRow?.last_message_at || nowIso;
      db.prepare(`
        INSERT INTO bot_sessions (id, bot_id, title, agy_conversation_id, is_active, context_used, context_window, created_at, updated_at)
        VALUES (?, ?, ?, ?, 1, 0, 0, ?, ?)
      `).run(sessId, tid, title, botRow?.agy_conversation_id || null, createdAt, updatedAt);
      db.prepare('UPDATE messages SET session_id = ? WHERE thread_id = ? AND session_id IS NULL').run(sessId, tid);
      row = db.prepare('SELECT * FROM bot_sessions WHERE id = ?').get(sessId);
    } else {
      db.prepare('UPDATE messages SET session_id = ? WHERE thread_id = ? AND session_id IS NULL').run(row.id, tid);
    }
    return row;
  }

  // Ensure every existing bot/group has an active session owning legacy messages
  for (const row of db.prepare('SELECT id FROM bots').all()) {
    ensureActiveSession(row.id);
  }

  function getSetting(key, fallback = null) {
    if (!key) return fallback;
    const row = stmtGetSetting.get(String(key));
    if (!row) return fallback;
    return safeParseJson(row.value_json, fallback);
  }

  function setSetting(key, value) {
    if (!key) throw new Error('Setting key is required');
    const nowIso = new Date().toISOString();
    stmtSetSetting.run(String(key), JSON.stringify(value ?? null), nowIso);
    return getSetting(key);
  }

  function runLegacyBlufToneMigrationOnce() {
    const migrationKey = 'migration_strip_legacy_bluf_tone_v1';
    if (getSetting(migrationKey, null) === '1') return;

    const replacements = [
      ['Direct, practical, conclusions first, no fluff.', 'Clear, practical, and natural.'],
      ['结论先行，聚焦事实与可执行建议。', '清晰自然，聚焦事实与实用建议。'],
      ['结论先行，聚焦本领域事实与可执行建议。', '清晰自然，聚焦本领域事实与实用建议。'],
    ];

    const allBots = db.prepare("SELECT id, tone FROM bots WHERE kind != 'group'").all();
    const stmtUpdateToneAndReset = db.prepare('UPDATE bots SET tone = ?, agy_conversation_id = NULL WHERE id = ?');
    const stmtResetActiveSessionAcp = db.prepare(
      'UPDATE bot_sessions SET agy_conversation_id = NULL WHERE bot_id = ? AND is_active = 1'
    );
    const stmtClearBotGroupSessions = db.prepare('DELETE FROM group_bot_sessions WHERE bot_id = ?');

    const changedIds = [];
    db.exec('BEGIN');
    try {
      for (const row of allBots) {
        const prevTone = String(row.tone || '');
        if (!prevTone) continue;
        let nextTone = prevTone;
        for (const [legacyText, replacementText] of replacements) {
          if (nextTone.includes(legacyText)) {
            nextTone = nextTone.split(legacyText).join(replacementText);
          }
        }
        if (nextTone !== prevTone) {
          stmtUpdateToneAndReset.run(nextTone, row.id);
          stmtResetActiveSessionAcp.run(row.id);
          stmtClearBotGroupSessions.run(row.id);
          changedIds.push(row.id);
        }
      }
      stmtSetSetting.run(migrationKey, JSON.stringify('1'), new Date().toISOString());
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    if (changedIds.length > 0) {
      const activeLang = getSetting('ui_lang', 'en') === 'zh' ? 'zh' : 'en';
      for (const id of changedIds) {
        try {
          const updatedBot = rowToEntity(stmtGetEntity.get(id));
          if (updatedBot) writeBotPromptFile(dataDir, updatedBot, activeLang);
        } catch {
          // Best-effort prompt snapshot refresh
        }
      }
    }
  }

  runLegacyBlufToneMigrationOnce();

  function runLegacyUploadPathsMigrationOnce() {
    const migrationKey = 'migration_rewrite_legacy_upload_paths_v1';
    if (getSetting(migrationKey, null) === '1') return;

    const currentUploadsDir = path.join(dataDir, 'uploads');
    const legacyUploadsDir = path.join(resolveLegacyPluginDataDir(), 'uploads');
    const legacySidecarRe =
      /(?:^|[\\/])sidecar_data[\\/]agy-bot[\\/]client[\\/]data[\\/]uploads[\\/]([^\\/]+)$/i;

    const extractLegacyUploadBasename = (rawPath) => {
      const p = String(rawPath || '').trim();
      if (!p) return null;
      const m = p.match(legacySidecarRe);
      let base = m ? m[1] : null;
      if (!base) {
        const prefix = `${legacyUploadsDir}${path.sep}`;
        const prefixPosix = `${legacyUploadsDir.replace(/\\/g, '/')}/`;
        if (p.startsWith(prefix)) base = p.slice(prefix.length);
        else if (p.startsWith(prefixPosix)) base = p.slice(prefixPosix.length);
      }
      if (!base || !/^[a-zA-Z0-9._-]+$/.test(base) || base.includes('..')) {
        return null;
      }
      return base;
    };

    const candidateRows = db
      .prepare("SELECT id, meta_json FROM messages WHERE meta_json IS NOT NULL AND meta_json LIKE '%attachments%'")
      .all();
    const stmtUpdateMeta = db.prepare('UPDATE messages SET meta_json = ? WHERE id = ?');

    db.exec('BEGIN');
    try {
      for (const row of candidateRows) {
        const meta = safeParseJson(row.meta_json, null);
        if (!meta || !Array.isArray(meta.attachments)) continue;
        let rowChanged = false;
        for (const att of meta.attachments) {
          if (!att || typeof att.path !== 'string') continue;
          const basename = extractLegacyUploadBasename(att.path);
          if (!basename) continue;
          const candidatePath = path.join(currentUploadsDir, basename);
          if (!fs.existsSync(candidatePath) && fs.existsSync(att.path)) {
            try {
              fs.mkdirSync(currentUploadsDir, { recursive: true });
              fs.copyFileSync(att.path, candidatePath);
            } catch {
              // Best-effort copy when old path still exists on disk
            }
          }
          if (candidatePath !== att.path && (fs.existsSync(candidatePath) || !fs.existsSync(att.path))) {
            att.path = candidatePath;
            rowChanged = true;
          }
        }
        if (rowChanged) {
          stmtUpdateMeta.run(JSON.stringify(meta), row.id);
        }
      }
      stmtSetSetting.run(migrationKey, JSON.stringify('1'), new Date().toISOString());
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  runLegacyUploadPathsMigrationOnce();

  function listEntities() {
    return stmtListEntities.all().map(rowToEntity);
  }

  function getEntity(id) {
    if (!id) return null;
    return rowToEntity(stmtGetEntity.get(String(id)));
  }

  function sanitizeGroupMembers(memberIds = []) {
    const validIds = new Set(
      listEntities()
        .filter((e) => e.kind !== 'group')
        .map((e) => e.id)
    );
    const seen = new Set();
    const out = [];
    for (const rawId of Array.isArray(memberIds) ? memberIds : []) {
      const id = String(rawId || '').trim();
      if (id && validIds.has(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }

  function createBot(input = {}) {
    const kind = input.kind === 'group' ? 'group' : input.kind === 'chief' ? 'chief' : 'bot';
    const cleanName = String(input.name || '').trim();
    if (!cleanName) {
      throw new Error(kind === 'group' ? 'Group name is required' : 'Bot name is required');
    }

    const existingCount = Number(stmtCountBots.get()?.cnt || 0);
    const palette = CUSTOM_BOT_PALETTES[existingCount % CUSTOM_BOT_PALETTES.length];
    const idPrefix = kind === 'group' ? 'grp' : 'custom';
    const id =
      String(input.id || '').trim() ||
      `${idPrefix}_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
    const short = makeShortLabel(cleanName, input.short);
    const cleanEngine = normalizeEngineKind(input.engine);
    const cleanModel =
      input.model !== undefined
        ? String(input.model).trim()
        : cleanEngine === 'local'
          ? ''
          : 'gemini-4-hydrogen-medium';
    const members = kind === 'group' ? sanitizeGroupMembers(input.members) : [];
    const role =
      kind === 'group'
        ? isAutoOrEmptyGroupSubtitle(input.role)
          ? `${members.length} members`
          : String(input.role).trim()
        : String(input.role || 'Domain Specialist').trim();
    const subtitle =
      kind === 'group'
        ? isAutoOrEmptyGroupSubtitle(input.subtitle)
          ? `${members.length} members`
          : String(input.subtitle).trim()
        : String(input.subtitle || `Online · ${role}`).trim();
    const createdAt = input.createdAt || new Date().toISOString();
    const time = input.lastTime || nowHHMM();

    stmtInsertBot.run(
      id,
      kind,
      cleanName,
      short,
      role,
      subtitle,
      input.color || palette[0],
      input.bg1 || palette[1],
      input.bg2 || palette[2],
      String(input.avatarUrl || '').trim(),
      toIntBool(input.pinned, 0),
      Number(input.unread ?? 0),
      time,
      input.lastPreview || (kind === 'group' ? `${cleanName} created` : `${cleanName} ready`),
      input.lastMessageAt || createdAt,
      cleanEngine,
      cleanModel,
      String(input.tone || '').trim(),
      String(input.instructions || '').trim(),
      String(input.memory || '').trim(),
      JSON.stringify(normalizePausedRoutines(input.pausedRoutines)),
      toIntBool(input.sandbox, 1),
      JSON.stringify(Array.isArray(input.skills) ? input.skills : []),
      String(input.keywords ?? cleanName).trim(),
      JSON.stringify(members),
      input.agyConversationId || null,
      toIntBool(input.custom, 1),
      existingCount + 10,
      createdAt
    );

    if (kind === 'bot') {
      const board = getEntity('grp_board');
      if (board && !board.members.includes(id)) {
        const nextMembers = [...board.members, id];
        updateBot('grp_board', {
          members: nextMembers,
          role: `${nextMembers.length} members`,
          subtitle: `${nextMembers.length} members`,
        });
      }
    }

    return getEntity(id);
  }

  function createGroup(input = {}) {
    return createBot({
      ...input,
      kind: 'group',
      custom: 1,
    });
  }

  function updateBot(id, patch = {}) {
    const existing = getEntity(id);
    if (!existing) return null;

    const sets = [];
    const values = [];

    const mapSimple = [
      ['kind', 'kind'],
      ['name', 'name'],
      ['short', 'short'],
      ['role', 'role'],
      ['subtitle', 'subtitle'],
      ['color', 'color'],
      ['bg1', 'bg1'],
      ['bg2', 'bg2'],
      ['avatarUrl', 'avatar_url'],
      ['lastTime', 'last_time'],
      ['lastPreview', 'last_preview'],
      ['lastMessageAt', 'last_message_at'],
      ['model', 'model'],
      ['tone', 'tone'],
      ['instructions', 'instructions'],
      ['memory', 'memory'],
      ['keywords', 'keywords'],
    ];

    for (const [jsKey, colName] of mapSimple) {
      if (Object.prototype.hasOwnProperty.call(patch, jsKey) && patch[jsKey] !== undefined) {
        sets.push(`${colName} = ?`);
        values.push(String(patch[jsKey]));
      }
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'engine') && patch.engine !== undefined) {
      sets.push('engine = ?');
      const nextEngine =
        id === 'chief' || existing.kind === 'chief' ? 'acp' : normalizeEngineKind(patch.engine);
      values.push(nextEngine);
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'pinned') && patch.pinned !== undefined) {
      sets.push('pinned = ?');
      values.push(toIntBool(patch.pinned, 0));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'sandbox') && patch.sandbox !== undefined) {
      sets.push('sandbox = ?');
      values.push(toIntBool(patch.sandbox, 1));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'custom') && patch.custom !== undefined) {
      sets.push('custom = ?');
      values.push(toIntBool(patch.custom, 0));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'unread') && patch.unread !== undefined) {
      sets.push('unread = ?');
      values.push(Math.max(0, Number(patch.unread) || 0));
    } else if (typeof patch.unreadDelta === 'number' && patch.unreadDelta !== 0) {
      sets.push('unread = MAX(0, unread + ?)');
      values.push(patch.unreadDelta);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'skills') && patch.skills !== undefined) {
      sets.push('skills_json = ?');
      values.push(JSON.stringify(Array.isArray(patch.skills) ? patch.skills : []));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'pausedRoutines') && patch.pausedRoutines !== undefined) {
      sets.push('paused_routines_json = ?');
      values.push(JSON.stringify(normalizePausedRoutines(patch.pausedRoutines)));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'members') && patch.members !== undefined) {
      const cleanMembers = existing.kind === 'group' ? sanitizeGroupMembers(patch.members) : [];
      sets.push('members_json = ?');
      values.push(JSON.stringify(cleanMembers));
      if (existing.kind === 'group') {
        const countLabel = `${cleanMembers.length} members`;
        if (!Object.prototype.hasOwnProperty.call(patch, 'role') || patch.role === undefined) {
          sets.push('role = ?');
          values.push(countLabel);
        }
        if (
          (!Object.prototype.hasOwnProperty.call(patch, 'subtitle') || patch.subtitle === undefined) &&
          isAutoOrEmptyGroupSubtitle(existing.subtitle)
        ) {
          sets.push('subtitle = ?');
          values.push(countLabel);
        }
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'agyConversationId')) {
      sets.push('agy_conversation_id = ?');
      values.push(patch.agyConversationId ? String(patch.agyConversationId) : null);
    }

    if (sets.length === 0) return existing;

    values.push(String(id));
    db.prepare(`UPDATE bots SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    if (Object.prototype.hasOwnProperty.call(patch, 'agyConversationId')) {
      const activeSess = ensureActiveSession(id);
      if (activeSess) {
        db.prepare('UPDATE bot_sessions SET agy_conversation_id = ?, updated_at = ? WHERE id = ?').run(
          patch.agyConversationId ? String(patch.agyConversationId) : null,
          new Date().toISOString(),
          activeSess.id
        );
      }
    }
    return getEntity(id);
  }

  function deleteBot(id) {
    const existing = getEntity(id);
    if (!existing || existing.id === 'chief' || existing.kind === 'chief') return false;

    db.exec('BEGIN');
    try {
      stmtDeleteThreadMessages.run(existing.id);
      stmtDeleteBotSessions.run(existing.id);
      db.prepare('DELETE FROM group_bot_sessions WHERE group_id = ? OR bot_id = ?').run(existing.id, existing.id);
      db.prepare("DELETE FROM permission_grants WHERE scope = 'thread' AND scope_id = ?").run(existing.id);
      db.prepare('DELETE FROM scheduled_job_approvals WHERE bot_id = ? OR target_thread_id = ?').run(existing.id, existing.id);
      db.prepare('DELETE FROM scheduled_job_runs WHERE bot_id = ?').run(existing.id);
      db.prepare('DELETE FROM scheduled_jobs WHERE bot_id = ?').run(existing.id);
      if (existing.kind === 'group') {
        db.prepare('UPDATE scheduled_jobs SET target_thread_id = bot_id WHERE target_thread_id = ?').run(existing.id);
      }
      const res = stmtDeleteBot.run(existing.id);

      if (existing.kind !== 'group') {
        const groups = db.prepare("SELECT * FROM bots WHERE kind = 'group'").all();
        for (const grpRow of groups) {
          const members = safeParseJson(grpRow.members_json, []);
          if (members.includes(existing.id)) {
            const nextMembers = members.filter((m) => m !== existing.id);
            const countLabel = `${nextMembers.length} members`;
            const nextSubtitle = isAutoOrEmptyGroupSubtitle(grpRow.subtitle)
              ? countLabel
              : grpRow.subtitle;
            db.prepare('UPDATE bots SET members_json = ?, role = ?, subtitle = ? WHERE id = ?').run(
              JSON.stringify(nextMembers),
              countLabel,
              nextSubtitle,
              grpRow.id
            );
          }
        }
      }

      db.exec('COMMIT');
      return Number(res?.changes || 0) > 0;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  function resolveCursorSeq(threadId, rawCursor, label = 'cursor') {
    const clean = String(rawCursor ?? '').trim();
    if (!clean) return null;
    if (/^\d+$/.test(clean)) {
      const num = Number(clean);
      if (!Number.isSafeInteger(num) || num <= 0) {
        const err = new Error(`Invalid ${label} cursor`);
        err.statusCode = 400;
        throw err;
      }
      return num;
    }
    const found = stmtGetMessageSeqById.get(String(threadId), clean);
    if (!found || !Number(found.seq)) {
      const err = new Error(`Unknown ${label} cursor for thread`);
      err.statusCode = 400;
      throw err;
    }
    return Number(found.seq);
  }

  function getMessagesPage(threadId, opts = {}) {
    const tid = String(threadId);
    const hasBefore = opts?.before !== undefined && opts?.before !== null && String(opts.before).trim() !== '';
    const hasAfter = opts?.after !== undefined && opts?.after !== null && String(opts.after).trim() !== '';
    if (hasBefore && hasAfter) {
      const err = new Error('Cannot specify both before and after cursors');
      err.statusCode = 400;
      throw err;
    }

    const defaultLimit = hasBefore || hasAfter ? 50 : 200;
    const rawLimit = opts?.limit !== undefined && opts?.limit !== null && opts?.limit !== '' ? Number(opts.limit) : defaultLimit;
    if (!Number.isFinite(rawLimit) || rawLimit < 1) {
      const err = new Error('limit must be a positive integer');
      err.statusCode = 400;
      throw err;
    }
    const limit = Math.max(1, Math.min(500, Math.floor(rawLimit)));

    const activeSession = opts?.sessionId
      ? { id: String(opts.sessionId) }
      : ensureActiveSession(tid);
    const sid = activeSession.id;
    const stats = stmtGetThreadSeqStats.get(tid, sid);
    const latestSeq = Number(stats?.max_seq || 0);

    let rows = [];
    let hasMoreBefore = false;
    let hasMoreAfter = false;

    if (hasBefore) {
      const beforeSeq = resolveCursorSeq(tid, opts.before, 'before');
      const fetched = db
        .prepare('SELECT * FROM messages WHERE thread_id = ? AND session_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?')
        .all(tid, sid, beforeSeq, limit + 1);
      hasMoreBefore = fetched.length > limit;
      rows = (hasMoreBefore ? fetched.slice(0, limit) : fetched).reverse();
      hasMoreAfter = Boolean(
        db.prepare('SELECT 1 FROM messages WHERE thread_id = ? AND session_id = ? AND seq >= ? LIMIT 1').get(tid, sid, beforeSeq)
      );
    } else if (hasAfter) {
      const afterSeq = resolveCursorSeq(tid, opts.after, 'after');
      const fetched = db
        .prepare('SELECT * FROM messages WHERE thread_id = ? AND session_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?')
        .all(tid, sid, afterSeq, limit + 1);
      hasMoreAfter = fetched.length > limit;
      rows = hasMoreAfter ? fetched.slice(0, limit) : fetched;
      hasMoreBefore = Boolean(
        db.prepare('SELECT 1 FROM messages WHERE thread_id = ? AND session_id = ? AND seq <= ? LIMIT 1').get(tid, sid, afterSeq)
      );
    } else {
      const fetched = db
        .prepare('SELECT * FROM messages WHERE thread_id = ? AND session_id = ? ORDER BY seq DESC LIMIT ?')
        .all(tid, sid, limit + 1);
      hasMoreBefore = fetched.length > limit;
      rows = (hasMoreBefore ? fetched.slice(0, limit) : fetched).reverse();
      hasMoreAfter = false;
    }

    const messages = rows.map(rowToMessage);
    return {
      messages,
      hasMoreBefore,
      hasMoreAfter,
      oldestCursor: messages.length ? String(messages[0].seq) : null,
      newestCursor: messages.length ? String(messages[messages.length - 1].seq) : null,
      latestSeq,
    };
  }

  function getThreadMeta(threadId, loadedMessages = null) {
    const tid = String(threadId);
    const activeSession = ensureActiveSession(tid);
    const stats = stmtGetThreadSeqStats.get(tid, activeSession.id);
    const totalCount = Number(stats?.cnt || 0);
    const minSeq = stats?.min_seq != null ? Number(stats.min_seq) : null;
    const maxSeq = stats?.max_seq != null ? Number(stats.max_seq) : 0;

    if (Array.isArray(loadedMessages)) {
      const oldestLoadedSeq = loadedMessages.length ? Number(loadedMessages[0].seq || 0) : null;
      const newestLoadedSeq = loadedMessages.length
        ? Number(loadedMessages[loadedMessages.length - 1].seq || 0)
        : null;
      const hasMoreBefore =
        loadedMessages.length > 0
          ? Boolean(minSeq !== null && oldestLoadedSeq !== null && minSeq < oldestLoadedSeq)
          : totalCount > 0;
      return {
        totalCount,
        hasMoreBefore,
        oldestCursor: oldestLoadedSeq ? String(oldestLoadedSeq) : null,
        newestCursor: newestLoadedSeq ? String(newestLoadedSeq) : null,
        latestSeq: maxSeq,
      };
    }

    return {
      totalCount,
      hasMoreBefore: totalCount > 0,
      oldestCursor: minSeq ? String(minSeq) : null,
      newestCursor: maxSeq ? String(maxSeq) : null,
      latestSeq: maxSeq,
    };
  }

  function getSyncDelta({ since = 0, limit = 200 } = {}) {
    const rawSince = Number(since || 0);
    const sinceSeq = Number.isFinite(rawSince) && rawSince > 0 ? Math.floor(rawSince) : 0;
    const rawLimit = Number(limit || 200);
    const pageLimit = Math.max(1, Math.min(500, Number.isFinite(rawLimit) ? Math.floor(rawLimit) : 200));

    const fetched = db
      .prepare(`
        SELECT m.* FROM messages m
        LEFT JOIN bot_sessions s ON s.id = m.session_id
        WHERE m.updated_seq > ?
          AND (m.session_id IS NULL OR s.is_active = 1)
        ORDER BY m.updated_seq ASC
        LIMIT ?
      `)
      .all(sinceSeq, pageLimit + 1);
    const hasMore = fetched.length > pageLimit;
    const slice = hasMore ? fetched.slice(0, pageLimit) : fetched;
    const messages = slice.map(rowToMessage);

    const clearedThreads = db
      .prepare('SELECT id, cleared_seq FROM bots WHERE cleared_seq > ? ORDER BY cleared_seq ASC')
      .all(sinceSeq)
      .map((r) => ({
        threadId: r.id,
        clearedSeq: Number(r.cleared_seq || 0),
      }));

    const syncCursor = getSyncCursor();
    const nextCursor =
      hasMore && messages.length ? Number(messages[messages.length - 1].updatedSeq || syncCursor) : syncCursor;

    return {
      syncCursor,
      nextCursor,
      hasMore,
      messages,
      clearedThreads,
      entities: listEntities(),
    };
  }

  function getMessages(threadId, opts = {}) {
    const tid = String(threadId);
    const limit = Math.max(1, Math.min(1000, Number(opts?.limit || 200)));
    const sid = opts?.sessionId ? String(opts.sessionId) : ensureActiveSession(tid).id;
    const rows = db
      .prepare(
        `
        SELECT * FROM (
          SELECT * FROM messages
          WHERE thread_id = ? AND session_id = ?
          ORDER BY seq DESC
          LIMIT ?
        )
        ORDER BY seq ASC
        `
      )
      .all(tid, sid, limit);
    return rows.map(rowToMessage);
  }

  function addMessage(threadIdOrMsg, maybeMsg) {
    const input =
      typeof threadIdOrMsg === 'string'
        ? { ...(maybeMsg || {}), threadId: threadIdOrMsg }
        : { ...(threadIdOrMsg || {}) };

    if (!input.threadId) {
      throw new Error('addMessage requires threadId');
    }

    const id =
      input.id ||
      `msg_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const role = input.role || 'bot';
    const senderId = input.senderId ?? null;
    const type = input.type || 'text';
    const text = input.text == null ? '' : String(input.text);
    const metaJson =
      input.meta === undefined || input.meta === null
        ? null
        : typeof input.meta === 'string'
          ? input.meta
          : JSON.stringify(input.meta);
    const time = input.time || nowHHMM();
    const createdAt = input.createdAt || new Date().toISOString();
    const seq = nextSyncSeq();
    const activeSess = input.sessionId ? { id: String(input.sessionId), title: '' } : ensureActiveSession(input.threadId);

    stmtInsertMessage.run(
      id,
      String(input.threadId),
      role,
      senderId,
      type,
      text,
      metaJson,
      time,
      createdAt,
      seq,
      seq,
      activeSess.id
    );

    if (activeSess?.id) {
      if (role === 'user' && text.trim() && !activeSess.title) {
        db.prepare('UPDATE bot_sessions SET title = ?, updated_at = ? WHERE id = ?').run(
          formatPreview(text, 64),
          createdAt,
          activeSess.id
        );
      } else {
        db.prepare('UPDATE bot_sessions SET updated_at = ? WHERE id = ?').run(createdAt, activeSess.id);
      }
    }

    if (input.updatePreview !== false && type !== 'routing_trace' && text.trim()) {
      let preview = formatPreview(text);
      const threadEntity = getEntity(input.threadId);
      if (threadEntity && threadEntity.kind === 'group' && senderId) {
        const sender = getEntity(senderId);
        if (sender?.name) {
          preview = formatPreview(`${sender.name}: ${text}`);
        }
      }
      stmtUpdateThreadPreview.run(time, preview, createdAt, String(input.threadId));
    }

    if (input.incrementUnread) {
      stmtIncrementUnread.run(String(input.threadId));
    }

    return rowToMessage(stmtGetMessage.get(id));
  }

  function updateMessage(id, patch = {}) {
    const existing = stmtGetMessage.get(String(id));
    if (!existing) return null;

    const sets = [];
    const values = [];

    if (Object.prototype.hasOwnProperty.call(patch, 'text') && patch.text !== undefined) {
      sets.push('text = ?');
      values.push(String(patch.text));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'type') && patch.type !== undefined) {
      sets.push('type = ?');
      values.push(String(patch.type));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'role') && patch.role !== undefined) {
      sets.push('role = ?');
      values.push(String(patch.role));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'senderId')) {
      sets.push('sender_id = ?');
      values.push(patch.senderId ? String(patch.senderId) : null);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'time') && patch.time !== undefined) {
      sets.push('time = ?');
      values.push(String(patch.time));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'meta')) {
      sets.push('meta_json = ?');
      values.push(
        patch.meta === null || patch.meta === undefined
          ? null
          : typeof patch.meta === 'string'
            ? patch.meta
            : JSON.stringify(patch.meta)
      );
    }

    if (sets.length > 0) {
      const updatedSeq = nextSyncSeq();
      sets.push('updated_seq = ?');
      values.push(updatedSeq);
      values.push(String(id));
      db.prepare(`UPDATE messages SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    }

    const updated = rowToMessage(stmtGetMessage.get(String(id)));
    if (
      updated &&
      patch.updatePreview !== false &&
      Object.prototype.hasOwnProperty.call(patch, 'text') &&
      updated.type !== 'routing_trace' &&
      updated.text.trim()
    ) {
      const latestRow = db
        .prepare(
          "SELECT id FROM messages WHERE thread_id = ? AND type != 'routing_trace' ORDER BY seq DESC LIMIT 1"
        )
        .get(updated.threadId);
      if (latestRow && latestRow.id === updated.id) {
        stmtUpdateThreadPreview.run(
          updated.time || nowHHMM(),
          formatPreview(updated.text),
          updated.createdAt || new Date().toISOString(),
          updated.threadId
        );
      }
    }

    return updated;
  }

  function markRead(threadId) {
    stmtMarkRead.run(String(threadId));
    return getEntity(threadId);
  }

  function resetBotConversation(id) {
    stmtResetConversation.run(String(id));
    const activeSess = ensureActiveSession(id);
    if (activeSess) {
      db.prepare('UPDATE bot_sessions SET agy_conversation_id = NULL, context_used = 0, updated_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        activeSess.id
      );
      db.prepare('DELETE FROM group_bot_sessions WHERE group_id = ? AND session_id = ?').run(
        String(id),
        activeSess.id
      );
    }
    return getEntity(id);
  }

  function clearThreadMessages(threadId) {
    const tid = String(threadId);
    const activeSess = ensureActiveSession(tid);
    db.exec('BEGIN');
    try {
      const clearedSeq = nextSyncSeq();
      db.prepare('DELETE FROM messages WHERE thread_id = ? AND session_id = ?').run(tid, activeSess.id);
      db.prepare('DELETE FROM group_bot_sessions WHERE group_id = ? AND session_id = ?').run(tid, activeSess.id);
      stmtResetConversation.run(tid);
      db.prepare("UPDATE bot_sessions SET agy_conversation_id = NULL, title = '', context_used = 0, updated_at = ? WHERE id = ?").run(
        new Date().toISOString(),
        activeSess.id
      );
      db.prepare(
        "UPDATE bots SET unread = 0, last_preview = '', last_time = '', cleared_seq = ? WHERE id = ?"
      ).run(clearedSeq, tid);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return getEntity(tid);
  }

  function getGroupBotSession(groupId, botId) {
    const gid = String(groupId || '').trim();
    const bid = String(botId || '').trim();
    if (!gid || !bid) return null;
    const activeSess = ensureActiveSession(gid);
    if (!activeSess?.id) return null;
    const row = db
      .prepare(
        'SELECT agy_conversation_id, last_synced_seq FROM group_bot_sessions WHERE group_id = ? AND session_id = ? AND bot_id = ?'
      )
      .get(gid, activeSess.id, bid);
    if (!row || !row.agy_conversation_id) return null;
    return {
      agyConversationId: row.agy_conversation_id,
      lastSyncedSeq: Math.max(0, Number(row.last_synced_seq || 0)),
    };
  }

  function getGroupBotConversationId(groupId, botId) {
    return getGroupBotSession(groupId, botId)?.agyConversationId || null;
  }

  function setGroupBotConversationId(groupId, botId, conversationId, opts = {}) {
    const gid = String(groupId || '').trim();
    const bid = String(botId || '').trim();
    if (!gid || !bid) return null;
    const activeSess = ensureActiveSession(gid);
    if (!activeSess?.id) return null;
    const cleanCid = conversationId ? String(conversationId).trim() : '';
    if (!cleanCid) {
      db.prepare('DELETE FROM group_bot_sessions WHERE group_id = ? AND session_id = ? AND bot_id = ?').run(
        gid,
        activeSess.id,
        bid
      );
      return null;
    }
    const nextSyncedSeq = Math.max(0, Math.floor(Number(opts?.lastSyncedSeq || 0) || 0));
    const nowIso = new Date().toISOString();
    db.prepare(`
      INSERT INTO group_bot_sessions (group_id, session_id, bot_id, agy_conversation_id, last_synced_seq, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(group_id, session_id, bot_id) DO UPDATE SET
        last_synced_seq = CASE
          WHEN group_bot_sessions.agy_conversation_id = excluded.agy_conversation_id
            THEN MAX(group_bot_sessions.last_synced_seq, excluded.last_synced_seq)
          ELSE excluded.last_synced_seq
        END,
        agy_conversation_id = excluded.agy_conversation_id,
        updated_at = excluded.updated_at
    `).run(gid, activeSess.id, bid, cleanCid, nextSyncedSeq, nowIso);
    return cleanCid;
  }

  function advanceGroupBotSyncedSeq(groupId, botId, conversationId, syncedSeq) {
    const gid = String(groupId || '').trim();
    const bid = String(botId || '').trim();
    const cleanCid = conversationId ? String(conversationId).trim() : '';
    const seq = Math.max(0, Math.floor(Number(syncedSeq || 0) || 0));
    if (!gid || !bid || !cleanCid || seq <= 0) return false;
    const activeSess = ensureActiveSession(gid);
    if (!activeSess?.id) return false;
    const nowIso = new Date().toISOString();
    const info = db
      .prepare(`
        UPDATE group_bot_sessions
        SET last_synced_seq = MAX(last_synced_seq, ?),
            updated_at = ?
        WHERE group_id = ? AND session_id = ? AND bot_id = ? AND agy_conversation_id = ?
      `)
      .run(seq, nowIso, gid, activeSess.id, bid, cleanCid);
    return Number(info?.changes || 0) > 0;
  }

  function clearGroupBotSessions(groupId, sessionId = null) {
    const gid = String(groupId || '').trim();
    if (!gid) return 0;
    const info = sessionId
      ? db.prepare('DELETE FROM group_bot_sessions WHERE group_id = ? AND session_id = ?').run(gid, String(sessionId))
      : db.prepare('DELETE FROM group_bot_sessions WHERE group_id = ?').run(gid);
    return Number(info?.changes || 0);
  }

  function rowToBotSession(row) {
    if (!row) return null;
    const stats = db
      .prepare('SELECT COUNT(*) AS cnt FROM messages WHERE thread_id = ? AND session_id = ?')
      .get(row.bot_id, row.id);
    const lastMsg = db
      .prepare("SELECT text, time FROM messages WHERE thread_id = ? AND session_id = ? AND type != 'routing_trace' ORDER BY seq DESC LIMIT 1")
      .get(row.bot_id, row.id);
    return {
      id: row.id,
      botId: row.bot_id,
      title: row.title || (lastMsg?.text ? formatPreview(lastMsg.text, 48) : ''),
      agyConversationId: row.agy_conversation_id || null,
      isActive: Boolean(row.is_active),
      messageCount: Number(stats?.cnt || 0),
      lastPreview: lastMsg?.text ? formatPreview(lastMsg.text, 64) : '',
      contextUsed: Number(row.context_used || 0),
      contextWindow: Number(row.context_window || 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function listBotSessions(botId) {
    const tid = String(botId);
    ensureActiveSession(tid);
    const rows = db
      .prepare('SELECT * FROM bot_sessions WHERE bot_id = ? ORDER BY is_active DESC, updated_at DESC')
      .all(tid);
    return rows
      .map(rowToBotSession)
      .filter((s) => s && (s.isActive || s.messageCount > 0));
  }

  function createNewBotSession(botId, { contextUsed = 0, contextWindow = 0 } = {}) {
    const tid = String(botId);
    const existingBot = getEntity(tid);
    if (!existingBot) return null;

    const current = ensureActiveSession(tid);
    const currentCount = Number(
      db.prepare('SELECT COUNT(*) AS cnt FROM messages WHERE thread_id = ? AND session_id = ?').get(tid, current.id)?.cnt || 0
    );
    const nowIso = new Date().toISOString();

    if (currentCount === 0) {
      db.prepare('UPDATE bot_sessions SET agy_conversation_id = NULL, context_used = 0, updated_at = ? WHERE id = ?').run(
        nowIso,
        current.id
      );
      stmtResetConversation.run(tid);
      return {
        session: rowToBotSession(db.prepare('SELECT * FROM bot_sessions WHERE id = ?').get(current.id)),
        previousSession: null,
        entity: getEntity(tid),
        reusedEmpty: true,
      };
    }

    const newSessId = `sess_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const firstUser = db
      .prepare("SELECT text FROM messages WHERE thread_id = ? AND session_id = ? AND role = 'user' ORDER BY seq ASC LIMIT 1")
      .get(tid, current.id);
    const archiveTitle = current.title || (firstUser?.text ? formatPreview(firstUser.text, 64) : '');

    db.exec('BEGIN');
    try {
      const clearedSeq = nextSyncSeq();
      db.prepare(`
        UPDATE bot_sessions
        SET is_active = 0,
            title = ?,
            agy_conversation_id = COALESCE(agy_conversation_id, ?),
            context_used = CASE WHEN ? > 0 THEN ? ELSE context_used END,
            context_window = CASE WHEN ? > 0 THEN ? ELSE context_window END,
            updated_at = ?
        WHERE id = ?
      `).run(
        archiveTitle,
        existingBot.agyConversationId || null,
        Math.floor(Number(contextUsed) || 0),
        Math.floor(Number(contextUsed) || 0),
        Math.floor(Number(contextWindow) || 0),
        Math.floor(Number(contextWindow) || 0),
        nowIso,
        current.id
      );

      db.prepare(`
        INSERT INTO bot_sessions (id, bot_id, title, agy_conversation_id, is_active, context_used, context_window, created_at, updated_at)
        VALUES (?, ?, '', NULL, 1, 0, ?, ?, ?)
      `).run(newSessId, tid, Math.floor(Number(contextWindow) || 0), nowIso, nowIso);

      db.prepare(
        "UPDATE bots SET agy_conversation_id = NULL, unread = 0, last_preview = '', last_time = '', cleared_seq = ? WHERE id = ?"
      ).run(clearedSeq, tid);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    return {
      session: rowToBotSession(db.prepare('SELECT * FROM bot_sessions WHERE id = ?').get(newSessId)),
      previousSession: rowToBotSession(db.prepare('SELECT * FROM bot_sessions WHERE id = ?').get(current.id)),
      entity: getEntity(tid),
      reusedEmpty: false,
    };
  }

  function activateBotSession(botId, sessionId, { currentContextUsed = 0, currentContextWindow = 0 } = {}) {
    const tid = String(botId);
    const sid = String(sessionId);
    const target = db.prepare('SELECT * FROM bot_sessions WHERE id = ? AND bot_id = ?').get(sid, tid);
    if (!target) return null;

    const nowIso = new Date().toISOString();
    const prevActive = ensureActiveSession(tid);
    const existingBot = getEntity(tid);

    db.exec('BEGIN');
    try {
      const clearedSeq = nextSyncSeq();
      if (prevActive && prevActive.id !== sid) {
        db.prepare(`
          UPDATE bot_sessions
          SET is_active = 0,
              agy_conversation_id = COALESCE(agy_conversation_id, ?),
              context_used = CASE WHEN ? > 0 THEN ? ELSE context_used END,
              context_window = CASE WHEN ? > 0 THEN ? ELSE context_window END
          WHERE id = ?
        `).run(
          existingBot?.agyConversationId || null,
          Math.floor(Number(currentContextUsed) || 0),
          Math.floor(Number(currentContextUsed) || 0),
          Math.floor(Number(currentContextWindow) || 0),
          Math.floor(Number(currentContextWindow) || 0),
          prevActive.id
        );
      }

      db.prepare('UPDATE bot_sessions SET is_active = 0 WHERE bot_id = ?').run(tid);
      db.prepare('UPDATE bot_sessions SET is_active = 1, updated_at = ? WHERE id = ?').run(nowIso, sid);

      const lastMsg = db
        .prepare("SELECT text, time, created_at FROM messages WHERE thread_id = ? AND session_id = ? AND type != 'routing_trace' ORDER BY seq DESC LIMIT 1")
        .get(tid, sid);
      db.prepare(
        'UPDATE bots SET agy_conversation_id = ?, unread = 0, last_preview = ?, last_time = ?, cleared_seq = ? WHERE id = ?'
      ).run(
        target.agy_conversation_id || null,
        lastMsg?.text ? formatPreview(lastMsg.text) : '',
        lastMsg?.time || '',
        clearedSeq,
        tid
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    return {
      session: rowToBotSession(db.prepare('SELECT * FROM bot_sessions WHERE id = ?').get(sid)),
      entity: getEntity(tid),
      messages: getMessages(tid, { sessionId: sid }),
    };
  }

  function deleteBotSession(botId, sessionId) {
    const tid = String(botId);
    const sid = String(sessionId);
    const target = db.prepare('SELECT * FROM bot_sessions WHERE id = ? AND bot_id = ?').get(sid, tid);
    if (!target) return { deleted: false, reason: 'not_found' };
    if (target.is_active) return { deleted: false, reason: 'cannot_delete_active' };
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM messages WHERE thread_id = ? AND session_id = ?').run(tid, sid);
      db.prepare('DELETE FROM group_bot_sessions WHERE group_id = ? AND session_id = ?').run(tid, sid);
      db.prepare('DELETE FROM bot_sessions WHERE id = ?').run(sid);
      db.exec('COMMIT');
      return { deleted: true };
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  function createClientToken({ name, platform = 'unknown', tokenHash, tokenPrefix = '' }) {
    const cleanName = String(name || '').trim().slice(0, 80) || 'Paired Device';
    const cleanPlatform = String(platform || 'unknown').trim().toLowerCase().slice(0, 32) || 'unknown';
    const id = `tok_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const nowIso = new Date().toISOString();
    stmtInsertClientToken.run(
      id,
      cleanName,
      cleanPlatform,
      String(tokenHash),
      String(tokenPrefix || '').slice(0, 24),
      nowIso,
      nowIso
    );
    return rowToClientToken(stmtGetClientTokenById.get(id));
  }

  function findActiveTokenByHash(tokenHash) {
    if (!tokenHash) return null;
    return rowToClientToken(stmtFindActiveTokenByHash.get(String(tokenHash)));
  }

  function listClientTokens() {
    return stmtListClientTokens.all().map(rowToClientToken);
  }

  function touchClientToken(id, nowIso = new Date().toISOString()) {
    if (!id) return;
    stmtTouchClientToken.run(String(nowIso), String(id));
  }

  function revokeClientToken(id) {
    if (!id) return null;
    const nowIso = new Date().toISOString();
    const res = stmtRevokeClientToken.run(nowIso, String(id));
    if (!Number(res?.changes || 0)) return null;
    return rowToClientToken(stmtGetClientTokenById.get(String(id)));
  }

  function createPairingCode({ codeHash, label = '', expiresAt }) {
    const nowIso = new Date().toISOString();
    stmtPrunePairingCodes.run(nowIso);
    const id = `pair_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    stmtInsertPairingCode.run(
      id,
      String(codeHash),
      String(label || '').trim().slice(0, 80),
      nowIso,
      String(expiresAt)
    );
    return { id, label: String(label || '').trim().slice(0, 80), createdAt: nowIso, expiresAt: String(expiresAt) };
  }

  function exchangePairingCode({
    codeHash,
    nowIso = new Date().toISOString(),
    deviceName = 'Paired Device',
    platform = 'unknown',
    tokenHash,
    tokenPrefix = '',
  }) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = stmtGetPairingCodeByHash.get(String(codeHash || ''));
      if (!row) {
        db.exec('ROLLBACK');
        return { ok: false, reason: 'invalid' };
      }
      if (row.consumed_at) {
        db.exec('ROLLBACK');
        return { ok: false, reason: 'consumed' };
      }
      if (row.expires_at <= nowIso) {
        db.exec('ROLLBACK');
        return { ok: false, reason: 'expired' };
      }

      const tokenId = `tok_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const cleanName = String(deviceName || '').trim().slice(0, 80) || 'Paired Device';
      const cleanPlatform = String(platform || 'unknown').trim().toLowerCase().slice(0, 32) || 'unknown';
      stmtInsertClientToken.run(
        tokenId,
        cleanName,
        cleanPlatform,
        String(tokenHash),
        String(tokenPrefix || '').slice(0, 24),
        nowIso,
        nowIso
      );
      const consumed = stmtConsumePairingCode.run(nowIso, tokenId, row.id);
      if (!Number(consumed?.changes || 0)) {
        db.exec('ROLLBACK');
        return { ok: false, reason: 'consumed' };
      }
      db.exec('COMMIT');
      return {
        ok: true,
        device: rowToClientToken(stmtGetClientTokenById.get(tokenId)),
      };
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  function createDispatchRun(run = {}) {
    const id =
      run.id ||
      `run_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const nowIso = new Date().toISOString();
    stmtInsertDispatchRun.run(
      id,
      String(run.threadId || 'chief'),
      run.botId ? String(run.botId) : null,
      String(run.status || 'running'),
      String(run.summary || ''),
      JSON.stringify(Array.isArray(run.tasks) ? run.tasks : []),
      run.error ? String(run.error) : null,
      run.createdAt || nowIso,
      run.updatedAt || nowIso
    );
    return rowToDispatchRun(stmtGetDispatchRun.get(id));
  }

  function updateDispatchRun(id, patch = {}) {
    const existing = stmtGetDispatchRun.get(String(id));
    if (!existing) return null;

    const sets = [];
    const values = [];

    if (Object.prototype.hasOwnProperty.call(patch, 'status') && patch.status !== undefined) {
      sets.push('status = ?');
      values.push(String(patch.status));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'summary') && patch.summary !== undefined) {
      sets.push('summary = ?');
      values.push(String(patch.summary));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'botId')) {
      sets.push('bot_id = ?');
      values.push(patch.botId ? String(patch.botId) : null);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'tasks') && patch.tasks !== undefined) {
      sets.push('tasks_json = ?');
      values.push(JSON.stringify(Array.isArray(patch.tasks) ? patch.tasks : []));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'error')) {
      sets.push('error = ?');
      values.push(patch.error ? String(patch.error) : null);
    }

    sets.push('updated_at = ?');
    values.push(new Date().toISOString());
    values.push(String(id));

    db.prepare(`UPDATE dispatch_runs SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    return rowToDispatchRun(stmtGetDispatchRun.get(String(id)));
  }

  function listDispatchRuns(opts = {}) {
    const clauses = [];
    const values = [];
    if (opts?.threadId) {
      clauses.push('thread_id = ?');
      values.push(String(opts.threadId));
    }
    if (opts?.status) {
      clauses.push('status = ?');
      values.push(String(opts.status));
    }
    const limit = Math.max(1, Math.min(500, Number(opts?.limit || 50)));
    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    values.push(limit);

    const rows = db
      .prepare(`SELECT * FROM dispatch_runs ${whereSql} ORDER BY created_at DESC LIMIT ?`)
      .all(...values);
    return rows.map(rowToDispatchRun);
  }

  function upsertActiveInteractiveRun({ runId, threadId, botId, botName = '', startedAt = Date.now() }) {
    if (!runId || !threadId || !botId) return;
    db.prepare(`
      INSERT INTO active_interactive_runs (run_id, thread_id, bot_id, bot_name, started_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(run_id) DO UPDATE SET
        thread_id = excluded.thread_id,
        bot_id = excluded.bot_id,
        bot_name = excluded.bot_name,
        started_at = excluded.started_at
    `).run(String(runId), String(threadId), String(botId), String(botName || ''), Math.floor(startedAt));
  }

  function deleteActiveInteractiveRun(runId) {
    if (!runId) return;
    db.prepare('DELETE FROM active_interactive_runs WHERE run_id = ?').run(String(runId));
  }

  function listActiveInteractiveRuns() {
    return db
      .prepare('SELECT run_id, thread_id, bot_id, bot_name, started_at FROM active_interactive_runs ORDER BY started_at ASC')
      .all()
      .map((r) => ({
        runId: r.run_id,
        threadId: r.thread_id,
        botId: r.bot_id,
        botName: r.bot_name || r.bot_id,
        startedAt: Number(r.started_at),
      }));
  }

  function clearActiveInteractiveRuns() {
    const info = db.prepare('DELETE FROM active_interactive_runs').run();
    return Number(info?.changes || 0);
  }

  function mapPermissionGrantRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      signature: row.signature,
      scope: row.scope || 'global',
      scopeId: row.scope_id || '',
      toolName: row.tool_name || '',
      displayLabel: row.display_label || row.signature,
      matchKind: row.match_kind || 'cmd',
      sampleDetail: row.sample_detail || '',
      hitCount: Number(row.hit_count || 0),
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at || null,
    };
  }

  function listPermissionGrants() {
    return db
      .prepare('SELECT * FROM permission_grants ORDER BY COALESCE(last_used_at, created_at) DESC, created_at DESC')
      .all()
      .map(mapPermissionGrantRow);
  }

  function getPermissionGrant(id) {
    const row = db.prepare('SELECT * FROM permission_grants WHERE id = ?').get(String(id || ''));
    return mapPermissionGrantRow(row);
  }

  function findMatchingPermissionGrant(signature, threadId = '') {
    const sig = String(signature || '').trim();
    if (!sig) return null;
    const tid = String(threadId || '').trim();
    const row = tid
      ? db
          .prepare(
            `SELECT * FROM permission_grants
             WHERE signature = ?
               AND ((scope = 'thread' AND scope_id = ?) OR (scope = 'global' AND scope_id = ''))
             ORDER BY CASE WHEN scope = 'thread' THEN 0 ELSE 1 END
             LIMIT 1`
          )
          .get(sig, tid)
      : db
          .prepare(
            `SELECT * FROM permission_grants
             WHERE signature = ? AND scope = 'global' AND scope_id = ''
             LIMIT 1`
          )
          .get(sig);
    return mapPermissionGrantRow(row);
  }

  function upsertPermissionGrant({
    signature,
    scope = 'global',
    scopeId = '',
    toolName = '',
    displayLabel = '',
    matchKind = 'cmd',
    sampleDetail = '',
  }) {
    const sig = String(signature || '').trim();
    if (!sig) {
      throw new Error('Permission grant signature is required');
    }
    const cleanScope = scope === 'thread' && String(scopeId || '').trim() ? 'thread' : 'global';
    const cleanScopeId = cleanScope === 'thread' ? String(scopeId).trim() : '';
    const id = `grant_${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO permission_grants (
        id, signature, scope, scope_id, tool_name, display_label, match_kind, sample_detail, hit_count, created_at, last_used_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL)
      ON CONFLICT(signature, scope, scope_id) DO UPDATE SET
        tool_name = excluded.tool_name,
        display_label = excluded.display_label,
        match_kind = excluded.match_kind,
        sample_detail = excluded.sample_detail`
    ).run(
      id,
      sig,
      cleanScope,
      cleanScopeId,
      String(toolName || '').trim(),
      String(displayLabel || sig).trim(),
      String(matchKind || 'cmd').trim(),
      String(sampleDetail || '').slice(0, 220),
      now
    );

    const row = db
      .prepare('SELECT * FROM permission_grants WHERE signature = ? AND scope = ? AND scope_id = ?')
      .get(sig, cleanScope, cleanScopeId);
    return mapPermissionGrantRow(row);
  }

  function touchPermissionGrantHit(id) {
    const now = new Date().toISOString();
    const info = db
      .prepare('UPDATE permission_grants SET hit_count = hit_count + 1, last_used_at = ? WHERE id = ?')
      .run(now, String(id || ''));
    return Number(info?.changes || 0) > 0;
  }

  function deletePermissionGrant(id) {
    const info = db.prepare('DELETE FROM permission_grants WHERE id = ?').run(String(id || ''));
    return Number(info?.changes || 0) > 0;
  }

  function clearPermissionGrants() {
    const info = db.prepare('DELETE FROM permission_grants').run();
    return Number(info?.changes || 0);
  }

  function normalizeJobTimeoutMs(raw) {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return 600_000;
    return Math.max(15_000, Math.min(3_600_000, Math.floor(parsed)));
  }

  function normalizeMissedPolicy(raw) {
    return String(raw || '').trim().toLowerCase() === 'coalesce_one' ? 'coalesce_one' : 'skip';
  }

  function normalizeNotifyPolicy(raw) {
    return String(raw || '').trim().toLowerCase() === 'silent_if_nothing_to_report'
      ? 'silent_if_nothing_to_report'
      : 'always';
  }

  function listScheduledJobs({ botId = null } = {}) {
    const rows = botId
      ? db.prepare('SELECT * FROM scheduled_jobs WHERE bot_id = ? ORDER BY created_at DESC').all(String(botId))
      : db.prepare('SELECT * FROM scheduled_jobs ORDER BY enabled DESC, created_at DESC').all();
    return rows.map(rowToScheduledJob);
  }

  function getScheduledJob(id) {
    const row = db.prepare('SELECT * FROM scheduled_jobs WHERE id = ?').get(String(id || ''));
    return rowToScheduledJob(row);
  }

  function createScheduledJob(input = {}) {
    const botId = String(input.botId || '').trim();
    if (!botId) throw new Error('botId is required');
    const owner = getEntity(botId);
    if (!owner || owner.kind === 'group') {
      throw new Error(`Scheduled job owner bot not found: ${botId}`);
    }
    const title = String(input.title || '').trim().slice(0, 120);
    const prompt = String(input.prompt || '').trim().slice(0, 16_000);
    if (!title) throw new Error('title is required');
    if (!prompt) throw new Error('prompt is required');

    const { scheduleKind, scheduleExpr } = validateAndNormalizeSchedule(
      input.scheduleKind || 'daily',
      input.scheduleExpr || '09:00'
    );
    const targetThreadId = String(input.targetThreadId || botId).trim() || botId;
    const enabled = input.enabled === undefined ? 1 : toIntBool(input.enabled, 1);
    const missedPolicy = normalizeMissedPolicy(input.missedPolicy);
    const notifyPolicy = normalizeNotifyPolicy(input.notifyPolicy);
    const escalateToChief = toIntBool(input.escalateToChief, 0);
    const timeoutMs = normalizeJobTimeoutMs(input.timeoutMs);
    const source = String(input.source || 'manual').trim() || 'manual';
    const originalSchedule = String(input.originalSchedule || '').trim().slice(0, 160);
    const sourceMetaJson = JSON.stringify(
      input.sourceMeta && typeof input.sourceMeta === 'object' ? input.sourceMeta : {}
    );
    const now = new Date();
    const nowIso = now.toISOString();
    const nextRunAt =
      input.nextRunAt !== undefined
        ? input.nextRunAt
        : enabled
          ? computeNextRunIso(scheduleKind, scheduleExpr, now)
          : null;
    const id = input.id || `job_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

    db.prepare(`
      INSERT INTO scheduled_jobs (
        id, bot_id, target_thread_id, title, prompt,
        schedule_kind, schedule_expr, original_schedule,
        enabled, missed_policy, notify_policy, escalate_to_chief,
        timeout_ms, source, source_meta_json,
        next_run_at, last_run_at, last_status, last_error, last_duration_ms,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, '', '', 0, ?, ?)
    `).run(
      id,
      botId,
      targetThreadId,
      title,
      prompt,
      scheduleKind,
      scheduleExpr,
      originalSchedule,
      enabled,
      missedPolicy,
      notifyPolicy,
      escalateToChief,
      timeoutMs,
      source,
      sourceMetaJson,
      nextRunAt,
      nowIso,
      nowIso
    );

    return getScheduledJob(id);
  }

  function updateScheduledJob(id, patch = {}) {
    const existing = getScheduledJob(id);
    if (!existing) return null;

    const nextBotId = patch.botId !== undefined ? String(patch.botId || '').trim() : existing.botId;
    if (patch.botId !== undefined) {
      const owner = getEntity(nextBotId);
      if (!owner || owner.kind === 'group') {
        throw new Error(`Scheduled job owner bot not found: ${nextBotId}`);
      }
    }
    const nextTitle = patch.title !== undefined ? String(patch.title || '').trim().slice(0, 120) : existing.title;
    const nextPrompt = patch.prompt !== undefined ? String(patch.prompt || '').trim().slice(0, 16_000) : existing.prompt;
    if (!nextTitle) throw new Error('title is required');
    if (!nextPrompt) throw new Error('prompt is required');

    const scheduleChanged = patch.scheduleKind !== undefined || patch.scheduleExpr !== undefined;
    const normalizedSchedule = scheduleChanged
      ? validateAndNormalizeSchedule(
          patch.scheduleKind !== undefined ? patch.scheduleKind : existing.scheduleKind,
          patch.scheduleExpr !== undefined ? patch.scheduleExpr : existing.scheduleExpr
        )
      : { scheduleKind: existing.scheduleKind, scheduleExpr: existing.scheduleExpr };

    const nextEnabled = patch.enabled !== undefined ? toIntBool(patch.enabled, 0) : existing.enabled ? 1 : 0;
    const enabledChanged = Boolean(nextEnabled) !== existing.enabled;

    let nextRunAt = existing.nextRunAt;
    if (Object.prototype.hasOwnProperty.call(patch, 'nextRunAt')) {
      nextRunAt = patch.nextRunAt || null;
    } else if (!nextEnabled) {
      nextRunAt = null;
    } else if (scheduleChanged || enabledChanged || !nextRunAt) {
      nextRunAt = computeNextRunIso(normalizedSchedule.scheduleKind, normalizedSchedule.scheduleExpr, new Date());
    }

    const nextTargetThreadId =
      patch.targetThreadId !== undefined
        ? String(patch.targetThreadId || nextBotId).trim() || nextBotId
        : existing.targetThreadId;
    const nextMissedPolicy =
      patch.missedPolicy !== undefined ? normalizeMissedPolicy(patch.missedPolicy) : existing.missedPolicy;
    const nextNotifyPolicy =
      patch.notifyPolicy !== undefined ? normalizeNotifyPolicy(patch.notifyPolicy) : existing.notifyPolicy;
    const nextEscalate =
      patch.escalateToChief !== undefined ? toIntBool(patch.escalateToChief, 0) : existing.escalateToChief ? 1 : 0;
    const nextTimeoutMs =
      patch.timeoutMs !== undefined ? normalizeJobTimeoutMs(patch.timeoutMs) : existing.timeoutMs;
    const nextOriginalSchedule =
      patch.originalSchedule !== undefined
        ? String(patch.originalSchedule || '').trim().slice(0, 160)
        : existing.originalSchedule;
    const nextSourceMeta =
      patch.sourceMeta !== undefined && patch.sourceMeta && typeof patch.sourceMeta === 'object'
        ? patch.sourceMeta
        : existing.sourceMeta;
    const nextLastRunAt = patch.lastRunAt !== undefined ? patch.lastRunAt : existing.lastRunAt;
    const nextLastStatus = patch.lastStatus !== undefined ? String(patch.lastStatus || '') : existing.lastStatus;
    const nextLastError = patch.lastError !== undefined ? String(patch.lastError || '').slice(0, 500) : existing.lastError;
    const nextLastDurationMs =
      patch.lastDurationMs !== undefined ? Math.max(0, Math.floor(Number(patch.lastDurationMs) || 0)) : existing.lastDurationMs;
    const nowIso = new Date().toISOString();

    db.prepare(`
      UPDATE scheduled_jobs SET
        bot_id = ?,
        target_thread_id = ?,
        title = ?,
        prompt = ?,
        schedule_kind = ?,
        schedule_expr = ?,
        original_schedule = ?,
        enabled = ?,
        missed_policy = ?,
        notify_policy = ?,
        escalate_to_chief = ?,
        timeout_ms = ?,
        source_meta_json = ?,
        next_run_at = ?,
        last_run_at = ?,
        last_status = ?,
        last_error = ?,
        last_duration_ms = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      nextBotId,
      nextTargetThreadId,
      nextTitle,
      nextPrompt,
      normalizedSchedule.scheduleKind,
      normalizedSchedule.scheduleExpr,
      nextOriginalSchedule,
      nextEnabled,
      nextMissedPolicy,
      nextNotifyPolicy,
      nextEscalate,
      nextTimeoutMs,
      JSON.stringify(nextSourceMeta || {}),
      nextRunAt,
      nextLastRunAt,
      nextLastStatus,
      nextLastError,
      nextLastDurationMs,
      nowIso,
      existing.id
    );

    return getScheduledJob(existing.id);
  }

  function deleteScheduledJob(id) {
    const cleanId = String(id || '');
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM scheduled_job_approvals WHERE job_id = ?').run(cleanId);
      db.prepare('DELETE FROM scheduled_job_runs WHERE job_id = ?').run(cleanId);
      const info = db.prepare('DELETE FROM scheduled_jobs WHERE id = ?').run(cleanId);
      db.exec('COMMIT');
      return Number(info?.changes || 0) > 0;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  function listScheduledJobRuns({ jobId = null, limit = 30 } = {}) {
    const lim = Math.max(1, Math.min(200, Math.floor(Number(limit) || 30)));
    const rows = jobId
      ? db
          .prepare('SELECT * FROM scheduled_job_runs WHERE job_id = ? ORDER BY started_at DESC LIMIT ?')
          .all(String(jobId), lim)
      : db.prepare('SELECT * FROM scheduled_job_runs ORDER BY started_at DESC LIMIT ?').all(lim);
    return rows.map(rowToScheduledJobRun);
  }

  function getScheduledJobRun(runId) {
    const row = db.prepare('SELECT * FROM scheduled_job_runs WHERE id = ?').get(String(runId || ''));
    return rowToScheduledJobRun(row);
  }

  function claimScheduledJobRun({
    jobId,
    botId,
    targetThreadId,
    triggerType = 'schedule',
    slotKey,
    configSnapshot = {},
  }) {
    const id = `jrun_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const nowIso = new Date().toISOString();
    const info = db
      .prepare(`
        INSERT OR IGNORE INTO scheduled_job_runs (
          id, job_id, bot_id, target_thread_id, trigger_type, slot_key,
          status, suppressed_silent, config_snapshot_json,
          output_preview, output_message_id, chief_message_id,
          error, duration_ms, started_at, finished_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'running', 0, ?, '', NULL, NULL, '', 0, ?, NULL)
      `)
      .run(
        id,
        String(jobId),
        String(botId),
        String(targetThreadId || botId),
        String(triggerType || 'schedule'),
        String(slotKey),
        JSON.stringify(configSnapshot || {}),
        nowIso
      );

    if (Number(info?.changes || 0) === 0) {
      return { claimed: false, duplicate: true, run: null };
    }
    return { claimed: true, duplicate: false, run: getScheduledJobRun(id) };
  }

  function updateScheduledJobRun(runId, patch = {}) {
    const existing = getScheduledJobRun(runId);
    if (!existing) return null;

    const status = patch.status !== undefined ? String(patch.status) : existing.status;
    const suppressedSilent =
      patch.suppressedSilent !== undefined
        ? toIntBool(patch.suppressedSilent, 0)
        : existing.suppressedSilent
          ? 1
          : 0;
    const outputPreview =
      patch.outputPreview !== undefined
        ? String(patch.outputPreview || '').slice(0, 400)
        : existing.outputPreview;
    const outputMessageId =
      patch.outputMessageId !== undefined ? patch.outputMessageId : existing.outputMessageId;
    const chiefMessageId =
      patch.chiefMessageId !== undefined ? patch.chiefMessageId : existing.chiefMessageId;
    const error = patch.error !== undefined ? String(patch.error || '').slice(0, 500) : existing.error;
    const durationMs =
      patch.durationMs !== undefined ? Math.max(0, Math.floor(Number(patch.durationMs) || 0)) : existing.durationMs;
    const finishedAt = patch.finishedAt !== undefined ? patch.finishedAt : existing.finishedAt;

    db.prepare(`
      UPDATE scheduled_job_runs SET
        status = ?,
        suppressed_silent = ?,
        output_preview = ?,
        output_message_id = ?,
        chief_message_id = ?,
        error = ?,
        duration_ms = ?,
        finished_at = ?
      WHERE id = ?
    `).run(
      status,
      suppressedSilent,
      outputPreview,
      outputMessageId,
      chiefMessageId,
      error,
      durationMs,
      finishedAt,
      existing.id
    );
    return getScheduledJobRun(existing.id);
  }

  function reconcileStaleScheduledJobRuns() {
    const nowIso = new Date().toISOString();
    const info = db
      .prepare(`
        UPDATE scheduled_job_runs
        SET status = 'failed',
            error = CASE WHEN error = '' THEN 'Interrupted by sidecar restart' ELSE error END,
            finished_at = COALESCE(finished_at, ?)
        WHERE status IN ('running', 'queued')
      `)
      .run(nowIso);
    db.prepare(`
      UPDATE scheduled_jobs
      SET last_status = 'failed',
          last_error = CASE WHEN last_error = '' THEN 'Interrupted by sidecar restart' ELSE last_error END,
          updated_at = ?
      WHERE last_status = 'running'
    `).run(nowIso);
    return Number(info?.changes || 0);
  }

  function listScheduledJobApprovals({ status = null, limit = 50 } = {}) {
    const lim = Math.max(1, Math.min(200, Math.floor(Number(limit) || 50)));
    const rows = status
      ? db
          .prepare('SELECT * FROM scheduled_job_approvals WHERE status = ? ORDER BY created_at DESC LIMIT ?')
          .all(String(status), lim)
      : db.prepare('SELECT * FROM scheduled_job_approvals ORDER BY created_at DESC LIMIT ?').all(lim);
    return rows.map(rowToScheduledJobApproval);
  }

  function getScheduledJobApproval(id) {
    const row = db.prepare('SELECT * FROM scheduled_job_approvals WHERE id = ?').get(String(id || ''));
    return rowToScheduledJobApproval(row);
  }

  function createScheduledJobApproval({ jobId, runId, botId, targetThreadId, summary, payload = {} }) {
    const id = `japr_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const nowIso = new Date().toISOString();
    db.prepare(`
      INSERT INTO scheduled_job_approvals (
        id, job_id, run_id, bot_id, target_thread_id, summary, payload_json, status, created_at, resolved_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL)
    `).run(
      id,
      String(jobId),
      String(runId),
      String(botId),
      String(targetThreadId || botId),
      String(summary || 'Scheduled action requires approval').slice(0, 400),
      JSON.stringify(payload && typeof payload === 'object' ? payload : {}),
      nowIso
    );
    return getScheduledJobApproval(id);
  }

  function resolveScheduledJobApproval(id, { status }) {
    const existing = getScheduledJobApproval(id);
    if (!existing) return null;
    if (existing.status !== 'pending') return existing;
    const cleanStatus = status === 'approved' ? 'approved' : 'rejected';
    const nowIso = new Date().toISOString();
    db.prepare('UPDATE scheduled_job_approvals SET status = ?, resolved_at = ? WHERE id = ?').run(
      cleanStatus,
      nowIso,
      existing.id
    );
    return getScheduledJobApproval(existing.id);
  }

  /**
   * Convert a bot's Grok Bot / OpenMausBot `pausedRoutines` into paused `scheduled_jobs`
   * (idempotent by botId + normalized title). Never auto-enables imported routines.
   */
  function syncPausedRoutinesToJobs(botOrId) {
    const bot = typeof botOrId === 'string' ? getEntity(botOrId) : botOrId;
    if (!bot || bot.kind === 'group') return { created: [], existing: [] };
    const routines = Array.isArray(bot.pausedRoutines) ? bot.pausedRoutines : [];
    if (routines.length === 0) return { created: [], existing: listScheduledJobs({ botId: bot.id }) };

    const existingJobs = listScheduledJobs({ botId: bot.id });
    const existingByTitle = new Map(
      existingJobs.map((j) => [String(j.title || '').trim().toLowerCase(), j])
    );
    const created = [];

    for (const routine of routines) {
      const title = String(routine?.title || routine?.name || '').trim().slice(0, 120);
      const rawSchedule = String(routine?.schedule || '').trim();
      const description = String(routine?.description || routine?.prompt || '').trim();
      if (!title && !description) continue;

      const finalTitle = title || description.slice(0, 80) || 'Imported Routine';
      const key = finalTitle.toLowerCase();
      if (existingByTitle.has(key)) continue;

      const parsed = parseRoutineSchedule(rawSchedule);
      const prompt = description || finalTitle;
      const job = createScheduledJob({
        botId: bot.id,
        targetThreadId: bot.id,
        title: finalTitle,
        prompt,
        scheduleKind: parsed.scheduleKind,
        scheduleExpr: parsed.scheduleExpr,
        originalSchedule: parsed.originalSchedule,
        enabled: false,
        missedPolicy: 'skip',
        notifyPolicy: 'always',
        escalateToChief: false,
        timeoutMs: 600_000,
        source: 'grok_import',
        sourceMeta: {
          importedFrom: 'grok_bot',
          scheduleParsed: parsed.parsed,
          originalSchedule: parsed.originalSchedule,
        },
      });
      existingByTitle.set(key, job);
      created.push(job);
    }

    return { created, existing: listScheduledJobs({ botId: bot.id }) };
  }

  function close() {
    try {
      db.close();
    } catch {
      // Already closed
    }
  }

  return {
    close,
    getSetting,
    setSetting,
    listEntities,
    getEntity,
    createBot,
    createGroup,
    updateBot,
    deleteBot,
    getMessages,
    getMessagesPage,
    getThreadMeta,
    getSyncCursor,
    getSyncDelta,
    addMessage,
    updateMessage,
    markRead,
    resetBotConversation,
    clearThreadMessages,
    getGroupBotSession,
    getGroupBotConversationId,
    setGroupBotConversationId,
    advanceGroupBotSyncedSeq,
    clearGroupBotSessions,
    listBotSessions,
    createNewBotSession,
    activateBotSession,
    deleteBotSession,
    createClientToken,
    findActiveTokenByHash,
    listClientTokens,
    touchClientToken,
    revokeClientToken,
    createPairingCode,
    exchangePairingCode,
    createDispatchRun,
    updateDispatchRun,
    listDispatchRuns,
    upsertActiveInteractiveRun,
    deleteActiveInteractiveRun,
    listActiveInteractiveRuns,
    clearActiveInteractiveRuns,
    listPermissionGrants,
    getPermissionGrant,
    findMatchingPermissionGrant,
    upsertPermissionGrant,
    touchPermissionGrantHit,
    deletePermissionGrant,
    clearPermissionGrants,
    listScheduledJobs,
    getScheduledJob,
    createScheduledJob,
    updateScheduledJob,
    deleteScheduledJob,
    listScheduledJobRuns,
    getScheduledJobRun,
    claimScheduledJobRun,
    updateScheduledJobRun,
    reconcileStaleScheduledJobRuns,
    listScheduledJobApprovals,
    getScheduledJobApproval,
    createScheduledJobApproval,
    resolveScheduledJobApproval,
    syncPausedRoutinesToJobs,
  };
}
