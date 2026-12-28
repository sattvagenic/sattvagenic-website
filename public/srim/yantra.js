/* The yantra, laid out in centimetres around the point between the brows, and the timing of the whole piece. */
const Yantra = (() => {
const V = CANON.v, BY = 4.6;                 // BY: height of the point between the brows
const clamp = (x,a=0,b=1) => Math.min(b, Math.max(a, x));
const ramp = (x,a,b) => { const t = clamp((x-a)/(b-a)); return t*t*(3-2*t); };
const lin = (x,a,b) => clamp((x-a)/(b-a));

/* fit: standard face (x,y,z,1) -> landmark positions, by least squares */
const FIT = (() => {
  const A = Array.from({length:4}, () => new Float64Array(8)), row = v => [v[0],v[1],v[2],1];
  for (const v of V){ const r = row(v); for (let i=0;i<4;i++) for (let j=0;j<4;j++) A[i][j] += r[i]*r[j]; }
  for (let i=0;i<4;i++) A[i][4+i] = 1;
  for (let i=0;i<4;i++){ const d = A[i][i]; for (let j=0;j<8;j++) A[i][j] /= d; for (let k=0;k<4;k++) if (k!==i){ const m = A[k][i]; for (let j=0;j<8;j++) A[k][j] -= m*A[i][j]; } }
  return V.map(v => { const r = row(v); return [0,1,2,3].map(i => A[i][4]*r[0]+A[i][5]*r[1]+A[i][6]*r[2]+A[i][7]); });
})();
function fit(L){                                          // L: Float32Array of 468 x,y pairs
  const M = new Float64Array(8);
  for (let n=0;n<468;n++) for (let i=0;i<4;i++){ M[i] += FIT[n][i]*L[n*2]; M[4+i] += FIT[n][i]*L[n*2+1]; }
  return M;
}

/* ---- the yantra is flat and hangs still, like lines cut into the glass; the face moves behind it ---- */
const pol = (r,a) => [Math.sin(a)*r, Math.cos(a)*r], TAU = Math.PI*2;
const shut = p => [...p, p[0]];
const tri = (r,up) => { const o = up ? 0 : Math.PI; return shut([0,1,2].map(k => pol(r, o+k*TAU/3))); };
const ring = r => Array.from({length:97}, (_,k) => pol(r, k*TAU/96));
const RIN = 9.35, ROUT = 13.5;
function petal(k, inset){                                 // half-outlines rising from the base to the tip
  const c = k*TAU/8, h = Math.PI/8, L = [], R = [], r0 = RIN+inset*.45, r1 = ROUT-inset*1.5;
  for (let i=0;i<=22;i++){ const t = i/22, w = h*Math.pow(1-t,.56)*(1+.56*t-.12*t*t)*(1-inset*.3), r = r0+(r1-r0)*(t*.74+.26*t*t*t); L.push(pol(r,c-w)); R.push(pol(r,c+w)); }
  return [L, R];
}
const EIGHT = [0,1,2,3,4,5,6,7];
function gates(s){ const g = 2.7, o = 1.05, w = 4.3, q = [[-s,s],[-g,s],[-g,s+o],[-w,s+o],[-w,s+o*2],[w,s+o*2],[w,s+o],[g,s+o],[g,s]], all = []; for (let k=0;k<4;k++){ const c = [1,0,-1,0][k], n = [0,1,0,-1][k]; for (const [x,y] of q) all.push([x*c+y*n, -x*n+y*c]); } return shut(all); }
/* inside to outside: a to b is when each part is drawn, in the yantra's own progress; w its line width in cm */
const PARTS = [
  { a:.02, b:.14, w:.10, l:[tri(3.1,false)], fill:.06 },
  { a:.07, b:.17, w:.045, l:[tri(2.45,false)] },
  { a:.12, b:.32, w:.14, l:[tri(9,false)], fill:.03 },
  { a:.18, b:.36, w:.045, l:[tri(8.1,false)] },
  { a:.28, b:.46, w:.10, l:[tri(9,true)] },
  { a:.44, b:.56, w:.10, l:[ring(9), ring(RIN)] },
  { a:.52, b:.70, w:.10, l:EIGHT.flatMap(k => petal(k,0)), pairs:true },
  { a:.60, b:.76, w:.045, l:EIGHT.flatMap(k => petal(k,1)) },
  { a:.68, b:.78, w:.04, l:EIGHT.map(k => [pol(RIN+.5,k*TAU/8), pol(ROUT-2.1,k*TAU/8)]) },
  { a:.72, b:.82, w:.08, l:[ring(13.8), ring(14.15)] },
  { a:.80, b:1, w:.09, l:[gates(14.9)] },
  { a:.83, b:1, w:.045, l:[gates(15.3)] },
  { a:.86, b:1, w:.09, l:[gates(15.7)] }
];
/* colour of the line work: sapphire, through rose, to gold */
const HUES = [[0,60,112,255],[.45,96,120,255],[.62,214,120,170],[.8,255,190,104],[1,255,212,136]];
function hue(q){ let i = 1; while (i < HUES.length-1 && q > HUES[i][0]) i++; const a = HUES[i-1], b = HUES[i], t = clamp((q-a[0])/(b[0]-a[0])); return [1,2,3].map(k => a[k]+(b[k]-a[k])*t); }
const css = (c,a) => `rgba(${c[0]|0},${c[1]|0},${c[2]|0},${a})`;

/* view: { tx, ty, K } centre and pixels per cm. s: { q colour, y yantra 0-1, bindu, near, breath, dim } */
function draw(g, view, s){
  const K = view.K, flat = p => [view.tx+p[0]*K, view.ty-p[1]*K], c = hue(s.q), dim = s.dim ?? 1;
  const path = (P, f=1) => { const n = (P.length-1)*f, k = Math.floor(n); g.beginPath(); g.moveTo(P[0][0],P[0][1]); for (let i=1;i<=k;i++) g.lineTo(P[i][0],P[i][1]); if (n > k && P[k+1]) g.lineTo(P[k][0]+(P[k+1][0]-P[k][0])*(n-k), P[k][1]+(P[k+1][1]-P[k][1])*(n-k)); };
  const glow = (w,a) => { g.strokeStyle = css(c, a*.09); g.lineWidth = Math.max(1,w*K*8); g.stroke(); g.strokeStyle = css(c, a*.2); g.lineWidth = Math.max(1,w*K*3.4); g.stroke(); g.strokeStyle = css(c.map(v => v+(255-v)*.35), a*.95); g.lineWidth = Math.max(1,w*K); g.stroke(); };
  g.lineJoin = g.lineCap = 'round'; g.globalCompositeOperation = 'lighter';
  for (const P of PARTS){
    const f = lin(s.y, P.a, P.b); if (f <= 0) continue;
    const a = (.6+.4*s.breath)*Math.min(1,f*3)*dim;
    P.l.forEach((l,i) => {
      const pts = l.map(flat); path(pts, f);
      if (P.fill && f >= 1){ g.fillStyle = css(c, P.fill*(.6+s.breath)*dim); g.fill(); }
      glow(P.w, a);
      if (P.pairs && i%2 && f >= 1){ const k = g.createRadialGradient(view.tx,view.ty,RIN*K,view.tx,view.ty,ROUT*K); k.addColorStop(0, css(c,.02)); k.addColorStop(1, css(c,.17*(.5+s.breath)*dim)); path([...P.l[i-1].map(flat), ...[...pts].reverse()]); g.fillStyle = k; g.fill(); }
    });
  }
  if (s.bindu > 0){
    const R = (.3+.14*s.breath)*K*4.2, a = s.bindu*(s.near ?? 1), k = g.createRadialGradient(view.tx,view.ty,0,view.tx,view.ty,R);
    k.addColorStop(0, css([255,255,255],a)); k.addColorStop(.16, css(c.map(v => v+(255-v)*.5),a)); k.addColorStop(.3, css(c,a*.42)); k.addColorStop(1, css(c,0));
    g.fillStyle = k; g.beginPath(); g.arc(view.tx,view.ty,R,0,TAU); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
}

/* a still, frontal standard face, for the preview and for when no face is found */
function still(w,h,span){ const k = w*span/15.3, L = new Float32Array(936); V.forEach((v,i) => { L[i*2] = w/2-v[0]*k; L[i*2+1] = h*.42-(v[1]-BY)*k; }); return L; }
/* where the session has got to: p = repetitions done 0-1, e = seconds since the last one */
/* a short round gives each part a bigger share, so the goddess always takes her time: about 10 repetitions of 27, 16 of 54, 22 of 108 */
function stage(p, e, total=108){
  const s = clamp(Math.log2(total/27)/2), m = (a,b) => a+(b-a)*s, out = ramp(e,9,18), from = m(.62,.795);
  return {
    q: lin(p,.08,m(.68,.88)), y: lin(p,.02,m(.36,.5))*(e > 0 ? 1-out : 1), bindu: 1-ramp(e,18,21),
    light: ramp(p,m(.25,.38),m(.47,.62)),                 // first only a light, growing
    focus: lin(p,m(.33,.48),m(.68,.83)),                  // then it gathers into a face
    paint: lin(p,from,.99)*(1-lin(e,6,16)),               // then the goddess is painted on, and flakes away
    closer: ramp(p,m(.3,.46),.95), nat: ramp(e,9,18)
  };
}
return { draw, fit, still, stage, ramp, lin, clamp, hue, BY };
})();
