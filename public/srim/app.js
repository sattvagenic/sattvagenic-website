{
const $ = id => document.getElementById(id), { ramp, clamp } = Yantra;
const store = { get(k){ try { return localStorage.getItem(k) } catch { return null } }, set(k,v){ try { localStorage.setItem(k,v) } catch {} }, del(k){ try { localStorage.removeItem(k) } catch {} } };
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;

/* ---------- hearing: one count per sustained sound, re-armed by a dip or a silence ---------- */
function makeEar(){
  const e = { floor:.002, env:0, armed:true, low:0, held:0, quiet:0, peak:0, since:9, swell:0, cal:[], ready:false };
  e.step = (rms, dt, sens) => {
    if (!e.ready){
      e.cal.push(rms); e.calT = (e.calT || 0) + dt;
      if (e.calT >= 3){ const s = e.cal.sort((a,b) => a-b); e.floor = Math.max(.0004, s[s.length>>1]); e.env = e.low = e.floor; e.ready = true; }
      return false;
    }
    e.env += (rms - e.env) * (1 - Math.exp(-dt / (rms > e.env ? .03 : .08)));
    e.since += dt;
    const on = Math.max(.004, e.floor * 3.2) * sens, off = on * .6;
    e.swell = clamp((e.env - off) / (on * 5));
    if (e.armed){
      e.low = Math.min(e.low, e.env);
      if (e.env > on && e.env > e.low * 1.8) e.held += dt; else e.held = Math.max(0, e.held - dt * 2);
      if (e.env < off) e.floor += (e.env - e.floor) * dt * .15;
      if (e.held > .22 && e.since > .6){ e.armed = false; e.held = 0; e.quiet = 0; e.peak = e.env; e.since = 0; return true; }
    } else {
      e.peak = Math.max(e.peak, e.env);
      if (e.env < off || e.env < e.peak * .35) e.quiet += dt; else e.quiet = 0;
      if (e.quiet > .14){ e.armed = true; e.low = e.env; e.held = 0; }
    }
    return false;
  };
  return e;
}

/* ---------- face tracker (MediaPipe Face Mesh, served with this page) ---------- */
const face = { ok:false, failed:false, busy:false, seen:0, lost:true, raw:null, cost:60, next:0 };
let mesh = null; const small = document.createElement('canvas'), sg = small.getContext('2d', { willReadFrequently:true });
function loadTracker(){
  const s = document.createElement('script'); s.src = 'fm/face_mesh.js';
  const d = document.createElement('script'); d.src = 'fm/face_mesh_data.js'; d.onerror = () => trackerFailed(); d.onload = () => document.body.append(s);
  s.onerror = () => trackerFailed();
  s.onload = async () => {
    try {
      const get = window.fetch; window.fetch = (u, o) => String(u).endsWith('face_mesh.binarypb') ? Promise.resolve(new Response(FACE_MESH_DATA.graph())) : get.call(window, u, o);
      mesh = new FaceMesh({ locateFile: f => new URL('fm/' + f, document.baseURI).href });
      mesh.setOptions({ maxNumFaces:1, refineLandmarks:false, selfieMode:false, minDetectionConfidence:.4, minTrackingConfidence:.4 });
      mesh.onResults(r => { const f = r.multiFaceLandmarks && r.multiFaceLandmarks[0]; if (f && believable(f)){ face.raw = f; face.seen = performance.now(); } });
      await mesh.initialize();
      small.width = small.height = 64; sg.fillRect(0,0,64,64); await mesh.send({ image:small });   // warm up
      window.fetch = get; FACE_MESH_DATA.done();
      face.ok = true; $('track').textContent = 'Face tracker ready.';
    } catch (err) { console.warn(err); trackerFailed(); }
  };
  document.body.append(d);
}
/* in poor light the tracker guesses: a face that suddenly jumps or changes size is ignored unless it keeps saying so */
let odd = 0;
function believable(f){
  const was = face.raw; if (!was || performance.now() - face.seen > 4000){ odd = 0; return true; }
  const span = q => Math.hypot(q[10].x-q[152].x, q[10].y-q[152].y) + Math.hypot(q[234].x-q[454].x, q[234].y-q[454].y), a = span(was), b = span(f), jump = Math.hypot(f[168].x-was[168].x, f[168].y-was[168].y) / a;
  if (Math.abs(Math.log(b/a)) < .16 && jump < .16){ odd = 0; return true; }
  if (++odd > 5){ odd = 0; return true; } return false;
}
function trackerFailed(){ face.failed = true; $('track').textContent = 'The face tracker didn’t load. It still works: keep your brow on the point of light.'; }

/* ---------- the camera picture: a light, then a face, then your face ---------- */
const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
const FS = `#extension GL_EXT_shader_texture_lod : enable
precision highp float;uniform sampler2D t,sm;uniform vec2 res,vid,c,tg,fc,fr;uniform float S,dpr,light,focus,sig,lod,lam,nat,vis,grey;uniform vec3 hue;
vec2 uvOf(vec2 p){vec2 v=(p-tg)/S+c;return vec2(1.-v.x/vid.x,v.y/vid.y);}
float inside(vec2 u){vec2 s=smoothstep(vec2(-.02),vec2(.02),u)*smoothstep(vec2(-.02),vec2(.02),1.-u);return s.x*s.y;}
vec3 low(vec2 u){
#ifdef GL_EXT_shader_texture_lod
return texture2DLodEXT(sm,u,lod).rgb;
#else
return texture2D(sm,u,lod-lam).rgb;
#endif
}
void main(){vec2 p=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y)/dpr,u=uvOf(p);
vec3 m=vec3(0.);
if(focus<.999){float w=0.;for(int i=0;i<16;i++){float f=float(i)+.5,r=1.9*sqrt(f/16.),a=f*2.39996,g=exp(-r*r*.5);vec2 q=u+vec2(cos(a),sin(a))*r*sig/vid;m+=low(clamp(q,0.,1.))*g;w+=g;}m/=w;}
float near=smoothstep(.93,1.,focus);
if(near>0.){vec2 a=clamp(u,0.,1.),o=1.6/vid;vec3 h=texture2D(t,a).rgb;if(grey>.02)h=mix(h,(h+texture2D(t,a+o).rgb+texture2D(t,a-o).rgb+texture2D(t,a+vec2(o.x,-o.y)).rgb+texture2D(t,a+vec2(-o.x,o.y)).rgb+texture2D(t,a+vec2(2.*o.x,0.)).rgb+texture2D(t,a-vec2(2.*o.x,0.)).rgb+texture2D(t,a+vec2(0.,2.*o.y)).rgb+texture2D(t,a-vec2(0.,2.*o.y)).rgb)/9.,min(1.,grey*2.));m=mix(m,h,near);}
vec2 d=(p-fc)/fr;float R=length(d),k=(1.-smoothstep(mix(.05,.62,smoothstep(0.,.6,focus)),1.12,R))*mix(1.,inside(u),smoothstep(.2,.6,focus));
float v=clamp(dot(m,vec3(.32,.56,.12))*1.1,0.,1.);
float ball=exp(-dot(d,d)*mix(9.,2.4,light));                  // only light: the same for everyone
float seen=smoothstep(.03,.9,v);
float e=mix(ball*.95,seen,smoothstep(.02,.5,focus)*vis)*light;
vec3 duo=mix(hue*e,vec3(1.),e*e*.42*e);
vec3 n=clamp(mix(m,vec3(1.04,.98,.9)*dot(m,vec3(.32,.56,.12)),grey)*1.08,0.,1.);
gl_FragColor=vec4(mix(duo,n,nat*vis)*k,1.);}`;

/* the painted goddess, laid over the face point by point so she moves as you do */
const VG = 'attribute vec2 a,b;uniform vec2 res;varying vec2 u;void main(){u=b;gl_Position=vec4(a.x/res.x*2.-1.,1.-a.y/res.y*2.,0.,1.);}';
const FG = `precision highp float;uniform sampler2D pic,zone,eye;uniform float t,skin;varying vec2 u;
void main(){vec4 z=texture2D(zone,u);vec3 c=texture2D(pic,u).rgb;float a=z.r*(1.-z.g*(1.-skin)*(1.-.97*texture2D(eye,u).g)),k=t*1.1-.05;
float on=smoothstep(z.b-.012,z.b+.012,k),fresh=smoothstep(z.b,z.b+.055,k);
c=mix(vec3(.86,.77,.62),c,mix(.45,1.,fresh));a*=on;gl_FragColor=vec4(c*a,a);}`;

/* grain: average each new camera frame into the last ones wherever the picture is holding still */
const FA = `precision highp float;uniform sampler2D n,o;uniform vec2 px;uniform float first,blk,g,least;varying vec2 u;
vec3 N(vec2 q){return clamp((texture2D(n,q).rgb-blk)*g,0.,1.);}
void main(){vec3 a=N(u),b=texture2D(o,u).rgb;vec2 h=px*2.5;
vec3 d=a+N(u+h)+N(u-h)+N(u+vec2(h.x,-h.y))+N(u+vec2(-h.x,h.y));
d-=b+texture2D(o,u+h).rgb+texture2D(o,u-h).rgb+texture2D(o,u+vec2(h.x,-h.y)).rgb+texture2D(o,u+vec2(-h.x,h.y)).rgb;
float m=dot(abs(d),vec3(.0667)),w=.16/least*(1.+20.*(.16-least));gl_FragColor=vec4(mix(b,a,max(first,mix(least,1.,smoothstep(.018*w,.075*w,m)))),1.);}`;
const VA = 'attribute vec2 a;varying vec2 u;void main(){u=a*.5+.5;gl_Position=vec4(a,0.,1.);}';
const FC = 'precision mediump float;uniform sampler2D n;varying vec2 u;void main(){gl_FragColor=vec4(texture2D(n,u).rgb,1.);}';
let gl, U = {}, A = {}, C = {}, D = {}, tex, show, blend, copy, paint, small2, quad, mesh2, artReady = false, pp = [], turn = 0, seenTime = -1;
function program(vs, fs, names, into){
  const p = gl.createProgram(); for (const [k,t] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){ const h = gl.createShader(k); gl.shaderSource(h,t); gl.compileShader(h); if (!gl.getShaderParameter(h,gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(h)); gl.attachShader(p,h); }
  gl.bindAttribLocation(p,0,'a'); gl.bindAttribLocation(p,1,'b'); gl.linkProgram(p); for (const n of names) into[n] = gl.getUniformLocation(p,n); return p;
}
function texture(){ const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,t); for (const [k,v] of [[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE],[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D,k,v); return t; }
function setupGL(){
  if (gl) return; gl = $('gl').getContext('webgl', { alpha:false, antialias:false }); if (!gl) return;
  gl.getExtension('EXT_shader_texture_lod');
  show = program(VS, FS, ['t','sm','res','vid','c','tg','fc','fr','S','dpr','light','focus','sig','lod','lam','nat','vis','grey','hue'], U);
  copy = program(VA, FC, ['n'], C); paint = program(VG, FG, ['res','pic','zone','eye','t','skin'], D);
  blend = program(VA, FA, ['n','o','px','first','blk','g','least'], A);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad = gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
  small2 = { t:texture(), f:gl.createFramebuffer() }; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.bindFramebuffer(gl.FRAMEBUFFER, small2.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, small2.t, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  loadArt();
  tex = texture(); pp = [0,1].map(() => ({ t:texture(), f:gl.createFramebuffer(), w:0, h:0 }));
}
function takeFrame(vw, vh){                              // only when the camera has a new picture
  if (cam.readyState < 2 || cam.currentTime === seenTime) return; seenTime = cam.currentTime;
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, cam);
  let first = 0; for (const b of pp) if (b.w !== vw || b.h !== vh){ first = 1; b.w = vw; b.h = vh; gl.bindTexture(gl.TEXTURE_2D, b.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, vw, vh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, b.t, 0); }
  const from = pp[turn], to = pp[turn = 1 - turn];
  gl.useProgram(blend); gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.viewport(0, 0, vw, vh);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, from.t);
  gl.uniform1i(A.n, 0); gl.uniform1i(A.o, 1); gl.uniform2f(A.px, 1/vw, 1/vh); gl.uniform1f(A.first, first); gl.uniform1f(A.blk, level.blk); gl.uniform1f(A.g, level.g); gl.uniform1f(A.least, .16 - .08 * ramp(level.g,2.5,9)); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.useProgram(copy); gl.bindFramebuffer(gl.FRAMEBUFFER, small2.f); gl.viewport(0, 0, 256, 256); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, to.t); gl.uniform1i(C.n, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, small2.t); gl.generateMipmap(gl.TEXTURE_2D);
}

/* the painting's own points -> the face's points; everything around the face follows the same move, eased outwards */
const P = GODDESS.p, NP = P.length, EDGE = GODDESS.edge, at = new Float32Array(NP*2);
const FITP = (() => { const s = [0,0,0,0,0]; for (let i=0;i<468;i++){ const [x,y] = P[i]; s[0]+=x*x; s[1]+=x*y; s[2]+=y*y; s[3]+=x; s[4]+=y; } const m = [[s[0],s[1],s[3]],[s[1],s[2],s[4]],[s[3],s[4],468]], q = (a,b,c,d) => m[a][c]*m[b][d]-m[a][d]*m[b][c], det = m[0][0]*q(1,2,1,2)-m[0][1]*q(1,2,0,2)+m[0][2]*q(1,2,0,1), inv = [[q(1,2,1,2),-q(0,2,1,2),q(0,1,1,2)],[-q(1,2,0,2),q(0,2,0,2),-q(0,1,0,2)],[q(1,2,0,1),-q(0,2,0,1),q(0,1,0,1)]].map(r => r.map(v => v/det)); return P.slice(0,468).map(([x,y]) => inv.map(r => r[0]*x+r[1]*y+r[2])); })();
const PULL = P.slice(468).map(([x,y]) => { let far = 1e9; const w = EDGE.map(i => { const d = Math.hypot(P[i][0]-x, P[i][1]-y); far = Math.min(far, d); return 1/(d*d+4); }), s = w.reduce((a,b) => a+b, 0), ease = Math.exp(-Math.pow(far/230,2)); return w.map(v => v/s*ease); });
/* her painted eyes keep their own half-closed shape: they ride on the brows and cheeks, and ignore the viewer's lids */
const LIDS = [
  { free:[7,163,144,145,153,154,155,173,157,158,159,160,161,246,130,25,110,24,23,22,26,112,243,190,56,28,27,29,30,247], hang:[33,133,226,31,228,229,230,231,232,233,244,189,221,222,223,224,225,113] },
  { free:[249,390,373,374,380,381,382,398,384,385,386,387,388,466,359,255,339,254,253,252,256,341,463,414,286,258,257,259,260,467], hang:[263,362,446,261,448,449,450,451,452,453,464,413,441,442,443,444,445,342] }
].map(o => ({ hang:o.hang, free:o.free.map(i => { const w = o.hang.map(k => 1/(Math.pow(P[k][0]-P[i][0],2)+Math.pow(P[k][1]-P[i][1],2)+60)), s = w.reduce((a,b) => a+b, 0); return [i, w.map(v => v/s)]; }) }));
function placeGoddess(L, vw){                            // fills `at` with camera-picture positions
  const m = [0,0,0,0,0,0]; for (let i=0;i<468;i++) for (let k=0;k<3;k++){ m[k] += FITP[i][k]*L[i*2]; m[3+k] += FITP[i][k]*L[i*2+1]; }
  const X = p => m[0]*p[0]+m[1]*p[1]+m[2], Y = p => m[3]*p[0]+m[4]*p[1]+m[5];
  for (let i=0;i<468;i++){ at[i*2] = L[i*2]; at[i*2+1] = L[i*2+1]; }
  const ex = EDGE.map(i => L[i*2]-X(P[i])), ey = EDGE.map(i => L[i*2+1]-Y(P[i]));
  for (const o of LIDS) for (const [i,w] of o.free){ let dx = 0, dy = 0; o.hang.forEach((k,n) => { dx += w[n]*(L[k*2]-X(P[k])); dy += w[n]*(L[k*2+1]-Y(P[k])); }); at[i*2] = X(P[i])+dx; at[i*2+1] = Y(P[i])+dy; }
  for (let j=468;j<NP;j++){ let dx = 0, dy = 0; const w = PULL[j-468]; for (let k=0;k<w.length;k++){ dx += w[k]*ex[k]; dy += w[k]*ey[k]; } at[j*2] = X(P[j])+dx; at[j*2+1] = Y(P[j])+dy; }
}
function loadArt(){
  if (artReady) return; const tris = new Uint16Array([...CANON.f.flat(), ...GODDESS.around.flat()]), uv = new Float32Array(P.flatMap(([x,y]) => [x/GODDESS.w, y/GODDESS.h]));
  mesh2 = { n:tris.length, pos:gl.createBuffer(), uv:gl.createBuffer(), ix:gl.createBuffer(), pic:texture(), zone:texture(), eye:texture() };
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh2.uv); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh2.ix); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tris, gl.STATIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  Promise.all([['goddess.jpg','pic'],['goddess-zones.png','zone'],['goddess-eyes.png','eye']].map(async ([src,k]) => { const b = await (await fetch(src)).blob(), im = await createImageBitmap(b, { colorSpaceConversion:'none' }).catch(() => createImageBitmap(b)); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, mesh2[k]); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, im); })).then(() => artReady = true).catch(err => console.warn(err));
}
function paintGoddess(W, H, t){
  if (!artReady || t <= 0) return; const pos = new Float32Array(NP*2); for (let i=0;i<NP;i++){ pos[i*2] = (at[i*2]-view.cx)*view.S+view.tx; pos[i*2+1] = (at[i*2+1]-view.cy)*view.S+view.ty; }
  gl.useProgram(paint); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh2.pos); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW); gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0); gl.bindBuffer(gl.ARRAY_BUFFER, mesh2.uv); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1,2,gl.FLOAT,false,0,0);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, mesh2.pic); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, mesh2.zone); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, mesh2.eye); gl.uniform1i(D.pic, 0); gl.uniform1i(D.zone, 1); gl.uniform1i(D.eye, 2); gl.uniform2f(D.res, W, H); gl.uniform1f(D.t, t); gl.uniform1f(D.skin, .3 + .44 * ramp(t,.3,1));   // a little more paint around her own eyes, so they sit in one skin
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh2.ix); gl.drawElements(gl.TRIANGLES, mesh2.n, gl.UNSIGNED_SHORT, 0);
  gl.disable(gl.BLEND); gl.disableVertexAttribArray(1); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0); gl.activeTexture(gl.TEXTURE0);
}
/* flecks of paint, falling as she leaves */
let flecks = [], lastT = 0;
function shed(t, dt, g, H){
  const k = t*1.1-.05, j = lastT*1.1-.05;
  if (!calm && doneAt && t < lastT) for (let i=0;i<NP;i++){ const o = GODDESS.order[i]; if (o >= 0 && o <= j && o > k) for (let c=0;c<(i < 468 ? 1 : 4);c++) flecks.push({ x:(at[i*2]-view.cx)*view.S+view.tx+(Math.random()-.5)*view.K*2.4, y:(at[i*2+1]-view.cy)*view.S+view.ty+(Math.random()-.5)*view.K*2.4, vx:(Math.random()-.5)*9, vy:4+Math.random()*10, r:view.K*(.06+Math.random()*.17), a:Math.random()*6, s:(Math.random()-.5)*3, life:1, fade:.28+Math.random()*.25, c:'#'+GODDESS.col[i] }); }
  lastT = t;
  for (const f of flecks){ f.vy += 26*dt; f.vx += Math.sin(f.a*2)*5*dt; f.x += f.vx*dt; f.y += f.vy*dt; f.a += f.s*dt; f.life -= f.fade*dt; if (f.life <= 0) continue; g.globalAlpha = Math.min(1, f.life*1.6); g.fillStyle = f.c; const c = Math.cos(f.a)*f.r, s = Math.sin(f.a)*f.r; g.beginPath(); g.moveTo(f.x+c,f.y+s); g.lineTo(f.x-s*.7,f.y+c*.7); g.lineTo(f.x-c*.9,f.y-s*.6); g.lineTo(f.x+s*.5,f.y-c); g.fill(); }
  g.globalAlpha = 1; flecks = flecks.filter(f => f.life > 0 && f.y < H+20);
}

