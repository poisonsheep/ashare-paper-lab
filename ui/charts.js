// Components share the one React instance provided by the Harness module loader.
const h = React.createElement
const {useState, useRef, useEffect, useId} = React
const num = n => Number.isFinite(n) ? n.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2}) : '—'
const cash = fen => Number.isFinite(fen) ? num(fen/100) : '—'
const sign = n => Number.isFinite(n) ? (n>0?'+':'')+num(n) : '—'
const pct = n => Number.isFinite(n) ? sign(n)+'%' : '—'
const tone = n => Number.isFinite(n) ? (n>0?'ag-up':n<0?'ag-down':'') : 'ag-muted'
const div = (className,...children) => h('div',{className},...children)
const span = (className,...children) => h('span',{className},...children)
const hint = (...children) => div('ag-note',...children)
const button = (className, props, ...children) => h('button',{type:'button',className,...props},...children)
const cx = (...keys) => keys.filter(Boolean).join(' ')
const dy = n => span(tone(n),pct(n))
const linePath = pts => 'M'+pts.map(([a,b])=>`${a.toFixed(2)},${b.toFixed(2)}`).join(' L')

function Icon({name='chart',size=18,active=false}) {
  const paths = {
    chart:'M5 4v3m0 9v4M3 7h4v9H3zM12 2v3m0 7v6M10 5h4v7h-4zM19 6v4m0 7v5m-2-12h4v7h-4z',
    refresh:'M20.5 10A8.5 8.5 0 1 0 19 17M20.5 4v6h-6',
    link:'M7 17 18 6M8 6h10v10', arrow:'M4 12h15m-6-6 6 6-6 6',
    wallet:'M3 7a2 2 0 0 1 2-2l12-2v4M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM21 11h-5a2 2 0 0 0 0 4h5',
    journal:'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
    fund:'M3 3v18h18M6 15l5-6 4 3 6-8M6 18l5-3 4 2 6-5',
    copy:'M8 8h12v13H8zM4 16V3h11',clock:'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
    sort:'M7 20V4m-4 4 4-4 4 4m6-4v16m-4-4 4 4 4-4'
  }
  return h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:active?2.2:1.7,
    strokeLinejoin:'round',strokeLinecap:'round','aria-hidden':true,focusable:false,style:{flexShrink:0,display:'block'}},h('path',{d:paths[name]}))
}

function Choices({label,items,value,select}) {
  return h('div',{className:'ag-choices',role:'group','aria-label':label},items.map(([id,name])=>
    button('',{key:id,'aria-pressed':value===id,onClick:()=>select(id)},name)))
}

function Spark({bars}) {
  const points=bars.slice(-20).map(b=>({y:b?.close}))
  const bounds=plotBounds(points,false,false)
  if(!bounds) return null
  const lines=segments(points,'y',i=>1+i*66/Math.max(1,points.length-1),n=>2+(bounds.high-n)*22/(bounds.high-bounds.low))
  return h('svg',{viewBox:'0 0 68 26',className:'ag-spark','aria-hidden':true},lines.map((path,i)=>
    h('path',{key:i,d:linePath(path),fill:'none',stroke:'currentColor',strokeWidth:1.45,strokeLinejoin:'round',strokeLinecap:'round'})))
}

