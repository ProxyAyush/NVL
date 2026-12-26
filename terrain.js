import {linearUnit} from './geometry.js';
import {blend,plantingHeight,plantingLabel,treeColor,treePosition} from './land.js';

// A small orthographic renderer. All vertices, including terrace risers, are
// in metres. A depth buffer keeps the scene correct at all viewing angles.
const el=id=>document.getElementById(id);
const vertex=(p,z)=>({x:p.x,y:p.y,z});
const lerp=(a,b,t)=>vertex(blend(a,b,t),a.z+(b.z-a.z)*t);
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const pi=Math.PI;
const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const shade=(hex,s=1)=>[16,8,0].map(n=>clamp(Math.round(((hex>>n)&255)*s),0,255));

// Intersect a proposed rectangular area with the actual triangular facets,
// keeping z on those facets, even where opposing bench ends are diagonal.
function clip(polygon,rect) {
  let out=polygon;
  for(let i=0;i<rect.length && out.length;i++) {
    const a=rect[i],b=rect[(i+1)%rect.length], input=out;
    out=[];
    let last=input.at(-1),d=cross(a,b,last);
    for(const p of input) {
      const next=cross(a,b,p);
      if ((d>=0)!==(next>=0)) out.push(lerp(last,p,d/(d-next)));
      if (next>=0) out.push(p);
      last=p;d=next;
    }
  }
  return out;
}

// Local wood, foliage and planting basin geometry. Heights represent the
// saplings on the planting day. Soil patches follow the terrace.
export function sapling(face,hill,root,point) {
  const apple=point.species==='apple';
  const H=point.heightFt*.3048,phase=point.kind==='estimate'?1.24:.38;
  const local=(x,y,z)=>vertex({x:root.x+x*H,y:root.y+y*H},root.z+H*Math.min(1,z));
  const radial=(r,t,z)=>local(r*Math.cos(t),r*Math.sin(t),z);
  const ground=(r,t,offset=0)=>{
    const p=radial(r,t,0);
    return vertex(p,hill.height(p)+offset);
  };
  for(let i=0;i<18;i++) {
    const soil=(k,r)=>ground(r*(1+.046*Math.sin(k*4)),k*pi/9,.013);
    const a=soil(i,.18),b=soil(i+1,.18);
    face([ground(0,0,.019),a,b],0x755032,.96+.08*Math.sin(13*i));
    face([a,b,soil(i+1,.22),soil(i,.22)],0x98643b,1+.09*Math.cos(i));
  }
  // Tapered stems have circular cross-sections orthogonal to their axes.
  function stem(a,b,r,s) {
    const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,n=Math.hypot(dx,dy,dz);
    const theta=Math.atan2(dy,dx),ca=Math.cos(theta),sa=Math.sin(theta);
    const at=(p,r,i)=>{
      const u=H*r*Math.cos(i*pi/3),v=H*r*Math.sin(i*pi/3);
      return {x:p.x-u*sa+v*ca*dz/n,y:p.y+u*ca+v*sa*dz/n,
        z:Math.min(root.z+H,p.z-v*Math.hypot(dx,dy)/n)};
    };
    for(let j=0;j<6;j++)
      face([at(a,r,j),at(a,r,j+1),at(b,s,j+1),at(b,s,j)],0x794225,.88+.26*Math.cos(theta+j));
  }
  // Folded leaves with a lighter midrib. The bay has long, lanceolate leaves.
  const colors=apple?[0x347633,0x57943b,0x417f29,0x75a638]:[0x12634b,0x207558,0x288140,0x519233];
  function leaf(base,t,i,scale=1) {
    const len=(apple?.095:.156)*H*scale,w=len*(apple?.32:.185);
    const axis=(u,v,z)=>({x:base.x+len*u*Math.cos(t)-v*w*Math.sin(t),
      y:base.y+len*u*Math.sin(t)+v*w*Math.cos(t),z:Math.min(root.z+H,base.z+z*len)});
    const tip=axis(1,0,.14+.32*Math.sin(i*2)),mid=axis(.48,0,.29);
    const col=colors[i%4];
    for(const sign of [-1,1]) {
      const edge=axis(.44,sign,.16+sign*.1*Math.cos(i));
      face([base,edge,mid],col,sign===1?1.12:.83);
      face([edge,tip,mid],col,sign===1?1.22:.96);
    }
  }
  const trunk=z=>local(.014*Math.sin(z*6)*z,.012*Math.cos(z*5)*z,z);
  const n=apple?8:13;
  for(let k=0;k<8;k++) stem(trunk(k/8),trunk((k+1)/8),.021-.002*k,.019-.002*k);
  for(let i=0;i<n;i++){
    const f=i/n,t=i*2.39996+phase;
    const start=trunk((apple?.32:.19)+(apple?.53:.68)*f);
    const level=(apple?.54:.32)+(apple?.36:.59)*f;
    const r=(apple?.23+.051*Math.sin(f*4.7):.2*(1-f*.75))*(1+.05*Math.cos(i*3));
    const joint=radial(r*.61,t+.11,level-.094),end=radial(r,t,level);
    stem(start,joint,.011,.008);
    stem(joint,end,.008,.004);
    for (const sign of [-1,1]) {
      const fork=radial(r*.94,t+sign*.39,level+.038);
      stem(joint,fork,.0065,.003);
      for(let j=0;j<4;j++) leaf(lerp(joint,fork,.4+j*.19),t+sign*(.52+j*1.48),i*7+j,.74+.17*j);
    }
    for(let j=0;j<5;j++) leaf(lerp(joint,end,.35+.16*j),t+j*2.4,i+j);
  }
  for(let i=0;i<8;i++) leaf(trunk(.83+i*.021),i*2.4,i,1-i*.06);
  return trunk(1);
}

