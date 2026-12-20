/* NTHUMods / 下學期課表，現在先排. Deterministic vector artwork, 32 beats at 128 BPM. */
const W = 1080, H = 1920, DURATION = 15, BEAT = 60/128
// Every cut and accent lands on the score's beat grid.
const CUT1 = 6*BEAT, CUT2 = 14*BEAT, CUT3 = 24*BEAT
const MORPH = 12.7*BEAT, CLASH = 16*BEAT, HINT = 17*BEAT, LIFT = 18*BEAT, DONE = 20*BEAT
// Scene 02: each course lands in the timetable on these beats; the tap that sends it leads by a quarter second.
const LAND = [9, 10, 10.5, 11].map(b => b*BEAT), TAP = LAND.map(t => t-.27)
const LATER = [15, 15.5].map(b => b*BEAT)
const canvas = document.getElementById('film')
const ctx = canvas.getContext('2d', {alpha:false})
const C = {ink:'#15121c', paper:'#f4f0e8', purple:'#9659c3', lilac:'#c5a6ed', lime:'#dafa87', muted:'#a298b0', green:'#286747', amber:'#98601b', sand:'#efcf98', coral:'#ff9478', alert:'#e8492f'}
const TINT = {ds:C.lime, ds_other:C.lime, calc:C.lilac, ca:C.sand, dm:C.purple, psy:C.paper, pe:C.muted, prob_clash:C.coral, prob_fit:C.coral}
const clamp = (v,a=0,b=1) => Math.max(a,Math.min(b,v))
const lerp = (a,b,t) => a+(b-a)*t
const p = (t,start,duration) => clamp((t-start)/duration)
const out = t => 1-Math.pow(1-clamp(t),4)
const io = t => (t=clamp(t))<.5 ? 8*t*t*t*t : 1-Math.pow(-2*t+2,4)/2
const smooth = t => (t=clamp(t))<.5 ? 4*t*t*t : 1-Math.pow(-2*t+2,3)/2
const expo = t => (t=clamp(t))>=1 ? 1 : 1-Math.pow(2,-10*t)
const inCubic = t => Math.pow(clamp(t),3)
const back = (t,c=1.9) => {t=clamp(t);return 1+(c+1)*Math.pow(t-1,3)+c*Math.pow(t-1,2)}
const spring = t => t<=0?0:1-Math.exp(-8*t)*Math.cos(11*t)
// A landing: squash on contact, then ring out.
const squash = (t,at,amount=.24) => t<at?1:1-amount*Math.exp(-(t-at)*14)*Math.cos((t-at)*38)
const hash = n => {const s=Math.sin(n*127.1+311.7)*43758.5453;return s-Math.floor(s)}
const TAU = Math.PI*2
let wordmark, demo
const measuredOverflow = new Set()
window.textOverflow = measuredOverflow