/* ---------- choices ---------- */
let total = +(store.get('sy-n') || 108), sens = +(store.get('sm-s') || 50);
if (![27,54,108].includes(total)) total = 108;
$('n-' + total).checked = true; $('sens').value = sens;
$('counts').onchange = ev => { total = +ev.target.value; store.set('sy-n', total); };
store.del('sy-eyes');
$('sens').oninput = ev => { sens = +ev.target.value; store.set('sm-s', sens); };
const sensMul = () => Math.pow(2.5, (50 - sens) / 50);
function note(t){ $('note').textContent = t; $('note').hidden = !t; }
const asked = +(store.get('sy-asked') || 0);           // allowing the camera can reload the page
if (asked && Date.now() - asked < 90000) note('If you allowed the camera and microphone, press Begin again.');
store.del('sy-asked');

/* ---------- the rite ---------- */
const cam = $('cam');
let live = false, tapping = false, n = 0, shown = 0, swell = 0, hold = null, gliding = true, away = 0, near = 1, doneAt = 0, ear, ac, an, buf, stream, lock, last = 0, hideT, L, goal, view, pace = .03, cap = 1.5;
let level, want, bright, stop, stopAt, say, warn, shape, pose, calmL;
function fresh(){ level = { blk:0, g:1.6, vis:1 }; want = { blk:0, g:1.6, vis:1 }; bright = null; stop = 0; stopAt = 0; say = ''; warn = ''; dimFor = 0; shape = pose = null; calmL = new Float32Array(936); odd = 0; }
let dimFor = 0; fresh();

