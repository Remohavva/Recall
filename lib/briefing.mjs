
import {addAlert,str} from './model.mjs';

export function createDailyBriefing(d, env, t = Date.now()) {
  if (env.ENABLE_DAILY_BRIEFING !== 'true') {
    return null;
  }

  const time = env.DAILY_BRIEFING_TIME || '09:00';

  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return null;
  }

  const [hour, minute] = time.split(':').map(Number);

  const offset = 19800000;
  const local = new Date(t + offset);
  const date = local.toISOString().slice(0, 10);

  const nowMinute =
    local.getUTCHours() * 60 + local.getUTCMinutes();

  const targetMinute = hour * 60 + minute;

  if (
    nowMinute < targetMinute ||
    nowMinute >= targetMinute + 120
  ) {
    return null;
  }

  const key = 'briefing:' + date;

  if (d.alerts.some(a => a.dedup_key === key)) {
    return null;
  }

  const tomorrow = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate() + 1
  ) - offset;

  const recent = d.alerts.filter(a =>
    String(a.dedup_key || '').startsWith('match:') &&
    a.created_at > t - 86400000 &&
    a.created_at <= t
  );

  const due = d.reminders.filter(r =>
    r.kind === 'scheduled' &&
    r.status === 'active' &&
    r.due_at >= t &&
    r.due_at < tomorrow
  ).sort((a,b) => a.due_at - b.due_at);

  const failed = d.checks.filter(c =>
    c.status === 'failed' &&
    c.checked_at > t - 86400000 &&
    c.checked_at <= t
  ).length;

  const active = d.reminders.filter(r =>
    r.kind === 'tracker' &&
    r.status === 'active'
  ).length;

  const clock = value => new Intl.DateTimeFormat(
    'en-IN',
    {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: '2-digit'
    }
  ).format(new Date(value));

  const lines = [
    recent.length + ' new verified discoveries; ' +
    due.length + ' reminders remaining today. ' +
    failed + ' failed checks in the last 24 hours.',

    active + ' active internet trackers.'
  ];

  if (recent.length) {
    lines.push('', 'Recent discoveries:');

    for (const a of recent.slice(0, 5)) {
      lines.push(
        '- ' + str(a.title, 100) +
        ': ' + str(a.message, 220)
      );
    }
  }

  if (due.length) {
    lines.push('', 'Upcoming reminders today:');

    for (const r of due.slice(0, 8)) {
      lines.push(
        '- ' + clock(r.due_at) +
        ' - ' + str(r.title, 100)
      );
    }
  }

  lines.push(
    '',
    'Open Recall Inbox for individual alerts and original source links.'
  );

  return addAlert(d, {
    reminder_id: '__daily_briefing__',
    title: 'Recall daily briefing - ' + date,
    message: lines.join('\n').slice(0, 2800),
    source_url: '',
    evidence: 'Summary of saved reminders and verified research alerts.',
    dedup_key: key
  }, t);
}
