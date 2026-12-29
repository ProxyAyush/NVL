import {currentLanguage} from './i18n.js';
import {hillSurvey, initialWorkspace, scanSource, sharedReference, systemEditor, upgradeWorkspace} from './seed.js';
import {sharedRequest as request} from './shared.js';
import {makeHillWorkspace,validTerrain,validPlanting,plantingHeight,plantingLabel,treeColor,treePosition} from './land.js';
import {setupHillside} from './hill-view.js';
import {areaValue, coord, distance, lengthValue as metricLength, linearUnit, lineLength, measurePolygon, units} from './geometry.js';

const $ = id => document.getElementById(id);
const icons = {
  brand:'<path d="m3 7 7-4 11 5-2 11-13 2zM10 3l2 10 9-5m-9 5-6 8m6-8 7 6"/>',
  plot:'<path d="m5 4 14 2-1 13L4 17z"/><path d="M4 4h2m12 2h2m-3 13h2M3 17h2"/>',
  area:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5m3 2L17 7m-4 0h4v4"/>',
  pin:'<path d="M19 10c0 5-7 10-7 10S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.2"/>',
  layers:'<path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  undo:'<path d="M8 6 3 11l5 5m-5-5h11a5 5 0 0 1 0 10"/>',
  redo:'<path d="m16 6 5 5-5 5m5-5H10a5 5 0 0 0 0 10"/>',
  download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  upload:'<path d="M12 15V3m-4 4 4-4 4 4M4 16v4h16v-4"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  minus:'<path d="M5 12h14"/>',
  focus:'<path d="M8 4H4v4m12-4h4v4m0 8v4h-4m-8 0H4v-4"/><circle cx="12" cy="12" r="3"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  cursor:'<path d="m5 3 14 9-7 1-3 7z"/>',
  select:'<path d="M5 4h14v16H5z"/><circle cx="5" cy="4" r="1.7" fill="white"/><circle cx="19" cy="4" r="1.7" fill="white"/><circle cx="19" cy="20" r="1.7" fill="white"/><circle cx="5" cy="20" r="1.7" fill="white"/>',
  ruler:'<path d="m3 15 12-12 6 6L9 21zm5-5 3 3m1-7 3 3m-7 5 2 2"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  edit:'<path d="m4 20 1-5L16 4l4 4L9 19zm10-14 4 4"/>',
  up:'<path d="m6 15 6-6 6 6"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>'
};
function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
}
document.querySelectorAll('[data-icon]').forEach(node => { node.innerHTML = icon(node.dataset.icon); });
$('area-unit').innerHTML = Object.entries(units).map(([key,[,label]]) => '<option value="'+key+'">'+label+'</option>').join('');
const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[character]);
const validLatLng = ({lat,lng}) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 85.05112878 && Math.abs(lng) <= 180;
const isColor = value => typeof value === 'string' && /^#[a-f\d]{6}$/i.test(value);
const safeSource = value => typeof value === 'string' && /^https:\/\/(maps\.app\.goo\.gl|www\.google\.com)\//.test(value);
const newId = () => crypto.randomUUID();
const setStatus = (message, error = false) => {
  $('save-state').classList.toggle('error',error);
  $('save-state').lastElementChild.textContent = message;
  $('edit-status').textContent = message;
  $('save-draft').hidden = !sync.pending || saving;
};
let toastTimer;
function notify(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3600);
}

function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(isHill() ? 'y-lands-ramgarh' : 'narayanpur-land-map',1);
    request.onupgradeneeded = () => request.result.createObjectStore('projects');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Browser storage is blocked.'));
  });
}
function readStore(db,key='workspace') {
  return new Promise((resolve, reject) => {
    const request = db.transaction('projects').objectStore('projects').get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function writeStore(db, data, sync) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('projects','readwrite');
    transaction.objectStore('projects').put(data,'workspace');
    transaction.objectStore('projects').put(sync,'workspace-sync');
    transaction.oncomplete = resolve;
    transaction.onabort = transaction.onerror = () => reject(transaction.error);
  });
}

let property = hillSurvey ? 'ramgarh' : 'narayanpur';
let openOrchard = new URLSearchParams(window.location.search).get('view')==='ramgarh-orchard';
let openDrops = new URLSearchParams(window.location.search).get('view')==='ramgarh-drops';
let openRelief = new URLSearchParams(window.location.search).get('view')==='ramgarh-3d';
try {
  openOrchard ||= window.sessionStorage.getItem('y-lands-next-view')==='ramgarh-orchard';
  openDrops ||= window.sessionStorage.getItem('y-lands-next-view')==='ramgarh-drops';
  openRelief ||= window.sessionStorage.getItem('y-lands-next-view')==='ramgarh-3d';
  window.sessionStorage.removeItem('y-lands-next-view');
} catch {}
try {
  if (!openOrchard && !openDrops && !openRelief && localStorage.getItem('y-lands-property') === 'narayanpur') property = 'narayanpur';
} catch {}
const isHill = () => property === 'ramgarh';
const sharedRequest = (path,data) => request(path,data,property);
const sharedData = ({points,plots,surveyRevision,bissaSqft,land,terrain}) => ({
  points,plots,surveyRevision,bissaSqft,...(land === 'ramgarh' ? {land,terrain} : {})
});
function startingWorkspace() {
  const defaults = initialWorkspace();
  if (!isHill()) return defaults;
  return {...defaults,...makeHillWorkspace(hillSurvey),unit:'m2',overlay:null,
    view:{gps:false,steps:true,lengths:true,house:true,garden:true}};
}
let seed = startingWorkspace();
const dataChanged = (a,b) => JSON.stringify(sharedData(a)) !== JSON.stringify(sharedData(b));
let state = seed;
let database;
let sync = {version:0,pending:null,queued:[],editor:'',previous:null};
let editors = [];
let history = [];
let historyHasMore = false;
let saving = false;
let hadLocalWorkspace = false;
let latestRequest = 0;
let changingLand = false;
$('property').value = property;
$('property').disabled = !hillSurvey;

function saveLocal() {
  if (!database) return Promise.resolve();
  return writeStore(database,state,sync).catch(()=>notify('Browser storage is unavailable. Use Data to back up any edits.'));
}
function takeRemote(data) {
  editors = data.editors;
  history = data.history;
  historyHasMore = Boolean(data.hasMore);
  if (sync.pending) {
    if (sync.pending.version === 0 && data.version === 1 && history[0]?.editor === systemEditor) {
      sync.pending.version = sync.version = data.version;
    }
    return;
  }
  if (data.workspace || sync.version > 0) {
    const shared = data.workspace ? upgradeWorkspace({...state,...data.workspace}) : {...state,...sharedData(seed)};
    if (!sync.previous && hadLocalWorkspace && sync.version === 0 && dataChanged(state,seed) && dataChanged(state,shared)) sync.previous = state;
    state = shared;
  }
  sync.version = data.version;
}
async function loadLand() {
  database = undefined;
  sync = {version:0,pending:null,queued:[],editor:'',previous:null};
  hadLocalWorkspace = false;
  editors = [];
  history = [];
  historyHasMore = false;
  try {
    database = await openStore();
    const [stored,storedSync] = await Promise.all([readStore(database),readStore(database,'workspace-sync')]);
    hadLocalWorkspace = Boolean(stored);
    if (stored) state = upgradeWorkspace(stored);
    if (storedSync) sync = {...sync,...storedSync};
    if (sync.editor) editors = [sync.editor];
    if (sync.pending && sync.pending.workspace.surveyRevision !== state.surveyRevision) {
      const migrateDraft = draft => ({...draft,id:crypto.randomUUID(),workspace:sharedData(upgradeWorkspace({...state,...draft.workspace}))});
      sync.pending = migrateDraft(sync.pending);
      sync.queued = sync.queued.map(migrateDraft);
    }
  } catch {
    notify('Browser storage is unavailable. Use Data to back up any edits.');
  }
  try {
    takeRemote(await sharedRequest());
    setStatus(sync.pending ? 'Local draft waiting to save' : 'Shared workspace ready');
  } catch {
    setStatus('Shared saving unavailable',true);
  }
  await saveLocal();
}
await loadLand();

function editorOptions() {
  return '<option value="">Choose your name</option>'+editors.map(name=>'<option data-no-translate value="'+escapeHtml(name)+'">'+escapeHtml(name)+'</option>').join('')
    +'<option value="__add_editor__">Add Name</option>';
}
function renderEditors() {
  $('editor-name').innerHTML = editorOptions();
  $('editor-name').value = sync.editor;
}
async function flushShared() {
  if (saving || !sync.pending) return;
  if (!sync.pending.editor && !sync.editor) { setStatus('Choose your name to save',true); return; }
  const draft = sync.pending;
  if (!draft.editor) draft.editor = sync.editor;
  saving = true;
  setStatus('Saving shared changes…');
  await saveLocal();
  try {
    const result = await sharedRequest('',draft);
    history = [result,...history.filter(entry=>entry.version!==result.version)].slice(0,50);
    sync.version = result.version;
    const next = sync.queued.shift();
    sync.pending = next ? {...next,version:result.version} : null;
    const time = new Intl.DateTimeFormat(currentLanguage() === 'hi' ? 'hi-IN' : 'en-IN',{timeStyle:'short',timeZone:'Asia/Kolkata'});
    const status = 'Saved by '+result.editor+' · '+time.format(new Date(result.saved_at))+' IST';
    setStatus(status);
    if (!sync.pending) notify(status);
  } catch (error) {
    const message = error.status === 409 ? 'Another editor saved first. Your draft is kept.'
      : error.status === 401 ? 'Unlock the map again to publish your draft.'
      : 'Shared save failed. Your draft is kept.';
    setStatus(message,true);
    notify(message);
    return;
  } finally {
    saving = false;
    await saveLocal();
    $('save-draft').hidden = !sync.pending;
  }
  if (sync.pending) void flushShared();
}
function save(previous) {
  if (dataChanged(previous,state)) {
    const edit = {id:crypto.randomUUID(),version:sync.version,editor:sync.editor,workspace:sharedData(state)};
    if (sync.pending) sync.queued.push(edit);
    else sync.pending = edit;
    if (!sync.pending.editor && !sync.editor) {
      setStatus('Draft saved on this device. Choose your name to publish.',true);
      void saveLocal();
      openPublishDraft();
      return;
    }
    void flushShared();
  }
  void saveLocal();
}
async function refreshShared(force = false) {
  if (changingLand || saving || (!force && (sync.pending || $('dialog').open))) return;
  const request = ++latestRequest;
  try {
    const data = await sharedRequest();
    if (request !== latestRequest || saving || (!force && (sync.pending || $('dialog').open))) return;
    if (force && sync.pending) {
      sync.previous = state;
      sync.pending = null;
      sync.queued = [];
    }
    const before = state;
    takeRemote(data);
    renderEditors();
    if (dataChanged(before,state)) {
      undo.length = 0;
      redo.length = 0;
      render();
    }
    setStatus('Shared workspace ready');
    await saveLocal();
  } catch { setStatus('Shared saving unavailable',true); }
}

