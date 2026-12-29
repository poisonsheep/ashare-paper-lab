import test from 'node:test'
import assert from 'node:assert/strict'
import { apply, createLab } from '../index.js'
import { INDEX, pool, parseBars, collect, parseNotices, localTime, liveQuotes } from '../market.js'
import { CAPITAL, project, decide, charges, stats, validate } from '../paper.js'
import { digest } from '../report.js'
import { ledgerView, marketView, panelRoutes } from '../panel.js'

// Isolated examples: no network, no real DSH profile, no files, no securities account.
const code = '600036'
const dates = ['2026-12-18','2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-25','2026-12-28','2026-12-29','2026-12-30']
const time = (i, hhmm='16:00') => new Date(`${dates[i]}T${hhmm}:00+08:00`)
const daily = {action:'daily'}
const order = (i=5, side='buy') => ({action:'prepare',date:dates[i],side,code:side === 'wait' ? '' : code,reason:'测试依据',risk:'估值可能偏高'})
const blank = () => ({version:1, days:[]})
function rows(i, index=false) {
  return dates.slice(0,i+1).map((date,n) => {
    const close = index ? 4000 + (n-5)*40 : [10,10,10,10,10,10,10.5,11,11][n]
    const open = !index && n === 6 ? 10 : close
    return [date,open,close,Math.max(open,close),Math.min(open,close),1000]
  })
}
function snapshot(i=5) {
  const quotes = {}
  for (const a of pool) quotes[a.code] = {code:a.code, source:'腾讯', normal:true, bars:parseBars(rows(i,a.code===INDEX),time(i),'腾讯')}
  return {quotes,date:dates[i],when:localTime(time(i)),recordable:true,warnings:[],notices:[]}
}
function booked() {
  const snap = snapshot()
  return decide(project(blank(),snap),snap,order(),snap.when,'测试快照')
}
test('盘中试算不写账，不污染收盘快照，拒绝旧报价与跨日跳单',async()=>{
  const db=memory(); db.v=booked()
  let stamp='20261228093955'
  const get=async url=>{
    const a=pool.find(p=>url.includes(p.symbol)), day=rows(6,a.code===INDEX)
    const [,open,price]=day.at(-1)
    const qt=['',a.name,a.code,price,day.at(-2)[2],open]; qt[30]=stamp
    return {code:0,data:{[a.symbol]:{day,qt:{[a.symbol]:qt}}}}
  }
  const lab=createLab(()=>db,undefined,()=>time(6,'09:40'),(...args)=>liveQuotes(...args,get))
  const result=await lab.command({rawInput:'盘中'})
  assert.equal(result.kind,'success',result.text)
  assert.match(result.text,/未入账/); assert.match(result.text,/浮盈亏 44.49/)
  assert.equal(await lab.run({action:'live'}),result.text)
  assert.equal(db.writes,0); assert.deepEqual(db.v,booked())
  await assert.rejects(lab.run(order(6),'x'),/先在本聊天/)
  await assert.rejects(liveQuotes(db.v.days[0],time(6,'09:29'),null,get),/09:30/)
  await assert.rejects(liveQuotes({...db.v.days[0],date:dates[4]},time(6,'10:00'),null,get),/不连续/)
  stamp='20261225150000'; await assert.rejects(lab.run({action:'live'}),/行情缺失/)
  await lab.close()
})
function memory() {
  return {v:null,writes:0,closed:false,async loadAll(){return {global:structuredClone(this.v)}},
    async setGlobal(x){this.writes++;this.v=structuredClone(x)},async close(){this.closed=true}}
}
function labFixture() {
  const db = memory(), state = {now:time(5),snap:snapshot(),offline:false}
  const lab = createLab(async()=>db,async()=>{if(state.offline) throw Error('断网');return structuredClone(state.snap)},()=>state.now)
  const cmd = (rawInput='',id='A')=>lab.command({rawInput,agent:{id}})
  const run = x=>lab.run(x,'A')
  const next = i=>{state.now=time(i);state.snap=snapshot(i)}
  const confirmation = text=>text.match(/\/ag (确认 [a-f0-9]{8})$/u)[1]
  return {db,state,lab,cmd,run,next,confirmation}
}