async function open(tap){
  store.set('sy-asked', Date.now());
  const audio = { echoCancellation:false, noiseSuppression:false, autoGainControl:false };
  stream = await navigator.mediaDevices.getUserMedia({ video:{ facingMode:'user', width:{ ideal:1280 }, height:{ ideal:720 } }, ...(tap ? {} : { audio }) });
  store.del('sy-asked');
  cam.srcObject = stream; await cam.play();
  if (!tap){
    ac = new (window.AudioContext || window.webkitAudioContext)(); await ac.resume();
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 85;
    an = ac.createAnalyser(); an.fftSize = 2048; buf = new Float32Array(an.fftSize);
    ac.createMediaStreamSource(stream).connect(hp); hp.connect(an);
  }
}
function close(){ stream?.getTracks().forEach(t => t.stop()); cam.srcObject = null; ac?.close().catch(() => {}); stream = ac = an = null; }
async function awake(){ try { lock = await navigator.wakeLock.request('screen'); } catch { lock = null } }
document.addEventListener('visibilitychange', () => { if (live && !document.hidden) awake(); });

function hint(t){ say = t; tell(); }
function tell(){ const t = warn || say; if (t && $('hint').textContent !== t) $('hint').textContent = t; $('hint').style.opacity = t ? 1 : 0; }
function caution(t){ if (t !== warn){ warn = t; tell(); } }
function reset(){ n = 0; doneAt = 0; ear = makeEar(); hint(tapping ? 'Tap anywhere with each śrīṃ' : 'Stay quiet a moment'); count(); }
function count(){ $('num').textContent = n + ' of ' + total; }
function add(k){
  if (k > 0 && n >= total) return;
  n = Math.max(0, Math.min(total, n + k)); count(); if (n) hint('');
  if (n < total) doneAt = 0; else { doneAt = performance.now(); $('say').textContent = total + ' complete'; }
}
async function begin(tap){
  note(''); tapping = tap;
  try { await open(tap); }
  catch (err){
    close();
    note(err && err.name === 'NotFoundError' ? 'No camera or microphone was found on this device.'
      : 'The camera isn’t available here. If you opened this inside another app, open it in your phone’s own browser instead, such as Chrome or Safari, and allow the camera and microphone.');
    return;
  }
  try { await document.documentElement.requestFullscreen({ navigationUI:'hide' }); } catch {}
  awake(); setupGL();
  $('setup').hidden = true; $('rite').hidden = false; $('senswrap').hidden = tap; $('ctl').hidden = true; $('more').hidden = false;
  fresh(); L = goal = view = null; face.raw = null; face.seen = 0; shown = swell = away = 0; hold = null; gliding = true; near = 1; seenTime = -1; flecks = []; lastT = 0; live = true; last = performance.now(); reset(); requestAnimationFrame(frame);
}
function finish(){
  live = false; close(); lock?.release?.().catch(() => {}); lock = null;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $('rite').hidden = true; $('setup').hidden = false; scrollTo(0,0); requestAnimationFrame(preview);
}
/* how bright the face is: sets the picture's levels, and asks the camera itself to open up when it can */
function measure(now, w, h){
  const f = face.raw, x0 = f ? clamp(f[234].x,0,1)*w|0 : w*.3|0, x1 = f ? clamp(f[454].x,0,1)*w|0 : w*.7|0, y0 = f ? clamp(f[10].y,0,1)*h|0 : h*.25|0, y1 = f ? clamp(f[152].y,0,1)*h|0 : h*.7|0;
  if (x1-x0 < 8 || y1-y0 < 8) return;
  const d = sg.getImageData(x0,y0,x1-x0,y1-y0).data, v = []; for (let i=0;i<d.length;i+=68) v.push(d[i]*.32+d[i+1]*.56+d[i+2]*.12);
  v.sort((a,b) => a-b); const lo = v[v.length*.06|0]/255, hi = v[v.length*.9|0]/255;
  want.blk = Math.min(lo*.75, .12); want.g = clamp(.6 / Math.max(.03, hi-want.blk), .7, 14); want.vis = ramp(hi-lo*.6,.02,.055); bright = hi;
  const cam0 = stream && stream.getVideoTracks()[0], can = cam0 && cam0.getCapabilities && cam0.getCapabilities().exposureCompensation;
  if (can && can.max > 0 && now - stopAt > 1800){ const next = hi < .3 ? Math.min(can.max, stop + can.max/3) : hi > .9 && stop > 0 ? Math.max(0, stop - can.max/3) : stop; if (next !== stop){ stop = next; stopAt = now; cam0.applyConstraints({ advanced:[{ exposureCompensation:stop }] }).catch(() => {}); } }
}
function track(now, vw, vh){
  if (!face.ok || face.busy || now < face.next) return;
  const k = 480 / Math.max(vw, vh), w = Math.round(vw*k), h = Math.round(vh*k);
  if (small.width !== w || small.height !== h){ small.width = w; small.height = h; }
  sg.globalCompositeOperation = 'source-over'; sg.drawImage(cam, 0, 0, w, h); measure(now, w, h);
  sg.globalCompositeOperation = 'lighter'; for (let m = level.g; m > 1.9; m /= 2) sg.drawImage(small, 0, 0);     // a dim picture is brightened before the tracker sees it
  sg.globalCompositeOperation = 'source-over'; face.busy = true; const t0 = performance.now();
  mesh.send({ image:small }).then(() => {
    face.cost += (performance.now() - t0 - face.cost) * .2; face.busy = false; face.next = performance.now() + Math.min(160, face.cost * .7);
  }).catch(err => { console.warn(err); face.busy = false; face.ok = false; });
}
/* the goddess rests on the face without trembling with it. Its shape is learnt slowly; its place, size and tilt have some slack,
   so small movements are ignored and larger ones are followed as a glide */