const undo = [];
const redo = [];
function firstPlot() {
  return state.plots.find(plot => plot.id === (isHill() ? 'hill' : 'P'))?.id ?? state.plots[0]?.id ?? null;
}
let selectedPlot = firstPlot();
let selectedPoint = null;
let tab = 'plots';
let mode = 'browse';
let drawing = [];
let picked = [];
let finishedDistance = null;
let movingId = null;
let anchors = [];
let scanLandmarks = [];
let plotIndex = new Map();
let pointIndex = new Map();
const usage = new Map();
function commit(next) {
  if (changingLand) return;
  const previous = state;
  undo.push(state);
  if (undo.length > 40) undo.shift();
  redo.length = 0;
  state = next;
  save(previous);
  render();
}
function restore(source, destination) {
  if (!source.length) return;
  const previous = state;
  destination.push(state);
  state = source.pop();
  setMode('browse');
  save(previous);
  render();
}

const L = window.L;
const map = L.map('map',{zoomControl:false, maxZoom:23, zoomSnap:0.25, zoomDelta:0.75})
  .setView(state.points[0] ?? [0,0],17);
map.attributionControl.setPrefix(false);
L.control.scale({maxWidth:110, imperial:false}).addTo(map);
const esri = 'https://services.arcgisonline.com/ArcGIS/rest/services/';
const basemaps = {
  street:{name:'OpenStreetMap',url:'https://tile.openstreetmap.org/{z}/{x}/{y}.png',zoom:19,
    credits:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'},
  terrain:{name:'Physical terrain',url:esri+'World_Topo_Map/MapServer/tile/{z}/{y}/{x}',zoom:19,
    credits:'Tiles © Esri · Esri, HERE, Garmin, FAO, NOAA, USGS, OpenStreetMap contributors'},
  satellite:{name:'Satellite',url:esri+'World_Imagery/MapServer/tile/{z}/{y}/{x}',zoom:19,
    credits:'Imagery © Esri · Maxar, Earthstar Geographics, and the GIS User Community'}
};
const tileLayers = Object.fromEntries(Object.entries(basemaps).map(([id,spec]) => {
  const tiles = L.tileLayer(spec.url,{maxNativeZoom:spec.zoom,maxZoom:23,attribution:spec.credits});
  let tileErrors = 0;
  tiles.on('tileerror', () => {
    if (++tileErrors === 5) notify(spec.name+' tiles could not load. Survey tools are still available.');
  });
  tiles.on('tileload', () => { tileErrors = 0; });
  return [id,tiles];
}));

const scanPane = map.createPane('scan');
scanPane.style.zIndex = '330';
scanPane.style.pointerEvents = 'none';
const scan = document.createElement('img');
scan.alt = '';
scan.className = 'overlay-scan leaflet-zoom-hide';
scan.hidden = true;
scanPane.append(scan);
const plotLayer = L.layerGroup().addTo(map);
const pinLayer = L.layerGroup().addTo(map);
const drawingLayer = L.layerGroup().addTo(map);
const focusOutline = document.createElementNS('http://www.w3.org/2000/svg','svg');
focusOutline.setAttribute('class','focus-outline');
focusOutline.setAttribute('aria-hidden','true');
focusOutline.innerHTML = '<path class="focus-fill"/><path class="focus-halo"/><path class="focus-dash"/>';
$('map').append(focusOutline);
const markerById = new Map();
const getVertices = plot => plot.vertices.map(id => pointIndex.get(id)).filter(Boolean);
const treeCaption = point => plantingLabel(point,currentLanguage()==='hi')+' · '+plantingHeight(point,currentLanguage()==='hi');
const locationQuality = point => treePosition(point,currentLanguage()==='hi');
const pointLabel = point => (point.plantedOn && point.kind==='estimate'?'≈ ':'')+point.name;
const pinColor = point => point.plantedOn ? treeColor(point) : isHill() && ['M1','M2'].includes(point.id) ? '#b24524' : point.kind === 'estimate' ? '#8b5a15' : state.plots.find(plot => plot.name === point.group)?.color
  ?? usage.get(point.id)?.[0]?.color ?? '#596861';
const plotMeasurement = plot => measurePolygon(getVertices(plot));
const lengthValue = n => isHill() ? linearUnit(state).format(n,1) : metricLength(n);
const formatArea = (area, unit = state.unit) => areaValue(area,unit,state.bissaSqft,state.terrain?.naliSqft);
const pickedPoints = () => picked.map(id => pointIndex.get(id)).filter(Boolean);

function areaDetails(result) {
  const rows = Object.keys(units).filter(unit=>isHill() ? unit!=='bissa' && unit!=='bigha' : unit!=='nali').map(unit => {
    const [value,label] = formatArea(result.area,unit);
    return '<div><dt>'+label+'</dt><dd>'+value+'</dd></div>';
  });
  if (result.perimeter !== undefined) rows.push('<div><dt>Perimeter</dt><dd>'+lengthValue(result.perimeter)+'</dd></div>');
  return '<dl class="area-details" aria-label="Area in all units">'+rows.join('')+'</dl>';
}

function fit(points, maxZoom = 20, animate = false) {
  if (!points.length) return;
  if (points.length === 1) {
    map.setView(points[0],Math.max(map.getZoom(),20));
    return;
  }
  const bounds = L.latLngBounds(points);
  const options = {paddingTopLeft:[isHill()?46:28,isHill()?88:69],paddingBottomRight:[isHill()?84:65,isHill()?78:59],maxZoom};
  if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) map.flyToBounds(bounds,{...options,duration:.52});
  else map.fitBounds(bounds,options);
}
function fitAll() {
  hill.closeScene();
  selectedPoint = selectedPlot = null;
  render();
  fit(state.points,isHill() ? 22.5 : 18.5);
}
function showOrchard(point) {
  const trees=state.points.filter(p=>p.plantedOn);
  if (!isHill() || !trees.length) return;
  hill.closeScene();
  setMode('browse');
  map.closePopup();
  state={...state,layers:{...state.layers,points:true,labels:true}};
  selectedPoint=null;
  selectedPlot='hill';
  render();
  fit([...trees,...state.points.filter(p=>['P7','P8'].includes(p.id))],23);
  if (point) choosePoint(point,false);
}
function choosePlot(plot) {
  hill.closeScene();
  selectedPlot = plot.id;
  selectedPoint = null;
  render();
  fit(getVertices(plot),isHill() ? 22.5 : 21,true);
}
function choosePoint(point, center = true) {
  hill.closeScene();
  selectedPoint = point.id;
  selectedPlot = null;
  render();
  if (center) fit([point]);
  showPointPopup(point);
}
function switchTab(next, toggle = false) {
  tab = toggle && tab === next && matchMedia('(max-width:690px)').matches ? null : next;
  document.querySelector('.workspace').classList.toggle('panel-collapsed',!tab);
  document.querySelectorAll('[data-tab]').forEach(button => {
    button.classList.toggle('active',button.dataset.tab === tab);
    button.setAttribute('aria-expanded',String(button.dataset.tab === tab));
    $('panel-' + button.dataset.tab).hidden = button.dataset.tab !== tab;
  });
}
new ResizeObserver(() => map.invalidateSize({pan:false,debounceMoveend:true})).observe($('map'));
document.querySelector('.tabs').addEventListener('click', event => {
  const button = event.target.closest('[data-tab]');
  if (button) switchTab(button.dataset.tab,true);
});