export function makeScene(hill,state) {
  const triangles=[],lines=[],pins=[];
  const face=(points,tint,light=1)=>{
    const rgb=shade(tint,light);
    for(let i=2;i<points.length;i++) triangles.push([points[0],points[i-1],points[i],rgb]);
  };
  const ring=(a,b,c,d)=>[a,b,c,d];
  const {view,layers}=state;
  const {walls,bands,house}=hill;
  const planting=view.garden && house.garden.length;
  const building=view.house && house.footprint.length;
  const bottom=p=>vertex(p,p.z-2.3);
  function side(a,b,light) {
    // Thin earth cutaway below the grass and a dark topsoil strip.
    const baseA=bottom(a),baseB=bottom(b);
    const splits=[0,.12,.44,.85,1], colors=[0x526d42,0x9b775a,0xba9672,0x846953];
    colors.forEach((color,i)=>{
      const t=splits[i],u=splits[i+1];
      face([lerp(a,baseA,t),lerp(a,baseA,u),lerp(b,baseB,u),lerp(b,baseB,t)],color,light);
    });
    lines.push([a,b]);
  }
  for (const [index,band] of bands.entries()) {
    const {top,end,edgeAt,riser,from,to,feather,m1,terrace}=band;
    const a=vertex(top.a,-top.drop),b=vertex(top.b,-top.drop);
    const w=Math.hypot(b.x-a.x,b.y-a.y);
    const colors=[0x95ba6c,0x7da662,0xadc577,0x7da960,0x9bba70,0x87ad61];
    const baseColor=colors[terrace%colors.length];
    const strips=Math.max(2,Math.min(120,Math.round(w/.78)));
    const cuts=Array.from({length:strips+1},(_,i)=>i/strips);
    if (riser) cuts.push(from,from+feather,to-feather,to);
    cuts.sort((x,y)=>x-y);
    const lip=x=>vertex(blend(end.a,end.b,x),-edgeAt(x));
    const foot=x=>vertex(blend(end.a,end.b,x),-end.drop);
    for(let i=0;i<cuts.length-1;i++){
      const t=cuts[i],u=cuts[i+1];
      if (u-t<1e-8) continue;
      const p=lerp(a,b,t),q=lerp(a,b,u),r=lip(u),s=lip(t);
      const light=.83+.17*Math.cos(Math.atan2(p.z-s.z,Math.hypot(p.x-s.x,p.y-s.y)));
      for(const tri of [[p,q,r],[p,r,s]]) {
        face(tri,baseColor,light*(i%2?.985:1.014));
        if (planting) face(clip(tri,house.garden).map(pt=>vertex(pt,pt.z+.055)),0xc0d952,i%2?.94:1);
        if (building) face(clip(tri,house.footprint).map(pt=>vertex(pt,pt.z+.075)),0xe89453,i%2?.95:1);
      }
      if (index===bands.length-1) side(s,r,1);
      face(ring(bottom(p),bottom(q),bottom(r),bottom(s)),0x7f6248);
      if (!riser || u<=from || t>=to) continue;
      const e=foot(t),f=foot(u);
      face(ring(bottom(s),bottom(r),bottom(f),bottom(e)),0x705946);
      const rows=Math.ceil(riser/.27);
      for(let j=0;j<rows;j++) {
        face(ring(lerp(s,e,j/rows),lerp(r,f,j/rows),lerp(r,f,(j+1)/rows),lerp(s,e,(j+1)/rows)),
          view.steps?(m1?0x387c7b:0x928c77):baseColor,.84+((i*57+j*7)%11)*.024);
      }
      if (view.steps) lines.push([s,r,m1?'m1':'wall']);
    }
    if (!index) side(a,b,.91);
    side(a,lip(0),.82); side(b,lip(1),1);
    if(riser && view.steps && m1) lines.push([foot(0),foot(1),'m1']);
  }
  function canopy(p,z,r,k) {
    const layers=[[-.91,.36],[-.4,.89],[.23,1],[.78,.63],[1.04,.05]];
    const rows=layers.map(([h,radius],i)=>Array.from({length:8},(_,j)=>{
      const t=(j+.33*i+k)*pi/4;
      return {x:p.x+r*radius*Math.cos(t),y:p.y+r*radius*Math.sin(t),z:z+r*h};
    }));
    for (let i=0;i<rows.length-1;i++) for(let j=0;j<8;j++) {
      const row=rows[i],up=rows[i+1],next=(j+1)%8;
      const color=[0x347640,0x418445,0x2b724e][k%3];
      const sun=.69+.12*i-.19*Math.sin(j*pi/4);
      face([row[j],row[next],up[j]],color,sun);
      face([row[next],up[next],up[j]],color,sun+.1);
    }
  }
  if(planting) house.trees.forEach((p,k)=>{
    const z=hill.height(p),r=.65+(k%3)*.07;
    for(let i=0;i<4;i++) {
      const at=t=>({x:p.x+.105*Math.cos(t*pi/2),y:p.y+.105*Math.sin(t*pi/2)});
      const a=at(i),b=at(i+1);
      face([vertex(a,z-.4),vertex(b,z-.4),vertex(b,z+1.45),vertex(a,z+1.45)],0x674934);
    }
    canopy(p,z+1.65,r,k);
    canopy({x:p.x-.29,y:p.y+.36},z+1.43,r*.67,k+1);
  });
  function border(rect,style) {
    rect.forEach((a,i)=>{
      const b=rect[(i+1)%4],count=40;
      for(let n=0;n<count;n++) {
        const p=blend(a,b,n/count),q=blend(a,b,(n+1)/count);
        lines.push([vertex(p,hill.height(p)+.11),vertex(q,hill.height(q)+.11),style]);
      }
    });
  }
  if (building) border(house.footprint,'house');
  if (planting) border(house.garden,'garden');
  if (layers.points) {
    for(const point of state.points) {
      if (!point.plantedOn && !/^P([1-9]|1[0-4])$|^M[12]$/.test(point.id)) continue;
      const xy=hill.project(point),p=vertex(xy,hill.height(xy));
      const tip=point.plantedOn ? sapling(face,hill,p,point) : null;
      pins.push({point,p,tip,isM:point.id.startsWith('M')});
    }
  }
  const lasers=hill.lasers??[];
  const test=lasers.find(r=>r.id==='T1');
  if(test) pins.unshift({point:{id:'T1',...hill.unproject(test.end)},p:test.end,isM:false});
  // Keep endpoint labels visible even when neighbouring terrace pins are close.
  const priority=pin=>pin.tip?2:Number(['T1','P2','P7'].includes(pin.point.id));
  pins.sort((a,b)=>priority(b)-priority(a));
  const corners=walls.flatMap(w=>[vertex(w.a,-w.drop),vertex(w.b,-w.drop)]);
  const extent=[...corners,...corners.map(bottom)];
  for (const pin of pins) if (!pin.isM || hill.walls.some(w=>Math.hypot(w.a.x-pin.p.x,w.a.y-pin.p.y)<30)) extent.push(pin.p);
  const from=hill.centre(0),to=hill.centre(1);
  return {triangles,lines,lasers,pins,extent,heading:Math.atan2(from.x-to.x,to.y-from.y)};
}

