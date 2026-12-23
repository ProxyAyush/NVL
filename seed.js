import {defaultBissaSqft} from './geometry.js';

let sourceRows = [];
export let hillSurvey;
let protectedScan = '/chakbandi-reference.webp';
const sheetPath = '/chakbandi-reference.webp';
const surveyRevision = 8;
export const systemEditor = 'Map maintenance';
const recoveredPlot = {id:'P-prime',name:'P′',color:'#a54c1f',visible:true,vertices:["P'1","P'2",'P1','P2']};
const plotPVertices = ['P3','P4','P5','P2'];
const hColor = '#087781';
const h12Estimates = new Set(['H12 Maps inside','H12 Maps outside','H12 Compass inside','H12 Compass outside']);

export function loadSurvey(rows, scan = sheetPath, hill) {
  sourceRows = rows;
  hillSurvey = hill;
  protectedScan = scan;
}

export const scanSource = data => data === sheetPath ? protectedScan : data;

function surveyPoints() {
  return sourceRows.map(([name, lat, lng, code, group]) => ({
    id: name, name, lat, lng, group: group ?? (name === 'H12' ? 'H' : name !== 'P1' && code ? name.match(/^[A-Za-z]+/)[0] : ''),
    kind: name.includes('.') ? 'between' : 'main',
    ...(code ? {source:'https://maps.app.goo.gl/' + code + '?g_st=aw'} : {})
  }));
}

export function sharedReference() {
  return {data:sheetPath,anchors:[],opacity:55,visible:false};
}

function createPlot(name, color, vertices) {
  return {id:name,name,color,visible:true,vertices};
}

export function recoverPublishedPlot(workspace, baseline) {
  if (workspace.plots.some(plot => plot.id === baseline.id ||
    plot.vertices.length === baseline.vertices.length && baseline.vertices.every(id => plot.vertices.includes(id)))) return workspace;
  const savedIds = new Set(workspace.points.map(point=>point.id));
  if (!baseline.vertices.every(id=>savedIds.has(id))) return workspace;
  return {...workspace,plots:[...workspace.plots,{...baseline,vertices:[...baseline.vertices]}]};
}

export function initialWorkspace() {
  const points = surveyPoints();
  const plots = [['P','#167351'],['Ap','#146bb2'],['Aap','#8b459d'],['Sp','#bd5d24'],['Ssp','#92700e'],['Jp','#b73c64'],['H',hColor]]
    .map(([name,color]) => createPlot(name,color,name === 'P' ? [...plotPVertices] : points.filter(point => point.group === name).map(point => point.id)));
  return recoverPublishedPlot({points,plots,unit:'ha',bissaSqft:defaultBissaSqft,basemap:'street',surveyRevision,
    layers:{base:true,plots:true,points:true,labels:true,between:true,snap:true,shade:true},overlay:sharedReference()},recoveredPlot);
}

export function upgradeWorkspace(workspace) {
  const previousRevision = workspace.surveyRevision ?? 0;
  if (previousRevision >= surveyRevision && workspace.bissaSqft !== undefined) return workspace;
  if (previousRevision === 7) return {...recoverPublishedPlot(workspace,recoveredPlot),surveyRevision};
  const supplied = surveyPoints();
  const officialCorner = supplied.find(point => point.id === 'H12');
  const points = workspace.points.filter(point => !h12Estimates.has(point.id) && !h12Estimates.has(point.name))
    .map(point => {
      if (point.id === 'H12' && officialCorner) return officialCorner;
      if (point.id === 'P1') return {...point,group:''};
      if (point.id === 'P5') return {...point,group:'P'};
      return point;
    });
  const recover = supplied.filter(point => plotPVertices.includes(point.id) || point.id === 'H12'
    || (previousRevision < 5 && point.group === 'H') || (previousRevision < 3 && !point.source));
  for (const point of recover) {
    if (!points.some(saved => saved.id === point.id || (!plotPVertices.includes(point.id) && point.id !== 'H12' && saved.name === point.name))) {
      points.push(point);
    }
  }
  const validPins = new Set(points.map(point => point.id));
  const plotH = workspace.plots.find(plot => plot.id === 'H' || plot.name === 'H');
  const plots = workspace.plots.map(plot => {
    if (plot.id === 'P') return {...plot,vertices:[...plotPVertices]};
    const vertices = plot.vertices.filter(id => validPins.has(id));
    if (plot === plotH && officialCorner && !vertices.includes('H12')) vertices.push('H12');
    return {...plot,vertices};
  });
  if (!plotH && previousRevision < 5) {
    const vertices = supplied.filter(point => point.group === 'H')
      .map(point => points.find(saved => saved.id === point.id || saved.name === point.name)?.id)
      .filter(Boolean);
    if (vertices.length) plots.push(createPlot('H',hColor,vertices));
  }
  const overlay = workspace.overlay ?? sharedReference();
  return recoverPublishedPlot({
    ...workspace,
    surveyRevision,
    bissaSqft:workspace.bissaSqft ?? defaultBissaSqft,
    basemap:workspace.basemap ?? 'street',
    layers:{shade:true,...workspace.layers},
    overlay:previousRevision >= 4 ? workspace.overlay : {...overlay,visible:overlay.visible && overlay.anchors.length === 3},
    points,
    plots
  },recoveredPlot);
}
