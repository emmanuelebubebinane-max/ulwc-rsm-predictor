'use strict';

const DATA_URLS = ['data/model.json', 'data/observations.json'];
let model;
let observations = [];
let sortState = { key: 'run', direction: 1 };
let surfacePair = { x: 'wb', y: 'lwa' };

const factorMeta = {
  wb:  { code: 'A', label: 'Water-to-binder ratio', short: 'w/b', unit: '', decimals: 4 },
  lwa: { code: 'B', label: 'Lightweight aggregate volume', short: 'LWA', unit: '%', decimals: 2 },
  scm: { code: 'C', label: 'SCM replacement', short: 'SCM', unit: '%', decimals: 2 },
  sp:  { code: 'D', label: 'Superplasticizer dosage', short: 'SP', unit: '% binder', decimals: 4 }
};

const pairInsights = {
  'wb-lwa': 'The w/b–LWA plane captures the main matrix–skeleton trade-off. Higher LWA volume reduces the load-bearing solid fraction, while w/b controls matrix quality; their strong interaction means the strength penalty is not additive.',
  'wb-scm': 'This plane shows that SCM benefit depends on the water regime. The positive A×C interaction and negative quadratic terms create a curved ridge rather than a monotonic increase in strength.',
  'wb-sp': 'The w/b–SP plane reflects the balance between water availability and particle dispersion. Superplasticizer improves the response around the central region, but D² curvature limits the benefit of continued dosage increase.',
  'lwa-scm': 'The LWA–SCM plane shows how binder improvement can partly offset, but not eliminate, the strength penalty of increasing lightweight aggregate volume.',
  'lwa-sp': 'This plane isolates the lightweight skeleton against admixture-enabled dispersion. LWA remains the dominant geometric factor, while SP mainly refines the response inside the workable region.',
  'scm-sp': 'The SCM–SP plane contains a statistically meaningful positive interaction. Higher SCM replacement performs best when dispersion is sufficient, while both variables retain quadratic curvature.'
};

const state = { wb: 0.33, lwa: 45, scm: 25, sp: 1.0 };

Promise.all(DATA_URLS.map(url => fetch(url).then(r => {
  if (!r.ok) throw new Error(`Failed to load ${url}`);
  return r.json();
}))).then(([m, obs]) => {
  model = m;
  observations = obs;
  init();
}).catch(err => {
  console.error(err);
  document.body.insertAdjacentHTML('afterbegin', '<div class="noscript">The model data could not be loaded. Deploy the complete folder to Netlify so the data files remain available.</div>');
});

function init() {
  setupNavigation();
  setupReveal();
  buildFactorControls();
  buildSurfaceSelectors();
  buildAnovaBars();
  buildSweetRanges();
  buildConfirmationTable();
  bindDataTools();
  bindPresets();
  renderDataTable();
  updatePrediction();
  drawParity();
  drawCV();

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      drawSurface();
      drawParity();
      drawCV();
    }, 120);
  });
}

function setupNavigation() {
  const toggle = document.querySelector('.nav-toggle');
  const nav = document.querySelector('.site-nav');
  toggle.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(open));
  });
  nav.querySelectorAll('a').forEach(a => a.addEventListener('click', () => {
    nav.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
  }));
}

function setupReveal() {
  const items = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window)) {
    items.forEach(el => el.classList.add('visible'));
    return;
  }
  const io = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        io.unobserve(entry.target);
      }
    });
  }, { threshold: 0.08 });
  items.forEach(el => io.observe(el));
}

function getDef(key) {
  const code = factorMeta[key].code;
  return model.coding[code];
}

