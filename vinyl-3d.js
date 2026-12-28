/* three.js 黑胶（首屏）
   不重写滚动动画：首页的 GSAP 时间线照旧驱动隐藏的 CSS 唱片，
   这里每帧读它的转角、倾斜程度和镜头距离（vinyl.cam.d），套到 3D 模型上。
   唱片大小和中心孔始终不变，滚动只推镜头。
   three.js 加载失败或没有 WebGL 时，CSS 版原样留着，不会空白。 */
const THREE_URL = './vendor/three.min.js';

const CFG = {
  rest: { x: 26, y: -24 },   // 静止时的倾斜角（度）
  gain: 18,                  // 鼠标到屏幕边缘时再多转多少度
  lerp: 0.075,               // 跟手程度，越小越沉
  idle: 0.12,                // 静止时自己晃动的幅度
  coast: 900,                // 搓碟松手后的惯性（毫秒），越大转得越久
  thickness: 0.036,          // 盘厚（半径 = 1）
};

const stage = document.getElementById('heroStage');
const wrap  = document.getElementById('vinylWrap');
const RAD = Math.PI / 180;
const HOLE = 0.037;          // 中心孔半径（半径 = 1）

const VERT = /* glsl */`
  varying vec2 vP; varying vec3 vV, vN, vX, vY;
  void main() {
    vP = position.xy;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vV = -mv.xyz;
    mat3 m = mat3(modelViewMatrix);
    vX = m * vec3(1.,0.,0.); vY = m * vec3(0.,1.,0.); vN = m * vec3(0.,0.,1.);
    gl_Position = projectionMatrix * mv;
  }`;

