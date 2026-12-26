/**
 * Zero-dependency schedule parser & next-run calculator for Agy Bot Scheduled Jobs.
 * Supports:
 *  - cron: standard 5-field cron ("min hour dom month dow")
 *  - daily: "HH:MM"
 *  - weekly: "<dowList> HH:MM" (0=Sun..6=Sat, e.g. "1,3,5 09:00")
 *  - interval: "<N>m" | "<N>h" | "<N>d" (e.g. "30m", "2h", "1d")
 *
 * Also parses natural-language Grok Bot / OpenMausBot routine schedules
 * (e.g. "每天 09:00", "工作日 08:30", "Daily at 9:30 AM", "Every 2 hours", "0 9 * * 1-5").
 */

const VALID_KINDS = new Set(['cron', 'daily', 'weekly', 'interval']);

const DOW_NAME_MAP = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

const ZH_DOW_MAP = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

function pad2(n) {
  return String(Math.max(0, Number(n) || 0)).padStart(2, '0');
}

export function normalizeScheduleKind(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (VALID_KINDS.has(clean)) return clean;
  return 'daily';
}

function parseCronToken(token, min, max, isDow = false) {
  const out = new Set();
  const clean = String(token || '').trim().toLowerCase();
  if (!clean) throw new Error('Empty cron field');

  const mapValue = (rawVal) => {
    if (isDow && Object.prototype.hasOwnProperty.call(DOW_NAME_MAP, rawVal)) {
      return DOW_NAME_MAP[rawVal];
    }
    const n = Number(rawVal);
    if (!Number.isInteger(n)) {
      throw new Error(`Invalid cron number: "${rawVal}"`);
    }
    if (isDow && n === 7) return 0;
    if (n < min || n > max) {
      throw new Error(`Cron value ${n} out of range [${min}, ${max}]`);
    }
    return n;
  };

  for (const part of clean.split(',')) {
    const piece = part.trim();
    if (!piece) throw new Error('Empty cron list item');
    const [rangePart, stepPart] = piece.split('/');
    const step = stepPart !== undefined ? Number(stepPart) : 1;
    if (!Number.isInteger(step) || step <= 0) {
      throw new Error(`Invalid cron step: "${stepPart}"`);
    }
    if (rangePart === '*') {
      for (let v = min; v <= max; v += step) {
        out.add(isDow && v === 7 ? 0 : v);
      }
      continue;
    }
    if (rangePart.includes('-')) {
      const [rawStart, rawEnd] = rangePart.split('-');
      const start = mapValue(rawStart);
      const end = mapValue(rawEnd);
      if (start > end) {
        throw new Error(`Invalid cron range: "${rangePart}"`);
      }
      for (let v = start; v <= end; v += step) {
        out.add(v);
      }
      continue;
    }
    const single = mapValue(rangePart);
    if (stepPart !== undefined) {
      for (let v = single; v <= max; v += step) {
        out.add(v);
      }
    } else {
      out.add(single);
    }
  }
  return out;
}

export function parseCronExpression(expr) {
  const fields = String(expr || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (fields.length !== 5) {
    throw new Error('Cron expression must have exactly 5 fields (min hour dom month dow)');
  }
  return {
    minutes: parseCronToken(fields[0], 0, 59, false),
    hours: parseCronToken(fields[1], 0, 23, false),
    daysOfMonth: parseCronToken(fields[2], 1, 31, false),
    months: parseCronToken(fields[3], 1, 12, false),
    daysOfWeek: parseCronToken(fields[4], 0, 7, true),
    domWildcard: fields[2] === '*',
    dowWildcard: fields[4] === '*',
  };
}

export function parseTimeHHMM(raw) {
  const m = String(raw || '')
    .trim()
    .match(/^(\d{1,2})\s*[:：]\s*(\d{2})$/);
  if (!m) {
    throw new Error(`Invalid HH:MM time: "${raw}"`);
  }
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error(`Time out of range: "${raw}"`);
  }
  return { hour, minute, normalized: `${pad2(hour)}:${pad2(minute)}` };
}

export function parseWeeklyExpression(raw) {
  const trimmed = String(raw || '').trim();
  const m = trimmed.match(/^([0-7a-zA-Z,\-]+)\s+(\d{1,2}[:：]\d{2})$/);
  if (!m) {
    throw new Error(`Invalid weekly schedule "${raw}" (expected e.g. "1,3,5 09:00")`);
  }
  const days = parseCronToken(m[1], 0, 7, true);
  const time = parseTimeHHMM(m[2]);
  const sortedDays = Array.from(days).sort((a, b) => a - b);
  return {
    daysOfWeek: new Set(sortedDays),
    hour: time.hour,
    minute: time.minute,
    normalized: `${sortedDays.join(',')} ${time.normalized}`,
  };
}

