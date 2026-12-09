const rad=Math.PI/180;
export function distance(a,b) {
  const q=Math.sin((b.lat-a.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;
  return 12742017.6*Math.asin(Math.sqrt(Math.min(1,q)));
}
export const isClose=metres=>metres<100;
export function nearby(aircraft,ownId) {
  const own=aircraft.find(a=>a.aircraftId===ownId && a.dataStatus==='valid');
  if (!own) return [];
  return aircraft.filter(a=>a!==own && a.dataStatus==='valid').map(a=>({id:a.aircraftId,metres:distance(own,a)})).sort((a,b)=>a.metres-b.metres);
}