const FRAG = /* glsl */`
  precision highp float;
  varying vec2 vP; varying vec3 vV, vN, vX, vY;
  uniform sampler2D uLabel;
  uniform float uHole;
  uniform vec3 uL[3]; uniform vec3 uC[3];

  float h1(float n){ return fract(sin(n * 127.1) * 43758.5453); }
  float n1(float x){ float i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return mix(h1(i), h1(i+1.), f); }
  float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }

  float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
  /* 纸纤维：镜头越近，越细的一层才显出来，贴脸看也不糊 */
  float grain(vec2 p, float fr, float w){ return (n2(p * fr) - .5) * (1. - smoothstep(.3, .9, w * fr)); }
  /* 某个频率的环纹；屏幕上小于一个像素时淡出，避免摩尔纹 */
  float rings(float r, float freq, float w){
    return (n1(r * freq) - .5) * (1. - smoothstep(.35, 1.1, w * freq));
  }
  void main() {
    float r = length(vP), w = fwidth(r);
    float a = smoothstep(uHole - w, uHole + w, r);
    if (a < .004) discard;

    vec3 N = normalize(vN), V = normalize(vV);
    vec2 d = vP / max(r, 1e-4);
    vec3 R = normalize(vX * d.x + vY * d.y);   // 径向：垂直于纹路
    vec3 T = normalize(cross(N, R));           // 切向：顺着纹路
    float nv = max(dot(N, V), .05);
    vec3 col;

    const float LAB = .433;
    float lab = 1. - smoothstep(LAB - w, LAB + w, r);

    /* ── 盘面 ── */
    float ang = atan(vP.y, vP.x);
    float groove = smoothstep(.492, .502, r) * (1. - smoothstep(.962, .968, r));
    /* 曲目之间的空隙 */
    float gap = 0.;
    float gs[5]; gs[0]=.585; gs[1]=.665; gs[2]=.735; gs[3]=.815; gs[4]=.895;
    for (int i = 0; i < 5; i++) gap = max(gap, 1. - smoothstep(.0028, .0028 + max(w, .0012), abs(r - gs[i])));
    groove *= 1. - gap;

    float tex = rings(r, 70., w) * .32 + rings(r, 190., w) * .7 + rings(r, 420., w) * 1.0 + rings(r, 1300., w) * .8;
    /* 声音的强弱会让反光沿着纹路微微闪动，唱片转起来时才看得出在转 */
    float loud = n1(ang * 9. + r * 40.) * n1(ang * 23. - r * 90.);
    float body = 1. + tex * 1.15 + (loud - .25) * .28;

    vec3 spec = vec3(0.);
    float key = 0.;
    for (int i = 0; i < 3; i++) {
      vec3 L = normalize(uL[i]);
      vec3 H = normalize(L + V);
      float hn = max(dot(H, N), .05), ht = dot(H, T) / hn, hr = dot(H, R) / hn;
      float nl = max(dot(N, L), 0.);
      /* 纹路上：顺纹方向很锐，垂直方向拉得很长 → 两道扇形光 */
      float fan  = exp(-(ht*ht) / (.10*.10) - (hr*hr) / (1.15*1.15));
      float soft = exp(-(ht*ht) / (.21*.21)   - (hr*hr) / (1.3*1.3));
      /* 光滑处：一小团普通高光 */
      float gloss = exp(-(ht*ht + hr*hr) / (.20*.20));
      float e = nl * (.75 + .25 / nv);
      spec += uC[i] * e * mix(vec3(gloss * .16), vec3((fan * .50 + soft * .055) * body), groove);
      key  += nl * uC[i].x;
    }
    vec3 vinyl = vec3(.0042, .0043, .0052) * (1. + .6 * tex * groove) + spec * vec3(.22, .23, .247);
    vinyl += pow(1. - nv, 4.) * vec3(.10, .11, .13);          // 掠射角泛白
    vinyl += (1. - smoothstep(0., .0022, abs(r - .967))) * .035;
    vinyl += (1. - smoothstep(0., .0020, abs(r - .487))) * .025;

    /* ── 唱片标：哑光纸 ── */
    vec2 uv = vP / (LAB * 2.) + .5;
    vec3 paper = texture2D(uLabel, uv).rgb;
    paper *= .84 + .22 * key + grain(vP, 420., w) * .07 + grain(vP + 3., 1100., w) * .09
           + grain(vec2(vP.x * .35, vP.y) + 7., 2600., w) * .11 + grain(vP + 11., 6000., w) * .10;
    float ring = r - .1415;                                    // 标中间那圈压痕
    paper *= 1. - .16 * exp(-ring*ring / 3e-6) ; ring -= .0022; paper += .05 * exp(-ring*ring / 2e-6);
    paper += spec * .045;
    paper *= mix(.72, 1., smoothstep(LAB, LAB - .012, r));      // 压痕边缘
    paper *= mix(.62, 1., smoothstep(${HOLE.toFixed(3)}, ${(HOLE + .007).toFixed(3)}, r));     // 孔口向内收暗

    col = mix(vinyl, paper, lab);
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }`;