test('Shanghai time cutoff, malformed, repeated, future, weekend and impossible bars',()=>{
  const r=rows(6)
  assert.equal(parseBars(r,time(6,'15:14'),'腾讯').at(-1).date,dates[5])
  assert.equal(parseBars(r,time(6,'15:15'),'腾讯').at(-1).date,dates[6])
  assert.throws(()=>parseBars(r,time(5),'腾讯'))
  for(const [n,value] of [[0,dates[5]],[0,'2026-12-26'],[0,'not-a-day'],[1,NaN],[2,-1],[3,1],[4,22],[5,-1]]) {
    const bad=rows(6);bad[6][n]=value;assert.throws(()=>parseBars(bad,time(6),'腾讯'))
  }
})

test('fallback feed, missing stock and missing announcements are explicitly reported',async()=>{
  const fake = async url=>{
    if (!url.includes('push2his')) throw Error('offline')
    const [m,c]=new URL(url).searchParams.get('secid').split('.')
    if(c===code) throw Error('offline')
    return {rc:0,data:{code:c,market:+m,name:pool.find(a=>a.code===c).name,klines:rows(6,c===INDEX).map(r=>r.join(','))}}
  }
  const s=await collect(time(6,'11:30'),undefined,fake)
  assert.equal(s.date,dates[5]);assert.equal(s.recordable,false)
  assert.equal(s.quotes[INDEX].source,'东方财富');assert.equal(s.quotes[code],undefined)
  assert.match(digest(s),/公告列表未获取成功/);assert.match(digest(s),/7 只可比/)
  await assert.rejects(collect(time(6),undefined,async()=>{throw Error('offline')}),/沪深 300/)
})

test('headline timestamps, deduplication, stock filter and after-close label',()=>{
  const item={display_time:'2026-12-25 15:11:22:033',art_code:'AN202612251111111111',title:'测试公告',codes:[{stock_code:code}]}
  const samples=[item,item,{...item,art_code:'AN123456789012',display_time:'2026-12-25 20:01:00'},
    {...item,art_code:'AN123456789013',display_time:'2026-12-10 01:00:00'}, {...item,art_code:'AN123456789014',codes:[{stock_code:'123456'}]}]
  const s=snapshot();s.notices=parseNotices({data:{list:samples}},time(5))
  assert.equal(s.notices.length,1);assert.match(digest(s),/〔收盘后〕 测试公告/)
})

test('first plan Friday, fills Monday open, sell Tuesday, amounts in fen, no look-ahead',()=>{
  const fri=booked(), mon=project(fri,snapshot(6)), m=mon.days.at(-1)
  assert.equal(fri.days[0].cash,CAPITAL);assert.equal(fri.days[0].event,null)
  assert.equal(m.event.open,1000);assert.deepEqual(m.event.fees,{commission:500,transfer:1,stamp:0,slippage:50})
  assert.equal(m.cash,CAPITAL-100551);assert.equal(m.total,CAPITAL+4449)
  assert.equal(stats(mon).benchmark,1);assert.deepEqual(project(mon,snapshot(6)),mon)
  const sell=decide(mon,snapshot(6),order(6,'sell'),snapshot(6).when,'出场')
  const tue=project(sell,snapshot(7)), t=tue.days.at(-1)
  assert.deepEqual(charges(110000,true),{commission:500,transfer:1,stamp:55,slippage:55})
  assert.equal(t.event.profit,8838);assert.equal(t.cash,CAPITAL+8838);assert.equal(t.total,t.cash)
  assert.equal(stats(tue).wins,1);assert.equal(stats(tue).count,2);assert.equal(stats(tue).fees,1162)
  const delayed=project(fri,snapshot(8));assert.equal(delayed.days[1].event.open,1000);assert.equal(stats(delayed).count,1)
})

