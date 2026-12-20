/* ХиП Бар: оболочка главной — переходы между страницами как в Telegram. */
/* Оболочка навигации «как в Telegram»: главная живёт всегда, остальные страницы открываются поверх неё
   как экраны (iframe) со сдвигом, тенью и затемнением нижнего слоя.
   Режим A (истории браузера нет — Telegram/ярлык/новая вкладка): своя история не пишется, «назад» — кнопка ‹ или свой жест от левого края,
   который тянет экран за пальцем. Родного жеста iOS тут нет, поэтому двойного движения не будет.
   Режим B (в вкладке уже есть история, либо Android): страницы пишутся в history, «назад» делает родной жест/кнопка системы. */
(function(){
  'use strict';
  if(!window.__hipShell||window.top!==window) return;
  var de=document.documentElement, body=document.body;
  var Z=1000, PUSH_MS=420, POP_MS=380, EASE='cubic-bezier(.32,.72,0,1)', DIMA=.2, PAR=.28, SH='-10px 0 30px rgba(0,0,0,.28)';
  var rm=false; try{ rm=!!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches); }catch(e){}
  var LEN0=history.length;
  var views=[], pre={}, uid=0, busy=false, ownPop=false, popSeen=0, edgeAt=0, cur=null, G=null, layerOwn=0;
  var HIST=(typeof window.__hipForceHist==='boolean')?window.__hipForceHist:((history.length>1)||/Android/i.test(navigator.userAgent||''));

  var css=document.createElement('style'); css.id='shell-css';
  css.textContent='html.hip-open,html.hip-open body{overscroll-behavior:none}.hip-view{-webkit-tap-highlight-color:transparent}';
  document.head.appendChild(css);
  var dim=document.createElement('div'); dim.className='hip-x hip-dim';
  dim.style.cssText='position:fixed;left:0;top:0;width:100%;height:100%;background:#000;opacity:0;pointer-events:none;display:none;z-index:'+(Z-1);
  body.appendChild(dim);

  function tx(x){ return 'translate3d('+x+'px,0,0)'; }
  function hrefs(){ return views.map(function(v){ return v.href; }); }
  function mk(stack){ return {hip:1,stack:stack}; }
  function enc(h){ return '#p='+encodeURIComponent(h); }
  function same(a,b){ if(a.length!==b.length) return false; for(var i=0;i<a.length;i++){ if(a[i]!==b[i]) return false; } return true; }
  function okHref(h){ return typeof h==='string'&&/^[A-Za-z0-9_\-]+\.html(\?[^#]*)?(#.*)?$/.test(h)&&h.indexOf('index.html')!==0; }
  function hashHref(){ var m=/^#p=(.+)$/.exec(location.hash||''); if(!m) return null; try{ var h=decodeURIComponent(m[1]); return okHref(h)?h:null; }catch(e){ return null; } }
  function localHref(a){
    if(!a||!a.getAttribute) return null;
    var raw=a.getAttribute('href'); if(!raw||raw.charAt(0)==='#') return null;
    var t=a.getAttribute('target'); if(t&&t!=='_self') return null;
    if(a.hasAttribute('download')) return null;
    var u; try{ u=new URL(raw,location.href); }catch(e){ return null; }
    if(u.origin!==location.origin) return null;
    var dir=location.pathname.replace(/[^\/]*$/,'');
    if(u.pathname.indexOf(dir)!==0) return null;
    var rest=u.pathname.slice(dir.length); if(/\//.test(rest)) return null;
    return {file:rest,full:rest+u.search+u.hash};
  }
  function insets(){
    var p=document.createElement('div');
    p.style.cssText='position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    body.appendChild(p); var cs=getComputedStyle(p);
    var r=[cs.paddingTop,cs.paddingRight,cs.paddingBottom,cs.paddingLeft].map(function(v){ return Math.round((parseFloat(v)||0)*100)/100; });
    body.removeChild(p); return r;
  }
  function homeEls(){
    return Array.prototype.filter.call(body.children,function(el){
      return !el.classList.contains('hip-x')&&!/^(SCRIPT|STYLE|LINK|TEMPLATE|NOSCRIPT)$/.test(el.tagName);
    });
  }
  function rmEl(el){ try{ if(el&&el.parentNode) el.parentNode.removeChild(el); }catch(e){} }
  function frames(cb){ var d=false; function go(){ if(d) return; d=true; cb(); } requestAnimationFrame(function(){ requestAnimationFrame(go); }); setTimeout(go,140); }

  /* страница не открылась (нет сети и нет кэша) — внутри неё нашей кнопки ‹ нет, поэтому показываем свою */
  var fb=null, fbT=0;
  function hideFb(){ clearTimeout(fbT); if(fb){ rmEl(fb); fb=null; } }
  function armFb(v){
    clearTimeout(fbT);
    fbT=setTimeout(function(){
      if(v.ready||fb||views[views.length-1]!==v) return;
      fb=document.createElement('button'); fb.type='button'; fb.className='hip-x'; fb.textContent='\u2039 Назад';
      fb.style.cssText='position:fixed;left:12px;top:calc(10px + env(safe-area-inset-top));z-index:'+(Z+60)+';border:0;border-radius:999px;padding:9px 16px;font:600 15px/1 -apple-system,system-ui,sans-serif;background:var(--surface,#fff);color:var(--ink,#222);box-shadow:0 1px 3px rgba(0,0,0,.25),0 6px 16px rgba(0,0,0,.18)';
      fb.addEventListener('click',function(){ pop(); });
      body.appendChild(fb);
    },6000);
  }

  /* ---------- вьюхи (iframe) ---------- */
  function make(href){
    var ins=insets(), el=document.createElement('iframe'), v={href:href,el:el,ready:false,loaded:false,fire:null,t:0};
    var bg=''; try{ bg=getComputedStyle(body).backgroundColor; }catch(e){}
    el.className='hip-x hip-view'; el.name='hipview|'+ins.join('|')+'|'+(++uid); v.name=el.name;
    el.setAttribute('allow','clipboard-write; clipboard-read');
    el.setAttribute('tabindex','-1');
    el.style.cssText='position:fixed;left:0;top:0;width:100%;height:100%;border:0;margin:0;padding:0;display:block;background:'+(bg||'#EFE8DF')+';z-index:'+(Z-5)+';transform:'+tx(window.innerWidth||390)+';pointer-events:none';
    el.addEventListener('load',function(){ v.loaded=true; if(v.fire) v.fire(); });
    el.src=href; body.appendChild(el);
    return v;
  }
  function take(href){
    var v=pre[href]; if(v){ clearTimeout(v.t); delete pre[href]; return v; }
    return make(href);
  }
  function byName(n){ var i,k; for(i=0;i<views.length;i++){ if(views[i].name===n) return views[i]; } for(k in pre){ if(pre[k].name===n) return pre[k]; } return null; }
  function whenReady(v,cb,cap){
    var done=false,t;
    function fire(){ if(done) return; done=true; clearTimeout(t); v.fire=null; frames(cb); }
    v.fire=fire; t=setTimeout(fire,cap); if(v.ready||v.loaded) fire();
  }

  /* ---------- анимация ---------- */
  function play(specs,ms,end){
    var as=[], fin=false;
    function done(){ if(fin) return; fin=true; as.forEach(function(a){ try{ a.cancel(); }catch(e){} }); cur=null; end(); }
    specs.forEach(function(s){ as.push(s.el.animate([s.from,s.to],{duration:ms,easing:EASE,fill:'both'})); });
    as[0].onfinish=done; cur={end:done}; setTimeout(done,ms+140);
  }
  function settleNow(){ if(cur) cur.end(); }
  function covered(){ de.classList.add('hip-open'); try{ window.dispatchEvent(new Event('hip:covered')); }catch(e){} }
  function uncovered(){ de.classList.remove('hip-open'); try{ window.dispatchEvent(new Event('hip:return')); }catch(e){} }

  function push(href,o){
    o=o||{};
    if(!okHref(href)) return false;
    if(G) return false;
    if(busy) settleNow();
    var rep=!!o.replace&&views.length>0, top=views[views.length-1];
    if(top&&top.href===href&&!rep) return true;
    try{ var ae=document.activeElement; if(ae&&ae.blur&&ae!==body) ae.blur(); }catch(e){}
    var next=hrefs(); if(rep) next.pop(); next.push(href);
    if(HIST){ try{ if(rep) history.replaceState(mk(next),'',enc(href)); else history.pushState(mk(next),'',enc(href)); }catch(e){} }
    var v=take(href), old=rep?top:null, under=views.length?[views[views.length-1].el]:homeEls();
    v.el.style.zIndex=String(Z+views.length); v.el.style.pointerEvents='none';
    views.push(v); busy=true; hideFb(); armFb(v);
    function finish(){
      v.el.style.transform=''; v.el.style.boxShadow=''; v.el.style.pointerEvents='';
      dim.style.display='none'; dim.style.opacity='0';
      if(old){ var ix=views.indexOf(old); if(ix>-1) views.splice(ix,1); rmEl(old.el); }
      busy=false; covered();
    }
    whenReady(v,function(){
      if(views.indexOf(v)<0) return;
      if(rm||!v.el.animate){ finish(); return; }
      var W=window.innerWidth||390;
      dim.style.zIndex=String(Z+views.length-2); dim.style.opacity='0'; dim.style.display='block';
      v.el.style.boxShadow=SH;
      var specs=[{el:v.el,from:{transform:tx(W)},to:{transform:tx(0)}},{el:dim,from:{opacity:0},to:{opacity:DIMA}}];
      under.forEach(function(e){ specs.push({el:e,from:{transform:tx(0)},to:{transform:tx(-W*PAR)}}); });
      play(specs,PUSH_MS,finish);
    },220);
    return true;
  }
  function animPop(){
    var v=views[views.length-1]; if(!v) return; hideFb();
    var under=views.length>1?[views[views.length-2].el]:homeEls(), W=window.innerWidth||390;
    busy=true; v.el.style.pointerEvents='none';
    function finish(){
      var ix=views.indexOf(v); if(ix>-1) views.splice(ix,1); rmEl(v.el);
      dim.style.display='none'; dim.style.opacity='0'; busy=false;
      if(!views.length) uncovered();
    }
    if(rm||!v.el.animate){ finish(); return; }
    dim.style.zIndex=String(Z+views.length-2); dim.style.opacity=String(DIMA); dim.style.display='block';
    v.el.style.boxShadow=SH;
    var specs=[{el:v.el,from:{transform:tx(0)},to:{transform:tx(W)}},{el:dim,from:{opacity:DIMA},to:{opacity:0}}];
    under.forEach(function(e){ specs.push({el:e,from:{transform:tx(-W*PAR)},to:{transform:tx(0)}}); });
    play(specs,POP_MS,finish);
  }
  function setStack(tgt){
    settleNow(); hideFb();
    var c=hrefs(), i=0; while(i<c.length&&i<tgt.length&&c[i]===tgt[i]) i++;
    while(views.length>i){ rmEl(views.pop().el); }
    for(var j=i;j<tgt.length;j++){
      if(!okHref(tgt[j])) break;
      var v=take(tgt[j]); v.el.style.zIndex=String(Z+views.length); v.el.style.transform=''; v.el.style.pointerEvents=''; views.push(v);
    }
    dim.style.display='none'; dim.style.opacity='0'; busy=false;
    if(views.length){ armFb(views[views.length-1]); covered(); } else uncovered();
  }
  function pop(){
    if(G) return false;
    if(!HIST){ if(busy) settleNow(); if(!views.length) return false; animPop(); return true; }
    if(ownPop) return true;      // «назад» уже отправлен, ждём popstate
    if(busy) settleNow();
    if(!views.length) return false;
    ownPop=true; var tries=0, seen=popSeen;
    (function go(){
      try{ history.back(); }catch(e){ ownPop=false; animPop(); return; }
      setTimeout(function(){
        if(!ownPop||popSeen!==seen) return;
        if(++tries<4) go(); else { ownPop=false; animPop(); }
      },260);
    })();
    return true;
  }
  if(HIST) window.addEventListener('popstate',function(ev){
    popSeen++;
    var st=ev.state, tgt;
    if(st&&st.hip&&Array.isArray(st.stack)) tgt=st.stack.filter(okHref); else { var h=hashHref(); tgt=h?[h]:[]; }
    var own=ownPop; ownPop=false;
    if(busy) settleNow();
    var c=hrefs();
    if(same(c,tgt)){
      // запись истории, которую оболочка завела для слоя страницы (или её закрытие)
      if(layerOwn>0){ layerOwn--; return; }
      var tv=views[views.length-1];
      if(tv&&tv.layers>0&&!own){ try{ tv.el.contentWindow.__hipLayerPop(Date.now()-edgeAt<1800); }catch(e){} }
      return;
    }
    var isPop=(tgt.length===c.length-1)&&same(tgt,c.slice(0,-1));
    // родной жест iOS (свайп от края) сам нарисовал переход — тогда без своей анимации, чтобы не было двойного движения
    var native=!own&&(Date.now()-edgeAt<1800);
    if(isPop&&!native&&!rm) animPop(); else setStack(tgt);
  });


  /* ---------- жест «назад» от левого края (режим A): экран идёт за пальцем ---------- */
  function apply(x){
    var r=x/G.W; G.v.el.style.transform=tx(x);
    G.under.forEach(function(e){ e.style.transform=tx(-G.W*PAR*(1-r)); });
    dim.style.opacity=(DIMA*(1-r)).toFixed(3);
  }
  function gs(){
    if(HIST||G||busy||!views.length) return false;
    var v=views[views.length-1], W=window.innerWidth||390;
    G={v:v,W:W,x:0,raf:0,under:views.length>1?[views[views.length-2].el]:homeEls()};
    busy=true;
    dim.style.zIndex=String(Z+views.length-2); dim.style.display='block'; dim.style.opacity=String(DIMA);
    v.el.style.boxShadow=SH; G.under.forEach(function(e){ e.style.transition='none'; }); apply(0);
    return true;
  }
  function gm(dx){
    if(!G) return; G.x=Math.min(G.W,Math.max(0,dx));
    if(!G.raf) G.raf=requestAnimationFrame(function(){ if(G){ G.raf=0; apply(G.x); } });
  }
  function ge(dx,vel,cancelled){
    if(!G) return; var g=G;
    if(g.raf){ cancelAnimationFrame(g.raf); g.raf=0; }
    g.x=Math.min(g.W,Math.max(0,dx)); apply(g.x);
    var commit=!cancelled&&(g.x>g.W*0.33||(vel>0.45&&g.x>24));
    var from=g.x, to=commit?g.W:0, W=g.W;
    var ms=Math.round(Math.max(200,Math.min(400,Math.abs(to-from)/Math.max(vel,.9)+120)));
    if(from===to) ms=1;
    var specs=[{el:g.v.el,from:{transform:tx(from)},to:{transform:tx(to)}},{el:dim,from:{opacity:DIMA*(1-from/W)},to:{opacity:DIMA*(1-to/W)}}];
    g.under.forEach(function(e){ specs.push({el:e,from:{transform:tx(-W*PAR*(1-from/W))},to:{transform:tx(-W*PAR*(1-to/W))}}); });
    play(specs,ms,function(){
      g.v.el.style.transform=''; g.v.el.style.boxShadow=''; g.under.forEach(function(e){ e.style.transform=''; void e.offsetWidth; e.style.transition=''; });
      dim.style.display='none'; dim.style.opacity='0'; G=null;
      if(commit){ var ix=views.indexOf(g.v); if(ix>-1) views.splice(ix,1); rmEl(g.v.el); busy=false; if(!views.length) uncovered(); }
      else { busy=false; }
    });
  }

  /* ---------- перехват ссылок на главной ---------- */
  document.addEventListener('click',function(e){
    if(e.defaultPrevented||e.button>0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey) return;
    var a=null, p=e.composedPath?e.composedPath():[], i;
    for(i=0;i<p.length;i++){ if(p[i]&&p[i].tagName==='A'&&p[i].hasAttribute&&p[i].hasAttribute('href')){ a=p[i]; break; } }
    if(!a&&e.target&&e.target.closest) a=e.target.closest('a[href]');
    var h=a&&localHref(a); if(!h||h.file===''||h.file==='index.html'||!okHref(h.full)) return;
    e.preventDefault(); e.stopImmediatePropagation(); push(h.full);
  },true);
  /* Важно: до самого клика DOM не трогаем. Если во время касания на iOS что-то меняется на странице, Safari принимает тап за «наведение» и клик не отправляет — страница открывалась только со второго тапа. */
  document.addEventListener('touchstart',function(e){ var t=e.touches&&e.touches[0]; if(t&&t.clientX<=44) edgeAt=Date.now(); },{passive:true,capture:true});
  window.addEventListener('resize',function(){
    var ins=insets(), ks=['sat','sar','sab','sal'];
    views.forEach(function(v){ try{ var d=v.el.contentDocument.documentElement; for(var i=0;i<4;i++) d.style.setProperty('--'+ks[i],ins[i]+'px'); }catch(e){} });
  });

  /* ---------- заблаговременная подгрузка страниц ----------
     Часто открываемые страницы грузятся заранее в скрытом (за экраном) окне — тогда при тапе переход начинается сразу и идёт плавно.
     Важно: страницу создаём только когда нет касаний (на iOS любое изменение DOM между касанием и кликом превращает тап в «наведение»),
     по одной, с паузами, и только на главной (когда ничего не открыто). Старше TTL — выбрасываем, чтобы не показать устаревшие данные. */
  var WARM=['stock.html','shifts.html','kitchen.html','bar.html'], WARM_TTL=120000, lastTouch=Date.now(), warmT=0;
  ['touchstart','touchmove','touchend','pointerdown'].forEach(function(n){ document.addEventListener(n,function(){ lastTouch=Date.now(); },{passive:true,capture:true}); });
  function warmOk(){
    if(views.length||busy||G||document.hidden) return false;
    if(Date.now()-lastTouch<1500) return false;
    try{ var c=navigator.connection; if(c&&(c.saveData||/(^|-)2g$/.test(c.effectiveType||''))) return false; }catch(e){}
    return true;
  }
  function warmDrop(href){ var v=pre[href]; if(!v) return; clearTimeout(v.t); delete pre[href]; rmEl(v.el); }
  function warmStep(){
    warmT=0;
    if(!warmOk()){ warmT=setTimeout(warmStep,1500); return; }
    for(var i=0;i<WARM.length;i++){
      var h=WARM[i]; if(pre[h]) continue;
      var v=make(h); v.born=Date.now(); v.t=setTimeout(function(hh){ return function(){ warmDrop(hh); }; }(h),WARM_TTL); pre[h]=v;
      warmT=setTimeout(warmStep,1200); return;
    }
  }
  function warmKick(ms){ if(warmT) return; warmT=setTimeout(function(){ if(typeof requestIdleCallback==='function') requestIdleCallback(warmStep,{timeout:2500}); else warmStep(); },ms||1500); }
  window.addEventListener('hip:return',function(){ warmKick(1800); });
  document.addEventListener('visibilitychange',function(){ if(!document.hidden) warmKick(1200); });
  if(document.readyState==='complete') warmKick(1800); else window.addEventListener('load',function(){ warmKick(1800); });

  window.HIPShell={
    push:push, pop:pop, gs:gs, gm:gm, ge:ge, tx:function(){ return G?G.x:0; }, len0:function(){ return LEN0; }, hist:function(){ return HIST; }, depth:function(){ return views.length; }, edge:function(){ edgeAt=Date.now(); },
    _layer:function(n,d,own){
      var v=byName(n); if(!v) return; v.layers=Math.max(0,(v.layers||0)+d);
      if(!HIST) return;
      if(d>0){ try{ history.pushState(mk(hrefs()),'',location.href); }catch(e){} }
      else if(own){ layerOwn++; try{ history.go(d); }catch(e){ layerOwn=Math.max(0,layerOwn-1); } }
    },
    _ready:function(n){ var v=byName(n); if(v){ v.ready=true; if(fb&&views[views.length-1]===v) hideFb(); if(v.fire) v.fire(); } },
    _views:function(){ return hrefs(); }, _busy:function(){ return busy; }
  };

  /* ---------- старт: восстановление стека / глубокая ссылка ---------- */
  var st0=history.state, h0=hashHref(), boot=de.classList.contains('shell-boot');
  if(HIST){
    if(st0&&st0.hip&&Array.isArray(st0.stack)){ setStack(st0.stack.filter(okHref)); }
    else if(h0){
      try{ history.replaceState(mk([]),'',location.pathname+location.search); history.pushState(mk([h0]),'',enc(h0)); }catch(e){}
      setStack([h0]);
    } else { try{ history.replaceState(mk([]),''); }catch(e){} }
  } else {
    if(h0){ try{ history.replaceState(null,'',location.pathname+location.search); }catch(e){} setStack([h0]); }
  }
  if(boot){
    var tv=views[views.length-1], off=function(){ de.classList.remove('shell-boot'); };
    if(tv){ whenReady(tv,off,1500); } else off();
  }
})();