async function boot() {
  const THREE = await import(THREE_URL);

  const canvas = document.createElement('canvas');
  canvas.id = 'vinyl3d';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Triston Li — vinyl');
  canvas.style.display = 'none';
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  wrap.after(canvas);
  renderer.setClearColor(0, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, .004, 40);

  /* 摄影棚环境：几块柔光板，只用来给金属边反射 */
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x7d818b);
  const panel = (x, y, z, w, h, i) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(i, i, i * 1.04), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
  };
  panel(-6, 5, 5, 5, 5, 7); panel(7, 1, 2, 2, 8, 8); panel(1, -7, 3, 8, 2.2, 5); panel(0, 7, -3, 9, 2, 4); panel(-7, -3, 0, 2, 5, 2.4);
  const pm = new THREE.PMREMGenerator(renderer);
  const envTex = pm.fromScene(env, .03).texture;
  pm.dispose();

  /* 倾斜（静止姿态 + 鼠标）和翻面分两层，翻到哪一面，倾斜的方向都不变 */
  const tilt = new THREE.Group(), turn = new THREE.Group(), disc = new THREE.Group();
  tilt.add(turn); turn.add(disc); scene.add(tilt);

  /* 两面的唱片标：正面柔粉，背面奶油黄 */
  const [label, labelB] = await Promise.all(['pink', 'butter'].map(c =>
    new THREE.TextureLoader().loadAsync(`hero/vinyl-label-${c}.webp`)));
  for (const t of [label, labelB]) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  }

  const uniforms = {
    uLabel: { value: label }, uHole: { value: HOLE },
    uL: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
    uC: { value: [new THREE.Vector3(1.0, .99, .97), new THREE.Vector3(.34, .37, .42), new THREE.Vector3(.16, .16, .17)] },
  };
  const faceMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true });
  const backMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true,
    uniforms: { ...uniforms, uLabel: { value: labelB } } });
  const T = CFG.thickness / 2, EDGE = .985;
  const faceGeo = new THREE.CircleGeometry(EDGE, 192);
  const front = new THREE.Mesh(faceGeo, faceMat); front.position.z = T;
  const back  = new THREE.Mesh(faceGeo, backMat); back.position.z = -T; back.rotation.y = Math.PI;
  front.renderOrder = back.renderOrder = 2;
  disc.add(front, back);

  /* 圆角金属盘边 */
  const metal = new THREE.MeshStandardMaterial({
    color: 0xd4d7de, metalness: 1, roughness: .2, envMap: envTex, envMapIntensity: 1.1 });
  const prof = [];
  for (let i = 0; i <= 14; i++) {
    const a = Math.PI / 2 - (i / 14) * Math.PI;
    prof.push(new THREE.Vector2(EDGE + (1 - EDGE) * Math.cos(a), T * Math.sin(a)));
  }
  const rim = new THREE.Mesh(new THREE.LatheGeometry(prof.reverse(), 192), metal);
  rim.rotation.x = Math.PI / 2;
  disc.add(rim);

  /* 中心孔内壁：镜头钻过去时，这一圈就是隧道 */
  const tubeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, uniforms: { uL: uniforms.uL, uBack: { value: 0 } },
    vertexShader: 'varying vec3 p, n; void main(){ p = position; n = normalize(mat3(modelViewMatrix) * vec3(-position.x, 0., -position.z)); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 p, n; uniform vec3 uL[3]; uniform float uBack;
      float h(float x){ return fract(sin(x * 91.7) * 43758.5); }
      float ns(float x){ float i = floor(x), f = fract(x); return mix(h(i), h(i + 1.), f*f*(3.-2.*f)); }
      void main(){
        float z = p.y / ${CFG.thickness.toFixed(4)} + .5;             // 0 = 里端，1 = 靠近镜头
        z = mix(z, 1. - z, uBack);
        vec3 N = normalize(n);
        float l = pow(max(dot(N, normalize(uL[0])), 0.), 3.) * .55 + pow(max(dot(N, normalize(uL[1])), 0.), 4.) * .30;
        float deep = mix(.10, 1., pow(z, 1.5));                        // 越往里越暗
        float mill = .86 + .14 * ns(z * 46.) + .10 * (ns(z * 150.) - .5);  // 车削的细圈
        vec3 c = (vec3(.012, .012, .015) + l * vec3(.62, .64, .68)) * deep * mill;
        c += smoothstep(.955, .99, z) * (.10 + l * .9);                // 孔口一线亮边
        c += (1. - smoothstep(0., .03, z)) * (.02 + l * .25);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, CFG.thickness, 160, 1, true), tubeMat);
  tube.rotation.x = Math.PI / 2;
  tube.scale.set(HOLE, 1, HOLE);
  disc.add(tube);

  /* 软投影 */
  const shadowMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uO: { value: 1 } },
    vertexShader: 'varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'varying vec2 p; uniform float uO; void main(){ float r = length(p); float a = pow(1. - smoothstep(.35, 1., r), 1.4) * .34 * uO; gl_FragColor = vec4(vec3(.02,.02,.035), a); }',
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), shadowMat);
  shadow.renderOrder = 0;
  scene.add(shadow);

  /* 1 个单位 = 唱片半径 = 29vmin，相机距离与 CSS 版的 perspective 一致 */
  const DIST = 1.5 / .29;
  camera.position.z = DIST;
  let W = 0, H = 0, vmin = 0, lift = 0;
  function resize() {
    W = stage.clientWidth; H = stage.clientHeight; vmin = Math.min(W, H);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.fov = 2 * Math.atan(H / vmin / 2 / 1.5) / RAD;
    camera.setViewOffset(W, H, 0, lift, W, H);              // 平移画面，不改变透视；会顺带更新投影
  }
  resize();
  new ResizeObserver(resize).observe(stage);

  /* ── 鼠标 ──
     移动           = 倾斜
     按住纹路滑动   = 搓碟：唱片粘着光标转，松手带惯性，最后停在字是正的位置
     按住边缘或唱片标拖动 = 翻面，左右、上下都行，停在正面或背面
     ── 手指 ──
     横着滑才算玩唱片（上下滑要留给翻页，由 index.html 的首屏自动播放判断）：
     在圆心上方或下方的纹路横滑 = 搓碟；在左右两侧或唱片标上横滑 = 翻面 */
  const reduced = Motion.reduced;
  const clamp = (v, m) => Math.max(-m, Math.min(m, v));
  let tx = 0, ty = 0, mx = 0, my = 0;
  let mode = '', px = 0, py = 0;                            // '' | 'spin' | 'flip'
  const LABEL = .433, EDGE_IN = .84, EDGE_OUT = 1.12;       // 唱片标 | 纹路 | 边缘（盘外多留一点，好抓）
  const fy = { a: 0, v: 0, home: 0 }, fx = { a: 0, v: 0, home: 0 };   // 绕竖轴 / 绕横轴的翻转
  const odd = h => Math.abs(Math.round(h / 180)) % 2 === 1;
  /* 上下翻过去字会倒，让唱片同时自转半圈，停下来就是正的 */
  const upright = v => { const o = odd(fx.home) ? 180 : 0; return Math.round((v - o) / 360) * 360 + o; };
  let spin = 0, spinTo = 0, spinV = 0, lastA = 0, lastT = 0;

  /* 光标落在盘面上的哪一点（盘面自己的坐标，已算进倾斜和翻面） */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), inv = new THREE.Matrix4();
  function hit(e) {
    const b = stage.getBoundingClientRect();
    ndc.set((e.clientX - b.left) / W * 2 - 1, 1 - (e.clientY - b.top) / H * 2);
    ray.setFromCamera(ndc, camera);
    tilt.updateMatrixWorld();
    const sx = e.clientX - b.left - W / 2, sy = e.clientY - b.top - H / 2 + lift;
    const side = Math.abs(sx) > Math.abs(sy);               // 在左右两侧还是上下两侧
    const r = ray.ray.applyMatrix4(inv.copy(turn.matrixWorld).invert());
    if (Math.abs(r.direction.z) < .05)                      // 几乎侧对镜头：当作抓住边缘
      return Math.hypot(sx, sy) < vmin * .3 ? { r: 1, a: 0, side } : null;
    const d = -r.origin.z / r.direction.z;
    const x = r.origin.x + r.direction.x * d, y = r.origin.y + r.direction.y * d;
    return { r: Math.hypot(x, y), a: Math.atan2(y, x) / RAD, side };
  }
  const zone = h => !h || h.r > EDGE_OUT ? '' : h.r > LABEL && h.r < EDGE_IN ? 'spin' : 'flip';
  const canDrag = () => on && vinyl.pose.k > .97;

  /* p 是鼠标事件或一根手指（都有 clientX / clientY），t 是时间戳 */
  function grab(z, h, p, t) {
    mode = z;
    fx.v = fy.v = spinV = 0;
    if (z === 'spin') spinTo = spin;
    px = p.clientX; py = p.clientY; lastA = h.a; lastT = t;
  }
  function drag(p, t, sideways) {
    if (mode === 'spin') {
      const h = hit(p);
      if (!h || h.r < .12) return;                          // 太靠近圆心，角度会乱跳
      const da = ((h.a - lastA + 540) % 360 + 360) % 360 - 180;
      const dt = Math.max(t - lastT, 1);
      spin += da; spinTo = spin;
      spinV = spinV * .6 + (da / dt) * .4;
      lastA = h.a; lastT = t;
    } else if (mode === 'flip') {
      const push = (f, d) => { f.a += d; f.v = f.v * .5 + d * .5; };
      push(fy, (p.clientX - px) / vmin * 300 * (odd(fx.home) ? -1 : 1));   // 上下翻过之后，左右要反过来才跟手
      if (!sideways) push(fx, (p.clientY - py) / vmin * 300);
      px = p.clientX; py = p.clientY;
    }
  }
  function drop(t) {
    if (mode === 'flip') {
      for (const f of [fx, fy]) {
        f.v = clamp(f.v, 22);                               // 猛甩也最多多翻一圈左右
        f.home = Math.round((f.a + f.v * 9) / 180) * 180;   // 按甩出的力度决定翻到哪一面
      }
      spinTo = upright(spinTo);
    } else if (mode === 'spin') {
      if (t - lastT > 80) spinV = 0;                        // 停住再松手，就不甩
      spinTo = upright(spin + clamp(spinV, 2.4) * CFG.coast);
    }
    mode = ''; stage.style.cursor = '';
  }

  if (!reduced) vinyl.touch = {
    on: p => canDrag() && !mode && !!zone(hit(p)),          // 手指是不是落在唱片上
    start(p, t) {
      const h = hit(p);
      if (h) grab(h.r > LABEL && !h.side ? 'spin' : 'flip', h, p, t);
    },
    move: (p, t) => drag(p, t, true),
    end: drop,
  };

  if (Motion.canHover && !reduced) {
    stage.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      tx = (e.clientX / innerWidth - .5) * 2; ty = (e.clientY / innerHeight - .5) * 2;
      if (mode) drag(e, e.timeStamp);
      else {
        const h = canDrag() && hit(e);
        const z = zone(h);
        stage.style.cursor = !z ? '' : z === 'flip' && h.r > LABEL ? (h.side ? 'ew-resize' : 'ns-resize') : 'grab';
      }
    });
    stage.addEventListener('mouseleave', () => { if (!mode) { tx = 0; ty = 0; } });
    stage.addEventListener('pointerdown', e => {
      if (e.button || e.pointerType !== 'mouse' || !canDrag()) return;
      const h = hit(e), z = zone(h);
      if (!z) return;
      grab(z, h, e, e.timeStamp);
      stage.setPointerCapture(e.pointerId); stage.style.cursor = 'grabbing'; e.preventDefault();
    });
    const up = e => { if (e.pointerType !== 'touch') drop(e.timeStamp); };
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
  }

  const L0 = [[-.75, .95, .95], [.95, -.75, .8], [.55, .95, .35]];
  let last = 0, wasBack = false;
  function frame(now) {
    const dt = last ? Math.min(now - last, 50) : 16.67; last = now;
    const step = dt / 16.67, k = vinyl.pose.k, t = now / 1000;
    const q = Motion.lerpFactor(CFG.lerp, dt);
    mx += (tx - mx) * q; my += (ty - my) * q;

    if (mode !== 'spin') spin += (spinTo - spin) * (1 - Math.exp(-dt / CFG.coast));
    if (mode !== 'flip') {                                     // 弹簧回位
      for (const f of [fx, fy]) {
        f.v += (f.home - f.a) * .012 * step; f.v *= Math.pow(.86, step);
        f.a += f.v * step;
      }
    }
    const ix = reduced ? 0 : Math.cos(t * .37) * CFG.idle, iy = reduced ? 0 : Math.sin(t * .5) * CFG.idle;
    const hold = mode ? .35 : 1;                        // 拖的时候别和鼠标倾斜打架
    const up = vinyl.lift * k;                          // 静止时抬高，往里走时回到屏幕中心
    if (up !== lift) { lift = up; camera.setViewOffset(W, H, 0, lift, W, H); }
    tilt.rotation.x = -(CFG.rest.x - (my * hold + ix) * CFG.gain) * k * RAD;   // CSS 的 y 轴朝下，符号相反
    tilt.rotation.y = ((CFG.rest.y + (mx * hold + iy) * CFG.gain) * k) * RAD;
    turn.rotation.set(fx.a * RAD, fy.a * RAD, 0);
    const isBack = Math.cos(fx.a * RAD) * Math.cos(fy.a * RAD) < 0;
    tubeMat.uniforms.uBack.value = isBack ? 1 : 0;
    if (isBack !== wasBack) stage.classList.toggle('is-side-b', wasBack = isBack);   // 标题强调色跟着唱片标换

    disc.rotation.z = (spin - gsap.getProperty('#vinylDisc', 'rotation')) * RAD;
    /* 镜头。靠近孔时鼠标能让视线偏一点点，孔壁跟着错开，纵深就出来了 */
    const d = vinyl.cam.d, near = Math.min(Math.max((1.6 - d) / 1.4, 0), 1);
    camera.position.set(mx * .009 * near, -my * .009 * near, d + (d < DIST ? T * (1 - d / DIST) : 0));

    L0.forEach((p, i) => uniforms.uL.value[i].set(p[0] + mx * .75, p[1] - my * .75, p[2]));

    const so = gsap.getProperty('#vinylShadow', 'opacity');
    shadow.visible = so > .01;
    shadowMat.uniforms.uO.value = so;
    shadow.position.set((.13 - mx * .1), -(.24 - my * .07), -.75);
    shadow.scale.setScalar(1.32);

    vinyl.moved();
    renderer.render(scene, camera);
  }

  /* 已经穿到背面，或在摆位模式，就藏起来。滚动动画每走一步也会直接调用它：
     掉帧或刚加载完时渲染可能慢半拍，不能让旧画面留在视频前面 */
  vinyl.moved = () => {
    const gone = vinyl.cam.d < -.06 || document.body.classList.contains('edit-mode');
    canvas.style.visibility = gone ? 'hidden' : '';
  };

  /* 首屏在画面里才渲染 */
  let on = false, seen = false, raf = 0;
  const loop = now => { frame(now); raf = requestAnimationFrame(loop); };
  const sync = () => {
    const go = on && seen && !document.hidden;
    if (go && !raf) { last = 0; raf = requestAnimationFrame(loop); }
    if (!go && raf) { cancelAnimationFrame(raf); raf = 0; }
  };
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; sync(); }).observe(stage);
  document.addEventListener('visibilitychange', sync);
  canvas.addEventListener('webglcontextlost', () => set3D(false));

  function set3D(v) {
    on = v;
    if (!v) stage.classList.remove('is-side-b');            // CSS 版只有粉色这一面
    window.HERO_3D = v;                                     // 两版的滚动动画不同，切换时重建
    window.dispatchEvent(new Event('resize'));
    canvas.style.display = v ? 'block' : 'none';
    wrap.style.visibility = v ? 'hidden' : '';
    sync();
  }

  /* 从 CSS 版换到 3D 版：只在页面顶部或首屏已滚出去时换，滚到一半换会跳一下 */
  function swap() {
    const y = window.scrollY;
    if (y > 4 && stage.getBoundingClientRect().bottom > 0) return false;
    window.removeEventListener('scroll', swap);
    frame(performance.now());
    set3D(true);
    if (y <= 4 && !reduced) {                               // 3D 版完全显出来之后再撤掉 CSS 版，中间不会透
      wrap.style.visibility = '';
      const fade = canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: 'ease-out' });
      const cut = () => { if (window.scrollY > 4) fade.finish(); };   // 过渡没完就开始滚，立刻换完
      window.addEventListener('scroll', cut, { passive: true });
      fade.finished.finally(() => {
        window.removeEventListener('scroll', cut);
        if (on) wrap.style.visibility = 'hidden';
      });
    }
    return true;
  }
  if (!swap()) window.addEventListener('scroll', swap, { passive: true });
}

boot().catch(err => console.warn('3D 黑胶没加载成功，继续用 CSS 版：', err));
