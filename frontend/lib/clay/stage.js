// Draws one clay memento: stop-motion sculpting, fingerprints, soft shadows, shallow focus.
import {
  BufferAttribute,
  BufferGeometry,
  Camera,
  Color,
  DataTexture,
  DepthTexture,
  DoubleSide,
  FloatType,
  GLSL3,
  IcosahedronGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  Matrix4,
  Mesh,
  NearestFilter,
  NoToneMapping,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  RGBAFormat,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  UnsignedIntType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  WebGLRenderer,
} from 'three';

const NOISE = /* glsl */ `
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z)*2.-1.;}`;

// Every piece starts as a rounded lump and is worked into its final shape.
const SCULPT = /* glsl */ `
uniform highp sampler2D uPieces; uniform float uTime, uBoil, uGone; uniform vec4 uPoke[8]; uniform vec3 uPokeDir[8];
in float piece; out vec3 vCol; out float vGloss; out vec3 vObj; out float vSeed;
${NOISE}
void sculpt(inout vec3 p, inout vec3 n){
  int k=int(piece+.5); vec4 a=texelFetch(uPieces,ivec2(0,k),0), b=texelFetch(uPieces,ivec2(1,k),0), c=texelFetch(uPieces,ivec2(2,k),0), d=texelFetch(uPieces,ivec2(3,k),0);
  vCol=d.rgb; vGloss=d.a; vSeed=fract(float(k)*.618);
  float t=(uTime-a.w)/b.w; vObj=p+vec3(vSeed*7.,vSeed*3.,vSeed*5.);
  if(t<1.6){
    float grow=clamp(t*2.2,0.,1.), form=smoothstep(.25,1.,t);
    grow=1.-pow(1.-grow,3.);
    float wob=t>0.?exp(-t*3.6)*sin(t*15.):0.;
    vec3 q=(p-b.xyz)/max(c.xyz,vec3(.004)), e=normalize(q+1e-4);
    float fat=pow(c.x*c.y*c.z,1./3.);
    vec3 lump=b.xyz+e*mix(c.xyz,vec3(fat),.35)*(.86+.16*n3(e*2.3+vSeed*20.+uBoil));
    if(mod(c.w,2.)<.5){ p=mix(lump,p,form); n=normalize(mix(normalize(e/max(c.xyz,vec3(.02))),n,form)); }
    vec3 s=vec3(1.-wob*.30,1.+wob*.42,1.-wob*.30)*grow;
    p=a.xyz+(p-a.xyz)*max(s,vec3(1e-4));
    if(c.w>1.5)p.y+=.20*pow(1.-clamp(t*2.4,0.,1.),2.);
    p+=(vec3(h31(vec3(uBoil,k,1)),0.,h31(vec3(uBoil,k,2)))-.5)*.010*(1.-smoothstep(.6,1.5,t))*vec3(1,0,1);
  }
  if(uGone>0.){ // scooped back into a ball
    float g=smoothstep(0.,1.,uGone); vec3 e=normalize(vec3(p.x,(p.y-.12)*1.4,p.z)+1e-4);
    p=mix(p,vec3(0.,.17,0.)+e*.36*(1.+.05*n3(e*3.+uBoil)),g); n=normalize(mix(n,e,g)); }
  // thumb presses stay in the clay, like they would in your hand
  for(int i=0;i<8;i++){ if(uPoke[i].w==0.)continue; vec3 w=p-uPoke[i].xyz,dir=uPokeDir[i]; float A=uPoke[i].w*.15,f=exp(-dot(w,w)/.0135),r=dot(w,w)/.0135;
    p+=dir*f*A+(w-dir*dot(w,dir))*f*uPoke[i].w*.55; n=normalize(n+w*(2./.0135)*f*A*dot(dir,n)); }
}`;

