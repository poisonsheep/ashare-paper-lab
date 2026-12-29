import test from 'node:test'
import assert from 'node:assert/strict'
import {marketSeries, plotBounds, segments, positionAt, dateTicks, compareAsOf, announcementHref} from '../ui/series.js'

const bar=close=>close===null?null:{open:close,close,high:close+1,low:close-1}
const days=['2026-12-18','2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-25']
const index={code:'000300',bars:[96,99,100,101,102,104].map(bar)}
const stock={code:'600036',bars:[18,null,20,null,22,19].map(bar)}
const market={days,quotes:[index,stock]}

test('comparison starts at the first shared close inside the selected window',()=>{
  const rows=marketSeries(market,stock,'compare',5)
  assert.deepEqual(rows.map(p=>p.date),days.slice(1))
  assert.deepEqual(rows.map(p=>p.y===null?null:Math.round(p.y)),[null,0,null,10,-5])
  assert.deepEqual(rows.map(p=>p.ref===null?null:Math.round(p.ref)),[null,0,1,2,4])
  assert.ok(Math.abs(rows.at(-1).ref-4)<1e-8)
  const noIndexAtStart={...market,quotes:[{...index,bars:[null,null,null,null,bar(102),bar(104)]},stock]}
  const data=marketSeries(noIndexAtStart,stock,'compare',20)
  assert.ok(data.slice(0,4).every(p=>p.y===null && p.ref===null))
  assert.equal(data[4].y,0);assert.equal(data[4].ref,0)
})

test('price segments split at missing sessions; index is never compared with itself',()=>{
  const rows=marketSeries(market,stock,'price',90)
  assert.deepEqual(segments(rows,'y',n=>n,n=>n),[[[0,18]],[[2,20]],[[4,22],[5,19]]])
  const raw=marketSeries(market,index,'compare',20)
  assert.equal(raw[0].y,96);assert.ok(raw.every(p=>p.ref===null))
  const absent=marketSeries(market,{...stock,bars:days.map(()=>null)},'compare',20)
  assert.equal(plotBounds(absent,false,true),null)
})

test('candlestick wicks, zero baseline and flat lines fit a nonzero chart range',()=>{
  const range=plotBounds(marketSeries(market,stock,'candles',60),true,false)
  assert.ok(range.low<17 && range.high>23)
  const flat=plotBounds([{y:10},{y:10}],false,false)
  assert.ok(flat.low<10 && flat.high>10)
  const compare=plotBounds([{y:7,ref:15},{y:10,ref:13}],false,true)
  assert.ok(compare.low<0 && compare.high>15)
})

test('date ticks and pointer hit testing agree including the two-entry journal case',()=>{
  for(const n of [2,5,20,60,90,250]) {
    const ticks=dateTicks(n)
    assert.equal(ticks.length,n===2?2:3)
    assert.equal(ticks[0].i,0);assert.equal(ticks.at(-1).i,n-1)
    for(const tick of ticks) assert.equal(positionAt(tick.center,n),tick.i)
    assert.equal(positionAt(-0.05,n),0);assert.equal(positionAt(1.1,n),n-1)
  }
  assert.deepEqual(dateTicks(1),[])
})

test('no settlement hint when either feed is missing, failed, busy, empty or already current',()=>{
  const a={data:{date:days[5]}},b={data:{date:days[4]}}
  assert.equal(compareAsOf(a,b),'stale');assert.equal(compareAsOf(b,a),'lagging')
  assert.equal(compareAsOf(a,a),null)
  for (const x of [{},{data:{date:null}},{...a,busy:true},{...a,error:true}]) {
    assert.equal(compareAsOf(x,b),null);assert.equal(compareAsOf(b,x),null)
  }
})

test('filing targets match the selected issuer and canonical disclosure URL',()=>{
  const url='https://data.eastmoney.com/notices/detail/600036/AN202612231833052540.html'
  assert.equal(announcementHref({code:'600036',url}),url)
  assert.equal(announcementHref({code:'000333',url}),null)
  for(const other of ['https://example.org/',url+'?redirect=1',null]) assert.equal(announcementHref({code:'600036',url:other}),null)
})
