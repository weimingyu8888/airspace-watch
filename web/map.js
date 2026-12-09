// Small-area WGS-84 equirectangular display. Distances use the separate spherical calculation.
const $=id=>document.getElementById(id);
const metersPerDegree=111195.08;
const origin=[121.101,31.5];
const wrapLon=d=>((d+540)%360)-180;
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const styles={
  park:['#ccdfbf'],block:['#e0e4d9'],industrial:['#dce1d8'],water:['#a9d4d4'],
  building:['#c7d0c5','#b8c4b8',1],river:[null,'#a6d0d0',7],
  road:[null,'#fafbf3',4],arterial:[null,'#fffdf1',8]
};
export class AirMap {
  constructor(onPick) {
    this.host=$('map');this.canvas=$('base');this.ctx=this.canvas.getContext('2d');
    this.center=[...origin];this.mpp=3.7;this.tracks=[];this.pins=new Map();this.onPick=onPick;
    fetch('/area.json').then(r=>{if(!r.ok)throw Error();return r.json();}).then(v=>{this.base=v;this.draw();})
      .catch(()=>{this.base=null;this.draw();});
    new ResizeObserver(()=>this.draw()).observe(this.host);
    $('zoomIn').onclick=()=>this.zoom(.65);$('zoomOut').onclick=()=>this.zoom(1/.65);$('fit').onclick=()=>this.fit();
    this.host.addEventListener('wheel',e=>{e.preventDefault();this.zoom(e.deltaY<0?.8:1.25);},{passive:false});
    this.host.onkeydown=e=>{
      if(e.target!==this.host)return;
      if (['+','=','-'].includes(e.key)) this.zoom(e.key==='-'?1.4:.72);
      else if (e.key.startsWith('Arrow')) this.pan(({ArrowLeft:-75,ArrowRight:75})[e.key]||0,({ArrowUp:-75,ArrowDown:75})[e.key]||0);
      else return;
      e.preventDefault();
    };
    let last;
    this.host.onpointerdown=e=>{if(e.target.closest('button,a'))return;last=[e.clientX,e.clientY];this.host.setPointerCapture(e.pointerId);};
    this.host.onpointermove=e=>{
      if(!last)return;this.pan(last[0]-e.clientX,last[1]-e.clientY);last=[e.clientX,e.clientY];
    };
    this.host.onpointerup=this.host.onpointercancel=()=>last=null;
  }
  eastScale(){return metersPerDegree*Math.max(.00001,Math.cos(this.center[1]*Math.PI/180));}
  project([lon,lat]) {
    return [this.w/2+wrapLon(lon-this.center[0])*this.eastScale()/this.mpp,this.h/2-(lat-this.center[1])*metersPerDegree/this.mpp];
  }
  zoom(f){this.mpp=clamp(this.mpp*f,.22,200000);this.draw();}
  pan(x,y){this.center=[wrapLon(this.center[0]+x*this.mpp/this.eastScale()),clamp(this.center[1]-y*this.mpp/metersPerDegree,-90,90)];this.draw();}
  focus(t){this.center=[t.lon,t.lat];this.mpp=clamp(this.mpp,.65,1.8);this.draw();}
  fit(){
    if(!this.tracks.length){this.center=[...origin];this.mpp=3.7;}
    else{
      const ref=this.tracks[0].lon, dx=this.tracks.map(t=>wrapLon(t.lon-ref)), lat=this.tracks.map(t=>t.lat);
      const lo=Math.min(...dx),hi=Math.max(...dx),south=Math.min(...lat),north=Math.max(...lat);
      this.center=[wrapLon(ref+(lo+hi)/2),(south+north)/2];
      const usableWidth=Math.max(100,this.host.clientWidth-150);
      const usableHeight=Math.max(90,this.host.clientHeight-125);
      this.mpp=clamp(Math.max(1.25,(hi-lo)*this.eastScale()/usableWidth,(north-south)*metersPerDegree/usableHeight),.22,200000);
    }this.draw();
  }
  set(tracks,own,reset){
    const first=!this.tracks.length&&tracks.length;this.tracks=tracks;this.own=own;
    if(reset||first)this.fit();else this.draw();
  }
  draw(){
    const w=this.w=this.host.clientWidth,h=this.h=this.host.clientHeight;if(!w||!h)return;
    const dpr=window.devicePixelRatio||1,c=this.ctx;
    if(this.canvas.width!==Math.round(w*dpr)||this.canvas.height!==Math.round(h*dpr)){
      this.canvas.width=Math.round(w*dpr);this.canvas.height=Math.round(h*dpr);
    }
    c.setTransform(dpr,0,0,dpr,0,0);c.fillStyle='#e6ece0';c.fillRect(0,0,w,h);
    const [west,south,east,north]=this.base?.bounds||[0,0,0,0];
    const inside=this.base && this.center[0]>=west && this.center[0]<=east && this.center[1]>=south && this.center[1]<=north;
    $('mapTitle').textContent=inside?'太仓 · 离线底图':(this.base?'超出离线底图范围':'离线底图载入中或不可用');
    if(this.base){
      const paths=[],labels=[];
      for(const [kind,name,points] of this.base.features){
        const p=points.map(v=>this.project(v));
        if(p.every(v=>v[0]<-25)||p.every(v=>v[0]>w+25)||p.every(v=>v[1]<-25)||p.every(v=>v[1]>h+25))continue;
        const path=new Path2D();p.forEach(([x,y],i)=>i?path.lineTo(x,y):path.moveTo(x,y));
        if(styles[kind]?.[0])path.closePath();paths.push({kind,path});
        if(name && (kind!=='building'&&kind!=='industrial')){
          const vis=p.filter(([x,y])=>x>42&&x<w-42&&y>30&&y<h-22);
          if(vis.length){const mid=vis[Math.floor(vis.length/2)];labels.push({kind,name,mid});}
        }
      }
      c.lineJoin='round';c.lineCap='round';
      for(const [kind,[fill,stroke,width]] of Object.entries(styles)){
        const matching=paths.filter(p=>p.kind===kind);
        if(kind==='road'||kind==='arterial'){
          c.strokeStyle='#c9d0bb';c.lineWidth=width+2;matching.forEach(p=>c.stroke(p.path));
        }
        if(fill){c.fillStyle=fill;matching.forEach(p=>c.fill(p.path));}
        if(stroke){c.strokeStyle=stroke;c.lineWidth=width;matching.forEach(p=>c.stroke(p.path));}
      }
      const used=[],names=new Set();c.textAlign='center';
      for(const {kind,name,mid:[x,y]} of labels.sort((a,b)=>Number(b.kind==='place')-Number(a.kind==='place'))){
        if(names.has(name)||used.some(p=>Math.abs(x-p[0])<83&&Math.abs(y-p[1])<27))continue;
        c.font=(kind==='place'?'bold 15':'12')+'px sans-serif';c.lineWidth=3;
        c.strokeStyle='#ecf1e6';c.strokeText(name,x,y);
        c.fillStyle=kind==='river'||kind==='water'?'#40777a':'#61715f';c.fillText(name,x,y);
        used.push([x,y]);names.add(name);
      }
    }
    c.strokeStyle='#557b6b28';c.lineWidth=1;c.beginPath();
    for(let x=24;x<w;x+=48)for(let y=24;y<h;y+=48){c.moveTo(x-2,y);c.lineTo(x+2,y);c.moveTo(x,y-2);c.lineTo(x,y+2);}
    c.stroke();
    const metres=10**Math.floor(Math.log10(this.mpp*72));
    const scale=[5,2,1].map(n=>n*metres).find(n=>n/this.mpp<110)||metres;
    $('scaleLabel').textContent=scale>=1000?scale/1000+' km':scale+' m';$('scaleBar').style.width=scale/this.mpp+'px';
    const own=this.tracks.find(t=>t.aircraftId===this.own&&t.dataStatus==='valid');
    if(own){
      const [x,y]=this.project([own.lon,own.lat]);c.beginPath();c.arc(x,y,100/this.mpp,0,2*Math.PI);
      c.fillStyle='#28866513';c.fill();c.strokeStyle='#268869aa';c.lineWidth=1.4;c.setLineDash([5,5]);c.stroke();c.setLineDash([]);
    }
    const ids=new Set(this.tracks.map(t=>t.aircraftId));
    for(const [id,el] of this.pins)if(!ids.has(id)){el.remove();this.pins.delete(id);}
    this.tracks.forEach((t,i)=>{
      const id=t.aircraftId;let el=this.pins.get(id);
      if(!el){
        el=document.createElement('button');el.className='pin';
        el.innerHTML='<svg class="icon" aria-hidden="true"><use href="/icons.svg#drone"></use></svg><span></span>';
        el.onclick=()=>this.onPick(id);$('markers').append(el);this.pins.set(id,el);
      }
      const [x,y]=this.project([t.lon,t.lat]);el.style.left=x+'px';el.style.top=y+'px';
      const label=id+(id===this.own?' · 本机':'')+(t.dataStatus==='stale'?' · 过期':'');
      el.lastChild.textContent=label;el.setAttribute('aria-label',label+'，查看详情');
      el.classList.toggle('below',i%2===1);
      el.style.setProperty('--pin',t.dataStatus==='stale'?'#87918b':id===this.own?'#007f65':'#317bb9');
    });
  }
}