function save(fn){ctx.save();fn();ctx.restore()}
function fade(a){ctx.globalAlpha*=clamp(a)}
function rgb(c){const n=parseInt(c.slice(1,7),16);return [n>>16&255,n>>8&255,n&255]}
function mix(a,b,t){const x=rgb(a),y=rgb(b);return `rgb(${x.map((v,i)=>Math.round(lerp(v,y[i],clamp(t)))).join(',')})`}
function rr(x,y,w,h,r=20,fill=C.paper,stroke){ctx.beginPath();ctx.roundRect(x,y,w,h,Math.max(0,Math.min(r,w/2,h/2)));if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.stroke()}}
function circle(x,y,r,fill){ctx.beginPath();ctx.arc(x,y,Math.max(.01,r),0,TAU);ctx.fillStyle=fill;ctx.fill()}
function line(x,y,xx,yy,color='#ffffff24',width=1){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(xx,yy);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()}
function arc(x,y,r,start,end,color,width=5){ctx.beginPath();ctx.arc(x,y,Math.max(.01,r),start,end);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap='round';ctx.stroke()}
const family = s => [...s].some(ch=>{const c=ch.codePointAt(0);return c>=0x3000&&c<=0x9fff||c>=0xff00&&c<=0xffef})?'NotoTC':'Inter'
function text(s,x,y,size=28,color=C.paper,weight=500,align='left',maxWidth){
  ctx.font=`${weight} ${size}px ${family(s)}`
  ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='alphabetic'
  if(maxWidth&&ctx.measureText(s).width>maxWidth)measuredOverflow.add(s)
  ctx.fillText(s,x,y)
}
// Per-character kinetic type: each glyph rises through a mask with a soft overshoot, and can exit upward.
function kinetic(s,x,y,size,t,delay=0,color=C.paper,weight=850,align='left',exit=Infinity,stagger=.034){
  ctx.font=`${weight} ${size}px ${family(s)}`
  const chars=[...s],widths=chars.map(ch=>ctx.measureText(ch).width),total=widths.reduce((a,b)=>a+b,0)
  if(total>948)measuredOverflow.add(s)
  let cx=align==='center'?x-total/2:align==='right'?x-total:x
  save(()=>{
    ctx.beginPath();ctx.rect(0,y-size*1.14,W,size*1.42);ctx.clip()
    ctx.fillStyle=color;ctx.textAlign='left';ctx.textBaseline='alphabetic'
    chars.forEach((ch,i)=>{
      const q=p(t,delay+i*stagger,.6),gone=inCubic(p(t,exit+i*stagger*.7,.32))
      if(q>0&&gone<1)save(()=>{
        const e=back(q,1.5)
        ctx.translate(cx+widths[i]/2,y-size*.36+(1-e)*size*1.3-gone*size*1.4)
        ctx.rotate((1-expo(q))*.32-gone*.18)
        ctx.fillText(ch,-widths[i]/2,size*.36)
      })
      cx+=widths[i]
    })
  })
}
function brand(x,y,w,color=C.paper){save(()=>{ctx.translate(x,y);ctx.scale(w/168,w/168);ctx.fillStyle=color;ctx.fill(wordmark)})}
function pill(s,x,y,w,color=C.lime,ink=C.ink,size=22){rr(x,y,w,50,25,color);text(s,x+w/2,y+34,size,ink,600,'center',w-24)}
function arrow(x,y,s=45,color=C.ink,angle=-Math.PI/4){save(()=>{ctx.translate(x,y);ctx.rotate(angle);ctx.lineCap='round';line(-s*.45,0,s*.4,0,color,s*.09);line(s*.06,-s*.32,s*.4,0,color,s*.09);line(s*.4,0,s*.06,s*.32,color,s*.09)})}
function check(x,y,s=24,color=C.ink,width=4){ctx.lineCap='round';line(x-s*.45,y,x-s*.1,y+s*.32,color,width);line(x-s*.1,y+s*.32,x+s*.48,y-s*.37,color,width)}
function plus(x,y,s=24,color=C.paper,width=5){ctx.lineCap='round';line(x-s/2,y,x+s/2,y,color,width);line(x,y-s/2,x,y+s/2,color,width)}
function star(x,y,r,t,color=C.lime){save(()=>{ctx.translate(x,y);ctx.rotate(t);for(let i=0;i<4;i++){ctx.rotate(Math.PI/4);rr(-r*.12,-r,r*.24,r*2,r*.1,color)}})}
function base(color){ctx.fillStyle=color;ctx.fillRect(0,0,W,H)}
function grid(dark=true){save(()=>{fade(.13);const col=dark?C.lilac:'#745582';for(let x=72;x<W;x+=156)line(x,220,x,1720,col);for(let y=260;y<1740;y+=156)line(55,y,1025,y,col)})}
function orbit(x,y,t,color=C.lilac){save(()=>{fade(.2);ctx.translate(x,y);ctx.rotate(t*.15);for(let i=0;i<5;i++){ctx.beginPath();ctx.ellipse(0,0,290+i*68,490+i*63,.65,0,TAU);ctx.strokeStyle=color;ctx.lineWidth=1.1;ctx.stroke()}})}
function tap(x,y,t,start,color=C.ink){const q=p(t,start,.6);if(q<=0||q>=1)return;save(()=>{fade(1-q);arc(x,y,15+out(q)*52,0,TAU,color,3);circle(x,y,10*(1-q),color)})}
function brandSymbol(x,y,size,color=C.ink,fill=C.paper){save(()=>{ctx.translate(x,y);ctx.scale(size/81,size/81);ctx.lineWidth=3.7;rr(2,5,61,61,13,fill,color);rr(15,0,5,11,2.5,color);rr(45,0,5,11,2.5,color);rr(11,18,61,61,13,fill,color);rr(21,32,11,33,5.5,color);rr(51,32,11,33,5.5,color);rr(36,39,11,11,5.5,color);rr(24,13,5,11,2.5,color);rr(54,13,5,11,2.5,color)})}
function calendarIcon(x,y,s,color=C.ink){save(()=>{ctx.translate(x,y);ctx.scale(s/32,s/32);ctx.lineWidth=2.4;rr(-13,-11,26,24,5,null,color);line(-13,-3,13,-3,color,2.4);ctx.lineCap='round';line(-6,-15,-6,-8,color,2.6);line(6,-15,6,-8,color,2.6);circle(-5,4,2,color);circle(2,4,2,color)})}
function searchIcon(x,y,s,color=C.ink){ctx.lineCap='round';arc(x-s*.1,y-s*.1,s*.34,0,TAU,color,s*.12);line(x+s*.16,y+s*.16,x+s*.44,y+s*.44,color,s*.13)}
function rollDigit(value,x,y,size,color,mod=10,weight=750){
  ctx.font=`${weight} ${size}px Inter`
  const w=ctx.measureText('0').width,whole=Math.floor(value),frac=value-whole
  save(()=>{
    ctx.beginPath();ctx.rect(x-4,y-size*.92,w+8,size*1.1);ctx.clip()
    ctx.fillStyle=color;ctx.textAlign='center'
    ctx.fillText(String(((whole%mod)+mod)%mod),x+w/2,y-frac*size*1.05)
    if(frac>0)ctx.fillText(String((((whole+1)%mod)+mod)%mod),x+w/2,y+(1-frac)*size*1.05)
  })
  return w
}
// Two-digit odometer. The tens wheel turns with the last tenth of the ones wheel and stays hidden below ten.
function odometer(value,x,y,size,color){
  ctx.font=`750 ${size}px Inter`
  const w=ctx.measureText('0').width,ones=value%10,tens=Math.floor(value/10)+clamp(ones-9)
  save(()=>{fade(tens*3);rollDigit(tens,x,y,size,color)})
  rollDigit(ones,x+w,y,size,color)
  return w*2
}

