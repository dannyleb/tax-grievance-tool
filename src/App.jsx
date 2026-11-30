import { useState } from 'react';
import Header from './components/Header';
import LocationSelector from './components/LocationSelector';
import AddressSearch from './components/AddressSearch';
import ParcelCard from './components/ParcelCard';
import CompsTable from './components/CompsTable';
import GrievancePanel from './components/GrievancePanel';
import ParcelMap from './components/ParcelMap';
import TownStatsPanel from './components/TownStatsPanel';
import OwnerHistoryPanel from './components/OwnerHistoryPanel';
import { searchByAddress, getComparables, normalizeParcel, analyzeOverassessment, getTaxRates, calcEstimatedTax } from './api/orpts';
import { getGisEnrichment, hasGisEnrichment } from './api/nysGis';
import { getOwnerHistory, analyzeHistory } from './api/ownerHistory';
import { getMunicipalities } from './data/swis';

export default function App() {
  const [selectedState, setSelectedState] = useState(null);
  const [county, setCounty] = useState('');
  const [stateCounty, setStateCounty] = useState(null);
  const [municipality, setMunicipality] = useState(null);
  const [searchResults, setSearchResults] = useState([]);
  const [selectedParcel, setSelectedParcel] = useState(null);
  const [comps, setComps] = useState([]);
  const [analysis, setAnalysis] = useState(null);
  const [taxRates, setTaxRates] = useState([]);
  const [subjectTax, setSubjectTax] = useState(null);
  const [historyAnalysis, setHistoryAnalysis] = useState(null);
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  function resetParcelState() {
    setSearchResults([]);
    setSelectedParcel(null);
    setComps([]);
    setAnalysis(null);
    setTaxRates([]);
    setSubjectTax(null);
    setHistoryAnalysis(null);
    setError('');
  }

  // States with statewide APIs that need no county/municipality selection
  const DIRECT_STATES = new Set(['FL']);

  function handleStateChange(s) {
    setSelectedState(s);
    setCounty('');
    setStateCounty(null);
    setMunicipality(null);
    resetParcelState();
    setStep(DIRECT_STATES.has(s?.abbr) ? 2 : 1);
  }

  function handleCountyChange(c) {
    setCounty(c);
    setMunicipality(null);
    resetParcelState();
    setStep(1);
  }

  function handleStateCountyChange(c) {
    setStateCounty(c);
    resetParcelState();
    const abbr = selectedState?.abbr;
    let hasData = false;
    if (abbr === 'TX') hasData = c && TX_COUNTY_MAP[c]?.dataStatus === 'full';
    else if (abbr === 'IL' || abbr === 'WA') {
      hasData = c && selectedState.counties?.find(x => x.name === c)?.dataStatus === 'full';
    }
    setStep(hasData ? 2 : 1);
  }

  function handleMunicipalityChange(m) {
    setMunicipality(m);
    resetParcelState();
    setStep(2);
  }

  // ── NY search ──────────────────────────────────────────────────────────────
  async function handleSearch(address) {
    setError('');
    setLoading(true);
    setSearchResults([]);
    setSelectedParcel(null);
    setComps([]);
    setAnalysis(null);

    try {
      const abbr = selectedState?.abbr;
      if (abbr === 'TX') await handleTxSearch(address);
      else if (abbr === 'IL') await handleILSearch(address);
      else if (abbr === 'WA') await handleWASearch(address);
      else if (abbr === 'FL') await handleFLSearch(address);
      else if (abbr === 'PA') await handlePASearch(address);
      else await handleNySearch(address);
    } finally {
      setLoading(false);
    }
  }

  async function handleNySearch(address) {
    try {
      const raw = await searchByAddress({ swis: municipality.swis, municipalityName: municipality.name, streetAddress: address });
      if (!raw.length) {
        setError('No parcels found. Try a partial street name (e.g. "Cronin" instead of "123 Cronin Rd").');
        return;
      }
      const seen = new Set();
      const normalized = raw.map(normalizeParcel).filter(p => {
        if (seen.has(p.printKey)) return false;
        seen.add(p.printKey);
        return true;
      });
      setSearchResults(normalized);
      setStep(3);
      if (normalized.length === 1) await doSelectNyParcel(normalized[0]);
    } catch {
      setError('Error connecting to the NY assessment database. Please try again.');
    }
  }

  async function handleTxSearch(address) {
    try {
      const raw = await txSearchByAddress({ county: stateCounty, streetAddress: address });
      if (!raw.length) {
        setError('No parcels found. Try a partial street name (e.g. "Main" instead of "123 Main St").');
        return;
      }
      const normalized = raw.map(r => normalizeTxParcel(r, stateCounty));
      setSearchResults(normalized);
      setStep(3);
      if (normalized.length === 1) await doSelectTxParcel(normalized[0]);
    } catch (e) {
      if (e.message === 'UNSUPPORTED_COUNTY') {
        setError(`Parcel data for ${stateCounty} County is not yet available. Check back soon.`);
      } else {
        setError('Error connecting to the Texas appraisal database. Please try again.');
      }
    }
  }

  async function handleILSearch(address) {
    try {
      const results = await cookSearchByAddress({ streetAddress: address });
      if (!results.length) {
        setError('No parcels found. Try a partial street name (e.g. "Main" instead of "123 Main St").');
        return;
      }
      setSearchResults(results);
      setStep(3);
      if (results.length === 1) await doSelectILParcel(results[0]);
    } catch {
      setError('Error connecting to the Cook County assessor database. Please try again.');
    }
  }

  async function handleWASearch(address) {
    try {
      const raw = await kingSearchByAddress({ streetAddress: address });
      if (!raw.length) {
        setError('No parcels found. Try a partial street name (e.g. "Main" instead of "123 Main St").');
        return;
      }
      const results = raw.map(normalizeKingParcel);
      setSearchResults(results);
      setStep(3);
      if (results.length === 1) await doSelectWAParcel(results[0]);
    } catch {
      setError('Error connecting to the King County assessor database. Please try again.');
    }
  }

  // ── NY parcel selection ────────────────────────────────────────────────────
  async function doSelectNyParcel(parcel) {
    setSelectedParcel(parcel);
    setComps([]); setAnalysis(null); setTaxRates([]); setSubjectTax(null);
    setHistoryAnalysis(null);
    setLoading(true); setError('');
    try {
      const [rawComps, rates, enrichment, history] = await Promise.all([
        getComparables({ swis: parcel.swis, propertyClass: parcel.propertyClass, fullMarketValue: parcel.fullMarketValue, limit: 30 }),
        getTaxRates(parcel.swis).catch(() => []),
        hasGisEnrichment(parcel.county)
          ? getGisEnrichment({ swis: parcel.swis, printKey: parcel.printKey }).catch(() => null)
          : Promise.resolve(null),
        getOwnerHistory({ swis: parcel.swis, printKey: parcel.printKey }).catch(() => []),
      ]);

      // Merge GIS enrichment into parcel
      const enrichedParcel = enrichment
        ? { ...parcel, ...enrichment }
        : parcel;
      setSelectedParcel(enrichedParcel);

      const normalized = rawComps.map(normalizeParcel).filter(c => c.printKey !== parcel.printKey);
      setComps(normalized);
      setTaxRates(rates);
      setSubjectTax(calcEstimatedTax(enrichedParcel, rates));
      setAnalysis(analyzeOverassessment(enrichedParcel, normalized, municipality.equalizationRate));
      setHistoryAnalysis(analyzeHistory(history));
      setStep(4);
    } catch {
      setError('Error fetching comparable properties. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  // ── TX parcel selection ────────────────────────────────────────────────────
  async function doSelectTxParcel(parcel) {
    setSelectedParcel(parcel);
    setComps([]); setAnalysis(null); setTaxRates([]); setSubjectTax(null);
    setLoading(true); setError('');
    try {
      const rawComps = await txGetComparables({
        county: stateCounty,
        propid: parcel.printKey,
        propcategorycode: parcel.propertyClass,
        nbhdcode: parcel.neighborhoodCode,
        buildingSqft: parcel.buildingSqft,
        limit: 30,
      });
      const normalized = rawComps.map(r => normalizeTxParcel(r, stateCounty));
      setComps(normalized);
      setAnalysis(analyzeTxAppraisal(parcel, normalized));
      setStep(4);
    } catch {
      setError('Error fetching comparable properties. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  // ── IL parcel selection ────────────────────────────────────────────────────
  async function doSelectILParcel(parcel) {
    setSelectedParcel(parcel);
    setComps([]); setAnalysis(null); setTaxRates([]); setSubjectTax(null);
    setLoading(true); setError('');
    try {
      const rawComps = await cookGetComparables({
        pin: parcel.printKey,
        nbhd: parcel.neighborhoodCode,
        cls: parcel.propertyClass,
        buildingSqft: parcel.buildingSqft,
        limit: 30,
      });
      setComps(rawComps);
      setAnalysis(analyzeTxAppraisal(parcel, rawComps));
      setStep(4);
    } catch {
      setError('Error fetching comparable properties. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleFLSearch(address) {
    try {
      const raw = await flSearchByAddress({ streetAddress: address });
      if (!raw.length) {
        setError('No parcels found. Try a partial street name (e.g. "Oak" instead of "123 Oak St").');
        return;
      }
      const results = raw.map(normalizeFlParcel);
      setSearchResults(results);
      setStep(3);
      if (results.length === 1) await doSelectFLParcel(results[0]);
    } catch {
      setError('Error connecting to the Florida statewide cadastral database. Please try again.');
    }
  }

  async function doSelectFLParcel(parcel) {
    setSelectedParcel(parcel);
    setComps([]); setAnalysis(null); setTaxRates([]); setSubjectTax(null);
    setLoading(true); setError('');
    try {
      const rawComps = await flGetComparables({
        parcelId: parcel.printKey,
        dorUc: parseInt(parcel.propertyClass, 10),
        city: parcel.neighborhoodCode,
        buildingSqft: parcel.buildingSqft,
        limit: 30,
      });
      const normalized = rawComps.map(normalizeFlParcel);
      setComps(normalized);
      setAnalysis(analyzeTxAppraisal(parcel, normalized));
      setStep(4);
    } catch {
      setError('Error fetching comparable properties. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handlePASearch(address) {
    // Dispatch to correct PA county
    if (stateCounty === 'Philadelphia') {
      try {
        const results = await phillySearchByAddress({ streetAddress: address });
        if (!results.length) {
          setError('No parcels found. Try a partial street name.');
          return;
        }
        setSearchResults(results);
        setStep(3);
        if (results.length === 1) await doSelectPAParcel(results[0]);
      } catch {
        setError('Error connecting to the Philadelphia OPA database. Please try again.');
      }
    } else {
      setError(`Parcel data for ${stateCounty} County is not yet available.`);
    }
  }

  async function doSelectPAParcel(parcel) {
    setSelectedParcel(parcel);
    setComps([]); setAnalysis(null); setTaxRates([]); setSubjectTax(null);
    setLoading(true); setError('');
    try {
      const comps = await phillyGetComparables({
        parcelNumber: parcel.printKey,
        buildingCode: parcel.propertyClass,
        zip: parcel.neighborhoodCode,
        buildingSqft: parcel.buildingSqft,
        limit: 30,
      });
      setComps(comps);
      setAnalysis(analyzeTxAppraisal(parcel, comps));
      setStep(4);
    } catch {
      setError('Error fetching comparable properties. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  // ── WA parcel selection ────────────────────────────────────────────────────
  async function doSelectWAParcel(parcel) {
    setSelectedParcel(parcel);
    setComps([]); setAnalysis(null); setTaxRates([]); setSubjectTax(null);
    setLoading(true); setError('');
    try {
      const rawComps = await kingGetComparables({
        pin: parcel.printKey,
        preuseCode: parcel.propertyClass,
        city: parcel.neighborhoodCode,
        lotSqft: parcel.buildingSqft,
        limit: 30,
      });
      const normalized = rawComps.map(normalizeKingParcel);
      setComps(normalized);
      setAnalysis(analyzeTxAppraisal(parcel, normalized));
      setStep(4);
    } catch {
      setError('Error fetching comparable properties. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSelectParcel(parcel) {
    setLoading(true);
    const abbr = selectedState?.abbr;
    if (abbr === 'TX') await doSelectTxParcel(parcel);
    else if (abbr === 'IL') await doSelectILParcel(parcel);
    else if (abbr === 'WA') await doSelectWAParcel(parcel);
    else if (abbr === 'FL') await doSelectFLParcel(parcel);
    else if (abbr === 'PA') await doSelectPAParcel(parcel);
    else await doSelectNyParcel(parcel);
  }

  function handleReset() {
    resetParcelState();
    const abbr = selectedState?.abbr;
    if (abbr === 'NY') setStep(municipality ? 2 : 1);
    else if (DIRECT_STATES.has(abbr)) setStep(2);
    else setStep(stateCountyHasData ? 2 : 1);
  }

  const isTX = selectedState?.abbr === 'TX';
  const isIL = selectedState?.abbr === 'IL';
  const isWA = selectedState?.abbr === 'WA';
  const isFL = selectedState?.abbr === 'FL';
  const isPA = selectedState?.abbr === 'PA';
  const isNY = selectedState?.abbr === 'NY';
  const isCountyState = isTX || isIL || isWA || isPA;
  const isDirectState = isFL;

  const stateCountyHasData = isCountyState && stateCounty && (() => {
    if (isTX) return TX_COUNTY_MAP[stateCounty]?.dataStatus === 'full';
    return selectedState.counties?.find(x => x.name === stateCounty)?.dataStatus === 'full';
  })();

  const showAddressSearch = isDirectState
    ? true
    : isCountyState
    ? (step >= 2 && stateCountyHasData)
    : (step >= 2 && municipality);

  const effectiveMunicipality = (() => {
    if (isNY) return municipality;
    if (isTX) return stateCounty ? { name: stateCounty + ' County, TX', swis: null, equalizationRate: 1.0 } : null;
    if (isIL) return stateCounty ? { name: stateCounty + ' County, IL', swis: null, equalizationRate: 1.0 } : null;
    if (isWA) return stateCounty ? { name: stateCounty + ' County, WA', swis: null, equalizationRate: 1.0 } : null;
    if (isFL) return { name: 'Florida', swis: null, equalizationRate: 1.0 };
    if (isPA) return stateCounty ? { name: stateCounty + ' County, PA', swis: null, equalizationRate: 1.0 } : null;
    return null;
  })();

  return (
    <div className="min-h-screen bg-slate-50">
      <Header />

      <main className="max-w-5xl mx-auto px-3 sm:px-4 py-4 sm:py-8 space-y-4 sm:space-y-6">
        <LocationSelector
          selectedState={selectedState}
          county={county}
          municipality={municipality}
          onStateChange={handleStateChange}
          onCountyChange={handleCountyChange}
          onMunicipalityChange={handleMunicipalityChange}
          municipalities={county ? getMunicipalities(county) : []}
        />

        {showAddressSearch && (
          <AddressSearch
            municipality={effectiveMunicipality}
            selectedState={selectedState}
            onSearch={handleSearch}
            loading={loading}
            onReset={handleReset}
          />
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm">
            {error}
          </div>
        )}

        {loading && (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600"></div>
            <span className="ml-3 text-slate-600">Querying NY assessment database...</span>
          </div>
        )}

        {step === 3 && searchResults.length > 0 && !selectedParcel && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-6">
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-lg font-semibold text-slate-800">
                {searchResults.length} parcel{searchResults.length !== 1 ? 's' : ''} found
              </h2>
              {searchResults[0]?.rollYear && (
                <span className="text-xs font-medium bg-amber-100 text-amber-800 px-2.5 py-1 rounded-full border border-amber-200">
                  {searchResults[0].rollYear} Assessment Roll
                </span>
              )}
            </div>
            <p className="text-sm text-slate-500 mb-3">Select your property below</p>
            <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
              <strong>Note:</strong> This data is from the {searchResults[0]?.rollYear || 'most recent'} Final Assessment Roll
              (NYS ORPTS). Assessment rolls are annual snapshots — owner names and valuations
              reflect the Taxable Status Date (typically March 1) and may not include recent sales or transfers.
            </div>
            <div className="space-y-2">
              {searchResults.map(p => (
                <button
                  key={p.printKey}
                  onClick={() => handleSelectParcel(p)}
                  className="w-full text-left px-4 py-3 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50 transition-colors"
                >
                  <div className="font-medium text-slate-800">{p.address}</div>
                  <div className="text-sm text-slate-500">
                    Owner: {p.ownerName || 'N/A'} &middot; Class: {p.propertyClass} ({p.propertyClassDesc})
                    &middot; Assessed: ${p.assessmentTotal.toLocaleString()}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {selectedParcel && !loading && (
          <ParcelCard
            parcel={selectedParcel}
            equalizationRate={municipality?.equalizationRate || 1.0}
            analysis={analysis}
            subjectTax={subjectTax}
          />
        )}

        {step === 4 && comps.length > 0 && analysis && !loading && (
          <CompsTable
            subject={selectedParcel}
            comps={analysis.compRatios}
            analysis={analysis}
            taxRates={taxRates}
            stateAbbr={selectedState?.abbr}
          />
        )}

        {step === 4 && !loading && (
          <ParcelMap parcel={selectedParcel} comps={analysis?.compRatios || []} />
        )}

        {step === 4 && !loading && (
          <TownStatsPanel parcel={selectedParcel} municipality={municipality} />
        )}

        {step === 4 && !loading && historyAnalysis && (
          <OwnerHistoryPanel historyAnalysis={historyAnalysis} parcel={selectedParcel} />
        )}

        {step === 4 && analysis && !loading && (
          <GrievancePanel
            parcel={selectedParcel}
            municipality={effectiveMunicipality}
            analysis={analysis}
            comps={comps}
            subjectTax={subjectTax}
            stateInfo={selectedState}
          />
        )}
      </main>

      <footer className="text-center text-sm text-slate-400 py-8 border-t border-slate-200 mt-12">
        {isNY ? (
          <>
            Data sourced from NYS ORPTS Assessment Roll via{' '}
            <a href="https://data.ny.gov" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-600">data.ny.gov</a>
            {' '}&middot;{' '}
            <a href="https://www.tax.ny.gov/pit/property/contest/contestasmt.htm" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-600">Official NY Grievance Info</a>
          </>
        ) : isTX ? (
          <>
            {stateCounty === 'Bexar'
              ? <>Bexar County data sourced from <a href="https://maps.bexar.org" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-600">BCAD ArcGIS</a> (Bexar Appraisal District)</>
              : <>Collin County data sourced from <a href="https://data.texas.gov" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-600">data.texas.gov</a> (Collin Central Appraisal District)</>
            }
            {' '}&middot;{' '}
            <a href="https://comptroller.texas.gov/taxes/property-tax/protest/" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-600">TX ARB Protest Info</a>
          </>
        ) : isIL ? (
          <>
            Cook County data sourced from{' '}
            <a href="https://datacatalog.cookcountyil.gov" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-600">Cook County Open Data</a>
            {' ('}Assessor's Office{') '}&middot;{' '}
            <a href="https://www.cookcountyassessor.com/residential-appeals" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-600">IL Appeal Info</a>
          </>
        ) : isWA ? (
          <>
            King County data sourced from{' '}
            <a href="https://gismaps.kingcounty.gov" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-600">King County GIS</a>
            {' '}&middot;{' '}
            <a href="https://www.kingcounty.gov/en/dept/assessor/buildings-and-your-property/appeal-your-property-value" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-600">WA Appeal Info</a>
          </>
        ) : isFL ? (
          <>
            Data sourced from{' '}
            <a href="https://geodata.floridagio.gov/datasets/FGIO::florida-statewide-parcels/about" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-600">FloridaGIO Statewide Cadastral</a>
            {' ('}FL Dept. of Revenue{') '}&middot;{' '}
            <a href="https://floridarevenue.com/property/Pages/Taxpayers_VAB.aspx" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-600">FL VAB Petition Info</a>
          </>
        ) : isPA ? (
          <>
            {stateCounty === 'Philadelphia'
              ? <>Philadelphia data sourced from <a href="https://data-phl.opendata.arcgis.com/datasets/opa-properties-public" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-600">Philadelphia OPA Open Data</a></>
              : 'Pennsylvania assessment data compiled from official county sources.'
            }
            {' '}&middot;{' '}
            <a href="https://www.revenue.pa.gov/TaxTypes/PropertyTax/Pages/default.aspx" target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-600">PA Appeal Info</a>
          </>
        ) : (
          'Property tax appeal data compiled from official state sources.'
        )}
        {' '}&middot; Not legal advice
      </footer>
    </div>
  );
}
