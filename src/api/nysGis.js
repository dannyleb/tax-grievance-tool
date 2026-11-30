/**
 * NYS Statewide Tax Parcels (ArcGIS FeatureServer) — enrichment layer.
 *
 * Covers 38 of 62 counties with enriched fields (sqft, beds, baths, year built,
 * building style) that ORPTS Socrata does not expose.
 *
 * Endpoint: services6.arcgis.com/.../NYS_Tax_Parcels_Public/FeatureServer/1
 */

import { proxyFetch } from '../utils/proxyFetch';

const BASE_URL =
  'https://services6.arcgis.com/EbVsqZ18sv1kVJ3k/arcgis/rest/services/NYS_Tax_Parcels_Public/FeatureServer/1/query';

const ENRICHMENT_FIELDS = [
  'PRIMARY_OWNER', 'PARCEL_ADDR', 'SWIS', 'PRINT_KEY', 'SBL',
  'COUNTY_NAME', 'MUNI_NAME', 'PROP_CLASS',
  'TOTAL_AV', 'LAND_AV', 'FULL_MARKET_VAL',
  'SQFT_LIVING', 'GFA', 'NBR_BEDROOMS', 'NBR_FULL_BATHS', 'NBR_KITCHENS',
  'YR_BLT', 'BLDG_STYLE', 'BLDG_STYLE_DESC',
  'HEAT_TYPE_DESC', 'FUEL_TYPE_DESC', 'WATER_DESC', 'SEWER_DESC',
  'SQ_FT', 'ACRES', 'FRONT', 'DEPTH',
  'ROLL_YR',
].join(',');

// Counties covered by the statewide service (as returned by the API)
const COVERED_COUNTIES = new Set([
  'Albany', 'Bronx', 'Broome', 'Cayuga', 'Chautauqua', 'Cortland',
  'Erie', 'Genesee', 'Greene', 'Hamilton', 'Kings', 'Lewis',
  'Livingston', 'Montgomery', 'NewYork', 'Oneida', 'Onondaga',
  'Ontario', 'Orange', 'Oswego', 'Otsego', 'Putnam', 'Queens',
  'Rensselaer', 'Richmond', 'Rockland', 'Schuyler', 'StLawrence',
  'Steuben', 'Suffolk', 'Sullivan', 'Tioga', 'Tompkins', 'Ulster',
  'Warren', 'Wayne', 'Westchester', 'Wyoming',
]);

/**
 * Check if a county has enrichment data available.
 * County name must match the GIS format (no spaces, e.g. "StLawrence").
 */
export function hasGisEnrichment(countyName) {
  if (!countyName) return false;
  // Try exact match first, then without spaces
  return COVERED_COUNTIES.has(countyName) ||
    COVERED_COUNTIES.has(countyName.replace(/\s+/g, ''));
}

/**
 * Fetch enriched parcel data by SWIS + print key.
 * Returns null if the county is not covered or no match is found.
 */
export async function getGisEnrichment({ swis, printKey }) {
  if (!swis || !printKey) return null;

  const where = `SWIS='${swis}' AND PRINT_KEY='${printKey}'`;
  const url = `${BASE_URL}?where=${encodeURIComponent(where)}&outFields=${ENRICHMENT_FIELDS}&returnGeometry=false&f=json&resultRecordCount=1`;

  try {
    const data = await proxyFetch(url);
    const features = data?.features;
    if (!features?.length) return null;
    return normalizeEnrichment(features[0].attributes);
  } catch {
    return null;
  }
}

/**
 * Search for parcels by SWIS + address fragment via the GIS layer.
 * Useful as a cross-check against ORPTS results.
 */
export async function gisSearchByAddress({ swis, address, limit = 10 }) {
  const street = address.trim().toUpperCase().split(' ')[0];
  const where = `SWIS='${swis}' AND UPPER(PARCEL_ADDR) LIKE '%${street}%'`;
  const url = `${BASE_URL}?where=${encodeURIComponent(where)}&outFields=${ENRICHMENT_FIELDS}&returnGeometry=false&f=json&resultRecordCount=${limit}`;

  try {
    const data = await proxyFetch(url);
    return (data?.features || []).map(f => normalizeEnrichment(f.attributes));
  } catch {
    return [];
  }
}

function normalizeEnrichment(attrs) {
  return {
    // Enrichment fields not available in ORPTS Socrata
    sqftLiving: attrs.SQFT_LIVING || null,
    gfa: attrs.GFA || null,
    bedrooms: attrs.NBR_BEDROOMS || null,
    bathrooms: attrs.NBR_FULL_BATHS || null,
    kitchens: attrs.NBR_KITCHENS || null,
    yearBuilt: attrs.YR_BLT || null,
    buildingStyle: attrs.BLDG_STYLE_DESC || null,
    heatType: attrs.HEAT_TYPE_DESC || null,
    fuelType: attrs.FUEL_TYPE_DESC || null,
    waterSupply: attrs.WATER_DESC || null,
    sewerType: attrs.SEWER_DESC || null,
    lotSqft: attrs.SQ_FT || null,
    lotAcres: attrs.ACRES || null,
    // Mirror fields (can cross-check with ORPTS)
    gisOwner: attrs.PRIMARY_OWNER || null,
    gisTotalAv: attrs.TOTAL_AV || null,
    gisFullMarketVal: attrs.FULL_MARKET_VAL || null,
    gisRollYear: attrs.ROLL_YR || null,
  };
}