/* The timetable: a Monday-Friday, period 1-9 grid that is shared by scenes 02 and 03 and morphs between them. */
const COLS = 5, ROWS = 10, PERIODS = '1234n56789', WEEK = '一二三四五'
const course = key => demo.courses[key]
const runCache = {}
function runsOf(key){
  if(runCache[key])return runCache[key]
  const by={},runs=[]
  course(key).cells.forEach(([c,r])=>(by[c]??=[]).push(r))
  for(const c of Object.keys(by).map(Number).sort((a,b)=>a-b)){
    const rows=by[c].sort((a,b)=>a-b)
    let start=rows[0]
    for(let i=1;i<=rows.length;i++)if(rows[i]!==rows[i-1]+1){runs.push({col:c,row:start,len:rows[i-1]-start+1});start=rows[i]}
  }
  return runCache[key]=runs
}
const cardGeom = q => [66,lerp(1166,664,q),948,lerp(420,843,q),lerp(30,32,q)]
const gridGeom = q => ({x:lerp(102,166,q),y:lerp(1262,856,q),w:lerp(876,812,q),h:lerp(290,430,q)})
function cellRect(g,col,row,len=1){const cw=g.w/COLS,ch=g.h/ROWS;return [g.x+col*cw,g.y+row*ch,cw,ch*len]}
function centroid(g,key){const runs=runsOf(key);let x=0,y=0;for(const r of runs){const [rx,ry,rw,rh]=cellRect(g,r.col,r.row,r.len);x+=rx+rw/2;y+=ry+rh/2}return [x/runs.length,y/runs.length]}
function drawGrid(g,q){
  const cw=g.w/COLS,ch=g.h/ROWS,rule=mix('#ded6e2','#332a3e',q),label=mix('#655a6e','#a298b0',q)
  for(let c=0;c<=COLS;c++)line(g.x+c*cw,g.y,g.x+c*cw,g.y+g.h,rule,1.5)
  for(let r=0;r<=ROWS;r++)line(g.x,g.y+r*ch,g.x+g.w,g.y+r*ch,rule,1.5)
  for(let c=0;c<COLS;c++)text(WEEK[c],g.x+(c+.5)*cw,g.y-lerp(10,14,q),lerp(20,24,q),label,600,'center')
  if(q>.4)save(()=>{fade((q-.4)/.6);for(let r=0;r<ROWS;r++)text(PERIODS[r],g.x-26,g.y+(r+.5)*ch+7,19,label,600,'center')})
}
function drawRun(g,run,key,labelAlpha=0,o={}){
  const [x,y,w,h]=cellRect(g,run.col,run.row,run.len),{sx=1,sy=1,dx=0,dy=0,rot=0,alpha=1,lift=0}=o
  save(()=>{
    fade(alpha);ctx.translate(x+w/2+dx,y+h/2+dy);ctx.rotate(rot);ctx.scale(sx,sy)
    if(lift>0){ctx.shadowColor='#05020a80';ctx.shadowBlur=30*lift;ctx.shadowOffsetY=22*lift}
    rr(-w/2+3,-h/2+3,w-6,h-6,Math.min(11,h*.22),TINT[key]);ctx.shadowColor='transparent'
    if(labelAlpha>0)save(()=>{
      fade(labelAlpha);ctx.beginPath();ctx.rect(-w/2+3,-h/2+3,w-6,h-6);ctx.clip()
      text(course(key).label,-w/2+14,-h/2+31,21,key==='dm'?C.paper:C.ink,700)
    })
  })
}
// Blocks already in the timetable at time t. Each pops on its beat and joins the wave when the clash is resolved.
function blocks(t,g,q){
  const labels=p(t,CUT2+.05,.3)
  const wave=run=>1+.1*Math.sin(Math.PI*p(t,DONE+Math.hypot(run.col-2,(run.row-5)*.5)*.05,.36))
  const place=(key,at,labelAlpha)=>runsOf(key).forEach((run,j)=>{
    const start=at+j*.035
    if(t<start)return
    const s=back(p(t,start,.36),2.4)*wave(run)
    drawRun(g,run,key,labelAlpha,{sx:s,sy:s*squash(t,start,.16),alpha:p(t,start,.08)})
  })
  demo.queue.forEach((key,i)=>place(key,LAND[i],labels))
  demo.later.forEach((key,i)=>place(key,LATER[i],p(t,LATER[i]+.08,.25)))
}
// The course that clashes: it drops in, shakes, then travels to the section that fits.
function clash(t,g){
  if(t<CLASH-.2)return
  const from=runsOf(demo.clash.add),to=runsOf(demo.clash.swap),OFF=[13,-11]
  // A dashed target shows where the other section fits before the block gets there.
  const ghost=p(t,HINT,.22)*(1-p(t,DONE-.06,.1))
  if(ghost>0)for(const run of to)save(()=>{
    const [x,y,w,h]=cellRect(g,run.col,run.row,run.len)
    fade(ghost*(.6+.4*Math.sin(t*9)**2));ctx.setLineDash([12,9]);ctx.lineDashOffset=-t*46;ctx.lineWidth=3.5
    rr(x+4,y+4,w-8,h-8,10,null,C.lime)
  })
  const travel=io(p(t,LIFT+.05,DONE-LIFT-.05)),u=t-CLASH
  from.forEach((run,j)=>{
    const [ax,ay]=cellRect(g,run.col,run.row,run.len),[bx,by]=cellRect(g,to[j].col,to[j].row,to[j].len)
    // It lands a little off the course underneath, so both stay readable while they overlap.
    const at=m=>[(bx-ax)*m+OFF[0]*(1-m),(by-ay)*m+OFF[1]*(1-m)-86*Math.sin(Math.PI*m)]
    if(t<CLASH){const q=p(t,CLASH-.2,.2);drawRun(g,run,demo.clash.add,1,{dx:OFF[0],dy:OFF[1]-(1-inCubic(q))*420,alpha:p(t,CLASH-.2,.06),sy:1+.2*(1-q)});return}
    if(t<LIFT+.05){drawRun(g,run,demo.clash.add,1,{sy:squash(t,CLASH,.3),rot:(.05*Math.exp(-u*1.6)+.012)*Math.sin(u*21+j),dx:OFF[0]+5*Math.exp(-u*2)*Math.sin(u*47+j*2),dy:OFF[1],lift:.5});return}
    if(t<DONE){
      for(let k=4;k>=1;k--){const [dx,dy]=at(clamp(travel-k*.07));if(travel-k*.07>0)drawRun(g,run,demo.clash.add,0,{dx,dy,alpha:.16})}
      const [dx,dy]=at(travel),up=Math.sin(Math.PI*travel)
      drawRun(g,run,demo.clash.add,1,{dx,dy,sx:1+.14*up,sy:1+.14*up,rot:-.07*Math.sin(TAU*travel),lift:up});return
    }
    drawRun(g,to[j],demo.clash.swap,1,{sy:squash(t,DONE,.3),sx:2-squash(t,DONE,.12)})
  })
  // Warning hatch over exactly the periods that overlap, pulsing on the eighth notes.
  const hot=p(t,CLASH,.08)*(1-p(t,LIFT+.02,.22))
  if(hot>0)for(const [c,r] of demo.clash.cells)save(()=>{
    const [x,y,w,h]=cellRect(g,c,r),pulse=.5+.5*Math.abs(Math.sin(Math.PI*(t-CLASH)/(BEAT/2)))
    ctx.beginPath();ctx.roundRect(x+3,y+3,w-6,h-6,9);ctx.clip()
    save(()=>{fade(hot*.72);ctx.fillStyle=C.alert;ctx.fillRect(x,y,w,h)})
    save(()=>{fade(hot*(.45+.45*pulse));for(let k=-h;k<w+h;k+=16){const s=k+((t*36)%16);line(x+s,y+h,x+s+h,y,C.paper,6)}})
  })
}
function timetable(t,q){
  const [x,y,w,h,r]=cardGeom(q),g=gridGeom(q)
  rr(x,y,w,h,r,mix(C.paper,C.ink,out(p(q,0,.55))))
  drawGrid(g,q);blocks(t,g,q);clash(t,g)
}

