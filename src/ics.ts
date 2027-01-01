// Calendar (ICS) parsing. Pure functions with no DOM or app state, so they
// can be unit tested on their own.

import type { ImportCandidate } from './types';

export type IcsEvent = Record<string, string>;

const FOTBALL_CALENDAR_ENDPOINT =
  'https://www.fotball.no/footballapi/Calendar/GetCalendar?teamId=';

// Query params that carry a fotball.no team id.
const TEAM_ID_PARAMS = ['fiksid', 'teamid'];

// Accepts a team page (…/lag/hjem/?fiksId=163934), a bare team id, or any
// .ics URL, and returns the address to actually fetch. Anything unrecognised
// is passed through untouched so other calendar providers still work.
export function resolveCalendarUrl(input: string): string {
  const raw = String(input || '').trim();
  if (!raw) return '';

  if (/^\d+$/.test(raw)) return FOTBALL_CALENDAR_ENDPOINT + raw;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    try {
      url = new URL(`https://${raw}`);
    } catch {
      return raw;
    }
  }

  // Already a calendar feed — leave it alone.
  if (/GetCalendar/i.test(url.pathname + url.search)) return url.href;

  for (const [key, value] of url.searchParams) {
    if (TEAM_ID_PARAMS.includes(key.toLowerCase()) && /^\d+$/.test(value)) {
      return FOTBALL_CALENDAR_ENDPOINT + value;
    }
  }

  return url.href;
}

// Undo RFC 5545 text escaping: \n \N -> newline, \\ \, \; -> literal.
function unescapeIcsText(v: string): string {
  return v.replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}

// Accepts 20260914T170000Z (UTC), 20260914T170000 (floating/TZID) and 20260914.
// Values without a Z are read as local time, which is what we want for a
// Norwegian calendar on a Norwegian device; a Z value is exact either way.
export function parseIcsDate(value: string): number {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(String(value).trim());
  if (!m) return NaN;
  const [, y, mo, d, h, mi, s, z] = m;
  const year = +y, month = +mo - 1, day = +d;
  const hour = +(h || 0), minute = +(mi || 0), second = +(s || 0);
  return z
    ? Date.UTC(year, month, day, hour, minute, second)
    : new Date(year, month, day, hour, minute, second).getTime();
}

// Minimal VEVENT reader: unfolds continuation lines, then collects
// property values per event, keyed by upper-case property name.
export function parseIcs(text: string): IcsEvent[] {
  const unfolded = text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n[ \t]/g, '');

  const events: IcsEvent[] = [];
  let current: IcsEvent | null = null;

  for (const rawLine of unfolded.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.toUpperCase() === 'BEGIN:VEVENT') { current = {}; continue; }
    if (line.toUpperCase() === 'END:VEVENT') {
      if (current) events.push(current);
      current = null;
      continue;
    }
    if (!current) continue;

    const colon = line.indexOf(':');
    if (colon === -1) continue;

    const [name] = line.slice(0, colon).split(';');
    current[name.toUpperCase()] = line.slice(colon + 1);
  }

  return events;
}

const TEAM_SEPARATORS = [' - ', ' – ', ' — ', ' vs ', ' vs. '];

function splitTeams(s: string): { homeTeam: string; awayTeam: string } | null {
  for (const sep of TEAM_SEPARATORS) {
    const i = s.indexOf(sep);
    if (i > 0) {
      const homeTeam = s.slice(0, i).trim();
      const awayTeam = s.slice(i + sep.length).trim();
      if (homeTeam && awayTeam) return { homeTeam, awayTeam };
    }
  }
  return null;
}

// Summaries come in a few shapes, e.g. "Rosenborg - Molde" or
// "4. divisjon: Rosenborg - Molde". Pull off a competition prefix only when
// what remains still splits into two teams.
export function parseSummary(
  summary: string,
): { homeTeam: string; awayTeam: string; competition: string } | null {
  let rest = summary.trim();
  let competition = '';

  const colon = rest.indexOf(':');
  if (colon > 0) {
    const after = rest.slice(colon + 1).trim();
    if (splitTeams(after)) {
      competition = rest.slice(0, colon).trim();
      rest = after;
    }
  }

  const teams = splitTeams(rest);
  if (!teams) return null;
  return { ...teams, competition };
}

export function icsEventToMatch(ev: IcsEvent): ImportCandidate | null {
  const summary = ev.SUMMARY ? unescapeIcsText(ev.SUMMARY) : '';
  const kickoffAt = ev.DTSTART ? parseIcsDate(ev.DTSTART) : NaN;
  if (!summary || Number.isNaN(kickoffAt)) return null;

  const parsed = parseSummary(summary);
  if (!parsed) return null;

  let competition = parsed.competition;
  if (!competition && ev.DESCRIPTION) {
    const desc = unescapeIcsText(ev.DESCRIPTION);
    const m = /(?:turnering|konkurranse|serie)\s*[:\-]\s*(.+)/i.exec(desc);
    if (m) competition = m[1].split('\n')[0].trim();
  }

  return {
    uid: ev.UID ? ev.UID.trim() : '',
    homeTeam: parsed.homeTeam,
    awayTeam: parsed.awayTeam,
    competition,
    kickoffAt,
  };
}