// Depth interpolation in screen space is linear for an orthographic camera.
function fillTriangle(buffer,depth,width,height,a,b,c,rgb) {
  const det=cross(a,b,c);
  if (Math.abs(det)<.000001) return;
  const x1=Math.max(0,Math.ceil(Math.min(a.x,b.x,c.x))),x2=Math.min(width-1,Math.floor(Math.max(a.x,b.x,c.x)));
  const y1=Math.max(0,Math.ceil(Math.min(a.y,b.y,c.y))),y2=Math.min(height-1,Math.floor(Math.max(a.y,b.y,c.y)));
  const ux=(c.y-a.y)/det,uy=(a.x-c.x)/det,vx=(a.y-b.y)/det,vy=(b.x-a.x)/det;
  for(let y=y1;y<=y2;y++) {
    let u=(x1-a.x)*ux+(y-a.y)*uy, v=(x1-a.x)*vx+(y-a.y)*vy;
    for(let x=x1;x<=x2;x++,u+=ux,v+=vx) {
      if (u<-.000001 || v<-.000001 || u+v>1.000001) continue;
      const pos=y*width+x,z=a.z+u*(b.z-a.z)+v*(c.z-a.z);
      if(z<depth[pos]) continue;
      depth[pos]=z;
      const j=pos*4;
      buffer[j]=rgb[0];buffer[j+1]=rgb[1];buffer[j+2]=rgb[2];buffer[j+3]=255;
    }
  }
}