export function parseIntervalMs(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  const m = clean.match(/^(\d+)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)$/);
  if (!m) {
    throw new Error(`Invalid interval "${raw}" (expected e.g. "30m", "2h", "1d")`);
  }
  const amount = Number(m[1]);
  const unit = m[2][0];
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error(`Interval amount must be positive: "${raw}"`);
  }
  let ms = 0;
  let normalized = '';
  if (unit === 'm') {
    ms = amount * 60_000;
    normalized = `${amount}m`;
  } else if (unit === 'h') {
    ms = amount * 3_600_000;
    normalized = `${amount}h`;
  } else {
    ms = amount * 86_400_000;
    normalized = `${amount}d`;
  }
  const minMs = 60_000;
  const maxMs = 30 * 86_400_000;
  if (ms < minMs || ms > maxMs) {
    throw new Error('Interval must be between 1m and 30d');
  }
  return { ms, normalized };
}

export function validateAndNormalizeSchedule(scheduleKind, scheduleExpr) {
  const kind = normalizeScheduleKind(scheduleKind);
  const rawExpr = String(scheduleExpr || '').trim();
  if (!rawExpr) {
    throw new Error('Schedule expression is required');
  }
  if (kind === 'cron') {
    parseCronExpression(rawExpr);
    return { scheduleKind: 'cron', scheduleExpr: rawExpr.replace(/\s+/g, ' ') };
  }
  if (kind === 'daily') {
    const parsed = parseTimeHHMM(rawExpr);
    return { scheduleKind: 'daily', scheduleExpr: parsed.normalized };
  }
  if (kind === 'weekly') {
    const parsed = parseWeeklyExpression(rawExpr);
    return { scheduleKind: 'weekly', scheduleExpr: parsed.normalized };
  }
  const parsed = parseIntervalMs(rawExpr);
  return { scheduleKind: 'interval', scheduleExpr: parsed.normalized };
}

function toCronEquivalent(scheduleKind, scheduleExpr) {
  const kind = normalizeScheduleKind(scheduleKind);
  if (kind === 'cron') return parseCronExpression(scheduleExpr);
  if (kind === 'daily') {
    const { hour, minute } = parseTimeHHMM(scheduleExpr);
    return parseCronExpression(`${minute} ${hour} * * *`);
  }
  if (kind === 'weekly') {
    const { daysOfWeek, hour, minute } = parseWeeklyExpression(scheduleExpr);
    const dow = Array.from(daysOfWeek).sort((a, b) => a - b).join(',');
    return parseCronExpression(`${minute} ${hour} * * ${dow}`);
  }
  return null;
}

function matchesCronDate(spec, date) {
  const month = date.getMonth() + 1;
  const dom = date.getDate();
  const dow = date.getDay();
  const hour = date.getHours();
  const minute = date.getMinutes();

  if (!spec.months.has(month)) return false;
  if (!spec.hours.has(hour)) return false;
  if (!spec.minutes.has(minute)) return false;

  const domMatch = spec.daysOfMonth.has(dom);
  const dowMatch = spec.daysOfWeek.has(dow);
  if (spec.domWildcard && spec.dowWildcard) return true;
  if (spec.domWildcard) return dowMatch;
  if (spec.dowWildcard) return domMatch;
  return domMatch || dowMatch;
}

/**
 * Compute the next fire Date strictly after `fromDate`.
 */
