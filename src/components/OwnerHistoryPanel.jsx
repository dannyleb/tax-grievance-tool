function fmt(n) {
  return n ? `$${Math.round(n).toLocaleString()}` : 'N/A';
}

function pctChange(val) {
  if (val == null) return null;
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(1)}%`;
}

export default function OwnerHistoryPanel({ historyAnalysis, parcel }) {
  if (!historyAnalysis || !historyAnalysis.history.length) return null;

  const { history, ownerChanges, assessmentChange, marketValueChange } = historyAnalysis;

  // Build SalesWeb link for manual lookup
  const salesWebUrl = `https://swcf.tax.ny.gov/cfapps/salesWebProd/salesWeb/`;

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-6">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <span className="flex items-center justify-center w-6 h-6 bg-purple-600 text-white text-xs font-bold rounded-full">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </span>
          <h2 className="text-lg font-semibold text-slate-800">Assessment History</h2>
        </div>
        <a
          href={salesWebUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-blue-600 underline hover:text-blue-800"
        >
          Check recent sales on SalesWeb →
        </a>
      </div>

      {/* Owner change alerts */}
      {ownerChanges.length > 0 && (
        <div className="mb-4 space-y-2">
          {ownerChanges.map((change, i) => (
            <div key={i} className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-sm">
              <div className="font-medium text-blue-800">
                Ownership changed between {change.fromYear} and {change.toYear} rolls
              </div>
              <div className="text-blue-700 mt-1">
                <span className="text-blue-500">From: </span>{change.fromOwner}
                <span className="mx-2">→</span>
                <span className="text-blue-500">To: </span>{change.toOwner}
              </div>
              {change.newDeedBook && (
                <div className="text-xs text-blue-500 mt-1">
                  Deed Book {change.newDeedBook}, Page {change.newDeedPage}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Summary stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <div className="bg-slate-50 rounded-lg p-3 text-center">
          <div className="text-xs text-slate-500 mb-1">Years of Data</div>
          <div className="text-lg font-bold text-slate-800">
            {historyAnalysis.oldestRollYear}–{historyAnalysis.latestRollYear}
          </div>
        </div>
        <div className="bg-slate-50 rounded-lg p-3 text-center">
          <div className="text-xs text-slate-500 mb-1">Owner Changes</div>
          <div className={`text-lg font-bold ${ownerChanges.length > 0 ? 'text-blue-600' : 'text-slate-800'}`}>
            {ownerChanges.length}
          </div>
        </div>
        {assessmentChange != null && (
          <div className="bg-slate-50 rounded-lg p-3 text-center">
            <div className="text-xs text-slate-500 mb-1">Assessment Change</div>
            <div className={`text-lg font-bold ${assessmentChange > 0 ? 'text-red-600' : 'text-green-600'}`}>
              {pctChange(assessmentChange)}
            </div>
          </div>
        )}
        {marketValueChange != null && (
          <div className="bg-slate-50 rounded-lg p-3 text-center">
            <div className="text-xs text-slate-500 mb-1">Market Value Change</div>
            <div className={`text-lg font-bold ${marketValueChange > 0 ? 'text-amber-600' : 'text-green-600'}`}>
              {pctChange(marketValueChange)}
            </div>
          </div>
        )}
      </div>

      {/* Year-by-year table */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200">
              <th className="text-left py-2 px-2 text-slate-500 font-medium">Roll Year</th>
              <th className="text-left py-2 px-2 text-slate-500 font-medium">Owner</th>
              <th className="text-right py-2 px-2 text-slate-500 font-medium">Assessed</th>
              <th className="text-right py-2 px-2 text-slate-500 font-medium">Full Market</th>
            </tr>
          </thead>
          <tbody>
            {history.map((row, i) => {
              const changed = i < history.length - 1 &&
                row.ownerName.toLowerCase() !== history[i + 1].ownerName.toLowerCase();
              return (
                <tr key={row.rollYear} className={`border-b border-slate-100 ${changed ? 'bg-blue-50' : ''}`}>
                  <td className="py-2 px-2 font-medium text-slate-800">{row.rollYear}</td>
                  <td className={`py-2 px-2 ${changed ? 'text-blue-700 font-medium' : 'text-slate-600'}`}>
                    {row.ownerName}
                    {changed && <span className="ml-1 text-xs text-blue-500">(new)</span>}
                  </td>
                  <td className="py-2 px-2 text-right text-slate-700">{fmt(row.assessmentTotal)}</td>
                  <td className="py-2 px-2 text-right text-slate-700">{fmt(row.fullMarketValue)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-3 text-xs text-slate-400">
        Source: NYS ORPTS Assessment Rolls via data.ny.gov. Ownership reflects Taxable Status Date
        (typically March 1) of each roll year — recent sales may not yet appear. Use{' '}
        <a href={salesWebUrl} target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-600">
          NYS SalesWeb
        </a>{' '}
        for the most current transfer records (updated weekly).
      </div>
    </div>
  );
}