/* 01 — a split-flap semester board turns 115-1 into 115-2, the camera pulls back to the planner, then dives into the grid. */
function flapHalf(ch,w,h,top,color){
  save(()=>{
    ctx.beginPath();top?ctx.rect(-w/2-1,-h/2-1,w+2,h/2+1):ctx.rect(-w/2-1,0,w+2,h/2+1);ctx.clip()
    rr(-w/2,-h/2,w,h,9,'#2b2236');text(ch,0,h*.285,h*.8,color,800,'center')
  })
}
function flapTile(x,y,w,h,from,to,q,color){
  save(()=>{
    ctx.translate(x+w/2,y+h/2)
    flapHalf(to,w,h,true,color);flapHalf(from,w,h,false,color)
    // The falling leaf: the old top half folds to the hinge, then the new bottom half unfolds from it.
    const s=Math.cos(clamp(q)*Math.PI)
    if(q<1)save(()=>{
      ctx.scale(1,Math.max(.002,Math.abs(s)));flapHalf(s>0?from:to,w,h,s>0,color)
      ctx.fillStyle=`rgba(8,4,12,${(1-Math.abs(s))*.55})`;ctx.fillRect(-w/2,s>0?-h/2:0,w,h/2)
    })
    else flapHalf(to,w,h,false,color)
    line(-w/2,0,w/2,0,C.ink,2.5)
  })
}
const PLANNER_BLOCKS = [[0,0,2,'lilac',2],[1,1,1,'lime',2.5],[2,0,1,'paper',3],[3,1,2,'sand',3.5],[4,0,1,'lilac',4],[1,2,2,'paper',4.25],[2,2,1,'lime',4.5],[4,2,2,'sand',4.75],[0,3,1,'lime',5]]
function planner(x,y,size,rotation,t,iris=0){
  save(()=>{
    ctx.translate(x,y);ctx.rotate(rotation);ctx.scale(size/420,size/420)
    rr(-128,-292,26,66,13,C.ink);rr(84,-292,26,66,13,C.ink)
    ctx.shadowColor='#09040c55';ctx.shadowBlur=40;ctx.shadowOffsetY=30
    rr(-202,-245,414,484,62,'#52326a');ctx.shadowColor='transparent'
    rr(-216,-260,414,484,56,C.purple)
    rr(-128,-272,26,30,13,C.ink);rr(84,-272,26,30,13,C.ink)
    // Split-flap window. The last leaf turns on beat 1.
    rr(-186,-212,354,124,18,C.ink)
    const tw=58,th=92,x0=-172,y0=-196,turn=Math.pow(p(t,.05,BEAT-.07),1.7)
    ;[...'115-'].forEach((ch,i)=>flapTile(x0+i*67,y0,tw,th,ch,ch,1,i===3?C.muted:C.paper))
    flapTile(x0+4*67,y0,tw,th,'1','2',turn,C.lime)
    // Week grid: course blocks drop in on the beat and squash as they land.
    rr(-186,-62,354,254,16,C.ink)
    const cw=66,ch=56,gx=-174,gy=-47
    for(let c=1;c<5;c++)line(gx+c*cw,gy,gx+c*cw,gy+4*ch,'#ffffff14',1.5)
    for(let r=1;r<4;r++)line(gx,gy+r*ch,gx+5*cw,gy+r*ch,'#ffffff14',1.5)
    save(()=>{
      ctx.beginPath();ctx.rect(-186,-62,354,254);ctx.clip()
      for(const [c,r,len,color,beat] of PLANNER_BLOCKS){
        const at=beat*BEAT,fall=p(t,at-.17,.17)
        if(fall<=0)continue
        save(()=>{
          const w=cw-8,h=ch*len-8
          ctx.translate(gx+c*cw+cw/2,gy+r*ch+ch*len-4-(1-inCubic(fall))*300)
          ctx.scale(2-squash(t,at,.14),squash(t,at,.3))
          rr(-w/2,-h,w,h,10,C[color]);rr(-w/2+9,-h+11,w*.5,5,2.5,'#15121c35')
        })
      }
    })
    if(iris>0)rr(-9-177*iris,65-127*iris,354*iris,254*iris,16,C.lilac)
    for(let i=0;i<4;i++)rr(-168+i*20,203,10,4,2,'#15121c65')
    circle(148,205,5,C.lime)
  })
}
function intro(t){
  base(C.ink)
  const pull=.07*out(p(t,0,.45))+.93*expo(p(t,BEAT*.82,1.05)),push=inCubic(p(t,2.36,CUT1-2.36))
  const mx=547,my=1138+Math.sin(t*1.5)*12,rot=-.1+Math.sin(t)*.05,k=470/420
  // Focus on the flap for the pull-back and on the grid for the dive. The switch happens while the camera is at rest.
  const [lx,ly]=t<1.9?[125,-150]:[-9,65]
  const px=mx+(lx*Math.cos(rot)-ly*Math.sin(rot))*k,py=my+(lx*Math.sin(rot)+ly*Math.cos(rot))*k
  const zoom=lerp(10.5,1,pull)*lerp(1,11.5,push),toCenter=1-pull+push
  const camera=(depth=1)=>{const z=1+(zoom-1)*depth;ctx.translate(lerp(px,540,toCenter*depth),lerp(py,960,toCenter*depth));ctx.scale(z,z);ctx.translate(-px,-py)}
  save(()=>{camera(.12);grid();orbit(540,1080,t)})
  save(()=>{
    camera()
    planner(mx,my,470,rot,t,io(p(t,2.5,.3)))
    save(()=>{const q=back(p(t,2*BEAT,.5));fade(p(t,2*BEAT,.12));ctx.translate(176,1004);ctx.rotate(-.035-(1-q)*.3);ctx.scale(q,q);rr(-112,-46,224,93,24,C.lime);circle(-74,0,9,C.green);text('下學期',-48,14,39,C.ink,750)})
    save(()=>{
      const q=back(p(t,2.5*BEAT,.5));fade(p(t,2.5*BEAT,.12));ctx.translate(874,1340);ctx.rotate(.08+(1-q)*.3);ctx.scale(q,q)
      rr(-150,-53,300,106,25,C.paper);calendarIcon(-108,0,38);text(demo.periods[0].label,-74,-3,27,C.ink,700);text(demo.periods[0].date+' 開始',-74,31,22,C.purple,650)
    })
  })
  const leave=2.24
  save(()=>{fade(p(t,.5,.25)*(1-p(t,leave,.25)));pill(demo.semesterLabel+' 預排開跑',66,260,306,C.lilac)})
  kinetic('下學期課表，',60,510,146,t,BEAT-.05,C.paper,850,'left',leave)
  kinetic('現在先排。',60,690,157,t,BEAT+.17,C.lilac,850,'left',leave+.06)
  save(()=>{fade(out(p(t,3*BEAT,.5))*(1-p(t,leave,.22)));ctx.translate(0,26*(1-out(p(t,3*BEAT,.5))));text(demo.semesterLabel+' 課程已上線',66,1545,39,C.paper,650);text('選課之前，先排一版。',66,1604,34,C.muted,500);arrow(948,1570,77,C.lime)})
}

