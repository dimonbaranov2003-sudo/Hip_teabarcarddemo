/* HIPStop — общий стоп-лист: хранение в Google-таблице, очередь без сети, отметки на карточках */
(function(){
  if(window.HIPStop) return;
  var CK='hip:stop:cache', QK='hip:stop:q', WK='hip:stop:who';
  function jget(k,d){ try{ var v=localStorage.getItem(k); return v?JSON.parse(v):d; }catch(e){ return d; } }
  function jset(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} }
  function pad(n){ return (n<10?'0':'')+n; }
  function ymd(d){ return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()); }
  function today(){ return ymd(new Date()); }
  function addDays(s,n){ var p=s.split('-'), d=new Date(+p[0],+p[1]-1,+p[2]+n); return ymd(d); }
  function norm(s){ return String(s||'').toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').trim(); }
  function uid(){ return 's'+Date.now().toString(36)+Math.random().toString(36).slice(2,6); }
  var cache=jget(CK,{stop:[],t:0}), q=jget(QK,[]), subs=[], busy=false, URL_='', lastErr='', online=null;
  function emit(){ subs.forEach(function(f){ try{ f(); }catch(e){} }); }
  function saveQ(){ jset(QK,q); }

  // ----- представление: кэш + то, что ещё не ушло на сервер -----
  function view(){
    var rows=cache.stop.map(function(r){ return Object.assign({},r); }), td=today(), byId={};
    rows.forEach(function(r){ byId[r.id]=r; });
    q.forEach(function(op){
      if(op.t==='add'){ if(!byId[op.id]){ var r={id:op.id,kind:op.kind,name:op.name,note:op.note||'',who:op.who||'',date:op.date,ts:op.ts,rdate:'',rts:'',rwho:'',pending:1}; rows.push(r); byId[op.id]=r; } }
      else if(op.t==='del'){ var x=byId[op.id]; if(x&&!x.rdate){ x.rdate=op.date; x.rts=op.ts; x.rwho=op.who||''; x.pending=1; } }
    });
    return rows;
  }
  function active(){ return view().filter(function(r){ return !r.rdate; }); }
  function find(kind,name){ var n=norm(name); return active().filter(function(r){ return r.kind===kind&&norm(r.name)===n; })[0]||null; }
  // состояние на конец дня d: что было в стопе
  function atEndOf(d){ return view().filter(function(r){ return r.date<=d&&(!r.rdate||r.rdate>d); }); }

  // ----- сеть -----
  function sheetUrl(){
    if(URL_) return Promise.resolve(URL_);
    try{ for(var i=0;i<localStorage.length;i++){ var k=localStorage.key(i); if(k.indexOf('hip:sheetUrl:')===0){ var v=localStorage.getItem(k); if(v){ URL_=v; return Promise.resolve(v); } } } }catch(e){}
    return fetch('data/shifts.json',{cache:'no-store'}).then(function(r){ return r.json(); }).then(function(j){ URL_=(j&&j.shiftUrl)||''; return URL_; }).catch(function(){ return ''; });
  }
  function jfetch(url,opt){ return fetch(url,opt).then(function(r){ return r.json(); }).then(function(j){ if(!j||j.ok===false) throw new Error((j&&j.error)||'Таблица ответила ошибкой'); return j; }); }
  function flush(){
    if(busy||!q.length) return Promise.resolve();
    busy=true;
    return sheetUrl().then(function(u){
      if(!u) throw new Error('нет адреса таблицы');
      var p=Promise.resolve();
      q.slice().forEach(function(op){
        p=p.then(function(){
          var body=op.t==='add'?{action:'stopAdd',id:op.id,kind:op.kind,name:op.name,note:op.note,who:op.who,date:op.date,ts:op.ts}:{action:'stopDel',id:op.id,who:op.who,date:op.date,ts:op.ts};
          return jfetch(u,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(body)});
        }).then(function(){ q=q.filter(function(x){ return !(x.t===op.t&&x.id===op.id); }); saveQ(); });
      });
      return p;
    }).then(function(){ busy=false; if(q.length) return flush(); }).catch(function(e){ busy=false; lastErr=String(e&&e.message||e); });
  }
  var lastTry=0;
  function refresh(force){
    var now=Date.now(); if(!force&&now-lastTry<30000) return Promise.resolve();
    lastTry=now;
    return flush().then(sheetUrl).then(function(u){
      if(!u) throw new Error('нет адреса таблицы');
      return jfetch(u+(u.indexOf('?')<0?'?':'&')+'action=stop&today='+today(),{cache:'no-store'});
    }).then(function(j){ cache={stop:j.stop||[],t:Date.now()}; jset(CK,cache); online=true; lastErr=''; emit(); })
      .catch(function(e){ online=false; lastErr=String(e&&e.message||e); emit(); });
  }
  function who(){ try{ return localStorage.getItem(WK)||localStorage.getItem('hip:kitchen:who')||''; }catch(e){ return ''; } }
  function setWho(n){ try{ localStorage.setItem(WK,n); }catch(e){} }
  function add(o){
    var kind=o.kind==='tea'||o.kind==='bar'?o.kind:'other', name=String(o.name||'').trim().replace(/\s+/g,' ');
    if(!name||find(kind,name)) return null;
    var op={t:'add',id:uid(),kind:kind,name:name,note:String(o.note||'').trim(),who:o.who||who(),date:today(),ts:new Date().toISOString()};
    q.push(op); saveQ(); emit(); flush().then(function(){ return refresh(true); }); return op.id;
  }
  function del(id,w){
    var r=view().filter(function(x){ return x.id===id; })[0]; if(!r||r.rdate) return;
    q.push({t:'del',id:id,who:w||who(),date:today(),ts:new Date().toISOString()}); saveQ(); emit(); flush().then(function(){ return refresh(true); });
  }
  function undoAdd(id){ // отмена только что созданной (ещё в очереди или уже на сервере): снимаем
    var i=q.map(function(x){ return x.t+x.id; }).indexOf('add'+id);
    if(i>-1&&!busy){ q.splice(i,1); saveQ(); emit(); } else del(id);
  }

  // ----- отметки на карточках карт -----
  var CSS_DONE=false;
  function css(){
    if(CSS_DONE||!document.head) return; CSS_DONE=true;
    var s=document.createElement('style'); s.id='stop-css';
    s.textContent='.stop-badge{display:inline-block;vertical-align:middle;margin-left:8px;padding:2px 7px;border-radius:6px;background:#C23B2B;color:#fff;font:800 .6rem/1.2 ui-sans-serif,-apple-system,Arial,sans-serif;letter-spacing:.07em;text-transform:uppercase;white-space:nowrap}'+
    '.stop-btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;margin:12px 0 4px;height:44px;border:0;border-radius:12px;background:var(--field,rgba(120,100,80,.12));color:var(--ink,#222);font:600 .88rem ui-sans-serif,-apple-system,Arial,sans-serif;cursor:pointer;box-shadow:inset 0 0 0 1px var(--line,rgba(0,0,0,.1))}'+
    '.stop-btn.on{background:rgba(194,59,43,.12);color:#C23B2B;box-shadow:inset 0 0 0 1px rgba(194,59,43,.35)}'+
    '.stop-btn:active{transform:scale(.98)}'+
    '.stop-toast{width:max-content;max-width:calc(100vw - 32px);position:fixed;left:50%;bottom:calc(24px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:900;background:#2B2622;color:#F4ECDF;padding:11px 16px;border-radius:14px;font:600 .88rem ui-sans-serif,-apple-system,Arial,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35);display:flex;gap:14px;align-items:center;max-width:92vw}'+
    '.stop-toast button{border:0;background:none;color:#E0B079;font:700 .88rem ui-sans-serif,-apple-system,Arial,sans-serif;cursor:pointer;padding:0}'+
    '.stop-ov{position:fixed;inset:0;z-index:910;background:rgba(10,6,4,.5);display:flex;align-items:flex-end;justify-content:center}'+
    '.stop-sh{width:100%;max-width:520px;background:var(--surface,#fff);color:var(--ink,#222);border-radius:22px 22px 0 0;padding:20px 18px calc(20px + env(safe-area-inset-bottom,0px));font-family:ui-sans-serif,-apple-system,Arial,sans-serif;box-shadow:0 -10px 40px rgba(0,0,0,.25)}'+
    '.stop-sh h3{margin:0 0 4px;font-size:1.05rem}.stop-sh p{margin:0 0 12px;color:var(--muted,#777);font-size:.86rem}'+
    '.stop-sh input{width:100%;box-sizing:border-box;height:46px;border:0;border-radius:12px;padding:0 14px;margin-bottom:10px;background:var(--field,rgba(120,100,80,.1));color:var(--ink,#222);font:500 16px ui-sans-serif,-apple-system,Arial,sans-serif;outline:0}'+
    '.stop-sh .go{width:100%;height:48px;border:0;border-radius:12px;background:#C23B2B;color:#fff;font:700 .95rem ui-sans-serif,-apple-system,Arial,sans-serif;cursor:pointer}';
    document.head.appendChild(s);
  }
  function toast(msg,undo){
    css(); var old=document.querySelector('.stop-toast'); if(old) old.remove();
    var t=document.createElement('div'); t.className='stop-toast'; var sp=document.createElement('span'); sp.textContent=msg; t.appendChild(sp);
    if(undo){ var b=document.createElement('button'); b.type='button'; b.textContent='Отменить'; b.onclick=function(){ undo(); t.remove(); }; t.appendChild(b); }
    document.body.appendChild(t); setTimeout(function(){ if(t.parentNode) t.remove(); },5000);
  }
  function askWho(cb){
    css(); var ov=document.createElement('div'); ov.className='stop-ov'; var sh=document.createElement('div'); sh.className='stop-sh';
    sh.innerHTML='<h3>Как тебя записать?</h3><p>Имя увидят остальные: кто отметил позицию в стопе.</p><input type="text" maxlength="40" placeholder="Имя" autocomplete="off"><button type="button" class="go">Продолжить</button>';
    ov.appendChild(sh); document.body.appendChild(ov); var inp=sh.querySelector('input'); setTimeout(function(){ inp.focus(); },60);
    function ok(){ var v=inp.value.trim(); if(!v){ inp.focus(); return; } setWho(v); ov.remove(); cb(v); }
    sh.querySelector('.go').onclick=ok; inp.addEventListener('keydown',function(e){ if(e.key==='Enter') ok(); });
    ov.addEventListener('click',function(e){ if(e.target===ov) ov.remove(); });
  }
  function cardName(card){
    var nm=card.querySelector('.card-name'); if(!nm) return '';
    var c=nm.cloneNode(true), pn=c.querySelector('.prep-note'); if(pn) pn.remove();
    var b=c.querySelector('.stop-badge'); if(b) b.remove();
    return c.textContent.replace(/\s+/g,' ').trim();
  }
  function toggle(kind,name){
    var go=function(){
      var ex=find(kind,name);
      if(ex){ del(ex.id); toast('«'+name+'» вернули в продажу',function(){ add({kind:kind,name:name}); }); }
      else { var id=add({kind:kind,name:name}); toast('«'+name+'» в стопе',function(){ undoAdd(id); }); }
    };
    if(!who()) askWho(go); else go();
  }
  function mark(card,kind){
    css(); if(!card||card.nodeType!==1) return;
    var name=cardName(card); if(!name) return;
    var on=!!find(kind,name), nm=card.querySelector('.card-name');
    card.classList.toggle('is-stop',on);
    var b=card.querySelector('.stop-badge');
    if(on&&!b&&nm){ b=document.createElement('span'); b.className='stop-badge'; b.textContent='стоп'; nm.appendChild(b); }
    if(!on&&b) b.remove();
    var inner=card.querySelector('.card-content-inner')||card.querySelector('.card-content');
    if(inner){
      var btn=inner.querySelector(':scope > .stop-btn');
      if(!btn){ btn=document.createElement('button'); btn.type='button'; btn.className='stop-btn'; btn.addEventListener('click',function(e){ e.stopPropagation(); toggle(kind,cardName(card)); }); inner.appendChild(btn); }
      btn.classList.toggle('on',on); btn.textContent=on?'Вернули в продажу':'Поставить в стоп-лист';
    }
  }
  function markAll(root,kind){ (root||document).querySelectorAll('details.card').forEach(function(c){ mark(c,kind); }); }
  function auto(kind){
    function run(){ markAll(document,kind); }
    run(); subs.push(run);
    if(!document.getElementById('stop-dim')){ var s=document.createElement('style'); s.id='stop-dim'; s.textContent='details.card.is-stop .card-name{opacity:.62}'; document.head.appendChild(s); }
    refresh();
    document.addEventListener('visibilitychange',function(){ if(!document.hidden) refresh(); });
    window.addEventListener('online',function(){ refresh(true); });
  }
  window.HIPStop={view:view,active:active,atEndOf:atEndOf,find:find,add:add,del:del,undoAdd:undoAdd,refresh:refresh,flush:flush,subscribe:function(f){ subs.push(f); },who:who,setWho:setWho,askWho:askWho,toast:toast,mark:mark,markAll:markAll,auto:auto,toggle:toggle,today:today,addDays:addDays,norm:norm,
    status:function(){ return {online:online,pending:q.length,err:lastErr,t:cache.t}; }};
})();
