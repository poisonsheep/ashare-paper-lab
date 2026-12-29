function StartGuide({t}) {
  const [status,setStatus]=useState('copy')
  useEffect(()=>{
    if(status!=='copied') return
    const timer=setTimeout(()=>setStatus('copy'),2500)
    return ()=>clearTimeout(timer)
  },[status])
  const copy=async()=>{
    try { await navigator.clipboard.writeText(t('question')); setStatus('copied') }
    catch { setStatus('copyFail') }
  }
  return h('section',{className:'ag-card ag-start'},
    div('ag-inrow',h(Icon,{name:'journal'}),h('h2',null,t('workflow'))),
    h('ol',null,
      h('li',null,t('hintOne'),div('ag-question',span('',t('question')),button('ag-btn',{onClick:copy},h(Icon,{name:'copy',size:15}),t(status)))),
      h('li',null,t('hintTwo'),' ',t('sessionOnly')),
      h('li',null,t('hintThree'),' ',h('code',null,'/ag 结算'))))
}

function MoneyTile({label,value,detail,color}) {
  return div('ag-stat',span('ag-kicker',label),div(cx('ag-number',color),value),detail&&hint(detail))
}

function Allocation({t,ledger}) {
  const {total,positions,cash:available}=ledger
  const weight=(total-available)/total
  return h('section',{className:'ag-card ag-alloc'},h('h2',null,t('allocation')),
    div('ag-donut',
      h('svg',{viewBox:'0 0 100 100','aria-hidden':true},
        h('circle',{cx:50,cy:50,r:42,stroke:'var(--dsw-alias-border-l2)',strokeWidth:9,fill:'none'}),
        weight>0&&h('circle',{cx:50,cy:50,r:42,pathLength:100,strokeDasharray:`${weight*100} 100`,transform:'rotate(-90 50 50)',stroke:'var(--dsw-alias-brand-primary)',strokeWidth:9,fill:'none'})),
      div('ag-ringtext',h('b',null,(weight*100).toFixed(1)+'%'),span('ag-note',t('positions')))),
    div('ag-line',span('ag-key',t('invested')),h('b',null,cash(total-available))),
    div('ag-line',span('ag-key ag-ref',t('cash')),h('b',null,cash(available))),
    hint(t('positions'),' · ',String(positions.length),' / 3'))
}

function PlanDetails({t,plan}) {
  return div('ag-decision',div('ag-line ag-wrap',h('b',null,plan.label),span('ag-note',t('recorded'),' · ',plan.at)),
    div('ag-rationale',span('ag-muted',t('reason')),span('',plan.reason)),
    div('ag-rationale',span('ag-muted',t('risk')),span('',plan.risk)))
}

function PortfolioPage({t,ledger,market,onQuote,onReview}) {
  const {total,capital,positions,series,entries,metrics:m}=ledger
  const perf=series.map(row=>({date:row.date,y:row.pct,ref:row.benchmark}))
  const latest=entries[0]
  return div('ag-stack',
    div('ag-stats ag-ledger-stats',
      h(MoneyTile,{label:t('assets'),value:cash(total),detail:t('initial')+' '+cash(capital)}),
      h(MoneyTile,{label:t('pnl'),value:ledger.date?sign((total-capital)/100):'—',color:tone(total-capital),detail:t('returns')+' '+(ledger.date?pct(m.pct):'—')}),
      h(MoneyTile,{label:t('excess'),value:m.excess===null?'—':sign(m.excess)+' '+t('pp'),color:tone(m.excess),detail:t('samePeriod')+' '+pct(m.benchmark)}),
      h(MoneyTile,{label:t('worst'),value:ledger.date?pct(m.worst):'—',detail:t('worstHelp')})),
    !ledger.date&&div('ag-banner ag-info',t('emptyLedger')),
    div('ag-portfolio-layout',
      h('section',{className:'ag-card ag-trend'},h('h2',null,t('trend')),
        ledger.start&&hint(t('since'),' · ',ledger.start,' → ',ledger.date),
        perf.length>1?h(Plot,{key:ledger.date,t,rows:perf,mode:'compare',label:t('returns'),other:t('index'),unit:'%'}):
          div('ag-empty',h(Icon,{name:'chart',size:30}),span('',t('curveHint'))),
        perf.length>1&&hint(t('curvePeriod'))),
      h(Allocation,{t,ledger})),
    !ledger.date&&h(StartGuide,{t}),
    latest?.plan&&h('section',{className:'ag-card'},div('ag-line ag-wrap',h('h2',null,t('next')),span('ag-tag',latest.plan.side==='wait'?t('cashOnly'):t('due'))),h(PlanDetails,{t,plan:latest.plan})),
    h('section',{className:'ag-card ag-positions'},div('ag-line ag-wrap',h('h2',null,t('positions')),span('ag-note',t('amounts'))),
      !positions.length?div('ag-empty ag-brief',t('noOrders')):
        div('ag-scroll',h('table',null,h('thead',null,h('tr',null,...['stocks','shares','lastPrice','basis','invested','floating'].map(k=>h('th',{scope:'col',key:k},t(k))))),
          h('tbody',null,positions.map(p=>h('tr',{key:p.code},
            h('th',{scope:'row'},market?.quotes.some(q=>q.code===p.code)?button('ag-textbtn',{title:t('viewQuote'),onClick:()=>onQuote(p.code)},p.name,h(Icon,{name:'arrow',size:14})):p.name),
            h('td',null,p.shares),h('td',null,cash(p.price)),h('td',null,cash(p.basis)),h('td',null,cash(p.value)),h('td',{className:tone(p.pnl)},sign(p.pnl/100))))))),
      !!positions.length&&hint(t('estimated')),
      div('ag-line ag-wrap ag-fees',div('ag-inrow ag-wrap',span('',t('count'),' ',m.count),span('',t('cost'),' ',cash(m.fees)),span('',t('sold'),' ',m.closed),span('',t('won'),' ',m.wins)),
        button('ag-textbtn',{onClick:onReview},t('seeReview'),h(Icon,{name:'arrow',size:15})))),
    hint(t('paperLimits')))
}