/* 02 — search a course, tap once, and it flies into the timetable. Three more follow in double time. */
const LIST = () => [...demo.searchResults,...demo.queue.slice(1),...demo.later]
const STOPS = [0,2,3,4]
const reel = t => 2*back(p(t,TAP[1]-.24,.2),1.2)+back(p(t,TAP[2]-.2,.18),1.2)+back(p(t,TAP[3]-.2,.18),1.2)
function resultRow(key,y,t,stop){
  const c=course(key),added=stop>=0&&t>=TAP[stop]+.03
  text(c.name,102,y+66,38,C.ink,750,'left',560)
  text(c.teacher+' · '+c.venue,102,y+113,26,'#655a6e',500)
  text(demo.labels.credit_count.replace('{count}',c.credits),866,y+64,26,C.ink,650,'right')
  text(c.times,866,y+111,24,C.purple,700,'right')
  const bump=stop>=0?1+.28*Math.sin(Math.PI*p(t,TAP[stop],.3)):1
  save(()=>{ctx.translate(938,y+84);ctx.scale(bump,bump);circle(0,0,38,added?C.lime:C.purple);added?check(0,0,26,C.ink,5):plus(0,0,28,C.paper)})
  if(stop>=0)tap(938,y+84,t,TAP[stop]-.04)
  line(102,y+163,978,y+163,'#15121c18',2)
}
function search(t){
  const u=t-CUT1,morph=smooth(p(t,MORPH,CUT2-MORPH)),gone=out(p(t,MORPH,.3))
  base(mix(C.lilac,C.paper,morph));grid(false)
  kinetic('搜尋課程，',65,417,146,u,.05,C.ink,850,'left',MORPH-CUT1-.05)
  kinetic('一鍵加入。',65,585,146,u,.17,C.ink,850,'left',MORPH-CUT1+.03)
  save(()=>{fade(p(u,.3,.2)*(1-gone));star(929,479,43*back(p(u,.3,.5)),u*.9,C.ink)})
  const list=LIST(),pos=reel(t),bar=out(p(u,.1,.55)),speed=Math.abs(pos-reel(t-1/60))
  save(()=>{
    fade(bar*(1-gone));ctx.translate(0,80*(1-bar)+gone*40)
    rr(66,671,948,108,27,C.paper)
    searchIcon(110,725,40,C.ink)
    // The query is typed once, then the field rolls with the result list like a slot reel.
    const typed=clamp(Math.floor((u-.26)/.11)+1,0,[...demo.searchQuery].length)
    save(()=>{
      ctx.beginPath();ctx.rect(148,683,560,84);ctx.clip()
      for(let i=Math.max(0,Math.floor(pos)-1);i<=Math.min(list.length-1,Math.ceil(pos)+1);i++){
        const name=i===0&&u<.9?[...demo.searchQuery].slice(0,typed).join(''):course(list[i]).name
        for(let ghost=speed>.04?2:0;ghost>=0;ghost--)save(()=>{fade(ghost?.2:1);text(name,152,738+(i-pos)*84+ghost*speed*34,36,C.ink,700)})
      }
    })
    if(u<1.1&&u>.2&&Math.floor(u*4.2)%2===0){ctx.font='700 36px NotoTC';rr(156+ctx.measureText([...demo.searchQuery].slice(0,typed).join('')).width,703,4,44,2,C.purple)}
    rr(744,691,236,68,34,C.purple);text(demo.semesterLabel+' '+demo.labels.semester_suffix,862,737,28,C.paper,600,'center')
    for(let i=0;i<typed;i++)tap(110,725,u,.26+i*.11-.3,C.purple)
    // Results: the list advances one course per tap.
    const enter=out(p(u,.72,.5))
    save(()=>{
      fade(enter);ctx.translate(0,70*(1-enter))
      ctx.shadowColor='#3b1e4d28';ctx.shadowBlur=35;ctx.shadowOffsetY=20
      rr(66,806,948,326,30,C.paper);ctx.shadowColor='transparent'
      ctx.beginPath();ctx.roundRect(66,806,948,326,30);ctx.clip()
      for(let i=Math.max(0,Math.floor(pos)-1);i<=Math.min(list.length-1,Math.ceil(pos)+2);i++)save(()=>{
        const y=806+(i-pos)*163,row=out(p(u,.8+Math.min(i,1)*.09,.4))
        fade(lerp(1,.34,clamp(i-pos))*row);ctx.translate(0,30*(1-row))
        resultRow(list[i],y,t,STOPS.indexOf(i))
      })
    })
  })
  // The timetable card. From MORPH it grows into the next scene's card.
  const card=out(p(u,.95,.5)),g=gridGeom(morph)
  save(()=>{
    fade(card);ctx.translate(0,70*(1-card))
    save(()=>{fade(1-morph);ctx.shadowColor='#3b1e4d28';ctx.shadowBlur=35;ctx.shadowOffsetY=20;rr(...cardGeom(morph))})
    timetable(t,morph)
    save(()=>{
      fade(1-gone)
      text('我的 '+demo.semesterLabel+' 課表',102,1222,30,C.ink,700)
      const credits=demo.queue.reduce((sum,key,i)=>sum+course(key).credits*smooth(p(t,LAND[i],.22)),0)
      const count=LAND.filter(at=>t>=at).length
      text('學分',978,1222,26,C.ink,600,'right')
      odometer(credits,862,1224,40,C.purple)
      text(`已選 ${count} 門`,836,1222,24,'#655a6e',500,'right')
    })
    // Each added course leaves the + button as a comet and lands on its cells.
    demo.queue.forEach((key,i)=>{
      const f=p(t,TAP[i],LAND[i]-TAP[i])
      const [bx,by]=centroid(g,key)
      if(f>0&&f<1)for(let ghost=5;ghost>=0;ghost--){
        const e=smooth(clamp(f-ghost*.06)),a=(1-e)*(1-e),b=2*e*(1-e),c=e*e
        if(f-ghost*.06<=0)continue
        save(()=>{fade(ghost?.5*(1-ghost/6):1);circle(a*938+b*1010+c*bx,a*890+b*(890+by)/2+c*by,lerp(34,17,e)*(1-ghost*.08),TINT[key])})
      }
      const ring=p(t,LAND[i],.42)
      if(ring>0&&ring<1)save(()=>{fade(1-ring);arc(bx,by,14+out(ring)*52,0,TAU,C.purple,5*(1-ring)+1)})
    })
  })
  save(()=>{fade(p(u,2.2,.4)*(1-gone));text('加進課表，學分自動加總。',66,1650,32,C.ink,550);text(demo.semesterLabel+' 真實課程 · 課表為示意',66,1703,21,'#46344f',500)})
}

