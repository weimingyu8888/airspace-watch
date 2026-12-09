// Optional end-to-end evidence run with Playwright and a locally installed Chrome.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createService} from '../server.js';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../',import.meta.url));
const out=fileURLToPath(new URL('../docs/',import.meta.url));
await mkdir(out,{recursive:true});
const service=createService();
await new Promise(resolve=>service.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+service.address().port;
const browser=await chromium.launch(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{channel:'chrome'});
try{
  const a=await browser.newContext({viewport:{width:1440,height:960}});
  const b=await browser.newContext({viewport:{width:390,height:844},isMobile:true,deviceScaleFactor:1,hasTouch:true});
  const desk=await a.newPage(),phone=await b.newPage(),errors=[];
  for(const page of [desk,phone])page.on('pageerror',err=>errors.push(err.message));
  await Promise.all([desk.goto(url),phone.goto(url)]);
  const until=(page,selector,expected)=>page.waitForFunction(([sel,text])=>document.querySelector(sel)?.textContent.includes(text),[selector,expected],{timeout:9000});
  await until(desk,'#streamState','等待首条报文');
  await desk.click('#play');await until(desk,'#totalTracks','已观测 2 架');
  assert.equal(await desk.locator('#own').inputValue(),'DEMO-A');
  await phone.selectOption('#own','DEMO-B');await phone.reload();await phone.waitForFunction(()=>document.querySelector('#own').value==='DEMO-B');
  assert.equal(await desk.locator('#own').inputValue(),'DEMO-A');
  await until(desk,'.alert-body.warn','DEMO-A 与 DEMO-B 接近');
  await until(phone,'.alert-body.warn','DEMO-B 与 DEMO-A 接近');
  for(const page of [desk,phone]){
    assert.equal(await page.locator('.pin').evaluateAll(els=>els.every(el=>{
      const pin=el.getBoundingClientRect(),map=document.querySelector('#map').getBoundingClientRect();
      return pin.left>=map.left && pin.right<=map.right && pin.top>=map.top && pin.bottom<=map.bottom;
    })),true);
    assert.match(await page.locator('#scaleLabel').innerText(),/^\d/);
  }
  console.log('接近',await desk.locator('#alerts').innerText());
  await Promise.all([desk.screenshot({path:out+'01-双机接近.png',fullPage:true}),phone.screenshot({path:out+'03-手机视图.png',fullPage:true})]);
  assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await until(desk,'#alerts','水平距离已恢复');console.log('分离',await desk.locator('#alerts').innerText());
  await desk.locator('#debug > summary').click();await until(desk,'#records','重复');
  for(const word of ['迟到','未知值','重复'])assert.ok((await desk.locator('#records').innerText()).includes(word));
  await desk.locator('#fleet button').last().click();await desk.locator('#markers button').first().click();
  assert.equal(await desk.locator('.craft details').first().getAttribute('open'),'');
  await desk.locator('#debug > summary').click();
  await desk.waitForFunction(()=>document.querySelector('#validCount').textContent==='1',{},{timeout:20000});
  assert.equal(await desk.locator('.pin').count(),2);await until(desk,'#validCount','0');
  assert.equal(await desk.locator('.pin[aria-label*="过期"]').count(),2);
  await desk.screenshot({path:out+'02-位置过期.png',fullPage:true});console.log('过期',await desk.locator('#totalTracks').innerText());
  await desk.click('#local');await desk.click('#cancel');assert.equal(await desk.locator('#source').innerText(),'模拟回放');
  await desk.click('#local');await desk.click('#proceed');await until(desk,'#source','本地接口测试');
  const sender=spawn(process.execPath,['examples/send.js'],{cwd:root,env:{...process.env,AIRSPACE_URL:url},stdio:['ignore','pipe','pipe']});
  const sent=new Promise((resolve,reject)=>{sender.once('error',reject);sender.once('close',code=>code===0?resolve():reject(Error('sender '+code)));});
  await until(desk,'.pos','121.1000000');const first=await desk.locator('.pin').evaluate(el=>el.style.left);
  await until(desk,'.pos','121.1012000');assert.notEqual(await desk.locator('.pin').evaluate(el=>el.style.left),first);
  assert.equal(await desk.locator('.pin').count(),1);await sent;console.log('本地请求 LOCAL-01 两次移动同一点');
  await desk.selectOption('#own','LOCAL-01');
  const stamp=new Date(Date.now()+8*3600000).toISOString().slice(0,19).replace(/\D/g,'');
  for(const [id,lon] of [['NEAR-1',1211014000],['NEAR-2',1211013000]]){
    const r=await fetch(url+'/api/positions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({upicMsn:id,timeStamp:stamp,uavLonLat:lon+'|315000000',coordinate:1,heightDatum:'',bindingStatus:'unbound'})});
    assert.equal((await r.json()).result,'accepted');
  }
  await until(desk,'#alertCount','2');
  assert.ok((await desk.locator('.warn').first().innerText()).includes('NEAR-2'));
  assert.equal(await desk.locator('#own option[value^="NEAR"]').count(),0);
  assert.equal(await desk.locator('.binding-note').filter({hasText:'目标可见，飞手待核实'}).count(),2);
  assert.ok((await desk.locator('#fleet').innerText()).includes('高度未知'));
  await desk.selectOption('#own','');await until(desk,'#alerts','本机已切换');await until(desk,'#alertCount','0');
  await desk.selectOption('#own','LOCAL-01');await until(desk,'#alertCount','2');
  await a.route('**/api/aircraft',r=>r.abort());await until(desk,'#message','连接中断');
  const frozen=await desk.locator('#fleet').innerText();await desk.waitForTimeout(1150);assert.equal(frozen,await desk.locator('#fleet').innerText());
  await a.unroute('**/api/aircraft');await until(desk,'#connection','已连接');
  await a.route('**/area.json',r=>r.abort());await desk.reload();await until(desk,'#mapTitle','不可用');await until(desk,'#totalTracks','已观测 3 架');
  assert.equal(await desk.locator('.pin').count(),3);
  await desk.waitForFunction(()=>document.querySelector('#alerts').textContent.includes('位置已过期'),{},{timeout:20000});
  assert.equal(await desk.locator('.warn').count(),0);
  await desk.getByRole('link',{name:'使用说明'}).click();await until(desk,'h1','使用说明');
  assert.deepEqual(errors,[]);console.log('多目标、未绑定、高度未知、断连恢复、底图失败、说明入口通过');
}finally{await browser.close();await new Promise(resolve=>service.close(resolve));}
