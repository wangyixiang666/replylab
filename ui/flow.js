/* Draw actual schedule frames. Vertical bars show how long a task stays
   blocked, horizontal arrows are deliveries and settlements. */
(function () {
  const palette = {
    ready:'#b8c8d8', done:'#87ebca', receive:'#cdb8fe', send:'#84dbef',
    reply:'#97baf5', pulse:'#ffd085', fault:'#ff9485', ink:'#0e202b'
  };
  const esc = x => String(x).replace(/[&<>"']/g, s => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[s]);
  const clip = (s,n) => s.length > n ? s.slice(0,n - 1) + '…' : s;
  const el = (tag, attrs, inner = '') => '<'+tag+' '+Object.entries(attrs).map(([k,v])=>k+'="'+esc(v)+'"').join(' ')+'>'+inner+'</'+tag+'>';
  const txt = (x,y,s,fill,size = 13,weight = 500,anchor='middle') =>
    el('text',{x,y,fill,'font-size':size,'text-anchor':anchor,'font-weight':weight},esc(s));
  const line = (x1,y1,x2,y2,stroke,width=1,more={}) => el('line',{x1,y1,x2,y2,stroke,'stroke-width':width,...more});
  const circle = (cx,cy,r,fill,stroke='none',sw=0) => el('circle',{cx,cy,r,stroke,'stroke-width':sw,fill});
  const rect = (x,y,width,height,rx,fill,stroke='none') => el('rect',{x,y,width,height,rx,fill,stroke});
  const path = (d,stroke,sw=2,fill='none') => el('path',{d,fill,stroke,'stroke-width':sw,'stroke-linecap':'round','stroke-linejoin':'round'});
  function draw({ p, trace, at, outcome, host }) {
    const actors = p.tasks.length, count = trace.length - 1;
    const compact = host.clientWidth < 530;
    const minWidth = compact ? 64 : 116;
    const w = Math.max(actors * minWidth + 36, host.clientWidth);
    const header = compact ? 116 : host.clientHeight>396 ? 153 : host.clientHeight>347 ? 133 : 111;
    const h = Math.max(246, host.clientHeight, header+15 + Math.max(1, count)*31);
    const gap = (w - 36) / actors;
    const x = a => 28 + gap * (a + .5);
    const pitch = (h-header-15) / Math.max(1, count);
    const y = n => header + (n-.5)*pitch;
    const frame = trace[at];
    const fault = outcome?.id && outcome.id !== 'ok' ? outcome : null;
    const stop = !!fault && at === count;
    const focus = stop ? (fault.client ?? fault.actor) : -1;
    const font = compact ? 11 : 13.5;
    const base = palette.ink;
    let art = '', tracks = '', events = '', labels = '', overlay = '';
    for (let a = 0; a < actors; a++) {
      const state = frame.state.t[a], mode = state.mode;
      const color = a === focus ? palette.fault : palette[mode];
      const selected = frame.event?.actor === a || a === focus;
      const actor = p.tasks[a].name;
      const name = clip(actor,Math.floor((gap - 10)/(compact?7.2:8.75)));
      const cx = x(a);
      const kind = artwork(actor,p.tasks[a]);
      const size = Math.min((header-50)*1.3,gap*.91);
      const ground=header-51;
      const halo=el('radialGradient',{id:'halo'+a},el('stop',{offset:0,'stop-color':color,'stop-opacity':selected?.31:.13})+
        el('stop',{offset:1,'stop-color':color,'stop-opacity':0}));
      art += el('defs',{},halo)+el('ellipse',{cx,cy:ground*.56,rx:size*.75,ry:size*.54,fill:'url(#halo'+a+')'});
      labels+=el('image',{href:kind,x:cx-size/2,y:(ground-size*.777)/2+3,width:size,height:size*.777,class:'module'});
      art += line(cx,header-2,cx,h-15,'#7490a4',1,{'stroke-dasharray':'2 6',opacity:.77});
      labels += txt(cx,header-33,name,selected?'#fff':'#e5f0f7',compact?12.5:15,600);
      const status = mode.toUpperCase();
      const box = Math.min(gap-3,status.length*6.7 + 23);
      labels += rect(cx-box/2,header-26,box,20,8,color+'19') + txt(cx,header-12,status,color,11,600);
      if (a === focus) labels += circle(cx-name.length*(compact?3.9:4.48)-7,header-38,3.6,color);
      overlay += el('g',{class:'threadHead','data-actor':a,tabindex:0,role:'button','aria-label':'Inspect '+actor},
        el('title',{},esc('Inspect '+actor+' · '+status))+
        el('rect',{x:cx-gap*.48,y:3,width:gap*.96,height:header-5,rx:12,fill:'transparent'}));
      for (let n = 1; n <= count; n++) {
        const after = trace[n].state.t[a].mode;
        const blocked = ['send','reply','receive'].includes(after);
        if (!blocked) continue;
        const c = a === focus && after === 'reply' && fault?.id === 'RL01' ? palette.fault : palette[after];
        const from = y(n), to = n === count ? h-14 : y(n+1);
        if (n<=at) tracks += line(cx,from,cx,to,c,10,{opacity:.085});
        tracks += line(cx,from,cx,to,c,n<=at?3:2,{opacity:n<=at?.96:.12});
      }
    }
    if (at > 0) art += rect(7,y(at)-Math.min(22,pitch*.45),w-14,Math.min(44,pitch*.9),9,stop?'#ff988615':'#a0deff0d');
    if (!count) labels += txt(w/2,h*.60,'No kernel calls','#b3c4c0',15);
    for (let n = 1; n <= count; n++) {
      const e = trace[n].event;
      const row = y(n);
      const isSettle = e.op === 'reply' || e.op === 'error';
      const d = e.delivery;
      const isPulse = e.op === 'pulse' || d?.token === 0;
      const c = isPulse ? palette.pulse : isSettle ? (e.op === 'error' ? palette.pulse : palette.done) : palette.send;
      const actor = e.actor;
      let piece = txt(17,row+4,String(n).padStart(2,'0'), n === at ? '#ffffff' : '#8ea6b8',11);
      const from = d?.sender ?? actor, dest = d?.receiver ?? e.client;
      const x1 = x(from);
      let caption = e.api;
      if (d) caption = isPulse ? 'pulse · 0' : 'receive';
      if (isSettle && e.op === 'error') caption = e.error;
      if (dest !== undefined && dest !== from) {
        const x2 = x(dest), dir = Math.sign(x2 - x1);
        const a = x1 + dir*8, b = x2 - dir*10;
        if (isPulse && Math.abs(a-b)>92) {
          const baseX = a + dir*12;
          piece += path('M '+a+' '+row+' H '+baseX+' l '+(dir*5)+' -7 '+(dir*6)+' 14 '+(dir*5)+' -7 H '+b,c,1.7);
        } else {
          piece += line(a,row,b,row,c,1.65,isSettle?{'stroke-dasharray':'5 4'}:{});
        }
        piece += path('M '+(b-dir*6)+' '+(row-5)+' L '+b+' '+row+' L '+(b-dir*6)+' '+(row+5),c,1.7);
        const center = (a+b)/2;
        let size = Math.min(font,(Math.abs(b-a) - 19)/(.62*caption.length));
        if (size<10) { caption = isPulse?'0':isSettle?(e.op==='error'?'error':'reply'):'recv'; size = 11; }
        const width = size*.61*caption.length+14;
        if (n===at) piece+=el('g',{class:'travel',style:'--distance:'+(b-a)+'px'},
          circle(a,row,11,c+'39')+circle(a,row,4.8,c));
        piece += rect(center-width/2,row-11,width,22,7,base);
        piece += txt(center,row+4,caption,c,size,550);
        piece += circle(x2,row,5.5,base,c,2.4);
      } else {
        const cx = x(actor);
        const left = cx > w*.62;
        if (gap < 120) caption = e.op;
        const len = caption.length*font*.61+16;
        const lx = left ? cx-13-len : cx+13;
        piece += rect(lx,row-12,len,24,6,base);
        piece += txt(lx+len/2,row+4,caption,e.op==='receive'?palette.receive:c,font,500);
      }
      if (isPulse) piece += path('M '+x1+' '+(row-6)+' l 6 6 -6 6 -6 -6 z',c,1.4,base);
      else piece += circle(x1,row,5.1,e.op==='receive'&&!d?palette.receive:c,base,1.6);
      if (at === n && !stop) piece += el('g',{class:'arrive'},circle(x(actor),row,11,'none',c,1.5));
      if (stop && n === count) {
        const fx = x(focus);
        piece += el('g',{class:'arrive faultMark'},circle(fx,row,18,'#ff86771d') + circle(fx,row,9.7,palette.fault) +
          path('M '+(fx-3.2)+' '+(row-3.2)+' l 6.4 6.4 m -6.4 0 l 6.4 -6.4',base,2.1));
      }
      events += el('g',{opacity:n<=at?1:.22},piece);
      overlay += el('g',{class:'step','data-n':n},el('title',{},esc('Step '+n+' · '+p.tasks[actor].name+' · '+e.api+' · L'+e.line))+
        rectHit(row, n));
    }
    function rectHit(row, n) {
      return el('rect',{class:'zone',x:0,y:row-pitch/2,width:w,height:pitch,fill:'transparent','data-n':n});
    }
    host.innerHTML = el('svg',{width:w,height:h,viewBox:'0 0 '+w+' '+h,role:'img','aria-label':actors+' tasks, '+count+' kernel calls. Step '+at+'.'},art+tracks+events+labels+overlay);
    if (h > host.clientHeight+2 && at) {
      const dest = y(at);
      if (dest > host.scrollTop+host.clientHeight-15 || dest < host.scrollTop+35) host.scrollTop = dest-host.clientHeight*.7;
    } else host.scrollTop = 0;
  }
  function artwork(actor,task) {
    if (/^camera$/i.test(actor)) return RSArtwork.camera;
    if (/^lidar$/i.test(actor)) return RSArtwork.lidar;
    if (task.code.some(c=>c.op==='pulse') && !task.code.some(c=>c.op==='receive')) return RSArtwork.timer;
    return RSArtwork.chip;
  }
  window.RSFlow = { draw, esc, artwork };
})();
