import {AirMap} from './map.js';
import {nearby,isClose} from './geo.js';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=name=>'<svg class="icon" aria-hidden="true"><use href="/icons.svg#'+name+'"></use></svg>';
document.querySelectorAll('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon));
const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const date=v=>v?fmt.format(new Date(v)):'—';
const time=v=>v?date(v).slice(11):'--:--:--';
const empty=(title,sub)=>'<div class="empty">'+icon('radar')+'<b>'+title+'</b><p>'+sub+'</p></div>';
const labels={accepted:'已接收',duplicate:'重复',late:'迟到',invalid:'无效',conflict:'同刻冲突'};
let state,own='',previousOwn='',active=new Map(),released='',selectedMode='',busy=false,lastLogs='',requestSeq=0;
let saved={};
try{saved=JSON.parse(sessionStorage.getItem('airspace-selection')||'{}')||{};}catch{}
const map=new AirMap(id=>focus(id,true));
function focus(id,fromMap){
  const t=state?.aircraft.find(a=>a.aircraftId===id);if(!t)return;
  map.focus(t);
  const card=cards.get(id);
  if(fromMap && card){card.querySelector('details').open=true;card.scrollIntoView({behavior:'smooth',block:'nearest'});}
  else $('map').scrollIntoView({behavior:'smooth',block:'nearest'});
}
function persist(){saved={generation:state.generation,own};try{sessionStorage.setItem('airspace-selection',JSON.stringify(saved));}catch{}}
function selectOwn(id){own=id;persist();render(state);}
const cards=new Map();
function renderFleet(distances){
  const tracks=state.aircraft,select=$('own');
  const options='<option value="">选择航空器</option>'+tracks.filter(a=>a.bindingStatus!=='unbound').map(a=>'<option value="'+esc(a.aircraftId)+'">'+esc(a.displayId)+'</option>').join('');
  if(select.dataset.options!==options){select.innerHTML=options;select.dataset.options=options;}
  select.value=own;select.disabled=tracks.every(a=>a.bindingStatus==='unbound');
  if(!tracks.length){
    $('fleet').innerHTML=empty('等待航空器位置','开始模拟回放，或通过本地接口发送定位。');cards.clear();return;
  }
  $('fleet').querySelector('.empty')?.remove();
  const ids=new Set(tracks.map(t=>t.aircraftId));
  for(const [id,el] of cards)if(!ids.has(id)){el.remove();cards.delete(id);}
  for(const t of tracks){
    const id=t.aircraftId,isOwn=id===own,stale=t.dataStatus==='stale';let el=cards.get(id);
    if(!el){
      el=document.createElement('article');el.className='craft';
      el.innerHTML='<div class="card-top"><div class="card-title"></div><button class="focus" title="在地图定位" aria-label="在地图定位">'+icon('locate')+'</button></div><p class="pos"></p><div class="fleet-foot"></div><div class="binding-note"></div><details><summary>定位详情</summary><p></p></details>';
      el.querySelector('button').onclick=()=>focus(id,false);$('fleet').append(el);cards.set(id,el);
    }
    el.classList.toggle('own',isOwn);
    el.querySelector('.card-title').innerHTML='<i class="dot '+(stale?'stale':isOwn?'self':'other')+'"></i>'+esc(id)+(isOwn?'<b>本机</b>':'');
    const coord=(n,axis)=>Math.abs(n).toFixed(7)+'°'+(axis==='lon'?(n<0?'W':'E'):(n<0?'S':'N'));
    el.querySelector('.pos').textContent=coord(t.lon,'lon')+'  '+coord(t.lat,'lat');
    const h=t.height==null?'高度未知 · 待核实':t.height.toFixed(1)+' m · '+(t.heightDatum==='takeoff'?'相对起飞地':'高度基准待核实');
    const metres=distances.find(d=>d.id===id)?.metres;
    el.querySelector('.fleet-foot').innerHTML='<span>'+h+'</span><span>'+(metres==null?'':Math.round(metres)+' m · ')+(stale?'已过期':'有效')+'</span>';
    el.querySelector('.binding-note').textContent=t.bindingStatus==='unbound'?'目标可见，飞手待核实':'';
    const age=Math.floor(t.ageMs/1000);
    el.querySelector('summary').textContent='定位 '+time(t.positionTime)+' · '+age+' 秒未更新';
    el.querySelector('details p').innerHTML='定位时间 '+date(t.positionTime)+'<br>后台接收 '+date(t.receivedAt)+'<br>来源 '+esc(t.source)+' · 接收点 '+esc(t.receiverId||'未知')+'<br>飞行标识 '+esc(t.flightId||'未知')+' · 机型 '+esc(t.uasModel||'未知')+'<br>'+({bound:'已绑定',unbound:'目标可见，飞手待核实',unknown:'绑定状态未知'}[t.bindingStatus]);
  }
}
function renderAlerts(distances) {
  const next=new Map(distances.filter(d=>isClose(d.metres)).map(d=>[d.id,d.metres]));
  const removed=[];
  for(const id of active.keys())if(!next.has(id)||own!==previousOwn){
    const reason=own!==previousOwn?'本机已切换':distances.some(d=>d.id===id)?'水平距离已恢复':'位置已过期或不可用';
    removed.push(previousOwn+' 与 '+id+' · '+reason);
  }
  if(removed.length)released='已解除：'+removed.join('；');
  if(next.size && !active.size && !removed.length)released='';
  active=next;previousOwn=own;
  $('alertCount').textContent=next.size;
  const msgs=[...next].map(([id,m])=>'<div class="alert-body warn"><strong>'+esc(own)+' 与 '+esc(id)+' 接近</strong><br>水平距离 '+m.toFixed(1)+' m</div>');
  if(!msgs.length){
    const self=state.aircraft.find(t=>t.aircraftId===own);
    const note=!own?'选择本机后监视附近航空器。':self?.dataStatus==='stale'?'本机位置已过期。':distances.length?'最近目标 '+distances[0].id+' · '+distances[0].metres.toFixed(1)+' m':'等待附近飞机的有效定位。';
    msgs.push('<div class="alert-body"><strong>暂无当前提醒</strong><small>'+esc(note)+'</small></div>');
  }
  if(released)msgs.push('<div class="alert-body release">'+esc(released)+'</div>');
  $('alerts').innerHTML=msgs.join('');
}
function renderLogs(){
  const s=state;if(!s)return;
  $('logCount').textContent=s.total+' 条报文';$('debug').querySelector('.expand').textContent=$('debug').open?'收起记录':'展开记录';
  if(!$('debug').open)return;
  const key=s.generation+'-'+s.total;if(key===lastLogs)return;lastLogs=key;
  const open=new Set([...$('records').querySelectorAll('details[open]')].map(el=>el.dataset.key));
  $('records').innerHTML=s.logs.length?s.logs.map(l=>{
    const key=s.generation+'-'+l.seq;
    return '<details class="record" data-key="'+esc(key)+'" '+(open.has(key)?'open':'')+'><summary><b class="result '+(l.result==='accepted'?'':'bad')+'">'+labels[l.result]+'</b><span>'+time(l.receivedAt)+'</span><strong>'+esc(l.fields.upicMsn||'未知编号')+'</strong><span>'+esc(l.reason)+'</span></summary><pre>'+esc(JSON.stringify({receivedAt:l.receivedAt,source:l.source,result:l.result,code:l.code,...l.fields},null,2))+'</pre></details>';
  }).join(''):empty('暂无报文','收到数据后可在这里核对字段与处理结果。');
}
function render(s,autoOwn=false){
  const reset=state?.generation!==s.generation;state=s;
  if(reset){active.clear();released='';own=saved.generation===s.generation?saved.own:'';previousOwn=own;}
  if(autoOwn){own='DEMO-A';persist();}
  if(own && !s.aircraft.some(t=>t.aircraftId===own&&t.bindingStatus!=='unbound')){own='';persist();}
  const replay=s.mode==='replay';
  $('clock').textContent=time(s.clock);document.querySelector('.clock small').textContent=replay?'演示 · UTC+8':'UTC+8';$('clock').title=replay?'北京时间（演示时钟）':'北京时间（服务端）';
  $('source').textContent=replay?'模拟回放':'本地接口测试';
  $('streamState').textContent=replay?(s.replay.finished?'上报结束':'回放中')+' · 第 '+s.replay.elapsedSec+' 秒':s.total?(s.validCount?'正在接收定位':s.aircraft.length?'位置已停更':'尚无有效定位'):'等待首条报文';
  $('validCount').textContent=s.validCount;$('totalTracks').textContent='已观测 '+s.aircraft.length+' 架 · 过期 '+(s.aircraft.length-s.validCount)+' 架';
  $('lastPacket').textContent=time(s.lastReceivedAt);$('packetDate').textContent=s.lastReceivedAt?date(s.lastReceivedAt).slice(0,10)+' · 北京时间':'后台实际接收时间';
  $('fleetCount').textContent=s.aircraft.length+' 架';$('local').disabled=!replay||busy;$('play').disabled=busy;
  $('play').querySelector('span').textContent=replay?'重新回放':'开始回放';
  const d=nearby(s.aircraft,own);renderFleet(d);renderAlerts(d);map.set(s.aircraft,own,reset);renderLogs();
}
function connection(ok){
  $('connection').textContent=ok?'服务端已连接':'与服务端连接中断';$('connection').classList.toggle('off',!ok);
  if(!ok){$('message').hidden=false;$('message').textContent='与服务端连接中断，画面保留最后一次同步状态。正在重试…';}
  else if($('message').textContent.includes('正在重试'))$('message').hidden=true;
}
async function poll(){
  const seq=++requestSeq;
  try{
    const r=await fetch('/api/aircraft',{signal:AbortSignal.timeout(3500)});if(!r.ok)throw Error();
    const s=await r.json();if(seq!==requestSeq||busy)return;connection(true);render(s);
  }catch{if(seq===requestSeq&&!busy)connection(false);}
}
async function changeMode(mode){
  if(busy)return;busy=true;++requestSeq;$('play').disabled=true;$('local').disabled=true;
  try{
    const r=await fetch('/api/mode',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode,generation:state?.generation}),signal:AbortSignal.timeout(4500)});
    const s=await r.json();if(!r.ok)throw Error(s.error||'切换失败');
    busy=false;connection(true);$('message').hidden=true;render(s,mode==='replay');
  }catch(e){$('message').hidden=false;$('message').textContent='数据源切换失败。'+e.message;}
  finally{busy=false;await poll();}
}
function askMode(mode){
  selectedMode=mode;
  if(state?.total || state?.mode==='replay'){
    $('dialogTitle').textContent=mode==='local'?'结束回放并切换到本地接口？':'清空本轮数据并重新回放？';$('confirm').showModal();
  }else changeMode(mode);
}
$('play').onclick=()=>askMode('replay');$('local').onclick=()=>askMode('local');
$('proceed').onclick=()=>{$('confirm').close();changeMode(selectedMode);};$('cancel').onclick=()=>$('confirm').close();
$('own').onchange=e=>selectOwn(e.target.value);$('debug').ontoggle=renderLogs;
async function loop(){if(!busy)await poll();setTimeout(loop,400);}
loop();
