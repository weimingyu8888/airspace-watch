// 在页面切换到“本地接口”后运行。两条观测使用发送当时的北京时间。
const endpoint = new URL('/api/positions', process.env.AIRSPACE_URL || 'http://127.0.0.1:8765');
const headers = {'Content-Type':'application/json'};
if (process.env.AIRSPACE_PASSWORD) {
  headers.Authorization='Basic '+Buffer.from('monitor:'+process.env.AIRSPACE_PASSWORD).toString('base64');
}
for (const lon of ['1211000000','1211012000']) {
  const timeStamp=new Date(Date.now()+8*3600000).toISOString().slice(0,19).replace(/\D/g,'');
  const payload={upicMsn:'LOCAL-01',timeStamp,uavLonLat:lon+'|315000000',coordinate:1,height:300,
    bindingStatus:'bound',source:'本地发送脚本',receiverId:'RX-01'};
  const response=await fetch(endpoint,{method:'POST',headers,body:JSON.stringify(payload)});
  const result=await response.json();
  console.log(response.status, payload.uavLonLat, result);
  if (!response.ok || result.result!=='accepted') {process.exitCode=1;break;}
  if (lon==='1211000000') await new Promise(resolve=>setTimeout(resolve,2000));
}