function buildFactorControls() {
  const host = document.getElementById('factor-controls');
  host.innerHTML = '';
  Object.keys(factorMeta).forEach(key => {
    const meta = factorMeta[key];
    const def = getDef(key);
    const step = key === 'wb' ? 0.0005 : key === 'sp' ? 0.002 : 0.05;
    const row = document.createElement('div');
    row.className = 'factor-row';
    row.innerHTML = `
      <label class="factor-copy" for="${key}-range"><strong>${meta.label}</strong><span>${def.min}–${def.max}${meta.unit ? ' ' + meta.unit : ''}</span></label>
      <div class="range-wrap"><input id="${key}-range" type="range" min="${def.min}" max="${def.max}" step="${step}" value="${state[key]}" aria-label="${meta.label}"></div>
      <input id="${key}-number" class="value-input" type="number" min="${def.min}" max="${def.max}" step="${step}" value="${state[key]}" aria-label="${meta.label} numeric value">
    `;
    host.appendChild(row);

    const range = row.querySelector(`#${key}-range`);
    const number = row.querySelector(`#${key}-number`);
    const sync = (source, target) => {
      const v = Number(source.value);
      if (!Number.isFinite(v)) return;
      state[key] = v;
      target.value = v;
      updatePrediction();
    };
    range.addEventListener('input', () => sync(range, number));
    number.addEventListener('input', () => sync(number, range));
    number.addEventListener('blur', () => {
      const min = Number(number.min), max = Number(number.max);
      let v = Number(number.value);
      if (!Number.isFinite(v)) v = def.center;
      v = Math.min(max, Math.max(min, v));
      state[key] = v;
      number.value = v;
      range.value = v;
      updatePrediction();
    });
  });
}

function encode(inputs = state) {
  const out = {};
  for (const key of Object.keys(factorMeta)) {
    const code = factorMeta[key].code;
    const def = model.coding[code];
    out[code] = (inputs[key] - def.center) / def.step;
  }
  return out;
}

function predict(inputs = state) {
  const { A, B, C, D } = encode(inputs);
  const c = model.coefficients;
  return c.intercept + c.A*A + c.B*B + c.C*C + c.D*D
    + c.A2*A*A + c.B2*B*B + c.C2*C*C + c.D2*D*D
    + c.AB*A*B + c.AC*A*C + c.AD*A*D
    + c.BC*B*C + c.BD*B*D + c.CD*C*D;
}

function isWithinDomain(inputs = state) {
  return Object.keys(factorMeta).every(key => {
    const d = getDef(key);
    return inputs[key] >= d.min && inputs[key] <= d.max;
  });
}

function isSweetSpot(inputs = state) {
  const s = model.sweetSpot;
  return inputs.wb >= s.wb.p05 && inputs.wb <= s.wb.p95
    && inputs.lwa >= s.lwa.p05 && inputs.lwa <= s.lwa.p95
    && inputs.scm >= s.scm.p05 && inputs.scm <= s.scm.p95
    && inputs.sp >= s.sp.p05 && inputs.sp <= s.sp.p95;
}

function nearestObservation(inputs = state) {
  const coded = encode(inputs);
  let best = null;
  let bestDist = Infinity;
  observations.forEach(row => {
    const rc = encode(row);
    const dist = Math.sqrt(['A','B','C','D'].reduce((sum, k) => sum + (coded[k] - rc[k]) ** 2, 0));
    if (dist < bestDist) { bestDist = dist; best = row; }
  });
  return best;
}

function updatePrediction() {
  if (!model) return;
  const p = predict(state);
  const domain = isWithinDomain(state);
  const sweet = isSweetSpot(state);
  const coded = encode(state);
  const nearest = nearestObservation(state);

  document.getElementById('predicted-strength').textContent = p.toFixed(2);
  document.getElementById('gauge-fill').style.width = `${Math.max(0, Math.min(100, p / 45 * 100))}%`;
  document.getElementById('nearest-run').textContent = `Run ${nearest.run}`;
  document.getElementById('nearest-strength').textContent = `${nearest.fc28.toFixed(2)} MPa`;
  document.getElementById('sweet-status').textContent = sweet ? 'Inside 95% window' : 'Outside 95% window';
  document.getElementById('coded-values').textContent = `A = ${coded.A.toFixed(3)} · B = ${coded.B.toFixed(3)} · C = ${coded.C.toFixed(3)} · D = ${coded.D.toFixed(3)}`;

  const badge = document.getElementById('domain-badge');
  badge.textContent = domain ? 'Within model domain' : 'Outside model domain';
  badge.className = `badge ${domain ? 'good' : 'bad'}`;

  const msg = document.getElementById('validation-message');
  msg.textContent = domain ? '' : 'One or more inputs are outside the validated CCD bounds. Return all factors to the permitted domain before using the prediction.';

  document.getElementById('engineering-note').textContent = engineeringInterpretation(p, sweet);
  drawSurface();
}

