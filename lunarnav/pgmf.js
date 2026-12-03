/* "F analyze" tab: for one keyframe pair (k, j) draw the 6 x 5 rays of each camera, where they end (each camera's own
   scene depth D) and whether each end point lies inside the other camera's field of view -- the test behind F.
   Everything is recomputed in the browser from data/<seq>.js (positions, optical axes, D, FOV); the F that
   the pipeline stored is read from data/<seq>/<version>.js and shown next to it. No data rebuild needed. */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const IDX=window.PGM_INDEX||{seqs:[],info:{}};
const SRC={pg_metric:{pose:"pg",look:"pg",D:"D",name:"VINS pose graph + Depth Anything (metric)"},
           vio_metric:{pose:"vio",look:"vio",D:"D",name:"VINS VIO + Depth Anything (metric)"},
           pg_gt:{pose:"pg",look:"pg",D:"gt_D",name:"VINS pose graph + LiDAR depth"},
           vio_gt:{pose:"vio",look:"vio",D:"gt_D",name:"VINS VIO + LiDAR depth"},
           gt_metric:{pose:"gt",look:"gt",D:"D",name:"GT poses + Depth Anything (metric)"},
           gt:{pose:"gt",look:"gt",D:"gt_D",name:"Ground truth (GT poses + LiDAR depth)"}};
const COL={k:"#58a6ff",j:"#f0b429",in:"#3fb950",out:"#f85149",mut:"#8c97a6",line:"#2a323d",text:"#e6e9ee"};
const A={seq:null,src:"pg_metric",k:0,j:0,D:null,M:null,gap:10,lo:0.5,hi:2.0,ang:60,test:"full"};
const fx=(v,d=2)=>(v===null||v===undefined||!isFinite(v))?"–":Number(v).toFixed(d);
const deg=r=>r*180/Math.PI, rad=d=>d*Math.PI/180;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2], sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]], add=(a,b,s=1)=>[a[0]+s*b[0],a[1]+s*b[1],a[2]+s*b[2]];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]], norm=a=>Math.hypot(a[0],a[1],a[2]);
const unit=a=>{const n=norm(a)||1; return [a[0]/n,a[1]/n,a[2]/n];};

/* ---------------------------------------------------------------- data */
const loaded={};
function loadJS(src,test){ if(test()) return Promise.resolve(); if(loaded[src]) return loaded[src];
  return loaded[src]=new Promise((res,rej)=>{const s=document.createElement("script"); s.src=src+"?v="+(IDX.built||"").replace(/\D/g,"");
    s.onload=()=>res(); s.onerror=()=>{delete loaded[src]; rej(new Error("cannot load "+src));}; document.head.appendChild(s);}); }
const mats={};
function b64u8(s){const b=atob(s), u=new Uint8Array(b.length); for(let i=0;i<b.length;i++) u[i]=b.charCodeAt(i); return u;}
async function loadMat(seq,ver){ const key=seq+"|"+ver; if(mats[key]) return mats[key];
  await loadJS(`data/${seq}/${ver}.js`,()=>window.PGMV&&window.PGMV[key]);
  const raw=window.PGMV[key]; mats[key]={P:b64u8(raw.P),F:b64u8(raw.F),V:b64u8(raw.V)}; return mats[key]; }
const off=k=>k*(k-1)/2;
function stored(ch,k,j){ const M=A.M; if(!M||k===j) return NaN; const a=Math.max(k,j), b=Math.min(k,j), q=M[ch][off(a)+b]; return q===255?NaN:q/250; }

/* ---------------------------------------------------------------- geometry (same as pgls_mono/geometry.py: camera_frames, fov_ray_grid, _overlap, F_row) */
function fovOf(){ return (A.D.info&&A.D.info.fov)||[75,46.7]; }   // LunarNav: one camera for every source
function camOf(i){ const s=SRC[A.src], P=A.D[s.pose], L=A.D.look[s.look], Dv=A.D[s.D];
  const p=[P.x[i],P.y[i],P.z[i]], f=unit([L.x[i],L.y[i],L.z[i]]);
  let r=cross(f,[0,0,1]); if(norm(r)<1e-6) r=cross(f,[1,0,0]); r=unit(r); const u=unit(cross(r,f));
  return {p,f,r,u,D:Dv?Dv[i]:NaN}; }
