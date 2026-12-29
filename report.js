import {asset, INDEX, change, quoteLink, quoteUrl, pool} from './market.js'
import {CAPITAL, LOT, stats} from './paper.js'

const money = n => (n / 100).toLocaleString('zh-CN', {minimumFractionDigits:2, maximumFractionDigits:2})
const sign = x => `${x > 0 ? '+' : ''}${x.toFixed(2)}`
const movement = x => x === null ? '不可比' : `${sign(x)}%`
const describe = (x, n) => `${asset(x).name}（${x}）${n} 股`
export const planText = p => p.side === 'wait' ? '观望，不交易' : `${p.side === 'buy' ? '模拟买入' : '模拟卖出'}${describe(p.code, LOT)}`
const marketNote = '收盘涨跌按未复权价格计算，除权除息可能影响比较。'

export function facts(s) {
  const benchmark = s.quotes[INDEX].bars
  return pool.filter(a => s.quotes[a.code]).map(a => {
    const q = s.quotes[a.code], bars = q.bars, current = bars.at(-1)
    const move = n => {
      const prev = bars.at(-1-n)
      return prev && prev.date === benchmark.at(-1-n)?.date && !bars.slice(-n).some(x=>x.corporate)
        ? change(current.close, prev.close) : null
    }
    return {...a, source:q.source, normal:q.normal, close:current.close, one:move(1), five:move(5)}
  })
}

export function digest(s, compact=false) {
  const [index,...samp] = facts(s)
  const shown = s.notices.slice(0,compact ? 3 : 8)
  const rated = samp.filter(x => x.one !== null).sort((a,b)=>b.one-a.one)
  const up = rated.filter(x => x.one > 0).length, down = rated.filter(x => x.one < 0).length
  const text = [
    `A 股收盘观察 · ${s.date} ｜ 仅模拟`,
    `沪深 300：${index.close.toFixed(2)} 点，日涨跌 ${movement(index.one)}，近 5 个交易日 ${movement(index.five)}。`,
    `8 只样本中 ${rated.length} 只可比：${up} 涨、${down} 跌、${rated.length-up-down} 平。不代表全部 A 股。`,
    ...s.warnings.map(w=>`提示：${w}`), '',
    '公司 · 行业 ｜ 收盘价（元）｜ 1 日 ｜ 5 日',
    ...samp.map(x=>`${x.name} ${x.code} · ${x.sector} ｜ ${x.close.toFixed(2)} ｜ ${movement(x.one)} ｜ ${movement(x.five)}${x.normal?'':'（简称待核）'}`),
    marketNote, '', `近期公告标题 · 截至 ${s.when} 北京时间 · 东方财富（近 7 天，本次展示 ${shown.length}/${s.notices.length} 条）`,
    '仅是标题，未核对正文；收盘后披露的内容不能当作当日涨跌的原因。'
  ]
  if (!s.notices.length) text.push('本次没有可展示的标题，不等于没有公告。')
  for (const n of shown) {
    const later = n.published > s.date + ' 15:00:00'
    text.push(`${n.published.slice(5,16)}${later?'〔收盘后〕':''} ${n.title}`, n.url)
  }
  if (s.notices.length > shown.length) text.push('想看本次其余公告，可直接在聊天里说“查完整 A 股日报”。')
  const sources = [...new Set(Object.values(s.quotes).map(q=>q.source))].join('、')
  text.push('',`行情来源：${sources}日线。沪深 300 核对：${compact ? quoteLink(INDEX) : quoteUrl(asset(INDEX),index.source)}`)
  if (!compact) text.push('行情核对（腾讯主源，东方财富备用）：',...samp.map(x=>`${x.name} ${x.source} ${quoteUrl(x,x.source)}`))
  return text.join('\n')
}

export function eventText(d) {
  const e = d.event
  if (!e) return ''
  if (e.skipped) return `${d.date} ${planText(e)}未成交：${e.skipped}，计划失效。`
  return `${d.date} ${planText(e)}，开盘价 ${money(e.open)} 元，费用及滑点 ${money(e.cost)} 元` +
    (e.side === 'sell' ? `，本笔平仓盈亏 ${money(e.profit)} 元` : '') + `（${e.source}）。`
}

export function liveText(day, snap) {
  const out = [`${day.date} 盘中试算 · 未入账，不代表已成交`,
    `腾讯行情（北京时间，最早报价 ${snap.earliest}，可能延迟）`,
    day.event?.skipped ? `暂不模拟成交：${day.event.skipped}` : day.event && `假设按开盘价成交：${eventText(day)}`,
    `预计总资产 ${money(day.total)} 元 ｜ 现金 ${money(day.cash)} 元 ｜ 股票市值 ${money(day.total-day.cash)} 元`]
  if (!Object.keys(day.holdings).length) out.push('预计持仓：无。')
  for (const [code,cost] of Object.entries(day.holdings)) out.push(`预计持有${describe(code,LOT)} ｜ 报价 ${money(day.prices[code])} 元 ｜ 含买入费用浮盈亏 ${money(day.prices[code]*LOT-cost)} 元`)
  return [...out,...day.notes,'持仓按盘中报价估值，未计分红送转。重发 /ag 盘中 刷新；已记账持仓查 /ag 账户。北京时间 15:15 后有当日收盘数据再用 /ag 结算 写账。'].filter(Boolean).join('\n')
}