function engineeringInterpretation(p, sweet) {
  if (!isWithinDomain(state)) return 'The current point is outside the validated RSM domain, so the result should not be used for engineering interpretation.';
  if (sweet) return `The predicted strength of ${p.toFixed(2)} MPa lies within the study’s high-strength operating window. The factor combination is suitable for confirmation-focused screening, with particular control of w/b and LWA volume.`;
  if (p >= 35) return `The predicted strength of ${p.toFixed(2)} MPa is in the upper experimental response region, but the factor combination is outside the quantile-defined 95% sweet spot.`;
  if (p >= 25) return `The predicted strength of ${p.toFixed(2)} MPa is in the mid-to-high response range. Improvement should be evaluated through coupled factor movement rather than changing one variable in isolation.`;
  return `The predicted strength of ${p.toFixed(2)} MPa is in the lower response region. High LWA volume, an unfavourable water regime, or movement away from the SCM/SP response ridge may be contributing.`;
}

function setInputs(values) {
  Object.entries(values).forEach(([key, value]) => {
    state[key] = value;
    const r = document.getElementById(`${key}-range`);
    const n = document.getElementById(`${key}-number`);
    if (r) r.value = value;
    if (n) n.value = value;
  });
  updatePrediction();
}

function bindPresets() {
  const centre = { wb:0.33, lwa:45, scm:25, sp:1 };
  const sweet = {
    wb:model.sweetSpot.wb.median,
    lwa:model.sweetSpot.lwa.median,
    scm:model.sweetSpot.scm.median,
    sp:model.sweetSpot.sp.median
  };
  const opt = {
    wb:model.optimum.wb,
    lwa:model.optimum.lwa,
    scm:model.optimum.scm,
    sp:model.optimum.sp
  };
  const presets = { centre, sweet, optimum: opt };
  document.querySelectorAll('[data-preset]').forEach(btn => btn.addEventListener('click', () => setInputs(presets[btn.dataset.preset])));
  document.getElementById('reset-btn').addEventListener('click', () => setInputs(centre));
  document.getElementById('apply-optimum').addEventListener('click', () => {
    setInputs(opt);
    document.getElementById('predictor').scrollIntoView({ behavior:'smooth' });
  });
}

function buildSurfaceSelectors() {
  const x = document.getElementById('surface-x');
  const y = document.getElementById('surface-y');
  const options = Object.entries(factorMeta).map(([key, meta]) => `<option value="${key}">${meta.short} — ${meta.label}</option>`).join('');
  x.innerHTML = options;
  y.innerHTML = options;
  x.value = surfacePair.x;
  y.value = surfacePair.y;
  const change = (axis, select, other) => {
    if (select.value === other.value) {
      const alt = Object.keys(factorMeta).find(k => k !== select.value && k !== surfacePair[axis]);
      other.value = alt || Object.keys(factorMeta).find(k => k !== select.value);
    }
    surfacePair = { x:x.value, y:y.value };
    drawSurface();
  };
  x.addEventListener('change', () => change('x', x, y));
  y.addEventListener('change', () => change('y', y, x));
}

function normalizedPairKey(a,b) {
  const order = ['wb','lwa','scm','sp'];
  return [a,b].sort((x,y) => order.indexOf(x)-order.indexOf(y)).join('-');
}

function fitCanvas(canvas, aspect = 1.6) {
  const width = Math.max(320, canvas.parentElement.clientWidth || 700);
  const height = width / aspect;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr,0,0,dpr,0,0);
  return { ctx, width, height };
}

