import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync(new URL('./data/replay.json', import.meta.url)));
const rawKeys = ['upicMsn','uasModel','timeStamp','uavLonLat','coordinate','height','heightDatum','flightId','orderId','source','receiverId','bindingStatus'];
const textKeys = rawKeys.filter(k => !['coordinate','height'].includes(k));
const historySize = 60;

function stamp(value) {
  const match = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(value ?? '');
  if (!match) return NaN;
  const [, y, m, d, h, min, s] = match;
  const local = Date.parse(`${y}-${m}-${d}T${h}:${min}:${s}Z`);
  if (!Number.isFinite(local) || new Date(local).toISOString().slice(0,19).replace(/\D/g,'') !== value) return NaN;
  return local - 8 * 3600000;
}

export function parsePosition(raw, now, futureMs, mode) {
  const invalid = (reason, code='invalid', http=200) => ({result:'invalid', reason, code, http});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid('请求体应为单条 JSON 对象','type',422);
  for (const key of textKeys) {
    if (raw[key] != null && (typeof raw[key] !== 'string' || raw[key].length > 128)) return invalid(key+' 应为不超过 128 字符的文本','type',422);
  }
  for (const key of ['coordinate','height']) {
    if (raw[key] != null && !Number.isSafeInteger(raw[key])) return invalid(key+' 应为整数','type',422);
  }
  const id = raw.upicMsn?.trim();
  if (!id) return invalid('缺少飞机编号 upicMsn');
  if (raw.timeStamp === '19691231235959') return invalid('定位时间未知','time_unknown');
  const time = stamp(raw.timeStamp);
  if (!Number.isFinite(time)) return invalid('定位时间格式或日期无效');
  if (time > now + futureMs) return invalid('定位时间超过允许的未来偏差','future');
  if (raw.uavLonLat === '-10000000|-10000000') return invalid('无人机坐标为未知值','coordinate_unknown');
  if (!/^-?\d{1,10}\|-?\d{1,10}$/.test(raw.uavLonLat ?? '')) return invalid('坐标应为以竖线分隔的放大整数经纬度');
  const [lon,lat] = raw.uavLonLat.split('|').map(v=>Number(v)/1e7);
  if (Math.abs(lon)>180 || Math.abs(lat)>90) return invalid('经纬度超出范围');
  if (raw.coordinate !== 1) return invalid(raw.coordinate===2?'CGCS2000 尚缺转换参数，暂缓绘点':'坐标基准未知，暂缓绘点');
  const bindingStatus=raw.bindingStatus ?? 'unknown';
  if (!['bound','unbound','unknown'].includes(bindingStatus)) return invalid('绑定状态无效');
  const height = raw.height == null || raw.height === -999999 ? null : raw.height/10;
  const position = {aircraftId:id, displayId:id, flightId:raw.flightId || raw.orderId || null,
    source:raw.source?.trim() || (mode==='replay'?'模拟回放':'本地接口'), receiverId:raw.receiverId || null,
    positionTime:new Date(time).toISOString(), coordinate:1, lon, lat, height,
    heightDatum:raw.heightDatum === undefined ? 'takeoff' : (raw.heightDatum || 'unknown'),
    uasModel:raw.uasModel || null, bindingStatus};
  return {result:'accepted',reason:'已更新有效位置',position};
}

export class Monitor {
  constructor({wall=Date.now, mono=()=>performance.now(), futureMs=2000}={}) {
    this.wall=wall; this.mono=mono; this.futureMs=futureMs;
    this.reset('local');
  }
  reset(mode) {
    this.mode=mode; this.generation=randomUUID(); this.started=this.mono();
    this.next=0; this.tracks=new Map(); this.logs=[]; this.total=0; this.lastReceivedAt=null;
    this.tick();
  }
  now() {
    return this.mode==='replay' ? Date.parse(fixture.startLocal)+this.mono()-this.started : this.wall();
  }
  tick() {
    if (this.mode!=='replay') return;
    const elapsed=this.mono()-this.started;
    while (this.next<fixture.events.length && fixture.events[this.next].offsetSec*1000<=elapsed) {
      this.ingest(fixture.events[this.next++].payload);
    }
  }
  ingest(raw) {
    const receivedAt = new Date(this.wall()).toISOString();
    this.lastReceivedAt=receivedAt;
    const now=this.now();
    let {result, reason, code, http=200, position}=parsePosition(raw,now,this.futureMs,this.mode);
    if (position) {
      const old=this.tracks.get(position.aircraftId);
      if (old && position.positionTime < old.positionTime) {
        result='late'; reason='定位早于已保存位置';
      } else if (old && position.positionTime === old.positionTime) {
        const same=['lon','lat','height','heightDatum','flightId'].every(k=>position[k]===old[k]);
        result=same?'duplicate':'conflict'; reason=same?'相同定位已收到':'同一时刻位置、高度或飞行标识冲突';
      } else {
        position.receivedAt=receivedAt;
        position.delayMs=Math.round(now-Date.parse(position.positionTime));
        this.tracks.set(position.aircraftId,position);
      }
    }
    const fields={};
    for (const key of rawKeys) {
      const v=raw?.[key];
      if (typeof v==='string' || typeof v==='number') fields[key]=String(v).slice(0,128);
    }
    const record={seq:++this.total, receivedAt,source:position?.source || fields.source || (this.mode==='replay'?'模拟回放':'本地接口'),result,code:code || result,reason,fields};
    this.logs.unshift(record);
    if (this.logs.length>historySize) this.logs.pop();
    return {http,body:{result,code:record.code,reason,receivedAt}};
  }
  snapshot() {
    this.tick();
    const now=this.now();
    const aircraft=Array.from(this.tracks.values(), t=>{
      const ageMs=Math.max(0,Math.floor(now-Date.parse(t.positionTime)));
      return {...t,ageMs,dataStatus:ageMs>=15000?'stale':'valid'};
    });
    return {mode:this.mode,generation:this.generation, clock:new Date(now).toISOString(),
      lastReceivedAt:this.lastReceivedAt, validCount:aircraft.filter(t=>t.dataStatus==='valid').length,
      total:this.total, aircraft, logs:this.logs, replay:this.mode==='replay'?{
        elapsedSec:Math.floor((this.mono()-this.started)/1000), finished:this.next===fixture.events.length
      }:null};
  }
}
