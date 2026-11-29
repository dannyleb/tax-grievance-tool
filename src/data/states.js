/**
 * New York State property tax grievance process.
 * This tool is exclusively for NYS residents.
 */
export const STATES = [
  {
    abbr: 'NY', name: 'New York',
    appealName: 'Grievance',
    body: 'Board of Assessment Review (BAR)',
    deadline: '4th Tuesday of May (Grievance Day)',
    form: 'RP-524',
    formUrl: 'https://www.tax.ny.gov/pdf/current_forms/orpts/rp524_fill_in.pdf',
    infoUrl: 'https://www.tax.ny.gov/pit/property/grievance/',
    dataStatus: 'full',
  },
];

export const STATE_MAP = Object.fromEntries(STATES.map(s => [s.abbr, s]));
