/* Each half-edge has a stable identity, independent of geometry. The four
   port directions are spread out cyclically before routing the strands. */
(() => {
  const tau=Math.PI*2, pi=Math.PI;
  const move=(p,a,r)=>({x:p.x+r*Math.cos(a),y:p.y+r*Math.sin(a)});
  const distance=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
  const bearing=(p,q)=>Math.atan2(q.y-p.y,q.x-p.x);
  const xy=p=>p.x.toFixed(2)+','+p.y.toFixed(2);
  const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
  const cubic=([a,b,c,d],t)=>{
    const u=1-t, A=u*u*u,B=3*u*u*t,C=3*t*t*u,D=t*t*t;
    return {x:A*a.x+B*b.x+C*c.x+D*d.x,y:A*a.y+B*b.y+C*c.y+D*d.y};
  };
  function spread(ports) {
    const ordered=ports.slice().sort((a,b)=>a.a-b.a);
    // Project towards a minimum gap between rays without changing rotation.
    for(let k=0;k<24;k++) for(let i=0;i<4;i++){
      const p=ordered[i], q=ordered[(i+1)%4];
      const gap=q.a-p.a+(i===3?tau:0);
      if(gap<1.064){ const d=(1.064-gap)/2; p.a-=d;q.a+=d; }
    }
  }
  function geometry(graph,width,height) {
    const {n,edges}=graph;
    const wide=width>=height;
    const ratio=Math.min(n<5?1.47:graph.points?1.35:2.05,Math.max(1,(wide?width/height:height/width)*.91));
    const minor=Math.sqrt(Math.max(1,n)*.72/ratio)*200, major=minor*ratio;
    const W=wide?major:minor,H=wide?minor:major;
    const nodes=Layout.place(graph,W,H);
    const {curves,radius}=route(graph,nodes,wide);
    if(!graph.points)clearRoutes(graph,nodes,curves,radius);
    // Determine the frame from the visible ink, including the loop extents.
    let x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity;
    function include(p,r){
      x1=Math.min(x1,p.x-r);y1=Math.min(y1,p.y-r);
      x2=Math.max(x2,p.x+r);y2=Math.max(y2,p.y+r);
    }
    nodes.forEach(p=>include(p,radius+4));
    for(const segs of curves) for(const c of segs) for(let j=0;j<=32;j++)include(cubic(c,j/32),6);
    const pad=Math.min(width,height)*.044;
    const scale=Math.min((width-2*pad)/(x2-x1),(height-2*pad)/(y2-y1),Math.max(36,height*.086)/radius);
    const stroke=Math.min(9,7.5/scale);
    const bounds=[(x2+x1-width/scale)/2,(y2+y1-height/scale)/2,width/scale,height/scale];
    const paths=curves.map(segs=>'M'+xy(segs[0][0])+segs.map(c=>'C'+c.slice(1).map(xy).join(' ')).join(''));
    return {nodes,paths,curves,bounds,radius,stroke,scale};
  }

  // Shorten a loop or ease a bend when a neighbouring strand or vertex
  // crowds it. The endpoints and their tangents never change.
  function clearRoutes(graph,nodes,curves,r){
    const sample=segs=>segs.flatMap(c=>Array.from({length:25},(_,k)=>cubic(c,k/24)));
    const lerp=(p,q,t)=>({x:p.x+(q.x-p.x)*t,y:p.y+(q.y-p.y)*t});
    const points=curves.map(sample);
    const dist2=(a,b)=>(a.x-b.x)**2+(a.y-b.y)**2;
    const penetration=(d,req)=>Math.max(0,req-Math.sqrt(d))**2;
    function evaluate(e,test){
      let cost=0;
      for(let i=0;i<nodes.length;i++){
        if(graph.edges[e].includes(i)) continue;
        let best=Infinity;
        for(const p of test) best=Math.min(best,dist2(p,nodes[i]));
        cost+=2*penetration(best,r+33);
      }
      for(let j=0;j<points.length;j++){
        if(e===j||curves[e].length===1&&curves[j].length===1)continue;
        let best=Infinity;
        for(const p of test)for(const q of points[j])best=Math.min(best,dist2(p,q));
        cost+=penetration(best,30);
      }
      return cost;
    }
    const order=curves.map((_,i)=>i).sort((a,b)=>curves[b].length-curves[a].length);
    for(const e of order){
      let error=evaluate(e,points[e]);
      if(error<1)continue;
      const segs=curves[e],center=nodes[graph.edges[e][0]];
      for(const ratio of [.88,.76,.65,.52,.4]){
        let candidate;
        if(segs.length>1){
          if(ratio<.65)break;
          candidate=segs.map((seg,i)=>seg.map((p,j)=>{
            if(!i&&j<2)return lerp(seg[0],p,ratio);
            if(i&&j>1)return lerp(seg[3],p,ratio);
            return lerp(center,p,ratio);
          }));
        }else{
          const [a,b,c,d]=segs[0];
          candidate=[[a,lerp(a,b,ratio),lerp(d,c,ratio),d]];
        }
        const test=sample(candidate);
        const cost=evaluate(e,test)+90*(1-ratio)**2;
        if(cost<error){error=cost;curves[e]=candidate;points[e]=test;}
      }
    }
  }
  function route(graph,nodes,wide){
    const {n,edges}=graph;
    let shortest=220;
    nodes.forEach((v,i)=>{
      v.ports=[];
      for(let j=0;j<i;j++) shortest=Math.min(shortest,distance(nodes[j],v));
    });
    const radius=Math.min(33,shortest*.22);
    const ports=edges.flatMap(([a,b],e)=>[a,b].map((v,i)=>{
      const p={node:nodes[v],id:2*e+i,edge:e};
      p.node.ports.push(p);
      return p;
    }));
    const bundles=new Map(), loops=[];
    edges.forEach(([a,b],e)=>{
      if(a===b){loops.push(e);return;}
      const key=Math.min(a,b)*n+Math.max(a,b);
      if(!bundles.has(key)) bundles.set(key,[]);
      bundles.get(key).push(e);
    });
    for(const group of bundles.values()) group.forEach((e,i)=>{
      const [a,b]=edges[e],p=ports[2*e],q=ports[2*e+1];
      const t=bearing(p.node,q.node);
      const offset=(i-(group.length-1)/2)*(a<b?1:-1)*(group.length===2?.55:1.02);
      p.a=wrap(t+offset);q.a=wrap(t+pi-offset);
      p.lanes=q.lanes=group.length;
    });
    // Put loops into the largest open wedge, away from adjacent strands.
    for(const e of loops){
      const p=ports[e*2],q=ports[e*2+1];
      const rays=p.node.ports.filter(t=>t.a!==undefined).map(t=>t.a).sort((a,b)=>a-b);
      let best=-1, center=wide?0:pi/2;
      for(let j=0;j<rays.length;j++){
        const end=j+1<rays.length?rays[j+1]:rays[0]+tau;
        if(end-rays[j]>best){best=end-rays[j];center=(end+rays[j])/2;}
      }
      p.a=wrap(center-.83);q.a=wrap(center+.83);
    }
    nodes.forEach(p=>spread(p.ports));
    ports.forEach(p=>p.tip=move(p.node,p.a,radius));
    const curves=edges.map(([a,b],e)=>{
      const p=ports[2*e],q=ports[2*e+1];
      if(a===b){
        const t=p.a+wrap(q.a-p.a)/2;
        const L=n===1?138:Math.min(119,shortest*.68);
        const mid=move(p.node,t,L);
        return [[p.tip,move(p.tip,p.a,L*.63),move(mid,t-pi/2,L*.54),mid],
                [mid,move(mid,t+pi/2,L*.54),move(q.tip,q.a,L*.63),q.tip]];
      }
      const d=distance(p.node,q.node);
      const handle=(u,v)=>{
        const angle=Math.abs(wrap(u.a-bearing(u.node,v.node)));
        const amount=(p.lanes>1?.37:.32)*d-radius*.66;
        // Keep long strands close to the crossing positions planned by Layout.
        const limit=n>15?45:149;
        return move(u.tip,u.a,Math.max(16,Math.min(limit,amount*(1+Math.min(.4,angle*.39)))));
      };
      return [[p.tip,handle(p,q),handle(q,p),q.tip]];
    });
    return {curves,radius};
  }
  function link(p,q,r){
    const len=r*(.48+.18*(1-Math.cos(p.a-q.a)));
    return 'M'+xy(move(p.node,p.a,r+1))+'C'+xy(move(p.node,p.a,r-len))+' '+
      xy(move(q.node,q.a,r-len))+' '+xy(move(q.node,q.a,r+1));
  }
  const attrs=(color,idx)=>'stroke="'+color+'" data-color="'+idx+'"';
  function render(g,states,colors,palette,clicked=-1){
    const {nodes,paths,radius:r,stroke:w,scale}=g;
    const paint=e=>attrs(palette[colors[e]],colors[e]);
    let html='<g fill="none" stroke-linejoin="round" stroke-linecap="round">';
    for(let e=0;e<paths.length;e++){
      const d=paths[e];
      html+='<path d="'+d+'" stroke="var(--paper)" stroke-width="'+(2.46*w)+'"/>'+
        '<path class="edge" d="'+d+'" '+paint(e)+' stroke-width="'+w+'"/>';
    }
    html+='</g>';
    nodes.forEach(({x,y,ports},v)=>{
      const state=states[v],e=ports[0].edge,c=palette[colors[e]];
      const label='Vertex '+(v+1)+(state?', pairing '+state:', joined');
      html+='<g class="vertex" data-v="'+v+'" tabindex="0" role="button" aria-label="'+label+'">'+
        '<circle class="rim" cx="'+x+'" cy="'+y+'" r="'+(r+4)+'"/>'+
        '<g class="node'+(v===clicked?' switched':'')+'">'+
        '<circle class="shell" cx="'+x+'" cy="'+y+'" r="'+r+'" fill="var(--junction)" stroke="'+(state?'#516480':c)+'" stroke-width="'+(state?2:Math.min(5,w*.62))+'"/>';
      if(state){
        const i=state===1?2:1;
        for(const [a,b] of [[0,state],[i,i^state]]){
          const d=link(ports[a],ports[b],r);
          html+='<path fill="none" d="'+d+'" stroke="var(--junction)" stroke-width="'+w*2.35+'"/>'+
            '<path class="join" fill="none" d="'+d+'" '+paint(ports[a].edge)+' stroke-width="'+w+'" stroke-linecap="round"/>';
        }
      } else {
        html+='<circle class="spot" cx="'+x+'" cy="'+y+'" r="'+(r*.42)+'" fill="'+c+'" data-color="'+colors[e]+'"/>';
      }
      html+='</g><circle cx="'+x+'" cy="'+y+'" r="'+Math.min(Math.max(r+6,21/scale),r/.44)+'" fill="transparent"/></g>';
    });
    return html;
  }
  globalThis.Drawing={geometry,render,route};
})();
