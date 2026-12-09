import test from 'node:test';
import assert from 'node:assert/strict';
import {Monitor} from '../state.js';
import {distance,isClose,nearby} from '../web/geo.js';
import {createService} from '../server.js';

const initial=Date.parse('2026-12-09T10:00:00+08:00');
const base={upicMsn:'A',timeStamp:'20261209100000',uavLonLat:'1211000000|315000000',coordinate:1,height:300,source:'接口测试'};
function setup(){let ms=0;return {monitor:new Monitor({wall:()=>initial+ms,mono:()=>ms}),at:s=>ms=s*1000};}
async function api(t,options={}){
  const srv=createService(options);
  await new Promise(resolve=>srv.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>srv.close(resolve)));
  const url='http://127.0.0.1:'+srv.address().port;
  const post=(path,obj,headers={})=>fetch(url+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(obj)});
  return {url,post};
}

test('回放 0/2/4/5/6/7/17/19 秒，重播清空上一轮',()=>{
  const {monitor:m,at}=setup();assert.equal(m.snapshot().aircraft.length,0);m.reset('replay');
  const steps=[[0,284,2],[2,76,2],[4,275,2],[5,275,2],[6,275,2],[7,275,2],[17,null,1],[19,null,0]];
  for(const [s,range,count] of steps){
    at(s);const snap=m.snapshot();assert.equal(snap.aircraft.length,2);assert.equal(snap.validCount,count);
    const [a,b]=snap.aircraft;if(s===0){assert.equal(a.lon,121.1);assert.equal(a.lat,31.5);assert.equal(a.height,30);}
    const d=nearby(snap.aircraft,'DEMO-A');if(range==null)assert.equal(d.length,0);else assert.equal(Math.round(d[0].metres),range);
    if(s>=4){assert.equal(a.lon,121.10025);assert.equal(b.lon,121.10315);}
    if(s===17){assert.equal(a.ageMs,15000);assert.equal(b.ageMs,13000);}
  }
  assert.deepEqual(m.logs.slice(0,3).map(l=>l.result),['duplicate','invalid','late']);
  assert.equal(m.logs[1].code,'coordinate_unknown');assert.equal(m.total,8);
  const round=m.generation;m.reset('replay');assert.notEqual(m.generation,round);assert.equal(m.total,2);
});

test('拒绝未知、未来、越界和未转换坐标；拒绝错误类型；高度缺失保留平面位置',()=>{
  const {monitor:m}=setup();
  for(const diff of [{timeStamp:'19691231235959'},{timeStamp:'20260230100000'},{timeStamp:'20261209100003'},
    {coordinate:2},{coordinate:9},{uavLonLat:'-10000000|-10000000'},{uavLonLat:'0|910000000'},
    {uavLonLat:'1800000001|0'},{uavLonLat:' |0'},{uavLonLat:'121.10|31.50'}, {uavLonLat:undefined,uavControlStationSite:base.uavLonLat}]){
    assert.equal(m.ingest({...base,...diff}).body.result,'invalid');
  }
  assert.equal(m.tracks.size,0);assert.ok(m.lastReceivedAt);
  for(const raw of [null,[],{...base,timeStamp:20261209100000},{...base,coordinate:'1'},{...base,height:[]}]){
    assert.equal(m.ingest(raw).http,422);
  }
  assert.equal(m.ingest({...base,height:-999999,heightDatum:''}).body.result,'accepted');
  assert.equal(m.tracks.get('A').height,null);assert.equal(m.tracks.get('A').heightDatum,'unknown');
});

test('多接收点去重、同刻冲突、迟到不覆盖；以有效定位时间过期',()=>{
  const {monitor:m,at}=setup();m.ingest({...base,receiverId:'RX1'});at(13);
  for(const [diff,result] of [[{receiverId:'RX2',source:'另一路'},'duplicate'],[{height:400},'conflict'],
    [{timeStamp:'20261209095959'},'late'],[{uavLonLat:'x'},'invalid']]){
    assert.equal(m.ingest({...base,...diff}).body.result,result);
  }
  at(14.999);assert.equal(m.snapshot().validCount,1);at(15);const snap=m.snapshot();
  assert.equal(snap.validCount,0);assert.equal(snap.aircraft.length,1);assert.equal(snap.aircraft[0].height,30);
  assert.equal(snap.aircraft[0].receivedAt,new Date(initial).toISOString());assert.notEqual(snap.lastReceivedAt,snap.aircraft[0].receivedAt);
});

test('100 米严格边界、多目标排序、本机过期与目标过期',()=>{
  assert.deepEqual([99.999,100,100.001].map(isClose),[true,false,false]);
  const aircraft=[['A',0],['B',.0007],['C',.0003],['D',.002]].map(([id,lon])=>({aircraftId:id,lon,lat:0,dataStatus:'valid'}));
  assert.equal(distance(aircraft[0],aircraft[0]),0);
  const targets=()=>nearby(aircraft,'A').filter(d=>isClose(d.metres)).map(d=>d.id);
  assert.deepEqual(targets(),['C','B']);aircraft[2].dataStatus='stale';assert.deepEqual(targets(),['B']);
  aircraft[0].dataStatus='stale';assert.deepEqual(targets(),[]);
});

test('HTTP 全链路更新与拒绝、模式隔离、错误响应和调试白名单',async t=>{
  const {monitor,at}=setup();const {url,post}=await api(t,{monitor});
  const send=async data=>(await post('/api/positions',data)).json();
  assert.equal((await send({...base,secret:'private',receivedAt:'forged'})).result,'accepted');at(2);
  const moved={...base,timeStamp:'20261209100002',uavLonLat:'1211010000|315000000'};
  for(const [data,result] of [[moved,'accepted'],[base,'late'],[moved,'duplicate'],[{...moved,height:50},'conflict'],[{...moved,uavLonLat:'unknown'},'invalid']]){
    assert.equal((await send(data)).result,result);
  }
  let snap=await(await fetch(url+'/api/aircraft')).json();
  assert.equal(snap.aircraft.length,1);assert.equal(snap.aircraft[0].lon,121.101);assert.equal(snap.total,6);
  assert.ok(!JSON.stringify(snap).includes('private'));assert.ok(!JSON.stringify(snap).includes('forged'));
  assert.equal((await post('/api/positions',{...base,height:'10'})).status,422);
  assert.equal((await post('/api/positions',base,{'Content-Type':'text/plain'})).status,415);
  assert.equal((await post('/api/positions',{extra:'x'.repeat(17000)})).status,413);
  assert.equal((await fetch(url+'/api/positions',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'})).status,400);
  assert.equal((await post('/api/mode',{mode:'local'},{Origin:'https://example.org'})).status,403);
  await post('/api/mode',{mode:'replay'});assert.equal((await post('/api/positions',base)).status,409);
  assert.equal((await post('/api/mode',{mode:'local',generation:snap.generation})).status,409);
  snap=await(await post('/api/mode',{mode:'local'})).json();assert.equal(snap.aircraft.length,0);
  for(let i=0;i<72;i++)monitor.ingest(base);assert.equal(monitor.logs.length,60);
});

test('局域网服务要求口令，同源页面和 API 统一鉴权',async t=>{
  assert.throws(()=>createService({lan:true}));const {url}=await api(t,{lan:true,password:'test-pass'});
  for(const path of ['/','/api/aircraft']){
    assert.equal((await fetch(url+path)).status,401);
    assert.equal((await fetch(url+path,{headers:{Authorization:'Basic '+Buffer.from('monitor:test-pass').toString('base64')}})).status,200);
  }
});