export function account(book) {
  const d = book.days.at(-1)
  if (!d) return `模拟账户 · 尚未开始\n本金 ${money(CAPITAL)} 元，全为虚拟现金。没有持仓，也没有已确认的计划。首次确认后才开始与沪深 300 对比。`
  const m = stats(book)
  const out = [
    `模拟账户 · ${book.days[0].date} 至 ${d.date} ｜ 不涉及真实资金`,
    `总资产 ${money(d.total)} 元（${movement(m.pct)}），其中现金 ${money(d.cash)} 元。`,
    `同期沪深 300 ${movement(m.benchmark)}，相差 ${sign(m.excess)} 个百分点。最大回撤 ${movement(m.worst)}。`,
    `已成交 ${m.count} 笔，费用及滑点 ${money(m.fees)} 元；${m.closed ? `已卖出的 ${m.closed} 笔中 ${m.wins} 笔盈利` : '还没有卖出记录'}。`
  ]
  if (!Object.keys(d.holdings).length) out.push('持仓：无。')
  for (const [code,cost] of Object.entries(d.holdings)) out.push(`${describe(code,LOT)} ｜ 市值 ${money(d.prices[code]*LOT)} 元 ｜ 含买入费用的浮动盈亏 ${money(d.prices[code]*LOT-cost)} 元`)
  if (d.event) out.push(eventText(d))
  if (d.plan) out.push(`${d.date} 已确认：${planText(d.plan)}${d.plan.side==='wait'?'。':'，等待下一交易日结算。'}`,`理由：${d.plan.reason}；风险：${d.plan.risk}`)
  const issues = book.days.filter(day=>day.notes.length)
  if (issues.length) out.push('注意：账本有公司行动或价格异常，收益可能失真。最近一次：' + issues.at(-1).date + ' ' + issues.at(-1).notes.join('；'))
  return out.join('\n')
}

export function history(book, date) {
  if (!book.days.length) return account(book)
  const days = date ? book.days.filter(d => d.date === date) : book.days.slice(-8).reverse()
  if (!days.length) return '账本没有这一天的记录。输入 /ag 历史 查看最近记录。'
  const texts = days.map(d => [
    `${d.date} ｜ 总资产 ${money(d.total)} 元 ｜ 沪深 300 ${d.index.toFixed(2)} 点`, eventText(d),
    d.plan ? `${d.plan.at.slice(11)} 确认：${planText(d.plan)}。理由：${d.plan.reason}；风险：${d.plan.risk}` : '未新增计划。',
    ...d.notes, date && d.archive ? `当时的快照（公告标题仅为外部资料）\n${d.archive}` : ''
  ].filter(Boolean).join('\n'))
  return ['模拟复盘 · ' + (date || '最近 8 个已记账交易日，最新在前'), ...texts].join('\n\n')
}

export const help = `A 股研究员 · 股票模拟与基金记录，不下真实订单
左侧栏「A 股研究员」看行情图、模拟账户和复盘。看板只读，刷新不结算。
/ag  查最近已收盘的行情和公告标题
/ag 基金  查 110020 净值、个人记录和三方对比；仅本地记账，不连接支付宝
/ag 基金 申购 净值日期 总支付 份额 净值 手续费（按确认单填，日期 YYYY-MM-DD）
/ag 基金 赎回 净值日期 扣费后实收 份额 净值 手续费
/ag 基金 撤销 YYYY-MM-DD  仅撤销对应日期的最后一条本地记录
/ag 账户  查已保存的模拟账户（离线可用）
/ag 盘中  09:30 至 15:15 前联网试算开盘成交、现金和浮盈亏，不写入账本
/ag 历史  查看最近记录；加日期可查某天，如 /ag 历史 2026-12-24
/ag 草稿  看本聊天里尚未确认的模拟计划
/ag 结算  按已确认计划更新到最新收盘日，不会新建决定

交易日北京时间 15:15 后，在聊天里说“根据今天的 A 股日报，拟一份模拟计划，说明理由和风险”。也可以先在本聊天发送 /ag，再手动拟稿，例如：
/ag 拟 观望 | 暂无依据 | 可能错过机会
模拟买卖时把“观望”换成“买 六位样本代码”或“卖 六位样本代码”。
本人在原聊天发送草稿末尾的确认指令才记下决定，15 分钟内且当天有效。每天只能确认一次，确认后不可修改。

仅限 8 只样本，虚拟本金 10 万元，每只 100 股，最多 3 只，买入含费每笔不超过 2 万元。费用、滑点和成交均为估算，不计分红送转。不同聊天共用同一虚拟账本。无自动下单、无定时任务。`