function drawSurface() {
  if (!model) return;
  const canvas = document.getElementById('surface-canvas');
  const { ctx, width, height } = fitCanvas(canvas, 1.6);
  const pad = { l:70, r:24, t:20, b:58 };
  const plotW = width-pad.l-pad.r, plotH = height-pad.t-pad.b;
  const xKey = surfacePair.x, yKey = surfacePair.y;
  if (xKey === yKey) return;
  const xd = getDef(xKey), yd = getDef(yKey);
  const nx = 72, ny = 52;
  const grid = [];
  let min = Infinity, max = -Infinity;
  for (let j=0;j<ny;j++) {
    for (let i=0;i<nx;i++) {
      const sample = {...state};
      sample[xKey] = xd.min + (xd.max-xd.min)*(i/(nx-1));
      sample[yKey] = yd.min + (yd.max-yd.min)*(1-j/(ny-1));
      const z = predict(sample);
      grid.push({i,j,z});
      min = Math.min(min,z); max = Math.max(max,z);
    }
  }
  ctx.clearRect(0,0,width,height);
  ctx.fillStyle = '#f8fbfb'; ctx.fillRect(0,0,width,height);
  const cellW = plotW/nx, cellH = plotH/ny;
  grid.forEach(({i,j,z}) => {
    ctx.fillStyle = colorScale((z-min)/(max-min || 1));
    ctx.fillRect(pad.l+i*cellW, pad.t+j*cellH, cellW+1, cellH+1);
  });

  ctx.strokeStyle='rgba(255,255,255,.38)'; ctx.lineWidth=.6;
  for(let k=1;k<5;k++){
    ctx.beginPath(); ctx.moveTo(pad.l+k*plotW/5,pad.t); ctx.lineTo(pad.l+k*plotW/5,pad.t+plotH); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(pad.l,pad.t+k*plotH/5); ctx.lineTo(pad.l+plotW,pad.t+k*plotH/5); ctx.stroke();
  }
  ctx.strokeStyle='#48616b';ctx.lineWidth=1.2;ctx.strokeRect(pad.l,pad.t,plotW,plotH);
  ctx.fillStyle='#425962';ctx.font='12px system-ui';ctx.textAlign='center';
  for(let k=0;k<=5;k++){
    const v=xd.min+(xd.max-xd.min)*k/5; const px=pad.l+plotW*k/5;
    ctx.fillText(formatAxis(v,xKey),px,pad.t+plotH+22);
  }
  ctx.textAlign='right';
  for(let k=0;k<=5;k++){
    const v=yd.max-(yd.max-yd.min)*k/5; const py=pad.t+plotH*k/5;
    ctx.fillText(formatAxis(v,yKey),pad.l-10,py+4);
  }
  ctx.fillStyle='#17313b';ctx.font='600 13px system-ui';ctx.textAlign='center';
  ctx.fillText(`${factorMeta[xKey].short}${factorMeta[xKey].unit ? ' ('+factorMeta[xKey].unit+')' : ''}`,pad.l+plotW/2,height-14);
  ctx.save();ctx.translate(18,pad.t+plotH/2);ctx.rotate(-Math.PI/2);ctx.fillText(`${factorMeta[yKey].short}${factorMeta[yKey].unit ? ' ('+factorMeta[yKey].unit+')' : ''}`,0,0);ctx.restore();

  const mx = pad.l + (state[xKey]-xd.min)/(xd.max-xd.min)*plotW;
  const my = pad.t + (1-(state[yKey]-yd.min)/(yd.max-yd.min))*plotH;
  ctx.beginPath();ctx.arc(mx,my,8,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();ctx.lineWidth=3;ctx.strokeStyle='#10202a';ctx.stroke();

  document.getElementById('plane-min').textContent = `${min.toFixed(2)} MPa`;
  document.getElementById('plane-max').textContent = `${max.toFixed(2)} MPa`;
  document.getElementById('plane-current').textContent = `${predict(state).toFixed(2)} MPa`;
  document.getElementById('surface-title').textContent = `${factorMeta[xKey].short} × ${factorMeta[yKey].short} interaction`;
  document.getElementById('surface-insight').textContent = pairInsights[normalizedPairKey(xKey,yKey)] || 'The selected factor pair shows the local RSM interaction while all other variables remain fixed at the current predictor values.';
}

function formatAxis(v,key){
  if(key==='wb' || key==='sp') return v.toFixed(2);
  return v.toFixed(0);
}

function colorScale(t) {
  const stops = [
    [23,63,107],[45,124,145],[33,183,155],[230,195,87],[220,127,48]
  ];
  const x = Math.max(0,Math.min(.9999,t))*(stops.length-1);
  const i=Math.floor(x), f=x-i;
  const a=stops[i], b=stops[Math.min(i+1,stops.length-1)];
  const c=a.map((v,k)=>Math.round(v+(b[k]-v)*f));
  return `rgb(${c.join(',')})`;
}

function drawParity() {
  if (!observations.length) return;
  const canvas = document.getElementById('parity-canvas');
  const {ctx,width,height}=fitCanvas(canvas,1.5);
  const pad={l:56,r:20,t:18,b:48}, pw=width-pad.l-pad.r, ph=height-pad.t-pad.b;
  const vals=observations.flatMap(r=>[r.fc28,r.predicted]);
  const min=Math.floor(Math.min(...vals)-1), max=Math.ceil(Math.max(...vals)+1);
  ctx.clearRect(0,0,width,height);ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);
  ctx.strokeStyle='#e0e9eb';ctx.lineWidth=1;
  for(let k=0;k<=5;k++){
    const x=pad.l+pw*k/5,y=pad.t+ph*k/5;
    ctx.beginPath();ctx.moveTo(x,pad.t);ctx.lineTo(x,pad.t+ph);ctx.stroke();
    ctx.beginPath();ctx.moveTo(pad.l,y);ctx.lineTo(pad.l+pw,y);ctx.stroke();
  }
  const mapX=v=>pad.l+(v-min)/(max-min)*pw;
  const mapY=v=>pad.t+ph-(v-min)/(max-min)*ph;
  ctx.strokeStyle='#0a7f78';ctx.lineWidth=2;ctx.setLineDash([6,5]);ctx.beginPath();ctx.moveTo(mapX(min),mapY(min));ctx.lineTo(mapX(max),mapY(max));ctx.stroke();ctx.setLineDash([]);
  observations.forEach(r=>{ctx.beginPath();ctx.arc(mapX(r.fc28),mapY(r.predicted),5,0,Math.PI*2);ctx.fillStyle='rgba(13,53,64,.80)';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=1;ctx.stroke();});
  drawAxes(ctx,width,height,pad,min,max,min,max,'Observed f′c,28 (MPa)','RSM predicted f′c,28 (MPa)');
}