function drawScan() {
  const overlay = state.overlay;
  const preview = $('sheet-inset');
  const unaligned = Boolean(overlay?.visible && overlay.anchors.length !== 3 && mode !== 'align');
  preview.hidden = !unaligned;
  if (unaligned) {
    const previewImage = preview.querySelector('img');
    const source = scanSource(overlay.data);
    if (previewImage.getAttribute('src') !== source) previewImage.src = source;
  }
  if (!overlay?.visible || overlay.anchors.length !== 3) {
    scan.hidden = true;
    return;
  }
  const source = scanSource(overlay.data);
  if (scan.getAttribute('src') !== source) {
    scan.hidden = true;
    scan.src = source;
    return;
  }
  if (!scan.naturalWidth) return;
  const [a,b,c] = overlay.anchors.map(anchor => map.latLngToLayerPoint(anchor));
  const w = scan.naturalWidth;
  const h = scan.naturalHeight;
  const [first,second,third] = overlay.landmarks ?? [{x:0,y:0},{x:1,y:0},{x:0,y:1}];
  const ux = second.x-first.x;
  const uy = second.y-first.y;
  const vx = third.x-first.x;
  const vy = third.y-first.y;
  const determinant = ux * vy - uy * vx;
  const east = b.subtract(a);
  const south = c.subtract(a);
  const horizontal = east.multiplyBy(vy).subtract(south.multiplyBy(uy)).divideBy(determinant);
  const vertical = south.multiplyBy(ux).subtract(east.multiplyBy(vx)).divideBy(determinant);
  const origin = a.subtract(horizontal.multiplyBy(first.x)).subtract(vertical.multiplyBy(first.y));
  scan.style.opacity = Number($('overlay-opacity').value) / 100;
  scan.style.transform = `matrix(${horizontal.x/w},${horizontal.y/w},${vertical.x/h},${vertical.y/h},${origin.x},${origin.y})`;
  scan.hidden = false;
}
scan.addEventListener('load',drawScan);
map.on('move zoom resize',drawScan);
function drawFocusedBoundary() {
  const plot = mode === 'browse' ? plotIndex.get(selectedPlot) : undefined;
  const points = plot ? getVertices(plot) : [];
  if (points.length < 2 || !state.layers.plots || !plot.visible) {
    focusOutline.classList.remove('active');
    return;
  }
  const path = points.map(point => map.latLngToContainerPoint(point))
    .map(({x,y},index) => (index ? 'L' : 'M') + x + ' ' + y).join(' ');
  const closed = points.length >= 3;
  const shape = path + (closed ? ' Z' : '');
  focusOutline.classList.add('active');
  focusOutline.classList.toggle('shaded',closed && state.layers.shade && Boolean(plotMeasurement(plot).area));
  focusOutline.style.setProperty('--boundary-color',plot.color);
  focusOutline.querySelectorAll('path').forEach(element=>element.setAttribute('d',shape));
}
map.on('move zoom resize',drawFocusedBoundary);
function updateCoordinates(point) {
  $('map-coords').textContent = coord(point.lat) + '°, ' + coord(point.lng) + '°';
}
map.on('mousemove', event => updateCoordinates(event.latlng));
map.on('moveend', () => updateCoordinates(map.getCenter()));

function renderMap() {
  if (changingLand) return;
  const activeBasemap = state.layers.base ? state.basemap : 'none';
  for (const [id,layer] of Object.entries(tileLayers)) {
    if (id === activeBasemap && !map.hasLayer(layer)) layer.addTo(map);
    if (id !== activeBasemap && map.hasLayer(layer)) layer.remove();
  }
  $('map').classList.toggle('satellite-map',activeBasemap === 'satellite');
  plotLayer.clearLayers();
  pinLayer.clearLayers();
  markerById.clear();
  const currentPlot = plotIndex.get(selectedPlot);
  const currentPoint = pointIndex.get(selectedPoint);
  $('map-title').textContent = (isHill() && currentPlot?.id==='hill' ? 'Ramgarh · Plan estimate' : currentPlot?.name) ?? (currentPoint ? pointLabel(currentPoint) : 'Survey overview');
  const result = currentPlot ? plotMeasurement(currentPlot) : null;
  $('map-subtitle').textContent = currentPoint?.plantedOn ? treeCaption(currentPoint) : currentPoint ? coord(currentPoint.lat) + ', ' + coord(currentPoint.lng)
    : result?.area ? formatArea(result.area).join(' ') + ' · ' + lengthValue(result.perimeter) + ' perimeter'
    : result?.error ?? (basemaps[activeBasemap]?.name ?? 'No basemap')+' · WGS 84';
  if (state.layers.plots) state.plots.filter(plot => plot.visible).forEach(plot => {
    const points = getVertices(plot);
    const result = measurePolygon(points);
    const selected = plot.id === selectedPlot;
    if (points.length < 2) return;
    const options = {color:plot.color,weight:selected ? 2 : 2.6,fillOpacity:selected || !state.layers.shade ? 0 : .16,dashArray:result.error ? '6 5' : undefined};
    const layer = (points.length >= 3 ? L.polygon(points,options) : L.polyline(points,options)).addTo(plotLayer);
    layer.on('click',event => {
      if (mode !== 'browse') return;
      L.DomEvent.stopPropagation(event.originalEvent);
      choosePlot(plot);
    });
    layer.bindTooltip(escapeHtml(plot.name),{direction:'center',sticky:true});
  });
  hill.drawPlan(state,mode,selectedPlot);
  const labels = [];
  if (state.layers.points) state.points.filter(point => (state.layers.between || point.kind !== 'between')
    && (!usage.has(point.id) || usage.get(point.id).some(plot => plot.visible)))
    .sort((a,b) => Number(b.id === selectedPoint) - Number(a.id === selectedPoint)
      || Number(a.kind === 'between') - Number(b.kind === 'between'))
    .forEach(point => {
    const color = pinColor(point);
    const number = picked.indexOf(point.id) + 1;
    const isSelected = point.id === selectedPoint || number > 0;
    const className = 'workspace-pin ' + point.kind + (point.plantedOn ? ' orchard-pin' : '') + (isHill() && ['M1','M2'].includes(point.id) ? ' house-pin' : '') + (isSelected ? ' selected' : '');
    const marker = L.marker(point,{
      icon:L.divIcon({className,html:number ? '<i class="pin-number">'+number+'</i>' : '<i class="pin-dot" style="--pin:'+color+'"></i>',iconSize:[24,24],iconAnchor:[12,12]}),
      title:point.plantedOn ? [point.name,treeCaption(point),locationQuality(point)].join(' · ') : point.name,
      alt:pointLabel(point), zIndexOffset:isSelected ? 1000 : point.plantedOn ? 500 : 0
    }).addTo(pinLayer);
    markerById.set(point.id,marker);
    if (state.layers.labels) {
      const {x,y} = map.latLngToContainerPoint(point);
      const width = pointLabel(point).length * 6.8 + 12;
      const directions = [
        {direction:'right',offset:[7,0],rect:[x+7,y-9,x+7+width,y+9]},
        {direction:'left',offset:[-7,0],rect:[x-7-width,y-9,x-7,y+9]},
        {direction:'top',offset:[0,-8],rect:[x-width/2,y-27,x+width/2,y-8]},
        {direction:'bottom',offset:[0,8],rect:[x-width/2,y+8,x+width/2,y+27]}
      ];
      const place = directions.find(({rect:[x1,y1,x2,y2]}) => !labels.some(([a,b,c,d]) => x1 < c && x2 > a && y1 < d && y2 > b));
      const label = document.createElement('span');
      label.textContent = pointLabel(point);
      const labelStyle=point.plantedOn ? 'point-label tree-label'+(point.kind==='estimate'?' tree-estimate':'') : 'point-label';
      if (place) {
        labels.push(place.rect);
        marker.bindTooltip(label,{permanent:true,direction:place.direction,offset:place.offset,className:labelStyle});
      } else marker.bindTooltip(label,{direction:'top',className:labelStyle});
    }
    marker.on('click', () => {
      if (mode === 'browse') choosePoint(point,false);
      else if (mode === 'select') togglePicked(point.id);
      else handleCoordinate(point,point.id);
    });
  });
  drawScan();
  drawFocusedBoundary();
}
map.on('zoomend',renderMap);

function showPointPopup(point) {
  const panel = document.createElement('div');
  const planting=point.plantedOn ? '<div class="tree-detail">'+escapeHtml(treeCaption(point))+'<br>'+escapeHtml(locationQuality(point))+'</div>' : '';
  panel.innerHTML = '<strong>'+escapeHtml(pointLabel(point))+'</strong>'+planting+'<p class="point-coordinates">'+(point.plantedOn && point.kind==='estimate'?'≈ ':'')+coord(point.lat)+', '+coord(point.lng)+'</p><div class="button-row"><button class="text-button">Edit point</button><button class="text-button">Copy coordinates</button></div>';
  panel.querySelectorAll('button')[0].addEventListener('click',() => openPoint(point));
  panel.querySelectorAll('button')[1].addEventListener('click',async () => {
    try {
      await navigator.clipboard.writeText(coord(point.lat)+', '+coord(point.lng));
      notify('Coordinates copied');
    } catch { notify('Select the coordinates to copy them.'); }
  });
  L.popup({offset:[0,-6],autoPanPadding:[35,60]}).setLatLng(point).setContent(panel).openOn(map);
}

