/* tvshift.js -- M3ED dashboard, Sequence explorer: "offset" trajectory view (same as the LunarNav page).
   The chosen trajectory (ground truth or estimate) is drawn a second time, shifted beside / above it (or along an axis),
   and every loop is a link from its OLD keyframe on the trajectory to its NEW keyframe on the shifted copy:
     - true loops (GT): for every PGLS-mono keyframe the best earlier keyframe >= 10 s older passing the GT label
       (P >= 0.5 default, F >= 0.3, V_min >= 0.3), from pglsmono/data/<seq>/gt.js
     - detected / applied pairs of the configuration (TP green, FP red), with filters
   plus a "loops >= x s apart" slider (both views). Loaded after the main script; replaces drawTraj / computeBounds. */
(function(){
  if(typeof drawTraj!=="function" || !document.getElementById("cvTraj")) return;
  const TV={mode:"overlay", src:"gt", axis:"auto", amt:null, minDt:0, lab:"P"};
  const TH={P:0.5,F:0.3,V:0.3};
  try{ const s=JSON.parse(localStorage.getItem("m3edTv")||"{}"); ["mode","src","axis","lab"].forEach(k=>{ if(s[k]) TV[k]=s[k]; }); }catch(e){}
  const save=()=>{ try{ localStorage.setItem("m3edTv",JSON.stringify({mode:TV.mode,src:TV.src,axis:TV.axis,lab:TV.lab})); }catch(e){} };

  // ---------------------------------------------------------------- controls (a row under the trajectory controls)
  const row=document.createElement("div"); row.className="ctl"; row.id="tvRow";
  const inp="background:var(--panel2,#1c2128);color:var(--text,#c9d1d9);border:1px solid var(--line,#30363d);border-radius:6px;padding:2px 6px";
  row.innerHTML=`<label title="overlay: as before. offset: the chosen trajectory is drawn again, shifted, and every loop is a link from its old keyframe on the trajectory to its new keyframe on the copy">trajectory view
      <select id="tvMode"><option value="overlay">overlay</option><option value="offset">offset (loops link the trajectory and its shifted copy)</option></select></label>
    <span id="tvOpts">copy of <select id="tvSrc"><option value="gt">ground truth</option><option value="est">estimate</option></select>
      shift <select id="tvAxis"><option value="auto">auto</option><option value="x">x</option><option value="y">y</option><option value="z">z</option></select>
      by <input id="tvAmt" type="number" step="1" placeholder="auto" style="width:64px;${inp}"> m</span>
    <label title="true loops from the ground truth: for every keyframe the best earlier keyframe (at least 10 s older) passing the label"><input type="checkbox" id="lGt" checked> true loops (GT)
      <select id="tvLab"><option value="P">P &ge; 0.5</option><option value="F">F &ge; 0.3</option><option value="V">V_min &ge; 0.3</option></select></label>
    <span class="k">pairs:</span>
    <label><input type="checkbox" id="lApp" checked> applied</label>
    <label><input type="checkbox" id="lTp" checked> <span class="tp">TP</span></label>
    <label><input type="checkbox" id="lFp" checked> <span class="fp">FP</span></label>
    <label><input type="checkbox" id="lNa" checked> unlabelled</label>
    <label title="show only loops whose two keyframes are at least this many seconds apart (true loops and pairs, both views)">loops &ge; <input type="range" id="tvDt" min="0" max="300" step="1" value="0" style="width:120px;vertical-align:middle"> <b id="tvDtLab">0</b> s apart</label>
    <span class="k" id="tvNote"></span>`;
  const anchor=document.getElementById("plane").closest(".ctl"); anchor.after(row);
  const $$=id=>document.getElementById(id);
  $$("tvMode").value=TV.mode; $$("tvSrc").value=TV.src; $$("tvAxis").value=TV.axis; $$("tvLab").value=TV.lab;
  const showOpts=()=>{ $$("tvOpts").style.display=TV.mode==="offset"?"":"none"; };
  showOpts();
  const refit=()=>{ bounds=null; if(D&&C){ computeBounds(); renderAll(); } };
  $$("tvMode").onchange=e=>{ TV.mode=e.target.value; showOpts(); save(); refit(); };
  $$("tvSrc").onchange=e=>{ TV.src=e.target.value; save(); refit(); };
  $$("tvAxis").onchange=e=>{ TV.axis=e.target.value; save(); refit(); };
  $$("tvAmt").oninput=e=>{ const v=parseFloat(e.target.value); TV.amt=isFinite(v)?v:null; refit(); };
  $$("tvLab").onchange=e=>{ TV.lab=e.target.value; save(); if(D&&C) renderAll(); };
  $$("tvDt").oninput=e=>{ TV.minDt=+e.target.value; $$("tvDtLab").textContent=e.target.value; if(D&&C) renderAll(); };
  ["lGt","lApp","lTp","lFp","lNa"].forEach(id=>$$(id).onchange=()=>{ if(D&&C) renderAll(); });

  // ---------------------------------------------------------------- GT true loops from the PGLS-mono ground truth
  const GTL={}, busy={};
  function loadScript(src){ return new Promise(r=>{ const s=document.createElement("script"); s.src=src; s.onload=()=>r(true); s.onerror=()=>r(false); document.head.appendChild(s); }); }
  async function ensureGt(seq){
    if(GTL[seq]||busy[seq]) return; busy[seq]=true; $$("tvNote").textContent="loading true loops …";
    if(!(window.PGM&&window.PGM[seq])) await loadScript(`pglsmono/data/${seq}.js?tv=1`);
    const P=window.PGM&&window.PGM[seq]; const key=seq+"|gt";
    await loadScript(`pglsmono/data/${seq}/gt.js?tv=1`);
    const raw=window.PGMV&&window.PGMV[key];
    if(!P||!raw){ GTL[seq]={none:true}; $$("tvNote").textContent="no PGLS-mono ground truth for this sequence"; return; }
    const dec=s=>{ const b=atob(s), u=new Uint8Array(b.length); for(let i=0;i<b.length;i++) u[i]=b.charCodeAt(i); return u; };
    const M={P:dec(raw.P),F:dec(raw.F),V:dec(raw.V)}, t=P.t, n=t.length, base=(P.t0||0)-(D&&D.offset||0);
    const out={};
    for(const ch of ["P","F","V"]){ const ti=[], tj=[], m=M[ch], th=TH[ch];
      for(let k=1;k<n;k++){ const o=k*(k-1)/2; let best=-1, bv=-1;
        for(let j=0;j<k;j++){ if(t[k]-t[j]<10) break; const q=m[o+j]; if(q===255) continue; const v=q/250; if(v>=th && v>bv){bv=v;best=j;} }
        if(best>=0){ ti.push(base+t[k]); tj.push(base+t[best]); } }
      out[ch]={ti,tj}; }
    GTL[seq]=out; $$("tvNote").textContent=""; if(D&&C&&S.seq===seq) renderAll();
  }

  // ---------------------------------------------------------------- the shifted copy
  function copyXf(){
    if(TV.mode!=="offset") return null;
    const ax=S.plane[0], ay=S.plane[1], SRC=TV.src==="est"?C.final:D.gt, user=TV.amt!==null&&isFinite(TV.amt);
    let dx=0,dy=0,d,how;
    if(TV.axis==="auto"){        // beside or above, in the view as drawn, whichever leaves the plot larger
      const th=S.theta||0, ct=Math.cos(th), st=Math.sin(th); let u0=1e9,u1=-1e9,v0=1e9,v1=-1e9;
      for(let i=0;i<SRC.t.length;i++){ const x=SRC[ax][i], y=SRC[ay][i]; if(!isFinite(x)||!isFinite(y)) continue;
        const u=x*ct+y*st, v=-x*st+y*ct; u0=Math.min(u0,u);u1=Math.max(u1,u);v0=Math.min(v0,v);v1=Math.max(v1,v); }
      const Lu=Math.max(0.5,u1-u0), Lv=Math.max(0.5,v1-v0), cv=$$("cvTraj"), W=cv.clientWidth||1000, H=cv.clientHeight||300;
      const side=Math.min(W/(2.15*Lu),H/Lv)>=Math.min(W/Lu,H/(2.15*Lv));
      d=user?TV.amt:1.15*(side?Lu:Lv); [dx,dy]=side?[ct*d,st*d]:[-st*d,ct*d]; how=side?"to the right":"upwards";
    } else {
      const A=TV.axis; let lo=1e9,hi=-1e9; for(const v of SRC[A]){ if(isFinite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v);} }
      d=user?TV.amt:Math.max(1,1.15*(hi-lo)); if(A===ax) dx=d; else if(A===ay) dy=d; how=(A===ax||A===ay)?`along ${A}`:`along ${A} (not in this view: pick another axis or view)`;
    }
    return {f:(x,y)=>[x+dx,y+dy], txt:`copy of the ${TV.src==="est"?"estimate":"ground truth"} ${fx(d,1)} m ${how}`};
  }

  window.computeBounds=function(){
    const ax=S.plane[0], ay=S.plane[1]; const pts=[];
    const add=(p,f)=>{for(let i=0;i<p.t.length;i+=2){ const q=f?f(p[ax][i],p[ay][i]):[p[ax][i],p[ay][i]]; pts.push(q);} };
    add(D.gt); add(C.final); if($("cOpen").checked) add(C.open);
    let th=0;
    if($("cRot").checked && pts.length>3){
      let mx=0,my=0; pts.forEach(q=>{mx+=q[0];my+=q[1]}); mx/=pts.length; my/=pts.length;
      let sxx=0,syy=0,sxy=0; pts.forEach(q=>{const a=q[0]-mx,b=q[1]-my; sxx+=a*a; syy+=b*b; sxy+=a*b;});
      th=0.5*Math.atan2(2*sxy,sxx-syy);
    }
    S.theta=th; const ct=Math.cos(th), st=Math.sin(th);
    const X=copyXf(); if(X) add(TV.src==="est"?C.final:D.gt, X.f);
    let u0=1e9,u1=-1e9,v0=1e9,v1=-1e9;
    pts.forEach(q=>{const u=q[0]*ct+q[1]*st, v=-q[0]*st+q[1]*ct; u0=Math.min(u0,u);u1=Math.max(u1,u);v0=Math.min(v0,v);v1=Math.max(v1,v);});
    const mu=(u1-u0)*0.04+0.3, mv=(v1-v0)*0.04+0.3; bounds=[u0-mu,u1+mu,v0-mv,v1+mv];
    S.view={z:1,px:0,py:0};
  };

  let lastSeq=null;
  window.drawTraj=function(){
    const [c,W,H]=setupCanvas($("cvTraj")); c.clearRect(0,0,W,H);
    if(!D||!C) return; if(!bounds) computeBounds();
    if(S.seq!==lastSeq){ lastSeq=S.seq; const dt=$$("tvDt"); dt.max=Math.ceil(D.duration); if(+dt.value>+dt.max){ dt.value=dt.max; TV.minDt=+dt.max; $$("tvDtLab").textContent=dt.max; } }
    if($$("lGt").checked && !GTL[S.seq]) ensureGt(S.seq);
    const ax=S.plane[0], ay=S.plane[1], pad=12, ct=Math.cos(S.theta), st=Math.sin(S.theta);
    const bw=bounds[1]-bounds[0], bh=bounds[3]-bounds[2];
    const stretch=$("cStretch").checked;
    let sx=(W-2*pad)/bw, sy=(H-2*pad)/bh;
    if(!stretch){ sx=sy=Math.min(sx,sy); }
    const V=S.view, cx=W/2, cy=H/2, mu=(bounds[0]+bounds[1])/2, mv=(bounds[2]+bounds[3])/2;
    const SC=(x,y)=>{const u=x*ct+y*st, v=-x*st+y*ct; return [cx+V.px+V.z*sx*(u-mu), cy+V.py-V.z*sy*(v-mv)];};
    S.sc=SC;
    const X=copyXf(), CP=X?(x,y)=>{const q=X.f(x,y); return SC(q[0],q[1]);}:null;
    const poly=(p,tmax,style,w,dash,F)=>{ F=F||SC;
      c.beginPath(); let started=false;
      for(let i=0;i<p.t.length;i++){ if(p.t[i]>tmax) break; const q=F(p[ax][i],p[ay][i]); if(!started){c.moveTo(q[0],q[1]);started=true}else c.lineTo(q[0],q[1]);}
      const e=posAt(p,tmax,ax,ay); if(started&&e&&tmax<p.t[p.t.length-1]){const q=F(e[0],e[1]); c.lineTo(q[0],q[1]);}
      c.strokeStyle=style;c.lineWidth=w;c.setLineDash(dash||[]);c.stroke();c.setLineDash([]);
    };
    const t = isFinite(S.t)? S.t : D.duration;
    poly(D.gt, 1e9, "rgba(201,209,217,.18)", 1.5);
    poly(D.gt, t, "#c9d1d9", 2.2);
    if($("cOpen").checked) poly(C.open, t, "rgba(140,151,166,.7)", 1.2, [4,4]);
    const est=estPath(C,t), j=activeOpt(C,t);
    if($("cGhost").checked && j>=0){
      const age = t - C.opts[j].t, win = D.duration*0.06+3;
      if(age<=win) poly(C.opts[j].before, C.opts[j].t, "#f0883e", 2, [6,4]);
    }
    poly(est, t, "#58a6ff", 2.6);
    // the shifted copy
    const SRCP = TV.src==="est" ? est : D.gt;
    if(CP){ poly(SRCP, 1e9, "rgba(201,209,217,.14)", 1.2, null, CP); poly(SRCP, t, TV.src==="est"?"rgba(88,166,255,.8)":"rgba(201,209,217,.8)", 1.8, null, CP); }
    // links: old keyframe on the trajectory -> new keyframe on the copy (overlay: both ends on the trajectory)
    const linkPath = CP ? SRCP : est, F2 = CP || SC;
    const seg=(path,to,tn,F2_)=>{const a=posAt(path,to,ax,ay), b=posAt(path,tn,ax,ay); return (a&&b)?[SC(a[0],a[1]),(F2_||SC)(b[0],b[1])]:null;};
    const GL=GTL[S.seq]&&GTL[S.seq][TV.lab];
    let nGt=0;
    if(GL && $$("lGt").checked){
      c.strokeStyle=CP?"rgba(63,185,80,.35)":"rgba(63,185,80,.25)"; c.lineWidth=1;
      const gpath = CP ? SRCP : D.gt;
      for(let i=0;i<GL.ti.length;i++){ if(GL.ti[i]>t) break; if(GL.ti[i]-GL.tj[i]<TV.minDt) continue;
        const sg=seg(gpath,GL.tj[i],GL.ti[i],CP||SC); if(!sg) continue; nGt++;
        c.beginPath(); c.moveTo(sg[0][0],sg[0][1]); c.lineTo(sg[1][0],sg[1][1]); c.stroke(); }
    }
    const P=pairsOf(C), sel=(filteredPairs()[S.pairIdx]||null), showRej=$("cRej").checked;
    const shown=p=> (p.ok? $$("lApp").checked : showRej) && (p.t-p.to>=TV.minDt) && !(p.tp===1&&!$$("lTp").checked) && !(p.tp===0&&!$$("lFp").checked) && !(p.tp!==0&&p.tp!==1&&!$$("lNa").checked);
    let nP=0;
    const drawPair=(p,hl)=>{
      if(!hl && !shown(p)) return; const sg=seg(linkPath,p.to,p.t,F2); if(!sg) return; if(!hl) nP++;
      const col = p.ok ? (p.tp===0?"#f85149":(p.tp===1?"#3fb950":"#9aa5b1")) : (p.tp===0?"rgba(248,81,73,.55)":p.tp===1?"rgba(63,185,80,.55)":"rgba(150,160,172,.8)");
      c.beginPath(); c.moveTo(sg[0][0],sg[0][1]); c.lineTo(sg[1][0],sg[1][1]);
      c.strokeStyle=col; c.lineWidth=hl?3.5:(p.ok?1.8:1); c.setLineDash(p.ok?[]:[3,3]); c.stroke(); c.setLineDash([]);
      if(p.ok||hl){ c.fillStyle=col; for(const q of sg){c.beginPath();c.arc(q[0],q[1],hl?4.5:2.8,0,7);c.fill();} }
    };
    for(const p of P){ if(p.t>t) break; if(p!==sel) drawPair(p,false); }
    if(sel && sel.t<=t){
      const sg=seg(linkPath,sel.to,sel.t,F2);
      if(sg){ c.beginPath(); c.moveTo(sg[0][0],sg[0][1]); c.lineTo(sg[1][0],sg[1][1]); c.strokeStyle="rgba(255,255,255,.85)"; c.lineWidth=6; c.stroke(); }
      drawPair(sel,true);
    }
    // current positions + start
    const pe=posAt(est,t,ax,ay), pg=posAt(D.gt,t,ax,ay);
    if(pg){const q=SC(pg[0],pg[1]);c.fillStyle="#c9d1d9";c.beginPath();c.arc(q[0],q[1],5,0,7);c.fill();}
    if(pe){const q=SC(pe[0],pe[1]);c.fillStyle="#58a6ff";c.strokeStyle="#fff";c.lineWidth=1.5;c.beginPath();c.arc(q[0],q[1],5,0,7);c.fill();c.stroke();}
    if(CP){ const ps=posAt(SRCP,t,ax,ay); if(ps){ const q=CP(ps[0],ps[1]); c.fillStyle=TV.src==="est"?"#58a6ff":"#c9d1d9"; c.beginPath(); c.arc(q[0],q[1],4,0,7); c.fill(); } }
    const q0=SC(D.gt[ax][0],D.gt[ay][0]); c.fillStyle="#3fb950"; c.fillRect(q0[0]-4,q0[1]-4,8,8);
    c.fillStyle="#8c97a6"; c.font="11px system-ui"; c.fillText("start",q0[0]+7,q0[1]-6);
    const mpp=1/(V.z*sx); const L=niceLen(mpp*90), px=L/mpp;
    c.strokeStyle="#c9d1d9"; c.lineWidth=2; c.beginPath(); c.moveTo(12,H-14); c.lineTo(12+px,H-14); c.moveTo(12,H-18); c.lineTo(12,H-10); c.moveTo(12+px,H-18); c.lineTo(12+px,H-10); c.stroke();
    c.fillStyle="#c9d1d9"; c.fillText((L>=1?L.toFixed(0):L.toFixed(2))+" m",16+px,H-10);
    c.fillStyle="#6b7684";
    c.fillText(`plane ${S.plane}${$("cRot").checked?" · rotated "+(S.theta*57.296).toFixed(0)+"°":""}${stretch?" · stretched":""}${X?" · "+X.txt:""} · wheel = zoom, drag = pan, double-click = reset`, 12, 14);
    c.textAlign="right";
    c.fillText(`${CP?"links: old keyframe on the trajectory → new keyframe on the shifted copy · ":""}${nP} pairs${GL&&$$("lGt").checked?` · ${nGt} true loops (${TV.lab==="V"?"V_min":TV.lab} ≥ ${TH[TV.lab]})`:""}${TV.minDt>0?` · only loops ≥ ${TV.minDt} s apart`:""}`, W-10, 28);
    c.textAlign="left";
  };
  if(D&&C){ bounds=null; renderAll(); }
})();
