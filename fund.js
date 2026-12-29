import {check, validDay, change, round} from './market.js'

const START = '2026-12-29'
export const initialFund = () => ({version:1, trades:[]})

// All persisted amounts are in yuan; replay in fen, hundredths of a share and 1/10000 NAV.
function units(x, scale, zero=false) {
  const n = Math.round(x * scale)
  check(Number.isSafeInteger(n) && n >= (zero ? 0 : 1) && n / scale === x, '金额、份额、费用须精确到分或百分份，净值最多四位小数，只有费用可为零。')
  return n
}

function replay(book) {
  check(book?.version === 1 && Array.isArray(book.trades), '基金账本格式异常，请保留原始数据。')
  let shares = 0, paid = 0, prev
  const seen = new Set()
  for (const t of book.trades) {
    const {date,side:type} = t, buy = type === '申购'
    check(buy || type === '赎回','仅支持申购或赎回。')
    check(validDay(date) && date >= (prev?.date ?? START),'请按净值日期顺序输入有效交易日。')
    const amount = units(t.amount,100), fee = units(t.fee,100,true)
    const count = units(t.shares,100), price = units(t.nav,10000)
    check(prev || (buy && amount === 10000),'请先按支付宝确认单录入 2026-12-29 申请的 100 元申购，日期填实际净值日。')
    const key = [date,type,amount,count,price,fee].join('|')
    check(!seen.has(key),'这笔记录已存在，不能重复记账。')
    seen.add(key)
    check(prev?.date !== date || prev.nav === t.nav,'同一净值日期的单位净值应一致。')
    const gross = buy ? amount-fee : amount+fee
    // Subscription rounds shares to 0.01, redemption rounds gross proceeds to 0.01 yuan.
    check(gross > 0 && Number.isSafeInteger(gross*10000) && Number.isSafeInteger(count*price) &&
      (buy ? Math.round(gross*10000/price) === count : Math.round(count*price/10000) === gross),
      '金额、份额、净值和手续费不一致。申购填总支付，赎回填扣费后实收。')
    shares += buy ? count : -count
    paid += buy ? amount : -amount
    check(shares >= 0,'赎回份额不能超过持有份额。')
    check(Number.isSafeInteger(shares) && Number.isSafeInteger(paid),'累计金额或份额过大。')
    prev = t
  }
  return {shares,paid,last:prev}
}

export function validateFund(book) {
  replay(book)
  return book
}

export function recordFund(book, raw, today) {
  const {last} = replay(book)
  const [type,date,...args] = String(raw).trim().split(/\s+/)
  check(validDay(date) && typeof today === 'string' && date <= today,'请输入不晚于今天的净值日期 YYYY-MM-DD（工作日）。')
  if (type === '撤销') {
    check(!args.length && last?.date === date,'只可撤销与指定日期一致的最后一笔本地记录。')
    return {version:1,trades:book.trades.slice(0,-1)}
  }
  check(args.length === 4 && args.every(x=>/^\d{1,10}(\.\d{1,4})?$/.test(x)),
    '格式：申购/赎回 YYYY-MM-DD 金额 份额 净值 手续费，请使用确认单数据。')
  const [amount,shares,nav,fee] = args.map(Number)
  return validateFund({version:1,trades:[...book.trades,{side:type,date,amount,shares,nav,fee}]})
}

const positive = x => Number.isFinite(x) && x > 0 ? x : null
function seriesStats(rows,key) {
  const first = rows[0], last = rows.at(-1)
  if (!last) return {ret:null,drawdown:null,excess:null}
  let peak = first[key], drawdown = 0
  for (const row of rows) {
    peak = Math.max(peak,row[key])
    drawdown = Math.min(drawdown,change(row[key],peak))
  }
  const ret = change(last[key],first[key])
  return {ret,drawdown,excess:round(ret-change(last.index,first.index))}
}

export function compareFund(book,paper,navs) {
  const {shares,paid,last} = replay(book), pending = !last
  const byDate = new Map()
  function row(date) {
    if (!byDate.has(date)) byDate.set(date,{date,paper:null,fund:null,index:null})
    return byDate.get(date)
  }
  for (const d of paper?.days ?? []) if (validDay(d.date) && d.date >= START) {
    Object.assign(row(d.date),{paper:positive(d.total),index:positive(d.index)})
  }
  for (const n of navs ?? []) if (validDay(n.date) && n.date >= START) row(n.date).fund = positive(n.nav)
  const rows = [...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date))
  const latest = rows.findLast(d=>d.fund !== null)
  const canPrice = last && latest && latest.date >= last.date
  const valueFen = pending ? null : !shares ? 0 : canPrice ? Math.round(shares*Math.round(latest.fund*10000)/10000) : null
  const start=book.trades[0]?.date??START
  const base = byDate.get(start)
  const missing=[!base?.paper && '已记账模拟资产',!base?.index && '沪深300',!base?.fund && '基金净值'].filter(Boolean)
  const late=paper?.days?.[0]?.date>start
  const comparable=rows.filter(d=>d.date>=start)
  const points = comparable.map(d=>{
    const pct = key => base?.[key] && d[key] ? change(d[key],base[key]) : null
    return {date:d.date,paper:pct('paper'),fund:pct('fund'),index:pct('index')}
  })
  const common = missing.length ? [] : comparable.filter(d=>d.paper && d.index && d.fund)
  const samples=common.length>=2?common:[]
  const stats = {paper:seriesStats(samples,'paper'),fund:seriesStats(samples,'fund'),index:seriesStats(samples,'index')}
  const notice = [last && !canPrice && shares > 0 && '缺少末笔交易当日或更新的净值，暂停个人估值。',
    missing.length ? `${start} 基准缺少${missing.join('、')}。${late?'模拟账本晚于起点，不能补记历史，无法按该起点比较。':'三线统计暂不可用。'}` :
      common.length===1 ? `目前仅有 ${start} 基准日，尚不能计算区间收益和回撤。` : `三线统计 ${start} 至 ${common.at(-1).date}，仅用共同报价日，缺日不补，可能低估回撤。`,
    '基金曲线为单位净值涨跌，不是个人收益率。个人盈亏计入申赎现金流及已付费用；未计未来赎回费、分红、再投资或份额折算。'].filter(Boolean).join(' ')
  return {pending,commonCount:common.length,shares:pending?null:shares/100,value:valueFen===null?null:valueFen/100,
    profit:valueFen===null?null:(valueFen-paid)/100,asOf:canPrice?latest.date:(!pending && !shares?last.date:null),points,stats,notice}
}
