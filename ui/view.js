const panelKey = 'local-ashare-paper-lab'
const namespace = 'asharePaperLabPanel'

// One independent read per feed. Keep a successful result if a later refresh fails.
// Do not reuse the chat command route: it has a different, session-bound lifetime.
function useFeed(kind,enabled=true) {
  const [state,setState]=useState({data:null,busy:true,error:false})
  const active=useRef(null)
  const refresh=React.useCallback(async()=>{
    if(active.current) return
    const controller=new AbortController()
    active.current=controller
    const timeout=setTimeout(()=>controller.abort(),kind==='ledger'?15000:60000)
    setState(old=>({...old,busy:true,error:false}))
    try {
      const route='api/ashare.'+kind
      const init={method:'GET',signal:controller.signal,cache:'no-store',credentials:'same-origin'}
      const bridge=globalThis.__DSH_TRANSPORT__
      const response=await (typeof bridge?.fetch==='function'?bridge.fetch(route,init):globalThis.fetch(route,init))
      if(!response.ok) throw new Error('unavailable')
      const payload=await response.json()
      const data=payload?.data
      const valid=kind==='market'
        ? data?.quotes?.[0]?.code==='000300' && data.days?.length>0 && Array.isArray(data.notices) && Array.isArray(data.warnings)
        : kind==='fund' ? typeof data?.pending==='boolean' && Array.isArray(data.points) && Array.isArray(data.trades)
        : Number.isSafeInteger(data?.total) && Array.isArray(data.positions) && Array.isArray(data.series) && Array.isArray(data.entries) && data.metrics
      if(!payload?.ok || payload.kind!==kind || !valid || controller.signal.aborted) throw new Error('invalid data')
      if(active.current===controller) setState({busy:false,error:false,data})
    } catch {
      if(active.current===controller) setState(old=>({...old,busy:false,error:true}))
    } finally {
      clearTimeout(timeout)
      if(active.current===controller) active.current=null
    }
  },[kind])
  useEffect(()=>{
    if(!enabled) return
    refresh()
    return ()=>{const current=active.current;active.current=null;current?.abort()}
  },[refresh,enabled])
  return {...state,refresh}
}

function Notice({t,feed,kind}) {
  if(!feed.error) return null
  return h('div',{className:'ag-banner ag-line ag-wrap',role:'alert'},
    span('',t(kind+'Error'),' ',feed.data?t('old'):''),
    button('ag-btn',{disabled:feed.busy,onClick:feed.refresh},t('retry')))
}

function Help({t}) {
  return h('details',{className:'ag-guide'},
    h('summary',null,t('guide')),
    div('ag-stack',hint(t('guideText')),
      div('ag-inrow ag-wrap',h('code',null,'/ag'),h('code',null,'/ag 账户'),h('code',null,'/ag 基金'),h('code',null,'/ag 历史 YYYY-MM-DD')),
      h(StartGuide,{t})))
}

function Dashboard({t}) {
  const [tab,setTab]=useState('market'),[code,setCode]=useState('000300')
  const quotes=useFeed('market'), book=useFeed('ledger')
  const market=quotes.data, ledger=book.data, isMarket=tab==='market'
  const isFund=tab==='fund', fund=useFeed('fund',isFund)
  const feed=isFund?fund:isMarket?quotes:book
  const age=compareAsOf(quotes,book)
  const busy=isFund?fund.busy:quotes.busy||book.busy
  const reload=()=>{if(isFund) fund.refresh();else {quotes.refresh();book.refresh()}}
  const onQuote=stock=>{setCode(stock);setTab('market')}
  const tabNames=[['market','chart'],['ledger','wallet'],['fund','fund'],['review','journal']]
  const status=isFund?null:isMarket?(market?t('sourceDate')+' '+market.date:null):ledger?(ledger.date?t('booked')+' '+ledger.date:t('pending')):null
  return h('section',{className:'ag-shell','aria-label':t('title')},
    h('style',null,css),
    div('ag-body',
      h('header',{className:'ag-head ag-line ag-wrap'},
        div('ag-brandblock',
          div('ag-inrow ag-wrap',h('h1',null,t('title')),span('ag-tag ag-brand',t(isFund?'separate':'paper'))),
          div('ag-note',t('readOnly'))),
        div('ag-actions',button('ag-btn ag-refresh',{disabled:busy,onClick:reload,'aria-label':t('refresh')},h(Icon,{name:'refresh',size:16}),t(busy?'refreshing':'refresh')))),
      div('ag-line ag-wrap ag-navline',
        h('nav',{className:'ag-nav','aria-label':t('nav')},tabNames.map(([key,icon])=>
          button('',{key,'aria-pressed':key===tab,onClick:()=>setTab(key)},h(Icon,{name:icon,size:16}),t(key)))),
        h('div',{className:'ag-dates','aria-live':'polite'},
          status&&h('b',null,status),
          feed.data?.asOf&&hint(t(isFund?'fundRead':isMarket?'asOf':'readAt'),' ',feed.data.asOf,isFund?'':' · '+t('beijing')))),
      busy?h('progress',{className:'ag-progress','aria-label':t('loading')}):div('ag-rule'),
      div('ag-stack ag-content',
        h(Notice,{t,feed,kind:isFund?'fund':isMarket?'market':'ledger'}),
        !feed.data && feed.busy && h('div',{className:'ag-loading',role:'status'},t('loading')),
        isMarket && market && h(MarketPage,{t,market,code,pick:setCode}),
        isFund && fund.data && h(FundPage,{t,data:fund.data}),
        !isFund && !isMarket && ledger && div('ag-stack',
          ledger.warning&&div('ag-banner',ledger.warning),
          quotes.error&&h(Notice,{t,feed:quotes,kind:'market'}),
          age==='stale'&&div('ag-banner ag-info',t('stale'),' ',h('code',null,'/ag 结算'),' · ',market.date),
          age==='lagging'&&div('ag-banner',t('lagging')),
          tab==='ledger'?h(PortfolioPage,{t,ledger,market,onQuote,onReview:()=>setTab('review')}):h(JournalPage,{t,ledger}))),
      h('footer',{className:'ag-foot'},h(Help,{t}),hint(t('noBroker')))))
}

const clientPlugin={
  inject:['slots','locale'],
  apply(ctx) {
    ctx.effect(()=>ctx.locale.register(namespace,dictionaries))
    const t=ctx.locale.bind(namespace)
    ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({
      name:'sidebar.panellist',id:panelKey,order:15,label:()=>t('title')
    },Icon))
    ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:panelKey,locale:namespace},Dashboard))
  }
}