function renderPlotList() {
  $('plot-summary').textContent = state.plots.length + ' plots · ' + state.points.length + ' points';
  const data = state.plots.map(plot => [plot,plotMeasurement(plot)]);
  const total = data.reduce((value,[,result]) => value + (result.area ?? 0),0);
  const calculated = data.filter(([,result]) => result.area).length;
  const current = data.find(([plot]) => plot.id === selectedPlot);
  const result = current ? current[1] : {area:calculated ? total : undefined};
  $('measure-title').textContent = current ? 'Plot '+current[0].name : 'Total draft area';
  const [value,label] = result.area ? formatArea(result.area) : ['',''];
  $('total-area').innerHTML = result.area ? value + '<small>'+label+'</small>' : '–';
  $('total-caption').textContent = current ? result.error ?? getVertices(current[0]).map(point=>point.name).join(' · ')
    : calculated === state.plots.length ? 'Sum of ' + calculated + ' plot areas' : calculated + ' of ' + state.plots.length + ' plots measured';
  $('plot-area-details').innerHTML = result.area ? areaDetails(result) : '';
  $('plot-list').innerHTML = data.map(([plot,result]) => {
    const subtitle = result.area ? formatArea(result.area).join(' ')+' · '+lengthValue(result.perimeter) : 'Check boundary';
    return '<div class="plot-row'+(plot.id===selectedPlot?' selected':'')+(plot.visible?'':' is-hidden')+'"><button class="record-button" data-focus-plot="'+escapeHtml(plot.id)+'"><span class="swatch" style="--swatch:'+plot.color+'">'+escapeHtml(plot.name.slice(0,3))+'</span><span><span class="record-title">'+escapeHtml(plot.name)+'</span><span class="record-meta">'+subtitle+'</span></span></button><button class="record-icon" data-edit-plot="'+escapeHtml(plot.id)+'" title="Edit '+escapeHtml(plot.name)+'" aria-label="Edit '+escapeHtml(plot.name)+'">'+icon('edit')+'</button></div>';
  }).join('') || '<p class="empty">Draw an area to add your first plot.</p>';
}
function renderPointList() {
  const search = $('point-search').value.trim().toLowerCase();
  const group = $('point-filter').value;
  const groups = [...new Set(state.points.map(point=>point.group).filter(Boolean))];
  $('point-filter').innerHTML = '<option value="">All plots</option>'+groups.map(value=>'<option>'+escapeHtml(value)+'</option>').join('');
  $('point-filter').value = groups.includes(group) ? group : '';
  $('point-summary').textContent = state.points.length + ' points · ' + state.points.filter(point=>point.kind==='between').length + ' between points';
  $('point-list').innerHTML = state.points.filter(point=>(!$('point-filter').value || point.group === group)
    && (!search || (point.name+' '+coord(point.lat)+' '+coord(point.lng)+' '+(point.plantedOn ? treeCaption(point)+' '+point.plantedOn : '')).toLowerCase().includes(search))).map(point => {
    const position = picked.indexOf(point.id) + 1;
    const selection = mode === 'select' ? ' aria-pressed="'+Boolean(position)+'"' : '';
    return '<div class="point-row'+(point.id===selectedPoint || position?' selected':'')+'"><button class="record-button" data-focus-point="'+escapeHtml(point.id)+'"'+selection+'><span class="swatch" style="--swatch:'+pinColor(point)+'">'+(position || (mode==='select'?'＋':point.kind==='between'?'◇':icon('pin')))+'</span><span><span class="record-title">'+escapeHtml(pointLabel(point))+'</span><span class="record-meta">'+(point.plantedOn ? escapeHtml(plantingLabel(point,currentLanguage()==='hi')) : coord(point.lat)+', '+coord(point.lng))+'</span></span></button><button class="record-icon" data-edit-point="'+escapeHtml(point.id)+'" title="Edit '+escapeHtml(point.name)+'" aria-label="Edit '+escapeHtml(point.name)+'">'+icon('edit')+'</button></div>';
  }).join('') || '<p class="empty">No matching points.</p>';
}
function render() {
  plotIndex = new Map(state.plots.map(plot => [plot.id,plot]));
  pointIndex = new Map(state.points.map(point => [point.id,point]));
  usage.clear();
  for (const plot of state.plots) for (const id of plot.vertices) {
    if (!usage.has(id)) usage.set(id,[]);
    usage.get(id).push(plot);
  }
  $('undo').disabled = !undo.length;
  $('redo').disabled = !redo.length;
  $('area-unit').value = state.unit;
  hill.update(state,selectedPlot);
  $('bissa-factor').value = state.bissaSqft;
  $('basemap').value = state.layers.base ? state.basemap : 'none';
  document.querySelectorAll('[data-layer]').forEach(input => { input.checked = state.layers[input.dataset.layer]; });
  $('overlay-settings').hidden = !state.overlay;
  $('use-reference').hidden = isHill() || state.overlay?.data === sharedReference().data;
  $('overlay-status').textContent = !state.overlay ? 'Upload a PNG, JPEG, or WebP scan or use the supplied sheet.'
    : state.overlay.anchors.length ? 'Scan aligned from three landmarks.'
    : 'Turn on the layer to preview the sheet. Match three landmarks to place it over the map.';
  $('show-overlay').checked = Boolean(state.overlay?.visible);
  if (state.overlay) {
    $('overlay-opacity').value = state.overlay.opacity;
    $('upload-overlay').lastElementChild.textContent = 'Replace scan';
  } else $('upload-overlay').lastElementChild.textContent = 'Upload scan';
  renderPlotList();
  renderPointList();
  renderMap();
  renderDrawing();
}

let closeCallback;
function showDialog(title, body, onClose) {
  if ($('dialog').open) {
    closeCallback = null;
    $('dialog').close();
  }
  $('dialog-title').textContent = title;
  $('dialog-body').innerHTML = body;
  closeCallback = onClose;
  $('dialog').showModal();
}
function closeDialog(runCallback = true) {
  const callback = closeCallback;
  closeCallback = null;
  $('dialog').close();
  if (runCallback) callback?.();
}
$('dialog-close').addEventListener('click',() => closeDialog());
$('dialog').addEventListener('cancel',event => { event.preventDefault(); closeDialog(); });
function setEditor(name) {
  sync.editor = name;
  renderEditors();
  void saveLocal();
  if (sync.pending) void flushShared();
}
$('editor-name').onchange = () => {
  const choice = $('editor-name').value;
  if (choice !== '__add_editor__') { setEditor(choice); return; }
  renderEditors();
  showDialog('Add editor name','<form id="editor-form"><label class="field">Name<input id="new-editor-name" maxlength="80" required></label><p id="editor-error" class="form-error" hidden></p><div class="dialog-actions"><button class="standard-button primary">Save name</button></div></form>');
  $('editor-form').onsubmit = async event => {
    event.preventDefault();
    const name = $('new-editor-name').value.trim();
    const error = $('editor-error');
    if (!name) return;
    try {
      const result = await sharedRequest('/editors',{name});
      if (!editors.includes(result.name)) editors = [...editors,result.name];
      if ($('editor-form')) closeDialog();
      setEditor(result.name);
    } catch (failure) {
      if (!error.isConnected) return;
      error.textContent = failure.message;
      error.hidden = false;
    }
  };
};
function openPublishDraft() {
  if (!sync.pending) return;
  if (sync.pending.editor || sync.editor) { void flushShared(); return; }
  showDialog('Publish draft','<form id="publish-draft-form"><p class="dialog-note">Your edit is a draft on this device. Choose your name to save it to the shared map and add it to History.</p><label class="field">Editor name<select id="draft-editor" required>'+editorOptions()+'</select></label><label class="field" id="draft-new-field" hidden>Name<input id="draft-new-name" maxlength="80"></label><p class="form-error" id="draft-error" hidden></p><div class="dialog-actions"><button type="button" class="standard-button" id="keep-draft">Keep as draft</button><button class="standard-button primary">Publish draft</button></div></form>');
  $('keep-draft').onclick = () => closeDialog();
  $('draft-editor').onchange = () => {
    const adding = $('draft-editor').value === '__add_editor__';
    $('draft-new-field').hidden = !adding;
    $('draft-new-name').required = adding;
  };
  $('publish-draft-form').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const error = $('draft-error');
    let name = $('draft-editor').value;
    if (!name) return;
    if (name === '__add_editor__') {
      try {
        const result = await sharedRequest('/editors',{name:$('draft-new-name').value.trim()});
        name = result.name;
        if (!editors.includes(name)) editors = [...editors,name];
      } catch (failure) {
        if (form.isConnected) { error.textContent = failure.message; error.hidden = false; }
        return;
      }
    }
    if (form.isConnected) closeDialog();
    setEditor(name);
  };
}
$('save-draft').onclick = openPublishDraft;
function describeChange(change) {
  const labels = currentLanguage() === 'hi'
    ? {terrain:'ढलान और योजना',plots:'भूखंड',points:'बिंदु',units:'स्थानीय रूपांतरण',added:'जोड़ा',updated:'बदला',removed:'हटाया'}
    : {terrain:'Terrain and layout',plots:'Plot',points:'Point',units:'Local conversion',added:'added',updated:'updated',removed:'removed'};
  return [labels[change.field],change.name,labels[change.change]].filter(Boolean).join(' ');
}
$('history-button').onclick = async () => {
  await refreshShared();
  const locale = currentLanguage() === 'hi' ? 'hi-IN' : 'en-IN';
  const date = new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'medium',timeZone:'Asia/Kolkata'});
  const formatRows = entries => entries.map(entry => {
    const changes = entry.changes.map(change=>'<li>'+escapeHtml(describeChange(change))+'</li>').join('');
    return '<li class="history-entry"><header><strong data-no-translate>'+escapeHtml(entry.editor)+'</strong><time datetime="'+escapeHtml(entry.saved_at)+'" data-no-translate>'+escapeHtml(date.format(new Date(entry.saved_at)))+' IST</time></header>'
      +(changes ? '<ul>'+changes+'</ul>' : '<p>Shared workspace saved</p>')+'</li>';
  }).join('');
  showDialog('Edit history',(sync.pending ? '<p class="dialog-note">Drafts appear in History after publication.</p>' : '')
    +(history.length ? '<ol id="history-entries" class="history-list">'+formatRows(history)+'</ol>' : '<p class="dialog-note">No shared changes yet.</p>')
    +(historyHasMore ? '<button class="standard-button" id="older-history">Show older changes</button>' : ''));
  const older = $('older-history');
  if (!older) return;
  let before = history.at(-1).version;
  older.onclick = async () => {
    older.disabled = true;
    try {
      const result = await sharedRequest('/history?before='+before);
      if (!older.isConnected) return;
      $('history-entries').insertAdjacentHTML('beforeend',formatRows(result.history));
      if (result.history.length) before = result.history.at(-1).version;
      older.hidden = !result.hasMore;
    } catch { notify('Could not load older changes.'); }
    finally { older.disabled = false; }
  };
};
function confirmDelete(title, description, onDelete, action = 'Delete') {
  showDialog(title,'<p class="dialog-note">'+escapeHtml(description)+'</p><div class="dialog-actions"><button class="standard-button" id="cancel-delete">Cancel</button><button class="standard-button danger" id="confirm-delete">'+action+'</button></div>');
  $('cancel-delete').onclick = () => closeDialog();
  $('confirm-delete').onclick = () => { closeDialog(); onDelete(); };
}
function openPoint(point, supplied = false) {
  map.closePopup();
  const existing = pointIndex.has(point.id);
  showDialog(existing ? 'Edit '+point.name : 'Add survey point',`
    <form id="point-form">
      <label class="field">Point name<input id="point-name" maxlength="50" required value="${escapeHtml(point.name)}"></label>
      <div class="field-grid">
        <label class="field">Latitude<input id="latitude" type="number" inputmode="decimal" min="-85.051128" max="85.051128" step="any" required value="${coord(point.lat)}"></label>
        <label class="field">Longitude<input id="longitude" type="number" inputmode="decimal" min="-180" max="180" step="any" required value="${coord(point.lng)}"></label>
      </div>
      <div class="field-grid">
        <label class="field">Plot label<input id="point-group" maxlength="50" value="${escapeHtml(point.group)}" list="plot-names"></label>
        <datalist id="plot-names">${state.plots.map(plot=>'<option value="'+escapeHtml(plot.name)+'"></option>').join('')}</datalist>
        <label class="field">Point type<select id="point-kind"><option value="main">Main</option><option value="between">Between</option><option value="estimate">Estimate</option></select></label>
      </div>
      ${point.plantedOn ? '<label class="field">'+(currentLanguage()==='hi'?'रोपण की तारीख':'Planting date')+'<input type="date" id="planted-on" min="0001-01-01" max="9999-12-31" required value="'+escapeHtml(point.plantedOn)+'"></label><label class="field">'+(currentLanguage()==='hi'?'रोपण पर ऊँचाई (फ़ुट)':'Height at planting (ft)')+'<input type="number" step="any" min="0.01" max="330" required id="plant-height" value="'+point.heightFt+'"></label>' : ''}
      ${safeSource(point.source) ? '<a target="_blank" rel="noopener" href="'+escapeHtml(point.source)+'">Open original Google Maps pin</a>' : ''}
      <p class="form-error" id="point-error" hidden></p>
      <div class="dialog-actions">
        ${existing ? '<button type="button" class="text-button danger" id="delete-point">Delete</button><button type="button" class="standard-button" id="move-point">Move on map</button>' : ''}
        <button class="standard-button primary" type="submit">Save point</button>
      </div>
    </form>`, () => { if (mode === 'add' || mode === 'move') setMode('browse'); });
  $('point-kind').value = point.kind;
  $('point-form').onsubmit = event => {
    event.preventDefault();
    const name = $('point-name').value.trim();
    if (!name) {
      $('point-error').textContent = 'Enter a point name.';
      $('point-error').hidden = false;
      return;
    }
    const latInput = $('latitude').value;
    const lngInput = $('longitude').value;
    const lat = latInput === coord(point.lat) ? point.lat : Number(latInput);
    const lng = lngInput === coord(point.lng) ? point.lng : Number(lngInput);
    if (!validLatLng({lat,lng})) {
      $('point-error').textContent = 'Enter valid latitude and longitude.';
      $('point-error').hidden = false;
      return;
    }
    const updated = {...point, name, lat, lng, group:$('point-group').value.trim(),kind:$('point-kind').value};
    if (point.plantedOn) {
      updated.plantedOn=$('planted-on').value;
      updated.heightFt=Number($('plant-height').value);
    }
    selectedPoint = updated.id;
    selectedPlot = null;
    closeDialog();
    commit({...state,layers:{...state.layers,points:true},points:existing ? state.points.map(item => item.id === point.id ? updated : item) : [...state.points,updated]});
    if (!supplied) map.panTo(updated);
    switchTab('points');
  };
  if (!existing) return;
  $('move-point').onclick = () => {
    closeDialog(false);
    setMode('move');
    movingId = point.id;
  };
  $('delete-point').onclick = () => {
    closeDialog();
    const inPlots = usage.get(point.id)?.length ?? 0;
    confirmDelete('Delete '+point.name, inPlots ? 'This point will also be removed from '+inPlots+' plot boundaries. Undo can restore it.' : 'Undo can restore this point.', () => {
      selectedPoint = null;
      commit({...state,points:state.points.filter(p=>p.id!==point.id),
        plots:state.plots.map(plot=>({...plot,vertices:plot.vertices.filter(id=>id!==point.id)}))});
    });
  };
}

