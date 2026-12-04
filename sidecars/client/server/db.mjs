import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { INITIAL_BOTS, writeBotPromptFile } from './prompts.mjs';
import { normalizePermissionMode, normalizePermissions } from './permissions.mjs';

const CUSTOM_BOT_PALETTES = [
  ['#10B981', '#133A2E', '#0A211A'],
  ['#F472B6', '#461C36', '#291020'],
  ['#60A5FA', '#1B365D', '#0E1E36'],
  ['#F59E0B', '#422C10', '#271908'],
  ['#A78BFA', '#2E1F4F', '#1B1130'],
  ['#2DD4BF', '#153A39', '#0B2222'],
];

export function resolveDataDir() {
  return (
    process.env.AGY_BOT_DATA_DIR ||
    process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR ||
    path.join(os.homedir(), '.gemini', 'antigravity', 'sidecar_data', 'agy-bot', 'client', 'data')
  );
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
    engine: normalizeEngineKind(row.engine),
    model: row.model || 'gemini-4-hydrogen-high',
    tone: row.tone || '',
    sandbox: Boolean(row.sandbox),
    skills: safeParseJson(row.skills_json, []),
    permissions: normalizePermissions(safeParseJson(row.permissions_json, {}), row),
    permissionMode: normalizePermissionMode(row.permission_mode),
    keywords: row.keywords || '',
    members: safeParseJson(row.members_json, []),
    agyConversationId: row.agy_conversation_id || null,
    custom: Boolean(row.custom),
    createdAt: row.created_at,
  };
}

