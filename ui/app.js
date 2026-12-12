(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const C = ReplyLab, R = RSRepair, samples = RSSamples, esc = RSFlow.esc;
  const paths = {
    moon:'M20.7 14.6A9 9 0 0 1 9.4 3.3a9 9 0 1 0 11.3 11.3Z',
    sun:'M16.4 12a4.4 4.4 0 1 1-8.8 0 4.4 4.4 0 1 1 8.8 0M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5',
    folder:'M3 7V5a1 1 0 0 1 1-1h5l3 3h8a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7zm1 3h16',
    down:'M12 3v12m-5-5 5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4',
    chevron:'m6 9 6 6 6-6', code:'m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
    wave:'M2 12h4l3-8 5 16 3-11 2 3h3',swap:'M4 7h16l-4-4m4 14H4l4 4', prev:'m15 6-6 6 6 6M5 6v12',next:'m9 6 6 6-6 6M19 6v12',
    arrow:'M4 12h16m-6-6 6 6-6 6',edit:'m14 5 5 5M4 20l5-1L21 7l-4-4L5 15Z',
    play:'M7 4v16l13-8Z',pause:'M7 5h3v14H7zM15 5h3v14h-3z',check:'m4 12 5 5L20 6',
    dot:'M4 12h16', undo:'M3 10h10a7 7 0 0 1 7 7v2M9 4l-6 6 6 6',
    alert:'M12 8v5m0 3h.01M12 2l10 19H2Z',clock:'M12 7v6l4 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
    terminal:'M4 5l7 7-7 7m9 0h7',layers:'m12 3 10 5-10 5L2 8zm-10 9 10 5 10-5m-20 4 10 5 10-5'
  };
  function icon(k,n=18) {
    return '<svg aria-hidden="true" width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="'+(['play','pause'].includes(k)?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[k]+'"/></svg>';
  }
  document.querySelectorAll('i[data-i]').forEach(el=>{el.outerHTML=icon(el.dataset.i)});
  function applyTheme(dark) {
    const button=$('theme');
    document.documentElement.dataset.theme=dark?'dark':'light';
    document.querySelector('meta[name="theme-color"]').content=dark?'#0c1621':'#ffffff';
    button.innerHTML=icon(dark?'sun':'moon',19);
    button.title=dark?'Use light mode':'Use dark mode';
    button.setAttribute('aria-label',button.title);
  }
  let colorMode;
  try {colorMode=localStorage.getItem('replylab.theme')}catch{}
  applyTheme(colorMode!=='light');
  $('theme').onclick=()=>{
    applyTheme(document.documentElement.dataset.theme!=='dark');
    try{localStorage.setItem('replylab.theme',document.documentElement.dataset.theme)}catch{}
  };
  function btn(label, id, style='plain') {return '<button class="'+style+'" id="'+id+'">'+label+'</button>'}
  const num = x => BigInt(x).toLocaleString('en-US');
  const on = (id, fn) => {$(id).onclick=fn};
  const hidden = (id, v) => {$(id).hidden=v};
  let item, analysis, selection, trace, outcome, at, timer, toastTimer;
  let editing=false, reviewing=false, base=null, dirty=false, chapter=0, draft=null;
  let showingOrders=false;
  function note(msg) {
    $('toast').textContent=msg; hidden('toast',false); clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>hidden('toast',true),3400);
  }
  function modal(body, action, {keepOpen=false}={}) {
    const m=$('modal');
    m.innerHTML=body+'<div class="btns">'+btn(action?'Cancel':'Close','dismiss',action?'outline':'primary')+
      (action?btn(action[0],'accept','primary'):'')+'</div>';
    on('dismiss',()=>m.close());
    if(action) on('accept',()=>{if(!keepOpen)m.close();action[1]()});
    m.showModal();
  }
  function safe(fn) {
    if(dirty || (editing && $('editor').value!==item.src))
      modal('<h2>Replace your changes?</h2><p>Export the current source first if you want to keep a copy.</p>',['Replace',fn]);
    else fn();
  }
  function closeMenu(restore=false) {
    const m=$('menu');
    if(m.hidden)return;
    const trigger=$(m.dataset.for);
    m.hidden=true;
    trigger?.setAttribute('aria-expanded','false');
    if(restore)trigger?.focus({preventScroll:true});
  }
  function menu(id,entries,right=false) {
    const m=$('menu'), r=$(id).getBoundingClientRect();
    if (!m.hidden && m.dataset.for===id) return closeMenu(true);
    closeMenu();
    m.dataset.for=id;
    $(id).setAttribute('aria-expanded','true');
    m.setAttribute('aria-labelledby',id);
    m.innerHTML=entries.map((e,i)=>e?'<button data-idx="'+i+'" role="menuitem">'+e[0]+(e[2]?'<small>'+esc(e[2])+'</small>':'')+'</button>':'<hr>').join('');
    m.hidden=false;
    m.style.left='10px';
    m.style.left=Math.max(10,Math.min(innerWidth-m.offsetWidth-10,right?r.right-m.offsetWidth:r.left))+'px';
    m.style.top=Math.max(8,Math.min(innerHeight-m.offsetHeight-10,r.bottom+7))+'px';
    m.onclick=e=>{const b=e.target.closest('button');if(b){closeMenu(true);entries[+b.dataset.idx][1]()}};
    const options=Array.from(m.querySelectorAll('button'));
    m.onkeydown=e=>{
      const i=options.indexOf(document.activeElement);
      const next={ArrowDown:(i+1)%options.length,ArrowUp:(i+options.length-1)%options.length,Home:0,End:options.length-1};
      if(Object.hasOwn(next,e.key)){
        e.preventDefault();
        options[next[e.key]].focus();
      }
    };
    m.scrollTop=0;
    options[0]?.focus({preventScroll:true});
  }
  function outsideMenu(e){
    const m=$('menu');
    if(!m.hidden&&!m.contains(e.target)&&!$(m.dataset.for)?.contains(e.target))closeMenu();
  }
  document.addEventListener('pointerdown',outsideMenu);
  document.addEventListener('focusin',outsideMenu);
  window.addEventListener('resize',()=>closeMenu());
  function sourceLine(p,n) {return p.src.split('\n')[n-1]?.trim() || ''}
  function labelActor(i) {return analysis.p.tasks[i].name}
  function showBench() {
    hidden('bench',false);hidden('lab',true);hidden('logview',true);$('captures').classList.remove('active');$('home').classList.add('active');$('learn').classList.remove('active');
    if (location.hash && location.protocol!=='blob:') history.replaceState(null,'',location.href.split('#')[0]);
  }
  function load(sample,options={}) {
    let next;
    try { next=R.analyze(sample.src,{limit:sample.limit || 40000}) }
    catch(e) {
      if(!editing) {
        if(!item){
          load(sampleBy('pair'));
        }
        showBench();
        startEdit();
      }
      draft=sample;
      $('fileName').textContent=sample.file;
      $('editor').value=sample.src;
      $('insight').innerHTML='<div><b class="err">Input error · line '+(e.line||1)+'</b><p>'+esc(e.message)+'</p></div>';
      const a=sample.src.split('\n').slice(0,(e.line||1)-1).join('\n').length;
      $('editor').focus();$('editor').setSelectionRange(a,a);
      return false;
    }
    stop();showBench();
    analysis=next;
    draft=null;
    item={...sample,src:next.p.src};
    base=options.base||null;dirty=!!options.dirty;
    editing=reviewing=false;
    $('sampleName').textContent=item.label;$('fileName').textContent=item.file;
    const {result:r,twin} = next;
    $('numbers').innerHTML='<span><b>'+num(r.states)+'</b>states</span>'+
      '<span><b>'+num(r.passed)+'</b>successful</span>'+
      '<span class="'+(r.failed!=='0'?'bad':'')+'"><b>'+num(r.failed)+'</b>failing prefixes</span>';
    if (!r.complete) $('numbers').innerHTML+='<span>Partial search</span>';
    const first=options.schedule ? 'fixed' : twin ? 'bad' : r.findings.length?'0':'ok';
    setTrace(first,options.schedule);
    return true;
  }
  function continuation(p,old) {
    let s=C.start(p), actors=[];
    for(let i=0;!C.terminal(p,s);i++) {
      let a=old[i];
      if(s.t[a]?.mode!=='ready') a=s.t.findIndex(t=>t.mode==='ready');
      actors.push(a);
      const next=C.step(p,s,a);
      if(next.fault) throw new Error('Unexpected failing schedule after repair');
      s=next.state;
    }
    return actors;
  }
  // A four-call failure prefix can omit a producer. Only link schedules
  // that match an entire row from the one-shot producer experiment.
  function selectedOrder(){
    return analysis.orders?.rows.find(row=>row.schedule.length===trace.length-1 &&
      row.schedule.every((actor,i)=>actor===trace[i+1].event.actor));
  }
  let repairedPair;
  function matchingRun(){
    if(!RSGuest || editing)return -1;
    const row=selectedOrder();
    if(!row)return -1;
    const pair=sampleBy('pair').src;
    repairedPair??=R.analyze(pair).fix.code;
    const stage=item.src===pair?'before':item.src===repairedPair?'after':null;
    if(!stage)return -1;
    return RSGuest.study.records.findIndex(r=>r.name.endsWith('-'+stage) && r.prediction===row.id &&
      r.order.length===row.order.length && row.order.every((actor,i)=>labelActor(actor)===r.order[i]));
  }
  function linkRun(){
    const i=matchingRun();
    hidden('qnxRun',i<0);
    if(i<0)return;
    const run=RSGuest.study.records[i], button=$('qnxRun');
    button.title='Recorded on QNX 8.0 · '+run.order.join(' → ')+(i%2?' after repair':' before repair');
    button.setAttribute('aria-label','QNX run · '+button.title);
    button.onclick=()=>{
      example=RSGuest;
      studyView(i,null);
      window.scrollTo(0,0);
    };
  }
  function setTrace(key,custom) {
    stop();
    displayingOrders(false);
    const {result:r,twin,p,orders}=analysis;
    selection=key;
    const seq=custom || (key.startsWith('order')?orders.rows[+key.slice(5)].schedule:key==='bad'?twin.bad:key==='ok'?(twin?.ok||r.success?.schedule||[]):r.findings[+key].schedule);
    ({trace,outcome}=C.replay(p,seq));
    at=trace.length-1;
    const passing = outcome?.id==='ok';
    $('status').textContent=passing?(r.status==='pass'?'All paths pass':'Passing trace'):outcome?.title||'Inconclusive';
    $('verdict').className=passing?'good':outcome?'':'warn';
    $('mode').innerHTML='';
    $('ordering').innerHTML='';
    if(twin){
      $('mode').innerHTML=btn('One swap','tw',key==='bad'||key==='ok'?'active':'')+btn('Shortest','sh',!isNaN(+key)?'active':'');
      on('tw',()=>setTrace('bad'));on('sh',()=>setTrace('0'));
      if(key==='bad'||key==='ok') {
        const steps=trace.slice(1).map(f=>f.event), swap=twin.index;
        const last=Math.min(steps.length,Math.max(swap+2,3)), begin=Math.max(0,last-3);
        $('ordering').innerHTML=steps.slice(begin,last).map(e=>'<span class="ord '+(e.op==='pulse'?'pulse':'')+'" title="'+esc(e.api)+'">'+esc(labelActor(e.actor))+'</span>').join(icon('arrow',15))+
          btn(icon('swap',16)+'Swap '+(swap+1)+' &amp; '+(swap+2),'switchOrder','');
        on('switchOrder',()=>setTrace(key==='bad'?'ok':'bad'));
      }
    } else if(r.success && r.findings.length) {
      $('mode').innerHTML=btn('Failing','bad',key!=='ok'?'active':'')+btn('Passing','ok',key==='ok'?'active':'');
      on('bad',()=>setTrace('0'));on('ok',()=>setTrace('ok'));
    }
    $('seek').max=at||1;
    $('seek').disabled=!at;
    $('stage').scrollLeft=0;
    if(orders){
      if(!twin && !(r.success && r.findings.length)){
        $('mode').innerHTML=btn('Trace','one','active');
        on('one',()=>{displayingOrders(false);draw()});
      }
      $('mode').insertAdjacentHTML('beforeend',btn('Orders · '+orders.rows.length,'allOrders',''));
      on('allOrders',()=>displayingOrders(!showingOrders));
    }
    panel();draw();
  }
  function displayingOrders(value){
    showingOrders=value;
    hidden('orders',!value);
    ['stage','caption','ordering','play'].forEach(k=>hidden(k,value));
    document.querySelector('.transport').hidden=value;
    if(!value){
      $('allOrders')?.classList.remove('active');
      $('mode').querySelector('[data-was]')?.classList.add('active');
      return;
    }
    stop();
    const {rows,failures,condition}=analysis.orders;
    const current=selectedOrder();
    const prev=$('mode').querySelector('.active');
    if(prev){prev.dataset.was='true';prev.classList.remove('active')}
    $('allOrders').classList.add('active');
    const p=analysis.p, start=C.start(p);
    const visual=rows.length<=6 && rows[0].order.length<=3;
    $('orders').classList.toggle('illustrated',visual);
    const sender=a=>'<span class="ord '+(C.current(p,start,a).op==='pulse'?'pulse':'')+'">'+
      (visual?'<img src="'+RSFlow.artwork(labelActor(a),p.tasks[a])+'" alt="">':'')+esc(labelActor(a))+'</span>';
    $('orders').innerHTML='<h2>'+failures+' of '+rows.length+' arrival orders fail</h2><p>'+esc(condition||'Queue all inputs before starting the receiver. Select an order to replay it.')+'</p>'+
      rows.map((r,i)=>'<button data-order="'+i+'" aria-current="'+(r===current)+'">'+r.order.map(sender).join(icon('arrow',14))+
        '<span class="result '+(r.id==='ok'?'':'bad')+'">'+(r.id==='ok'?icon('check',15)+'Pass':icon('alert',15)+'Fail')+'</span></button>').join('');
    $('orders').querySelectorAll('[data-order]').forEach(b=>b.onclick=()=>setTrace('order'+b.dataset.order));
  }
  function compareOrders(fix) {
    const before=analysis.orders?.rows;
    if(!before || before.length>6 || !before.some(r=>r.id!=='ok')) return '';
    const updated=C.parse(fix.code), after=R.orders(updated)?.rows;
    if(!after || before.length!==after.length ||
        before.some((r,i)=>r.order.map(labelActor).join()!==after[i].order.map(a=>updated.tasks[a].name).join())) return '';
    const cell=r=>r.id==='ok'?'<span class="accepted">'+icon('check',16)+'</span>':
      '<span class="rejected">'+icon('alert',16)+'</span>';
    const active=before.findIndex(r=>r.order.every((a,i)=>trace[i+1]?.event.actor===a));
    return '<div class="tryorders"><div><b>Before</b><b>After</b></div>'+before.map((r,i)=>{
      const order=esc(r.order.map(labelActor).join(' → '));
      const title=order+' · '+r.id+' → '+after[i].id;
      return '<button data-trial="'+i+'" aria-pressed="'+(i===active)+'" title="'+title+'" aria-label="'+title+'">'+cell(r)+cell(after[i])+'</button>';
    }).join('')+'</div>';
  }
  function panel() {
    const {result,fix}=analysis;
    linkRun();
    hidden('editor',!editing);hidden('listing',editing||reviewing);hidden('review',!reviewing);
    const a=$('actions'), b=$('insight');
    if(editing) {
      a.innerHTML=btn('Cancel','cancel')+btn(icon('play',13)+'Check','run','primary');
      on('cancel',()=>{editing=false;draft=null;$('fileName').textContent=item.file;panel();draw()});
      on('run',()=>load({...(draft||item),src:$('editor').value},{dirty:true}));
      b.innerHTML='<div><b>Bounded C fragment</b><p>Check with Ctrl + Enter. The trace stays on the last checked source.</p></div>'+btn('Syntax','syntax','outline');
      on('syntax',model);
      return;
    }
    if(reviewing) {
      a.innerHTML=btn(icon('undo',16)+'Back to code','cancel','outline');
      on('cancel',()=>{reviewing=false;panel();draw()});
      const rows=[num(fix.check.passed)+' successful schedules, zero faults',fix.evidence.calls+' unchanged input and receive calls',
        (fix.evidence.retained!=='0'?num(fix.evidence.retained)+' successful schedules preserved':'No prior successful schedules')];
      $('review').innerHTML='<h2>'+esc(fix.title)+'</h2><p>'+esc(fix.why)+'</p>'+
        '<div class="diff"><div class="minus">− '+esc(fix.before)+'</div>'+(fix.after?'<div class="plus">+ '+esc(fix.after)+'</div>':'')+'</div>'+
        compareOrders(fix)+'<h3>Checked against the original</h3>'+rows.map(x=>'<div class="checkrow">'+icon('check')+esc(x)+'</div>').join('');
      $('review').querySelectorAll('[data-trial]').forEach(b=>b.onclick=()=>{
        const top=$('review').scrollTop;
        setTrace('order'+b.dataset.trial);
        $('review').scrollTop=top;
        $('review').querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
      });
      b.innerHTML='<div><b>Line '+fix.line+'</b><p>Review the application semantics.</p></div>'+btn('Apply &amp; replay '+icon('arrow'),'apply','primary');
      on('apply',()=>{
        const old={...item,selection,dirty,schedule:trace.slice(1).map(f=>f.event.actor)};
        const schedule=continuation(C.parse(fix.code),old.schedule);
        load({...item,src:fix.code},{base:old,dirty:true,schedule});
        play();
      });
      return;
    }
    a.innerHTML=btn(icon('edit',15)+'Edit','edit','outline');
    on('edit',startEdit);
    if(base) {
      b.innerHTML='<div><b>Repair verified</b><p>Every modeled schedule completes.</p></div>'+btn(icon('undo',16)+'Undo','undo','outline');
      on('undo',()=>{const prev=base;load(prev,{dirty:prev.dirty});setTrace(prev.selection)});
    } else if(fix) {
      b.innerHTML='<div><b>'+esc(fix.title)+'</b><p>Line '+fix.line+' · '+num(fix.check.passed)+' paths pass after this edit</p></div>'+btn('Review fix '+icon('arrow',16),'fix','primary');
      on('fix',()=>{stop();reviewing=true;panel()});
    } else {
      const ok=result.status==='pass';
      b.innerHTML='<div><b>'+(ok?'Every modeled path completes':result.complete?'Manual review needed':'Search limit reached')+'</b><p>'+
        (ok?'All receive IDs settled. All channels drained.':result.complete?'No local edit passed all checks.':'Reduce loop bounds or raise the CLI limit.')+'</p></div>'+btn('Details','detail','outline');
      on('detail',model);
    }
    renderLines();
  }
  function startEdit() {
    stop();editing=true;reviewing=false;draft=item;panel();
    $('editor').value=item.src;$('editor').focus();
    $('editor').scrollTop=$('listing').scrollTop;
  }
  function highlight(line) {
    const token=/(\/\/.*|\/\*.*?\*\/|"[^"]*"|\b(?:Msg\w+|CHANNEL|TASK|if|else|for|continue|break|return|rcvid_t|struct|int|sizeof|NULL|EOK|\d+)\b)/g;
    return line.split(token).map((s,i)=>{
      if(i%2===0) return esc(s);
      const cls=s[0]==='/'?'comment':s[0]==='"'?'lit':/^\d|NULL|EOK/.test(s)?'num':/^Msg|CHANNEL|TASK/.test(s)?'fn':'kw';
      return '<span class="'+cls+'">'+esc(s)+'</span>';
    }).join('');
  }
  function renderLines() {
    const links = {};
    trace.forEach(({event:e},n)=>{
      if(!e)return;
      links[e.line]=n;
      for(const op of e.local) links[op.line]=n;
    });
    if(outcome?.line)links[outcome.line]=trace.length-1;
    const rows=item.src.split('\n').map((s,i)=>'<div class="line" id="L'+(i+1)+'"'+(links[i+1]?' data-step="'+links[i+1]+'"':'')+'><em>'+(i+1)+'</em><span>'+highlight(s)+'</span></div>').join('');
    $('listing').innerHTML='<div class="lines">'+rows+'</div>';
    $('listing').scrollLeft=0;
  }
  function focusLine(line,cls) {
    const el=$('L'+line), wrap=$('listing');
    if(!el || editing || reviewing) return;
    el.classList.add(cls);
    const y=el.getBoundingClientRect().top-wrap.getBoundingClientRect().top;
    if(y<36||y>wrap.clientHeight-46||cls==='fault') wrap.scrollTop+=y-wrap.clientHeight*.39;
  }
  function describe(e) {
    if(!e) return 'All tasks start ready. Dashed lines mark each task’s lifetime.';
    const d=e.delivery;
    if(d) return labelActor(d.receiver)+(d.token?' accepts a request from '+labelActor(d.sender)+'. The sender now waits for a reply.':' receives a pulse from '+labelActor(d.sender)+'. The receive ID is zero.');
    const a=labelActor(e.actor);
    if(e.op==='send')return a+' queues a request on '+e.ch+' and enters SEND.';
    if(e.op==='pulse')return a+' posts a pulse on '+e.ch+' and keeps running.';
    if(e.op==='receive')return a+' waits for input on '+e.ch+'.';
    if(e.client!==undefined)return a+(e.error?' returns '+e.error+' to ':' replies to ')+labelActor(e.client)+'.';
    return e.api+' in '+a+'.';
  }
  function draw() {
    if($('bench').hidden || showingOrders || !trace)return;
    const total=trace.length-1, e=trace[at].event;
    const end=at===total && outcome;
    const issue=end&&end.id!=='ok'?outcome:null;
    const l=issue?.line||e?.line;
    $('position').textContent=at+' / '+total;
    $('seek').value=at;$('seek').style.setProperty('--done',(100*at/(total||1))+'%');
    $('play').disabled=!total;$('back').disabled=!at;$('next').disabled=at===total;
    $('caption').className=issue?'fault':end?'clear':'';
    const reset=issue?.id==='RL01' && e.local.some(op=>op.line===issue.line && op.variable===issue.variable && op.value===0);
    const desc=reset?labelActor(issue.actor)+' clears '+issue.variable+'. '+labelActor(issue.client)+' is still waiting for a reply.':
      issue?issue.message:end?'All tasks finished. Every request in this trace was settled.':!outcome&&!total?'No terminal path found within the state limit.':describe(e);
    $('caption').innerHTML=(l?btn('L'+l,'goLine',''):'')+'<span>'+esc(desc)+'</span>';
    if(l) on('goLine',()=>{
      if(editing){note('Check your changes to update the trace.');return}
      if(reviewing){reviewing=false;panel()}
      focusLine(l,issue?'fault':'active');
      $('L'+l)?.scrollIntoView({block:'nearest'});
    });
    if(!editing&&!reviewing) {
      $('rewindID')?.remove();
      document.querySelectorAll('.line.active,.line.fault,.line.path,.line.ok').forEach(el=>el.className='line');
      if(e) {
        for(const op of e.local) if(op.test && op.taken) $('L'+op.line)?.classList.add('path');
        if(e.delivery)$('L'+e.delivery.line)?.classList.add('path');
      }
      focusLine(l||1,issue?'fault':end?'ok':'active');
      if(reset && trace[at-1]?.state.t[issue.actor].vars[issue.variable]===issue.token) {
        const line=$('L'+l),name=labelActor(issue.client);
        line.insertAdjacentHTML('beforeend',btn(esc(name)+' '+icon('arrow',14)+' 0','rewindID',''));
        const rewind=$('rewindID');
        rewind.title='Step back to inspect '+issue.variable+' before the reset';
        rewind.setAttribute('aria-label',rewind.title);
        if(line.clientWidth<390 || line.scrollWidth>line.clientWidth+1 || line.clientHeight>38) rewind.remove();
        else rewind.onclick=ev=>{ev.stopPropagation();move(at-1);inspect(issue.actor)};
      }
    }
    RSFlow.draw({p:analysis.p,trace,at,outcome,host:$('stage')});
  }
  function stop() {
    clearInterval(timer); timer=null; $('play').innerHTML=icon('play',18);
    $('play').setAttribute('aria-label','Replay');
  }
  function move(n) {stop();at=Math.max(0,Math.min(n,trace.length-1));draw()}
  function play() {
    if(timer){stop();return}
    if(at===trace.length-1)at=0;
    $('play').innerHTML=icon('pause');$('play').setAttribute('aria-label','Pause');draw();
    timer=setInterval(()=>{at++;draw();if(at>=trace.length-1)stop()},850);
  }
  on('play',play);on('next',()=>move(at+1));on('back',()=>move(at-1));
  $('seek').oninput=e=>move(+e.target.value);
  on('listing',e=>{const line=e.target.closest('[data-step]');if(line)move(+line.dataset.step)});
  function inspect(actor) {
    stop();
    const {p}=analysis, s=trace[at].state, t=s.t[actor], op=C.current(p,s,actor);
    const vars=Object.entries(t.vars).map(([key,val])=>{
      const sender=val?C.source(val):null, task=s.t[sender];
      const live=task?.mode==='reply' && task.pc+1+sender*256===val;
      return '<div class="checkrow"><code>'+esc(key)+'</code><span>'+(val?esc(labelActor(sender))+' · '+(live?'awaiting reply':'settled'):'0')+'</span></div>';
    }).join('');
    const waiting=s.t.map((v,a)=>v.mode==='reply'&&v.owner===actor?esc(labelActor(a)):null).filter(Boolean);
    const inbox=p.channels.map((ch,i)=>s.queues[i].length?'<div class="checkrow"><code>'+esc(ch)+'</code><span>'+
      s.queues[i].map(r=>esc(labelActor(r.sender))+(r.token?'':' (pulse)')).join(' → ')+'</span></div>':'').join('');
    modal('<img class="modelPart" alt="" src="'+RSFlow.artwork(labelActor(actor),p.tasks[actor])+'"><h2>'+esc(labelActor(actor))+' · '+t.mode.toUpperCase()+'</h2>'+
      (t.mode==='done'?'<p>This task has returned.</p>':t.mode==='ready'&&!C.api[op.op]?'<p>Execution stopped at a protocol fault.</p>':'<p>'+(t.mode==='ready'?'Next call':'Blocked call')+' at line '+op.line+'<br><code>'+esc(sourceLine(p,op.line))+'</code></p>')+
      (t.mode==='reply'?'<p>Request received by <b>'+esc(labelActor(t.owner))+'</b>.</p>':'')+
      (waiting.length?'<p>Clients waiting for this task to reply · '+waiting.join(', ')+'</p>':'')+
      (vars?'<h3>Local receive IDs</h3>'+vars:'')+(inbox?'<h3>Channel queues</h3>'+inbox:'')+
      '<p></p>');
  }
  on('stage',e=>{
    const row=e.target.closest('[data-n]'),actor=e.target.closest('[data-actor]');
    if(row)move(+row.dataset.n);
    else if(actor)inspect(+actor.dataset.actor);
  });
  $('stage').onkeydown=e=>{
    const actor=e.target.closest('[data-actor]');
    if(actor && ['Enter',' '].includes(e.key)){e.preventDefault();e.stopPropagation();inspect(+actor.dataset.actor);}
  };
  on('sample',()=>menu('sample',samples.map(s=>[icon('layers',16)+esc(s.label),()=>safe(()=>load(s)),s.file])));
  on('verdict',()=>{
    const {result:r}=analysis;
    menu('verdict',[...r.findings.map((f,i)=>[esc(f.title+' · '+labelActor(f.client??f.actor)),()=>setTrace(String(i)),'L'+f.line]),
      ...(r.success?[[icon('check',16)+'Passing trace',()=>setTrace('ok')]]:[]),null,['Search details',model]]);
  });
  function download(s,name) {
    const url=URL.createObjectURL(s instanceof Blob?s:new Blob([s],{type:'application/octet-stream'}));
    const a=document.createElement('a');a.href=url;a.download=name;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
  on('export',()=>{
    const {p,result,fix}=analysis;
    const seq=trace.slice(1).map(f=>f.event.actor), stem=item.file.replace(/\.c$/i,'');
    if(editing){download($('editor').value,(draft||item).file);return}
    const row=selectedOrder();
    const kit=()=>{
      const before=base?C.parse(base.src):p, after=base?p:C.parse(fix.code);
      // A repaired replay may have switched orders since Apply. Recover
      // the original fault boundary for that order before exporting it.
      const original=base && row?R.orders(before)?.rows.find(r=>
        r.order.length===row.order.length && r.order.every((a,i)=>a===row.order[i])):row;
      const schedule=original?.schedule || base?.schedule || seq;
      download(RSKit(before,after,schedule,original?.order),stem+'.qnx.zip');
    };
    menu('export',[
      ...(base||fix?[[icon('layers')+'QNX test pair',kit,'ZIP']]:[]),
      [icon('code')+'Current C slice',()=>download(p.src,stem+'.c')],
      [icon('terminal')+'QNX 8.0 test',()=>download(RSTarget.emit(p,seq,row?.order),stem+'.qnx.c')],
      ...(fix?[[icon('check')+'Patched C slice',()=>download(fix.code,stem+'.fixed.c')]]:[]),
      [icon('wave')+'Trace &amp; findings',()=>download(JSON.stringify({format:'replylab/1',source:p.src,schedule:seq,outcome,trace,result},null,2)+'\n',stem+'.trace.json')]
    ],true);
  });
  on('openFile',()=>safe(()=>$('file').click()));
  $('file').onchange=async e=>{
    const f=e.target.files[0];e.target.value='';
    if(!f)return;
    if(f.size>65536){note('Choose a C slice under 64 KiB.');return}
    const src=await f.text();
    load({key:'local',file:f.name,label:f.name,src});
  };
  function model() {
    stop();
    const r=analysis.result;
    modal('<h2>What the checker proves</h2><p>'+num(r.states)+' states · '+num(r.edges)+' transitions · '+num(r.schedules)+' terminal paths counted. '+(r.complete?'The finite search closed.':'The search stopped at its limit. Counts are partial.')+'</p>'+
      '<p>One step starts one kernel call. Equal-priority tasks interleave freely. The model uses private fixed-priority channels, FIFO queues for messages, pulses and waiting receivers, fresh symbolic IDs and successful IPC delivery. A fault ends a path immediately. Counts are not probabilities.</p>'+
      '<h3>Accepted source</h3><p>Start with <code>#include "replylab.h"</code>. Declare <code>CHANNEL(x);</code> and <code>TASK(name) { … }</code>. Use <code>x_ch</code> to receive and <code>x_co</code> to send. Declare a <code>struct _pulse</code> buffer and initialized <code>rcvid_t</code> locals.</p>'+
      '<p>Supported calls are MsgSend, MsgSendPulse, MsgReceive, MsgReply and MsgError with the sample arguments. Use ID copies, comparisons to zero, braced if/else and constant for loops up to 32 iterations. Up to eight tasks and eight channels.</p>'+
      '<h3>Limits</h3><p>This checks the extracted protocol. It does not model timing, priorities, timeouts, external clients, shared state, payload logic, kernel errors or numeric ID reuse. Recheck application semantics and test on your target.</p>'+
      '<p><a target="_blank" rel="noreferrer" href="https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgreceive.html">QNX 8.0 · MsgReceive reference ↗</a></p>');
  }
  on('model',model);
  on('home',()=>{showBench();draw()});
  on('learn',()=>lesson(chapter));
  let captureInput=null;
  const hostRun={study:RSStudy,captures:RSCaptures};
  let example=RSGuest&&!location.hash.startsWith('#host-')?RSGuest:hostRun;
  const exampleHash=()=>RSGuest&&example===hostRun?'#host-':'#';
  function platformPicker(label,locked=false){
    return !RSGuest||locked?'<span class="runPlatform">'+esc(label)+'</span>':
      btn(esc(label)+icon('chevron',15),'sourcePicker','runPlatform outline');
  }
  function bindPicker(reopen,additional=[]) {
    if(!$('sourcePicker'))return;
    $('sourcePicker').title='Change recording source';
    $('sourcePicker').setAttribute('aria-haspopup','menu');
    $('sourcePicker').setAttribute('aria-expanded','false');
    on('sourcePicker',()=>menu('sourcePicker',[RSGuest,hostRun].map(group=>[
      esc(group.study.platform),()=>{example=group;reopen()},example===group?'Selected':''
    ]).concat(additional)));
  }
  function findOrders(which,data) {
    if(which==='local' && editing && $('editor').value!==item.src) {
      modal('<h2>Check the edited source first</h2><p>Run Check in the workbench, then reopen this capture to compare the new slice.</p>');
      return;
    }
    const pair=sampleBy('pair');
    const sample=which==='local'?item:which==='before'?pair:
      {...pair,label:'Sensor pairing · repaired',file:'patched.slice.c',src:R.analyze(pair.src).fix.code};
    const p=C.parse(sample.src);
    const result=RSAlign.align(p,data);
    const matches=result.matches;
    const title=result.status==='unknown'?'Cannot compare this log':result.status==='mismatch'?'No matching order':
      matches.length+' of '+result.tested+' orders fit '+(result.status==='prefix'?'a prefix':'this log');
    modal('<h2>'+title+'</h2><p>'+esc(result.message)+'</p>'+
      (matches.length?'<div class="matchlist">'+matches.map((m,i)=>
        '<button data-match="'+i+'"><span>'+m.order.map(esc).join(' → ')+'</span>'+
        (m.extent==='prefix'?'<span>'+m.matched+'/'+result.events+' events</span>':'')+icon('play',16)+'</button>'
      ).join('')+'</div><p>Replay with <code>'+esc(sample.file)+'</code></p>':''));
    $('modal').querySelectorAll('[data-match]').forEach(b=>b.onclick=()=>{
      const m=matches[+b.dataset.match];
      $('modal').close();
      const replay=()=>{setTrace('order'+m.index);play()};
      if(item.src===sample.src && !editing){showBench();reviewing=false;replay()}
      else safe(()=>{if(load(sample))replay()});
    });
  }
  function inspectSlotFix() {
    const code=RSSlots.files['worker.c'];
    const body=code.slice(code.indexOf('    if (job->busy)'),code.indexOf('#endif'));
    const [before,after]=body.split('#else');
    modal('<h2>A busy slot still needs a reply</h2>'+
      '<p>The receiver in <code>server.c</code> hands the receive ID to a worker. Returning from that worker leaves the second MsgSend waiting.</p>'+
      '<pre class="records slotCode">  '+esc(before.split('#ifdef')[0].trim())+'\n'+
      '<del>−     '+esc(before.trim().split('\n').pop().trim())+'</del>\n'+
      '<ins>+     '+esc(after.trim())+'</ins>\n  }</pre>'+
      '<p>In <code>worker.c</code>, MsgError returns the reason to the caller. The probe records ERROR when the call succeeds. The client reports EBUSY in its own output.</p>',
      ['Download C kit',downloadSlots]);
  }
  function downloadSlots(){download(RSKit.slots(),'frame-slots.zip')}
  function captureView(which='before',offset=0,slots=false) {
    const run=slots && which!=='local'?RSSlots.runs[which]:null;
    const data=which==='local'?captureInput.text:run?run.log:example.captures[which];
    let r;
    try{r=RSAudit.audit(data)}catch(e){modal('<h2>Could not read capture</h2><p>'+esc(e.message)+'</p>');return}
    stop();hidden('bench',true);hidden('lab',true);hidden('logview',false);
    $('captures').classList.add('active');$('home').classList.remove('active');$('learn').classList.remove('active');
    const detail=r.status==='balanced'?'All recorded requests received a reply or an error.':
        !r.complete?'The log ends with incomplete evidence. An open ID alone cannot prove a hang.':'Review the open requests and failed calls at the session boundary.';
    const source=which==='local'?captureInput.name:run?RSSlots.platform:example.study.platform;
    const hash=run?'#slots'+(which==='after'?'/after':''):exampleHash()+'captures';
    if(location.protocol!=='blob:') history.replaceState(null,'',hash);
    const label=r.status==='balanced'?'Balanced':r.status==='unknown'?'Incomplete capture':'Needs review';
    const per=40, rows=r.rows.slice(offset,offset+per);
    const file=e=>esc(e.file)+':'+e.line;
    const cards=rows.map(row=>{
      const {receive:q,settle:t,status}=row;
      const pulse=status==='pulse',ok=!!t;
      return '<div class="receipt '+(ok?'closed':pulse?'tick':'open')+'"><div><b>'+esc(q.op)+'</b><code>'+file(q)+'</code></div>'+
        '<div class="bridge"><span>'+(pulse?'pulse':q.op==='RECV_ERR'?'errno '+q.id:'rcvid '+q.id)+'</span></div>'+
        '<div><b>'+(ok?t.op:pulse?'No reply':esc(status.toUpperCase()))+'</b><code>'+(t?file(t):pulse?'expected':'check log')+'</code></div>'+
        '<div class="thread">T'+esc(q.thread)+(t&&t.thread!==q.thread?' → T'+esc(t.thread):'')+'</div></div>';
    }).join('');
    const handoffs=r.rows.filter(row=>row.settle && row.receive.thread!==row.settle.thread);
    const actions=run?btn(icon('layers')+'Pairing','runs','outline')+btn(icon('down')+'Get C kit','slotKit','outline'):
      btn(icon('layers')+'12 runs','runs','outline')+btn('Get probe','probe','outline');
    const intro=run?'<div class="slotIntro"><img src="'+RSArtwork.camera+'" alt=""><div><strong>One client requests frame slot 7 twice.</strong>'+
      '<span>Client '+run.client+' → Server '+run.server+'</span></div></div>':'';
    const outcome=run?'<div class="slotOutcome '+(r.open?'dropped':'')+'"><b>'+run.result+'</b>'+
      (r.open?'The worker dropped the second request. Only channel teardown released the client.':
        'The worker rejected the duplicate with MsgError. The client received the reason directly.')+'</div>':
      '<div class="logfoot">'+esc(detail)+(r.problems.length?' '+esc(r.problems[0].reason)+'.':'')+'</div>';
    const inspect=run?btn(icon('code')+'Inspect fix','slotFix','primary'):handoffs.length?
      btn(icon('swap')+'Thread handoffs','handoffs','primary'):btn(icon('layers')+'Find orders','findOrders','primary');
    $('logview').innerHTML='<div class="top"><div class="choose"><h1>'+(run?'Frame slots':'Reply ledger')+'</h1><span class="badge '+(r.status==='balanced'?'good':'')+'">'+label+'</span></div><div class="btns logActions">'+actions+btn(icon('folder')+'Open log','openLog','primary')+'<input type="file" hidden id="logFile"></div></div>'+
      '<div class="ledger'+(run||handoffs.length?' splitThreads':'')+'"><section><div class="logbar"><div class="btns">'+['before','after',...(captureInput?['local']:[])].map(k=>btn(k==='before'?'Before':k==='after'?'After':'My log','log'+k,k===which?'primary':'plain')).join('')+'</div>'+platformPicker(source,which==='local'||!!run)+'</div>'+intro+
      '<div class="receipts">'+(cards||'<p>Empty session</p>')+'</div>'+
      (r.rows.length>per?'<div class="btns">'+btn('Previous','earlier')+(offset+1)+' – '+(offset+rows.length)+btn('Next','later')+'</div>':'')+
      outcome+'</section>'+
      '<aside><h2>Recorded calls</h2>'+[[r.received,'Requests'],[r.settled,'Settled'],[r.pulses,'Pulses'],[r.open,'Open IDs'],[r.errors,'Call errors']].map(([x,k])=>'<div><span>'+k+'</span><b>'+x+'</b></div>').join('')+
      inspect+btn('View records','viewRecords','plain')+'</aside></div>';
    on('runs',()=>run?captureView():studyView());
    bindPicker(()=>captureView(which),[null,['Frame slots',()=>captureView(which,0,true),'QNX']]);
    if(run){
      on('slotFix',inspectSlotFix);
      on('slotKit',downloadSlots);
    }else if(handoffs.length){
      on('handoffs',()=>modal('<h2>Thread handoffs</h2><p>These receive IDs have a response on another thread in the same process. Showing '+Math.min(40,handoffs.length)+' of '+handoffs.length+'.</p>'+
        '<pre class="records">'+handoffs.slice(0,40).map(({receive:q,settle:t})=>
          'rcvid '+q.id+'\nT'+q.thread+'  '+q.op+' '+file(q)+'\nT'+t.thread+'  '+t.op+' '+file(t)).join('\n\n')+'</pre>'));
    }else on('findOrders',()=>findOrders(which,data));
    on('logbefore',()=>captureView('before',0,slots));on('logafter',()=>captureView('after',0,slots));
    if(captureInput)on('loglocal',()=>captureView('local',0,slots));
    if($('earlier')){
      $('earlier').disabled=!offset;$('later').disabled=offset+per>=r.rows.length;
      on('earlier',()=>captureView(which,offset-per,slots));on('later',()=>captureView(which,offset+per,slots));
    }
    if(!run)on('probe',()=>{
      modal('<h2>Trace an existing C service</h2><p>Include <code>replylab_probe.h</code> after system headers in each unit that calls MsgReceive, MsgReply or MsgError. Define <code>REPLYLAB_IMPLEMENTATION</code> before the include in exactly one unit.</p>'+
        '<p>Call <code>replylab_begin()</code> before the workers start and <code>replylab_end()</code> after they finish. Redirect standard error to a file. Open one session here.</p>'+
        btn('Explore a two-process QNX service '+icon('arrow'),'trySlots','outline')+
        '<p>This debug probe adds synchronous logging overhead. It records receive IDs, call sites, process and thread IDs, and monotonic time. Message contents stay out of the log.</p>',
        ['Download header',()=>download(RSNative.probe,'replylab_probe.h')]);
      on('trySlots',()=>{$('modal').close();captureView('before',0,true)});
    });
    on('viewRecords',()=>modal('<h2>'+esc(source)+'</h2>'+
      (run?'<h3>Client output</h3><pre class="records">'+esc(run.output)+'</pre><h3>Server probe</h3>':'')+
      '<pre class="records">'+esc(data.slice(0,6000))+'</pre>', ['Save log',()=>download(data,which+'.rlp')]));
    on('openLog',()=>$('logFile').click());
    $('logFile').onchange=async e=>{
      const file=e.target.files[0];if(!file)return;
      if(file.size>16777216){note('Use a capture under 16 MiB.');return}
      const local={name:file.name,text:await file.text()};
      try{RSAudit.audit(local.text)}catch(err){note(err.message);e.target.value='';return}
      captureInput=local;captureView('local',0,slots);
    };
  }
  on('captures',()=>captureView(captureInput?'local':'before'));
  let importedStudy=null;
  function repeatStudy(original) {
    modal('<h2>Repeat all six orders</h2>'+
      '<p>Build the twelve C programs with QNX SDP 8.0. Copy the executables and <code>run-study.sh</code> to a QNX 8.0 x86-64 test target.</p>'+
      '<pre class="records">chmod +x [1-6]-before [1-6]-after\nsh run-study.sh</pre>'+
      btn(icon('down')+'Download QNX kit','getStudyKit','outline')+
      '<h3>Check the results</h3><p>Select all 14 files inside <code>records</code> together. ReplyLab checks each process against its predicted order and outcome. All files stay on this device.</p>'+
      '<input hidden multiple type="file" id="studyInput"><div id="importProblem" role="alert"></div>',
      ['Choose files',()=>$('studyInput').click()],{keepOpen:true});
    on('getStudyKit',()=>download(RSKit.study(original),'replylab-six-orders.zip'));
    const input=$('studyInput'), dialog=$('modal');
    input.onchange=async ()=>{
      const files=[...input.files];
      input.value='';
      if(!files.length)return;
      const expected=['platform.txt','status.txt',...RSStudy.records.map(r=>r.name+'.rlp')];
      const content=new Map();
      $('importProblem').replaceChildren();
      $('accept').disabled=true;
      try {
        const names=new Set(files.map(f=>f.name));
        const missing=expected.find(name=>!names.has(name));
        if(missing)throw Error('Missing '+missing+'. Select all 14 files together.');
        if(files.length!==expected.length)throw Error('Select just the two text files and twelve logs from one run.');
        if(files.some(f=>f.size>65536))throw Error('Each study log must fit within 64 KiB.');
        await Promise.all(files.map(async f=>content.set(f.name,await f.text())));
        if(!dialog.open || !input.isConnected)return;
        const report=RSVerify.readRecords(RSStudy.records,name=>content.get(name));
        importedStudy=report;
        dialog.close();
        studyView();
        note('12 of 12 records agree with the model.');
      } catch(err) {
        if(!dialog.open || !input.isConnected)return;
        $('importProblem').innerHTML='<p>'+esc(err.message)+'</p>';
        if(err.run){
          const filename=err.run+'.rlp';
          $('importProblem').insertAdjacentHTML('beforeend',btn('Inspect '+esc(filename),'inspectRun','outline'));
          on('inspectRun',()=>modal('<h2>'+esc(filename)+'</h2><pre class="records">'+esc(content.get(filename))+'</pre>'));
        }
      } finally {
        if(input.isConnected)$('accept').disabled=false;
      }
    };
  }
  function studyView(selected=2,upload=importedStudy) {
    stop();hidden('bench',true);hidden('lab',true);hidden('logview',false);
    $('captures').classList.add('active');$('home').classList.remove('active');$('learn').classList.remove('active');
    const study=upload || example.study;
    const {records}=study, platform=(upload?'From files · ':'')+study.platform;
    const pair=sampleBy('pair'), original=R.analyze(pair.src);
    const patched={...pair,label:'Sensor pairing · repaired',file:'patched.slice.c',src:original.fix.code};
    const left=records.filter((_,i)=>!(i%2));
    const count=offset=>left.filter((_,i)=>records[2*i+offset].exit===0).length;
    const actor=name=>'<span><img alt="" src="'+RSArtwork[name]+'"><span>'+esc(name)+'</span></span>';
    const cell=i=>{
      const row=records[i], ok=row.exit===0, label=ok?'2 replies':'Timeout';
      return '<button data-run="'+i+'" class="'+(ok?'returned':'timed')+'" aria-label="'+
        esc(row.order.join(' → ')+', '+(i%2?'after':'before')+', '+label)+'">'+icon(ok?'check':'clock',16)+label+'</button>';
    };
    const rows=left.map(({order},i)=>'<div class="studyRow"><div class="runOrder">'+
      order.map(actor).join(icon('arrow',16))+'</div>'+cell(i*2)+cell(i*2+1)+'</div>').join('');
    $('logview').innerHTML='<div class="top"><div class="choose"><h1>Six arrival orders</h1>'+platformPicker(platform,!!upload)+'</div>'+
      '<div class="btns logActions">'+btn('Reply ledger','ledgerBack','outline')+
      btn(upload?'Use sample':'Repeat','repeatStudy','outline')+btn(icon('down')+'All records','studyFile','primary')+'</div></div>'+
      '<div class="study"><section class="panel flow"><div class="studyRow studyTitles"><h2>Completed runs</h2>'+
      ['Before','After'].map((name,i)=>'<div>'+name+'<b>'+count(i)+'<span> / 6</span></b></div>').join('')+'</div>'+
      rows+'</section><section class="panel runDetail" id="runDetail" aria-live="polite"></section></div>';
    on('ledgerBack',()=>captureView(captureInput?'local':'before'));
    bindPicker(()=>studyView(selected,null));
    on('repeatStudy',()=>{
      if(upload){importedStudy=null;studyView()}
      else repeatStudy(original);
    });
    on('studyFile',()=>download(JSON.stringify(study,null,2)+'\n','study.json'));
    function choose(i) {
      const row=records[i], n=Math.floor(i/2), fixed=!!(i%2), stage=fixed?'After':'Before';
      const log=RSAudit.audit(row.log), model=original.orders.rows[n];
      const title=log.open?'Two requests still open':'Both clients got a reply';
      const explanation=log.open?'The watchdog stopped the process after five seconds. Neither sender returned.':
        'Both sends returned zero. All four tasks finished.';
      selected=i;
      if(location.protocol!=='blob:') history.replaceState(null,'',exampleHash()+(upload?'captures':'runs/'+row.name));
      $('logview').querySelectorAll('[data-run]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.run===i)));
      const each=log.rows.map(({receive:q,settle:t},k)=>{
        const pulse=q.op==='PULSE', label=pulse?'Pulse':t?'Replied':'Open';
        return '<div class="runReceipt '+(pulse?'pulse':t?'done':'waiting')+'"><b>'+esc(row.order[k])+'</b>'+
          '<span>'+esc(pulse?'rcvid 0':'rcvid '+q.id)+'</span><b>'+label+'</b></div>';
      }).join('');
      $('runDetail').innerHTML='<div class="runTitle"><b>'+stage+' the edit</b><code>Exit '+row.exit+'</code></div>'+
        '<h2>'+title+'</h2><p>'+explanation+'</p><div class="runReceipts">'+each+'</div>'+
        '<div class="prediction">Model prediction <b>'+esc(row.prediction==='ok'?'Pass':'RL01 · Lost reply')+'</b></div>'+
        '<div class="btns">'+btn(icon('play',14)+'Model replay','studyReplay','primary')+
        btn('View log','runLog','outline')+btn(icon('down',16)+'C pair','runKit','outline')+'</div>';
      on('runLog',()=>modal('<h2>'+esc(row.order.join(' → '))+'</h2><p>'+stage+' the edit · '+esc(platform)+' · Exit '+row.exit+'</p>'+
        '<pre class="records">'+esc(row.log)+'</pre>', ['Save log',()=>download(row.log,row.name+'.rlp')]));
      on('runKit',()=>download(RSKit(original.p,C.parse(patched.src),model.schedule,model.order),'order-'+(n+1)+'.qnx.zip'));
      on('studyReplay',()=>{
        const source=fixed?patched:pair;
        const replay=()=>{showBench();reviewing=false;setTrace('order'+n);play()};
        if(item.src===source.src && !editing) replay();
        else safe(()=>{if(load(source))replay()});
      });
    }
    $('logview').querySelectorAll('[data-run]').forEach(b=>b.onclick=()=>choose(+b.dataset.run));
    choose(selected);
  }
  function sampleBy(key){return samples.find(s=>s.key===key)}
  function contract(pulse) {
    const line=$('contract');
    line.classList.toggle('tick',pulse);
    $('frameTab').setAttribute('aria-pressed',String(!pulse));
    $('pulseTab').setAttribute('aria-pressed',String(pulse));
    $('route').innerHTML='<img src="'+(pulse?RSArtwork.timer:RSArtwork.camera)+'" alt="'+(pulse?'Timer':'Camera')+'">'+
      '<div><b>'+(pulse?'MsgSendPulse':'MsgSend')+'</b><i></i><span>'+(pulse?'0 · No reply':'Positive ID · Reply due')+'</span></div>'+
      '<img src="'+RSArtwork.chip+'" alt="Fusion server">';
  }
  function threadQuestion({threads,comparison:c}) {
    const rows=threads.map(({tid,state,blocked})=>
      '<button data-tid="'+esc(tid)+'" aria-pressed="false" aria-label="Thread '+esc(tid)+', '+esc(state)+
      (blocked?', blocked on '+esc(blocked):'')+'"><i>'+icon('check',14)+'</i><b>'+esc(tid)+'</b><span>'+esc(state)+'</span><span>'+esc(blocked||'—')+'</span></button>'
    ).join('');
    return '<p id="question">A timer pulse arrived between two frames on '+esc(RSGuest.study.platform.split(' ').slice(0,2).join(' '))+
      ' in QEMU. Select every thread waiting for a <b>message reply</b> in this snapshot.</p>'+
      '<section class="threadLab" aria-label="QNX experiment"><div class="threadTop">'+
      '<strong id="sessionTitle">'+icon('terminal',18)+'pidin -p '+esc(c.before.pid)+' threads</strong>'+
      btn('View log','guestLog','')+'</div><div id="threadRows"><div class="threadCols" aria-hidden="true"><i></i><span>TID</span><span>State</span><span>Blocked on</span></div>'+
      rows+'</div><div id="repairedRows" hidden></div></section>';
  }
  function wireThreadQuestion({threads,receiver,comparison:c,transcript},memory) {
    const selected=memory.selected??=new Set(), answer=$('answer'), action=$('experiment');
    let repaired=false;
    const nodes=$('threadRows').querySelectorAll('button');
    const question=$('question').innerHTML, title=$('sessionTitle').innerHTML;
    const result=()=>'Correct. '+threads.filter(t=>t.state==='REPLY').map(t=>'T'+t.tid).join(' and ')+
      ' need a reply from process '+c.before.pid+'. The receive records identify T'+receiver+
      ' as the server. It had already finished when pidin took this sample.';
    on('guestLog',()=>{
      const pair=transcript.split('RL-START 1-before\n')[0].replace('RL-SERIAL-BEGIN\n','');
      modal('<h2>QNX serial recording</h2><p>The first two runs are shown here. Download the full recording to check all 14 programs.</p>'+
        '<pre class="records">'+esc(pair.trimEnd())+'</pre>',
        ['Download serial.txt',()=>download(transcript,'serial.txt')]);
    });
    on('buildGuest',()=>{
      modal('<h2>Run the same pair</h2><p>Extract the ZIP. In a QNX SDP 8.0 environment, build both programs for x86-64.</p>'+
        '<pre class="records">qcc -Vgcc_ntox86_64 -std=gnu11 -o before before.c\nqcc -Vgcc_ntox86_64 -std=gnu11 -o after after.c</pre>'+
        '<p>Copy them to a QNX OS 8.0 test target. Run each program and check its exit code.</p>'+
        '<pre class="records">./before 2&gt;before.rlp\necho $?\n./after 2&gt;after.rlp\necho $?</pre>'+
        '<p>Open the logs in <b>Captures</b>. The watchdog exits with 124 after five seconds. A timeout alone cannot explain the wait. Check the delivery order and whether the server finished.</p>'+
        '<p><a href="https://github.com/wangyixiang666/replylab/blob/main/docs/serial.md" target="_blank" rel="noreferrer">Build the QEMU guest ↗</a></p>',
        ['Download C pair',()=>{
          const {p,twin,fix}=R.analyze(sampleBy('pair').src);
          download(RSKit(p,C.parse(fix.code),twin.bad),'pair.qnx.zip');
        }]);
    });
    for(const button of nodes){
      button.setAttribute('aria-pressed',String(selected.has(button.dataset.tid)));
      button.onclick=()=>{
        const {tid}=button.dataset;
        if(selected.has(tid))selected.delete(tid);else selected.add(tid);
        button.setAttribute('aria-pressed',String(selected.has(tid)));
        action.textContent='Check threads';
        setSolved(4,false);
        answer.textContent='';
      };
    }
    function compare() {
      repaired=!repaired;
      memory.repaired=repaired;
      $('lab').querySelector('h1').textContent=repaired?'Both clients got a reply':'Who is still waiting?';
      hidden('threadRows',repaired);
      hidden('repairedRows',!repaired);
      action.textContent=repaired?'Show threads':'Compare repair';
      $('question').innerHTML=repaired?'With the reset removed, the same three deliveries reach the server. Follow each positive receive ID to its reply.':question;
      $('sessionTitle').innerHTML=repaired?icon('terminal',18)+'after · PID '+esc(c.after.pid):title;
      if(!repaired){answer.textContent=result();return}
      // This is the repaired run's probe and driver output. Only the first
      // process was sampled by pidin. The server log alone omits sender names.
      const rows=RSAudit.audit(RSGuest.captures.after).rows;
      $('repairedRows').innerHTML=rows.map(({receive,settle},i)=>{
        const actor=c.order[i];
        return '<div><img alt="" src="'+RSArtwork[actor]+'"><b>'+esc(actor)+'</b><span>'+
          esc(receive.op)+' '+esc(receive.id)+'</span><strong class="'+(settle?'settled':'tick')+'">'+
          (settle?'REPLY · L'+esc(settle.line):'No reply due')+'</strong></div>';
      }).join('');
      answer.textContent='The driver recorded '+c.after.successfulReturns+' successful sends and all '+c.after.finishedTasks+
        ' tasks finishing. Exit '+c.before.exit+' became exit '+c.after.exit+'. The timer pulse needed no reply.';
    }
    action.onclick=()=>{
      if(memory.solved){compare();return}
      const wrong=threads.find(t=>selected.has(t.tid)&&t.state!=='REPLY');
      if(wrong){
        answer.textContent=wrong.state==='JOIN'
          ? 'T'+wrong.tid+' is joining T'+wrong.blocked+'. It is waiting for that thread to finish.'
          : 'T'+wrong.tid+' has already finished. Look for threads waiting inside MsgSend.';
        return;
      }
      if(threads.some(t=>t.state==='REPLY'&&!selected.has(t.tid))){
        answer.textContent=selected.size?'Another thread is waiting for the same process.':'Select each client that has sent a message and still needs a reply.';
        return;
      }
      setSolved(4,true);
      answer.textContent=result();
      action.textContent='Compare repair';
    };
    if(memory.solved){
      action.textContent='Compare repair';
      answer.textContent=result();
      if(memory.repaired)compare();
    }
  }
  const chapters=['','order','repair','callback','target','challenge'];
  const progress=chapters.map(()=>({solved:false}));
  function setSolved(n,value){
    progress[n].solved=value;
    const link=$('lab').querySelector('[data-c="'+n+'"]');
    link.classList.toggle('solved',value);
    link.querySelector('span').innerHTML=value?icon('check',16):'0'+(n+1);
    link.setAttribute('aria-label',link.textContent.replace(/^0\d/,'')+(value?', complete':''));
    if(n===5 && chapter===5){
      const finished=progress.every(p=>p.solved);
      $('advance').innerHTML=finished?'Frame slots '+icon('arrow'):'Back to start';
      $('advance').onclick=finished?()=>{captureView('before',0,true);window.scrollTo(0,0)}:()=>lesson(0);
    }
  }
  function lesson(n) {
    const memory=progress[n];
    const fragment='#codelab'+(n?'/'+chapters[n]:'');
    if(location.hash!==fragment && location.protocol!=='blob:')history.replaceState(null,'',fragment);
    hidden('logview',true);$('captures').classList.remove('active');
    stop();chapter=n;hidden('bench',true);hidden('lab',false);
    $('home').classList.remove('active');$('learn').classList.add('active');
    const lessons=[
      ['The contract','Who owes a reply?','pair',
        '<p>A camera and a lidar send frames to a fusion service. A timer shares their channel. Switch between a frame and a tick to see what <code>MsgReceive</code> returns.</p>'+
        '<div id="contract"><div class="switch">'+btn('Camera frame','frameTab','')+btn('Timer tick','pulseTab','')+'</div><div id="route" aria-live="polite"></div></div>'+
        '<p>Each sensor waits for the server. Keep its positive receive ID until you call <code>MsgReply</code> or <code>MsgError</code> once. A pulse returns zero and needs neither. A return of −1 signals a receive error.</p>'+
        '<h3>Which value must be settled?</h3>', ['0','A positive ID','−1'],1,'A positive ID identifies the blocked sender. Losing the final copy can strand that sender.'],
      ['Break the pair','Move the tick by one call','pair',
        '<p>Open the experiment. Replay until the fusion task accepts the first frame. Watch the camera move from SEND to REPLY. Now let the timer pulse arrive before the second frame.</p>'+
        '<pre>if (id == 0) {\\n    pending = 0;\\n    continue;\\n}</pre>'+
        '<p>Select <b>Swap 2 &amp; 3</b>. The messages are unchanged, but the new order allows the pair to settle before the tick. Select <b>Shortest</b> to see how few calls suffice to lose the ID.</p>'+
        '<h3>Which call erases the last live copy?</h3>', ['MsgSend','The reset on line 23','MsgReply'],1,'The tick carries no receive ID. Clearing pending throws away an unrelated obligation.'],
      ['Repair','Keep the pending request','pair',
        '<p>Return to the failing order. Click <b>Edit</b>, delete just the assignment on line 23 and press <b>Check</b>. Alternatively use <b>Review fix</b> to compare the two versions before applying.</p>'+
        '<pre>if (id == 0) {\\n    continue;\\n}</pre>'+
        '<p>Expect 104 successful schedules and zero failing prefixes. The repair also preserves the original 76 successful schedules. For a service that intentionally cancels an outstanding request, send an explicit <code>MsgError</code> first and design a policy for the unpaired frame.</p>'+
        '<h3>Is one successful replay enough?</h3>', ['Yes','No'],1,'The original has 76 successful schedules. A single green trace can hide the broken order.'],
      ['Transfer','Break a nested wait','cycle',
        '<p>The renderer sends to the indexer. The indexer sends back on another channel before releasing the renderer. Neither task can enter the next receive. Open the nested callback example and find the first send that cannot finish.</p>'+
        '<pre>MsgReply(job, EOK, NULL, 0);\\nMsgSend(preview_co, "A", 2, NULL, 0);</pre>'+
        '<p>Try this reordering if the contract allows early acknowledgement. Check for four passing schedules. If the caller needs a completed thumbnail, redesign the interface to use a separate worker or completion event.</p>'+
        '<h3>What changes when the reply moves?</h3>', ['Only speed','The service contract may change'],1,'A successful IPC check cannot establish what an acknowledgement means to the application.'],
      ['On target','Turn an order into a QNX test','pair',
        '<p>Open the pairing example and leave the timer second. Choose <b>Export → QNX test pair</b>. Extract the ZIP and build both experiments with QNX SDP 8.0 on the host.</p>'+
        '<pre>qcc -Vgcc_ntox86_64 -std=gnu11 -o before before.c\\nqcc -Vgcc_ntox86_64 -std=gnu11 -o after after.c</pre>'+
        '<p>Transfer both programs to a QNX 8.0 x86-64 test target. Run <code>./before 2&gt;before.rlp</code> and <code>./after 2&gt;after.rlp</code>. Both tests release the next producer when the server receives. An exit of 124 means the five-second watchdog fired. A timeout alone is inconclusive.</p>'+
        '<p>In <b>Captures</b>, open each log. Look for a pulse between two positive IDs. After the fix, check for two replies, successful client returns and all four tasks finishing.</p>'+
        '<h3>Which API creates the channel?</h3>', ['ConnectAttach','ChannelCreate'],1,'ConnectAttach creates a connection to an existing channel. The generated test uses a side channel for the connection.'],
      ['Challenge','Fix a display service','pulse',
        '<p>One sensor client and one clock share a channel. The display receives twice and tries to reply to both. Keep both receives, acknowledge the sensor with MsgReply, and let the pulse pass without a reply.</p>'+
        '<textarea id="exercise" spellcheck="false" aria-label="Challenge source"></textarea><div id="grade" role="status"></div>',
        [],0,'']
    ];
    const lab=n===4 && RSGuest?.lesson;
    const [title,h,key,body,answers,correct,why]=lab
      ? ['On target','Who is still waiting?','pair',threadQuestion(lab),[]]
      : lessons[n];
    $('lab').innerHTML='<section class="lesson"><div class="chapters">'+lessons.map((entry,i)=>'<button data-c="'+i+'" class="'+(n===i?'active':'')+'"><span>0'+(i+1)+'</span>'+entry[0]+'</button>').join('')+
      '</div><article><h1>'+h+'</h1>'+body.replaceAll('\\n','\n')+
      '<div class="quiz">'+answers.map((s,i)=>'<button class="outline" data-q="'+i+'">'+s+'</button>').join('')+'</div><p id="answer" aria-live="polite"></p>'+
      '<div class="btns">'+btn(n===5?'Check my fix':lab?'Check threads':'Open experiment '+icon('arrow'),'experiment','primary')+
      (n===5?btn('Hint','hint','outline'):lab?btn('Build &amp; run','buildGuest','outline'):'')+btn(n===5?'Back to start':'Next lesson '+icon('arrow'),'advance','outline')+'</div></article></section>';
    $('lab').querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>lesson(+b.dataset.c));
    $('lab').querySelector('.active').setAttribute('aria-current','step');
    progress.forEach((p,i)=>{if(p.solved)setSolved(i,true)});
    $('lab').querySelector('.active').scrollIntoView({block:'nearest',inline:'nearest'});
    if(n===0){
      contract(!!memory.pulse);
      on('frameTab',()=>contract(memory.pulse=false));
      on('pulseTab',()=>contract(memory.pulse=true));
    }
    const choices=$('lab').querySelectorAll('[data-q]');
    function answerQuiz(i){
      memory.choice=i;
      const ok=i===correct;
      choices.forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.q===i)));
      $('lab').querySelector('.quiz').classList.toggle('right',ok);
      $('answer').textContent=(ok?'Correct. ':'Try again. ')+why;
      setSolved(n,ok);
    }
    choices.forEach(b=>{
      b.setAttribute('aria-pressed','false');
      b.onclick=()=>answerQuiz(+b.dataset.q);
    });
    if(memory.choice!==undefined)answerQuiz(memory.choice);
    on('advance',()=>lesson((n+1)%lessons.length));
    on('experiment',()=>safe(()=>load(sampleBy(key))));
    if(lab)wireThreadQuestion(lab,memory);
    if(n===5){
      const original=sampleBy(key).src;
      const grade=$('grade');
      $('exercise').value=memory.draft??original;
      $('exercise').oninput=()=>{memory.draft=$('exercise').value;grade.replaceChildren();setSolved(n,false)};
      on('hint',()=>{grade.className='';grade.textContent='When key is zero, skip MsgReply. You can put a braced if block around just that call.'});
      on('experiment',()=>{
        const src=$('exercise').value;
        grade.className='retry';
        try{
          const p=C.parse(src), a=C.explore(p,{limit:3000}), originalProgram=C.parse(original);
          const w=R.workload(p);
          if(!w||JSON.stringify(w)!==JSON.stringify(R.workload(originalProgram))){
            grade.textContent='Keep the sensor, clock and both receive calls unchanged. Edit the reply logic.';return;
          }
          if(a.status!=='pass'){grade.textContent=a.findings.length?'Line '+a.findings[0].line+' · '+a.findings[0].message:'Search incomplete. Simplify the loop.';return}
          const schedules=R.orders(p);
          const replies=schedules?.rows.every(row=>C.replay(p,row.schedule).trace.filter(f=>f.event?.op==='reply'&&f.event.client===0).length===1);
          if(!replies){grade.textContent='The protocol terminates. The sensor also needs a successful reply.';return}
          setSolved(n,true);
          grade.className='passed';
          grade.innerHTML='<b>Passed · '+num(a.passed)+' schedules, both input orders.</b> '+btn('Inspect in workbench '+icon('arrow',14),'inspectFix','plain');
          on('inspectFix',()=>safe(()=>load({...sampleBy(key),src},{dirty:true})));
        } catch(e){grade.textContent='Line '+(e.line||1)+' · '+e.message}
      });
      if(memory.solved){
        $('experiment').click();
        $('exercise').scrollTop=$('exercise').scrollHeight;
      }
    }
    window.scrollTo(0,0);
  }
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape' && !$('menu').hidden){closeMenu(true);return}
    if($('modal').open || !$('menu').hidden || $('bench').hidden || showingOrders)return;
    if(editing){if((e.ctrlKey||e.metaKey)&&e.key==='Enter')$('run').click();return}
    if(e.target.matches('input,textarea')||e.altKey||e.ctrlKey||e.metaKey)return;
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();move(at+(e.key==='ArrowRight'?1:-1))}
    if(e.code==='Space'&&!e.target.closest('button')){e.preventDefault();play()}
  });
  function openSection(hash) {
    closeMenu();
    if(/^#slots(?:\/after)?$/.test(hash))return captureView(hash==='#slots'?'before':'after',0,true);
    if(hash==='#codelab'||hash.startsWith('#codelab/')){
      const chapterId=chapters.indexOf(hash.slice('#codelab/'.length));
      return lesson(Math.max(0,chapterId));
    }
    const runLink=/^#(?:host-)?runs(?:\/([1-6])-(before|after))?$/.exec(hash);
    if(runLink||/^#(?:host-)?captures$/.test(hash)){
      example=RSGuest&&!hash.startsWith('#host-')?RSGuest:hostRun;
      if(runLink)return studyView(runLink[1]?(+runLink[1]-1)*2+Number(runLink[2]==='after'):2,null);
      return captureView();
    }
    if(!hash){showBench();draw()}
  }
  const initial=location.hash;
  load(samples[0]);
  if(initial)openSection(initial);
  window.addEventListener('hashchange',()=>openSection(location.hash));
  new ResizeObserver(()=>{if(!$('bench').hidden)draw()}).observe($('stage'));
})();