// All datasets use integer indices on the same calendar. The HTML axes and the
// keyboard slider remain readable when the SVG shrinks in a narrow column.
function Plot({t,rows,mode,label,other,unit,fundLabel}) {
  const [hover,setHover]=useState(null)
  const id='agfill'+useId().replace(/[^a-zA-Z0-9]/g,'')
  const candles=mode==='candles', relative=mode==='compare'
  const keys=relative?(fundLabel?['ref','fund','y']:['ref','y']):['y']
  const dot=key=>key==='y'?'ag-dot-primary':'ag-dot-'+key
  const bounds=plotBounds(rows,candles,relative)
  const count=rows.length
  if(!bounds || count<2) return div('ag-empty',t('noCurve'))
  const index=Math.min(hover??count-1,count-1), selected=rows[index]
  const W=800,H=230,step=W/count, x=i=>(i+0.5)*step
  const y=n=>H*(bounds.high-n)/(bounds.high-bounds.low)
  const value=n=>relative?pct(n):num(n)
  const grid=Array.from({length:5},(_,i)=>bounds.high-(bounds.high-bounds.low)*i/4)
  const layers=[]
  for(const [i,v] of grid.entries()) layers.push(h('line',{key:'g'+i,x1:0,x2:W,y1:y(v),y2:y(v),className:'ag-gridline',vectorEffect:'non-scaling-stroke'}))
  if(relative) layers.push(h('line',{key:'zero',x1:0,x2:W,y1:y(0),y2:y(0),className:'ag-zero',strokeDasharray:'3 4'}))
  if(candles) {
    const width=Math.max(2,Math.min(24,step*0.62))
    rows.forEach(({bar},i)=>{
      if(!bar) return
      const top=y(Math.max(bar.open,bar.close)),size=Math.max(1.2,Math.abs(y(bar.close)-y(bar.open)))
      layers.push(h('g',{key:'c'+i,className:tone(bar.close-bar.open)},
        h('line',{x1:x(i),y1:y(bar.high),x2:x(i),y2:y(bar.low),stroke:'currentColor',vectorEffect:'non-scaling-stroke',strokeWidth:1.1}),
        h('rect',{x:x(i)-width/2,width,y:top,height:size,fill:'currentColor',rx:0.65})))
    })
  } else {
    layers.push(h('defs',{key:'defs'},h('linearGradient',{id,x1:0,x2:0,y1:0,y2:1},
      h('stop',{offset:0,stopColor:'var(--dsw-alias-brand-primary)',stopOpacity:0.18}),
      h('stop',{offset:1,stopColor:'var(--dsw-alias-brand-primary)',stopOpacity:0.01}))))
    for(const key of keys) {
      const paths=segments(rows,key,x,y)
      paths.forEach((pts,j)=>{
        const d=linePath(pts), main=key==='y'
        if(main && !relative && pts.length>1) layers.push(h('path',{key:'area'+j,d:`${d} L${pts.at(-1)[0]},${H} L${pts[0][0]},${H} Z`,fill:`url(#${id})`}))
        const fund=key==='fund'
        if(pts.length===1) layers.push(h('circle',{key:key+'dot'+j,cx:pts[0][0],cy:pts[0][1],r:2.6,className:dot(key)}))
        else layers.push(h('path',{key:key+j,d,fill:'none',stroke:main?'var(--ag-accent)':fund?'var(--ag-fund)':'var(--ag-sub)',strokeDasharray:main?undefined:fund?'1 4':'5 4',strokeWidth:main||fund?2:1.6,strokeLinejoin:'round',strokeLinecap:'round',vectorEffect:'non-scaling-stroke'}))
      })
    }
  }
  layers.push(h('line',{key:'cursor',x1:x(index),x2:x(index),y1:0,y2:H,className:'ag-cursor',strokeDasharray:'3 3',vectorEffect:'non-scaling-stroke'}))
  for(const key of keys) {
    if(!Number.isFinite(selected[key])) continue
    layers.push(h('circle',{key:key+'marker',cx:x(index),cy:y(selected[key]),r:4.6,stroke:'var(--dsw-alias-bg-layer-1)',strokeWidth:1.6,className:dot(key)}))
  }
  const onPoint=e=>{
    const box=e.currentTarget.getBoundingClientRect()
    if(box.width) setHover(positionAt((e.clientX-box.left)/box.width,count))
  }
  const onKey=e=>{
    const next={ArrowLeft:index-1,ArrowRight:index+1,ArrowUp:index+1,ArrowDown:index-1,Home:0,End:count-1,PageUp:index+5,PageDown:index-5}[e.key]
    if(typeof next==='number') { e.preventDefault();setHover(Math.max(0,Math.min(count-1,next))) }
  }
  const names={y:label,ref:other,fund:fundLabel}, legend=[...keys].reverse()
  const dateText=selected.date+' · '+legend.map(k=>names[k]+' '+value(selected[k])).join(' · ')
  const detail=relative ? legend.map(k=>span('ag-key ag-'+k,names[k],' ',h('b',null,value(selected[k])))) :
    selected.bar ? ['open','high','low','close'].map(k=>h('span',{key:k},t(k),' ',h('b',null,num(selected.bar[k])))) : [t('noQuote')]
  return div('ag-plot',
    div('ag-cross',h('time',null,selected.date),...detail,selected.bar?.corporate && span('ag-warn',t('corporate'))),
    div('ag-chart',h('div',{className:'ag-surface',role:'slider',tabIndex:0,'aria-label':label+' · '+t('inspect'),'aria-valuemin':1,'aria-valuemax':count,'aria-valuenow':index+1,'aria-valuetext':dateText,
      onPointerMove:onPoint,onPointerDown:onPoint,onPointerLeave:e=>{if(e.pointerType==='mouse') setHover(null)},onKeyDown:onKey,onBlur:()=>setHover(null)},
      h('svg',{'aria-hidden':true,viewBox:`0 0 ${W} ${H}`,preserveAspectRatio:'none',width:'100%',height:'100%'},layers)),
    div('ag-labels',...grid.map((n,i)=>h('span',{key:i,style:{top:(i*25)+'%'}},relative?num(n)+'%':num(n)))),
    div('ag-xticks',...dateTicks(count).map(({i,center})=>h('time',{key:i,dateTime:rows[i].date,style:{left:`clamp(19px, ${center*100}%, 100% - 19px)`}},rows[i].date.slice(5))))),
    div('ag-line ag-note',span('',t('unit'),' · ',unit),span('',t('inspect'))))
}