function rayEnds(c,FX,FY){ const E=[]; for(let gy=0;gy<5;gy++) for(let gx=0;gx<6;gx++){
    const az=((gx+0.5)/6-0.5)*FX, el=((gy+0.5)/5-0.5)*FY, d=unit([Math.tan(az),Math.tan(el),1]);
    E.push(add(add(add(c.p,c.r,d[0]*c.D),c.u,d[1]*c.D),c.f,d[2]*c.D)); } return E; }
function seen(c,X,FX,FY,src){ const v=sub(X,c.p), z=dot(v,c.f), x=dot(v,c.r), y=dot(v,c.u);
  const los=deg(Math.acos(Math.max(-1,Math.min(1,dot(unit(v),unit(sub(X,src.p)))))));          // angle between the two lines of sight to X
  if(z<=0.05) return {in:false,ok:false,dir:false,full:false,los,back:los>90,z,az:Math.atan2(x,Math.abs(z)<1e-9?1e-9:z),el:0,behind:true};
  const az=Math.atan2(x,z), el=Math.atan2(y,z), ins=Math.abs(az)<=FX/2&&Math.abs(el)<=FY/2, dir=ins&&los<=A.ang, full=dir&&z>=A.lo*c.D&&z<=A.hi*c.D;
  return {in:ins,dir,full,ok:A.test==="cur"?ins:A.test==="dir"?dir:full,los,back:los>90,z,az,el,behind:false}; }
function analyse(k,j){ const [fxd,fyd]=fovOf(), FX=rad(fxd), FY=rad(fyd), ck=camOf(k), cj=camOf(j);
  const Ek=rayEnds(ck,FX,FY), Ej=rayEnds(cj,FX,FY), a=Ek.map(X=>seen(cj,X,FX,FY,ck)), b=Ej.map(X=>seen(ck,X,FX,FY,cj));
  const cnt=(L,f)=>L.filter(s=>s[f]).length, med=(L,f)=>{const z=L.map(s=>s[f]).sort((p,q)=>p-q); return z[15];};
  const okj=cnt(a,"in")/30, ojk=cnt(b,"in")/30;
  return {ck,cj,Ek,Ej,a,b,FX,FY,okj,ojk,F:0.5*(okj+ojk),nd:[cnt(a,"dir"),cnt(b,"dir")],nf:[cnt(a,"full"),cnt(b,"full")],
          F2:(cnt(a,"dir")+cnt(b,"dir"))/60,F2r:(cnt(a,"full")+cnt(b,"full"))/60,losK:med(a,"los"),losJ:med(b,"los"),
          d:norm(sub(ck.p,cj.p)),hd:deg(Math.acos(Math.max(-1,Math.min(1,dot(ck.f,cj.f))))),
          offK:deg(Math.acos(Math.max(-1,Math.min(1,dot(unit(sub(add(ck.p,ck.f,ck.D),cj.p)),cj.f))))),
          offJ:deg(Math.acos(Math.max(-1,Math.min(1,dot(unit(sub(add(cj.p,cj.f,cj.D),ck.p)),ck.f))))),zk:med(a,"z"),zj:med(b,"z")}; }

/* ---------------------------------------------------------------- drawing */
function prep(cv){ const r=cv.getBoundingClientRect(), dpr=window.devicePixelRatio||1; cv.width=Math.round(r.width*dpr); cv.height=Math.round(r.height*dpr);
  const g=cv.getContext("2d"); g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,r.width,r.height); return [g,r.width,r.height]; }
