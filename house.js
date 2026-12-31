import {scenery,groundAt} from './house-site.js';
import {houseRequest} from './shared.js';
import {rayBox,renderer,sunAt,vector} from './house-render.js';

const markup=`
  <div class="house-stage">
    <canvas aria-label="Interactive three-dimensional house" tabindex="0"></canvas>
    <div class="house-pins"></div><span class="house-crosshair" aria-hidden="true">+</span>
    <div class="house-top">
      <button data-close>← Map</button>
      <div class="house-title"><strong>Ramgarh House</strong><span data-room>Ground floor · North entrance</span></div>
      <button data-panel aria-expanded="false">Layers, sun &amp; lights</button>
    </div>
    <div class="house-panel" hidden>
      <h3>House layers</h3>
      <div class="house-row"><button data-build="shell">Shell</button><button data-build="ceiling">False ceilings</button><button data-build="furnished">Furnished</button></div>
      <div class="house-toggles">
        <label><input type="checkbox" data-layer="ceiling"> False ceilings</label>
        <label><input type="checkbox" data-layer="furniture"> Furniture</label>
        <label><input type="checkbox" data-layer="roof"> Roof</label>
        <label><input type="checkbox" data-layer="plumbing"> Bathroom fittings</label>
        <label><input type="checkbox" data-layer="electrical"> Lights and switches</label>
        <label><input type="checkbox" data-cut> Cutaway</label>
      </div>
      <h3>Sunlight · Ramgarh</h3>
      <label>Date <input data-date type="date"></label>
      <label class="house-time">Time in IST <output data-time-output></output><input data-time type="range" min="0" max="23.75" step=".25" value="16"></label>
      <p data-sun></p>
      <div class="house-row"><button data-look-sun>Look toward sun</button><button data-garden>Garden</button><button data-hillside>Rear view</button></div>
      <details><summary>Room lights</summary><div class="house-light-list" data-lights></div></details>
      <details><summary>Satellite reference</summary><div class="house-satellite"><img loading="lazy" alt="Satellite imagery uphill of the Ramgarh house site" src="https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/18/108625/188996"><img loading="lazy" alt="Satellite imagery of the house site and slopes below it" src="https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/18/108626/188996"><span aria-hidden="true">●</span></div><small>Approximate location · Esri World Imagery</small></details>
      <details><summary>Plan dimensions and assumptions</summary><ul data-notes></ul></details>
    </div>
    <div class="house-joystick" aria-label="Movement joystick"><span></span><small>Move</small></div>
    <div class="house-controls">
      <button data-rear>Rear view</button><button data-floor="1">First · road</button><button data-floor="0">Ground</button><button data-floor="-1">Sub-level</button><button data-garden>Garden</button>
      <select data-jump aria-label="Go to room"></select>
      <button data-comments>Comments <span data-count></span></button>
    </div>
    <div class="house-tip">Tap a switch · Hold to comment · WASD on desktop</div>
    <div class="house-status" role="status"></div>
  </div>
  <dialog class="house-notes">
    <div class="house-note-head"><strong data-note-heading>Design comments</strong><button data-note-close>Close</button></div>
    <div data-note-list></div>
    <form data-note-form hidden>
      <p data-anchor></p><label>Your comment<textarea required maxlength="2000" rows="4"></textarea></label>
      <button type="submit">Save comment</button>
    </form>
    <p data-note-status role="status"></p>
  </dialog>`;
const builds={shell:['structure','roof','electrical'],ceiling:['structure','roof','ceiling','electrical','plumbing'],furnished:['structure','roof','ceiling','furniture','electrical','plumbing']};
const limit=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const levelName=f=>f===1?'First floor':f===0?'Ground floor':'Sub-level';
const Tau=2*Math.PI;
let viewer,opening;

export function openHouse(){
  if(viewer){viewer.show();return;}
  if(opening)return;
  const button=document.querySelector('#house-open');
  button.disabled=true;
  opening=houseRequest().then(data=>{
    viewer=createViewer(data);
    viewer.show();
  }).catch(error=>{
    const status=document.querySelector('#toast');
    if(status){status.textContent=error.message;status.hidden=false;}
  }).finally(()=>{button.disabled=false;opening=null;});
}