/* 03 — a course clashes, the timetable says so at once, and the other section drops into place on beat 20. */
function burst(t,x,y){
  const q=t-DONE
  if(q<=0||q>1.3)return
  for(let i=0;i<30;i++)save(()=>{
    const a=i/30*TAU+hash(i)*.4,speed=420+hash(i+3)*680,d=speed*(1-Math.exp(-3.2*q))/3.2
    fade(1-p(q,.35,.8))
    ctx.translate(x+Math.cos(a)*d,y+Math.sin(a)*d+300*q*q);ctx.rotate(a+q*6*(hash(i+5)-.5))
    const s=8+hash(i+7)*12,color=[C.lime,C.paper,C.lilac,C.sand,C.coral][i%5]
    if(i%3)rr(-s/2,-s*.3,s,s*.6,s*.3,color);else star(0,0,s*.7,q*4,color)
  })
  save(()=>{fade(1-p(q,0,.5));arc(x,y,40+out(p(q,0,.5))*380,0,TAU,C.lime,6*(1-p(q,0,.5))+1)})
}
// A label that flips over on its horizontal axis to show its next state.
function flip(states,flips,t,draw){
  let index=0,sy=1
  flips.forEach(([at,len],i)=>{const f=p(t,at,len);if(f>0){index=f>=.5?i+1:i;sy=Math.abs(Math.cos(f*Math.PI))}})
  draw(states[index],Math.max(.02,sy))
}
function planned(t){
  const u=t-CUT2,done=t>=DONE,swap=course(demo.clash.swap),add=course(demo.clash.add),other=course(demo.clash.with)
  base(C.paper);grid(false)
  kinetic('會不會衝堂，',65,421,135,u,.06,C.ink)
  kinetic('一排就知道。',65,587,144,u,.18,C.purple)
  const hit=done?Math.sin(p(t,DONE,.3)*Math.PI)*.014:0,shake=t>=CLASH?16*Math.exp(-(t-CLASH)*7)*Math.sin((t-CLASH)*56):0
  save(()=>{
    ctx.translate(540+shake,1085);ctx.scale(1+hit,1+hit);ctx.translate(-540,-1085)
    save(()=>{fade(p(u,0,.4));ctx.shadowColor='#3b1e4d30';ctx.shadowBlur=45;ctx.shadowOffsetY=24;rr(66,664,948,843,32,C.ink)})
    timetable(t,1)
    const show=(delay,fn)=>{const q=out(p(u,delay,.45));if(q>0)save(()=>{fade(q);ctx.translate(0,26*(1-q));fn()})}
    show(.06,()=>{
      calendarIcon(118,725,40,C.lilac);text(demo.semesterLabel+' '+demo.labels.semester_suffix+' · 我的課表',151,737,32,C.paper,650)
      flip([['排課中',C.lilac],[demo.labels.conflict,C.coral],['沒有衝堂',C.lime]],[[CLASH,.26],[DONE,.3]],t,([label,color],sy)=>
        save(()=>{ctx.translate(898,723);ctx.scale(1,sy);ctx.translate(-898,-723);pill(label,817,698,163,color,C.ink,24)}))
      line(102,778,978,778,'#ffffff24',2)
    })
    show(.14,()=>{
      const credits=13+3*smooth(p(t,LATER[0],.25))+3*smooth(p(t,CLASH,.25))
      const w=odometer(credits,103,1436,108,done?C.lime:C.paper)
      text('學分',103+w+14,1436,34,done?C.lime:C.paper,650)
      text(`${4+LATER.filter(at=>t>=at).length+(t>=CLASH?1:0)} 門課`,109,1482,26,C.muted,500)
    })
    show(.2,()=>{
      const clashLine=add.label+' '+demo.labels.conflict_with.replace('{courses}',other.label)
      flip([['#ffffff16',C.paper,'加課就對時段','有衝堂會立刻標出來',C.muted],[C.coral,C.ink,clashLine,'',C.ink],[C.lime,C.ink,'沒有衝堂，排好了',add.label+' · '+swap.teacher+' · '+swap.times,C.ink]],[[CLASH,.26],[DONE,.3]],t,([fill,ink,first,second,sub],sy)=>
        save(()=>{
          ctx.translate(704,1401);ctx.scale(1,sy);ctx.translate(-704,-1401)
          rr(430,1326,548,150,24,fill);text(first,460,1390,30,ink,750,'left',496)
          if(second)text(second,460,1440,24,sub,550,'left',496)
          else{
            // The clash note turns into the fix: the other section, and where it meets.
            const next=p(t,HINT,.25)
            save(()=>{fade(1-next);text(add.teacher+' · '+add.times,460,1440,24,C.ink,550)})
            save(()=>{fade(next);ctx.translate(0,12*(1-next));text('改排 '+swap.teacher+'班 · '+swap.times,460,1440,24,C.ink,700);arrow(946+4*Math.sin(t*9),1432,26,C.ink,0)})
          }
        }))
    })
    burst(t,540,1085)
  })
  // Loose dots on the rule settle into the selection dates once the timetable is clear.
  const xs=[.1,.38,.64,.9].map(f=>66+948*f)
  save(()=>{
    fade(p(u,.3,.4));line(66,1578,1014,1578,'#15121c22',2)
    demo.periods.forEach((period,i)=>{
      const drift=66+((Math.min(t,DONE)-CUT2)*.28+i/4)%1*948,settle=back(p(t,DONE+.04+i*.06,.42),1.6),x=lerp(drift,xs[i],settle)
      const label=out(p(t,DONE+.2+i*BEAT/4,.35))
      if(i===0&&label>0){const beat=((t-DONE)%BEAT)/BEAT;save(()=>{fade((1-beat)*label);arc(x,1578,11+beat*20,0,TAU,C.purple,2.5)})}
      circle(x,1578,lerp(5,i===0?11:8,settle),C.purple)
      if(i===0&&settle>.5)circle(x,1578,5,C.lime)
      if(label>0)save(()=>{fade(label);ctx.translate(0,14*(1-label));text(period.label,x,1553,23,C.ink,650,'center');text(period.date,x,1622,28,C.purple,750,'center')})
    })
  })
  save(()=>{fade(out(p(u,.7,.5)));text('衝堂先知道，選課日期一起看。',66,1690,36,C.ink,650);text('示意課表 · 課程與日期取自 '+demo.semesterLabel+' 公開資料',66,1736,21,'#655a6e',500)})
  // The status pill opens into the closing frame.
  const iris=io(p(t,CUT3-.44,.44))
  if(iris>0)circle(898,723,2300*iris,C.purple)
}

