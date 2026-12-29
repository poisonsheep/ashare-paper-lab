import {json,validDay,check,localTime} from './market.js'
import {compareFund} from './fund.js'

// Fixed public history endpoint: never transmit the user's balance or transactions.
export async function fetchNavs(time,signal,get=json) {
  const today=localTime(time).slice(0,10), rows=[]
  const url='https://api.fund.eastmoney.com/f10/lsjz?fundCode=110020&pageSize=20&startDate=2026-12-28&pageIndex='
  let total
  for(let i=1;i<=80;i++) {
    const r=await get(url+i,signal,{Referer:'https://fundf10.eastmoney.com/'})
    const list=r?.Data?.LSJZList
    if(i===1) total=r?.TotalCount
    check(r?.ErrCode===0 && r.PageIndex===i && Number.isSafeInteger(total) && total===r.TotalCount &&
      Array.isArray(list) && list.length>0 && list.length<=20,'净值分页不完整')
    for(const {FSRQ:date,DWJZ} of list) {
      const nav=Number(DWJZ)
      check(validDay(date) && date>='2026-12-28' && date<=today && (!rows.length||date<rows.at(-1).date) &&
        Number.isFinite(nav) && nav>0 && nav<1000,'净值或日期无效')
      rows.push({date,nav})
    }
    if(rows.length===total) return rows.reverse()
  }
  throw Error('净值历史超出读取范围')
}

export function createNavReader(source=fetchNavs) {
  let cached=[],stamp=0
  return async (book,paper,time,signal)=>{
    let warning=''
    if(+time-stamp<0 || +time-stamp>=60000 || !cached.length) {
      try {
        const timeout=AbortSignal.timeout(8500)
        const next=await source(time,signal?AbortSignal.any([signal,timeout]):timeout)
        check(next.length && (!cached.length || next.at(-1).date>=cached.at(-1).date),'旧数据')
        cached=next; stamp=+time
      } catch {
        signal?.throwIfAborted()
        warning='净值获取失败，'+(cached.length?'仅显示上次成功数据。':'暂无网络净值。')
      }
    }
    const rows=cached.filter(n=>n.date<=localTime(time).slice(0,10))
    const result=compareFund(book,paper,rows),latest=rows.at(-1)??null
    const commonDate=result.points.findLast(p=>[p.paper,p.fund,p.index].every(Number.isFinite))?.date??null
    const mismatch=book.trades.some(t=>rows.some(n=>n.date===t.date && n.nav!==t.nav))
    if(mismatch) {
      warning+='确认单与公开净值不符，请核对日期和金额；暂停个人估值。'
      result.value=result.profit=result.asOf=null
    }
    return {...result,latest,commonDate,trades:book.trades,notice:warning+result.notice}
  }
}

export function fundText(v,detail=false) {
  const out=['110020 易方达沪深300ETF联接A · 独立观察，不操作支付宝',
    v.latest?`东方财富 ${v.latest.date} 单位净值 ${v.latest.nav.toFixed(4)} 元`:'暂无已核实单位净值。']
  if(v.pending) out.push('2026-12-29 支付宝申购 100 元待录入确认结果，不估算个人份额。')
  else out.push(`持有 ${v.shares.toFixed(2)} 份`+(v.value===null?'':` ｜ ${v.asOf} 市值 ${v.value.toFixed(2)} 元 ｜ 累计盈亏 ${v.profit.toFixed(2)} 元`))
  if(v.commonCount>=2) for(const [k,name] of [['paper','模拟账本'],['fund','基金净值'],['index','沪深300']]) {
    const m=v.stats[k]
    out.push(`${name}：收益 ${m.ret.toFixed(2)}% ｜ 最大回撤 ${m.drawdown.toFixed(2)}%`+(k==='index'?'':` ｜ 超额 ${m.excess.toFixed(2)} 个百分点`))
  }
  out.push(v.notice)
  if(detail) {
    if(v.trades.length>10) out.push(`共 ${v.trades.length} 笔，以下为最近 10 笔，完整记录见基金对照看板。`)
    for(const t of v.trades.slice(-10)) out.push(`${t.date} ${t.side} ${t.amount} 元 ｜ ${t.shares} 份 × ${t.nav} ｜ 费用 ${t.fee} 元`)
    out.push('按确认单录入：/ag 基金 申购 净值日期 总支付 份额 净值 手续费（赎回填实收）；撤销末笔：/ag 基金 撤销 YYYY-MM-DD。')
  }
  return out.join('\n')
}
