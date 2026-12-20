/* ХиП Бар: общее поведение страниц — свайпы по календарю и работа страницы внутри оболочки (переходы, жест назад, слои). */
/* Свайп по календарю — листает месяц. «Назад» от левого края делает сам iOS (родной жест), своего второго жеста нет — иначе двойное движение. */
(function(){
  var coarse=window.matchMedia&&matchMedia('(pointer:coarse)').matches; if(!('ontouchstart' in window)&&!coarse) return;
  /* --- месяцы свайпом (График, Кухня) --- */
  var prev=document.getElementById('shPrev')||document.getElementById('ktPrev'), next=document.getElementById('shNext')||document.getElementById('ktNext');
  if(prev&&next){
    var mx=0,my=0,mt=0,on=false;
    document.addEventListener('touchstart',function(e){
      var t=e.touches[0]; on=e.touches.length===1&&t.clientX>40&&!(e.target.closest&&e.target.closest('input,textarea,select,.sh-pop,.sheet,[contenteditable],.stop-ov'));
      mx=t.clientX; my=t.clientY; mt=Date.now();
    },{passive:true});
    document.addEventListener('touchend',function(e){
      if(!on) return; on=false; var t=e.changedTouches[0], dx=t.clientX-mx, dy=t.clientY-my;
      if(Math.abs(dx)<70||Math.abs(dx)<Math.abs(dy)*1.8||Date.now()-mt>700) return;
      var btn=dx<0?next:prev; if(btn.disabled) return; btn.click();
      var m=document.getElementById('app'); try{ m&&m.animate([{transform:'translateX('+(dx<0?36:-36)+'px)',opacity:.35},{transform:'none',opacity:1}],{duration:300,easing:'cubic-bezier(.2,.8,.2,1)'}); }catch(er){}
    },{passive:true});
  }
})();
;
/* Страница внутри оболочки: переходы между экранами делает оболочка (родительская страница) */
(function(){
  var emb=false; try{ emb=(window.top!==window)&&String(window.name).indexOf('hipview|')===0&&!!window.parent.HIPShell; }catch(e){}
  if(!emb) return;
  var P=window.parent.HIPShell, me=(location.pathname.split('/').pop()||'');
  /* Слои внутри страницы («Поставка», «Продажи», банкеты, ТТК…): в истории браузера не пишем — иначе iOS рисует свой свайп,
     страница ещё раз закрывает слой сама (двойное закрытие), а в истории остаются лишние записи и жест «назад» ломается.
     pushState/back/go для слоёв ведём сами: слой закрывается одним действием и возвращает туда, откуда его открыли. */
  var layers=0, hPush=history.pushState.bind(history), hBack=history.back.bind(history), hGo=history.go.bind(history), inst=false, myName=window.name;
  function isLayer(s){ return !!s&&typeof s==='object'&&('sp' in s||'bq' in s||'tk' in s); }
  function fire(instant){
    inst=!!instant;
    try{ window.dispatchEvent(new PopStateEvent('popstate',{state:null})); }catch(e){ try{ var ev=document.createEvent('Event'); ev.initEvent('popstate',false,false); window.dispatchEvent(ev); }catch(e2){} }
    inst=false;
  }
  history.pushState=function(st,t,u){
    if(isLayer(st)){ layers++; try{ P._layer(myName,1,false); }catch(e){} return; }
    return hPush.apply(history,arguments);
  };
  history.back=function(){ return history.go(-1); };
  history.go=function(n){
    if(typeof n==='number'&&n<0&&layers>=-n){ layers+=n; try{ P._layer(myName,n,true); }catch(e){} setTimeout(function(){ fire(false); },0); return; }
    return hGo.apply(history,arguments);
  };
  /* системный «назад» (родной жест, кнопка Android) пришёл в оболочку и адресован слою этой страницы */
  window.__hipLayerPop=function(instant){ if(layers<=0) return false; layers--; try{ P._layer(myName,-1,false); }catch(e){} fire(instant); return true; };
  window.__hipLayers=function(){ return layers; };
  /* «мгновенно»: слой закрывается без своей анимации, когда её уже нарисовал родной жест iOS */
  var mm0=window.matchMedia&&window.matchMedia.bind(window);
  if(mm0) window.matchMedia=function(q){
    var r=mm0(q);
    if(inst&&/prefers-reduced-motion\s*:\s*reduce/.test(String(q))) return {matches:true,media:String(q),onchange:null,addListener:function(){},removeListener:function(){},addEventListener:function(){},removeEventListener:function(){},dispatchEvent:function(){ return false; }};
    return r;
  };
  function local(a){
    var raw=a.getAttribute('href'); if(!raw||raw.charAt(0)==='#') return null;
    var t=a.getAttribute('target'); if(t&&t!=='_self') return null;
    if(a.hasAttribute('download')) return null;
    var u; try{ u=new URL(raw,location.href); }catch(e){ return null; }
    if(u.origin!==location.origin) return null;
    var dir=location.pathname.replace(/[^\/]*$/,''); if(u.pathname.indexOf(dir)!==0) return null;
    var rest=u.pathname.slice(dir.length); if(/\//.test(rest)) return null;
    return {file:rest,full:rest+u.search+u.hash};
  }
  // 1) в фазе перехвата только помечаем клик (preventDefault — родные обработчики страницы проверяют defaultPrevented и отходят в сторону);
  // 2) действие делаем на всплытии: если страница сама «съела» клик (например, ‹ в режиме правки остатков), до нас он не дойдёт
  document.addEventListener('click',function(e){
    if(e.defaultPrevented||e.button>0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey) return;
    var a=e.target&&e.target.closest&&e.target.closest('a[href]'); if(!a) return;
    var h=local(a); if(!h) return;
    e.preventDefault(); e.__hipH=h; e.__hipA=a;
  },true);
  document.addEventListener('click',function(e){
    var h=e.__hipH; if(!h) return; var a=e.__hipA;
    var dn=a.getAttribute('data-nav'), cards=/^(chai|bar)\.html$/;
    if(h.file===''||h.file==='index.html'||dn==='home'){ P.pop(); return; }
    P.push(h.full,{replace:cards.test(me)&&cards.test(h.file)});
  },false);
  /* от левого края: в режиме A оболочка тянет экран за пальцем (свой жест), в режиме B работает родной жест iOS */
  var gm=0, sx=0, sy=0, lx=0, lt=0, vel=0, off=0, hist=true; try{ hist=!!P.hist(); }catch(e){}
  // пока экран едет за пальцем, clientX внутри iframe сдвигается вместе с ним, поэтому считаем по screenX (или добавляем текущий сдвиг)
  function ax(t){ var s=t.screenX; if(typeof s==='number'&&isFinite(s)&&s!==0) return s-off; var tx=0; try{ tx=P.tx(); }catch(e){} return t.clientX+tx; }
  document.addEventListener('touchstart',function(e){
    gm=0; var t=e.touches&&e.touches[0]; if(!t) return;
    if(t.clientX<=44){ try{ P.edge(); }catch(er){} }
    if(hist||e.touches.length!==1||t.clientX>24) return;
    if(document.querySelector('.sh-pop.on,.dlg-ov,.sheet.on,.stop-ov')) return;
    var inLayer=layers>0||location.hash==='#edit';   // открыт слой страницы (или режим правки): жест закрывает его, а не уходит на предыдущий экран
    off=(typeof t.screenX==='number'&&isFinite(t.screenX))?t.screenX-t.clientX:0;
    gm=inLayer?3:1; sx=lx=t.clientX; sy=t.clientY; lt=Date.now(); vel=0;
  },{passive:true,capture:true});
  document.addEventListener('touchmove',function(e){
    if(!gm) return; var t=e.touches[0], x=ax(t), dx=x-sx, dy=t.clientY-sy;
    if(gm===3){
      var cx=t.clientX-sx, cy=t.clientY-sy, nw=Date.now();
      if(Math.abs(cy)>12&&Math.abs(cy)>Math.abs(cx)){ gm=0; return; }
      if(cx>8&&e.cancelable) e.preventDefault();
      vel=(t.clientX-lx)/Math.max(1,nw-lt); lx=t.clientX; lt=nw; return;
    }
    if(gm===1){
      if(Math.abs(dy)>10&&Math.abs(dy)>Math.abs(dx)){ gm=0; return; }
      if(dx>8&&dx>Math.abs(dy)*1.2){ var ok=false; try{ ok=P.gs(); }catch(er){} if(!ok){ gm=0; return; } gm=2; sx+=8; } else return;
    }
    if(e.cancelable) e.preventDefault();
    var now=Date.now(); vel=(x-lx)/Math.max(1,now-lt); lx=x; lt=now;
    try{ P.gm(Math.max(0,x-sx)); }catch(er){}
  },{passive:false,capture:true});
  function layerBack(){
    if(layers>0){ history.back(); return; }
    var b=document.getElementById('backBtn'); if(b) b.click();     // режим правки остатков: родной обработчик ‹ выходит из правки
  }
  function fin(c){
    if(gm===3){ gm=0; if(c) return; if(Date.now()-lt>90) vel=0; if(lx-sx>56||(vel>.45&&lx-sx>24)) layerBack(); return; }
    if(gm===2){ gm=0; if(Date.now()-lt>90) vel=0; try{ P.ge(Math.max(0,lx-sx),vel,c); }catch(er){} } else gm=0; }
  document.addEventListener('touchend',function(){ fin(false); },{passive:true,capture:true});
  document.addEventListener('touchcancel',function(){ fin(true); },{passive:true,capture:true});
  function ready(){
    try{ var bg=getComputedStyle(document.body).backgroundColor; if(bg&&bg!=='rgba(0, 0, 0, 0)'&&window.frameElement) window.frameElement.style.backgroundColor=bg; }catch(e){}
    var d=false; function go(){ if(d) return; d=true; try{ P._ready(window.name); }catch(e){} }
    requestAnimationFrame(function(){ requestAnimationFrame(go); }); setTimeout(go,160);
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',ready); else ready();
})();