function drawCV() {
  if (!model) return;
  const canvas=document.getElementById('cv-canvas');
  const {ctx,width,height}=fitCanvas(canvas,2.15);
  const pad={l:48,r:18,t:18,b:46}, pw=width-pad.l-pad.r, ph=height-pad.t-pad.b;
  ctx.clearRect(0,0,width,height);ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);
  ctx.strokeStyle='#e1e9eb';
  [0.96,0.97,0.98,0.99,1.0].forEach(v=>{
    const y=pad.t+ph-(v-.96)/.04*ph;
    ctx.beginPath();ctx.moveTo(pad.l,y);ctx.lineTo(pad.l+pw,y);ctx.stroke();
    ctx.fillStyle='#657984';ctx.font='11px system-ui';ctx.textAlign='right';ctx.fillText(v.toFixed(2),pad.l-8,y+4);
  });
  const folds=model.cvFolds, gap=18, bw=(pw-gap*(folds.length+1))/folds.length;
  folds.forEach((f,i)=>{
    const x=pad.l+gap+i*(bw+gap), h=Math.max(0,(f.r2-.96)/.04*ph), y=pad.t+ph-h;
    const grad=ctx.createLinearGradient(0,y,0,pad.t+ph);grad.addColorStop(0,'#14a79d');grad.addColorStop(1,'#0a7f78');ctx.fillStyle=grad;ctx.fillRect(x,y,bw,h);
    ctx.fillStyle='#10202a';ctx.font='700 12px system-ui';ctx.textAlign='center';ctx.fillText(f.r2.toFixed(4),x+bw/2,y-7);
    ctx.fillStyle='#657984';ctx.font='12px system-ui';ctx.fillText(`Fold ${f.fold}`,x+bw/2,pad.t+ph+22);
  });
  ctx.fillStyle='#435861';ctx.font='600 12px system-ui';ctx.textAlign='center';ctx.fillText('Out-of-fold R² by validation fold',pad.l+pw/2,height-9);
}

function drawAxes(ctx,width,height,pad,xmin,xmax,ymin,ymax,xlabel,ylabel){
  const pw=width-pad.l-pad.r,ph=height-pad.t-pad.b;
  ctx.strokeStyle='#405761';ctx.lineWidth=1.2;ctx.beginPath();ctx.moveTo(pad.l,pad.t);ctx.lineTo(pad.l,pad.t+ph);ctx.lineTo(pad.l+pw,pad.t+ph);ctx.stroke();
  ctx.fillStyle='#657984';ctx.font='11px system-ui';
  for(let k=0;k<=5;k++){
    const xv=xmin+(xmax-xmin)*k/5, x=pad.l+pw*k/5;ctx.textAlign='center';ctx.fillText(xv.toFixed(0),x,pad.t+ph+18);
    const yv=ymax-(ymax-ymin)*k/5, y=pad.t+ph*k/5;ctx.textAlign='right';ctx.fillText(yv.toFixed(0),pad.l-8,y+4);
  }
  ctx.fillStyle='#334b55';ctx.font='600 12px system-ui';ctx.textAlign='center';ctx.fillText(xlabel,pad.l+pw/2,height-8);
  ctx.save();ctx.translate(14,pad.t+ph/2);ctx.rotate(-Math.PI/2);ctx.fillText(ylabel,0,0);ctx.restore();
}