function rowToMessage(row) {
  if (!row) return null;
  return {
    id: row.id,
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
      engine TEXT NOT NULL DEFAULT 'acp',
      model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen-high',
      tone TEXT NOT NULL DEFAULT '',
      sandbox INTEGER NOT NULL DEFAULT 1,
      skills_json TEXT NOT NULL DEFAULT '[]',
      permissions_json TEXT NOT NULL DEFAULT '{}',
      permission_mode TEXT NOT NULL DEFAULT 'inherit',
      keywords TEXT NOT NULL DEFAULT '',
      members_json TEXT NOT NULL DEFAULT '[]',
      agy_conversation_id TEXT,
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
      created_at TEXT NOT NULL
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
  `);

  const botCols = db.prepare('PRAGMA table_info(bots)').all();
  if (!botCols.some((c) => c.name === 'avatar_url')) {
    db.exec("ALTER TABLE bots ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''");
  }
  if (!botCols.some((c) => c.name === 'permissions_json')) {
    db.exec("ALTER TABLE bots ADD COLUMN permissions_json TEXT NOT NULL DEFAULT '{}'");
  }
  if (!botCols.some((c) => c.name === 'permission_mode')) {
    db.exec("ALTER TABLE bots ADD COLUMN permission_mode TEXT NOT NULL DEFAULT 'inherit'");
  }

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
      sort_order ASC,
      created_at ASC
  `);
  const stmtGetEntity = db.prepare('SELECT * FROM bots WHERE id = ?');
  const stmtInsertBot = db.prepare(`
    INSERT INTO bots (
      id, kind, name, short, role, subtitle, color, bg1, bg2, avatar_url,
      pinned, unread, last_time, last_preview, engine, model, tone,
      sandbox, skills_json, permissions_json, permission_mode, keywords, members_json, agy_conversation_id,
      custom, sort_order, created_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?
    )
  `);
  const stmtDeleteBot = db.prepare('DELETE FROM bots WHERE id = ?');
  const stmtDeleteThreadMessages = db.prepare('DELETE FROM messages WHERE thread_id = ?');
  const stmtMarkRead = db.prepare('UPDATE bots SET unread = 0 WHERE id = ?');
  const stmtResetConversation = db.prepare('UPDATE bots SET agy_conversation_id = NULL WHERE id = ?');

  const stmtInsertMessage = db.prepare(`
    INSERT INTO messages (id, thread_id, role, sender_id, type, text, meta_json, time, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtGetMessage = db.prepare('SELECT * FROM messages WHERE id = ?');
  const stmtUpdateThreadPreview = db.prepare(
    'UPDATE bots SET last_time = ?, last_preview = ? WHERE id = ?'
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
          normalizeEngineKind(bot.engine),
          bot.model || 'gemini-4-neon-high',
          bot.tone || '',
          toIntBool(bot.sandbox, 1),
          JSON.stringify(Array.isArray(bot.skills) ? bot.skills : []),
          JSON.stringify(normalizePermissions(bot.permissions, bot)),
          normalizePermissionMode(bot.permissionMode),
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
          stmtInsertMessage.run(
            m.id || `seed_${bot.id}_${msgOffset}`,
            bot.id,
            m.role || 'bot',
            m.senderId ?? (m.role === 'user' ? null : bot.id),
            m.type || 'text',
            m.text || '',
            m.meta ? JSON.stringify(m.meta) : null,
            m.time || bot.lastTime || nowHHMM(),
            mCreatedAt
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
          : 'gemini-4-hydrogen-high';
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

    const sandboxFlag = toIntBool(input.sandbox, 1);
    const initialPerms = normalizePermissions(input.permissions, { id, kind, sandbox: sandboxFlag });
    let permissionMode = normalizePermissionMode(input.permissionMode);
    if (permissionMode === 'turbo' && input.permissions?.['auto.turbo'] === undefined) {
      initialPerms['auto.turbo'] = true;
    } else if (permissionMode !== 'inherit' && permissionMode !== 'turbo' && input.permissions?.['auto.turbo'] === undefined) {
      initialPerms['auto.turbo'] = false;
    } else if (input.permissionMode === undefined && initialPerms['auto.turbo'] === true) {
      permissionMode = 'turbo';
    }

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
      cleanEngine,
      cleanModel,
      String(input.tone || '').trim(),
      sandboxFlag,
      JSON.stringify(Array.isArray(input.skills) ? input.skills : []),
      JSON.stringify(initialPerms),
      permissionMode,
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
      ['model', 'model'],
      ['tone', 'tone'],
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
    const hasPermsPatch =
      Object.prototype.hasOwnProperty.call(patch, 'permissions') &&
      patch.permissions &&
      typeof patch.permissions === 'object' &&
      !Array.isArray(patch.permissions);
    const hasModePatch =
      Object.prototype.hasOwnProperty.call(patch, 'permissionMode') &&
      patch.permissionMode !== undefined;

    if (hasPermsPatch || hasModePatch) {
      const targetMeta = {
        ...existing,
        ...(patch.sandbox !== undefined ? { sandbox: Boolean(patch.sandbox) } : {}),
      };
      const merged = normalizePermissions(
        { ...(existing.permissions || {}), ...(hasPermsPatch ? patch.permissions : {}) },
        targetMeta
      );

      if (hasModePatch) {
        const nextMode = normalizePermissionMode(patch.permissionMode);
        if (!hasPermsPatch || patch.permissions['auto.turbo'] === undefined) {
          merged['auto.turbo'] = nextMode === 'turbo';
        }
        sets.push('permission_mode = ?');
        values.push(nextMode);
        sets.push('permissions_json = ?');
        values.push(JSON.stringify(merged));
      } else {
        sets.push('permissions_json = ?');
        values.push(JSON.stringify(merged));
        if (typeof patch.permissions['auto.turbo'] === 'boolean') {
          if (patch.permissions['auto.turbo'] === true) {
            sets.push('permission_mode = ?');
            values.push('turbo');
          } else if (existing.permissionMode === 'turbo') {
            sets.push('permission_mode = ?');
            values.push('inherit');
          }
        }
      }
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
    return getEntity(id);
  }

  function deleteBot(id) {
    const existing = getEntity(id);
    if (!existing || existing.id === 'chief' || existing.kind === 'chief') return false;

    db.exec('BEGIN');
    try {
      stmtDeleteThreadMessages.run(existing.id);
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

  function getMessages(threadId, opts = {}) {
    const limit = Math.max(1, Math.min(1000, Number(opts?.limit || 200)));
    const rows = db
      .prepare(
        `
        SELECT * FROM (
          SELECT rowid AS _rid, * FROM messages
          WHERE thread_id = ?
          ORDER BY rowid DESC
          LIMIT ?
        )
        ORDER BY _rid ASC
        `
      )
      .all(String(threadId), limit);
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

    stmtInsertMessage.run(
      id,
      String(input.threadId),
      role,
      senderId,
      type,
      text,
      metaJson,
      time,
      createdAt
    );

    if (input.updatePreview !== false && type !== 'routing_trace' && text.trim()) {
      let preview = formatPreview(text);
      const threadEntity = getEntity(input.threadId);
      if (threadEntity && threadEntity.kind === 'group' && senderId) {
        const sender = getEntity(senderId);
        if (sender?.name) {
          preview = formatPreview(`${sender.name}: ${text}`);
        }
      }
      stmtUpdateThreadPreview.run(time, preview, String(input.threadId));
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
          "SELECT id FROM messages WHERE thread_id = ? AND type != 'routing_trace' ORDER BY rowid DESC LIMIT 1"
        )
        .get(updated.threadId);
      if (latestRow && latestRow.id === updated.id) {
        stmtUpdateThreadPreview.run(
          updated.time || nowHHMM(),
          formatPreview(updated.text),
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
    return getEntity(id);
  }

  function clearThreadMessages(threadId) {
    const tid = String(threadId);
    db.exec('BEGIN');
    try {
      stmtDeleteThreadMessages.run(tid);
      stmtResetConversation.run(tid);
      db.prepare("UPDATE bots SET unread = 0, last_preview = '', last_time = '' WHERE id = ?").run(tid);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return getEntity(tid);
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
    addMessage,
    updateMessage,
    markRead,
    resetBotConversation,
    clearThreadMessages,
    createDispatchRun,
    updateDispatchRun,
    listDispatchRuns,
  };
}
