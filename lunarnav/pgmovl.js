/* pgmovl.js -- LunarNav first tab (PGLS-mono): SAM 2 masks (rocks yellow, craters blue) and the features VINS tracked
   (filled dot = tracked, ring = new; colour = region: rock yellow, crater blue, elsewhere white) drawn over the current
   keyframe and the four picks. Uses the explorer's files: explorer/<seq>/ovl/<masks>/<k>.png and
   explorer/<seq>/<cfg>_pts.js (the same keyframe numbering as this tab). Loaded after pgm.js and ex.js. */
(function start(){
  if(!document.querySelector("#gCur .ghead")){ if(document.readyState!=="complete"||!start.n||start.n<40){ start.n=(start.n||0)+1; setTimeout(start,250); } return; }
  const SUMM = window.SUMMARY; if(!SUMM) return;
  const sc=document.querySelector('script[src*="pgmovl.js"]'), V=(sc&&(sc.src.match(/[?&]v=([^&]+)/)||[])[1])||"0";
  window.PTSD = window.PTSD || {};
  const cfgs = (SUMM.cfgs||[]).filter(c=>c.has_pts);
  const maskOf = key => { const m=/\+(sam[A-Za-z0-9]+?)_/.exec(key); return m?m[1]:""; };
  const sets = [...new Set((SUMM.cfgs||[]).map(c=>maskOf(c.key)).filter(Boolean))].sort();
  if(!cfgs.length && !sets.length) return;
  let SEL = cfgs.length ? "r:"+cfgs[0].key : "m:"+sets[0], SHOW_MASK = true, SHOW_PTS = true;
  try{ const s=localStorage.getItem("lnOvl"); if(s!==null && (s==="" || (s.startsWith("m:") && sets.includes(s.slice(2))) || cfgs.some(c=>"r:"+c.key===s))) SEL=s; }catch(e){}

  // ---- controls in the "Current keyframe" header
  const head = document.querySelector("#gCur .ghead"); if(!head) return;
  const box = document.createElement("span"); box.className="k"; box.style.cssText="display:inline-flex;gap:6px;align-items:center;margin-left:8px;font-size:12px";
  const esc = s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;");
  box.innerHTML = `overlay <select id="lnOvlSel" style="max-width:260px">
      <option value="">none</option>
      ${cfgs.length?`<optgroup label="masks + features of a SAM 2 run">${cfgs.map(c=>`<option value="r:${esc(c.key)}">${esc((c.short||c.key).replace(/^DBoW2 · 4-DoF · /,""))}</option>`).join("")}</optgroup>`:""}
      ${sets.length?`<optgroup label="masks only">${sets.map(s=>`<option value="m:${s}">${s}</option>`).join("")}</optgroup>`:""}
    </select>
    <label><input type="checkbox" id="lnOvlM" checked> masks</label><label><input type="checkbox" id="lnOvlP" checked> features</label>`;
  const spacer = head.querySelector("span[style*='flex:1']"); head.insertBefore(box, spacer||null);
  const $ = id=>document.getElementById(id);
  $("lnOvlSel").value = SEL;
  const loading = {};
  function loadJs(src){ if(loading[src]) return loading[src];
    return loading[src]=new Promise(r=>{ const s=document.createElement("script"); s.src=src+"?v="+V; s.onload=()=>r(true); s.onerror=()=>r(false); document.head.appendChild(s); }); }
  const seq = ()=> { const e=$("gSeq"); return (e&&e.value)||""; };
  // a sequence "<run>__<tag>" is PGLS-mono on the keyframes of one SAM 2 run: it always shows that run's own masks and features
  const tagOf = s=>{ const i=s.indexOf("__"); return i<0?"":s.slice(i+2); };
  const ownCfg = t=> (SUMM.cfgs||[]).find(c=>c.key.includes("+"+t+"|")) || {key:`dbow2+${t}|default`, file:`dbow2_${t}`};
  const cfgSel = ()=>{ const t=tagOf(seq()); return t ? ownCfg(t) : (SEL.startsWith("r:") ? cfgs.find(c=>c.key===SEL.slice(2)) : null); };
  const maskSel = ()=>{ const t=tagOf(seq()); if(t) return /^sam/.test(t)?t.split("_")[0]:"";
    return SEL.startsWith("m:") ? SEL.slice(2) : (cfgSel()?maskOf(cfgSel().key):""); };
  function syncSel(){ const t=tagOf(seq()), e=$("lnOvlSel"); e.disabled=!!t; e.title=t?"this sequence shows the masks and features of its own run ("+t+")":"";
    if(t){ const c=ownCfg(t); e.value=cfgs.some(x=>x.key===c.key)?"r:"+c.key:""; } else e.value=SEL; }

  // ---- data
  const masks = {}, dec = {};
  function getMask(src){ let e=masks[src]; if(e){ return (e.complete&&e.naturalWidth)?e:(e._bad?false:null); }
    e=new Image(); e.onload=redraw; e.onerror=()=>{e._bad=true;}; e.src=src+"?v="+V; masks[src]=e; return null; }
  function ptsAt(id,k){ const P=window.PTSD[id]; if(!P) return null;
    if(!dec[id]){ const b=atob(P.b64), u=new Uint8Array(b.length); for(let i=0;i<b.length;i++) u[i]=b.charCodeAt(i); dec[id]={dv:new DataView(u.buffer), idx:new Map(P.k.map((k,i)=>[k,i]))}; }
    const i=dec[id].idx.get(k); if(i===undefined) return []; const dv=dec[id].dv, out=[];
    for(let j=P.off[i]; j<P.off[i+1]; j++){ const o=j*5; out.push([dv.getUint16(o,true),dv.getUint16(o+2,true),dv.getUint8(o+4)]); }
    return out; }
  async function ensure(){ const c=cfgSel(), s=seq(); if(c&&s&&!window.PTSD[s+"|"+c.key]){ await loadJs(`explorer/${s}/${c.file}_pts.js`); redraw(); } }

  // ---- drawing: one canvas per image box, sized to the image as shown (object-fit: contain)
  const BOXES = ["gCurBox","gImg0","gImg1","gImg2","gImg3"];
  function drawBox(b){
    const im=b.querySelector("img"); let cv=b.querySelector("canvas.lnovl");
    const k = im ? +((im.getAttribute("src")||"").match(/\/(\d+)\.(?:jpg|png)/)||[])[1] : NaN;
    if((!SEL && !tagOf(seq())) || !im || !isFinite(k) || im.style.visibility==="hidden" || !im.naturalWidth){ if(cv) cv.style.display="none"; return; }
    if(!cv){ cv=document.createElement("canvas"); cv.className="lnovl"; }
    if(cv.previousElementSibling!==im) im.after(cv);           // just above the image, below the captions / stars
    const bw=im.clientWidth, bh=im.clientHeight, iw=im.naturalWidth, ih=im.naturalHeight, sc=Math.min(bw/iw,bh/ih);
    const w=iw*sc, h=ih*sc, ox=im.offsetLeft+(bw-w)/2, oy=im.offsetTop+(bh-h)/2, d=window.devicePixelRatio||1;
    cv.style.cssText=`position:absolute;left:${ox}px;top:${oy}px;width:${w}px;height:${h}px;pointer-events:none`;
    cv.width=Math.max(1,Math.round(w*d)); cv.height=Math.max(1,Math.round(h*d));
    const c=cv.getContext("2d"); c.setTransform(d,0,0,d,0,0); c.clearRect(0,0,w,h);
    const s=seq(), ms=maskSel();
    if(SHOW_MASK && ms){ const mk=getMask(`explorer/${s}/ovl/${ms}/${k}.png`); if(mk){ c.globalAlpha=.55; c.drawImage(mk,0,0,w,h); c.globalAlpha=1; } }
    const cf=cfgSel();
    if(SHOW_PTS && cf){ const P=window.PTSD[s+"|"+cf.key], pts=ptsAt(s+"|"+cf.key,k);
      if(P&&pts){ const sx=w/P.W, sy=h/P.H, r0=Math.max(1.4,Math.min(3,w/260));
        for(const [x,y,code] of pts){ const r=code&3, nw=(code>>2)&1, col=r===0?"#f0b429":r===1?"#4cc9f0":"#e6e9ee";
          c.beginPath(); c.arc(x*sx,y*sy,nw?r0+1:r0,0,7);
          if(nw){ c.strokeStyle=col; c.lineWidth=1.2; c.stroke(); } else { c.fillStyle=col; c.fill(); c.strokeStyle="rgba(0,0,0,.6)"; c.lineWidth=.6; c.stroke(); } } } }
  }
  let pend=false;
  function redraw(){ if(pend) return; pend=true; requestAnimationFrame(()=>{ pend=false; BOXES.forEach(id=>{ const b=$(id); if(b) drawBox(b); }); }); }

  // ---- triggers: image changes (src / load), resize, controls
  const mo = new MutationObserver(muts=>{ for(const m of muts){ if(m.target.tagName==="IMG"||[...m.addedNodes].some(n=>n.tagName==="IMG")){ redraw(); break; } } });
  BOXES.forEach(id=>{ const b=$(id); if(b) mo.observe(b,{subtree:true,childList:true,attributes:true,attributeFilter:["src","style"]}); });
  document.addEventListener("load", e=>{ if(e.target.tagName==="IMG" && e.target.closest(".gimg")) redraw(); }, true);
  window.addEventListener("resize", redraw);
  if(window.ResizeObserver){ const ro=new ResizeObserver(redraw); BOXES.forEach(id=>{ const b=$(id); if(b) ro.observe(b); }); }
  $("lnOvlSel").onchange = e=>{ SEL=e.target.value; try{localStorage.setItem("lnOvl",SEL);}catch(_){}; ensure(); redraw(); };
  $("lnOvlM").onchange = e=>{ SHOW_MASK=e.target.checked; redraw(); };
  $("lnOvlP").onchange = e=>{ SHOW_PTS=e.target.checked; redraw(); };
  let lastSeq=""; setInterval(()=>{ if(seq()!==lastSeq){ lastSeq=seq(); syncSel(); ensure(); redraw(); } }, 500);
  ensure(); redraw();
})();
