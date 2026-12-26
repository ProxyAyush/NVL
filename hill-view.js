import {currentLanguage} from './i18n.js';
import {distance,coord,measurePolygon,linearUnit,areaValue} from './geometry.js';
import {laserLines,hillGeometry,terraceLevels,validTerrain,walkProfile,plantingLabel,plantingHeight,treeColor,treePosition} from './land.js';
import {terrainViewer} from './terrain.js';

const el = id => document.getElementById(id);
const tr = (en,hi) => currentLanguage()==='hi' ? hi : en;

const rawField = (key,label,value,min,max,step='any') =>
  '<label class="field">'+label+'<input type="number" inputmode="decimal" name="'+key+
  '" value="'+value+'" min="'+min+'" max="'+max+'" step="'+step+'" required></label>';

export function setupHillside({map,L,survey,getState,showOrchard,escapeHtml,commit,showDialog,closeDialog,notify,browse,fit}) {
  const length=()=>linearUnit(getState());
  const vertical=()=>linearUnit(getState(),true);
  const meters=n=>length().format(n,1);
  const areaText=n=>areaValue(n,getState().unit,getState().bissaSqft,getState().terrain.naliSqft).join(' ');
  function selectors() {
    const pick=(key,label,unit)=>'<label class="field">'+label+'<select data-display-unit="'+key+'">'+
      [['ft',tr('Feet','फ़ुट')],['m',tr('Metres','मीटर')],['yd',tr('Yards','गज़')]].map(([id,name])=>
        '<option value="'+id+'" '+(unit.label===id?'selected':'')+'>'+name+' ('+id+')</option>').join('')+'</select></label>';
    return '<div class="hill-units">'+pick('dropUnit',tr('Drops','गिरावट'),vertical())+
      pick('lengthUnit',tr('Other lengths','बाकी लंबाइयाँ'),length())+'</div>';
  }
  function bindUnits(root,refresh) {
    root.querySelectorAll('[data-display-unit]').forEach(select=>select.onchange=()=>{
      commit({...getState(),[select.dataset.displayUnit]:select.value});
      if(refresh) refresh();
    });
  }
  const plan = L.layerGroup().addTo(map);
  const raw = survey?.gps.map(([id,lat,lng,code])=>({id,lat,lng,code})) ?? [];
  const ui = el('hill-summary');
  const viewer = terrainViewer(el('hill-canvas'),tr);
  const readings = survey ? [...survey.edges.slice(1,6),...survey.edges.slice(7)] : [];
  const edgeValue = i => {
    const level=i===0||i===6;
    const tape=getState().terrain.readings;
    return (level?'↔ ':i<6?'↘ ':'↗ ')+meters(level?survey.edges[i]:tape[i<6?i-1:i-2]);
  };
  let hill = null;
  let scene = false;
  const reason = () => tr('The 3D model needs a closed P1–P14 boundary in the original order. Check the plot and points.',
    '3D के लिए P1 से P14 तक मूल क्रम में बंद सीमा चाहिए। भूखंड और बिंदु जाँचें।');

  function setScene(on) {
    if (on && !hill) { notify(reason()); return; }
    if (on) browse();
    scene = on;
    document.querySelector('.map-area').classList.toggle('viewing-3d',on);
    el('hill-scene').hidden = !on;
    el('plan-2d').setAttribute('aria-pressed',String(!on));
    el('plan-3d').setAttribute('aria-pressed',String(on));
    if (on) viewer.show(hill,getState());
    else viewer.hide();
  }
  el('plan-2d').onclick=()=>setScene(false);
  el('plan-3d').onclick=()=>setScene(true);
  el('scene-config').onclick=editModel;
  const drops=document.createElement('button');
  drops.id='scene-drops';
  drops.onclick=pointDrops;
  el('scene-config').before(drops);
  for (const input of document.querySelectorAll('[data-hill]')) {
    input.onchange=()=>{
      const state=getState();
      commit({...state,view:{...state.view,[input.dataset.hill]:input.checked}});
    };
  }
  function orchard3d(id) {
    if (!hill) return;
    if (!getState().layers.points) showOrchard();
    if (!scene) setScene(true);
    viewer.orchard(id);
  }
  function orchardPanel(state) {
    const trees=state.points.filter(p=>p.plantedOn);
    if (!trees.length) return;
    const hi=currentLanguage()==='hi';
    const sameDay=trees.every(p=>p.plantedOn===trees[0].plantedOn);
    const section=document.createElement('section');
    section.className='orchard';
    section.innerHTML='<div class="orchard-header"><div><h3>'+tr('Orchard','फल बाग')+'</h3>'+
      (sameDay?'<span>'+plantingLabel(trees[0],hi)+'</span>':'')+'</div>'+
      '<div><button type="button" data-plan title="'+tr('Show trees on map','नक्शे पर पेड़ देखें')+'">2D</button>'+
      (hill?'<button type="button" data-model title="'+tr('Show trees in 3D','3D में पेड़ देखें')+'">3D</button>':'')+'</div></div>';
    section.querySelector('[data-plan]').onclick=()=>showOrchard();
    if(hill) section.querySelector('[data-model]').onclick=()=>orchard3d();
    for (const tree of trees) {
      const row=document.createElement('button');
      row.type='button';
      row.className='orchard-tree'+(tree.kind==='estimate'?' estimated':'');
      row.style.setProperty('--tree',treeColor(tree));
      row.innerHTML='<span>'+escapeHtml(tree.name)+(sameDay?'':'<small>'+plantingLabel(tree,hi)+'</small>')+'</span>'+
        '<small>'+treePosition(tree,hi)+'</small><b>'+plantingHeight(tree,hi)+'</b>';
      row.onclick=()=>scene?orchard3d(tree.id):showOrchard(tree);
      section.append(row);
    }
    ui.prepend(section);
  }
  function update(state) {
    const active=state.land==='ramgarh';
    ui.hidden=el('hill-views').hidden=el('hill-layers').hidden=!active;
    hill=null;
    if (!active) {
      if(scene) setScene(false);
      el('hill-key').hidden=true;
      return;
    }
    const boundary=state.plots.find(p=>p.id==='hill');
    const lookup=new Map(state.points.map(p=>[p.id,p]));
    const shape=boundary?.vertices.map(id=>lookup.get(id));
    const measurement=shape && measurePolygon(shape);
    if (measurement?.area) hill=hillGeometry(state);
    if (hill) hill.lasers=laserLines(hill,survey.control);
    if (!hill && scene) setScene(false);
    if (scene) viewer.show(hill,state);
    for (const input of document.querySelectorAll('[data-hill]')) input.checked=state.view[input.dataset.hill];
    const model=state.terrain;
    const [down,up]=walkProfile(model.readings);
    const m1=hill?.walls.find(w=>w.m1);
    drops.textContent=tr('Drops','गिरावट');
    const measured=survey.control && Math.abs(model.drop-survey.control.drop)<.00001;
    const assumed=measured?tr('Measured drop','मापी गई गिरावट'):tr('Trial drop','अनुमानित गिरावट');
    document.querySelector('.model-flag span').textContent=assumed+' · '+vertical().format(model.drop);
    const area=survey.purchasedNali * model.naliSqft * .09290304;
    const house=hill?.house;
    const summary=house?.width ? meters(house.width)+' × '+meters(house.length) : tr('Check M2 and M1','M2 और M1 जाँचें');
    ui.innerHTML = '<div class="hill-stats"><div><span>'+tr('Purchased','खरीदी गई ज़मीन')+'</span><strong>'+survey.purchasedNali+' '+tr('nali','नाली')+'</strong><small>≈ '+areaText(area)+'</small></div>'+
      '<div><span>'+assumed+'</span><strong>'+vertical().format(model.drop)+'</strong><small>'+(measured?'P2–P7 · '+length().format(survey.control.slope):tr('Custom height','बदली हुई ऊँचाई'))+'</small></div></div>'+
      selectors()+'<div class="hill-actions"><button id="measurements">'+tr('Compare pins','माप मिलाएँ')+'</button><button id="edit-model">'+tr('Slope & house','ढलान और घर')+'</button></div>'+
      '<button class="standard-button" id="point-drops" style="width:100%;margin-top:7px">'+tr('Point drops from P1–P2','P1–P2 से हर बिंदु की गिरावट')+'</button>'+
      '<p class="hill-note">'+(hill ? tr('The two ends are level across their widths. The other readings are slope distances. ','दोनों सिरे चौड़ाई में समतल हैं। बाकी माप ढलान पर हैं। ')+
        (m1?tr('The step through M1 spans the plot. Terrace positions and lengths are provisional.','M1 की मेड़ दोनों किनारों तक जाती है। मेड़ों की जगह और लंबाई अनुमानित हैं।'):tr('Check the position of M1.','M1 की जगह जाँचें।'))+
        (hill.residual>.025?tr(' Earlier readings give relative spacing only.',' पुराने माप से सापेक्ष दूरी ली गई है।'):'') : reason())+'</p>'+
      '<div class="proposal"><div><span>'+tr('Original side totals','मूल माप का जोड़')+'</span><b>'+meters(down.total)+' / '+meters(up.total)+'</b></div>'+
      '<div><span>'+tr('Proposed house','प्रस्तावित घर')+'</span><b>'+summary+'</b></div></div>';
    if (hill) {
      const width=distance(shape[0],shape[1]), run=distance(shape[1],shape[6]);
      const dims=document.createElement('div');
      dims.className='hill-dimensions';
      dims.innerHTML='<div><span>'+tr('Width · P1–P2','चौड़ाई · P1–P2')+'</span><b>'+length().format(width)+'</b></div>'+
        '<div><span>'+tr('Run · P2–P7','क्षैतिज · P2–P7')+'</span><b>'+length().format(run)+'</b></div>'+
        '<div><span>'+tr('Plan estimate','अनुमानित क्षेत्र')+'</span><b>'+areaText(measurement.area)+'</b></div>';
      ui.querySelector('.hill-stats').after(dims);
    }
    orchardPanel(state);
    bindUnits(ui);
    el('point-drops').onclick=pointDrops;
    el('measurements').onclick=compare;
    el('edit-model').onclick=editModel;
    el('hill-key').hidden=false;
    const keys=[];
    if (state.view.house) keys.push('<i class="house"></i>'+tr('House','घर'));
    if (state.view.garden) keys.push('<i class="tree"></i>'+tr('Garden','बगीचा'));
    if (state.view.steps) {
      if(m1) keys.push('<i class="m1"></i>M1');
      keys.push('<i class="wall"></i>'+tr('Terraces','मेड़ें'));
    }
    if (state.view.gps) keys.push('<i class="raw"></i>GPS');
    el('hill-key').innerHTML=keys.map(k=>'<span>'+k+'</span>').join('');
    el('hill-key').hidden=!keys.length;
  }

  function drawPlan(state,mode,selectedPlot) {
    plan.clearLayers();
    if (state.land!=='ramgarh') return;
    const options={interactive:false};
    const view=state.view;
    const plot=state.plots.find(p=>p.id==='hill');
    const browsing=mode==='browse';
    if (hill && plot.visible && state.layers.plots) {
      const latLngs=points=>points.map(hill.unproject);
      const {house,walls,outline}=hill;
      if (view.garden && house.garden.length) {
        L.polygon(latLngs(house.garden),{...options,color:'#649538',weight:1.8,fillColor:'#bed86b',fillOpacity:.66}).addTo(plan);
        for (const p of house.trees) {
          L.circle(hill.unproject(p),{...options,radius:.69,color:'#f6ffe6',weight:2,fillColor:'#34743c',fillOpacity:1}).addTo(plan);
        }
      }
      if (view.house && house.footprint.length) {
        const building=latLngs(house.footprint);
        const pad=L.polygon(building,{...options,color:'#ac5227',weight:2,fillColor:'#eaa377',fillOpacity:.76}).addTo(plan);
        if (state.layers.labels && browsing && map.getZoom()>=20) {
          pad.bindTooltip(tr('House','घर'),{permanent:true,direction:'center',className:'house-label'});
        }
      }
      if (view.steps) {
        for (const w of walls.slice(1,-1)) {
          const line=latLngs([w.start,w.finish]);
          L.polyline(line,{...options,color:'#fffcf3',weight:5.6,opacity:.96}).addTo(plan);
          const color=w.m1?'#00516b':'#846234';
          L.polyline(line,{...options,color,weight:w.m1?3:2.5,dashArray:w.m1?null:'6 3'}).addTo(plan);
          if (w.from>0 || w.to<1) {
            for (const point of [w.from>0?w.start:null,w.to<1?w.finish:null].filter(Boolean)) {
              L.circleMarker(hill.unproject(point),{...options,radius:3.5,color:'#fff',weight:1.5,fillColor:color,fillOpacity:1}).addTo(plan);
            }
          }
        }
      }
      if (view.lengths && state.layers.labels && browsing && map.getZoom()>=20) {
        const center=hill.centre(.5);
        const centerPx=map.latLngToLayerPoint(hill.unproject(center));
        outline.forEach((p,i)=>{
          const next=outline[(i+1)%14];
          const mid=hill.unproject({x:(p.x+next.x)/2,y:(p.y+next.y)/2});
          const at=map.latLngToLayerPoint(mid);
          const side=i===0||i===6 ? [0,i===0?-22:22] : [at.x<centerPx.x?-51:51,0];
          if (i>0 && i<6) side[0]=-50;
          if (i>6) side[0]=50;
          const a=map.latLngToLayerPoint(hill.unproject(p)), b=map.latLngToLayerPoint(hill.unproject(next));
          if (a.distanceTo(b)<24) return;
          L.marker(mid,{...options,keyboard:false,icon:L.divIcon({className:'edge-value',
            html:(i===0||i===6?'↔ ':i<6?'↘ ':'↗ ')+meters(hill.chords[i]),iconSize:[62,21],iconAnchor:[31-side[0],10-side[1]]})}).addTo(plan);
        });
      }
    }
    if (view.house && hill?.house.markers.length===2) {
      L.polyline(hill.house.markers.map(hill.unproject),{...options,color:'#ad451d',weight:2.5,dashArray:'5 6'}).addTo(plan);
    }
    const test=hill?.lasers.find(ray=>ray.id==='T1');
    if (test && state.layers.points) {
      const marker=L.circleMarker(hill.unproject(test.end),{radius:6,color:'#a5363e',weight:2,fillColor:'#ff9999',fillOpacity:1}).addTo(plan);
      marker.bindTooltip('T1 · '+Math.round(test.metres/.3048)+' ft',{permanent:state.layers.labels,direction:'right'});
      marker.bindPopup(tr('Test 1 · measured from P2, position estimated','टेस्ट 1 · P2 से मापा, अनुमानित स्थान'));
    }
    if (!view.gps) return;
    if (survey.control) L.circleMarker(survey.control.testPin,{radius:5,color:'#822590',fillColor:'#fff',fillOpacity:1}).addTo(plan).bindTooltip('GPS T1');
    L.polyline([...raw.slice(0,14),raw[0]],{...options,color:'#883fa6',weight:2.2,dashArray:'4 6'}).addTo(plan);
    for (const p of raw) {
      const dot=L.circleMarker(p,{radius:5,color:'#822590',fillColor:'#fff',weight:2,fillOpacity:1,interactive:browsing}).addTo(plan);
      const label='GPS '+p.id+' · '+coord(p.lat)+', '+coord(p.lng);
      dot.bindTooltip(label,{direction:'top'});
      if (browsing) dot.bindPopup(label);
    }
  }

  function pointDrops() {
    if (!hill) {notify(reason());return;}
    const state=getState();
    const z=vertical(),dUnit=length(),fixed=z.value;
    const readings=state.terrain.readings;
    const csv=[`Point,Previous point,Tape ${dUnit.label},Horizontal run ${dUnit.label},Model step drop ${z.label},Model drop below P1-P2 ${z.label},Model total drop ${z.label},Adjusted segment ${dUnit.label},Plan from P2 ${dUnit.label},Direct from P2 ${dUnit.label},Basis`];
    const control=survey.control;
    const ref=hill.outline[1];
    const plan=p=>Math.hypot(p.x-ref.x,p.y-ref.y);
    const calibrated=control && Math.abs(state.terrain.drop-control.drop)<.00001 && Math.abs(plan(hill.outline[6])-control.run)<.001;
    const direct=[];
    function add(id,pos,fall) {
      const horizontal=plan(pos);
      const line=fall==null?null:Math.hypot(horizontal,fall);
      direct.push('<tr><th>'+id+'</th><td>'+dUnit.value(horizontal)+'</td><td>'+fixed(fall)+'</td><td><strong>'+dUnit.value(line)+'</strong></td></tr>');
      return [dUnit.value(horizontal),line==null?'':dUnit.value(line)];
    }
    function table(ids,lengths) {
      const rows=ids.map((id,i)=>{
        const k=id-1,j=ids[i-1]-1;
        const drop=-hill.surveyHeights[k];
        const change=i?drop+hill.surveyHeights[j]:null;
        const tape=i?lengths[i-1]:null;
        const a=hill.outline[k],b=hill.outline[j];
        const run=i?Math.hypot(a.x-b.x,a.y-b.y):null;
        const adjusted=i?Math.hypot(run,change):null;
        const basis=id===2?'Reference':id===7 && calibrated?'Measured':id===1||id===8?'Level end':'Estimated';
        csv.push(['P'+id,i?'P'+(j+1):'',i?dUnit.value(tape,4):'',i?dUnit.value(run,4):'',i?fixed(change):'',fixed(drop),fixed(state.terrain.drop),i?dUnit.value(adjusted):'',...add('P'+id,a,drop),basis].join(','));
        return '<tr><th scope="row">P'+id+'</th><td>'+dUnit.value(adjusted)+'</td><td>'+dUnit.value(run)+'</td><td>'+fixed(change)+'</td><td><strong>'+fixed(drop)+'</strong></td></tr>';
      }).join('');
      return '<h3>P'+ids[0]+' – P'+ids.at(-1)+'</h3><table class="walk-table drop-list"><thead><tr><th>ID</th><th>'+tr('Slope','ढलान')+'<br>'+dUnit.label+'</th><th>'+tr('Run','क्षैतिज')+'<br>'+dUnit.label+'</th><th>'+tr('Step ↓','अंतर ↓')+'<br>'+z.label+'</th><th>'+tr('Total ↓','कुल ↓')+'<br>'+z.label+'</th></tr></thead><tbody>'+rows+'</tbody></table>';
    }
    const banks=table([2,3,4,5,6,7],readings.slice(0,5))+table([1,14,13,12,11,10,9,8],readings.slice(5).reverse());
    const markers=['M1','M2'].map(id=>{
      const pin=state.points.find(p=>p.id===id);
      if(!pin) return '';
      const pos=hill.project(pin);
      let inside=false;
      for(let i=0,j=13;i<14;j=i++){
        const a=hill.outline[i],b=hill.outline[j];
        if((a.y>pos.y)!==(b.y>pos.y) && pos.x<(b.x-a.x)*(pos.y-a.y)/(b.y-a.y)+a.x) inside=!inside;
      }
      const d=inside?fixed(-hill.height(pos)):'';
      csv.push([id,'','','','',d,fixed(state.terrain.drop),'',...add(id,pos,inside?-hill.height(pos):null),inside?'Estimated':'Outside model'].join(','));
      return '<div><b>'+id+'</b> · '+(inside?d+' '+z.label:tr('Outside the model · unknown','मॉडल से बाहर · अज्ञात'))+'</div>';
    }).join('');
    const test=hill.lasers.find(ray=>ray.id==='T1');
    if(test) csv.push(['T1','P2','','','',fixed(-test.end.z),fixed(state.terrain.drop),'',...add('T1',test.end,-test.end.z),'Laser range measured; position and drop estimated'].join(','));
    else if(control) csv.push(['T1','P2','','','','',fixed(state.terrain.drop),'','',dUnit.value(control.test1),'Measured range only'].join(','));
    for (const p of state.points.filter(p=>p.plantedOn)) {
      const pos=hill.project(p),fall=-hill.height(pos);
      const label=escapeHtml(p.name)+(p.kind==='estimate'?' ≈':'');
      // Report the estimated ground drop at the trunk, not the canopy height.
      const fields=add(label,pos,fall);
      const name=(/^[=+@-]/.test(p.name)?"'":"")+p.name.replaceAll('"','""');
      csv.push(['"'+name+'"','','','','',fixed(fall),fixed(state.terrain.drop),'',...fields,
        treePosition(p)+' / estimated ground drop / planted '+p.plantedOn+' / approx '+p.heightFt+' ft'].join(','));
    }
    const summary=control?'<div class="drop-markers laser-control"><b>P2–P7 · '+tr('Measured','मापा हुआ')+'</b><br>'+
      tr('Direct ','सीधी दूरी ')+dUnit.format(control.slope)+' · '+tr('Drop ','गिरावट ')+z.format(control.drop)+'<br>'+
      tr('Horizontal ','क्षैतिज ')+dUnit.format(control.run)+' · 17.60°</div>'+
      (!calibrated?'<p class="hill-note">'+tr('Current layout differs from the measured endpoints.','वर्तमान मॉडल के सिरे माप से अलग हैं।')+'</p>':''):'';
    const lines='<h3>'+tr('Straight lines from P2','P2 से सीधी दूरी')+'</h3><table class="walk-table direct-list"><thead><tr><th>ID</th><th>'+tr('Plan','क्षैतिज')+' ('+dUnit.label+')</th><th>'+tr('Drop','गिरावट')+' ('+z.label+')</th><th>3D ('+dUnit.label+')</th></tr></thead><tbody>'+direct.join('')+'</tbody></table>';
    showDialog(tr('Drop below P1–P2','P1–P2 से गिरावट'),
      selectors()+summary+
      '<p class="dialog-note">'+tr('P1–P2 is zero. The two ends are level. Intermediate drops are estimates. The default plan divides each side in proportion to its original readings and assumes a uniform average grade between pins.','P1–P2 का स्तर शून्य है। दोनों सिरे समतल हैं। बीच की गिरावट अनुमानित है। मूल माप के अनुपात और औसत ढलान से बिंदु रखे गए हैं।')+'</p>'+
      lines+(control?'<p class="dialog-note">P2–T1 · '+dUnit.format(control.test1)+' · '+(test?tr('Measured range. T1 position and drop are estimated using the GPS direction and terrain.','मापी गई दूरी। T1 का स्थान और गिरावट GPS की दिशा और मॉडल से अनुमानित हैं।'):tr('Measured range only. Outside model.','केवल मापी गई दूरी। मॉडल से बाहर।'))+'</p>':'')+
      '<h3>'+tr('Along each side','दोनों किनारों पर')+'</h3>'+
      '<p class="dialog-note">'+tr('Slope, run and step are from the previous pin. Total is the drop from P1–P2. Compare pins shows the original tape readings alongside the adjusted lengths.','ढलान, क्षैतिज दूरी और अंतर पिछले बिंदु से हैं। कुल गिरावट P1–P2 से है। माप मिलाएँ में मूल दूरियाँ देखें।')+'</p>'+
      banks+'<div class="drop-markers">'+markers+'</div>'+
      '<button type="button" class="standard-button" id="drops-csv">'+tr('Download CSV','CSV डाउनलोड करें')+'</button>');
    bindUnits(el('dialog-body'),pointDrops);
    el('dialog').scrollTop=0;
    el('drops-csv').onclick=()=>{
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([csv.join('\r\n')],{type:'text/csv;charset=utf-8'}));
      link.download='Ramgarh-estimated-drops.csv';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    };
  }

  function compare() {
    const state=getState();
    const positions=new Map(state.points.map(p=>[p.id,p]));
    const rows=raw.map((p,i)=>{
      const next=raw[(i+1)%14], a=positions.get(p.id), b=positions.get(next.id);
      const segment=i<14 ? p.id+'–'+next.id : p.id;
      const values=i<14
        ? '<td>'+edgeValue(i)+'</td><td>'+length().value(distance(p,next),1)+'</td><td>'+(a && b ? length().value(distance(a,b),1) : '–')+'</td><td>'+(hill?length().value(hill.chords[i],1):'–')+'</td>'
        : '<td colspan="4">'+(i===14?tr('Full-width step · House end','पूरी मेड़ · घर का अंत'):tr('House start','घर की शुरुआत'))+'</td>';
      return '<tr><th>'+segment+'</th>'+values+'</tr>';
    }).join('');
    const coords=raw.map(p=>{
      const actual=positions.get(p.id);
      return '<tr><th><a target="_blank" rel="noopener" href="https://maps.app.goo.gl/'+p.code+'?g_st=aw">'+p.id+'</a></th>'+
        '<td>'+coord(p.lat)+'<br>'+coord(p.lng)+'</td><td>'+(actual ? coord(actual.lat)+'<br>'+coord(actual.lng) : '–')+'</td>'+
        '<td>'+(actual ? length().value(distance(p,actual),1) : '–')+'</td></tr>';
    }).join('');
    showDialog(tr('Field walk and GPS','मैदानी माप और GPS'),
      '<p class="dialog-note">'+tr('The original GPS lines cross at the top. The rectangular draft places P1 on the P14 side. ↔ marks a level width. ↘ and ↗ are direct tape distances between successive pins. GPS and plan show horizontal distances. 3D shows the distance between model pins. Units · '+length().label+'.','मूल GPS रेखाएँ ऊपर कटती हैं। आयताकार नक्शे में P1 को P14 की ओर रखा है। ↔ समतल चौड़ाई है। ↘ और ↗ दो बिंदुओं के बीच सीधा माप हैं। GPS और नक्शे की दूरियाँ क्षैतिज हैं। 3D में मॉडल की सीधी दूरी है। इकाई · '+length().label+'।')+'</p>'+
      '<button class="standard-button" id="gps-toggle">'+(state.view.gps ? tr('Hide original GPS','मूल GPS छिपाएँ') : tr('Show original GPS','मूल GPS दिखाएँ'))+'</button>'+
      '<table class="walk-table"><thead><tr><th>'+tr('Edge','भुजा')+'</th><th>'+tr('Field','माप')+'</th><th>GPS</th><th>'+tr('Plan','नक्शा')+'</th><th>3D</th></tr></thead><tbody>'+rows+'</tbody></table>'+
      '<p class="dialog-note">'+tr('M2 to M1 measures ','मूल GPS में M2 से M1 ')+meters(distance(raw[14],raw[15]))+
      tr(' between the original pins.',' है।')+'</p><h3>'+tr('Coordinates and shift','निर्देशांक और अंतर')+'</h3>'+
      '<table class="walk-table"><thead><tr><th>ID</th><th>GPS</th><th>'+tr('Plan','नक्शा')+'</th><th>Δ '+length().label+'</th></tr></thead><tbody>'+coords+'</tbody></table>');
    el('gps-toggle').onclick=()=>{
      closeDialog();setScene(false);browse();
      commit({...state,view:{...state.view,gps:!state.view.gps}});
      if (!state.view.gps) map.fitBounds(L.latLngBounds([...state.points,...raw]),{padding:[75,85],maxZoom:22});
      else fit();
    };
  }

  function editModel() {
    const state=getState();
    const m=state.terrain;
    const unitsFor=key=>/^(drop|z[0-9]+)$/.test(key)?vertical():/^(width|inset|garden|reading[0-9]+)$/.test(key)?length():null;
    const original=new Map();
    function display(key,value) {
      const unit=unitsFor(key);
      if (!unit) return value;
      const output=+unit.value(value,4);
      original.set(key,{output,value});
      return output;
    }
    function field(key,label,value,min,max,step) {
      const unit=unitsFor(key);
      if (!unit) return rawField(key,label,value,min,max,step);
      return rawField(key,label.replace(/ *\((m|मी\.)\)$/,'')+' ('+unit.label+')',display(key,value),
        +unit.value(min,4),+unit.value(max,4),step);
    }
    if (!hill) {notify(reason());return;}
    const levels=terraceLevels(m,[hill.left,hill.right],hill.anchor);
    const house=hill?.house;
    showDialog(tr('Slope and house','ढलान और घर'),`
    <form id="model-form">
      <p class="dialog-note">${tr('P1–P2 and P7–P8 are level at different heights. The default uses the measured P2–P7 drop. Changing the drop keeps the plan fixed. Compare pins checks the resulting 3D lengths.','P1–P2 और P7–P8 अलग ऊँचाइयों पर समतल हैं। मूल गिरावट P2–P7 के माप से ली है। गिरावट बदलने पर नक्शा स्थिर रहता है। 3D दूरियाँ माप से मिला सकते हैं।')}</p>
      <div class="field-grid">
        ${field('drop',tr('Total drop (m)','कुल गिरावट (मी.)'),m.drop,0,60)}
        ${field('terraces',tr('Terraces','सीढ़ीदार खेत'),m.terraces,2,16,1)}
        ${field('skew',tr('Diagonal offset (%)','तिरछापन (%)'),+(m.skew*100).toFixed(3),-24,24)}
        ${field('naliSqft',tr('ft² per nali','वर्ग फ़ुट प्रति नाली'),m.naliSqft,1,100000)}
      </div>
      <details>
        <summary>${tr('Slope distances','ढलान की दूरियाँ')}</summary>
        <p class="dialog-note">${tr('Editing these readings redistributes intermediate pins along that side. Endpoints stay fixed.','माप बदलने पर बीच के बिंदु उसी किनारे पर फिर से बँटेंगे। सिरे स्थिर रहेंगे।')}</p>
        <div class="field-grid">${m.readings.map((d,i)=>{
          const a=i<5?i+2:i+3;
          return field('reading'+i,'P'+a+'–P'+(a%14+1)+(i<5?' ↘':' ↗'),d,.01,100);
        }).join('')}</div>
      </details>
      <details id="custom-steps"><summary>${tr('Set individual terrace edges','हर मेड़ अलग से तय करें')}</summary>
        <p class="dialog-note">${tr('P2 and P1 give the positions down each side. Start and end mark how far across each step runs, from the P2 side (0%) to the P1 side (100%). M1 stays full width.','P2 और P1 से नीचे की ओर दोनों तरफ की जगह डालें। मेड़ की शुरुआत और अंत चौड़ाई पर हैं। P2 की तरफ 0% और P1 की तरफ 100% है। M1 की मेड़ पूरी चौड़ाई पर है।')}</p>
        <label class="toggle-row"><span>${tr('Use custom edges','अपनी मेड़ें लगाएँ')}</span><input type="checkbox" id="custom-walls" ${m.levels.length?'checked':''}></label>
        <div class="wall-grid" id="wall-inputs"></div>
      </details>
      <h3>${tr('House and side garden','घर और बगीचा')}</h3>
      <p class="dialog-note">${tr('M2 marks the start and M1 the end. The proposed footprint uses their downhill positions and is centred inside the plot. The garden runs along the P14 side.','M2 शुरुआत और M1 अंत है। ढलान पर इनकी स्थिति से घर की लंबाई ली है। प्रस्तावित घर भूखंड के बीच में और बगीचा P14 की ओर है।')}
      ${house?.startOutside ? tr('M2 is uphill of the draft, so the setback starts at the upper boundary.','M2 अनुमानित सीमा के ऊपर है, इसलिए खाली दूरी ऊपरी सीमा से गिनी गई है।') : ''}</p>
      <div class="field-grid">
        ${field('width',tr('House width (m)','घर की चौड़ाई (मी.)'),m.width,1,15)}
        ${field('inset',tr('Start setback (m)','शुरुआती खाली दूरी (मी.)'),m.inset,0,12)}
        ${field('garden',tr('Garden width (m)','बगीचे की चौड़ाई (मी.)'),m.garden,0,6)}
        ${field('trees',tr('Small trees','छोटे पेड़'),m.trees,0,12,1)}
      </div>
      <p id="layout-preview" class="dialog-note"></p>
      <p class="form-error" id="model-error" role="alert"></p>
      <div class="dialog-actions">
        <button class="text-button" type="button" id="model-reset">${tr('Use defaults','डिफ़ॉल्ट मान')}</button>
        <button type="submit" class="standard-button primary">${tr('Save layout','योजना सहेजें')}</button>
      </div>
    </form>`);
    const form=el('model-form');
    const read=k=>{
      const n=form.elements.namedItem(k).valueAsNumber;
      if (original.get(k)?.output===n) return original.get(k).value;
      return n*(unitsFor(k)?.factor??1);
    };
    const controls=el('wall-inputs');
    const custom=el('custom-walls');
    let edgeRows;
    function renderEdges(rows) {
      edgeRows=rows;
      controls.innerHTML=rows.map((w,i)=>
        '<div class="terrace-row"><b>'+(w.m1?'M1 · '+tr('Full width','पूरी चौड़ाई'):tr('Edge ','मेड़ ')+(i+1))+'</b><div>'+
        field('l'+i,'P2 %',+(w.left*100).toFixed(4),.1,99.9)+
        field('r'+i,'P1 %',+(w.right*100).toFixed(4),.1,99.9)+
        field('z'+i,tr('Drop (m)','गिरावट (मी.)'),+w.drop.toFixed(4),0,60)+
        field('u'+i,tr('Start %','शुरू %'),+((w.from??0)*100).toFixed(2),0,99)+
        field('v'+i,tr('End %','अंत %'),+((w.to??1)*100).toFixed(2),1,100)+'</div></div>').join('');
      controls.querySelectorAll('input').forEach(input=>{
        input.disabled=!custom.checked;
        input.readOnly=Boolean(rows[+input.name.slice(1)]?.m1 && !input.name.startsWith('z'));
      });
    }
    function readModel() {
      const model={};
      for (const key of ['drop','terraces','skew','width','inset','garden','trees','naliSqft']) model[key]=read(key);
      model.readings=readings.map((_,i)=>read('reading'+i));
      model.skew/=100;
      model.levels=[];
      if (custom.checked && Number.isInteger(model.terraces) && model.terraces>=2 && model.terraces<=16 && edgeRows.length===model.terraces-1) {
        for(let i=0;i<model.terraces-1;i++) model.levels.push({left:read('l'+i)/100,right:read('r'+i)/100,drop:read('z'+i),from:read('u'+i)/100,to:read('v'+i)/100,m1:Boolean(edgeRows[i].m1)});
      }
      return model;
    }
    function withReadings(terrain) {
      const points=state.points.slice();
      const side=(ids,values,previous,path)=>{
        if(values.every((v,i)=>v===previous[i])) return;
        const total=values.reduce((a,b)=>a+b,0);
        let sum=0;
        for(let i=1;i<ids.length-1;i++){
          sum+=values[i-1];
          const k=points.findIndex(p=>p.id==='P'+ids[i]);
          points[k]={...points[k],...hill.unproject(path.at(sum/total))};
        }
      };
      side([2,3,4,5,6,7],terrain.readings.slice(0,5),m.readings.slice(0,5),hill.left);
      side([1,14,13,12,11,10,9,8],terrain.readings.slice(5).reverse(),m.readings.slice(5).reverse(),hill.right);
      return {...state,points,terrain};
    }
    function preview() {
      const model=readModel();
      const layout=validTerrain(model) && hillGeometry(withReadings(model));
      const proposal=layout?.house;
      el('layout-preview').textContent=proposal?.width ?
        tr('Fitted house','नक्शे में घर')+' · '+meters(proposal.width)+' × '+meters(proposal.length)+' · '+
          areaText(proposal.width*proposal.length)+' · '+proposal.trees.length+' '+tr('trees','पेड़') : '';
      if (layout && layout.residual>.025) el('layout-preview').textContent+=tr(' · Largest tape difference ',' · माप से सबसे बड़ा अंतर ')+meters(layout.residual);
      return layout;
    }
    renderEdges(levels);
    el('custom-steps').open=custom.checked;
    form.oninput=event=>{
      const key=event.target.name;
      if (key==='terraces' || (!custom.checked && (['drop','skew'].includes(key) || key?.startsWith('reading')))) {
        if (key==='terraces') custom.checked=false;
        const next=readModel();
        if (validTerrain(next)) renderEdges(terraceLevels(next,[hill.left,hill.right],hill.anchor));
      }
      if (event.target===custom) controls.querySelectorAll('input').forEach(input=>input.disabled=!custom.checked);
      el('model-error').textContent='';
      preview();
    };
    el('model-reset').onclick=()=>{
      const defaults=survey.assumptions;
      for(const key of Object.keys(defaults)) {
        if (key!=='levels') form.elements.namedItem(key).value=key==='skew'?defaults[key]*100:display(key,defaults[key]);
      }
      custom.checked=false;
      readings.forEach((r,i)=>{form.elements.namedItem('reading'+i).value=display('reading'+i,r);});
      renderEdges(terraceLevels({...defaults,readings},[hill.left,hill.right],hill.anchor));
      preview();
    };
    form.onsubmit=event=>{
      event.preventDefault();
      const terrain=readModel();
      if (!validTerrain(terrain) || !preview()) {
        el('model-error').textContent=tr('Check the plot and keep percentages and drops in downhill order.','सीमा जाँचें। प्रतिशत और गिरावट नीचे जाते हुए बढ़ते क्रम में रखें।');
        return;
      }
      closeDialog();
      commit(withReadings(terrain));
    };
    preview();
  }

  function exportPlan(state) {
    const features=raw.map(p=>({type:'Feature',properties:{name:p.id,source:'original GPS'},geometry:{type:'Point',coordinates:[p.lng,p.lat]}}));
    features.push({type:'Feature',properties:{name:'Original field walk',level_widths_m:[survey.edges[0],survey.edges[6]],field_distances_m:survey.edges,measurement:'level at P1–P2 and P7–P8, slope chords otherwise',perimeter_order:raw.slice(0,14).map(p=>p.id),purchased_nali:survey.purchasedNali},
      geometry:{type:'LineString',coordinates:[...raw.slice(0,14),raw[0]].map(p=>[p.lng,p.lat])}});
    if (survey.control) features.push({type:'Feature',properties:{name:'GPS T1',source:'Original GPS',range_from_P2_m:survey.control.test1},geometry:{type:'Point',coordinates:[...survey.control.testPin].reverse()}});
    if (!hill) return features;
    features.push({type:'Feature',properties:{name:'Provisional elevations',datum:'P1 and P2 = 0 m',model_drop_m:state.terrain.drop,measured_P2_P7_m:survey.control?.slope,measured_drop_m:survey.control?.drop,measured_P2_T1_m:survey.control?.test1,model_chords_m:hill.chords,side_readings_m:state.terrain.readings},
      geometry:{type:'LineString',coordinates:[...hill.outline,hill.outline[0]].map(p=>{
        const q=hill.unproject(p);return [q.lng,q.lat,hill.height(p)];
      })}});
    const ll=p=>{const q=hill.unproject(p);return [q.lng,q.lat];};
    for (const ray of hill.lasers) {
      const pos=p=>[...ll(p),p.z];
      features.push({type:'Feature',properties:{name:'P2–'+ray.id,measured_range_m:ray.metres,datum:'P2 = 0 m',estimated_target:ray.id==='T1'},geometry:{type:'LineString',coordinates:[pos(ray.origin),pos(ray.end)]}});
      if(ray.id==='T1') features.push({type:'Feature',properties:{name:'T1',estimated:true},geometry:{type:'Point',coordinates:pos(ray.end)}});
    }
    for (const [name,points] of [['House',hill.house.footprint],['Garden',hill.house.garden]]) {
      if (points.length) features.push({type:'Feature',properties:{name,proposal:true},geometry:{type:'Polygon',coordinates:[[...points,points[0]].map(ll)]}});
    }
    for(const point of hill.house.trees) features.push({type:'Feature',properties:{name:'Tree',proposal:true},geometry:{type:'Point',coordinates:ll(point)}});
    for(const wall of hill.walls.slice(1,-1)) features.push({type:'Feature',properties:{name:wall.m1?'M1 · full width':'Terrace',provisional:true,assumed_drop_m:wall.drop,across_start:wall.from,across_end:wall.to},geometry:{type:'LineString',coordinates:[ll(wall.start),ll(wall.finish)]}});
    return features;
  }
  window.addEventListener('lands-language',()=>{
    if(getState().land==='ramgarh') { update(getState()); drawPlan(getState(),'browse'); }
  });
  return {update,drawPlan,orchard3d,closeScene:()=>setScene(false),exportPlan};
}