/* 04 — course blocks orbit in and lock into the NTHUMods mark. */
function outro(t){
  const u=t-CUT3
  base(C.purple);orbit(540,850,u,C.paper)
  // A slow push keeps the lockup alive while it holds for reading.
  const push=1+.045*smooth(p(u,.9,2.85))
  ctx.translate(540,1000);ctx.scale(push,push);ctx.translate(-540,-1000)
  save(()=>{fade(p(u,.05,.3));text('為清華生活而打造',540,361,24,C.paper,500,'center')})
  kinetic('課先排好。',540,534,92,u,.1,C.paper,800,'center')
  kinetic('選課不慌。',540,649,92,u,.24,C.lime,800,'center')
  const gather=out(p(u,0,.95)),tints=[C.lilac,C.paper,C.lime,C.sand,C.coral,C.paper]
  for(let i=0;i<6;i++)save(()=>{
    fade(1-out(p(u,.6,.5)));const a=i*TAU/6+u*.9,r=lerp(950,90,gather)
    ctx.translate(540+Math.cos(a)*r,931+Math.sin(a)*r);ctx.rotate(-a)
    const size=lerp(165,35,gather);rr(-size/2,-size*.36,size,size*.72,size*.16,tints[i])
    rr(-size*.36,-size*.2,size*.44,size*.09,size*.04,'#15121c70');rr(-size*.36,0,size*.28,size*.07,size*.03,'#15121c40')
  })
  const land=p(u,BEAT,.6)
  if(land>0&&land<1)save(()=>{fade(1-land);arc(540,929,170+out(land)*330,0,TAU,C.lime,8*(1-land)+1)})
  save(()=>{
    const q=spring(p(u,.2,1.05));ctx.translate(540,929);ctx.rotate(lerp(-.3,0,out(p(u,.2,1))));ctx.scale(q,q)
    ctx.shadowColor='#31134550';ctx.shadowBlur=45;ctx.shadowOffsetY=26;rr(-160,-160,320,320,70,C.paper);ctx.shadowColor='transparent'
    brandSymbol(-103,-106,218)
  })
  for(const [x,y,r,d] of [[748,742,30,BEAT+.03],[318,1100,20,BEAT+.11],[770,1080,14,BEAT+.17]]){const q=back(p(u,d,.45),2);if(q>0)save(()=>{fade(1-p(u,d+.9,.5)*.6);star(x,y,r*q*(1+.12*Math.sin(u*7+x)),u*1.4,C.lime)})}
  save(()=>{const q=out(p(u,.75,.7));fade(q);ctx.translate(0,38*(1-q));brand(105,1186,870,C.paper)})
  // Lime light sweep across the wordmark on beat 28.
  const sweep=io(p(u,4*BEAT,.7))
  if(sweep>0&&sweep<1)save(()=>{
    ctx.translate(105,1186);ctx.scale(870/168,870/168);ctx.clip(wordmark)
    const x=lerp(-40,210,sweep),g=ctx.createLinearGradient(x-22,0,x+22,0)
    g.addColorStop(0,'#dafa8700');g.addColorStop(.5,C.lime);g.addColorStop(1,'#dafa8700')
    ctx.fillStyle=g;ctx.fillRect(x-22,-40,44,120)
  })
  save(()=>{
    const q=out(p(u,1,.55));fade(q);ctx.translate(0,24*(1-q))
    text(demo.semesterLabel+' 課程已上線・現在就能預排',540,1404,34,C.paper,550,'center')
    rr(166,1480,748,98,49,C.ink)
    text('nthumods.com/zh/courses',508,1543,33,C.paper,550,'center',626)
    const nudge=Math.sin(((u%(2*BEAT))/(2*BEAT))*Math.PI)**4*8
    arrow(863+nudge,1529-nudge,35,C.lime)
    save(()=>{fade(.72);text('正式選課仍在校務資訊系統進行',540,1636,22,C.paper,500,'center')})
  })
}