export function terrainViewer(canvas,tr) {
  let ctx,mesh,model,state,scheduled=false,bitmap,depth;
  let angle,tilt,zoom=1,panX=0,panY=0,side=false,labels=true,focus='',targets=[];
  let orchardView=false,closeup='';
  const orchardButton=document.createElement('button');
  orchardButton.id='scene-orchard';
  el('scene-config').before(orchardButton);
  const pointers=new Map();
  const readout=el('scene-readout');
  const byId = id=>mesh.pins.find(k=>k.point.id===id);
  function render(){
    scheduled=false;
    if (!mesh || canvas.parentElement.hidden) return;
    const width=canvas.clientWidth,height=canvas.clientHeight;
    if(!width || !height) return;
    const ratio=Math.min(2.5,Math.max(1,window.devicePixelRatio||1),Math.sqrt(2200000/(width*height)));
    const W=Math.round(width*ratio),H=Math.round(height*ratio);
    if(!bitmap || bitmap.width!==W || bitmap.height!==H) {
      canvas.width=W;canvas.height=H;
      bitmap=ctx.createImageData(W,H);depth=new Float32Array(W*H);
    }
    const cos=Math.cos(angle),sin=Math.sin(angle),st=Math.sin(tilt),ct=Math.cos(tilt);
    const rotate=p=>{
      const v=p.y*cos-p.x*sin;
      return {x:p.x*cos+p.y*sin,y:v*st-p.z*ct,z:v*ct+p.z*st};
    };
    const tree=closeup && byId(closeup);
    const group=mesh.pins.filter(pin=>pin.tip);
    const framing=orchardView && group.length ? group.flatMap(pin=>[pin.p,pin.tip]) : mesh.extent;
    const pts=framing.map(rotate);
    const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y);
    const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
    const short=height<420, marginX=width<480 ? 87 : 138,marginY=short ? 108 : 159;
    const centre=tree ? rotate(lerp(tree.p,tree.tip,.5)) : {x:(maxX+minX)/2,y:(maxY+minY)/2};
    const size=tree ? tree.point.heightFt*.3048 : 0;
    const sx=tree ? 1.45*size : Math.max(orchardView?2:1,maxX-minX);
    const sy=tree ? 1.25*size : Math.max(orchardView?2:1,maxY-minY);
    const spareY=tree?Math.min(height*.55,177):orchardView?Math.min(height*.54,205):marginY;
    const spareX=orchardView&&!tree ? (width<480?118:195) : marginX;
    const scale=zoom*Math.max(1,Math.min((width-spareX)/sx,(height-spareY)/sy));
    const ox=(width-(orchardView&&!tree?41:22))/2-scale*centre.x+panX;
    const oy=(height+(tree?-25:short?5:7))/2-scale*centre.y+panY;
    function project(p,r=1){
      const q=rotate(p);
      return {x:(q.x*scale+ox)*r,y:(q.y*scale+oy)*r,z:q.z};
    }
    bitmap.data.fill(0);depth.fill(-Infinity);
    for (const [a,b,c,color] of mesh.triangles)
      fillTriangle(bitmap.data,depth,W,H,project(a,ratio),project(b,ratio),project(c,ratio),color);
    ctx.putImageData(bitmap,0,0);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    function path(a,b,color,weight,dash=[]) {
      ctx.strokeStyle=color;ctx.lineWidth=weight;ctx.setLineDash(dash);
      ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
    }
    function visible(p){
      const i=Math.round(p.x*ratio),j=Math.round(p.y*ratio);
      return i>=0&&j>=0&&i<W&&j<H&&depth[j*W+i]<=p.z+.35;
    }
    for(const [a,b,style] of mesh.lines) {
      const A=project(a),B=project(b);
      if (!visible(lerp(A,B,.5)) && !visible(A) && !visible(B)) continue;
      if(style==='m1') path(A,B,'#063f52',2.9);
      else if(style==='wall') path(A,B,'#fff4c9',2.2);
      else if(style==='house') path(A,B,'#813c24',1.8);
      else if(style==='garden') path(A,B,'#457443',1);
      else if(state.layers.plots) path(A,B,'#1c523c',1.55);
    }
    ctx.setLineDash([]);
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font='bold 11px Inter, sans-serif';
    const taken=mesh.pins.filter(p=>!orchardView||p.tip).map(pin=>({...project(pin.p),w:10,h:10}));
    if (orchardView) {
      // The survey badge, zoom tools and footer sit above the canvas.
      taken.push({x:84,y:35,w:168,h:70},{x:width-27,y:129,w:54,h:258},
        {x:width/2,y:height-24,w:330,h:48});
    }
    targets=[];
    function tag(label,at,color,sign,selected) {
      const w=Math.max(29,ctx.measureText(label).width+12),h=21;
      for(const gap of [11,33,60]) for(const dir of [sign,-sign]) for(const dy of [0,-22,22,-44,44,-66,66]){
        const x=at.x+dir*(w/2+gap),y=at.y+dy;
        if(x-w/2<3||x+w/2>width-5 || y<28||y>height-35 || (x>width-62 && y<256)) continue;
        if(taken.some(b=>Math.abs(b.x-x)<(w+b.w)/2+3 && Math.abs(b.y-y)<(h+(b.h??h))/2+1)) continue;
        taken.push({x,y,w});
        path(at,{x:x-dir*w/2,y},color,.95);
        ctx.fillStyle=selected?color:'#ffffff';
        ctx.strokeStyle=selected?'#fff':color;
        ctx.lineWidth=1;
        ctx.beginPath();ctx.roundRect(x-w/2,y-h/2,w,h,6);ctx.fill();ctx.stroke();
        ctx.fillStyle=selected?'#fff':color;ctx.fillText(label,x,y+.5);
        return {x,y,w};
      }
    }
    // Draw the measured chords in one pass above the ground, without
    // following the terrace profile or hiding segments behind a riser.
    const rays=orchardView?[]:mesh.lasers;
    for(const ray of rays){
      const a=project(ray.origin),b=project(ray.end);
      path(a,b,'rgba(108,25,32,.66)',5);
      path(a,b,'#ff9999',3.3);
    }
    for(const ray of rays){
      const a=project(ray.origin),b=project(ray.end);
      for(const pin of [a,b]){
        ctx.beginPath();ctx.arc(pin.x,pin.y,5.6,0,2*pi);
        ctx.fillStyle='#ff9999';ctx.fill();ctx.strokeStyle='#923038';ctx.lineWidth=1.4;ctx.stroke();
      }
      if(labels){
        const t=ray.id==='T1'?.52:.76;
        const anchor=lerp(a,b,t);
        const label=(!state.layers.points||!state.layers.labels?ray.id+' · ':'')+Number((ray.metres/.3048).toFixed(2))+' ft';
        tag(label,anchor,'#a12e37',ray.id==='T1'?1:-1,false);
      }
    }
    const mid=project(vertex(model.centre(.5),-state.terrain.drop/2));
    for(const {point,p,isM,tip} of mesh.pins) {
      if (orchardView && !tip && (tree || !['P7','P8'].includes(point.id))) continue;
      const at=project(tip??p),selected=point.id===focus;
      if(at.x<0 || at.y<0 || at.x>width || at.y>height) continue;
      const color=tip?treeColor(point):point.id==='T1'?'#ad2b38':point.id==='M1'?'#005067':isM?'#a33c20':'#164937';
      const showLabel=(labels&&state.layers.labels)||selected;
      if (tip) {
        const root=project(p),estimated=point.kind==='estimate';
        const height=plantingHeight(point,tr(false,true));
        const label=(estimated?'≈ ':'')+(!orchardView && width<480 ? point.id : point.name)+(orchardView?' · '+height:'');
        const box=showLabel && !tree ? tag(label,at,color,at.x<width/2?-1:1,selected) : null;
        targets.push({id:point.id,at,root,box});
        if (tree && selected && labels) {
          const x=Math.max(42,root.x-Math.max(55,size*scale*.48));
          const cap=(y)=>path({x:x-6,y},{x:x+6,y},'#fff',2.5);
          path({x,y:root.y},{x,y:at.y},'#fff',3.5);
          path({x,y:root.y},{x,y:at.y},color,1.5,[4,3]);
          cap(at.y);cap(root.y);
          const y=(root.y+at.y)/2;
          ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x-27,y-11,54,22,6);ctx.fill();
          ctx.fillStyle='#fff';ctx.fillText(height,x,y);
        }
        if (!tree) {
          ctx.beginPath();ctx.arc(root.x,root.y,estimated?6:4,0,2*pi);
          ctx.strokeStyle=color;ctx.lineWidth=1.8;ctx.fillStyle=estimated?'#fff5dd':'#fff';
          ctx.setLineDash(estimated?[3,2]:[]);ctx.fill();ctx.stroke();ctx.setLineDash([]);
        }
        continue;
      }
      const box=showLabel?tag(point.id==='T1'?'Test 1':point.id,at,color,at.x<mid.x?-1:1,selected):null;
      targets.push({id:point.id,at,box});
      ctx.lineWidth=1.8;ctx.strokeStyle='#fff';ctx.fillStyle=color;
      ctx.beginPath();ctx.arc(at.x,at.y,selected?6.5:4.3,0,2*pi);ctx.fill();ctx.stroke();
    }
    const selected=byId(focus);
    readout.hidden=!selected;
    if (selected) {
      const {point,p}=selected;
      readout.textContent=point.plantedOn ?
        [point.name,treePosition(point,tr(false,true)),plantingLabel(point,tr(false,true)),plantingHeight(point,tr(false,true))].join(' · ') :
        (point.id==='T1'?tr('Test 1 · Estimated position','टेस्ट 1 · अनुमानित स्थान'):point.id)+(point.id==='M1' && model.walls.some(w=>w.m1) ? tr(' · Full-width step',' · पूरी चौड़ाई की मेड़'):'')+'   ·   '+(point.id==='M2' && model.house.startOutside ? tr('Beyond draft','अनुमान से बाहर') : tr('Drop ≈ ','गिरावट ≈ ')+linearUnit(state,true).format(-p.z))+
        '   ·   '+point.lat.toFixed(6)+'°, '+point.lng.toFixed(6)+'°';
    }
    // Compass and horizontal scale, in the same metric as the model.
    const center={x:29,y:height-70},north={x:-sin,y:-cos*st};
    const d=Math.hypot(north.x,north.y);
    if (d>.045) {
      const a={x:north.x/d,y:north.y/d};
      const offset=(l,n=0)=>({x:center.x+a.x*l+a.y*n,y:center.y+a.y*l-a.x*n});
      ctx.fillStyle='#34544b';
      ctx.beginPath();
      for(const [i,p] of [offset(15),offset(-9,6),offset(-5),offset(-9,-6)].entries())
        i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y);
      ctx.closePath();ctx.fill();
      const N=offset(24);ctx.fillText('N',N.x,N.y);
    }
    const unit=linearUnit(state);
    const m=[.1,.2,.5,1,2,5,10,20,50,100,200].filter(v=>v*unit.factor*scale<(width<450?60:95)).at(-1)??.1;
    const L=m*unit.factor*scale;
    path({x:13,y:height-14},{x:13+L,y:height-14},'#45655a',2);
    for(const x of [13,13+L]) path({x,y:height-14},{x,y:height-19},'#45655a',2);
    ctx.fillText(m+' '+unit.label,13+L/2,height-27);
  }
  function draw(){
    if (!mesh || scheduled) return;
    scheduled=true;
    window.requestAnimationFrame(render);
  }
  function orchard(id='') {
    if (!mesh?.pins.some(pin=>pin.tip)) return;
    orchardView=true;
    closeup=focus=byId(id)?.tip?id:'';
    zoom=1;panX=panY=0;side=false;
    angle=mesh.heading-.12;tilt=closeup?.29:.48;
    orchardButton.setAttribute('aria-pressed','true');
    el('scene-angle').textContent='Side view';
    draw();
  }
  orchardButton.onclick=()=>orchard();
  function reset(profile=false){
    orchardView=false;closeup='';
    orchardButton.setAttribute('aria-pressed','false');
    zoom=1;panX=panY=0;side=profile;focus='';
    angle=mesh.heading-(side?pi/2:.85);
    tilt=side?0:.535;
    el('scene-angle').textContent=side?'Orbit view':'Side view';
    draw();
  }
  const magnify=factor=>{
    zoom=clamp(zoom*factor,.55,6);draw();
  };
  el('scene-in').onclick=()=>magnify(1.22);
  el('scene-out').onclick=()=>magnify(.82);
  el('scene-home').onclick=()=>reset(false);
  el('scene-angle').onclick=()=>reset(!side);
  el('scene-labels').onclick=event=>{
    labels=!labels;event.currentTarget.setAttribute('aria-pressed',String(labels));draw();
  };
  function orbit(dx,dy){
    side=false;el('scene-angle').textContent='Side view';
    angle+=dx*.009;tilt=clamp(tilt+dy*.009,.02,pi/2);
    draw();
  }
  canvas.addEventListener('wheel',e=>{e.preventDefault();magnify(Math.exp(-e.deltaY*.0012));},{passive:false});
  canvas.addEventListener('keydown',e=>{
    if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)) {
      orbit(e.key==='ArrowLeft'?-10:e.key==='ArrowRight'?10:0,e.key==='ArrowUp'?10:e.key==='ArrowDown'?-10:0);
    } else if (e.key==='+'||e.key==='=') magnify(1.2);
    else if(e.key==='-') magnify(.83);
    else if (e.key==='Home') reset();
    else return;
    e.preventDefault();
  });
  canvas.addEventListener('pointerdown',e=>{
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,drag:false});
    if(pointers.size>1) pointers.forEach(p=>{p.drag=true;});
  });
  canvas.addEventListener('pointermove',e=>{
    const p=pointers.get(e.pointerId);
    if (!p) return;
    const dx=e.clientX-p.x,dy=e.clientY-p.y;
    if(!p.drag && Math.hypot(dx,dy)<4) return;
    p.drag=true;
    const other=[...pointers.values()].find(o=>o!==p);
    if (other || e.shiftKey) {
      if (other) {
        const old=Math.hypot(p.x-other.x,p.y-other.y);
        const current=Math.hypot(e.clientX-other.x,e.clientY-other.y);
        if (old>5 && current>5) magnify(current/old);
      }
      panX+=dx/(other?2:1);panY+=dy/(other?2:1);draw();
    } else orbit(dx,dy);
    p.x=e.clientX;p.y=e.clientY;
  });
  canvas.addEventListener('pointerup',e=>{
    const p=pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (!p || p.drag) return;
    const bounds=canvas.getBoundingClientRect(),x=e.clientX-bounds.left,y=e.clientY-bounds.top;
    const distance=a=>a?Math.hypot(a.x-x,a.y-y):Infinity;
    const score=t=>{
      if (t.box && Math.abs(x-t.box.x)<=t.box.w/2 && Math.abs(y-t.box.y)<=11) return 0;
      if(!t.root) return distance(t.at);
      const dx=t.root.x-t.at.x,dy=t.root.y-t.at.y;
      const f=clamp(((x-t.at.x)*dx+(y-t.at.y)*dy)/(dx*dx+dy*dy||1),0,1);
      return distance({x:t.at.x+f*dx,y:t.at.y+f*dy});
    };
    const scores=targets.map(t=>[t.id,score(t)]).sort((a,b)=>a[1]-b[1]);
    const id=scores[0]?.[1]<20?scores[0][0]:'';
    if (closeup) return orchard();
    if (byId(id)?.tip) return orchard(id);
    focus=focus!==id?id:'';
    draw();
  });
  canvas.addEventListener('lostpointercapture',e=>pointers.delete(e.pointerId));
  new ResizeObserver(draw).observe(canvas);
  return {
    orchard,
    show(hill,data) {
      const first=!mesh;
      ctx??=canvas.getContext('2d');
      model=hill;state=data;
      mesh=makeScene(hill,data);
      orchardButton.textContent=tr('Trees','पेड़');
      orchardButton.hidden=!mesh.pins.some(pin=>pin.tip);
      if (first || orchardButton.hidden && orchardView) reset();
      else if (closeup && !byId(closeup)) orchard();
      else draw();
    },
    hide(){mesh=model=state=bitmap=depth=null;focus='';pointers.clear();readout.hidden=true;}
  };
}
