function Summary({t,market}) {
  const index=market.quotes[0], b=market.breadth
  const counts=[['up',b.up],['flat',b.flat],['down',b.down],['missing',b.missing]]
  return div('ag-stats ag-market-stats',
    div('ag-stat',span('ag-kicker',t('index')),div('ag-number',num(index.close),span('ag-unit',t('points')))),
    div('ag-stat',span('ag-kicker',t('day')),div('ag-number',dy(index.one))),
    div('ag-stat',span('ag-kicker',t('week')),div('ag-number',dy(index.five))),
    div('ag-stat ag-breadth',div('ag-line',span('ag-kicker',t('coverage')),h('b',null,`${b.total-b.missing} / ${b.total}`)),
      div('ag-meter',...counts.map(([k,n])=>n>0?h('span',{className:'ag-fill-'+k,key:k,style:{flexGrow:n}}):null)),
      div('ag-counts',...counts.filter(([k,n])=>k!=='missing'||n).map(([k,n])=>h('span',{key:k,className:'ag-'+k},`${n} ${t(k)}`)))))
}

function Watchlist({t,market,selected,onPick,sort,setSort}) {
  const [benchmark,...stocks]=market.quotes
  if(sort) stocks.sort((a,b)=>a.one===null ? Number(b.one!==null) : b.one===null ? -1 : sort*(b.one-a.one))
  const rows=[benchmark,...stocks]
  const sortLabel=sort===0?'defaultOrder':sort===1?'descending':'ascending'
  return h('section',{className:'ag-card ag-list','aria-label':t('list')},
    div('ag-line',h('h2',null,t('list')),button('ag-btn ag-plain',{onClick:()=>setSort(sort===0?1:sort===1?-1:0),title:t('sort'),'aria-label':t('sort')+' · '+t(sortLabel)},h(Icon,{name:'sort',size:14}),t(sortLabel))),
    h('select',{className:'ag-select','aria-label':t('choose'),value:selected.code,onChange:e=>onPick(e.target.value)},
      rows.map((q,i)=>h('option',{key:q.code,value:q.code},`${i?q.name:t('index')}  ${q.code}  ·  ${num(q.close)}  ${pct(q.one)}`))),
    div('ag-list-head ag-row',span('',t('stocks')),span('ag-spark','20 '+t('days')),span('',t('last')),span('',t('day'))),
    h('div',{role:'group','aria-label':t('choose'),className:'ag-picks'},rows.map((q,i)=>
      button(cx('ag-row','ag-pick',!i&&'ag-index-row'),{key:q.code,'aria-pressed':selected.code===q.code,onClick:()=>onPick(q.code)},
        span('ag-ticker',h('b',null,!i?t('index'):q.name),h('small',null,q.code,' · ',!q.normal?t('abnormal'):i?q.sector:t('indexRow'))),
        h(Spark,{bars:q.bars}),span('ag-tabnum',num(q.close)),span(cx('ag-tabnum',tone(q.one)),q.one===null?t('notComparable'):pct(q.one))
      ))),
    hint(t('pick')))
}

function QuoteChart({t,market,q,style,setStyle,range,setRange}) {
  const isIndex=q.code===market.quotes[0].code
  const mode=isIndex && style==='compare' ? 'price' : style
  const modes=['price','candles',...(isIndex?[]:['compare'])]
  const rows=marketSeries(market,q,mode,range)
  const name=isIndex?t('index'):q.name
  const unit=isIndex?t('points'):t('yuan')
  const url=/^https:\/\/quote\.eastmoney\.com\/(?:sh|sz)\d{6}\.html$/.test(q.url)?q.url:null
  return h('section',{className:'ag-card ag-quote','aria-label':name},
    div('ag-line ag-wrap',
      div('ag-inrow',h('h2',null,name),span('ag-muted ag-tabnum',q.code),!q.normal&&span('ag-warn',t('abnormal'))),
      div('ag-inrow ag-note',q.source,url&&h('a',{href:url,target:'_blank',rel:'noopener noreferrer',title:t('newWindow')},t('quotePage'),h(Icon,{size:13,name:'link'})))),
    div('ag-inrow ag-wrap ag-quoteprice',h('strong',null,num(q.close)),span('ag-note',unit),span('ag-note',t('day')),dy(q.one),span('ag-note',t('week')),dy(q.five)),
    div('ag-line ag-wrap ag-strip',
      h(Choices,{label:t('mode'),items:modes.map(m=>[m,t(m)]),value:mode,select:setStyle}),
      h(Choices,{label:t('window'),items:[5,20,60,90].map(n=>[n,n+t('days')]),value:range,select:setRange})),
    h(Plot,{key:[q.code,mode,range,market.date].join('/'),t,rows,mode,label:name,other:t('index'),unit:mode==='compare'?'%':unit}),
    hint(mode==='compare'?t('rebase'):mode==='candles'?t('candleNote'):'',mode!=='price'?' ':'',t('unadjusted')),
    rows.some(r=>r.bar?.corporate) && div('ag-note ag-warn',t('corporate')+' · '+rows.filter(r=>r.bar?.corporate).map(r=>r.date).join(' / ')))
}

function Notices({t,market,q,showAll,setAll}) {
  const isIndex=q.code===market.quotes[0].code
  const list=showAll||isIndex?market.notices:market.notices.filter(n=>n.code===q.code)
  return h('section',{className:'ag-card ag-news'},
    div('ag-line ag-wrap',div('ag-inrow',h('h2',null,t('notices')),span('ag-tag',String(list.length))),
      !isIndex&&h(Choices,{label:t('notices'),items:[[false,q.name],[true,t('allNotices')]],value:showAll,select:setAll})),
    hint(t('noticeScope')),
    !list.length&&div('ag-empty ag-brief',t('noNotice')),
    list.map(n=>{
      const href=announcementHref(n)
      return h('article',{key:n.code+n.url,className:'ag-filing'},
        div('ag-inrow ag-wrap ag-note',h('b',null,market.quotes.find(item=>item.code===n.code)?.name??n.code),
          h('time',null,n.published.slice(5,16)),n.after&&span('ag-tag',n.published.startsWith(market.date)?t('later'):t('disclosureAfter'))),
        href?h('a',{href,target:'_blank',rel:'noopener noreferrer',title:t('clickTitle')},span('',n.title),h(Icon,{size:15,name:'link'})):span('',n.title))
    }))
}

function MarketPage({t,market,code,pick}) {
  const [style,setStyle]=useState('price'), [range,setRange]=useState(20)
  const [sort,setSort]=useState(0), [showAll,setAll]=useState(false)
  const selected=market.quotes.find(q=>q.code===code), q=selected??market.quotes[0]
  const onPick=key=>{pick(key);setAll(false)}
  return div('ag-stack',
    h(Summary,{t,market}),
    div('ag-line ag-wrap ag-note',span('',t('universe'),' · ',t('priceLegend')),span('',t('timeHint'))),
    ...market.warnings.map((w,i)=>h('div',{className:'ag-banner',key:i},w)),
    !selected&&div('ag-banner',t('notLoaded')),
    div('ag-market-layout',
      h(Watchlist,{t,market,selected:q,onPick,sort,setSort}),
      div('ag-stack',h(QuoteChart,{t,market,q,style,setStyle,range,setRange}),h(Notices,{t,market,q,showAll,setAll}))))
}