test('no chasing a later quote after limit up, suspension, corporate action or name change',()=>{
  for(const reason of ['limit','missing','zero','corporate','name']) {
    const s=snapshot(7),q=s.quotes[code],b=q.bars[6]
    if(reason==='limit') b.open=11
    if(reason==='missing') q.bars.splice(6,1)
    if(reason==='zero') b.volume=0
    if(reason==='corporate') b.corporate=true
    if(reason==='name') q.normal=false
    const book=project(booked(),s)
    assert.ok(book.days[1].event.skipped);assert.equal(book.days[2].cash,CAPITAL);assert.equal(stats(book).count,0)
  }
})

test('limit down sale blocked; stale index or uncertain holdings never marked as zero',()=>{
  const s=snapshot(6),mon=project(booked(),s),sell=decide(mon,s,order(6,'sell'),s.when,'卖')
  const next=snapshot(7);next.quotes[code].bars.at(-1).open=9.45
  assert.match(project(sell,next).days.at(-1).event.skipped,/跌停/)
  delete next.quotes[code];assert.throws(()=>project(mon,next),/缺失/)
  assert.throws(()=>project(mon,snapshot()),/回退/)
  const gap=snapshot(7);gap.quotes[INDEX].bars[6].close+=10;assert.throws(()=>project(mon,gap),/基准/)
  const bad=structuredClone(mon);bad.days[1].cash=0;assert.throws(()=>validate(bad),/校验/)
})

test('past-day decisions, shorting, additions, wrong symbols and excessive lots denied',()=>{
  const s=snapshot(),p=project(blank(),s),submit=x=>decide(p,s,x,s.when,'')
  assert.throws(()=>submit(order(5,'sell')),/卖空/)
  assert.throws(()=>submit({...order(),code:INDEX}))
  assert.throws(()=>decide(p,s,order(),snapshot(6).when,''),/历史/)
  assert.throws(()=>decide(booked(),s,order(),s.when,''),/已确认/)
  const later=snapshot(6);assert.throws(()=>decide(project(booked(),later),later,order(6),later.when,''),/加仓/)
  s.quotes[code].bars.at(-1).close=210;assert.throws(()=>decide(project(blank(),s),s,order(),s.when,''),/上限/)
})

test('tool may draft, never confirm; user confirmation once in original chat, read-only projection and settlement',async()=>{
  const {db,lab,cmd,run,next,confirmation}=labFixture()
  assert.match(await run(daily),/尚未开始/);assert.equal(db.writes,0)
  const draft=await run(order()), confirm=confirmation(draft)
  assert.match(draft,/每个交易日只能确认一次，确认后不可修改/)
  assert.equal((await cmd(' 草稿')).text,draft)
  await assert.rejects(run({action:'confirm',token:confirm}),/未知操作/)
  assert.equal((await cmd(confirm,'other')).kind,'error');assert.equal(db.writes,0)
  const result=await Promise.all([cmd(confirm),cmd(confirm)])
  assert.deepEqual(result.map(r=>r.kind),['success','error']);assert.equal(db.writes,1)
  assert.match((await cmd(' 历史 2026-12-25')).text,/当时的快照/)
  next(6);const preview=(await cmd()).text;assert.match(preview,/只读试算/);assert.equal(db.writes,1)
  const settled=await run({action:'settle'});assert.match(settled,/已更新/);assert.equal(db.writes,2)
  for (const text of [preview,settled]) assert.equal(text.match(/开盘价 10\.00 元/g)?.length,1)
  assert.match((await cmd(' 结算')).text,/不重复/);assert.equal(db.writes,2)
  assert.equal((await cmd(' 账户')).text,await run({action:'account'}))
  assert.equal((await cmd(' 历史')).text,await run({action:'history'}))
  await lab.close();assert.equal(db.closed,true)
})