const LIGHT = /* glsl */ `
uniform highp sampler2D uShadow; uniform vec3 uKey; uniform mat4 uSun; uniform float uTexel;
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
float shadow(vec3 w,vec3 n){
  vec4 q=uSun*vec4(w+n*.012,1.); vec3 s=q.xyz*.5+.5; if(any(greaterThan(abs(q.xyz),vec3(1.))))return 1.;
  float a=ign(gl_FragCoord.xy)*6.2831,sum=0.,cnt=0.,z=s.z-.0012;
  for(int i=0;i<8;i++){float r=sqrt((float(i)+.5)/8.)*.030,t=float(i)*2.39996+a;float d=texture(uShadow,s.xy+vec2(cos(t),sin(t))*r).r;if(d<z){sum+=d;cnt+=1.;}}
  if(cnt<.5)return 1.; float gap=clamp((z-sum/cnt)*1.15,.0022,.026),l=0.;
  for(int i=0;i<16;i++){float r=sqrt((float(i)+.5)/16.)*gap,t=float(i)*2.39996+a+1.7;l+=step(z,texture(uShadow,s.xy+vec2(cos(t),sin(t))*r).r+gap*.05);}
  return l/16.; }
vec3 grade(vec3 c){ c*=.66; c=c*(2.51*c+.03)/(c*(2.43*c+.59)+.14); float l=dot(c,vec3(.3,.6,.1)); c=mix(vec3(l),c,1.06); return pow(clamp(c,0.,1.),vec3(1./2.2)); }`;

const FOCUS = `float focus(float z){return clamp(abs(z-uFocus)*uBlur-.32,0.,1.);}`;

/** One tile of handled clay: fingerprints, tool scratches, grain. rg = slope, b = cavity, a = shine. */
let surface;
function clayTile(N = 1024, seed = 5) {
  surface ||= handled(N, seed);
  const t = new DataTexture(surface, N, N, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
function handled(N, seed) {
  let s = seed;
  const R = () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) | 0), (s >>> 0) / 4294967296);
  const H = new Float32Array(N * N),
    W = (i) => ((i % N) + N) % N;
  const add = (x, y, v) => {
    H[W(y) * N + W(x)] += v;
  };
  // broad thumb dents
  for (let k = 0; k < 90; k++) {
    const x = R() * N,
      y = R() * N,
      r = 26 + R() * 66,
      d = (R() - 0.62) * 3.2;
    for (let j = -r | 0; j <= r; j++)
      for (let i = -r | 0; i <= r; i++) {
        const q = (i * i + j * j) / (r * r);
        if (q < 1) add((x + i) | 0, (y + j) | 0, d * (1 - q) ** 2);
      }
  }
  // fingerprints: bent ridges round an off-centre core
  for (let k = 0; k < 17; k++) {
    const x = R() * N,
      y = R() * N,
      a = R() * 6.28,
      rx = 62 + R() * 30,
      ry = rx * 1.35,
      ca = Math.cos(a),
      sa = Math.sin(a),
      pitch = 11 + R() * 2.5,
      cx = (R() - 0.5) * 24,
      cy = ry * (0.1 + R() * 0.25),
      str = 0.45 + R() * 0.8,
      kind = R();
    const m = Math.ceil(ry * 1.1);
    for (let j = -m; j <= m; j++)
      for (let i = -m; i <= m; i++) {
        const u = i * ca + j * sa,
          v = -i * sa + j * ca,
          q = (u / rx) ** 2 + (v / ry) ** 2;
        if (q > 1) continue;
        const du = u - cx,
          dv = v - cy,
          bend = Math.sin(u * 0.045 + k) * 5 + Math.sin(v * 0.038 + k * 2) * 6;
        const rad = kind < 0.6 ? Math.hypot(du * 1.25, dv > 0 ? dv : dv * 0.55) : Math.hypot(du, dv * 0.8) + du * 0.25;
        const ph = ((rad + bend) / pitch) * 6.2832,
          br = Math.sin(u * 0.31 + v * 0.11 + k) * Math.sin(v * 0.27 - k) > 0.86 ? 0.35 : 1;
        const edge = Math.min(1, (1 - q) * 2.6);
        add((x + i) | 0, (y + j) | 0, (Math.sin(ph) * 0.62 * br * str - 0.9 * str * 0.6) * edge);
      }
  }
  // a few tool marks
  for (let k = 0; k < 16; k++) {
    let x = R() * N,
      y = R() * N,
      a = R() * 6.28;
    const L = 40 + R() * 110,
      d = 0.7 + R() * 0.9;
    for (let t = 0; t < L; t++) {
      a += (R() - 0.5) * 0.05;
      x += Math.cos(a);
      y += Math.sin(a);
      const f = Math.sin((t / L) * 3.14);
      for (let w = -3; w <= 3; w++) add((x - Math.sin(a) * w) | 0, (y + Math.cos(a) * w) | 0, -d * f * Math.exp((-w * w) / 3) * 0.55);
    }
  }
  // grain, two sizes
  const gr = (n) => {
      const g = new Float32Array(n * n).map(() => R() - 0.5);
      return (x, y) => {
        const u = (x / N) * n,
          v = (y / N) * n,
          i = u | 0,
          j = v | 0,
          a = u - i,
          b = v - j,
          q = (p, r) => g[(r % n) * n + (p % n)];
        return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b;
      };
    },
    g1 = gr(256),
    g2 = gr(96);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) H[y * N + x] += g1(x, y) * 0.85 + g2(x, y) * 1.7;
  const px = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const o = (y * N + x) * 4,
        c = H[y * N + x],
        l = (H[y * N + W(x - 2)] + H[y * N + W(x + 2)] + H[W(y - 2) * N + x] + H[W(y + 2) * N + x]) / 4;
      px[o] = 127.5 + (H[y * N + W(x + 1)] - H[y * N + W(x - 1)]) * 62;
      px[o + 1] = 127.5 + (H[W(y + 1) * N + x] - H[W(y - 1) * N + x]) * 62;
      px[o + 2] = Math.max(0, Math.min(255, 150 + (c - l) * 120));
      px[o + 3] = Math.max(0, Math.min(255, 128 + c * 22));
    }
  return px;
}

