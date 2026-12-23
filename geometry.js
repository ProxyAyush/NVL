const earthRadius = 6371008.8;
const radians = Math.PI / 180;

export function distance(a, b) {
  const halfLat = Math.sin((b.lat - a.lat) * radians / 2);
  const halfLng = Math.sin((b.lng - a.lng) * radians / 2);
  const h = halfLat ** 2 + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * halfLng ** 2;
  return 2 * earthRadius * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function lineLength(points) {
  return points.reduce((sum, point, index) => index ? sum + distance(points[index - 1], point) : 0, 0);
}

function segmentsIntersect(a, b, c, d) {
  const cross = (p, q, r) => (q.lng - p.lng) * (r.lat - p.lat) - (q.lat - p.lat) * (r.lng - p.lng);
  const orientation = (p, q, r) => {
    const x = cross(p, q, r);
    return Math.abs(x) < 1e-15 ? 0 : Math.sign(x);
  };
  const onSegment = (p, q, r) => r.lat >= Math.min(p.lat, q.lat) && r.lat <= Math.max(p.lat, q.lat)
    && r.lng >= Math.min(p.lng, q.lng) && r.lng <= Math.max(p.lng, q.lng);
  const [abc, abd, cda, cdb] = [orientation(a,b,c), orientation(a,b,d), orientation(c,d,a), orientation(c,d,b)];
  return abc * abd < 0 && cda * cdb < 0
    || abc === 0 && onSegment(a,b,c) || abd === 0 && onSegment(a,b,d)
    || cda === 0 && onSegment(c,d,a) || cdb === 0 && onSegment(c,d,b);
}

export function measurePolygon(points) {
  if (points.length < 3) return {error:'At least three points are needed.'};
  let sum = 0;
  const origin = Math.sin(points[0].lat * radians);
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (distance(a,b) < 0.001) return {error:'Two consecutive corners overlap.'};
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue;
      if (segmentsIntersect(a,b,points[j],points[(j + 1) % points.length])) return {error:'Boundary edges cross or touch. Review point order.'};
    }
    sum += (b.lng - a.lng) * radians * (Math.sin(a.lat * radians) + Math.sin(b.lat * radians) - 2 * origin);
  }
  const area = Math.abs(sum) * earthRadius ** 2 / 2;
  if (area < 0.01) return {error:'The points do not enclose a measurable area.'};
  return {area, perimeter:lineLength([...points,points[0]])};
}

const squareFoot = 0.09290304;
export const defaultBissaSqft = 1361.25;
export const units = {
  m2:[1,'m²',1], ft2:[squareFoot,'ft²',1], acre:[4046.8564224,'acres',3],
  ha:[10000,'ha',3], bissa:[squareFoot,'bissa',2], bigha:[20*squareFoot,'bigha',3],
  yd2:[9*squareFoot,'yd²',1], nali:[squareFoot,'nali',3]
};
export function areaValue(value, unit, bissaSqft = defaultBissaSqft, naliSqft = 2160) {
  const [baseDivisor, label, digits] = units[unit];
  const divisor = unit === 'nali' ? naliSqft*squareFoot : unit === 'bissa' || unit === 'bigha' ? baseDivisor * bissaSqft : baseDivisor;
  return [new Intl.NumberFormat('en-IN',{maximumFractionDigits:digits,minimumFractionDigits:digits}).format(value / divisor), label];
}
export function lengthValue(value) {
  return value >= 1000 ? (value / 1000).toFixed(3) + ' km' : value.toFixed(1) + ' m';
}
export const coord = value => Number(value).toFixed(6);

// Display preferences never change the survey or its metre-based geometry.
const metresPerUnit = {ft:.3048,m:1,yd:.9144};
export function linearUnit(state, vertical=false) {
  const key=vertical?state.dropUnit:state.lengthUnit;
  const label=['ft','m','yd'].includes(key)?key:(vertical?'ft':'m');
  const factor=metresPerUnit[label];
  const value=(n,places=2)=>n==null?'—':(n/factor).toFixed(places);
  return {label,factor,value,format:(n,digits=2)=>value(n,digits)+' '+label};
}