test('draft expiration, replacement, direct command input and observation only',async()=>{
  const {cmd,db,state,confirmation}=labFixture()
  await cmd();const draft1=confirmation((await cmd(' 拟 买 600036 | 测试依据 | 不确定性')).text)
  const draft2=confirmation((await cmd(' 拟 观望 | 暂无依据 | 可能错过')).text)
  assert.equal((await cmd(draft1)).kind,'error')
  state.now=time(5,'16:15');assert.equal((await cmd(draft2)).kind,'error');assert.equal(db.writes,0)
  await cmd();const draft3=confirmation((await cmd(' 拟 观望 | 暂无依据 | 可能错过')).text)
  assert.equal((await cmd(draft3)).kind,'success');assert.equal(db.v.days[0].plan.side,'wait')
  assert.equal(db.v.days[0].total,CAPITAL)
})

test('short report counts displayed notices and prints a single rejected order',async()=>{
  const {db,state,next,cmd}=labFixture();db.v=booked();next(6)
  state.snap.quotes[code].bars.at(-1).open=11
  state.snap.notices=Array.from({length:5},(_,i)=>({title:`标题${i}`,url:'https://example.org/',published:'2026-12-28 15:10:00'}))
  const preview=(await cmd()).text
  assert.match(preview,/展示 3\/5 条/);assert.doesNotMatch(preview,/标题3/)
  assert.match(preview,/查完整 A 股日报/);assert.match((await cmd(' 帮助')).text,/\/ag 拟 观望/)
  for(const text of [preview,(await cmd(' 结算')).text]) assert.equal(text.match(/未成交：/g)?.length,1)
  assert.equal(db.writes,1);assert.equal(db.v.days.at(-1).cash,CAPITAL)
})

test('offline viewing and aborted or failed settlement never reset existing state',async()=>{
  const {cmd,run,db,state,next,lab}=labFixture();db.v=booked();next(6);state.offline=true
  assert.equal((await cmd(' 结算')).kind,'error');assert.equal(db.writes,0)
  assert.match((await cmd(' 账户')).text,/已确认/);assert.equal(db.v.days.length,1)
  await assert.rejects(lab.run({action:'settle'},'A',AbortSignal.abort()))
  state.offline=false;db.setGlobal=async()=>{throw Error('IO')}
  await assert.rejects(run({action:'settle'}),/不明/);await assert.rejects(run({action:'settle'}),/不明/)
  assert.equal(db.v.days.length,1)
})

test('an unsuccessful first open permits a later retry without creating or overwriting records',async()=>{
  const db=memory(); db.v=booked(); let attempts=0
  const lab=createLab(async()=>{
    if (++attempts === 1) throw Error('open failed')
    return db
  })
  const read=()=>lab.run({action:'account'},'A')
  await assert.rejects(read(),/open failed/)
  assert.match(await read(),/已确认/);assert.match(await read(),/已确认/)
  assert.equal(attempts,2);assert.equal(db.writes,0)
  await lab.close();assert.ok(db.closed)
})

test('Host registers one chat tool plus one direct command and releases them',async()=>{
  const db=memory(),done=[],routes=[];let t,c
  apply({effect:f=>done.push(f()),storage:{backend:{get:n=>{assert.equal(n,'json');return {kv:{open:async spec=>{assert.match(spec.name,/^[a-z][a-z0-9_]*$/);assert.equal(spec.name,'ashare_paper_lab');return db}}}}}},
    inject:(names,fn)=>{assert.deepEqual(names,['connection']); fn({connection:{fetch:{register:r=>routes.push(r)}}})},
    tools:{register:x=>{t=x;return ()=>{t=null}}},commands:{register:x=>{c=x;return ()=>{c=null}}}})
  assert.deepEqual(routes.map(r=>r.path),['/api/ashare.market','/api/ashare.ledger','/api/ashare.fund'])
  assert.equal((await (await routes[1].fetch(new Request('https://example.org/api/ashare.ledger'))).json()).data.total,CAPITAL)
  assert.equal(c.name,'ag');assert.ok(!t.parameters.properties.action.enum.includes('confirm'))
  const exec={agent:{id:'u'},signal:new AbortController().signal}
  const direct=await c.handler({...exec,rawInput:' 账户'}),a={action:'account'}
  assert.equal(direct.text,t.output.render(a,await t.execute(a,exec))[0].text)
  assert.match(direct.text,/100,000/);assert.equal(db.writes,0)
  for(const f of done.reverse()) await f()
  assert.equal(t,null);assert.equal(c,null);assert.ok(db.closed)
})