/* Shared chrome: the HUD crossfades color and chapter label across every cut. */
function hud(t){
  const dark=io(p(t,CUT1-.25,.4))*(1-io(p(t,CUT3-.3,.4)))
  const col=mix(C.paper,C.ink,dark),rule=dark>.5?'#15121c30':'#ffffff30'
  const chapters=[['01','下學期，先排好'],['02','搜尋課程，加入課表'],['03','衝堂與選課日期，一起掌握'],['04','讓日常，與你同步']]
  const index=t<CUT1?0:t<CUT2?1:t<CUT3?2:3
  const near=Math.min(...[CUT1,CUT2,CUT3].map(c=>Math.abs(t-c)))
  save(()=>{
    fade(.88);brand(66,79,212,col);text('校園生活，與你同步',1014,108,19,col,500,'right');line(66,144,1014,144,rule)
    save(()=>{fade(clamp(near/.16));text(chapters[index].join(' / '),66,1790,20,col,550)})
    text('清華大學 · 臺灣',1014,1790,18,col,500,'right');line(66,1830,1014,1830,dark>.5?'#15121c25':'#ffffff25',2);line(66,1830,66+948*t/DURATION,1830,col,3)
  })
}
function draw(t){
  t=clamp(t,0,DURATION-1/6000)
  ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.shadowBlur=0;ctx.shadowOffsetY=0;ctx.lineWidth=1;ctx.lineCap='butt';ctx.lineJoin='miter';ctx.setLineDash([])
  save(()=>{
    if(t<CUT1)intro(t)
    else if(t<CUT2)search(t)
    else if(t<CUT3)planned(t)
    else outro(t)
  })
  hud(t)
  save(()=>{fade(.035);for(let i=0;i<160;i++)circle((i*719)%W,(i*1279)%H,.7,i%2?'#fff':'#000')})
}
window.renderFrame=draw
window.ready=(async()=>{
  await Promise.all([document.fonts.load('850 150px NotoTC','下學期課表'),document.fonts.load('500 30px NotoTC','選課'),document.fonts.load('750 170px Inter')])
  const assets=await Promise.all(['wordmark','demo'].map(async name=>(await fetch(`assets/${name}.json`)).json()))
  wordmark=new Path2D(assets[0]);demo=assets[1]
  draw(2.0);window.motionReady=true
})()
let playing=false,audio,tickId
const button=document.getElementById('play')
button.addEventListener('click',async()=>{
  await window.ready
  if(playing){playing=false;audio.pause();cancelAnimationFrame(tickId);button.textContent='重新播放';return}
  audio ||= new Audio('soundtrack.wav')
  audio.currentTime=0
  try{await audio.play()}catch{button.textContent='音訊載入失敗，點此重試';return}
  playing=true;button.textContent='暫停'
  const tick=()=>{
    if(!playing)return
    draw(audio.currentTime)
    if(audio.ended||audio.currentTime>=DURATION-.005){playing=false;button.textContent='重新播放';draw(DURATION-.01)}
    else tickId=requestAnimationFrame(tick)
  }
  tickId=requestAnimationFrame(tick)
})