export function computeNextRunDate(scheduleKind, scheduleExpr, fromDate = new Date()) {
  const kind = normalizeScheduleKind(scheduleKind);
  const baseMs = fromDate instanceof Date ? fromDate.getTime() : new Date(fromDate).getTime();
  if (!Number.isFinite(baseMs)) return null;

  if (kind === 'interval') {
    const { ms } = parseIntervalMs(scheduleExpr);
    // Align to next whole minute at least `ms` from base (keeps clean slot keys)
    const targetMs = Math.ceil((baseMs + ms) / 60_000) * 60_000;
    return new Date(targetMs);
  }

  const spec = toCronEquivalent(kind, scheduleExpr);
  if (!spec) return null;

  // Start checking from the next whole minute strictly after baseMs
  const candidate = new Date(Math.floor(baseMs / 60_000) * 60_000 + 60_000);
  const maxSteps = 366 * 24 * 60; // Up to 1 leap year ahead
  for (let i = 0; i < maxSteps; i += 1) {
    if (!spec.months.has(candidate.getMonth() + 1)) {
      candidate.setMonth(candidate.getMonth() + 1, 1);
      candidate.setHours(0, 0, 0, 0);
      continue;
    }
    const domMatch = spec.daysOfMonth.has(candidate.getDate());
    const dowMatch = spec.daysOfWeek.has(candidate.getDay());
    const dayOk =
      (spec.domWildcard && spec.dowWildcard) ||
      (spec.domWildcard && dowMatch) ||
      (spec.dowWildcard && domMatch) ||
      (!spec.domWildcard && !spec.dowWildcard && (domMatch || dowMatch));
    if (!dayOk) {
      candidate.setDate(candidate.getDate() + 1);
      candidate.setHours(0, 0, 0, 0);
      continue;
    }
    if (!spec.hours.has(candidate.getHours())) {
      candidate.setHours(candidate.getHours() + 1, 0, 0, 0);
      continue;
    }
    if (matchesCronDate(spec, candidate)) {
      return new Date(candidate.getTime());
    }
    candidate.setMinutes(candidate.getMinutes() + 1, 0, 0);
  }
  return null;
}

export function computeNextRunIso(scheduleKind, scheduleExpr, fromDate = new Date()) {
  const next = computeNextRunDate(scheduleKind, scheduleExpr, fromDate);
  return next ? next.toISOString() : null;
}

/**
 * Deterministic minute-granularity slot key in local wall-clock time
 * so (job_id, slot_key) uniqueness prevents duplicate execution across restarts.
 */
