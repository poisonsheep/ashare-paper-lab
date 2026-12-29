import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createLab} from '../index.js'
import {panelRoutes} from '../panel.js'
import {createNavReader,fetchNavs} from '../nav.js'
import {initialFund} from '../fund.js'
import {plotBounds,segments} from '../ui/series.js'

const now=new Date('2026-12-29T18:00:00+08:00')
const price={date:'2026-12-29',nav:1}
const db=()=>({writes:0,loadAll(){return {global:this.value}},setGlobal(v){this.value=structuredClone(v);this.writes++},close(){this.closed=true}})
test('read multiple NAV pages and reject duplicate, future and invalid quotes',async()=>{
  const page=(PageIndex,FSRQ,DWJZ='1.2345')=>({ErrCode:0,PageIndex,TotalCount:2,Data:{LSJZList:[{FSRQ,DWJZ}]}})
  const data=await fetchNavs(now,null,url=>url.endsWith('1')?page(1,price.date):page(2,'2026-12-28'))
  assert.deepEqual(data.map(r=>r.date),['2026-12-28','2026-12-29'])
  for(const row of [page(1,'2026-12-30'),page(1,price.date,'0'),page(1,price.date,'NaN')]) await assert.rejects(fetchNavs(now,null,()=>row))
  await assert.rejects(fetchNavs(now,null,url=>page(+url.at(-1),price.date)))
})
test('fund panel read, local confirmation, duplicate, reload, undo never mutate paper',async()=>{
  const paper=db(), fund=db(), reader=createNavReader(async()=>[price])
  const make=()=>createLab(()=>paper,undefined,()=>now,undefined,()=>fund,reader)
  const lab=make(), route=panelRoutes(lab.panel)[2]
  const get=(method='GET')=>route.fetch(new Request('https://example.org'+route.path,{method}))
  assert.equal((await get('POST')).status,405)
  assert.equal((await (await get()).json()).data.pending,true)
  assert.equal(fund.writes,0)
  const rawInput='基金 申购 2026-12-29 100 99.88 1 0.12'
  assert.equal((await lab.command({rawInput})).kind,'success')
  assert.equal((await lab.command({rawInput})).kind,'error')
  assert.equal((await (await get()).json()).data.profit,-0.12)
  assert.equal(fund.writes,1);await lab.close()
  const next=make()
  assert.match((await next.command({rawInput:'基金'})).text,/累计盈亏 -0.12/)
  assert.equal((await next.command({rawInput:'基金 撤销 2026-12-29'})).kind,'success')
  assert.deepEqual(fund.value,initialFund());assert.equal(paper.writes,0);await next.close()
})
test('offline fund source warns and preserves cache; missing points split fund path',async()=>{
  let online=true
  const read=createNavReader(async()=>{if(!online) throw Error('offline');return [price]})
  await read(initialFund(),null,now);online=false
  const stale=await read(initialFund(),null,new Date(+now+61000))
  assert.match(stale.notice,/上次成功/);assert.equal(stale.latest.date,price.date)
  const points=[{fund:15,y:1},{fund:null,y:2},{fund:-20,y:0}]
  assert.ok(plotBounds(points,false,true).low < -20)
  assert.equal(segments(points,'fund',i=>i,n=>n).length,2)
})
