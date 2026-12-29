// Panel readers have no access to chat sessions, drafts or the commit path.
import {asset, change, companies, INDEX, localTime, quoteLink} from './market.js'
import {CAPITAL, LOT, stats, validate} from './paper.js'
import {facts, eventText, planText} from './report.js'

export function marketView(s) {
  const days = s.quotes[INDEX].bars.slice(-90).map(b => b.date)
  const quotes = facts(s).map(({code,name,sector,source,normal,close,one,five}) => {
    const byDate = new Map(s.quotes[code].bars.map(b => [b.date,b]))
    // Keep holes in the index calendar. A missing print is not a zero price.
    const bars = days.map(date => {
      const b = byDate.get(date)
      return b?.volume > 0 ? {open:b.open,close:b.close,high:b.high,low:b.low,corporate:!!b.corporate} : null
    })
    return {code,name,sector,source,normal,close,one,five,bars,url:quoteLink(code)}
  })
  const stocks = quotes.slice(1).filter(q => q.one !== null)
  const up = stocks.filter(q => q.one > 0).length, down = stocks.filter(q => q.one < 0).length
  const notices = s.notices.map(({code,published,title,url}) => ({
    code, published, title, url, after:published > s.date+' 15:00:00'
  }))
  return {
    date:s.date, asOf:s.when, days, quotes, notices, warnings:s.warnings.slice(),
    breadth:{up,down,flat:stocks.length-up-down,missing:companies.length-stocks.length,total:companies.length}
  }
}

// Integer fen for all money, index in points, returns in percentage points.
export function ledgerView(book, at) {
  validate(book)
  const first = book.days[0], last = book.days.at(-1)
  const positions = Object.entries(last?.holdings ?? {}).map(([code,basis]) => {
    const price = last.prices[code], value = price * LOT
    return {code,name:asset(code).name,shares:LOT,price,value,basis,pnl:value-basis}
  })
  const series = book.days.slice(-250).map(d => ({date:d.date,
    pct:change(d.total,CAPITAL), benchmark:change(d.index,first.index)}))
  const entries = book.days.slice(-90).reverse().map(d => ({
    date:d.date,total:d.total,cash:d.cash,index:d.index,notes:d.notes.slice(),
    plan:d.plan ? {label:planText(d.plan),side:d.plan.side,at:d.plan.at,reason:d.plan.reason,risk:d.plan.risk} : null,
    event:d.event ? {text:eventText(d),planned:d.event.planned,skipped:!!d.event.skipped} : null
  }))
  const lastWarning = book.days.findLast(d => d.notes.length)
  return {asOf:localTime(at), date:last?.date ?? null, start:first?.date ?? null, length:book.days.length,
    total:last?.total ?? CAPITAL, cash:last?.cash ?? CAPITAL, capital:CAPITAL,
    positions, series, entries, metrics:stats(book),
    warning:lastWarning ? `${lastWarning.date} ${lastWarning.notes.join('；')}` : null}
}

// Connection supplies the same owner-only admission in Desktop and Web. No arguments,
// no route to the command parser, no direct listener, no URLs supplied by the client.
export function panelRoutes(readers) {
  return ['market','ledger','fund'].map(kind => ({
    path:`/api/ashare.${kind}`,methods:['GET'],requestBody:'buffered',
    async fetch(request) {
      const reply = (status,body) => Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
      if (request.method !== 'GET') return reply(405,{ok:false})
      if (new URL(request.url).search) return reply(400,{ok:false})
      try {
        request.signal.throwIfAborted()
        const data = await readers[kind](request.signal)
        return reply(200,{ok:true,kind,data})
      } catch {
        // Never serialize exceptions (provider response text, disk paths, etc.).
        return reply(503,{ok:false,kind})
      }
    }
  }))
}
