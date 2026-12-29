// Public, unauthenticated reads only. Never accept a URL or stock identifier from a model.
export const INDEX = '000300'
export const pool = Object.freeze([
  [INDEX, '沪深300', '对照指数'], ['600036', '招商银行', '银行'], ['000333', '美的集团', '家电'],
  ['002594', '比亚迪', '汽车'], ['600900', '长江电力', '电力'], ['600276', '恒瑞医药', '医药'],
  ['600309', '万华化学', '化工'], ['601899', '紫金矿业', '有色'], ['601012', '隆基绿能', '光伏']
].map(([code, name, sector]) => Object.freeze({code, name, sector, symbol: (code === INDEX || code[0] === '6' ? 'sh' : 'sz') + code})))
export const companies = pool.slice(1)
export const asset = code => pool.find(x => x.code === code)
export function check(ok, reason) { if (!ok) throw new Error(reason) }
export const localTime = time => new Date(+time + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ')
export const validDay = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().startsWith(d) && ![0, 6].includes(new Date(d).getUTCDay())
export const round = x => Math.round(x * 100) / 100
export const change = (a, b) => round(100 * (a / b - 1))
export const quoteLink = code => `https://quote.eastmoney.com/${asset(code).symbol}.html`
const DAY = 86400000
const days = 100
const httpHeaders = { accept: 'application/json,text/plain', 'user-agent': 'AsharePaperLab/0.1 (personal market research)' }

export async function json(url, signal, headers=httpHeaders) {
  const timer = AbortSignal.timeout(6500)
  const r = await fetch(url, {headers, redirect: 'error', signal: signal ? AbortSignal.any([signal, timer]) : timer})
  check(r.ok && r.body, `行情服务 HTTP ${r.status}`)
  const parts = []
  let bytes = 0
  for await (const part of r.body) {
    bytes += part.byteLength
    check(bytes <= 1024 * 1024, '响应过大')
    parts.push(part)
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'))
}

// Both services return raw (unadjusted) daily bars in date/open/close/high/low/volume order.
export function parseBars(rows, time, source, intraday=false) {
  check(Array.isArray(rows) && rows.length > 0, '没有日线')
  const now = localTime(time), today = now.slice(0, 10)
  const bars = []
  let prev = ''
  for (const row of rows) {
    check(Array.isArray(row) && row.length >= 6, '日线格式不符')
    const date = row[0]
    check(validDay(date) && date > prev && date <= today, '日线日期重复、乱序或异常')
    prev = date
    if (!intraday && date === today && now.slice(11) < '15:15:00') continue
    const [open, close, high, low, volume] = row.slice(1, 6).map(Number)
    check([open, close, high, low].every(x => Number.isFinite(x) && x > 0 && x < 1e6) &&
      high >= Math.max(open, close) && low <= Math.min(open, close) && Number.isFinite(volume) && volume >= 0, '价格或成交量异常')
    const bar = {date, open, close, high, low, volume}
    if (source === '腾讯' && row.slice(6).some(v => v && typeof v === 'object' && (v.cqr || v.FHcontent))) bar.corporate = true
    if (source === '东方财富' && bars.length && row[9] != null && Number.isFinite(Number(row[9])) &&
      Math.abs(close - Number(row[9]) - bars.at(-1).close) > 0.015) bar.corporate = true
    bars.push(bar)
  }
  check(bars.length >= 6, '有效收盘记录不足 6 日')
  return bars
}

export function quoteUrl(a, source) {
  if (source === '腾讯') return `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${a.symbol},day,,,${days},`
  return 'https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=' + (a.symbol.startsWith('sh') ? '1.' : '0.') + a.code +
    `&klt=101&fqt=0&end=20500101&lmt=${days}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61`
}

export function decodeQuote(a, src, body, time, intraday=false) {
  let rows, name
  if (src === '腾讯') {
    const item = body?.data?.[a.symbol]
    check(body?.code === 0 && item, '行情代码不匹配')
    rows = item.day
    const qt = item.qt?.[a.symbol]
    name = qt?.[1]
    if (qt?.[2]) check(qt[2] === a.code, '报价标的不一致')
  } else {
    const d = body?.data
    check(body?.rc === 0 && d?.code === a.code && Number(d.market) === (a.symbol.startsWith('sh') ? 1 : 0), '行情代码不匹配')
    rows = d.klines?.map(x => x.split(','))
    name = d.name
  }
  const normal = typeof name === 'string' && name.replace(/\s/g, '') === a.name
  return {code: a.code, source: src, normal, bars: parseBars(rows, time, src, intraday)}
}

// Read only the benchmark, held stocks and pending order. Never cache as a daily report.
export async function liveQuotes(last, time, signal, get=json) {
  const now = localTime(time), date = now.slice(0,10), hm = now.slice(11,16)
  check(validDay(date) && hm >= '09:30' && hm < '15:15', '盘中试算限交易日北京时间 09:30–15:15 前；收盘数据更新后请查 /ag。')
  check(last && last.date < date, '没有可供试算的前期账本，请查 /ag 账户。')
  const codes = new Set([INDEX,...Object.keys(last.holdings)])
  if (last.plan?.code) codes.add(last.plan.code)
  const quotes = {}, stamps = []
  await Promise.all([...codes].map(async code => {
    const a = asset(code), body = await get(quoteUrl(a,'腾讯'),signal)
    const q = decodeQuote(a,'腾讯',body,time,true), bar = q.bars.at(-1)
    const qt = body.data[a.symbol].qt?.[a.symbol], stamp = qt?.[30]
    check(q.normal && qt?.[2] === code && bar.date === date && bar.volume > 0 &&
      /^\d{8}(?:09|1[0-5])[0-5]\d[0-5]\d$/.test(stamp) && stamp.slice(0,8) === date.replaceAll('-','') &&
      stamp.slice(8) >= '093000' && stamp.slice(8) <= now.slice(11).replaceAll(':','') &&
      Number(qt[5]) === bar.open && Number(qt[3]) === bar.close,
      `${a.name} 当日行情缺失、时间或价格不一致，未记账。请稍后重试或查 /ag 账户。`)
    check(Number.isFinite(Number(qt[4])) && Number(qt[4]) > 0, '昨收参考价缺失，暂停盘中试算。')
    check(q.bars.at(-2).date === last.date,'账本与最新交易日不连续，请先核对 /ag 历史 和 /ag 结算。')
    if (Math.abs(Number(qt[4])-q.bars.at(-2).close) > 0.011) bar.corporate = true
    stamps.push(stamp.slice(8).match(/../g).join(':'))
    quotes[code] = q
  }))
  return {date,quotes,recordable:false,earliest:stamps.sort()[0]}
}

async function quote(a, time, signal, get, expected) {
  let fallback
  for (const source of ['腾讯', '东方财富']) {
    signal?.throwIfAborted()
    try {
      const q = decodeQuote(a, source, await get(quoteUrl(a, source), signal), time)
      const date = q.bars.at(-1).date
      if (!fallback || date > fallback.bars.at(-1).date) fallback = q
      if (date === expected && q.normal) return q
      if (!expected && date === localTime(time).slice(0, 10)) return q
      if (!expected && localTime(time).slice(11) < '15:15:00' && Date.parse(localTime(time).slice(0, 10)) - Date.parse(date) <= DAY) return q
    } catch { signal?.throwIfAborted() }
  }
  return fallback
}

const noticeUrl = 'https://np-anotice-stock.eastmoney.com/api/security/ann?sr=-1&page_size=50&page_index=1&ann_type=A&stock_list=' + companies.map(a => a.code).join(',') + '&f_node=0&s_node=0'
export function parseNotices(result, time) {
  const list = result?.data?.list
  check(Array.isArray(list), '公告接口结构变化')
  const seen = new Set(), notices = []
  for (const item of list) {
    const code = item.codes?.find(c => companies.some(a => a.code === c.stock_code))?.stock_code
    const id = item.art_code, stamp = item.display_time?.slice(0, 19)
    if (!code || !/^AN\d{10,25}$/.test(id) || seen.has(id) || typeof item.title !== 'string' ||
      !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(stamp)) continue
    const dt = Date.parse(stamp.replace(' ', 'T') + '+08:00')
    if (!Number.isFinite(dt) || dt > +time || dt < +time - 7 * DAY) continue
    const title = item.title.replace(/[<>\[\]`|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 110)
    if (!title) continue
    seen.add(id)
    notices.push({code, published: stamp, title, url: `https://data.eastmoney.com/notices/detail/${code}/${id}.html`})
  }
  return notices.sort((a, b) => b.published.localeCompare(a.published)).slice(0, 8)
}

export async function collect(time = new Date(), signal, get = json) {
  const when = localTime(time), today = when.slice(0, 10)
  const bench = await quote(pool[0], time, signal, get)
  check(bench, '沪深 300 行情暂不可用；不能确认交易日。请稍后重试，仍可查本地模拟账本。')
  const date = bench.bars.at(-1).date, quotes = {[INDEX]: bench}, warnings = []
  const news = get(noticeUrl, signal).then(r => parseNotices(r, time)).catch(() => null)
  let cursor = 0
  async function worker() {
    while (cursor < companies.length) {
      const a = companies[cursor++]
      const q = await quote(a, time, signal, get, date)
      if (!q || q.bars.at(-1).date !== date || !q.bars.at(-1).volume) {
        warnings.push(`${a.name}：${q ? '停牌、无量或日期不齐' : '行情不可用'}，未纳入`)
      } else {
        quotes[a.code] = q
        if (!q.normal) warnings.push(`${a.name}：简称不匹配或未核实，只展示价格，不模拟成交`)
      }
    }
  }
  await Promise.all([worker(), worker(), worker()])
  const notices = await news
  signal?.throwIfAborted()
  if (notices === null) warnings.push('公告列表未获取成功，不能据此认为没有公告')
  if (date !== today) warnings.unshift(when.slice(11) < '15:15:00' ? '北京时间 15:15 前排除当日盘中价。' : '今日可能休市或报价尚未更新。')
  if (Date.parse(today) - Date.parse(date) > 4 * DAY) warnings.unshift('行情距今已超 4 天，可能长假或数据滞后。')
  const recordable = date === today && when.slice(11) >= '15:15:00' && bench.bars.at(-1).volume > 0
  return {date, when, quotes, notices: notices ?? [], warnings, recordable}
}
