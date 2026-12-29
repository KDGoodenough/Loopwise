(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const board=$('board'),stage=$('stage'),guide=$('guide');
  const buildQuery = new URL(document.currentScript.src).search;
  const library=$('library'), catalog=$('catalog');
  let selected=0;
  // A simple 4-regular graph has at most floor(2n/3) circuits.
  const palette=['#849aff','#45d1b4','#ff8968','#d497ff','#efc367','#54c1ed','#fc82b6','#a2d571',
    '#e4a393','#72e6d9','#aa9cff','#f4e97f','#ff697f','#6ab58a','#d7dfee','#e677ec'];
  const query=new URLSearchParams(location.search);
  const requested=Number(query.get('n'));
  let size=Number.isInteger(requested)&&requested>=1&&requested<=Engine.MAX_VERTICES?requested:8;
  let graph,geo,solution,components,past=[],future=[],frame,mode='random',randomFrame,fixedFrame;
  let hold,press,sound=false,ctx,job,idleWorker;
  const cache=new WeakMap();
  function ping(win=false){
    if(!sound||!window.AudioContext)return;
    try{
      ctx ||=new AudioContext();
      if(ctx.state==='suspended')ctx.resume();
      const tone=ctx.createOscillator(),gain=ctx.createGain(),t=ctx.currentTime;
      // Soft sine tap with a short fade-in and a longer release.
      const duration=win ? .44 : .18;
      tone.type='sine';
      tone.frequency.setValueAtTime(win ? 365 : 330,t);
      tone.frequency.exponentialRampToValueAtTime(win ? 525 : 235,t+(win ? .19 : .09));
      gain.gain.setValueAtTime(0,t);
      gain.gain.linearRampToValueAtTime(win ? .019 : .015,t+.013);
      gain.gain.exponentialRampToValueAtTime(.00001,t+duration);
      tone.connect(gain);gain.connect(ctx.destination);tone.start();tone.stop(t+duration+.01);
    }catch{}
  }
  $('sound').onclick=()=>{
    sound=!sound;
    $('sound').querySelector('use').setAttribute('href',sound?'#volume':'#mute');
    $('sound').setAttribute('aria-label',$('sound').title=(sound?'Mute':'Enable')+' sound');
    ping();
  };
  function colorize(groups,prev){
    const colors=Array(graph.edges.length),used=new Set();
    if(prev){
      const matches=[];
      groups.forEach((g,i)=>{
        const tally=new Map();
        for(const e of g)tally.set(prev[e],1+(tally.get(prev[e])||0));
        for(const [color,count] of tally)matches.push({color,count,i});
      });
      // Keep the larger remnant of a split in its original colour.
      for(const {color,i} of matches.sort((a,b)=>b.count-a.count)){
        if(used.has(color)||colors[groups[i][0]]!==undefined)continue;
        groups[i].forEach(e=>colors[e]=color);used.add(color);
      }
    }
    for(const g of groups){
      if(colors[g[0]]!==undefined)continue;
      let c=0;while(used.has(c))c++;
      g.forEach(e=>colors[e]=c);used.add(c);
    }
    return colors;
  }
  function blank(){return {states:Array(graph.n).fill(0),colors:Array(graph.edges.length).fill(0)}}
  const won=()=>components.length===solution?.max&&!frame.states.includes(0);
  function measure(ready=false){
    const w=stage.clientWidth,h=stage.clientHeight;
    if(!w||!h||(!geo&&job&&!ready))return;
    const cached=cache.get(graph);
    if(cached?.width===w&&cached.height===h){
      if(geo===cached.geo)return;
      geo=cached.geo;
    }else{
      geo=Drawing.geometry(graph,w,h);
      cache.set(graph,{geo,width:w,height:h,solution});
    }
    board.setAttribute('viewBox',geo.bounds.join(' '));
    draw();
  }
  function draw(clicked=-1){
    const active=document.activeElement?.dataset?.v;
    board.dataset.trace='';
    board.innerHTML=Drawing.render(geo,frame.states,frame.colors,palette,clicked);
    if(active!==undefined)board.querySelector('[data-v="'+active+'"]')?.focus({preventScroll:true});
  }
  function score(){
    $('count').textContent=components.length;
    $('target').textContent=solution?.max??'…';
    $('target').title=solution?'Maximum number of circuits':'Computing the maximum';
    $('scoreLabel').textContent=frame.states.includes(0)?'Components':'Circuits';
    const swatches=components.map(g=>frame.colors[g[0]]).sort((a,b)=>a-b);
    $('progress').classList.toggle('computing',!solution);
    $('progress').innerHTML=Array.from({length:solution?.max??1},(_,i)=>
      '<span style="background:'+(solution&&i<components.length?palette[swatches[i]]:'var(--track)')+'"></span>').join('');
    const notice=$('notice');
    notice.hidden=!won();
    if(won())notice.innerHTML='<svg><use href="#trophy"/></svg>Optimal! '+solution.max+' circuits';
  }
  function refresh(clicked=-1){
    components=Engine.components(graph,frame.states);
    score();
    $('back').disabled=!past.length;$('forward').disabled=!future.length;
    $('restart').disabled=!frame.states.some(Boolean);
    if(geo)draw(clicked);
  }
  function reveal(){
    board.classList.remove('deal');
    measure(true);
    stage.classList.remove('waiting');
    // Show expensive boards at full opacity on the first frame.
    if(graph.n<=15){
      void board.clientWidth;
      board.classList.add('deal');
    }
  }
  function prepare(g){
    const width=stage.clientWidth,height=stage.clientHeight;
    const fallback=()=>{
      if(graph!==g)return;
      job?.terminate();
      job=null;
      solution??=Engine.solve(g);
      score();
      reveal();
      if(cache.has(g))cache.get(g).solution=solution;
    };
    if(solution||g.n<9||!window.Worker||!width||!height){fallback();return}
    stage.classList.add('waiting');
    try{
      // Reuse a finished worker so the next puzzle can start immediately.
      // load() still terminates an unfinished job when the player skips it.
      const current=idleWorker||new Worker('puzzle-worker.js'+buildQuery);
      idleWorker=null;job=current;
      current.onerror=e=>{if(current===job){e.preventDefault();fallback()}};
      current.onmessage=({data})=>{
        if(job!==current||graph!==g)return;
        if(data.geo){
          cache.set(g,{geo:data.geo,width,height});
          reveal();
        }else{
          solution={max:data.max};
          if(cache.has(g))cache.get(g).solution=solution;
          score();
          current.onerror=current.onmessage=null;
          job=null;idleWorker=current;
        }
      };
      current.postMessage({graph:g,width,height});
    }catch{fallback()}
  }
  function load(g,saved){
    cancelPress();
    job?.terminate();job=null;
    board.replaceChildren();
    graph=g;
    solution=g.max!==undefined?{max:g.max}:cache.get(g)?.solution;
    past=saved?.past||[];future=saved?.future||[];frame=saved?.frame||blank();
    geo=null;
    $('size').value=size;
    $('smaller').disabled=size===1;$('larger').disabled=size===Engine.MAX_VERTICES;
    refresh();prepare(g);
  }
  function start(){load(Engine.random(size));ping()}
  function setMode(next){
    if(mode===next)return;
    const saved={graph,past,future,frame};
    if(mode==='random')randomFrame=saved;else fixedFrame=saved;
    mode=next;
    const random=mode==='random';
    $('sizeControl').hidden=!random;$('choices').hidden=random;
    $('random').setAttribute('aria-pressed',random);$('fixedMode').setAttribute('aria-pressed',!random);
    $('new').querySelector('span').textContent=random?'New graph':'Next graph';
    $('new').querySelector('use').setAttribute('href',random?'#shuffle':'#fixed');
    const prev=random?randomFrame:fixedFrame;
    load(prev?.graph||Engine.fixed[selected],prev);
    if(!random)updateChoice();
  }
  function move(v,state){
    if(frame.states[v]===state)return;
    const states=frame.states.slice();states[v]=state;
    past.push(frame);future=[];
    frame={states,colors:colorize(Engine.components(graph,states),frame.colors)};
    const wasWon=won();
    refresh(v);ping(!wasWon&&won());
  }
  function toggle(v){move(v,frame.states[v]%3+1)}
  function history(from,to){
    if(!from.length)return;
    to.push(frame);frame=from.pop();refresh();ping();
  }
  $('back').onclick=()=>history(past,future);
  $('forward').onclick=()=>history(future,past);
  $('restart').onclick=()=>{past.push(frame);frame=blank();future=[];refresh();ping()};
  function cancelPress(){clearTimeout(hold);press=null}
  const vertex=e=>e.target.closest('[data-v]');
  board.addEventListener('pointerdown',e=>{
    cancelPress();
    const el=vertex(e);if(!el||e.button!==0)return;
    const v=+el.dataset.v;
    press={v,x:e.clientX,y:e.clientY,id:e.pointerId};
    if(e.pointerType!=='mouse'){
      hold=setTimeout(()=>{cancelPress();move(v,0)},490);
    }
  });
  board.addEventListener('pointerup',e=>{
    const v=press?.v,id=press?.id;cancelPress();
    if(v!==undefined&&e.pointerId===id&&+vertex(e)?.dataset.v===v)toggle(v);
  });
  board.addEventListener('pointercancel',cancelPress);
  board.addEventListener('pointerleave',cancelPress);
  board.addEventListener('contextmenu',e=>{
    e.preventDefault();cancelPress();
    const el=vertex(e);if(el)move(+el.dataset.v,0);
  });
  board.addEventListener('click',e=>{
    const el=vertex(e);
    if(el&&e.detail===0)toggle(+el.dataset.v);
  });
  function trace(color){
    if(board.dataset.trace===color)return;
    board.dataset.trace=color;
    board.querySelectorAll('[data-color]').forEach(p=>p.style.opacity=(!color||p.dataset.color===color)?'1':'.22');
  }
  board.addEventListener('pointermove',e=>{
    if(press&&Math.hypot(press.x-e.clientX,press.y-e.clientY)>12)cancelPress();
    if(e.pointerType==='mouse'&&components.length>1)trace(e.target.classList.contains('edge')?e.target.dataset.color:'');
  });
  board.addEventListener('pointerleave',()=>trace(''));
  document.addEventListener('keydown',e=>{
    if(guide.open||library.open)return;
    const el=vertex(e),key=e.key.toLowerCase();
    if(el&&[' ','enter','backspace','delete'].includes(key)){
      e.preventDefault();
      if(key==='delete'||key==='backspace'||e.shiftKey)move(+el.dataset.v,0);
      else toggle(+el.dataset.v);
      return;
    }
    if((e.ctrlKey||e.metaKey)&&(key==='z'||key==='y')){
      e.preventDefault();$(e.shiftKey||key==='y'?'forward':'back').click();
    }else if(!e.altKey&&!e.ctrlKey&&!e.metaKey){
      if(key==='r')$('restart').click();
    }
  });
  // Render the actual fixed layouts at reduced scale. All puzzles live
  // together in Engine.fixed, including their precomputed maxima.
  function thumbnail(g){
    const {paths,nodes,bounds,radius}=Drawing.geometry(g,180,138);
    const lines=paths.map(d=>'<path d="'+d+'" stroke="currentColor" stroke-width="1.25" vector-effect="non-scaling-stroke"/>').join('');
    const dots=nodes.map(p=>'<circle cx="'+p.x+'" cy="'+p.y+'" r="'+radius*.84+'" fill="currentColor"/>').join('');
    return '<svg viewBox="'+bounds.join(' ')+'" aria-hidden="true" fill="none">'+lines+dots+'</svg>';
  }
  function updateChoice(){
    const g=Engine.fixed[selected];
    $('selectedName').textContent=g.name+' · '+g.n;
    $('preset').setAttribute('aria-label','Choose a fixed graph, currently '+g.name);
    Array.from(catalog.children).forEach((el,i)=>el.setAttribute('aria-current',String(i===selected&&mode==='fixed')));
  }
  function choose(i){
    if(mode!=='fixed')setMode('fixed');
    if(i!==selected){selected=i;load(Engine.fixed[i]);}
    updateChoice();
    library.close();
  }
  function browse(){
    if(!catalog.children.length){
      $('total').textContent=Engine.fixed.length;
      Engine.fixed.forEach((g,i)=>{
        const btn=document.createElement('button');
        btn.innerHTML=thumbnail(g)+'<span></span>';
        const label=btn.querySelector('span');
        label.textContent=g.name;
        const sub=document.createElement('small');
        sub.textContent=g.n+' vertices';
        label.append(sub);
        btn.onclick=()=>choose(i);
        catalog.append(btn);
      });
    }
    updateChoice();
    library.showModal();
    library.scrollTop=0;
  }
  $('closeLibrary').onclick=()=>library.close();
  library.onclick=e=>{
    const r=library.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)library.close();
  };
  $('fixedMode').onclick=$('preset').onclick=browse;
  $('random').onclick=()=>setMode('random');
  $('new').onclick=()=>{
    if(mode==='random')start();
    else choose((selected+1)%Engine.fixed.length);
  };
  for(let n=1;n<=Engine.MAX_VERTICES;n++)$('size').add(new Option(n,n));
  $('size').onchange=()=>{size=Number($('size').value);start()};
  $('larger').onclick=()=>{size++;start()};
  $('smaller').onclick=()=>{size--;start()};
  $('instructions').onclick=()=>guide.showModal();
  $('dismiss').onclick=$('play').onclick=()=>guide.close();
  guide.onclick=e=>{
    const r=guide.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)guide.close();
  };
  const n={x:0,y:0};
  n.ports=Array.from({length:4},(_,i)=>({a:Math.PI*(.25+i*.5),edge:i,node:n}));
  $('examples').innerHTML=[0,1,2,3].map(state=>{
    const colors=[0,1,1,1];colors[state]=0;
    if(!state)colors.fill(0);
    const paths=['M15 15L32 32','M-15 15L-32 32','M-15 -15L-32 -32','M15 -15L32 -32'];
    return '<svg viewBox="-36 -36 72 72">'+Drawing.render({nodes:[n],paths,radius:22,stroke:5,scale:1},[state],colors,palette).replace('tabindex="0"','')+'</svg>';
  }).join('');
  load(Engine.random(size));
  if(query.has('fixed'))browse();
  let timer;
  new ResizeObserver(()=>{clearTimeout(timer);timer=setTimeout(measure,75)}).observe(stage);
})();
