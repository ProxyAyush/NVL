// Each property has its own pin IDs, editor queue and revision history.
export function makeHillWorkspace(survey) {
  const points = survey.gps.map(([id,lat,lng,code],i) => {
    const fit = survey.fitted[i];
    return {id, name:id, group:fit ? 'Ramgarh' : 'House', kind:fit ? 'estimate' : 'main',
      lat:fit ? fit[0] : lat, lng:fit ? fit[1] : lng,
      source:'https://maps.app.goo.gl/'+code+'?g_st=aw'};
  });
  return {
    land:'ramgarh', surveyRevision:8, bissaSqft:1361.25,
    points:[...points,...structuredClone(survey.plantings ?? [])],
    plots:[{id:'hill',name:'Ramgarh',color:'#176949',visible:true,vertices:points.slice(0,14).map(p=>p.id)}],
    terrain:{...structuredClone(survey.assumptions), readings:[...survey.edges.slice(1,6),...survey.edges.slice(7)]}
  };
}

export function validPlanting({plantedOn:day,heightFt,species}) {
  if (!Number.isFinite(heightFt) || heightFt<=0 || heightFt>330 || !['apple','tezpatta'].includes(species)) return false;
  if (typeof day!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date=new Date(day+'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0,10)===day;
}

export function plantingLabel(point,hi=false) {
  const date=new Intl.DateTimeFormat(hi?'hi-IN':'en-GB',{
    day:'numeric',month:'long',year:'numeric',timeZone:'UTC'
  }).format(new Date(point.plantedOn+'T00:00:00Z'));
  return (hi?'रोपण · ':'Planted ')+date;
}

export const treePosition=(point,hi=false)=>point.kind==='estimate'
  ? (hi?'अनुमानित स्थान':'Estimated position')
  : point.source?'GPS':(hi?'दर्ज स्थान':'Mapped position');

export const treeColor=point=>point.kind==='estimate'?'#94500b':point.species==='tezpatta'?'#00645e':'#28601b';
export const plantingHeight=(point,hi=false)=>'≈ '+point.heightFt+(hi?' फ़ुट':' ft');

// This validator is also embedded in the Worker by the build script.
export function validTerrain(model) {
  if (!model || typeof model !== 'object') return false;
  const inRange = (n,min,max) => Number.isFinite(n) && n >= min && n <= max;
  if (!inRange(model.drop,0,60) || !Number.isInteger(model.terraces) || !inRange(model.terraces,2,16)
      || !inRange(model.skew,-.24,.24) || !inRange(model.width,1,15) || !inRange(model.inset,0,12)
      || !inRange(model.garden,0,6) || !Number.isInteger(model.trees) || !inRange(model.trees,0,12)
      || !inRange(model.naliSqft,1,100000) || !Array.isArray(model.levels)) return false;
  if (!Array.isArray(model.readings) || model.readings.length!==12 || !model.readings.every(d=>inRange(d,.01,100))) return false;
  if (!model.levels.length) return true;
  if (model.levels.length !== model.terraces-1) return false;
  return model.levels.every((level,i) => {
    if (!level) return false;
    const {left,right,drop,from=0,to=1}=level;
    const prev = model.levels[i-1] ?? {left:0,right:0,drop:0};
    return inRange(left,.001,.999) && inRange(right,.001,.999) && inRange(drop,0,model.drop)
      && inRange(from,0,.99) && inRange(to,.01,1) && to-from>=.00999
      && left > prev.left && right > prev.right && drop >= prev.drop;
  });
}

export const blend = (a,b,t) => ({x:a.x+(b.x-a.x)*t, y:a.y+(b.y-a.y)*t});
const norm = (a,b) => Math.hypot(b.x-a.x,b.y-a.y);
const clamp = n => Math.max(0,Math.min(1,n));

// Equal mean grade is an interpolation, not a measured local slope.
// Longer and shorter field segments determine the fitted station spacing.
// Use the actual plan stations so moving a pin changes its interpolated drop.
export function walkProfile(readings,paths) {
  return [readings.slice(0,5),readings.slice(5).reverse()].map((values,edge)=>({
    total:values.reduce((a,b)=>a+b,0),levels:paths?.[edge].stations
  }));
}

function interpolate(xs,ys,x) {
  if (x<=xs[0]) return ys[0];
  if (x>=xs.at(-1)) return ys.at(-1);
  const i=xs.findIndex(n=>n>=x);
  return ys[i-1]+(ys[i]-ys[i-1])*(x-xs[i-1])/(xs[i]-xs[i-1]);
}
export function terraceLevels(model,paths,anchor) {
  const profiles=walkProfile(model.readings,paths);
  const station=(i,t)=>interpolate(profiles[i].levels,paths[i].stations,t);
  const at=(i,s)=>interpolate(paths[i].stations,profiles[i].levels,s);
  const n=model.terraces;
  const locked=anchor>.002 && anchor<.998;
  const pivot=locked ? (at(0,anchor)+at(1,anchor))/2 : .5;
  const index=Math.min(n-1,Math.max(1,Math.round(n*pivot)));
  if (model.levels.length) return model.levels.map(w=>w.m1 && locked ?
    {...w,left:anchor,right:anchor,from:0,to:1} : {...w,m1:false});
  return Array.from({length:n-1},(_,i)=>{
    const k=i+1;
    if (k===index && locked) return {left:anchor,right:anchor,drop:model.drop*pivot,from:0,to:1,m1:true};
    const upper=k<index;
    const f=upper?k/index:(k-index)/(n-index);
    const shift=model.skew*Math.sin(Math.PI*f);
    // The two edges can have different sets of breaks. Keep M1 pinned even
    // if the user changes the height or offsets the other terrace edges.
    const locate=(side,x)=>{
      const bound=locked?at(side,anchor):pivot;
      return station(side,upper?bound*x:bound+(1-bound)*x);
    };
    const partial=k-index;
    const span=partial<=0 ? [0,1] : [[.30,1],[.46,1],[0,.61]][(partial-1)%3];
    return {left:locate(0,f-shift/2),right:locate(1,f+shift/2),
      drop:model.drop*(upper?pivot*f:pivot+(1-pivot)*f),from:span[0],to:span[1]};
  });
}

function edgePath(points) {
  const distances = [0];
  for (let i=1;i<points.length;i++) distances.push(distances[i-1]+norm(points[i],points[i-1]));
  const length = distances.at(-1);
  const stations = distances.map(d=>d/length);
  function at(t) {
    if (t<=0) return points[0];
    if (t>=1) return points.at(-1);
    const i = stations.findIndex(s=>s>=t);
    return blend(points[i-1],points[i],(t-stations[i-1])/(stations[i]-stations[i-1]));
  }
  return {at,length,stations};
}

export function hillGeometry(state) {
  const plot = state.plots.find(p=>p.id==='hill');
  const byId = new Map(state.points.map(p=>[p.id,p]));
  const perimeter = Array.from({length:14},(_,i)=>byId.get('P'+(i+1)));
  if (!plot || perimeter.some((p,i)=>!p || plot.vertices[i]!==p.id) || plot.vertices.length!==14) return null;
  const origin = perimeter[0];
  const north = 6371008.8*Math.PI/180;
  const east = north*Math.cos(origin.lat*Math.PI/180);
  const project = p=>({x:(p.lng-origin.lng)*east, y:(origin.lat-p.lat)*north});
  const unproject = p=>({lat:origin.lat-p.y/north,lng:origin.lng+p.x/east});
  const outline = perimeter.map(project);
  const left = edgePath(outline.slice(1,7));
  const right = edgePath([outline[0],...outline.slice(7).reverse()]);
  const model = state.terrain;
  const along = (wall,p)=>{
    const x = wall.b.x-wall.a.x, y = wall.b.y-wall.a.y;
    return (x*(p.y-wall.a.y)-y*(p.x-wall.a.x))/Math.hypot(x,y);
  };
  const section = t=>[left.at(t),right.at(t)];
  const centre = t=>blend(...section(t),.5);
  function station(p) {
    let lo=0,hi=1;
    for (let i=0;i<40;i++) {
      const mid=(lo+hi)/2;
      const [a,b]=section(mid);
      if (along({a,b},p)>0) lo=mid;
      else hi=mid;
    }
    return (lo+hi)/2;
  }
  const markers = ['M2','M1'].map(id=>byId.get(id)).filter(Boolean).map(project);
  const anchor=byId.has('M1')?station(project(byId.get('M1'))):null;
  const levels=terraceLevels(model,[left,right],anchor);
  const walls = [{left:0,right:0,drop:0},...levels,{left:1,right:1,drop:model.drop}]
    .map(w=>{
      const a=left.at(w.left),b=right.at(w.right);
      const from=w.from??0,to=w.to??1;
      return {...w,from,to,a,b,start:blend(a,b,from),finish:blend(a,b,to)};
    });
  const valid = walls.every((w,i)=>norm(w.a,w.b)>.1 && (!i ||
    (along(walls[i-1],w.a)>0 && along(walls[i-1],w.b)>0 && along(w,walls[i-1].a)<0 && along(w,walls[i-1].b)<0)));
  if (!valid) return null;
  const profiles=walkProfile(model.readings,[left,right]);
  const bands=[];
  const surveyHeights=[];
  // Each bank has its own horizontal stations and inferred height profile.
  // Add intermediate sections at every original vertex, so no P point is
  // skipped when a diagonal wall ends between stations on the other bank.
  for (let i=0;i<walls.length-1;i++) {
    const w=walls[i], next=walls[i+1];
    function bank(path,key,profile) {
      const start=w[key], end=next[key];
      const at=s=>interpolate(path.stations,profile.levels,s);
      const ratio=s=>(at(s)-at(start))/(at(end)-at(start));
      return {
        breaks:path.stations.filter(t=>t>start+1e-7 && t<end-1e-7).map(ratio),
        point:t=>path.at(interpolate(profile.levels,path.stations,at(start)+t*(at(end)-at(start))))
      };
    }
    const a=bank(left,'left',profiles[0]), b=bank(right,'right',profiles[1]);
    const cuts=[0,...a.breaks,...b.breaks,1].sort((x,y)=>x-y).filter((x,k,v)=>!k || x-v[k-1]>1e-7);
    for (let j=0;j<cuts.length-1;j++) {
      const t=cuts[j],u=cuts[j+1];
      const top={a:a.point(t),b:b.point(t),drop:w.drop+(next.drop-w.drop)*t};
      const end={a:a.point(u),b:b.point(u),drop:w.drop+(next.drop-w.drop)*u};
      if (along(top,end.a)<-1e-5 || along(top,end.b)<-1e-5) return null;
      // Only the visible part of the wall forms a riser. It diminishes
      // to zero at an interior end rather than cutting across the whole plot.
      const riser=u===1 && i<walls.length-2 ? Math.min(1.65,(end.drop-top.drop)*.84) : 0;
      const {from,to}=next;
      const feather=Math.min(.085,(to-from)/3);
      const edgeAt=x=>end.drop-riser*Math.min(from===0?1:clamp((x-from)/feather),to===1?1:clamp((to-x)/feather));
      const elevation=p=>{
        const d=along(top,p), e=along(end,p);
        const t=clamp(d/(d-e));
        const a=blend(top.a,end.a,t),b=blend(top.b,end.b,t);
        const x=clamp(((p.x-a.x)*(b.x-a.x)+(p.y-a.y)*(b.y-a.y))/(norm(a,b)**2));
        return -top.drop-(edgeAt(x)-top.drop)*t;
      };
      const ring=[top.a,end.a,end.b,top.b];
      bands.push({ring,top,end,edgeAt,riser,from,to,feather,m1:next.m1,elevation,terrace:i});
    }
  }
  const height = p=>{
    const index = bands.findIndex(b=>along(b.end,p)<-1e-6);
    return bands[index<0?bands.length-1:index].elevation(p);
  };
  for (const p of outline) surveyHeights.push(height(p));
  const house = {markers,footprint:[],garden:[],trees:[],width:0};
  if (markers.length===2) {
    const [start,finish] = markers.map(station);
    const span=(left.length+right.length)/2;
    const near=Math.min(start,finish)+model.inset/span;
    const far=Math.max(start,finish);
    house.startOutside=along(walls[0],markers[0])<0;
    if (far-near>.01) {
      // A straight-sided, inscribed proposal follows the two marker stations.
      // Check the whole footprint against kinks along both surveyed edges.
      const top = centre(near), bottom = centre(far);
      const length=norm(top,bottom);
      const across={x:(bottom.y-top.y)/length,y:(top.x-bottom.x)/length};
      const offset=(p,d)=>({x:p.x+d*across.x,y:p.y+d*across.y});
      const inside=p=>{
        let hit=false;
        for(let i=0,j=outline.length-1;i<outline.length;j=i++) {
          const a=outline[i],b=outline[j];
          if ((a.y>p.y)!==(b.y>p.y) && p.x < (b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x) hit=!hit;
        }
        return hit;
      };
      const rectangle=(x1,x2)=>[offset(top,x1),offset(top,x2),offset(bottom,x2),offset(bottom,x1)];
      function fits(ring) {
        return ring.every((p,i)=>{
          const q=ring[(i+1)%ring.length];
          for(let s=0;s<=24;s++) if (!inside(blend(p,q,s/24))) return false;
          return true;
        });
      }
      let width=model.width;
      while (width>.9 && !fits(rectangle(-width/2,width/2))) width-=.1;
      if (width>.9) {
        house.width=width;
        house.footprint=rectangle(-width/2,width/2);
        house.length=length;
        const start=width/2+.25;
        let garden=model.garden;
        while (garden>.05 && !fits(rectangle(start,start+garden))) garden-=.1;
        if (garden>.05) {
          house.garden=rectangle(start,start+garden);
          for(let i=0;i<model.trees;i++) {
            house.trees.push(offset(blend(top,bottom,(i+1)/(model.trees+1)),start+garden/2));
          }
        }
      }
    }
  }
  const chords=outline.map((p,i)=>{
    const j=(i+1)%outline.length;
    return Math.hypot(norm(p,outline[j]),surveyHeights[j]-surveyHeights[i]);
  });
  const field=[14,...model.readings.slice(0,5),14,...model.readings.slice(5)];
  const residual=Math.max(...chords.map((d,i)=>Math.abs(d-field[i])));
  return {outline,project,unproject,bands,walls,height,house,centre,left,right,
    surveyHeights,chords,residual,anchor,profiles};

}

// A single range does not determine a point. Use the bearing from fitted
// P2 towards the original pin, and intersect the range with the model.
export function laserLines(hill,control) {
  if (!control) return [];
  const origin={...hill.outline[1],z:hill.surveyHeights[1]};
  const end={...hill.outline[6],z:hill.surveyHeights[6]};
  const rays=[{id:'P7',origin,end,metres:control.slope}];
  const [lat,lng]=control.testPin;
  const gps=hill.project({lat,lng});
  const radius=norm(origin,gps);
  if(radius<.001) return rays;
  const range=control.test1;
  let lo=0,hi=range;
  for(let i=0;i<50;i++){
    const run=(lo+hi)/2;
    const p=blend(origin,gps,run/radius);
    if(Math.hypot(run,hill.height(p)-origin.z)<range) lo=run;
    else hi=run;
  }
  const target=blend(origin,gps,hi/radius);
  // At a vertical face, allow the intersection on the riser itself.
  target.z=origin.z-Math.sqrt(Math.max(0,range*range-hi*hi));
  let inside=false;
  for(let i=0,j=hill.outline.length-1;i<hill.outline.length;j=i++){
    const a=hill.outline[i],b=hill.outline[j];
    if((a.y>target.y)!==(b.y>target.y) && target.x<(b.x-a.x)*(target.y-a.y)/(b.y-a.y)+a.x) inside=!inside;
  }
  if(inside) rays.push({id:'T1',origin,end:target,metres:range});
  return rays;
}
