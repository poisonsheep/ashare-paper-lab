import {INDEX, asset, check, companies, validDay, change, round} from './market.js'

// All money in the ledger is in integer fen. Only the index is stored in points.
export const CAPITAL = 10_000_000
export const LOT = 100
const isStock = code => companies.some(a => a.code === code)
const rows = (snap, code) => snap.quotes[code]?.bars || []
const barOn = (snap, code, date) => rows(snap, code).find(b => b.date === date)
const cents = x => Math.round(x * 100)
const money = x => Number.isSafeInteger(x) && x >= 0
const textOK = s => typeof s === 'string' && s.trim().length >= 2 && s.length <= 200 && !/[\u0000-\u001f<>`\u202a-\u202e\u2066-\u2069]/.test(s)
export function charges(gross, selling) {
  return {
    commission: Math.max(500, Math.round(gross * 0.00025)),
    transfer: Math.round(gross * 0.00001),
    stamp: selling ? Math.round(gross * 0.0005) : 0,
    slippage: Math.round(gross * 0.0005)
  }
}
const sum = values => values.reduce((a,b) => a+b, 0)
const value = (cash, holdings, prices) => cash + sum(Object.keys(holdings).map(code => LOT * prices[code]))
const planOK = p => p && textOK(p.reason) && textOK(p.risk) &&
  (p.side === 'wait' ? p.code === '' : ['buy','sell'].includes(p.side) && isStock(p.code))

export function validate(book) {
  check(book?.version === 1 && Array.isArray(book.days), '账本格式异常，已停止写入，请保留原始数据。')
  let last = ''
  for (const d of book.days) {
    check(validDay(d.date) && d.date > last && money(d.cash) && money(d.total) && d.total > 0 &&
      Number.isFinite(d.index) && d.index > 0 && d.holdings && d.prices && Array.isArray(d.notes) &&
      Object.keys(d.holdings).length <= 3 && Object.entries(d.holdings).every(([code,cost]) =>
        isStock(code) && money(cost) && cost > 0 && money(d.prices[code]) && d.prices[code] > 0) &&
      d.total === value(d.cash, d.holdings, d.prices) &&
      (d.plan === null || (planOK(d.plan) && d.plan.at?.slice(0,10) === d.date &&
        d.plan.at.slice(11) >= '15:15:00' && (d.plan.side === 'wait' || d.prices[d.plan.code] > 0))),
      '账本日期、持仓或金额校验失败，已停止写入，不会重置。')
    last = d.date
  }
  return book
}

// An order lives for exactly one benchmark session. Never wait for a favorable bar.
function execute(prev, day, snap) {
  const p = prev.plan
  if (!p || p.side === 'wait') return
  const {code, side} = p, selling = side === 'sell'
  const q = snap.quotes[code]
  const bar = barOn(snap, code, day.date)
  const before = barOn(snap, code, prev.date)
  check(q && before && cents(before.close) === prev.prices[code], `无法复核${asset(code).name}的原收盘价，暂停结算。`)
  const event = {code, side, planned:prev.date, source:q.source}
  const reject = why => { day.event = {...event, skipped:why} }
  if (!q.normal) return reject('简称变化或无法核实')
  if (!bar || !bar.volume) return reject('无对应成交日线或停牌')
  if (bar.corporate) return reject('可能除权除息')
  const open = cents(bar.open), ref = prev.prices[code]
  if (Math.abs(open / ref - 1) > 0.105) return reject('开盘价异常')
  if (!selling && open >= Math.round(ref * 110 / 100)) return reject('开盘涨停，保守不买')
  if (selling && open <= Math.round(ref * 90 / 100)) return reject('开盘跌停，保守不卖')
  const gross = open * LOT, fees = charges(gross, selling), cost = sum(Object.values(fees))
  if (selling) {
    check(day.holdings[code] && gross > cost, '无可卖持仓或费用异常，暂停结算。')
    event.profit = gross - cost - day.holdings[code]
    day.cash += gross - cost
    delete day.holdings[code]
  } else {
    if (day.holdings[code] || Object.keys(day.holdings).length >= 3) return reject('仓位已满')
    if (gross + cost > Math.min(day.cash, CAPITAL / 5)) return reject('余额不足或超过 2 万元单笔上限')
    day.holdings[code] = gross + cost
    day.cash -= gross + cost
  }
  day.event = {...event, open, gross, fees, cost}
}

// Pure projection. An explicit settlement or confirmation persists the entire batch in one write.
export function project(book, snap) {
  validate(book)
  const days = book.days.slice()
  let prior = days.at(-1)
  const index = rows(snap, INDEX)
  check(index.length && index.at(-1).date === snap.date && index.at(-1).volume > 0, '指数数据不完整，暂停估值。')
  if (prior) {
    check(snap.date >= prior.date, '当前行情早于账本，不会回退。')
    const anchor = barOn(snap, INDEX, prior.date)
    check(anchor && Math.abs(prior.index - anchor.close) < 0.011, '缺少上次指数基准或历史行情有变，请核对后再结算。')
  }
  const pending = prior ? index.filter(b => b.date > prior.date) : index.slice(-1)
  for (const b of pending) {
    check(b.volume > 0, '指数缺少有效成交记录，暂停结算。')
    const day = {date:b.date, index:b.close, cash:prior?.cash ?? CAPITAL, holdings:{...prior?.holdings},
      prices:{}, plan:null, event:null, notes:[]}
    for (const {code} of companies) {
      const bar = barOn(snap, code, b.date)
      if (bar?.volume) day.prices[code] = cents(bar.close)
    }
    if (prior) execute(prior, day, snap)
    for (const code of Object.keys(day.holdings)) {
      const bar = barOn(snap, code, b.date)
      check(bar?.volume && snap.quotes[code].normal, `${asset(code).name} ${b.date} 行情缺失或简称异常，暂不结算。`)
      if (bar.corporate) day.notes.push(`${asset(code).name}可能有除权除息，未计现金分红或送转，收益可能失真`)
      if (prior?.prices[code] && Math.abs(day.prices[code] / prior.prices[code] - 1) > 0.105)
        day.notes.push(`${asset(code).name}价格跳变，可能除权或数据异常，需核实`)
    }
    day.total = value(day.cash, day.holdings, day.prices)
    days.push(day)
    prior = day
  }
  return validate({version:1, days})
}

export function decide(projected, snap, input, at, archive) {
  check(snap.recordable && at.slice(0,10) === snap.date && at.slice(11) >= '15:15:00', '只接受当日 15:15 后已有完整收盘行情的模拟计划，不能补填历史。')
  const last = projected.days.at(-1)
  check(last?.date === snap.date && !last.plan, '该交易日已确认过模拟计划，不能覆盖。')
  const plan = {side:input.side, code:input.code ?? '', reason:input.reason?.trim(), risk:input.risk?.trim(), at}
  check(planOK(plan), '请给出买、卖或观望以及简短理由和风险（分别 2–200 字）；观望不填代码。')
  if (plan.side !== 'wait') {
    const code = plan.code, q = snap.quotes[code], b = barOn(snap, code, snap.date)
    check(q?.normal && b?.volume && !b.corporate && cents(b.close) === last.prices[code], '这只样本当日行情无法核实，暂不创建模拟买卖。')
    if (plan.side === 'sell') check(last.holdings[code], '模拟账户没有这只股票，不能卖空。')
    else {
      check(!last.holdings[code] && Object.keys(last.holdings).length < 3, '最多 3 只，每只只持有 100 股，不加仓。')
      const gross = last.prices[code] * LOT
      check(gross + sum(Object.values(charges(gross,false))) <= Math.min(last.cash, CAPITAL/5), '按收盘价估算，含费买入金额超过单笔 2 万元上限或可用余额。')
    }
  }
  return validate({version:1, days:[...projected.days.slice(0,-1), {...last, plan, archive}]})
}

export function stats(book) {
  const last = book.days.at(-1)
  let peak = CAPITAL, worst = 0, count = 0, fees = 0, closed = 0, wins = 0
  for (const d of book.days) {
    peak = Math.max(peak, d.total)
    worst = Math.min(worst, change(d.total, peak))
    if (d.event && !d.event.skipped) {
      count++; fees += d.event.cost
      if (d.event.side === 'sell') { closed++; if (d.event.profit > 0) wins++ }
    }
  }
  const pct = change(last?.total ?? CAPITAL, CAPITAL)
  const benchmark = last ? change(last.index, book.days[0].index) : null
  return {pct, benchmark, excess: last ? round(pct - benchmark) : null, worst, count, fees, closed, wins}
}
