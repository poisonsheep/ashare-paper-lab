import test from 'node:test'
import assert from 'node:assert/strict'
import {initialFund, validateFund, recordFund, compareFund} from '../fund.js'

const dates = ['2026-12-29','2026-12-30','2026-12-31']
const paper = {version:1,days:dates.map((date,i)=>({date,total:[10000000,11000000,9900000][i],index:[4000,4040,4080][i]}))}
const navs = dates.map((date,i)=>({date,nav:[1,1.2,1.08][i]}))
const record = (b,text) => recordFund(b,text,dates[2])
const start = record(initialFund(),'申购 2026-12-29 100 99.88 1 0.12')
test('申请日不等于净值日；仅起点不显示零收益，缺失账本起点不可补记',()=>{
  const later=record(initialFund(),'申购 2026-12-30 100 83.33 1.2 0')
  const one=compareFund(later,paper,navs.slice(0,2))
  assert.equal(one.commonCount,1);assert.equal(one.stats.fund.ret,null)
  assert.equal(one.points[0].date,dates[1]);assert.match(one.notice,/仅有/)
  assert.equal(compareFund(later,paper,navs).stats.fund.ret,-10)
  assert.match(compareFund(start,{days:paper.days.slice(1)},navs).notice,/不能补记/)
})

test('100 元待确认不虚构份额，按净值独立展示产品回报与回撤',()=>{
  const result = compareFund(initialFund(),paper,navs)
  assert.equal(result.pending,true)
  for (const k of ['shares','profit','value']) assert.equal(result[k],null)
  assert.deepEqual(result.stats.fund,{ret:8,drawdown:-10,excess:6})
  assert.deepEqual(result.stats.paper,{ret:-1,drawdown:-10,excess:-3})
  assert.deepEqual(result.stats.index,{ret:2,drawdown:0,excess:0})
  assert.match(result.notice,/分红/)
})

test('追加不改变产品线，赎回按净实收计入盈亏，撤销只回退最后一笔',()=>{
  const added = record(start,'申购 2026-12-30 60 50 1.2 0')
  const sold = record(added,'赎回 2026-12-31 53.90 50 1.08 0.10')
  const r = compareFund(sold,paper,navs)
  assert.equal(r.shares,99.88); assert.equal(r.value,107.87); assert.equal(r.profit,1.77)
  assert.deepEqual(r.points,compareFund(start,paper,navs).points)
  assert.deepEqual(record(sold,'撤销 2026-12-31'),added)
  assert.equal(start.trades.length,1)
  const closed = compareFund(record(start,'赎回 2026-12-31 107.77 99.88 1.08 0.1'),paper,[])
  assert.equal(closed.profit,7.77); assert.equal(closed.shares,0)
})

test('校验日期、金额、份额、净值、费用、日期顺序、重复和超卖，接受确认份额舍入',()=>{
  const raw = '申购 2026-12-29 100 61.39 1.6269 0.12'
  const b = record(initialFund(),raw)
  assert.equal(validateFund(b),b)
  assert.equal(b.trades[0].side,'申购')
  assert.throws(()=>validateFund({version:2,trades:[]}))
  for (const x of [raw,'赎回 2026-12-30 62 62 1 0','申购 2026-12-30 1 2 1 0','撤销 2026-12-30','申购 2027-01-04 1 1 1 0','申购 2026-12-28 1 1 1 0','申购 2026-12-30 1 1 1 -1','申购 2026-12-30 1 NaN 1 0','申购 2026-12-30 1 1 1.00001 0','申购 2026-12-30 1 1 0 0']) assert.throws(()=>record(b,x),x)
  assert.deepEqual(record(b,'撤销 2026-12-29'),initialFund())
})

test('缺日不填，基准不足不换起点，报价早于追加申购不估值',()=>{
  const added = record(start,'申购 2026-12-31 10 10 1 0')
  const r = compareFund(added,paper,navs.slice(0,2))
  assert.equal(r.points[2].fund,null); assert.equal(r.stats.fund.ret,20)
  assert.equal(r.value,null); assert.equal(r.profit,null); assert.equal(r.asOf,null)
  const noBase = compareFund(start,paper,navs.slice(1))
  assert.equal(noBase.stats.paper.ret,null); assert.equal(noBase.points[2].fund,null)
  assert.deepEqual(compareFund(initialFund(),null,[]).points,[])
})