// a sheet of studio paper that curves up behind the model, so there is no horizon
const sweep = () => {
  const g = new PlaneGeometry(120, 60, 1, 120).rotateX(-Math.PI / 2),
    p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i),
      b = Math.max(0, -z - 4);
    p.setY(i, -0.205 + b * b * 0.16);
  }
  g.computeBoundingSphere();
  return g;
};
const toLin = (h) => new Color(h);
// stage: [wait after the stage before, spread, seconds per piece]. Slab, ground, streets, neighbours, walls, roofs, openings, trees and extras, name.
// in seconds of the show: see PACE in table.js
const STAGES = {
  1: [0.5, 0.1, 0.8],
  2: [0.35, 0.1, 0.6],
  3: [0.2, 0.45, 0.55],
  4: [0.35, 0.6, 0.7],
  5: [0.45, 1.1, 0.85],
  6: [0.5, 1.1, 0.65],
  7: [0.85, 1.3, 0.5],
  8: [1.15, 1.0, 0.6],
  9: [0.85, 0.6, 0.5],
};

/** What the maker returns -> something the stage can show. `light` may come later, see ClayStage.relight. */
export function makeMemento(info, { pos, nrm, id, idx, pieces: P }, light) {
  if (!light) {
    // open sky, until the real light is ready
    light = new Uint8Array(id.length * 4);
    for (let i = 0; i < id.length; i++) light.fill(Math.sqrt(0.62 + 0.38 * nrm[i * 3 + 1]) * 215, i * 4, i * 4 + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nrm, 3));
  g.setAttribute('piece', new BufferAttribute(id, 1));
  g.setAttribute('light', new BufferAttribute(light, 4, true));
  g.setIndex(new BufferAttribute(idx, 1));
  // timing: a stage starts together, then pieces follow one another in order
  const n = P.length,
    tx = new Float32Array(n * 16),
    by = {};
  P.forEach((p, i) => (by[p[2]] ||= []).push([p[3], i]));
  const birth = [],
    dur = [];
  let start = 0,
    seconds = 0,
    walls = 0;
  for (const s in by) {
    const l = by[s],
      a = Math.min(...l.map((q) => q[0])),
      b = Math.max(...l.map((q) => q[0])),
      [gap, len, d] = STAGES[s],
      t0 = (start += gap);
    seconds = t0 + len + d;
    if (+s === 5) walls = t0;
    for (const [q, i] of l) {
      birth[i] = t0 + (b > a ? (q - a) / (b - a) : 0) * len;
      dur[i] = d;
    }
  }
  const SHEET = new Set(['ground', 'plaza', 'road', 'path', 'green', 'water', 'rail', 'rock', 'steps', 'pier', 'letter', 'awning', 'trim']);
  const DROP = new Set(['roof', 'sign', 'logo', 'awning', 'finial', 'person', 'car', 'tram', 'chimney']);
  P.forEach((p, i) => {
    const c = toLin(p[0]);
    tx.set(
      [...p[4], birth[i], ...p[5], dur[i], ...p[6], (SHEET.has(p[7]) ? 1 : 0) + (DROP.has(p[7]) ? 2 : 0), c.r, c.g, c.b, p[1]],
      i * 16,
    );
  });
  const t = new DataTexture(tx, 4, n, RGBAFormat, FloatType);
  t.needsUpdate = true;
  return {
    info,
    geometry: g,
    pieces: t,
    seconds: seconds + 0.3,
    walls, // when the ground is ready and the walls start
    top: Math.max(...P.map((p) => p[5][1] + p[6][1])),
    dispose() {
      g.dispose();
      t.dispose();
    },
  };
}

