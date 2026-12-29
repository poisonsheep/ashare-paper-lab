// Pure presentation math. Dates are already aligned to the index by marketView.
export function marketSeries(market, quote, mode, windowSize) {
  const start = Math.max(0, market.days.length - windowSize)
  const compare = mode === 'compare' && quote.code !== market.quotes[0].code
  const rows = market.days.slice(start).map((date, i) => ({
    date, bar:quote.bars[start+i], index:market.quotes[0].bars[start+i]
  }))
  const first = rows.findIndex(row => row.bar && (!compare || row.index))
  const base = rows[first]
  return rows.map(({date,bar,index},i) => ({
    date, bar,
    y: compare ? (bar && base && i >= first ? (bar.close / base.bar.close - 1) * 100 : null) : bar?.close ?? null,
    ref: compare && index && base && i >= first ? (index.close / base.index.close - 1) * 100 : null
  }))
}

export function plotBounds(rows, candles, percent) {
  const values = []
  for (const row of rows) {
    if (candles && row.bar) values.push(row.bar.high, row.bar.low)
    else if (Number.isFinite(row.y)) values.push(row.y)
    if (Number.isFinite(row.ref)) values.push(row.ref)
    if (Number.isFinite(row.fund)) values.push(row.fund)
  }
  if (!values.length) return null
  if (percent) values.push(0)
  const high = Math.max(...values), low = Math.min(...values)
  const pad = Math.max((high-low)*0.1,high===low ? Math.abs(high)*0.005 : 0,0.02)
  return {low:low-pad, high:high+pad}
}

// Start a fresh segment after a missing quotation instead of connecting across it.
export function segments(points, key, x, y) {
  const result = []
  let part = null
  points.forEach((p, i) => {
    if (!Number.isFinite(p[key])) { part = null; return }
    if (!part) { part=[]; result.push(part) }
    part.push([x(i), y(p[key])])
  })
  return result
}

export function positionAt(fraction, length) {
  return Math.max(0, Math.min(length - 1, Math.floor(length * fraction)))
}

export function dateTicks(length) {
  if (length < 2) return []
  return (length > 2 ? [0, Math.floor(length/2), length-1] : [0,1]).map(i=>({i,center:(i+0.5)/length}))
}

// An earlier successful read may still be on screen after a failed refresh.
export function compareAsOf(quotes, book) {
  if (quotes.busy || quotes.error || book.busy || book.error) return null
  const close=quotes.data?.date, ledger=book.data?.date
  if (!close || !ledger || close===ledger) return null
  return close>ledger ? 'stale' : 'lagging'
}

export function announcementHref(n) {
  if (!/^\d{6}$/.test(n.code) || typeof n.url !== 'string') return null
  const root = `https://data.eastmoney.com/notices/detail/${n.code}/`
  return n.url.startsWith(root) && /^AN\d{10,25}\.html$/.test(n.url.slice(root.length)) ? n.url : null
}