function drawTop(R){
  const [g,W,H]=prep($("fTop")), P=A.D[SRC[A.src].pose];
  const pts=[R.ck.p,R.cj.p].concat(R.Ek,R.Ej); let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
  pts.forEach(p=>{x0=Math.min(x0,p[0]);x1=Math.max(x1,p[0]);y0=Math.min(y0,p[1]);y1=Math.max(y1,p[1]);});
  const pad=0.18*Math.max(x1-x0,y1-y0,4); x0-=pad;x1+=pad;y0-=pad;y1+=pad;
  const s=Math.min(W/(x1-x0),H/(y1-y0)), cx=(x0+x1)/2, cy=(y0+y1)/2, X=p=>W/2+(p[0]-cx)*s, Y=p=>H/2-(p[1]-cy)*s;
  // metre grid
  const step=[0.5,1,2,5,10,20,50,100,200,500].find(v=>v*s>=45)||1000; g.strokeStyle=COL.line; g.lineWidth=1; g.fillStyle=COL.mut; g.font="10px system-ui";
  for(let x=Math.ceil((cx-W/2/s)/step)*step;x<cx+W/2/s;x+=step){ g.beginPath(); g.moveTo(X([x,0]),0); g.lineTo(X([x,0]),H); g.stroke(); }
  for(let y=Math.ceil((cy-H/2/s)/step)*step;y<cy+H/2/s;y+=step){ g.beginPath(); g.moveTo(0,Y([0,y])); g.lineTo(W,Y([0,y])); g.stroke(); }
  g.fillText("grid "+step+" m, top view (world x-y)",8,H-8);
  // trajectory
  g.strokeStyle="#3a4654"; g.lineWidth=1.2; g.beginPath(); for(let i=0;i<P.x.length;i++){ const q=[P.x[i],P.y[i]]; if(i) g.lineTo(X(q),Y(q)); else g.moveTo(X(q),Y(q)); } g.stroke();
  const far=3*Math.max(W,H)/s;
  for(const [c,E,S,col] of [[R.ck,R.Ek,R.a,COL.k],[R.cj,R.Ej,R.b,COL.j]]){
    // field of view: solid to D, dotted beyond (the test has no range limit)
    for(const sg of [-1,1]){ const dir=unit(add(c.f,c.r,sg*Math.tan(R.FX/2))), e1=add(c.p,dir,c.D/Math.max(1e-6,dot(dir,c.f))), e2=add(c.p,dir,far);
      g.strokeStyle=col; g.lineWidth=1.6; g.setLineDash([]); g.beginPath(); g.moveTo(X(c.p),Y(c.p)); g.lineTo(X(e1),Y(e1)); g.stroke();
      g.lineWidth=1; g.setLineDash([3,5]); g.globalAlpha=0.7; g.beginPath(); g.moveTo(X(e1),Y(e1)); g.lineTo(X(e2),Y(e2)); g.stroke(); g.globalAlpha=1; g.setLineDash([]); }
    g.strokeStyle=col; g.globalAlpha=0.35; g.lineWidth=0.8; E.forEach(q=>{ g.beginPath(); g.moveTo(X(c.p),Y(c.p)); g.lineTo(X(q),Y(q)); g.stroke(); }); g.globalAlpha=1;
    E.forEach((q,i)=>{ g.fillStyle=S[i].ok?COL.in:COL.out; g.beginPath(); g.arc(X(q),Y(q),3.6,0,7); g.fill(); g.strokeStyle=col; g.lineWidth=1; g.stroke(); });
    { const mid=[12,13,14,15,16,17].map(i=>E[i]); g.strokeStyle=col; g.lineWidth=3.2; g.beginPath(); mid.forEach((q,i)=>{ if(i) g.lineTo(X(q),Y(q)); else g.moveTo(X(q),Y(q)); }); g.stroke();
      g.lineWidth=1.2; mid.forEach(q=>{ const n=unit(sub(c.p,q)), t=add(q,n,9/s); g.beginPath(); g.moveTo(X(q),Y(q)); g.lineTo(X(t),Y(t)); g.stroke(); });      // ticks = front side
      const o=(c===R.ck)?R.cj:R.ck, th=(c===R.ck)?R.losK:R.losJ, side=th>90?"BACK side":th>A.ang?"front, too oblique":"FRONT side";
      const q=E[14]; g.font="bold 11px system-ui"; g.fillStyle=th>A.ang?COL.out:COL.in; g.fillText((c===R.ck?"j":"k")+" is on the "+side+" of this surface",X(q)+16,Y(q)+30); }
    const tip=add(c.p,c.f,Math.min(c.D,18/s*3)); g.strokeStyle=col; g.lineWidth=2.4; g.beginPath(); g.moveTo(X(c.p),Y(c.p)); g.lineTo(X(tip),Y(tip)); g.stroke();
    g.fillStyle=col; g.beginPath(); g.arc(X(c.p),Y(c.p),6,0,7); g.fill();
  }
  g.font="bold 13px system-ui"; g.fillStyle=COL.k; g.fillText("k = "+A.k,X(R.ck.p)+9,Y(R.ck.p)-9); g.fillStyle=COL.j; g.fillText("j = "+A.j,X(R.cj.p)+9,Y(R.cj.p)-9);
}
function drawView(id,S,FX,FY,colSrc,colDst,label){
  const [g,W,H]=prep($(id)), m=34, AX=95, AY=60, X=a=>m+(deg(a)+AX)/(2*AX)*(W-2*m), Y=e=>H-m-(deg(e)+AY)/(2*AY)*(H-2*m);
  g.strokeStyle=COL.line; g.lineWidth=1; g.strokeRect(m,m,W-2*m,H-2*m);
  g.fillStyle=COL.mut; g.font="10px system-ui"; g.textAlign="center";
  for(const a of [-90,-60,-30,0,30,60,90]){ const x=X(rad(a)); g.beginPath(); g.moveTo(x,H-m); g.lineTo(x,H-m+4); g.stroke(); g.fillText(a+"°",x,H-m+15); }
  g.textAlign="right"; for(const e of [-40,-20,0,20,40]){ const y=Y(rad(e)); g.beginPath(); g.moveTo(m-4,y); g.lineTo(m,y); g.stroke(); g.fillText(e+"°",m-6,y+3); }
  g.textAlign="left"; g.fillText(label,m,m-8);
  g.fillStyle=colDst+"22"; g.strokeStyle=colDst; g.lineWidth=2; const x0=X(-FX/2), y0=Y(FY/2); g.fillRect(x0,y0,X(FX/2)-x0,Y(-FY/2)-y0); g.strokeRect(x0,y0,X(FX/2)-x0,Y(-FY/2)-y0);
  let behind=0, clipped=0, rej=0, culled=0;
  S.forEach(s=>{ if(s.behind){ behind++; return; }
    let a=deg(s.az), e=deg(s.el), cl=false; if(Math.abs(a)>AX){ a=Math.sign(a)*AX; cl=true; } if(Math.abs(e)>AY){ e=Math.sign(e)*AY; cl=true; } if(cl) clipped++;
    const px=X(rad(a)), py=Y(rad(e));
    if(A.test!=="cur"&&s.back){ culled++; return; }
    if(s.in&&!s.ok){ rej++; g.strokeStyle=COL.out; g.lineWidth=1.6; g.beginPath(); g.arc(px,py,4.2,0,7); g.stroke(); return; }
    g.fillStyle=s.ok?COL.in:COL.out; g.strokeStyle=colSrc; g.lineWidth=1.2; g.beginPath(); g.arc(px,py,4.2,0,7); g.fill(); g.stroke(); });
  g.font="bold 11px system-ui"; g.textAlign="center";
  if(culled){ g.fillStyle=COL.out; g.fillText(culled+" of 30 not drawn: this camera is on the BACK side of that surface, so it cannot see these points",W/2,H-m-8); }
  else if(rej){ g.fillStyle=COL.out; g.fillText(rej+" of 30 (rings) are inside the view but not counted: "+(A.test==="full"?"too oblique, or not at this camera's viewing distance":"seen too obliquely"),W/2,H-m-8); }
  g.font="10px system-ui";
  g.fillStyle=COL.mut; g.textAlign="right"; g.fillText((behind?behind+" of 30 behind this camera (not drawn)   ":"")+(clipped?clipped+" at the border are further out":""),W-m,m-8); g.textAlign="left";
}
function render(){
  if(!A.D) return; const N=A.D.t.length; A.k=Math.max(0,Math.min(N-1,A.k|0)); A.j=Math.max(0,Math.min(N-1,A.j|0));
  $("fK").value=A.k; $("fKr").value=A.k; $("fJ").value=A.j; $("fJr").value=A.j;
  const s=SRC[A.src]; if(!A.D[s.pose]||!A.D.look[s.look]){ $("fNum").innerHTML="<span style='color:var(--bad)'>this sequence has no data for the selected source</span>"; return; }
  if(A.k===A.j){ $("fNum").innerHTML="pick two different keyframes"; return; }
  { const ck=camOf(A.k), cj=camOf(A.j); if(!isFinite(ck.D)||!isFinite(cj.D)||ck.D===null||cj.D===null){ $("fNum").innerHTML=`keyframe ${!isFinite(ck.D)||ck.D===null?A.k:A.j} has no scene depth in this source, so F is not defined for this pair`; return; } }
  const R=analyse(A.k,A.j), st=stored("F",A.k,A.j), [fxd,fyd]=fovOf();
  drawTop(R);
  drawView("fVj",R.a,R.FX,R.FY,COL.k,COL.j,`k's 30 ray ends, as camera j sees them (orange box = j's field of view ${fxd}° × ${fyd}°)`);
  drawView("fVk",R.b,R.FX,R.FY,COL.j,COL.k,`j's 30 ray ends, as camera k sees them (blue box = k's field of view)`);
  const row=(a,b,c)=>`<tr><td>${a}</td><td class="n">${b}</td><td class="c">${c||""}</td></tr>`;
  const one=(R.okj>=0.8&&R.ojk<=0.2)||(R.ojk>=0.8&&R.okj<=0.2);
  const dtk=A.D.t[A.k]-A.D.t[A.j];
  $("fNum").innerHTML=`<table class="ft">
    ${row("time of k / j",`${fx(A.D.t[A.k],1)} s / ${fx(A.D.t[A.j],1)} s`,`${fx(Math.abs(dtk),1)} s apart${Math.abs(dtk)<A.gap?" (closer than the 10 s gap)":""}`)}
    ${row("distance k–j",fx(R.d,1)+" m","")}
    ${row("heading difference",fx(R.hd,0)+"°","angle between the two optical axes")}
    ${row("scene depth D<sub>k</sub> / D<sub>j</sub>",`${fx(R.ck.D,1)} m / ${fx(R.cj.D,1)} m`,"each camera's rays stop at its own D")}
    ${row("<b style='color:"+COL.k+"'>k → j</b> counted for F",`<b>${R.nf[0]} / 30</b>`,`points of k that j has in view, sees from the front side and at its own viewing distance`)}
    ${row("&nbsp; 1. inside j's view (any side)",`${Math.round(R.okj*30)} / 30`,`k's scene centre is ${fx(R.offK,0)}° off j's axis`)}
    ${row("&nbsp; 2. and seen from the front side",`${R.nd[0]} / 30`,`j is on the <b>${R.losK>90?"back side":R.losK>A.ang?"front side, but too oblique":"front side"}</b> of k's surface: ${fx(R.losK,0)}° from the surface normal (median; limit ${A.ang}°)`)}
    ${row("&nbsp; 3. and at a comparable depth",`${R.nf[0]} / 30`,`the points are ${fx(R.zk,1)} m deep in j (median); j looks at ${fx(R.cj.D,1)} m, so allowed ${fx(A.lo*R.cj.D,1)}–${fx(A.hi*R.cj.D,1)} m`)}
    ${row("<b style='color:"+COL.j+"'>j → k</b> counted for F",`<b>${R.nf[1]} / 30</b>`,`points of j that k has in view, sees from the front side and at its own viewing distance`)}
    ${row("&nbsp; 1. inside k's view (any side)",`${Math.round(R.ojk*30)} / 30`,`j's scene centre is ${fx(R.offJ,0)}° off k's axis`)}
    ${row("&nbsp; 2. and seen from the front side",`${R.nd[1]} / 30`,`k is on the <b>${R.losJ>90?"back side":R.losJ>A.ang?"front side, but too oblique":"front side"}</b> of j's surface: ${fx(R.losJ,0)}° from the surface normal (median; limit ${A.ang}°)`)}
    ${row("&nbsp; 3. and at a comparable depth",`${R.nf[1]} / 30`,`the points are ${fx(R.zj,1)} m deep in k (median); k looks at ${fx(R.ck.D,1)} m, so allowed ${fx(A.lo*R.ck.D,1)}–${fx(A.hi*R.ck.D,1)} m`)}
    ${row("<b>F</b> (in use): direction + depth",`<b>${fx(R.F2r)}</b>`,`mean of the two counted shares`+(R.F2r>=0.3?" · <span style='color:var(--warn)'>passes F ≥ 0.3</span>":" · below 0.3"))}
    ${row("F stored in the dashboard data",fx(st),isFinite(st)?(Math.abs(st-R.F2r)<=0.06?"agrees":"differs from the value recomputed here"):"no stored value")}
    ${row("F direction only (previous, kept as Fdir)",fx(R.F2),"steps 1 and 2 only, no depth limit"+(R.F2>=0.3?" · would pass 0.3":""))}
    ${row("F inside the view only (first version)",fx(R.F),"step 1 only"+(R.F>=0.3?" · would pass 0.3":""))}
  </table>
  <div class="kh" style="margin-top:6px">${one?"<b style='color:var(--warn)'>Old test, one-sided case:</b> with the old test (any side) one direction was full and the other empty, which gave about 0.5. The F in use counts only points seen from the front side and at the viewing distance.":
    (R.okj>=0.8&&R.ojk>=0.8&&R.d>10?"<b style='color:var(--warn)'>Both directions full although the cameras are "+fx(R.d,0)+" m apart:</b> each looks at the other's scene (for example face to face).":"")}</div>`;
  $("fImgK").src=`img/${A.seq}/${A.k}.jpg`; $("fImgJ").src=`img/${A.seq}/${A.j}.jpg`;
  $("fCapK").textContent=`k = ${A.k} · t = ${fx(A.D.t[A.k],1)} s`; $("fCapJ").textContent=`j = ${A.j} · t = ${fx(A.D.t[A.j],1)} s`;
}
function fillList(){   // earlier keyframes with the highest stored F for this k, and the far ones among them
  if(!A.D||!A.M){ $("fList").innerHTML=""; return; } const k=A.k, L=[], P=A.D[SRC[A.src].pose];
  for(let j=0;j<A.D.t.length;j++){ if(j===k||Math.abs(A.D.t[k]-A.D.t[j])<A.gap) continue; const v=stored("F",k,j); if(!isFinite(v)||v<0.3) continue;
    L.push([v,j,Math.hypot(P.x[k]-P.x[j],P.y[k]-P.y[j],P.z[k]-P.z[j])]); }
  const mode=$("fSort").value; L.sort(mode==="far"?(a,b)=>b[2]-a[2]:(a,b)=>b[0]-a[0]||b[2]-a[2]);
  $("fCnt").textContent=`${L.length} keyframes with stored F ≥ 0.3 for k = ${k} (≥ ${A.gap} s apart)`;
  $("fList").innerHTML=L.slice(0,60).map(x=>`<button data-j="${x[1]}" class="${x[1]===A.j?"on":""}">j ${x[1]} · F ${fx(x[0])} · ${fx(x[2],1)} m</button>`).join("")||"<span class='kh'>none</span>";
  $("fList").querySelectorAll("button").forEach(b=>b.onclick=()=>{A.j=+b.dataset.j; render(); fillList();});
}
async function load(){
  A.seq=$("fSeq").value; A.src=$("fSrc").value; $("fNum").textContent="loading…";
  await loadJS(`data/${A.seq}.js`,()=>window.PGM&&window.PGM[A.seq]); A.D=window.PGM[A.seq];
  if(A.src==="gt"&&!(A.D.gt&&A.D.look.gt)){ A.src="pg_metric"; $("fSrc").value="pg_metric"; }
  try{ A.M=await loadMat(A.seq,A.src); }catch(e){ A.M=null; }
  const N=A.D.t.length; ["fK","fKr","fJ","fJr"].forEach(id=>{$(id).max=N-1;});
  if(A.k>=N||A.j>=N||A._seq!==A.seq){ A.k=Math.min(N-1,120); A.j=Math.min(N-1,Math.round(N/2)); A._seq=A.seq; }
  const h=(location.hash.match(/f=([^&]+)/)||[])[1]; if(h&&!A._hash){ const q=h.split(","); if(q[0]===A.seq){ A.k=+q[1]||A.k; A.j=+q[2]||A.j; } A._hash=1; }
  render(); fillList();
}

/* ---------------------------------------------------------------- page */
function build(){
  const d=document.createElement("div"); d.id="pgf"; d.style.display="none"; const app=$("pgk")||$("pgm")||$("app"); app.parentNode.insertBefore(d,app.nextSibling);
  d.innerHTML=`<style>
    #pgf{padding:10px 14px}#pgf .card{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:12px 14px}
    #pgf h2{font-size:15px;margin:0 0 4px}#pgf .kh{color:var(--muted);font-size:12px;line-height:1.45}
    #pgf .ctl{display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center;margin-top:10px}#pgf .ctl label{color:var(--muted);font-size:12px}
    #pgf select,#pgf input[type=number]{background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:6px;padding:4px 6px;font:inherit}
    #pgf input[type=number]{width:74px}#pgf input[type=range]{width:210px;vertical-align:middle}
    #pgf .grid{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:10px;margin-top:10px}@media(max-width:1100px){#pgf .grid{grid-template-columns:1fr}}
    #pgf canvas{width:100%;display:block;background:var(--bg);border:1px solid var(--line);border-radius:6px}
    #fTop{height:470px}#fVj,#fVk{height:228px;margin-bottom:8px}
    #pgf .ft{border-collapse:collapse;width:100%;font-size:12.5px}#pgf .ft td{padding:4px 8px;border-bottom:1px solid var(--line);vertical-align:top}
    #pgf .ft td{text-align:left}#pgf .ft td:first-child{white-space:nowrap}#pgf .ft td.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}#pgf .ft td.c{color:var(--muted);text-align:left;white-space:normal}
    #fList{display:flex;flex-wrap:wrap;gap:5px;max-height:96px;overflow:auto;margin-top:6px}
    #fList button{background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:6px;padding:3px 7px;font:11.5px system-ui;cursor:pointer}#fList button.on{border-color:var(--accent);color:var(--accent)}
    #pgf .imgs{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}#pgf .imgs img{width:100%;border-radius:6px;border:2px solid var(--line);display:block;min-height:60px}
    #pgf .imgs div{font-size:11.5px;color:var(--muted);margin-bottom:3px}
    #pgf .lg span{display:inline-block;width:10px;height:10px;border-radius:50%;margin:0 4px 0 12px;vertical-align:middle}
  </style>
  <div class="card">
    <h2>F analyze: the 30 rays of each camera, and where they end</h2>
    <div class="kh">Each camera casts 6 × 5 rays across its field of view; every ray stops at that camera's own scene depth D. The 30 end points form a <b>surface patch</b>
      (thick line in the top view) whose <b>front side faces its own camera</b> (short ticks). A point counts for the other camera only if that camera
      (1) has the point inside its field of view, (2) is on the <b>front side</b> of the surface there, at most 60° from the surface normal, and
      (3) sees the point at a depth between 0.5 and 2 times its own scene depth, i.e. at the distance where it is actually looking.
      A camera on the back side sees none of these points, so they are not drawn in its view. <b style="color:${COL.in}">Green</b> = counted, <b style="color:${COL.out}">red</b> = not counted (rings: inside the view but failing 2 or 3).
      F = mean of the two shares. The two earlier versions (direction only; inside the view only) are kept in the selector and in the table for comparison. Everything here is recomputed in your browser from the stored poses and depths.</div>
    <div class="ctl">
      <span><label>Sequence</label> <select id="fSeq"></select></span>
      <span><label>Values from</label> <select id="fSrc">${Object.keys(SRC).map(v=>`<option value="${v}">${SRC[v].name}</option>`).join("")}</select></span>
      <span><label style="color:${COL.k}">keyframe k</label> <input type="number" id="fK" min="0"> <input type="range" id="fKr" min="0"></span>
      <span><label style="color:${COL.j}">keyframe j</label> <input type="number" id="fJ" min="0"> <input type="range" id="fJr" min="0"></span>
      <span><label>green / red dots show</label> <select id="fTest"><option value="full">F (in use): direction + depth</option><option value="dir">previous: direction only</option><option value="cur">first version: inside the view only</option></select></span>
    </div>
    <div class="ctl" style="margin-top:6px"><span class="kh" id="fCnt"></span>
      <span><label>sort</label> <select id="fSort"><option value="far">farthest first</option><option value="F">highest F first</option></select></span></div>
    <div id="fList"></div>
  </div>
  <div class="grid">
    <div class="card"><canvas id="fTop"></canvas>
      <div class="kh lg" style="margin-top:6px"><span style="background:${COL.k};margin-left:0"></span>camera k and its rays<span style="background:${COL.j}"></span>camera j and its rays
        <span style="background:${COL.in}"></span>counted by the other camera<span style="background:${COL.out}"></span>outside &nbsp;·&nbsp; solid edges: field of view up to D; dotted: its continuation (still counts) &nbsp;·&nbsp; grey: the trajectory</div>
      <div class="imgs"><div><div id="fCapK"></div><img id="fImgK" style="border-color:${COL.k}" alt=""></div><div><div id="fCapJ"></div><img id="fImgJ" style="border-color:${COL.j}" alt=""></div></div>
    </div>
    <div class="card"><canvas id="fVj"></canvas><canvas id="fVk"></canvas><div id="fNum"></div></div>
  </div>`;
}
function show(on){
  const d=$("pgf"); if(!d) return; d.style.display=on?"block":"none"; $("tab-pgf").classList.toggle("on",on);
  if(on){ ["app","cmp","pgm","pgk"].forEach(id=>{ if($(id)) $(id).style.display="none"; }); ["tab-ex","tab-cmp","tab-pgm","tab-pgk"].forEach(id=>{ if($(id)) $(id).classList.remove("on"); });
    const q=$("q22-btn"); if(q) q.style.display="none"; if(!A.D) load(); else render(); }
}
function init(){
  if(!IDX.seqs.length||$("pgf")) return; build();
  const tabs=document.querySelector(".tabs"), b=document.createElement("button"); b.className="tab"; b.id="tab-pgf"; b.textContent="F analyze";
  const after=$("tab-pgk")||$("tab-pgm"); tabs.insertBefore(b,after?after.nextSibling:tabs.firstChild); b.onclick=()=>show(true);
  ["tab-pgm","tab-pgk","tab-ex","tab-cmp"].forEach(id=>{ if($(id)) $(id).addEventListener("click",()=>show(false)); });
  $("fSeq").innerHTML=IDX.seqs.map(s=>`<option value="${s}">${s}</option>`).join("");
  const hs=(location.hash.match(/f=([^,&]+)/)||[])[1]; if(hs&&IDX.seqs.indexOf(hs)>=0) $("fSeq").value=hs;
  $("fSeq").onchange=load; $("fSrc").onchange=load; $("fSort").onchange=fillList; $("fTest").onchange=e=>{A.test=e.target.value; render();};
  const setK=v=>{A.k=+v; render(); fillList();}, setJ=v=>{A.j=+v; render(); fillList();};
  $("fK").onchange=e=>setK(e.target.value); $("fKr").oninput=e=>setK(e.target.value); $("fJ").onchange=e=>setJ(e.target.value); $("fJr").oninput=e=>setJ(e.target.value);
  window.addEventListener("resize",()=>{ if($("pgf").style.display!=="none") render(); });
  if(/[#&]f=/.test(location.hash)) show(true);
}
if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",()=>setTimeout(init,0)); else setTimeout(init,0);
})();