test('panel: same daily numbers, benchmark calendar, no implied trading over missing bars',()=>{
  const s=snapshot(7)
  s.quotes[code].bars.splice(6,1)
  s.quotes['000333'].bars[4].volume=0
  delete s.quotes['601012']
  s.notices=[{code,title:'收盘后公告',url:'https://example.org/',published:s.date+' 15:05:00'}]
  const v=marketView(s), stock=v.quotes.find(q=>q.code===code)
  assert.equal(v.quotes[0].code,INDEX);assert.deepEqual(v.days,dates.slice(0,8))
  assert.equal(stock.bars[6],null);assert.equal(stock.bars[7].close,11);assert.equal(stock.one,null)
  assert.equal(v.quotes.find(q=>q.code==='000333').bars[4],null)
  assert.equal(v.breadth.missing,2);assert.equal(v.breadth.up,6);assert.ok(v.notices[0].after)
  assert.match(digest(s),/6 只可比：6 涨/)
})

test('panel: empty vs started vs settled, fen and benchmarks; archived raw snapshots stay private',()=>{
  const empty=ledgerView(blank(),time(5))
  assert.equal(empty.date,null);assert.equal(empty.cash,CAPITAL);assert.deepEqual(empty.series,[])
  const book=booked(), pending=ledgerView(book,time(5))
  assert.equal(pending.series.length,1);assert.equal(pending.entries[0].plan.side,'buy')
  assert.equal(pending.positions.length,0);assert.doesNotMatch(JSON.stringify(pending),/测试快照/)
  const done=ledgerView(project(book,snapshot(6)),time(6))
  assert.equal(done.positions[0].pnl,4449);assert.equal(done.total,done.cash+done.positions[0].value)
  assert.equal(done.entries[0].event.planned,dates[5]);assert.equal(done.entries[1].plan.reason,'测试依据')
  assert.equal(done.series.at(-1).pct,done.metrics.pct);assert.equal(done.series.at(-1).benchmark,1)
  assert.equal(done.metrics.count,1);assert.throws(()=>ledgerView({version:0},time(6)),/账本/)
})

test('panel: GET only, no confirmation, write, secret or draft invalidation; data failures independent',async()=>{
  const {db,run,lab,state}=labFixture();await run(daily);const draft=await run(order())
  const [m,l]=panelRoutes(lab.panel)
  const request=(route,method='GET',extra='')=>route.fetch(new Request('https://example.org'+route.path+extra,{method}))
  for (const r of [m,l]) {
    assert.deepEqual(r.methods,['GET']);assert.equal((await request(r,'POST')).status,405)
    assert.equal((await request(r,'GET','?action=settle')).status,400)
    const resp=await request(r);assert.equal(resp.status,200);assert.match(resp.headers.get('Cache-Control'),/no-store/)
    assert.doesNotMatch(await resp.text(),/测试依据|确认 |token|archive/)
  }
  state.offline=true;assert.equal((await request(m)).status,503);assert.equal((await request(l)).status,200)
  state.offline=false;db.v={version:0};assert.equal((await request(l)).status,503);assert.equal((await request(m)).status,200)
  assert.equal(await run({action:'draft'}),draft);assert.equal(db.writes,0);await lab.close()
})