export class ClayStage {
  constructor(canvas) {
    const r = (this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.autoClear = false;
    r.outputColorSpace = LinearSRGBColorSpace;
    r.toneMapping = NoToneMapping;
    this.scene = new Scene();
    this.sunScene = new Scene();
    this.cam = new PerspectiveCamera(24, 1, 0.5, 160);
    this.sun = new OrthographicCamera(-1.75, 1.75, 1.75, -1.75, 0.1, 7);
    this.key = new Vector3(-0.62, 0.8, 0.5).normalize();
    this.sun.position
      .copy(this.key)
      .multiplyScalar(3.6)
      .add(new Vector3(0, 0.25, 0));
    this.sun.lookAt(0, 0.25, 0);
    this.sun.updateMatrixWorld();
    const SM = 2048,
      ds = (this.shadow = new WebGLRenderTarget(SM, SM, { minFilter: NearestFilter, magFilter: NearestFilter }));
    ds.depthTexture = new DepthTexture(SM, SM, UnsignedIntType);
    const U = (this.U = {
      uPieces: { value: null },
      uTime: { value: 99 },
      uBoil: { value: 0 },
      uGone: { value: 0 },
      uPoke: { value: Array.from({ length: 8 }, () => new Vector4(0, 0, 0, 0)) },
      uPokeDir: { value: Array.from({ length: 8 }, () => new Vector3(0, -1, 0)) },
      uShadow: { value: ds.depthTexture },
      uTexel: { value: 1 / SM },
      uKey: { value: this.key },
      uSun: { value: new Matrix4().multiplyMatrices(this.sun.projectionMatrix, this.sun.matrixWorldInverse) },
      uTile: { value: clayTile() },
      uPaper: { value: toLin('#e8a838') },
      uFocus: { value: 6 },
      uBlur: { value: 0.5 },
      uEye: { value: new Vector3() },
      uSlab: { value: 1 },
      uBall: { value: new Vector3(0.4, 1, 0) },
    });
    const mat = (this.mat = new ShaderMaterial({
      glslVersion: GLSL3,
      uniforms: U,
      vertexShader: `${SCULPT}
in vec4 light; out vec3 vN,vW,vL,vON; out float vZ;
void main(){vec3 p=position,n=normal;vL=light.rgb;sculpt(p,n);vON=n;vec4 w=modelMatrix*vec4(p,1.);vW=w.xyz;vN=mat3(modelMatrix)*n;vec4 v=viewMatrix*w;vZ=-v.z;gl_Position=projectionMatrix*v;}`,
      fragmentShader: `precision highp float;
in vec3 vCol,vObj,vN,vW,vL,vON; in float vGloss,vSeed,vZ; out vec4 o; uniform sampler2D uTile; uniform vec3 uEye,uPaper; uniform float uFocus,uBlur,uBoil; uniform mat4 modelMatrix;
${NOISE}${LIGHT}${FOCUS}
void main(){
  vec3 N=normalize(vN),V=normalize(uEye-vW),on=normalize(vON),b=pow(abs(on),vec3(5.));b/=b.x+b.y+b.z;
  vec3 q=vObj*.92+floor(uBoil)*vec3(.37,.11,.23); vec4 tx=texture(uTile,q.zy),ty=texture(uTile,q.xz+.31),tz=texture(uTile,q.xy+.67);
  vec3 g=vec3(0.,tx.g-.5,tx.r-.5)*b.x+vec3(ty.r-.5,0.,ty.g-.5)*b.y+vec3(tz.r-.5,tz.g-.5,0.)*b.z; float cav=dot(vec3(tx.b,ty.b,tz.b),b),sh=dot(vec3(tx.a,ty.a,tz.a),b);
  g-=on*dot(on,g); N=normalize(N-mat3(modelMatrix)*g*1.05);
  float mar=n3(vObj*5.)*.5+n3(vObj*13.)*.3; vec3 alb=vCol*(1.+mar*.10)*(.80+.34*cav); alb=mix(alb,alb*alb*1.1,.10);
  vec3 L=uKey,H=normalize(L+V); float nl=dot(N,L),s=shadow(vW,normalize(vN)),nv=max(dot(N,V),.001);
  // light sinks into clay a little, so the edge of a shadow glows warm
  vec3 wrap=vec3(.30,.15,.10),dif=clamp((nl+wrap)/(1.+wrap),0.,1.); vec3 lit=dif*mix(vec3(.13,.035,.02)*smoothstep(-.35,.25,nl),vec3(1.),s);
  vec3 amb=vL*vL; float ro=mix(.56,.30,vGloss)-(sh-.5)*.10,a2=ro*ro*ro*ro,nh=max(dot(N,H),0.),dd=nh*nh*(a2-1.)+1.,sp=a2/(3.1416*dd*dd)*.25/max(.35,max(nl,0.)+nv)*.9;
  float fr=pow(1.-nv,4.); vec3 soft=normalize(vec3(.7,.55,.35)); float s2=pow(max(dot(N,normalize(soft+V)),0.),18.);
  vec3 c=alb*(lit*vec3(2.55,2.22,1.78)+amb*vec3(1.04,1.08,1.17)*1.02);
  c+=vec3(1.,.93,.82)*(sp*max(nl,0.)*s*(.55+vGloss*1.5)+s2*amb.g*(.035+.16*vGloss)+fr*amb*.16);
  c+=alb*vec3(1.,.8,.6)*pow(max(dot(N,normalize(vec3(.75,.35,-.75))),0.),2.)*amb.g*.35;
  o=vec4(grade(c),focus(vZ)); }`,
    }));
    const deps = (this.dmat = new ShaderMaterial({
      glslVersion: GLSL3,
      uniforms: U,
      side: DoubleSide,
      vertexShader: `${SCULPT}\nvoid main(){vec3 p=position,n=normal;sculpt(p,n);gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(p,1.);}`,
      fragmentShader: `precision highp float;out vec4 o;void main(){o=vec4(1.);}`,
    }));
    this.mesh = new Mesh(new BufferGeometry(), mat);
    this.mesh.frustumCulled = false;
    this.dmesh = new Mesh(this.mesh.geometry, deps);
    this.dmesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this.sunScene.add(this.dmesh);
    // the lump of clay everything starts from
    const bg = new IcosahedronGeometry(1, 24),
      bv = `uniform vec3 uBall;uniform float uBoil;out vec3 vN,vW,vO;out float vZ;${NOISE}
void main(){vec3 d=normalize(position);float r=1.+.05*n3(d*2.6+uBoil*.7)+.02*n3(d*7.+uBoil);float sq=uBall.y,wd=1./sqrt(max(sq,.05));vec3 p=d*r*uBall.x*vec3(wd,sq,wd);p.y+=uBall.x*sq*.96-.205+uBall.z;vO=d*.4;vN=normalize(d/vec3(wd,sq,wd));vec4 w=vec4(p,1.);vW=p;vec4 v=viewMatrix*w;vZ=-v.z;gl_Position=projectionMatrix*v;}`;
    this.ballU = { value: toLin('#c96f4a') };
    this.ball = new Mesh(
      bg,
      new ShaderMaterial({
        glslVersion: GLSL3,
        uniforms: { ...U, uCol: this.ballU },
        vertexShader: bv,
        fragmentShader: `precision highp float;in vec3 vN,vW,vO;in float vZ;out vec4 o;uniform sampler2D uTile;uniform vec3 uEye,uCol,uPaper;uniform float uFocus,uBlur,uBoil;${LIGHT}${FOCUS}
void main(){vec3 N=normalize(vN),b=pow(abs(N),vec3(5.));b/=b.x+b.y+b.z;vec3 q=vO*1.5+floor(uBoil)*vec3(.37,.11,.23);vec4 tx=texture(uTile,q.zy),ty=texture(uTile,q.xz),tz=texture(uTile,q.xy);vec3 g=vec3(0.,tx.g-.5,tx.r-.5)*b.x+vec3(ty.r-.5,0.,ty.g-.5)*b.y+vec3(tz.r-.5,tz.g-.5,0.)*b.z;float cav=dot(vec3(tx.b,ty.b,tz.b),b);float up=N.y*.5+.5;N=normalize(N-g*1.2);
float nl=dot(N,uKey),s=shadow(vW,normalize(vN));vec3 w=vec3(.3,.15,.1),dif=clamp((nl+w)/(1.+w),0.,1.);vec3 al=uCol*(.8+.34*cav);vec3 am=mix(uPaper*.35,vec3(.95),up);float nh=max(dot(N,normalize(uKey+normalize(uEye-vW))),0.);
vec3 c=al*(dif*mix(vec3(.13,.035,.02),vec3(1.),s)*vec3(2.55,2.22,1.78)+am)+vec3(1.,.93,.82)*pow(nh,14.)*.10*s;o=vec4(grade(c),focus(vZ));}`,
      }),
    );
    this.ball.frustumCulled = false;
    this.ball.visible = false;
    this.scene.add(this.ball);
    this.dball = new Mesh(
      bg,
      new ShaderMaterial({
        glslVersion: GLSL3,
        uniforms: U,
        vertexShader: bv,
        fragmentShader: `precision highp float;out vec4 o;void main(){o=vec4(1.);}`,
      }),
    );
    this.dball.frustumCulled = false;
    this.sunScene.add(this.dball);
    // table and paper sweep
    const floor = (this.floor = new Mesh(
      sweep(),
      new ShaderMaterial({
        glslVersion: GLSL3,
        uniforms: U,
        vertexShader: `out vec3 vW;out float vZ;void main(){vW=position;vec4 v=viewMatrix*vec4(position,1.);vZ=-v.z;gl_Position=projectionMatrix*v;}`,
        fragmentShader: `precision highp float;in vec3 vW;in float vZ;out vec4 o;uniform vec3 uPaper;uniform float uFocus,uBlur,uSlab;${NOISE}${LIGHT}${FOCUS}
void main(){float r=length(vW.xz),s=shadow(vW,vec3(0,1,0));float d=max(r-uSlab,0.);float ao=1.-.62*exp(-d*7.)-.22*exp(-d*2.2);ao=mix(1.,ao,smoothstep(0.,.3,uSlab));
vec3 p=uPaper*(1.+.03*n3(vec3(vW.xz*70.,1.))+.02*n3(vec3(vW.xz*9.,4.)));float pool=exp(-dot(vW.xz-vec2(-.5,.1),vW.xz-vec2(-.5,.1))*.055);
vec3 bounce=vec3(.55,.22,.10)*exp(-d*5.)*.10*uSlab;vec3 c=p*(mix(vec3(.10,.06,.05),vec3(1.),s)*vec3(1.62,1.47,1.26)*mix(.55,1.,pool)+vec3(.60,.62,.68)*ao*mix(.8,1.,pool))+p*bounce;
o=vec4(grade(c*.80),focus(vZ));}`,
      }),
    ));
    this.scene.add(floor);
    // shallow focus, grain and a soft vignette
    this.post = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        glslVersion: GLSL3,
        depthTest: false,
        uniforms: { t: { value: null }, px: { value: new Vector2() }, rad: { value: 7 }, seed: { value: 0 } },
        vertexShader: `out vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}`,
        fragmentShader: `precision highp float;in vec2 u;out vec4 o;uniform sampler2D t;uniform vec2 px;uniform float rad,seed;
void main(){vec4 c=texture(t,u);float a0=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00583))))*6.28,w=1.;vec3 s=c.rgb;
for(int i=0;i<20;i++){float r=sqrt((float(i)+.5)/20.),a=float(i)*2.39996+a0;vec4 q=texture(t,u+vec2(cos(a),sin(a))*r*rad*px);float k=smoothstep(r-.04,r+.04,q.a-.05);s+=q.rgb*k;w+=k;}
s/=w;vec2 v=(u-.5);s*=1.-dot(v,v)*.34;s+=(fract(sin(dot(gl_FragCoord.xy+seed,vec2(12.9898,78.233)))*43758.5453)-.5)*.018;o=vec4(s,1.);}`,
      }),
    );
    this.postScene = new Scene();
    this.postScene.add(this.post);
    this.postCam = new Camera();
    this.yaw = 0;
    this.pitch = 0.42;
    this.zoom = 1;
  }
  set(m) {
    this.memento = m;
    const tall = (this.top = m.top),
      h = Math.max(1.75, 0.82 + tall * 0.62),
      y = Math.max(0.25, tall * 0.42);
    Object.assign(this.sun, { left: -h, right: h, top: h, bottom: -h, far: 7 + tall });
    this.sun.position
      .copy(this.key)
      .multiplyScalar(3.6 + tall * 0.5)
      .add(new Vector3(0, y, 0));
    this.sun.lookAt(0, y, 0);
    this.sun.updateMatrixWorld();
    this.sun.updateProjectionMatrix();
    this.U.uSun.value.multiplyMatrices(this.sun.projectionMatrix, this.sun.matrixWorldInverse);
    this.mesh.geometry = this.dmesh.geometry = m.geometry;
    this.U.uPieces.value = m.pieces;
  }
  /** Move the baked light a step closer to `to`: 1 means all the way. */
  relight(m, to, k) {
    const a = m.geometry.attributes.light,
      l = a.array;
    for (let i = 0; i < l.length; i++) l[i] += (to[i] - l[i]) * k;
    a.needsUpdate = true;
  }
  /** Did the browser take the 3D graphics away? Then the last picture can stay on the screen, and nothing new appears. */
  get lost() {
    return this.renderer.getContext().isContextLost();
  }
  /** Give the large buffers back while nobody looks. The next `render` makes them again. */
  rest() {
    this.rt?.dispose();
    this.shadow.dispose();
  }
  /** @param margin pixels to keep free around the clay */
  resize(w, h, dpr, { top = 0, right = 0, bottom = 0, left = 0 } = {}) {
    this.w = w;
    this.h = h;
    this.room = Math.min(0.68, 0.08 + (top + bottom) / h);
    this.wide = Math.max(0.3, 1 - (left + right) / w);
    this.lift = (bottom - top) / h / 2;
    this.shift = (right - left) / w / 2;
    this.dpr = dpr;
    this.post.material.uniforms.px.value.set(1 / (w * dpr), 1 / (h * dpr));
    this.post.material.uniforms.rad.value = 4.2 * dpr;
    const across = (w * dpr) | 0,
      down = (h * dpr) | 0;
    if (this.rt?.width === across && this.rt.height === down) return; // only the margin changed: new buffers would cost a phone much memory
    this.renderer.setSize(across, down, false);
    this.rt?.dispose();
    this.rt = new WebGLRenderTarget(across, down, { samples: 4, type: UnsignedByteType });
  }
  // how much clay, in slab radii, the window shows from top to bottom
  span() {
    return 2 * Math.tan((this.cam.fov * Math.PI) / 360) * this.U.uFocus.value;
  }
  render() {
    const { cam, U, renderer: r } = this,
      asp = this.w / this.h,
      top = this.top || 0.8;
    cam.aspect = asp;
    const reach = Math.max(0, Math.min(1, (1 - this.zoom) / 0.4)) * top * 0.5,
      cy = Math.max(0.02, top * 0.5 - 0.29) + (this.look = Math.max(-reach * 0.8, Math.min(reach, this.look || 0)));
    // keep the whole slab in frame on a tall phone and on a wide window
    const half = Math.tan((cam.fov * Math.PI) / 360),
      dist = (Math.max(1.05 / (half * asp * this.wide), (0.36 + top * 0.47) / (half * (1 - this.room))) + 0.5) * this.zoom;
    cam.position.set(0, Math.sin(this.pitch) * dist + cy, Math.cos(this.pitch) * dist);
    cam.lookAt(0, cy, 0);
    cam.setViewOffset(this.w, this.h, this.w * this.shift, this.h * this.lift, this.w, this.h);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    U.uEye.value.copy(cam.position);
    U.uFocus.value = dist - 0.1;
    U.uBlur.value = this.blur ?? 0.42;
    this.mesh.rotation.y = this.dmesh.rotation.y = this.yaw;
    this.mesh.updateMatrixWorld();
    this.dmesh.updateMatrixWorld();
    this.dball.visible = this.ball.visible;
    r.setRenderTarget(this.shadow);
    r.clear();
    r.render(this.sunScene, this.sun);
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(this.scene, cam);
    r.setRenderTarget(null);
    this.post.material.uniforms.t.value = this.rt.texture;
    r.render(this.postScene, this.postCam);
  }
  dispose() {
    this.memento?.dispose();
    for (const scene of [this.scene, this.sunScene, this.postScene])
      scene.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
    this.U.uTile.value.dispose();
    this.shadow.depthTexture.dispose();
    this.shadow.dispose();
    this.rt?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // a browser allows few 3D canvases at once, so give this one back now
  }
}