function openPlot(plot, newPoints = []) {
  map.closePopup();
  const existing = plotIndex.has(plot.id);
  const vertices = [...plot.vertices];
  const available = [...state.points,...newPoints];
  const index = new Map(available.map(point=>[point.id,point]));
  showDialog(existing ? 'Edit '+plot.name : 'Save new plot', `
    <form id="plot-form">
      <div class="field-grid">
        <label class="field">Plot name<input id="plot-name" required maxlength="50" value="${escapeHtml(plot.name)}"></label>
        <label class="field">Boundary colour<input id="plot-color" type="color" value="${plot.color}"></label>
      </div>
      <label class="toggle-row"><span>Show on map</span><input type="checkbox" id="plot-visible" ${plot.visible?'checked':''}></label>
      <p class="dialog-note" id="vertex-measure"></p>
      <ol class="vertex-list" aria-label="Boundary points in order" id="vertices"></ol>
      <div class="add-vertex"><label class="field">Add a boundary point<select id="vertex-picker"></select></label><button type="button" class="standard-button" id="add-vertex">Add point</button></div>
      <p class="form-error" id="plot-error" hidden></p>
      <div class="dialog-actions">${existing?'<button type="button" class="text-button danger" id="delete-plot">Delete</button>':''}<button type="submit" class="standard-button primary">Save plot</button></div>
    </form>`);
  function refresh() {
    const result = measurePolygon(vertices.map(id=>index.get(id)));
    $('vertex-measure').textContent = result.area
      ? formatArea(result.area).join(' ')+' · '+lengthValue(result.perimeter)+' perimeter · '+vertices.length+' boundary points'
      : result.error;
    $('vertices').innerHTML = vertices.map((id,i)=>{
      const point = index.get(id);
      return '<li><span>'+String(i+1)+'. '+escapeHtml(point.name)+(point.kind==='between'?' ◇':'')+
        '</span><span><button type="button" data-vertex="up" data-index="'+i+'" aria-label="Move '+escapeHtml(point.name)+' earlier" '+(!i?'disabled':'')+'>'+icon('up')+
        '</button><button type="button" data-vertex="down" data-index="'+i+'" aria-label="Move '+escapeHtml(point.name)+' later" '+(i===vertices.length-1?'disabled':'')+'>'+icon('down')+
        '</button><button type="button" data-vertex="remove" data-index="'+i+'" aria-label="Remove '+escapeHtml(point.name)+'">'+icon('close')+'</button></span></li>';
    }).join('');
    const options = available.filter(point => !vertices.includes(point.id));
    $('vertex-picker').innerHTML = options.map(point=>'<option value="'+escapeHtml(point.id)+'">'+escapeHtml(point.name)+'</option>').join('');
    $('vertex-picker').disabled = $('add-vertex').disabled = !options.length;
  }
  $('vertices').onclick = event => {
    const button = event.target.closest('[data-vertex]');
    if (!button) return;
    const from = Number(button.dataset.index);
    if (button.dataset.vertex === 'remove') vertices.splice(from,1);
    else {
      const to = from + (button.dataset.vertex === 'up' ? -1 : 1);
      [vertices[from],vertices[to]] = [vertices[to],vertices[from]];
    }
    refresh();
  };
  $('add-vertex').onclick = () => {
    if ($('vertex-picker').value) vertices.push($('vertex-picker').value);
    refresh();
  };
  $('plot-form').onsubmit = event => {
    event.preventDefault();
    const name = $('plot-name').value.trim();
    if (!name) {
      $('plot-error').hidden = false;
      $('plot-error').textContent = 'Enter a plot name.';
      return;
    }
    const updated = {...plot,name,color:$('plot-color').value,visible:$('plot-visible').checked,vertices};
    const points = [...state.points,...newPoints.filter(point => vertices.includes(point.id)).map(point=>({...point,group:name}))];
    selectedPlot = updated.id;
    selectedPoint = null;
    closeDialog();
    setMode('browse');
    commit({...state,points,plots:existing?state.plots.map(item=>item.id===plot.id?updated:item):[...state.plots,updated]});
    switchTab('plots');
  };
  if (existing) $('delete-plot').onclick = () => confirmDelete('Delete '+plot.name,'The boundary will be removed and its survey points will stay available. Undo can restore the boundary.',() => {
    selectedPlot = null;
    commit({...state,plots:state.plots.filter(item=>item.id!==plot.id)});
  });
  refresh();
}