function settle(M, x, y, p, dt){
  const tilt = Math.atan2(-M[4], -M[0]), sure = !face.lost && want.vis > .3, c = Math.cos(-tilt), s = Math.sin(-tilt), new_ = !pose;
  if (new_){ pose = { x, y, p, a:tilt }; shape = new Float32Array(936); }
  if (sure || new_){
    const k = new_ ? 1 : 1 - Math.exp(-dt / 2); for (let i=0;i<936;i+=2){ const u = (L[i]-x)/p, v = (L[i+1]-y)/p; shape[i] += (u*c-v*s-shape[i])*k; shape[i+1] += (u*s+v*c-shape[i+1])*k; }
    const go = (d, slack, tau) => { const m = Math.abs(d); return m <= slack ? 0 : d * (1-slack/m) * (1 - Math.exp(-dt / tau)); }, dx = x-pose.x, dy = y-pose.y, m = Math.hypot(dx,dy)/pose.p, f = go(m,.45,m > 4 ? .35 : .8)/(m||1);
    pose.x += dx*f; pose.y += dy*f; pose.p *= Math.exp(go(Math.log(p/pose.p),.06,2.5)); pose.a += go(tilt-pose.a,.05,1.1);
  }
  const C = Math.cos(pose.a)*pose.p, S = Math.sin(pose.a)*pose.p; for (let i=0;i<936;i+=2){ calmL[i] = pose.x+shape[i]*C-shape[i+1]*S; calmL[i+1] = pose.y+shape[i]*S+shape[i+1]*C; }
}
function frame(now){
  if (!live) return;
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  if (an){
    an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v;
    const was = ear.ready;
    if (ear.step(Math.sqrt(s / buf.length), dt, sensMul())) add(1);
    if (!was && ear.ready) hint('Begin chanting');
    swell += ((ear.ready ? ear.swell : 0) - swell) * (1 - Math.exp(-dt / .22));
  } else swell *= Math.exp(-dt / .45);
  shown += (n / total - shown) * (1 - Math.exp(-dt / 1.1));

  const vw = cam.videoWidth || 480, vh = cam.videoHeight || 640, box = $('rite'), W = box.clientWidth, H = box.clientHeight;
  track(now, vw, vh);
  /* landmarks, mirrored, eased between tracker results */
  if (face.raw && now - face.seen < 1500){
    if (!goal) goal = new Float32Array(936);
    const f = face.raw; for (let i=0;i<468;i++){ goal[i*2] = (1 - f[i].x) * vw; goal[i*2+1] = f[i].y * vh; }
    face.lost = false;
  } else { face.lost = now - face.seen > 5000; if (!goal) goal = Yantra.still(vw, vh, vw > vh ? .24 : .46); }   // once seen, stay where you were
  if (!L) L = Float32Array.from(goal);
  { let d = 0; for (const i of [10,152,234,454,1]) d += Math.hypot(goal[i*2]-L[i*2], goal[i*2+1]-L[i*2+1]); const size = Math.hypot(goal[468]-goal[908], goal[469]-goal[909]) || 1, a = 1 - Math.exp(-dt * (1.6 + 14 * ramp(d/5/size, .012, .12))); for (let i=0;i<936;i++) L[i] += (goal[i]-L[i]) * a; }
  for (const k of ['blk','g','vis']) level[k] += (want[k] - level[k]) * (1 - Math.exp(-dt / (k === 'vis' ? .8 : 1.6)));     // slow, so a flickering flame doesn't pump
  dimFor = clamp(dimFor + (bright !== null && (bright < .07 || (face.ok && face.lost)) ? dt : -2*dt), 0, 4);
  if (dimFor > 3 && !doneAt) caution(bright < .07 ? 'It’s very dark. Try a brighter light, in front of you.' : 'I can’t find your face. Try a brighter light, in front of you.'); else if (dimFor < 1 || doneAt) caution('');

  /* the yantra hangs still. It settles on the brow once, and only glides after a move that is large and lasts */
  const M = Yantra.fit(L), per = Math.sqrt(Math.abs(M[0]*M[5]-M[1]*M[4])), bx = M[1]*Yantra.BY+M[2]*5.35+M[3], byy = M[5]*Yantra.BY+M[6]*5.35+M[7];
  if (!hold) hold = { x:bx, y:byy, p:per };
  const off = Math.hypot(bx - hold.x, byy - hold.y) / hold.p, grown = Math.abs(Math.log(per / hold.p));   // cm, and how much nearer or further
  away = !gliding && (off > 3 || grown > .2) ? away + dt : 0; if (away > .8) gliding = true;
  if (gliding){ const k = 1 - Math.exp(-dt / 1.1); hold.x += (bx - hold.x) * k; hold.y += (byy - hold.y) * k; hold.p += (per - hold.p) * k; if (off < .35 && grown < .03) gliding = false; }
  near += (1 - .6 * ramp(off, .8, 3) - near) * (1 - Math.exp(-dt / .5));                                    // the point dims as you drift from it
  const e = doneAt ? (now - doneAt) / 1000 : 0, st = Yantra.stage(shown, e, total);
  const K = Math.min(W, H*.62) / (37.5 - 6.9 * st.closer - 7 * ramp(e,9,24));
  view = { cx:hold.x, cy:hold.y, S:K / hold.p, K, tx:W / 2, ty:H * (.40 + .02 * st.closer) };

  settle(M, bx, byy, per, dt);
  const breath = clamp(.35 + swell * .65 + .08 * Math.sin(now / 1400));
  pace += (dt - pace) * .02; if (pace > .055) cap = 1;         // slower phones: draw at a lower resolution
  const dpr = Math.min(cap, devicePixelRatio || 1);
  for (const id of ['gl','ink']){ const c = $(id), w = Math.round(W*dpr), h = Math.round(H*dpr); if (c.width !== w || c.height !== h){ c.width = w; c.height = h; } }
  if (gl){
    takeFrame(vw, vh);
    gl.useProgram(show); gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, small2.t); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pp[turn].t); gl.uniform1i(U.t, 0); gl.uniform1i(U.sm, 1);
    const sx = x => (x - view.cx) * view.S + view.tx, sy = y => (y - view.cy) * view.S + view.ty, h = Yantra.hue(st.q).map(v => v / 255);
    /* blur, from most of a face wide down to nothing, in even steps to the eye */
    const cmv = hold.p, sig = 6 * Math.pow(.022, st.focus) * cmv, texel = Math.max(sig * 256 / vw, sig * 256 / vh);
    gl.uniform2f(U.res, gl.canvas.width, gl.canvas.height); gl.uniform2f(U.vid, vw, vh); gl.uniform2f(U.c, view.cx, view.cy); gl.uniform2f(U.tg, view.tx, view.ty);
    gl.uniform2f(U.fc, sx((calmL[20]+calmL[304])/2), sy((calmL[21]+calmL[305])/2) - K*.4); gl.uniform2f(U.fr, K*12, K*16);
    gl.uniform1f(U.S, view.S); gl.uniform1f(U.dpr, dpr); gl.uniform1f(U.light, clamp(st.light * (.86 + .14 * breath))); gl.uniform1f(U.focus, st.focus); gl.uniform1f(U.sig, sig); gl.uniform1f(U.lod, Math.max(0, Math.log2(Math.max(1e-3, texel * .75)))); gl.uniform1f(U.lam, Math.log2(256 / (Math.min(vw, vh) * view.S * dpr)));
    gl.uniform1f(U.nat, st.nat); gl.uniform1f(U.vis, level.vis); gl.uniform1f(U.grey, .75 * ramp(level.g,4,14)); gl.uniform3f(U.hue, h[0], h[1], h[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (st.paint > 0 || flecks.length){ placeGoddess(calmL); paintGoddess(W, H, st.paint); }
  }
  const g = $('ink').getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,W,H);
  Yantra.draw(g, view, { q:st.q, y:st.y, bindu:st.bindu * (1 - .8 * ramp(st.paint,.1,.5)), near, breath, dim:1 - .72 * ramp(st.paint,.05,.7) });
  shed(st.paint, dt, g, H);
  requestAnimationFrame(frame);
}