function buildAnovaBars(){
  const host=document.getElementById('anova-bars');
  const max=Math.max(...model.anovaF.map(d=>Math.log10(d.f+1)));
  const sorted=[...model.anovaF].sort((a,b)=>b.f-a.f);
  host.innerHTML=sorted.map(d=>{
    const w=Math.max(1,Math.log10(d.f+1)/max*100);
    return `<div class="bar-row"><span class="bar-label">${d.term}</span><div class="bar-track"><div class="bar-fill" style="width:${w}%"></div></div><span class="bar-value">${formatF(d.f)}</span></div>`;
  }).join('');
}
function formatF(v){return v>=1000?v.toFixed(0):v>=10?v.toFixed(1):v.toFixed(2)}

function buildSweetRanges(){
  const host=document.getElementById('sweet-ranges');
  const keys=['wb','lwa','scm','sp'];
  host.innerHTML=keys.map(key=>{
    const s=model.sweetSpot[key], d=getDef(key), meta=factorMeta[key];
    const left=(s.p05-d.min)/(d.max-d.min)*100, width=(s.p95-s.p05)/(d.max-d.min)*100;
    const digits=key==='wb'||key==='sp'?4:2;
    return `<div class="range-item"><span class="name">${meta.short}</span><div class="track"><span style="left:${left}%;width:${width}%"></span></div><span class="value">${s.p05.toFixed(digits)}–${s.p95.toFixed(digits)}</span></div>`;
  }).join('');
}

function buildConfirmationTable(){
  const tbody=document.querySelector('#confirmation-table tbody');
  tbody.innerHTML=model.confirmation.map(r=>`<tr><td>${r.mix}</td><td>${r.wb.toFixed(4)}</td><td>${r.lwa.toFixed(4)}</td><td>${r.scm.toFixed(4)}</td><td>${r.sp.toFixed(4)}</td><td>${r.predicted.toFixed(4)}</td><td>${r.observed.toFixed(4)}</td><td>${r.residual.toFixed(2)}</td></tr>`).join('');
}

function bindDataTools(){
  document.getElementById('data-search').addEventListener('input',renderDataTable);
  document.getElementById('strength-filter').addEventListener('change',renderDataTable);
  document.querySelectorAll('#data-table th[data-key]').forEach(th=>th.addEventListener('click',()=>{
    const key=th.dataset.key;
    if(sortState.key===key) sortState.direction*=-1; else sortState={key,direction:1};
    renderDataTable();
  }));
  document.getElementById('download-csv').addEventListener('click',downloadCSV);
}

function filteredRows(){
  const q=document.getElementById('data-search').value.trim().toLowerCase();
  const minStrength=Number(document.getElementById('strength-filter').value||0);
  const rows=observations.filter(r=>r.fc28>=minStrength && (!q || Object.values(r).join(' ').toLowerCase().includes(q)));
  rows.sort((a,b)=>{
    const av=a[sortState.key],bv=b[sortState.key];
    return (av<bv?-1:av>bv?1:0)*sortState.direction;
  });
  return rows;
}

function renderDataTable(){
  if(!observations.length) return;
  const rows=filteredRows();
  const tbody=document.querySelector('#data-table tbody');
  tbody.innerHTML=rows.map(r=>`<tr><td>Run ${r.run}</td><td>${r.wb.toFixed(3)}</td><td>${r.lwa.toFixed(1)}</td><td>${r.scm.toFixed(1)}</td><td>${r.sp.toFixed(2)}</td><td>${r.waterAbsorption.toFixed(2)}</td><td>${r.fc7.toFixed(2)}</td><td>${r.fc14.toFixed(2)}</td><td><strong>${r.fc28.toFixed(2)}</strong></td><td>${r.predicted.toFixed(2)}</td><td>${r.cvPredicted.toFixed(2)}</td></tr>`).join('');
  document.getElementById('row-count').textContent=`${rows.length} run${rows.length===1?'':'s'} shown`;
}

function downloadCSV(){
  const rows=filteredRows();
  const cols=['run','wb','lwa','scm','sp','waterAbsorption','fc7','fc14','fc28','predicted','residual','cvFold','cvPredicted'];
  const csv=[cols.join(','),...rows.map(r=>cols.map(c=>r[c]).join(','))].join('\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download='ULWC_RSM_dataset.csv';document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
}