function createViewer(plan){
  const overlay=document.createElement('section');
  overlay.className='house-view';
  overlay.hidden=true;
  overlay.setAttribute('aria-label','Ramgarh house walkthrough');
  overlay.innerHTML=markup;
  const q=selector=>overlay.querySelector(selector);
  const each=selector=>Array.from(overlay.querySelectorAll(selector));
  const canvas=q('canvas'), stage=q('.house-stage'), note=q('.house-notes');
  const engine=renderer(canvas,scenery(plan.terrain,vector));
  document.body.append(overlay);
  const joystick=q('.house-joystick'), knob=q('.house-joystick span');
  const keys=new Set();
  let eye=[18.8,5.35,2],yaw=Math.PI,pitch=0,floor=0,cut=false,build='furnished';
  let layers=new Set(builds[build]),visible=[],colliders=[],solar,comments=[],anchor,active=false,frame,last=0;
  let lights=new Set(),overlook=false,mode='house';
  const circuits=plan.circuits??[];
  let stored=[];
  try{stored=JSON.parse(localStorage.getItem('ramgarh-house-lights')||'[]');}catch{}
  if(Array.isArray(stored))lights=new Set(stored.filter(id=>circuits.some(c=>c.id===id)));
  if(!localStorageSafe())lights=new Set(circuits.map(c=>c.id));
  function localStorageSafe(){try{return localStorage.getItem('ramgarh-house-lights')}catch{return null}}
  let move=null,look=null,joy=[0,0],saving=false,commentEpoch=0;
  const floors=plan.objects.filter(o=>o.layer==='structure'&&o.max[1]<=o.floor*10+.01&&o.min[1]>=o.floor*10-.26&&o.max[1]-o.min[1]>.1);
  const steps=plan.objects.filter(o=>o.walkable);
  const date=q('[data-date]');
  for(const circuit of circuits){
    const button=document.createElement('button');
    button.dataset.circuit=circuit.id;
    button.textContent=levelName(Math.round(circuit.position[1]/10-.872))+' · '+circuit.name;
    button.onclick=()=>toggleLight(circuit.id);
    q('[data-lights]').append(button);
  }
  date.value=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  if(!date.value)date.value=new Date().toISOString().slice(0,10);
  const option=(label,value)=>new Option(label,value);
  const jump=q('[data-jump]');
  jump.append(option('Go to room',''));
  plan.rooms.forEach(r=>jump.append(option(levelName(r.floor)+' · '+r.name,r.floor+'-'+r.id)));
  plan.notes.forEach(t=>{const li=document.createElement('li');li.textContent=t;q('[data-notes]').append(li);});

  function lighting(){
    const hour=Number(q('[data-time]').value);
    const minutes=Math.round(hour*60);
    q('[data-time-output]').textContent=String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
    solar=sunAt(date.value||'2026-12-29',hour,plan.latitude,plan.longitude);
    q('[data-sun]').textContent=solar.altitude<0?'Sun below horizon':Math.round(solar.azimuth)+'° azimuth · '+solar.altitude.toFixed(1)+'° elevation';
    engine.lightChanged();
  }
  const forward=()=>[Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch)];
  const inside=(b,x,z,margin=0)=>x>b.min[0]-margin&&x<b.max[0]+margin&&z>b.min[2]-margin&&z<b.max[2]+margin;
  function geometry(){
    visible=plan.objects.filter(o=>layers.has(o.layer)&&(!cut||(o.floor<=floor&&o.layer!=='roof'&&!(o.floor===floor&&o.layer==='ceiling'))));
    colliders=visible.filter(o=>o.solid);
    engine.geometry(visible.map(o=>{
      if(o.fixtureFor && lights.has(o.fixtureFor))return {...o,glow:true};
      if(o.switchFor && o.id.endsWith('-rocker') && lights.has(o.switchFor))return {...o,color:'#c7ec92'};
      return o;
    }),layers.has('electrical')?circuits.filter(c=>lights.has(c.id)&&(!cut||c.position[1]<floor*10+10)):[]);
    each('[data-circuit]').forEach(b=>b.setAttribute('aria-pressed',String(lights.has(b.dataset.circuit))));
    each('[data-build]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.build===build)));
    each('[data-layer]').forEach(b=>b.checked=layers.has(b.dataset.layer));
    each('[data-floor]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.floor===floor)));
    q('[data-cut]').checked=cut;
  }
  function toggleLight(id){
    if(lights.has(id))lights.delete(id);else lights.add(id);
    try{localStorage.setItem('ramgarh-house-lights',JSON.stringify([...lights]));}catch{}
    geometry();
  }
  function where(){
    if(mode==='garden'){q('[data-room]').textContent='Garden · south-facing hillside';return;}
    if(mode==='overlook'){q('[data-room]').textContent='Outside view · hillside and house';return;}
    const room=plan.rooms.find(r=>r.floor===floor&&eye[0]>=r.x&&eye[0]<=r.x+r.w&&eye[2]>=r.z&&eye[2]<=r.z+r.d);
    q('[data-room]').textContent=levelName(floor)+(room?' · '+room.name+' · '+room.label:'');
  }
  function spawn(level,room){
    floor=level;overlook=false;mode='house';
    geometry();
    eye=room?[room.x+room.w*.4,level*10+5.35,room.z+room.d*.35]:level===-1?[22,-4.65,40]:[18.8,level*10+5.35,7];
    if(colliders.some(b=>inside(b,eye[0],eye[2],.48)&&eye[1]-4.9<b.max[1]&&eye[1]+.3>b.min[1])&&room){
      for(let z=room.z+.7;z<room.z+room.d-.6;z+=.7){
        const x=room.x+room.w*.45;
        if(colliders.every(b=>!inside(b,x,z,.48)||eye[1]-4.9>=b.max[1]||eye[1]+.3<=b.min[1])){
          eye[0]=x;eye[2]=z;break;
        }
      }
    }
    yaw=Math.PI;pitch=0;
    geometry();where();
  }
  function stepHeight(x,z,foot){
    if(x>15&&x<18.1&&z>=11&&z<19&&foot<6.2)return (Math.floor(z-11)+1)*.625;
    if(x>18.25&&x<21.5&&z>=11&&z<19&&foot>3.7)return 10-Math.floor(z-11)*.625;
    if(x>15&&x<21.5&&z>=19&&z<20.5&&foot>3.6&&foot<6.6)return 5;
    if(x>30.4&&Math.hypot(x-33.5,z-39.3)<=3.16&&foot>=-1){
      const h=(Math.atan2(z-39.3,x-33.5)+Math.PI)*5/Math.PI;
      return [h,h-10,h+10].map(v=>limit(v,0,10)).sort((a,b)=>Math.abs(a-foot)-Math.abs(b-foot))[0];
    }
    const stair=steps.find(o=>inside(o,x,z,.003));
    if(stair)return stair.max[1];
    for(const o of floors)if(Math.abs(o.max[1]-foot)<1.4&&inside(o,x,z,.035))return o.max[1];
    if(z<0&&z>=-15&&foot>8)return 10;
    return groundAt(plan.terrain,x,z);
  }
  function advance(dx,dz){
    if(overlook){
      overlook=false;mode='garden';
      eye=[16,-4.65,44];face([16,4,36]);
    }
    for(const [axis,delta] of [[0,dx],[2,dz]]){
      if(!delta)continue;
      const dest=[...eye];dest[axis]+=delta;
      const foot=stepHeight(dest[0],dest[2],eye[1]-5.35);
      if(foot==null||Math.abs(foot-(eye[1]-5.35))>1.4||dest[0]<-6||dest[0]>39.9||dest[2]<-14||dest[2]>124)continue;
      if(colliders.some(b=>foot+.32<b.max[1]&&foot+5.65>b.min[1]&&inside(b,dest[0],dest[2],.52)))continue;
      eye[axis]=dest[axis];eye[1]=foot+5.35;
      const next=foot>7.5?1:foot< -5?-1:foot<3?0:floor;
      mode=dest[2]>42.6?'garden':'house';
      if(next!==floor){floor=next;geometry();}
    }
  }
  function tick(now){
    if(!active)return;
    const dt=Math.min(.035,(now-last)/1000||0);
    last=now;
    const x=joy[0]+Number(keys.has('d'))-Number(keys.has('a'));
    const z=-joy[1]+Number(keys.has('w')||keys.has('arrowup'))-Number(keys.has('s')||keys.has('arrowdown'));
    if(keys.has('arrowleft'))yaw=(yaw-dt*1.7)%Tau;
    if(keys.has('arrowright'))yaw=(yaw+dt*1.7)%Tau;
    const mag=Math.max(1,Math.hypot(x,z)),speed=6.4*dt/mag;
    if(x||z){
      advance((Math.cos(yaw)*x+Math.sin(yaw)*z)*speed,(Math.sin(yaw)*x-Math.cos(yaw)*z)*speed);
      where();
    }
    engine.draw(eye,forward(),solar);
    for(const button of q('.house-pins').children){
      const comment=button.comment;
      const coordinates=engine.project(comment.point);
      const object=visible.find(o=>o.id===comment.object);
      const distance=vector.sub(comment.point,eye),range=Math.hypot(...distance);
      const occluded=coordinates&&range>.2&&visible.some(o=>o.id!==comment.object&&rayBox(eye,vector.unit(distance),o)<range-.16);
      button.hidden=!coordinates||comment.floor!==floor||(comment.object&&!object)||occluded;
      if(!button.hidden)button.style.transform='translate('+coordinates[0]+'px,'+coordinates[1]+'px)';
    }
    frame=requestAnimationFrame(tick);
  }

  function aim(clientX,clientY){
    const rect=canvas.getBoundingClientRect();
    const f=forward(),r=[Math.cos(yaw),0,Math.sin(yaw)],u=vector.cross(r,f);
    const x=((clientX-rect.x)/rect.width*2-1)*rect.width/rect.height*Math.tan(37*Math.PI/180);
    const y=(1-(clientY-rect.y)/rect.height*2)*Math.tan(37*Math.PI/180);
    const d=vector.unit(vector.add(f,vector.add(vector.scale(r,x),vector.scale(u,y))));
    let target=null,depth=Infinity;
    for(const object of visible){
      const distance=rayBox(eye,d,object);
      if(distance<depth){depth=distance;target=object;}
    }
    return {target,depth,d};
  }
  function pick(clientX,clientY){
    const {target,depth,d}=aim(clientX,clientY);
    anchor={id:crypto.randomUUID(),object:target?.id??null,point:vector.add(eye,vector.scale(d,target?depth:8)),
      eye:[...eye],angles:[yaw,pitch,0],floor,build,version:plan.version,layers:[...layers],lights:[...lights]};
    q('[data-note-heading]').textContent='New design comment';
    q('[data-anchor]').textContent=(target?.name??'View direction')+' · '+levelName(floor);
    q('[data-note-list]').replaceChildren();
    q('[data-note-form]').hidden=false;
    q('[data-note-status]').textContent='';
    keys.clear();
    note.querySelector('textarea').value='';
    if(!note.open)note.showModal();
  }
  function pins(){
    q('[data-count]').textContent=comments.length?'('+comments.length+')':'';
    q('.house-pins').replaceChildren(...comments.slice(0,50).map(c=>{
      const button=document.createElement('button');
      button.type='button';button.textContent='●';button.title=c.text;button.comment=c;button.hidden=true;
      button.setAttribute('aria-label','Open design comment');
      button.onclick=()=>list(c.id);
      return button;
    }));
  }
  async function refresh(){
    const epoch=++commentEpoch;
    try{
      const data=await houseRequest('/comments');
      if(epoch===commentEpoch){comments=data.comments.map(c=>{
        if(c.version!==1)return c;
        const shift=c.object==='0-half-landing'?0:1-2*c.floor;
        const object=c.object?.replace(/^[01]-/,(c.floor+shift)+'-')??null;
        const target=plan.objects.find(o=>o.id===object);
        const point=target?vector.scale(vector.add(target.min,target.max),.5):vector.add(c.point,[0,shift*10,0]);
        return {...c,object,point,floor:c.floor+shift,eye:vector.add(c.eye,[0,shift*10,0]),lights:null};
      });pins();if(note.open&&q('[data-note-form]').hidden)list();}
    }catch(error){if(epoch===commentEpoch)q('.house-status').textContent=error.message;}
  }
  function list(selected){
    anchor=null;
    q('[data-note-heading]').textContent='Saved design comments';
    q('[data-note-form]').hidden=true;
    q('[data-note-status]').textContent='';
    const items=selected?comments.filter(c=>c.id===selected):comments;
    const container=q('[data-note-list]');
    container.replaceChildren();
    if(!items.length)container.textContent='No saved comments yet. Hold over a surface to add one.';
    for(const c of items){
      const entry=document.createElement('article');
      const heading=document.createElement('strong'),text=document.createElement('p'),go=document.createElement('button');
      heading.textContent=(plan.objects.find(o=>o.id===c.object)?.name??'View direction')+' · '+levelName(c.floor);
      text.textContent=c.text;
      go.textContent=c.version===1?'Review revised location':'Go to saved view';
      go.onclick=()=>{
        floor=c.floor;eye=[...c.eye];[yaw,pitch]=c.angles;overlook=false;mode='house';
        if(c.version===1)face(c.point);
        if(Array.isArray(c.lights))lights=new Set(c.lights);
        layers=new Set(c.layers);build=c.build;cut=false;geometry();where();note.close();
      };
      entry.append(heading,text,go);
      container.append(entry);
    }
    if(!note.open)note.showModal();
  }

  q('[data-note-form]').onsubmit=async event=>{
    event.preventDefault();
    if(saving||!anchor)return;
    const form=event.currentTarget,button=form.querySelector('button'),text=form.querySelector('textarea');
    if(!text.value.trim())return;
    saving=true;button.disabled=true;
    q('[data-note-status]').textContent='Saving…';
    try{
      const result=await houseRequest('/comments',{...anchor,text:text.value});
      ++commentEpoch;
      comments=[result.comment,...comments.filter(c=>c.id!==result.comment.id)];
      pins();list(result.comment.id);
      q('[data-note-status]').textContent='Saved to Y-Lands.';
    }catch(error){q('[data-note-status]').textContent=error.message;}
    finally{saving=false;button.disabled=false;}
  };
  q('[data-note-close]').onclick=()=>{if(!saving)note.close();};
  note.addEventListener('cancel',event=>{if(saving)event.preventDefault();});
  q('[data-comments]').onclick=()=>{list();refresh();};
  q('[data-panel]').onclick=event=>{
    const panel=q('.house-panel');
    panel.hidden=!panel.hidden;
    event.currentTarget.setAttribute('aria-expanded',String(!panel.hidden));
  };
  each('[data-build]').forEach(button=>button.onclick=()=>{build=button.dataset.build;layers=new Set(builds[build]);geometry();});
  each('[data-layer]').forEach(input=>input.onchange=()=>{
    if(input.checked)layers.add(input.dataset.layer);else layers.delete(input.dataset.layer);
    build='custom';geometry();
  });
  each('[data-floor]').forEach(button=>button.onclick=()=>spawn(+button.dataset.floor));
  jump.onchange=()=>{const room=plan.rooms.find(r=>r.floor+'-'+r.id===jump.value);if(room)spawn(room.floor,room);jump.value='';};
  function face(point){
    const [x,y,z]=vector.unit(vector.sub(point,eye));
    yaw=Math.atan2(x,-z);pitch=limit(Math.asin(y),-1.48,1.48);
  }
  each('[data-garden]').forEach(button=>button.onclick=()=>{
    floor=-1;mode='garden';overlook=false;
    eye=[-2.5,groundAt(plan.terrain,-2.5,48)+5.35,48];
    face([10,eye[1]-5,119]);geometry();where();
  });
  q('[data-rear]').onclick=q('[data-hillside]').onclick=()=>{
    floor=1;mode='overlook';overlook=true;cut=false;layers.add('roof');
    const distance=Math.max(36,25*canvas.clientHeight/Math.max(1,canvas.clientWidth));
    eye=[15-.62*distance,11+.09*distance,39+.9*distance];face([15,7,37]);geometry();where();
  };
  q('[data-look-sun]').onclick=()=>{
    const [x,y,z]=solar.direction;
    yaw=Math.atan2(x,-z);pitch=limit(Math.asin(y),-1.48,1.48);
  };
  q('[data-cut]').onchange=event=>{cut=event.target.checked;geometry();};
  date.onchange=lighting;
  q('[data-time]').oninput=lighting;
  function moveKnob(e){
    const box=joystick.getBoundingClientRect(),r=box.width*.37;
    const x=(e.clientX-box.left-box.width/2)/r,y=(e.clientY-box.top-box.height/2)/r;
    const magnitude=Math.max(1,Math.hypot(x,y));joy=[x/magnitude,y/magnitude];
    knob.style.transform='translate('+joy[0]*r+'px,'+joy[1]*r+'px)';
  }
  joystick.onpointerdown=e=>{e.preventDefault();move=e.pointerId;joystick.setPointerCapture(move);moveKnob(e);};
  joystick.onpointermove=e=>{if(e.pointerId===move)moveKnob(e);};
  joystick.onlostpointercapture=()=>{move=null;joy=[0,0];knob.style.transform='';};
  canvas.onpointerdown=e=>{
    if(look||e.button!==0)return;
    canvas.setPointerCapture(e.pointerId);
    look={id:e.pointerId,x:e.clientX,y:e.clientY,timer:setTimeout(()=>{
      if(!look)return;
      if(canvas.hasPointerCapture(look.id))canvas.releasePointerCapture(look.id);
      pick(e.clientX,e.clientY);
    },550)};
  };
  canvas.onpointermove=e=>{
    if(look?.id!==e.pointerId)return;
    const dx=e.clientX-look.x,dy=e.clientY-look.y;
    if(look.timer&&Math.hypot(dx,dy)<6)return;
    clearTimeout(look.timer);look.timer=null;look.x=e.clientX;look.y=e.clientY;
    yaw=(yaw+dx*.0048)%Tau;pitch=limit(pitch-dy*.0048,-1.48,1.48);
  };
  canvas.onpointerup=e=>{
    if(look?.id!==e.pointerId||!look.timer)return;
    clearTimeout(look.timer);
    const hit=aim(e.clientX,e.clientY);
    if(hit.target?.switchFor&&hit.depth<=12)toggleLight(hit.target.switchFor);
  };
  canvas.onlostpointercapture=()=>{if(look)clearTimeout(look.timer);look=null;};
  canvas.oncontextmenu=e=>{e.preventDefault();if(!note.open){if(look)clearTimeout(look.timer);pick(e.clientX,e.clientY);}};
  function keyboard(e){
    if(!active||note.open||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
    const key=e.key.toLowerCase();
    if(e.type==='keydown'&&(key==='e'||key==='c')){
      if(key==='e'){
        const b=canvas.getBoundingClientRect(),hit=aim(b.x+b.width/2,b.y+b.height/2);
        if(hit.target?.switchFor&&hit.depth<=12)toggleLight(hit.target.switchFor);
        return;
      }
      const b=canvas.getBoundingClientRect();pick(b.x+b.width/2,b.y+b.height/2);
      return;
    }
    if(!['a','d','s','w','arrowup','arrowdown','arrowleft','arrowright'].includes(key))return;
    e.preventDefault();
    if(e.type==='keydown')keys.add(key);else keys.delete(key);
  }
  window.addEventListener('keydown',keyboard);
  window.addEventListener('keyup',keyboard);
  window.addEventListener('blur',()=>keys.clear());
  note.addEventListener('close',()=>{keys.clear();canvas.focus();});
  q('[data-close]').onclick=()=>{
    active=false;cancelAnimationFrame(frame);overlay.hidden=true;
    document.body.classList.remove('house-active');keys.clear();
    document.querySelector('#house-open').focus();
  };
  lighting();
  return {show(){
    if(active)return;
    active=true;overlay.hidden=false;document.body.classList.add('house-active');
    q('[data-rear]').click();last=performance.now();canvas.focus();frame=requestAnimationFrame(tick);refresh();
  }};
}