export function formatSlotKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function extractClockTime(text) {
  const raw = String(text || '');
  // Match 12h AM/PM: "9:30 AM", "9pm", "8:00 p.m."
  const ampm = raw.match(/\b(\d{1,2})(?:\s*[:：]\s*(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
  if (ampm) {
    let h = Number(ampm[1]);
    const m = ampm[2] ? Number(ampm[2]) : 0;
    const isPm = ampm[3].toLowerCase().startsWith('p');
    if (h >= 1 && h <= 12 && m >= 0 && m <= 59) {
      if (isPm && h !== 12) h += 12;
      if (!isPm && h === 12) h = 0;
      return `${pad2(h)}:${pad2(m)}`;
    }
  }

  // Match Chinese "下午/晚上 8点半" or "早上 9:30" or "9点15分"
  const zhHintPm = /(下午|晚上|傍晚|晚间)/.test(raw);
  const zhClock = raw.match(/(\d{1,2})\s*(?:[:：]\s*(\d{2})|点\s*(半|\d{1,2})?)/);
  if (zhClock) {
    let h = Number(zhClock[1]);
    let m = 0;
    if (zhClock[2] !== undefined) {
      m = Number(zhClock[2]);
    } else if (zhClock[3] === '半') {
      m = 30;
    } else if (zhClock[3] !== undefined) {
      m = Number(zhClock[3]);
    }
    if (zhHintPm && h >= 1 && h <= 11) h += 12;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${pad2(h)}:${pad2(m)}`;
    }
  }

  // Plain 24h HH:MM
  const hhmm = raw.match(/\b(\d{1,2})\s*[:：]\s*(\d{2})\b/);
  if (hhmm) {
    const h = Number(hhmm[1]);
    const m = Number(hhmm[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${pad2(h)}:${pad2(m)}`;
    }
  }

  return null;
}

/**
 * Parse a free-form or structured Grok Bot / OpenMausBot routine schedule string
 * into an executable Agy Bot schedule. Never throws — falls back to a paused daily 09:00 default.
 */
export function parseRoutineSchedule(rawSchedule) {
  const originalSchedule = String(rawSchedule || '').trim();
  if (!originalSchedule) {
    return {
      parsed: false,
      scheduleKind: 'daily',
      scheduleExpr: '09:00',
      originalSchedule: '',
    };
  }

  // 1. Direct 5-field cron expression
  const cronCandidate = originalSchedule.replace(/^cron\s*[:：]?\s*/i, '').trim();
  if (/^[\d*/,\-a-zA-Z]+(?:\s+[\d*/,\-a-zA-Z]+){4}$/.test(cronCandidate)) {
    try {
      const normalized = validateAndNormalizeSchedule('cron', cronCandidate);
      return { parsed: true, ...normalized, originalSchedule };
    } catch {
      // fall through
    }
  }

  // 2. Direct interval ("every 30m", "每30分钟", "每2小时", "hourly", "every hour")
  if (/^(?:every\s+hour|hourly|每小时|每\s*1\s*小时)$/i.test(originalSchedule)) {
    return { parsed: true, scheduleKind: 'interval', scheduleExpr: '1h', originalSchedule };
  }
  const enInterval = originalSchedule.match(/(?:every|each)\s+(\d+)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)\b/i);
  if (enInterval) {
    try {
      const unit = enInterval[2][0].toLowerCase();
      const normalized = validateAndNormalizeSchedule('interval', `${enInterval[1]}${unit}`);
      return { parsed: true, ...normalized, originalSchedule };
    } catch {
      // fall through
    }
  }
  const zhInterval = originalSchedule.match(/每(?:隔)?\s*(\d+)\s*(分钟|分|小时|时|天)/);
  if (zhInterval) {
    const u = zhInterval[2].startsWith('分') ? 'm' : zhInterval[2].startsWith('天') ? 'd' : 'h';
    try {
      const normalized = validateAndNormalizeSchedule('interval', `${zhInterval[1]}${u}`);
      return { parsed: true, ...normalized, originalSchedule };
    } catch {
      // fall through
    }
  }
  if (/^\d+\s*[mhd]$/i.test(originalSchedule)) {
    try {
      const normalized = validateAndNormalizeSchedule('interval', originalSchedule);
      return { parsed: true, ...normalized, originalSchedule };
    } catch {
      // fall through
    }
  }

  const clock = extractClockTime(originalSchedule) || '09:00';
  const hasExplicitClock = extractClockTime(originalSchedule) !== null;

  // 3. Weekdays ("工作日", "weekdays", "mon-fri")
  if (/(工作日|周一至周五|周一到周五|weekdays?|mon\s*[-–]\s*fri)/i.test(originalSchedule)) {
    const { hour, minute } = parseTimeHHMM(clock);
    return {
      parsed: true,
      scheduleKind: 'cron',
      scheduleExpr: `${minute} ${hour} * * 1-5`,
      originalSchedule,
    };
  }

  // 4. Weekends ("周末", "weekends")
  if (/(周末|weekends?)/i.test(originalSchedule)) {
    return {
      parsed: true,
      scheduleKind: 'weekly',
      scheduleExpr: `0,6 ${clock}`,
      originalSchedule,
    };
  }

  // 5. Weekly Chinese ("每周一、三、五 09:00", "周日 20:00")
  const zhDays = new Set();
  for (const m of originalSchedule.matchAll(/(?:每周|星期|周)([一二三四五六日天])/g)) {
    const d = ZH_DOW_MAP[m[1]];
    if (d !== undefined) zhDays.add(d);
  }
  // Also handle "每周一、三、五" shorthand after first 周
  const zhListMatch = originalSchedule.match(/(?:每周|星期|周)([一二三四五六日天](?:[、,，和与\s]+[一二三四五六日天])+)/);
  if (zhListMatch) {
    for (const ch of zhListMatch[1]) {
      if (Object.prototype.hasOwnProperty.call(ZH_DOW_MAP, ch)) {
        zhDays.add(ZH_DOW_MAP[ch]);
      }
    }
  }
  if (zhDays.size > 0) {
    const daysStr = Array.from(zhDays).sort((a, b) => a - b).join(',');
    return {
      parsed: true,
      scheduleKind: 'weekly',
      scheduleExpr: `${daysStr} ${clock}`,
      originalSchedule,
    };
  }

  // 6. Weekly English ("Every Monday 09:00", "Mon, Wed, Fri at 08:30")
  const enDays = new Set();
  for (const [name, num] of Object.entries(DOW_NAME_MAP)) {
    if (new RegExp(`\\b${name}\\b`, 'i').test(originalSchedule)) {
      enDays.add(num);
    }
  }
  if (enDays.size > 0) {
    const daysStr = Array.from(enDays).sort((a, b) => a - b).join(',');
    return {
      parsed: true,
      scheduleKind: 'weekly',
      scheduleExpr: `${daysStr} ${clock}`,
      originalSchedule,
    };
  }

  // 7. Daily ("每天 09:00", "每日", "daily", "every day", or bare "09:00")
  if (/(每天|每日|daily|every\s*day|每早|每晚|早上|晚上)/i.test(originalSchedule) || hasExplicitClock) {
    return {
      parsed: true,
      scheduleKind: 'daily',
      scheduleExpr: clock,
      originalSchedule,
    };
  }

  // Unparseable natural language — default to daily 09:00 (kept paused so user can review)
  return {
    parsed: false,
    scheduleKind: 'daily',
    scheduleExpr: '09:00',
    originalSchedule,
  };
}