function setMode(next) {
  if (next !== 'browse') hill.closeScene();
  mode = next;
  drawing = [];
  picked = [];
  finishedDistance = null;
  anchors = [];
  scanLandmarks = [];
  movingId = null;
  map.closePopup();
  $('map').classList.toggle('crosshair',mode !== 'browse');
  document.querySelectorAll('[data-mode]').forEach(button => {
    button.classList.toggle('active',button.dataset.mode === mode);
    button.setAttribute('aria-pressed',String(button.dataset.mode === mode));
  });
  if (mode === 'select') switchTab('points');
  renderPointList();
  renderMap();
  renderDrawing();
}
function updatePicking() {
  renderPointList();
  renderMap();
  renderDrawing();
}
function togglePicked(id) {
  if (picked.includes(id)) picked = picked.filter(item => item !== id);
  else picked.push(id);
  updatePicking();
}
function renderPicking(result) {
  const selecting = mode === 'select';
  $('select-from-points').hidden = selecting;
  $('selection-panel').hidden = !selecting;
  if (!selecting) return;
  const points = pickedPoints();
  $('selection-title').textContent = 'Selected boundary · '+points.length+' points';
  $('selection-hint').textContent = points.length < 3 ? 'Tap pins or rows in boundary order. Select at least three points.'
    : result.error ?? 'The numbers show the order around the boundary.';
  $('selection-area').innerHTML = result.area ? areaDetails(result) : '';
  $('selection-order').innerHTML = !points.length ? '' : '<ol class="vertex-list picking-order" aria-label="Selected points in boundary order">'+points.map((point,index) => {
    const name = escapeHtml(point.name);
    return '<li><span>'+(index+1)+'. '+name+'</span><span>'+
      '<button type="button" data-pick-action="up" data-pick-index="'+index+'" aria-label="Move '+name+' earlier" '+(!index?'disabled':'')+'>'+icon('up')+'</button>'+
      '<button type="button" data-pick-action="down" data-pick-index="'+index+'" aria-label="Move '+name+' later" '+(index===points.length-1?'disabled':'')+'>'+icon('down')+'</button>'+
      '<button type="button" data-pick-action="remove" data-pick-index="'+index+'" aria-label="Deselect '+name+'">'+icon('close')+'</button></span></li>';
  }).join('')+'</ol>';
  $('order-around').disabled = points.length < 3;
  $('selection-fit').disabled = !points.length;
}
function renderDrawing() {
  drawingLayer.clearLayers();
  const status = $('tool-status');
  status.hidden = mode === 'browse' && !finishedDistance;
  const selecting = mode === 'select';
  const path = selecting ? pickedPoints().map(coordinate => ({coordinate})) : mode === 'align' ? anchors : finishedDistance ?? drawing;
  const isArea = mode === 'area' || selecting;
  const positions = path.map(item=>item.coordinate);
  const result = isArea ? measurePolygon(positions) : null;
  renderPicking(result);
  if (status.hidden) return;
  const isDistance = mode === 'distance' || finishedDistance;
  $('tool-title').textContent = ({select:'Select points to measure',area:'Draw area',distance:'Measure distance',add:'Add survey point',move:'Move survey point',align:'Align chakbandi scan',browse:'Measured distance'})[mode];
  $('tool-detail').textContent = isArea
    ? result.area ? formatArea(result.area).join(' ')+' · '+lengthValue(result.perimeter)+' perimeter'
      : positions.length >= 3 ? result.error : selecting ? 'Tap survey pins or rows in the Points panel.' : 'Tap at least three corners on the map.'
    : isDistance
      ? positions.length >= 2 ? lengthValue(lineLength(positions))+' · '+(positions.length-1)+' segment'+(positions.length===2?'':'s') : 'Tap the start and end points.'
      : mode === 'align' ? 'Tap the map location matching landmark '+(anchors.length+1)+'.' : 'Tap the map to choose the location.';
  $('tool-finish').hidden = !((isArea && result.area) || mode === 'distance' && positions.length>=2);
  $('tool-finish').textContent = isArea ? 'Save plot' : 'Finish';
  $('tool-back').hidden = !(path.length && mode !== 'browse');
  $('tool-reference').hidden = mode !== 'align';
  $('tool-cancel').textContent = finishedDistance ? 'Clear' : 'Cancel';
  if (positions.length > 1) {
    const options = {color:'#4b42a1',weight:3,dashArray:'6 5',fillColor:'#6253db',
      fillOpacity:result?.area && state.layers.shade ? .38 : 0,interactive:false};
    if (isArea && positions.length >= 3) L.polygon(positions,options).addTo(drawingLayer);
    else L.polyline(positions,options).addTo(drawingLayer);
  }
  if (selecting) return;
  positions.forEach((position,index) => {
    const dot = L.circleMarker(position,{radius:5,color:'#fff',weight:2,fillColor:'#223e70',fillOpacity:1,interactive:false}).addTo(drawingLayer);
    if (isDistance && index) dot.bindTooltip(lengthValue(distance(positions[index-1],position)),{permanent:true,direction:'bottom',offset:[0,5],className:'point-label'});
    if (mode === 'align') dot.bindTooltip(String(index+1),{permanent:true,direction:'top',offset:[0,-5],className:'point-label'});
  });
}
function handleCoordinate(location, pointId) {
  const coordinate = {lat:location.lat,lng:location.lng};
  updateCoordinates(coordinate);
  if (mode === 'add') {
    openPoint({id:newId(),name:'',group:plotIndex.get(selectedPlot)?.name ?? '',kind:'main',...coordinate},true);
    return;
  }
  if (mode === 'move') {
    const point = pointIndex.get(movingId);
    if (!pointId || pointId !== point.id) openPoint({...point,...coordinate},true);
    else notify('Choose a new position for '+point.name+'.');
    return;
  }
  if (mode === 'align') {
    const positions = [...anchors.map(anchor=>anchor.coordinate),coordinate];
    if (positions.length === 3) {
      if (measurePolygon(positions).error) {
        notify('Choose three distinct corners that do not lie on a line.');
        return;
      }
      const landmarks = scanLandmarks;
      setMode('browse');
      commit({...state,overlay:{...state.overlay,anchors:positions,landmarks,visible:true}});
      switchTab('layers');
      notify('Chakbandi scan aligned');
    } else {
      anchors.push({coordinate});
      renderDrawing();
    }
    return;
  }
  if (mode !== 'area' && mode !== 'distance') return;
  const previous = drawing.at(-1);
  if (previous && distance(previous.coordinate,coordinate)<0.001) return;
  if (mode === 'area' && drawing.length>=3 && distance(drawing[0].coordinate,coordinate)<0.001) {
    finishTool();
    return;
  }
  drawing.push({coordinate,pointId});
  renderDrawing();
}
function finishTool() {
  if (mode === 'distance') {
    finishedDistance = drawing;
    drawing = [];
    mode = 'browse';
    $('map').classList.remove('crosshair');
    document.querySelectorAll('[data-mode]').forEach(button => {
      button.classList.toggle('active',button.dataset.mode === mode);
      button.setAttribute('aria-pressed',String(button.dataset.mode === mode));
    });
    renderDrawing();
    return;
  }
  const choosingPins = mode === 'select';
  if (measurePolygon(choosingPins ? pickedPoints() : drawing.map(item=>item.coordinate)).error) return;
  const newPoints = [];
  const vertices = choosingPins ? [...picked] : drawing.map((item,index) => {
    if (item.pointId) return item.pointId;
    const point = {id:newId(),name:'Corner '+(index+1),group:'',kind:'main',...item.coordinate};
    newPoints.push(point);
    return point.id;
  });
  openPlot({id:newId(),name:'Plot '+(state.plots.length+1),color:'#167351',visible:true,vertices},newPoints);
}
let hold;
let suppressClickUntil = 0;
const canPlacePoint = () => (mode === 'browse' || mode === 'add') && !$('dialog').open;
const isMapControl = target => target?.closest?.('.leaflet-control,.leaflet-popup');
function cancelHold() {
  if (!hold) return;
  clearTimeout(hold.timer);
  hold = null;
}
function placeFromHold(location) {
  cancelHold();
  if (!canPlacePoint() || Date.now() < suppressClickUntil) return;
  suppressClickUntil = Date.now()+650;
  setMode('add');
  handleCoordinate(location);
}
$('map').addEventListener('pointerdown',event=>{
  if (hold) { cancelHold(); return; }
  if (!canPlacePoint() || event.isPrimary === false || event.button !== 0 || isMapControl(event.target)) return;
  const location = map.mouseEventToLatLng(event);
  hold = {id:event.pointerId,x:event.clientX,y:event.clientY,timer:setTimeout(()=>placeFromHold(location),550)};
});
window.addEventListener('pointermove',event=>{
  if (hold?.id === event.pointerId && Math.hypot(event.clientX-hold.x,event.clientY-hold.y)>10) cancelHold();
});
for (const name of ['pointerup','pointercancel']) window.addEventListener(name,event=>{
  if (hold?.id === event.pointerId) cancelHold();
});
map.on('dragstart zoomstart',cancelHold);
$('map').addEventListener('click',event=>{
  if (Date.now() < suppressClickUntil) { event.preventDefault(); event.stopImmediatePropagation(); }
},true);
map.on('contextmenu',event=>{
  if (!isMapControl(event.originalEvent?.target)) placeFromHold(event.latlng);
});
map.on('click',event => {
  if (mode === 'browse' || mode === 'select') {
    updateCoordinates(event.latlng);
    return;
  }
  if (state.layers.snap && ['area','distance'].includes(mode)) {
    const origin = map.latLngToContainerPoint(event.latlng);
    let nearest;
    let limit = 16;
    for (const [id,marker] of markerById) {
      const separation = origin.distanceTo(map.latLngToContainerPoint(marker.getLatLng()));
      if (separation >= limit) continue;
      limit = separation;
      nearest = pointIndex.get(id);
    }
    if (nearest) { handleCoordinate(nearest,nearest.id); return; }
  }
  handleCoordinate(event.latlng);
});
document.querySelectorAll('[data-mode]').forEach(button => {
  button.addEventListener('click',() => setMode(button.dataset.mode));
});
$('tool-finish').onclick = finishTool;
$('tool-back').onclick = () => {
  if (mode === 'select') {
    picked.pop();
    updatePicking();
    return;
  }
  (mode === 'align' ? anchors : drawing).pop();
  renderDrawing();
};
$('tool-cancel').onclick = () => setMode('browse');
$('zoom-in').onclick = () => map.zoomIn();
$('zoom-out').onclick = () => map.zoomOut();
$('map-fit').onclick = $('fit-all').onclick = fitAll;
$('new-plot').onclick = () => setMode('area');
$('new-point').onclick = () => setMode('add');
$('enter-point').onclick = () => {
  setMode('browse');
  openPoint({id:newId(),name:'',group:'',kind:'main',...map.getCenter()});
};
$('select-from-plots').onclick = $('select-from-points').onclick = () => setMode('select');
$('selection-fit').onclick = () => fit(pickedPoints(),21);
$('selection-order').onclick = event => {
  const button = event.target.closest('[data-pick-action]');
  if (!button) return;
  const from = Number(button.dataset.pickIndex);
  const action = button.dataset.pickAction;
  if (action === 'remove') {
    togglePicked(picked[from]);
    return;
  }
  const to = from + (action === 'up' ? -1 : 1);
  [picked[from],picked[to]] = [picked[to],picked[from]];
  updatePicking();
  $('selection-order').querySelector('[data-pick-index="'+to+'"][data-pick-action="'+action+'"]:enabled')?.focus();
};
$('order-around').onclick = () => {
  const points = pickedPoints();
  const centre = points.reduce((sum,point) => ({lat:sum.lat+point.lat/points.length,lng:sum.lng+point.lng/points.length}),{lat:0,lng:0});
  const longitudeScale = Math.cos(centre.lat*Math.PI/180);
  const angle = point => Math.atan2(point.lat-centre.lat,(point.lng-centre.lng)*longitudeScale);
  picked = points.sort((a,b) => angle(a)-angle(b)).map(point => point.id);
  updatePicking();
};
$('undo').onclick = () => restore(undo,redo);
$('redo').onclick = () => restore(redo,undo);
document.addEventListener('keydown',event => {
  if ($('dialog').open || event.target.closest('input,textarea,select')) return;
  if (event.key === 'Escape' && (mode !== 'browse' || finishedDistance)) setMode('browse');
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (event.shiftKey) restore(redo,undo);
    else restore(undo,redo);
  }
});
$('area-unit').onchange = () => commit({...state,unit:$('area-unit').value});
$('bissa-form').onsubmit = event => {
  event.preventDefault();
  const bissaSqft = $('bissa-factor').valueAsNumber;
  if (!validBissa(bissaSqft)) return;
  commit({...state,bissaSqft});
  notify('Local conversion saved');
};
$('point-search').oninput = renderPointList;
$('point-filter').onchange = renderPointList;
$('plot-list').onclick = event => {
  const edit = event.target.closest('[data-edit-plot]');
  const focus = event.target.closest('[data-focus-plot]');
  if (edit) openPlot(plotIndex.get(edit.dataset.editPlot));
  if (focus) { setMode('browse'); choosePlot(plotIndex.get(focus.dataset.focusPlot)); }
};
$('point-list').onclick = event => {
  const edit = event.target.closest('[data-edit-point]');
  const focus = event.target.closest('[data-focus-point]');
  if (edit) openPoint(pointIndex.get(edit.dataset.editPoint));
  if (focus && mode === 'select') {
    const pointId = focus.dataset.focusPoint;
    togglePicked(pointId);
    $('point-list').querySelector('[data-focus-point="'+CSS.escape(pointId)+'"]')?.focus({preventScroll:true});
  } else if (focus) { setMode('browse'); choosePoint(pointIndex.get(focus.dataset.focusPoint)); }
};
document.querySelectorAll('[data-layer]').forEach(input => {
  input.onchange = () => commit({...state,layers:{...state.layers,[input.dataset.layer]:input.checked}});
});
$('basemap').onchange = () => {
  const choice = $('basemap').value;
  commit({...state,basemap:choice === 'none' ? state.basemap : choice,layers:{...state.layers,base:choice !== 'none'}});
};