function FundPage({t,data}) {
  const {latest,stats,points,trades,pending}=data
  const nav=n=>Number.isFinite(n)?n.toFixed(4):'—'
  const rows=points.filter(p=>typeof p?.date==='string').map(p=>({date:p.date,y:p.paper,fund:p.fund,ref:p.index}))
  const lines=[['paper','ledger','ag-y'],['fund','fundProduct','ag-fund'],['index','index','ag-ref']]
  const columns=keys=>h('thead',null,h('tr',null,keys.map(k=>h('th',{scope:'col',key:k},t(k)))))
  return div('ag-stack',
    div('ag-line ag-wrap',h('h2',null,t('fundName'),' · 110020'),h('code',null,'/ag 基金')),
    pending&&div('ag-banner ag-info',t('fundPending')),
    data.notice&&div('ag-banner',data.notice),
    div('ag-stats ag-market-stats',
      h(MoneyTile,{label:t('fundNav'),value:nav(latest?.nav),detail:latest?.date}),
      h(MoneyTile,{label:t('fundUnits'),value:pending?'—':num(data.shares)}),
      h(MoneyTile,{label:t('fundValue'),value:pending?'—':num(data.value)}),
      h(MoneyTile,{label:t('fundProfit'),value:pending?'—':sign(data.profit),color:pending?'':tone(data.profit)})),
    h('section',{className:'ag-card ag-trend ag-positions'},
      div('ag-line ag-wrap',h('h2',null,t('fundTrend')),rows.length>0&&hint(rows[0].date,' → ',rows.at(-1).date)),
      hint(t('fundHint')),
      data.commonCount>=2?h(Plot,{t,rows,mode:'compare',label:t('ledger'),other:t('index'),fundLabel:t('fundProduct'),unit:'%'}):div('ag-empty ag-brief',t('fundEmpty')),
      data.commonCount>=2&&hint(t('fundCommon')+' '+data.commonDate),
      div('ag-scroll',h('table',null,columns(['fundObject','returns','worst','fundExcess']),
        h('tbody',null,lines.map(([key,label,cls])=>{
          const m=stats?.[key]
          return h('tr',{key},h('th',{scope:'row'},span('ag-key '+cls,t(label))),h('td',null,dy(m?.ret)),h('td',null,pct(m?.drawdown)),
            h('td',{className:tone(m?.excess)},Number.isFinite(m?.excess)?sign(m.excess)+' '+t('pp'):'—'))
        }))))),
    h('section',{className:'ag-card ag-positions ag-trend'},
      div('ag-line ag-wrap',h('h2',null,t('fundTrades')),hint(t('amounts'))),
      trades.length>0&&div('ag-scroll',h('table',null,columns(['fundDate','fundSide','fundAmount','fundQty','fundNav','fundFee']),
        h('tbody',null,trades.map((trade,i)=>h('tr',{key:i},h('th',{scope:'row'},trade.date),h('td',null,trade.side),
          h('td',null,num(trade.amount)),h('td',null,num(trade.shares)),h('td',null,nav(trade.nav)),h('td',null,num(trade.fee))))))),
      hint(t('fundRecord')),div('ag-inrow ag-wrap',
        h('code',null,'/ag 基金 申购 净值日期 总支付 份额 净值 手续费'),
        h('code',null,'/ag 基金 赎回 净值日期 实收 份额 净值 手续费'),
        h('code',null,'/ag 基金 撤销 末笔净值日期'))))
}

function JournalPage({t,ledger}) {
  const [filter,setFilter]=useState('all')
  const rows=ledger.entries.filter(d=>filter==='all'||(filter==='decisions'?d.plan:d.event))
  if(!ledger.length) return div('ag-stack',div('ag-card ag-empty',h(Icon,{name:'journal',size:32}),h('h2',null,t('noRecords')),hint(t('emptyLedger'))),h(StartGuide,{t}))
  return div('ag-stack',
    div('ag-line ag-wrap',h(Choices,{label:t('filter'),items:['all','decisions','events'].map(k=>[k,t(k)]),value:filter,select:setFilter}),hint(t('recent'))),
    !rows.length&&div('ag-empty ag-card',t('noMatches')),
    rows.map((d,i)=>h('details',{key:filter+d.date,className:'ag-card ag-entry',open:i===0?true:undefined},
      h('summary',null,span('ag-entry-head',
        h('time',null,d.date),
        span('ag-entry-labels',
          d.event&&span('ag-entry-result',t('previous'),' · ',d.event.planned,' · ',d.event.skipped?t('skipped'):t('filled')),
          d.plan&&span('ag-entry-plan',t('planDay'),' · ',d.plan.label),
          !d.plan&&!d.event&&span('ag-note',t('markOnly'))),
        h('b',null,cash(d.total),' ',t('yuan')))),
      div('ag-inrow ag-wrap ag-note',span('',t('cash'),' ',cash(d.cash)),span('',t('index'),' ',num(d.index))),
      d.event&&div('ag-result',hint(t('resultDay'),' · ',t('fromPlan'),' ',d.event.planned),span('',d.event.text)),
      d.plan&&h(PlanDetails,{t,plan:d.plan}),
      d.notes.map((n,k)=>h('div',{className:'ag-banner',key:k},n)))),
    hint(t('reviewTip'),' ',h('code',null,'/ag 历史 YYYY-MM-DD')))
}
