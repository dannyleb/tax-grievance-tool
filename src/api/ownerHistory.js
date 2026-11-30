/**
 * Cross-roll-year comparison via ORPTS Socrata.
 *
 * Queries the same parcel across multiple roll years (2021–2025) to detect
 * ownership changes and assessment trends. This surfaces transfers that
 * happened between annual roll snapshots.
 */

const BASE_URL = 'https://data.ny.gov/resource/7vem-aaz7.json';
const APP_TOKEN = import.meta.env.VITE_SOCRATA_APP_TOKEN || '';

function buildHeaders() {
  const headers = { Accept: 'application/json' };
  if (APP_TOKEN) headers['X-App-Token'] = APP_TOKEN;
  return headers;
}

/**
 * Fetch the same parcel across all available roll years.
 * Returns an array sorted newest-first with ownership and assessment data.
 */
export async function getOwnerHistory({ swis, printKey }) {
  if (!swis || !printKey) return [];

  const where = `swis_code='${swis}' AND print_key_code='${printKey}'`;
  const select = [
    'roll_year',
    'primary_owner_first_name', 'primary_owner_last_name',
    'assessment_total', 'assessment_land', 'full_market_value',
    'deed_book', 'page',
  ].join(',');

  const url = new URL(BASE_URL);
  url.searchParams.set('$where', where);
  url.searchParams.set('$select', select);
  url.searchParams.set('$order', 'roll_year DESC');
  url.searchParams.set('$limit', '10');

  try {
    const res = await fetch(url.toString(), { headers: buildHeaders() });
    if (!res.ok) return [];
    const rows = await res.json();
    return rows.map(normalizeHistoryRow);
  } catch {
    return [];
  }
}

function normalizeHistoryRow(row) {
  const ownerName = [
    row.primary_owner_first_name,
    row.primary_owner_last_name,
  ].filter(Boolean).join(' ') || row.primary_owner_last_name || '';

  return {
    rollYear: row.roll_year,
    ownerName,
    assessmentTotal: parseFloat(row.assessment_total) || 0,
    assessmentLand: parseFloat(row.assessment_land) || 0,
    fullMarketValue: parseFloat(row.full_market_value) || 0,
    deedBook: row.deed_book || null,
    deedPage: row.page || null,
  };
}

/**
 * Analyze the history to detect ownership changes and assessment trends.
 */
export function analyzeHistory(history) {
  if (!history.length) return null;

  const ownerChanges = [];
  for (let i = 0; i < history.length - 1; i++) {
    const newer = history[i];
    const older = history[i + 1];
    if (newer.ownerName.toLowerCase() !== older.ownerName.toLowerCase()) {
      ownerChanges.push({
        fromYear: older.rollYear,
        toYear: newer.rollYear,
        fromOwner: older.ownerName,
        toOwner: newer.ownerName,
        newDeedBook: newer.deedBook,
        newDeedPage: newer.deedPage,
      });
    }
  }

  const newest = history[0];
  const oldest = history[history.length - 1];
  const assessmentChange = oldest.assessmentTotal > 0
    ? ((newest.assessmentTotal - oldest.assessmentTotal) / oldest.assessmentTotal) * 100
    : null;
  const marketValueChange = oldest.fullMarketValue > 0
    ? ((newest.fullMarketValue - oldest.fullMarketValue) / oldest.fullMarketValue) * 100
    : null;

  return {
    history,
    ownerChanges,
    assessmentChange,
    marketValueChange,
    yearsOfData: history.length,
    latestRollYear: newest.rollYear,
    oldestRollYear: oldest.rollYear,
  };
}