const validImageData = value => typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
function distinctLandmarks(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length !== 3 || landmarks.some(point =>
    !point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x<0 || point.x>1 || point.y<0 || point.y>1)) return false;
  const [a,b,c] = landmarks;
  return Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)) >= 0.005;
}
$('upload-overlay').onclick = () => $('overlay-file').click();
$('overlay-file').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 20*1024*1024) {
    notify('Choose a PNG, JPEG, or WebP scan up to 20 MB.');
    return;
  }
  try {
    const data = await new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    if (!validImageData(data)) throw new Error('Invalid image');
    const preview = new Image();
    preview.src = data;
    await preview.decode();
    commit({...state,overlay:{data,anchors:[],opacity:55,visible:true}});
    showAlignmentReference();
  } catch { notify('The browser could not open this scan.'); }
};
function showAlignmentReference() {
  if (!state.overlay) return;
  const landmarks = [];
  showDialog('Align chakbandi scan','<p class="dialog-note">Mark three landmarks on the scan that you can also identify on the map, such as road junctions. Choose points spread across the sheet.</p><div class="scan-reference" id="scan-pick"><img alt="Chakbandi scan for selecting three landmarks"></div><p id="landmark-status" class="dialog-note" aria-live="polite">0 of 3 landmarks marked</p><div class="dialog-actions"><button class="text-button" id="clear-landmarks">Clear marks</button><button class="standard-button primary" id="start-align" disabled>Match on map</button></div>');
  $('dialog-body').querySelector('img').src=scanSource(state.overlay.data);
  function refresh() {
    markLandmarks($('scan-pick'),landmarks);
    const ready = distinctLandmarks(landmarks);
    $('start-align').disabled = !ready;
    $('landmark-status').textContent = landmarks.length === 3 && !ready
      ? 'Choose landmarks farther apart that form a triangle.' : landmarks.length+' of 3 landmarks marked';
  }
  $('scan-pick').onclick = event => {
    if (landmarks.length===3) return;
    const rect = $('scan-pick').getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    landmarks.push({x:(event.clientX-rect.left)/rect.width,y:(event.clientY-rect.top)/rect.height});
    refresh();
  };
  $('clear-landmarks').onclick = () => { landmarks.length=0; refresh(); };
  $('start-align').onclick = () => { closeDialog(); setMode('align'); scanLandmarks = landmarks; };
}
function markLandmarks(container, landmarks) {
  container.querySelectorAll('b').forEach(label=>label.remove());
  landmarks.forEach((point,index)=>{
    const label = document.createElement('b');
    label.textContent = String(index+1);
    label.style.left = point.x*100+'%';
    label.style.top = point.y*100+'%';
    container.append(label);
  });
}
$('view-reference').onclick = () => {
  showDialog('Supplied BhuNaksha sheet','<p class="dialog-note">Reference cropped from your screenshot. The village and alignment still need to be confirmed.</p><div class="scan-reference"><img alt="Parcel map from the supplied BhuNaksha screenshot"></div>');
  $('dialog-body').querySelector('img').src = scanSource(sharedReference().data);
};
$('use-reference').onclick = () => {
  setMode('browse');
  commit({...state,overlay:sharedReference()});
};
$('tool-reference').onclick = () => {
  showDialog('Match the marked landmarks','<p class="dialog-note">Use these landmarks to place the next marker on the map.</p><div class="scan-reference" id="marked-scan"><img alt="Three marked scan landmarks"></div>');
  $('marked-scan').querySelector('img').src = scanSource(state.overlay.data);
  markLandmarks($('marked-scan'),scanLandmarks);
};
$('align-overlay').onclick = $('align-inset').onclick = showAlignmentReference;
$('show-overlay').onchange = () => commit({...state,overlay:{...(state.overlay ?? sharedReference()),visible:$('show-overlay').checked}});
$('overlay-opacity').oninput = drawScan;
$('overlay-opacity').onchange = () => commit({...state,overlay:{...state.overlay,opacity:Number($('overlay-opacity').value)}});
$('remove-overlay').onclick = () => confirmDelete('Remove the chakbandi scan?','Undo can restore the scan and its alignment.',() => {
  setMode('browse');
  commit({...state,overlay:null});
});