/* ---------- set-up picture: the opening only, so what follows stays a surprise ---------- */
function preview(now){
  if (live) return;
  const c = $('pic'), W = c.clientWidth, H = c.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
  if (c.width !== Math.round(W*dpr) || c.height !== Math.round(H*dpr)){ c.width = Math.round(W*dpr); c.height = Math.round(H*dpr); }
  const t = calm ? 12 : (now / 1000 + 6) % 30, p = Math.min(.6, t / 20), fade = calm ? 1 : ramp(t,0,1) * (1 - ramp(t,27,30)), st = Yantra.stage(p, 0), K = Math.min(W, H) / 38;
  st.q = Math.min(1, p * 1.75); const g = c.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,W,H); const h = Yantra.hue(st.q), R = K*18, k = g.createRadialGradient(W/2,H/2+K*2,0,W/2,H/2+K*2,R);
  k.addColorStop(0, `rgba(${h.map(Math.round)},${.62*st.light*fade})`); k.addColorStop(1, `rgba(${h.map(Math.round)},0)`); g.fillStyle = k; g.fillRect(0,0,W,H);
  Yantra.draw(g, { K, tx:W/2, ty:H/2 }, { q:st.q, y:st.y, bindu:fade, breath:.55 + .3 * Math.sin(now / 700) * (calm ? 0 : 1), dim:fade });
  if (!calm) requestAnimationFrame(preview);
}
requestAnimationFrame(preview);
if (calm) addEventListener('resize', () => requestAnimationFrame(preview));

/* ---------- controls ---------- */
function controls(show){ clearTimeout(hideT); $('ctl').hidden = !show; $('more').hidden = show; if (show) hideT = setTimeout(() => controls(false), 7000); }
$('go').onclick = () => begin(false);
$('tapmode').onclick = () => begin(true);
$('more').onclick = ev => { ev.stopPropagation(); controls(true); };
$('ctl').onclick = ev => { ev.stopPropagation(); controls(true); };
$('ctl').addEventListener('input', () => controls(true));
$('less').onclick = () => add(-1);
$('plus').onclick = () => add(1);
$('again').onclick = () => reset();
$('stop').onclick = ev => { ev.stopPropagation(); clearTimeout(hideT); finish(); };
$('rite').onclick = () => { if (!$('ctl').hidden) controls(false); else if (tapping && n < total){ add(1); swell = 1; } else controls(true); };
addEventListener('keydown', ev => { if (live && tapping && ev.code === 'Space' && ev.target.tagName !== 'BUTTON'){ ev.preventDefault(); add(1); swell = 1; } if (live && ev.key === 'Escape') finish(); });
loadTracker();
}
