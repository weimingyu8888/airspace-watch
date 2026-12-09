import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {timingSafeEqual, createHash} from 'node:crypto';
import {Monitor} from './state.js';

const assets = new Map(['index.html','style.css','app.js','map.js','geo.js','area.json','icons.svg','guide.html','favicon.svg'].map(name=>['/'+name, new URL('./web/'+name,import.meta.url)]));
assets.set('/',assets.get('/index.html'));
const types={'.html':'text/html','.json':'application/json','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};

async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0].trim()!=='application/json') throw Object.assign(new Error('请使用 application/json'),{status:415});
  const chunks=[]; let size=0;
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    size+=chunk.length;
    if (size>16384) {req.resume(); throw Object.assign(new Error('单条请求上限为 16 KiB'),{status:413});}
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch {throw Object.assign(new Error('JSON 语法错误'),{status:400});}
}

const digest=s=>createHash('sha256').update(s).digest();
export function createService({monitor=new Monitor(), password='', lan=false}={}) {
  if (lan && !password) throw new Error('局域网模式需要设置 AIRSPACE_PASSWORD');
  const service=http.createServer(async(req,res)=>{
    const send=(status,body)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(body));
    };
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    try {
      const base=new URL('http://'+req.headers.host);
      if (!lan && !['127.0.0.1','localhost','[::1]'].includes(base.hostname)) return send(403,{error:'仅接受本机地址'});
      if (password) {
        const expected='Basic '+Buffer.from('monitor:'+password).toString('base64');
        if (!timingSafeEqual(digest(req.headers.authorization||''),digest(expected))) {
          res.setHeader('WWW-Authenticate','Basic realm="Airspace"');
          return send(401,{error:'需要局域网登录'});
        }
      }
      const path=new URL(req.url,base).pathname;
      if (req.method==='GET' && path==='/api/aircraft') return send(200,monitor.snapshot());
      if (req.method==='POST' && ['/api/positions','/api/mode'].includes(path)) {
        if (req.headers.origin && req.headers.origin!==base.origin) return send(403,{error:'仅允许同源请求'});
        const generation=monitor.generation;
        const body=await readBody(req);
        if (generation!==monitor.generation) return send(409,{error:'接收期间数据源已切换，请重试'});
        if (path==='/api/mode') {
          if (!['local','replay'].includes(body?.mode)) return send(422,{error:'mode 应为 local 或 replay'});
          if (body.generation && body.generation!==generation) return send(409,{error:'当前数据轮次已经改变，请刷新'});
          monitor.reset(body.mode);
          return send(200,monitor.snapshot());
        }
        if (monitor.mode!=='local') return send(409,{error:'回放期间拒绝外部数据，请先切换到本地接口'});
        const {http:status,body:result}=monitor.ingest(body);
        return send(status,result);
      }
      if (req.method==='GET' && assets.has(path)) {
        const url=assets.get(path);
        const bytes=await readFile(url);
        res.writeHead(200,{'Content-Type':types[extname(url.pathname)]+'; charset=utf-8'}); res.end(bytes); return;
      }
      send(404,{error:'入口不存在'});
    } catch (err) {
      if (!res.headersSent) send(err.status||500,{error:err.status?err.message:'服务处理失败'});
    }
  });
  const timer=setInterval(()=>monitor.tick(),50);timer.unref();
  service.once('close',()=>clearInterval(timer));
  return service;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const host=process.env.AIRSPACE_HOST||'127.0.0.1', port=Number(process.env.AIRSPACE_PORT||8765);
  const futureMs=Number(process.env.AIRSPACE_FUTURE_MS??2000);
  if (!Number.isSafeInteger(futureMs)||futureMs<0) throw new Error('AIRSPACE_FUTURE_MS 应为非负整数');
  const server=createService({monitor:new Monitor({futureMs}),password:process.env.AIRSPACE_PASSWORD,
    lan:!['127.0.0.1','::1','localhost'].includes(host)});
  server.on('error',err=>{console.error('启动失败',err.message);process.exitCode=1;});
  server.listen(port,host,()=>console.log('空域态势台已启动  http://'+(host.includes(':')?'['+host+']':host)+':'+port));
}