function download(name, mime, text) {
  const url = URL.createObjectURL(new Blob([text],{type:mime}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),60000);
}
function geoJson() {
  const features = state.points.map(({id,name,group,kind,source,lat,lng,plantedOn,species,heightFt}) => ({
    type:'Feature',id,geometry:{type:'Point',coordinates:[lng,lat]},properties:{name,group,kind,source,...(plantedOn?{plantedOn,species,height_at_planting_ft:heightFt,height_approximate:true,estimated:kind==='estimate',proposal:false}:{})}
  }));
  for (const plot of state.plots) {
    const points = getVertices(plot);
    const result = measurePolygon(points);
    const positions = points.map(point=>[point.lng,point.lat]);
    const polygon = result.area && positions.length >= 3;
    if (positions.length<2) continue;
    features.push({type:'Feature',id:plot.id,geometry:polygon ? {
      type:'Polygon',coordinates:[[...positions,positions[0]]]
    } : {type:'LineString',coordinates:positions}, properties:{
      name:plot.name,color:plot.color,draft:true,area_m2:result.area ?? null,perimeter_m:result.perimeter ?? null,
      warning:result.error ?? null, vertices:plot.vertices
    }});
  }
  if (isHill()) features.push(...hill.exportPlan(state));
  return {type:'FeatureCollection',features};
}
function csvPoints() {
  const cell = value => {
    let text = String(value ?? '');
    if (/^[=+@-]/.test(text) && !/^-\d+(\.\d+)?$/.test(text)) text = "'"+text;
    return '"'+text.replace(/"/g,'""')+'"';
  };
  const observations = new Map(hillSurvey?.gps.map(([id,lat,lng])=>[id,[coord(lat),coord(lng)]]) ?? []);
  for (const p of hillSurvey?.plantings ?? []) if (p.source) observations.set(p.id,[p.lat,p.lng]);
  return ['Point,Latitude,Longitude,Plot,Type,Source'+(isHill()?',Original latitude,Original longitude,Planted on,Approx height at planting (ft)':''),...state.points.map(point=>[
    point.name,coord(point.lat),coord(point.lng),point.group,point.kind,point.source,...(isHill() ? [...(observations.get(point.id) ?? ['','']),point.plantedOn,point.heightFt] : [])
  ].map(cell).join(','))].join('\r\n');
}
function validBissa(value) {
  return Number.isFinite(value) && value >= 0.01 && value <= 1000000;
}
function isWorkspace(data) {
  const text = value => typeof value === 'string' && value.length <= 100;
  if (!data || !Array.isArray(data.points) || !Array.isArray(data.plots)
    || !Object.hasOwn(units,data.unit) || !data.layers
    || (data.bissaSqft !== undefined && !validBissa(data.bissaSqft))) return false;
  if (data.basemap !== undefined && !Object.hasOwn(basemaps,data.basemap)) return false;
  if (!Object.keys(initialWorkspace().layers).every(key=>typeof data.layers[key] === 'boolean'
    || key === 'shade' && (data.surveyRevision ?? 0) < 3 && data.layers[key] === undefined)) return false;
  if (data.surveyRevision >= 3 && !data.basemap) return false;
  if (!data.points.every(p=>p && text(p.id) && text(p.name) && text(p.group) && validLatLng(p) &&
    ['main','between','estimate'].includes(p.kind) && (p.source == null || safeSource(p.source)) &&
    (p.plantedOn == null || isHill() && validPlanting(p)))) return false;
  const ids = new Set(data.points.map(point=>point.id));
  const plotIds = new Set(data.plots.map(plot=>plot?.id));
  if (ids.size !== data.points.length || plotIds.size !== data.plots.length) return false;
  if (!data.plots.every(p=>p && text(p.id) && text(p.name) && isColor(p.color) &&
    typeof p.visible === 'boolean' && Array.isArray(p.vertices) && p.vertices.every(id=>ids.has(id)))) return false;
  if (isHill() !== (data.land === 'ramgarh')) return false;
  if (isHill() && (!validTerrain(data.terrain) || !data.view || !Object.keys(seed.view).every(key=>typeof data.view[key]==='boolean'))) return false;
  const o = data.overlay;
  return o === null || Boolean(o && (o.data === sharedReference().data || validImageData(o.data)) && typeof o.visible === 'boolean' &&
    Number.isFinite(o.opacity) && o.opacity >= 10 && o.opacity <= 100 && Array.isArray(o.anchors) &&
    (o.landmarks === undefined || distinctLandmarks(o.landmarks)) &&
    (o.anchors.length === 0 || o.anchors.length === 3 && o.anchors.every(anchor=>anchor && validLatLng(anchor)) && !measurePolygon(o.anchors).error));
}
$('data-button').onclick = () => {
  showDialog('Project data',`
    <p class="dialog-note">Plot and point edits are saved for everyone. Map display settings and uploaded scans are stored in this browser.</p>
    <div class="data-actions">
      ${sync.pending ? '<button class="standard-button" id="retry-shared">Retry shared save</button><button class="standard-button" id="load-shared">Load latest shared version</button>' : ''}
      ${sync.previous ? '<button class="standard-button" id="download-previous">Download previous local data</button>' : ''}
      <button class="standard-button" id="download-backup">${icon('download')}Download project backup</button>
      <button class="standard-button" id="import-backup">${icon('upload')}Restore project backup</button>
      <button class="standard-button" id="download-geo">${icon('download')}Export GeoJSON</button>
      <button class="standard-button" id="download-points">${icon('download')}Export points CSV</button>
    </div>
    <input type="file" id="backup-file" accept=".json,application/json" hidden>
    <p class="form-error" id="backup-error" hidden></p>`);
  if ($('retry-shared')) $('retry-shared').onclick = () => { closeDialog(); void flushShared(); };
  if ($('load-shared')) $('load-shared').onclick = () => confirmDelete('Load shared workspace?','Your current draft will be available as a backup in Data.',()=>void refreshShared(true),'Load latest shared version');
  if ($('download-previous')) $('download-previous').onclick = () => download('Y-Lands-'+property+'-local-backup.json','application/json',JSON.stringify({version:1,workspace:sync.previous},null,2));
  $('download-backup').onclick = () => download('Y-Lands-'+property+'-land-map.json','application/json',JSON.stringify({version:1,workspace:state,...(isHill()?{survey:hillSurvey}:{})},null,2));
  $('download-geo').onclick = () => download('Y-Lands-'+property+'-plots.geojson','application/geo+json',JSON.stringify(geoJson(),null,2));
  $('download-points').onclick = () => download('Y-Lands-'+property+'-points.csv','text/csv;charset=utf-8',csvPoints());
  $('import-backup').onclick = () => $('backup-file').click();
  $('backup-file').onchange = async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    let backup;
    try {
      if (file.size>30*1024*1024) throw new Error('Backup is too large.');
      backup = JSON.parse(await file.text());
      if (backup.version !== 1 || !isWorkspace(backup.workspace)) throw new Error('Unsupported backup.');
    } catch {
      $('backup-error').textContent = 'Choose a valid Y-Lands project backup (.json).';
      $('backup-error').hidden = false;
      return;
    }
    showDialog('Restore project backup',`<p class="dialog-note">Replace this browser’s workspace with ${backup.workspace.points.length} points and ${backup.workspace.plots.length} plots from the backup? Undo can restore the current workspace.</p><div class="dialog-actions"><button class="standard-button" id="cancel-restore">Cancel</button><button class="standard-button primary" id="confirm-restore">Restore backup</button></div>`);
    $('cancel-restore').onclick = () => closeDialog();
    $('confirm-restore').onclick = () => {
      closeDialog();
      setMode('browse');
      commit(upgradeWorkspace(backup.workspace));
      fitAll();
      notify('Project backup restored');
    };
  };
};

const hill = setupHillside({
  map, L, survey:hillSurvey, getState:()=>state, showOrchard, escapeHtml, commit, showDialog, closeDialog, notify,
  browse:()=>setMode('browse'), fit:()=>fit(state.points,22.5)
});
function displayLand() {
  document.body.classList.toggle('hillside',isHill());
  $('property').value = property;
  $('point-search').value = '';
  $('point-filter').value = '';
  $('survey-note').hidden = isHill();
  $('local-bissa').hidden = isHill();
  document.querySelector('.overlay-section').hidden = isHill();
  $('area-unit').innerHTML = Object.entries(units).filter(([key])=>key!=='nali' || isHill())
    .map(([key,[,label]])=>'<option value="'+key+'">'+label+'</option>').join('');
  selectedPlot = firstPlot();
  selectedPoint = null;
  undo.length=0;
  redo.length=0;
  switchTab('plots');
  $('panel-plots').scrollTop=0;
  renderEditors();
  plotIndex.clear();
  pointIndex.clear();
  mode='browse';
  drawing=[]; picked=[]; movingId=null; finishedDistance=null;
  map.closePopup();
  map.stop();
  map.setView(state.points[0] ?? [0,0],isHill()?20:17,{animate:false});
  render();
  setMode('browse');
  if (sync.pending) {
    if (sync.pending.editor || sync.editor) void flushShared();
    else openPublishDraft();
  }
  const openingPlot=plotIndex.get(selectedPlot);
  fit(isHill() ? state.points : openingPlot ? getVertices(openingPlot) : state.points,isHill()?22.5:18.5);
  updateCoordinates(map.getCenter());
}
$('property').onchange = async () => {
  const next = $('property').value;
  if (next === property) return;
  if (saving || changingLand) {
    $('property').value=property;
    notify(currentLanguage()==='hi'?'पहले बदलाव सहेजे जा रहे हैं।':'Finishing your save. Try again in a moment.');
    return;
  }
  if (sync.pending && !database) {
    $('property').value=property;
    openPublishDraft();
    return;
  }
  hill.closeScene();
  latestRequest++;
  changingLand=true;
  $('property').disabled=true;
  document.querySelector('.workspace').inert=true;
  document.querySelector('.header-actions').inert=true;
  setStatus('Opening workspace');
  await saveLocal();
  database?.close();
  property=next;
  try { localStorage.setItem('y-lands-property',property); } catch {}
  seed=startingWorkspace();
  state=seed;
  await loadLand();
  changingLand=false;
  document.querySelector('.workspace').inert=false;
  document.querySelector('.header-actions').inert=false;
  $('property').disabled=false;
  displayLand();
};
displayLand();
if (openOrchard && isHill()) { showOrchard(); hill.orchard3d(); }
if ((openRelief || openDrops) && isHill()) $('plan-3d').click();
if (openDrops && isHill() && !$('dialog').open) $('point-drops').click();
window.addEventListener('online',()=>{ if(sync.pending) void flushShared(); else void refreshShared(); });
document.addEventListener('visibilitychange',()=>{ if (!document.hidden) void refreshShared(); });

const houseButton=$('house-open');
houseButton.onclick=async()=>{
  try { (await import('./house.js')).openHouse(); } catch { notify('The house viewer could not load.'); }
};
if (new URLSearchParams(location.search).get('view')==='house') houseButton.click();
