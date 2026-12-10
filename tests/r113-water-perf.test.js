import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {
  createWaterVision,
  makeWaterMesh,
  normalizeWater,
  waterAt,
  waterPresets,
  waterSurfaceHeight,
  waterVolume,
} from '../gorilla-lab/water.js';
import {createWaterReflection, waterReflectionProfile} from '../gorilla-lab/water-reflection.js';

const GLSL_RESERVED = new Set([
  'attribute', 'const', 'uniform', 'varying', 'layout', 'centroid', 'flat', 'smooth', 'noperspective', 'patch', 'sample',
  'break', 'continue', 'do', 'for', 'while', 'switch', 'case', 'default', 'if', 'else', 'subroutine', 'in', 'out', 'inout',
  'float', 'double', 'int', 'void', 'bool', 'true', 'false', 'invariant', 'precise', 'discard', 'return',
  'mat2', 'mat3', 'mat4', 'dmat2', 'dmat3', 'dmat4', 'mat2x2', 'mat2x3', 'mat2x4', 'mat3x2', 'mat3x3', 'mat3x4', 'mat4x2', 'mat4x3', 'mat4x4',
  'vec2', 'vec3', 'vec4', 'ivec2', 'ivec3', 'ivec4', 'bvec2', 'bvec3', 'bvec4', 'dvec2', 'dvec3', 'dvec4', 'uint', 'uvec2', 'uvec3', 'uvec4',
  'lowp', 'mediump', 'highp', 'precision', 'struct', 'common', 'partition', 'active', 'asm', 'class', 'union', 'enum', 'typedef', 'template',
  'this', 'resource', 'goto', 'inline', 'noinline', 'public', 'static', 'extern', 'external', 'interface', 'long', 'short', 'half', 'fixed',
  'unsigned', 'superp', 'input', 'output', 'hvec2', 'hvec3', 'hvec4', 'fvec2', 'fvec3', 'fvec4', 'filter', 'sizeof', 'cast', 'namespace', 'using',
  'packed', 'volatile', 'coherent', 'restrict', 'readonly', 'writeonly', 'buffer', 'shared', 'atomic_uint',
]);

function stripComments(glsl) {
  return glsl.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

function declaredIdentifiers(glsl) {
  const clean = stripComments(glsl).replace(/^\s*#.*$/gm, '');
  const out = [];
  for (const match of clean.matchAll(/\b(?:float|int|bool|vec[234]|ivec[234]|mat[234]|sampler2D)\s+([a-zA-Z_]\w*(?:\s*,\s*[a-zA-Z_]\w*)*)/g)) {
    for (const part of match[1].split(',')) out.push(part.trim());
  }
  return out;
}

function makeMockRenderer({isPresenting = false, xrEnabled = true} = {}) {
  let clearColor = new T.Color('#abcdef');
  let clearAlpha = 1;
  let target = null;
  let passes = 0;
  let xrEnabledMutations = 0;
  let _xrEnabled = xrEnabled;
  const xr = {
    isPresenting,
    get enabled() { return _xrEnabled; },
    set enabled(v) {
      if (v !== _xrEnabled) xrEnabledMutations++;
      _xrEnabled = v;
    },
  };
  const renderer = {
    xr,
    shadowMap: {autoUpdate: true, needsUpdate: true},
    autoClear: true,
    state: {buffers: {depth: {setMask() {}}}, viewport() {}},
    getRenderTarget: () => target,
    setRenderTarget: (x) => { target = x; },
    getClearColor: (x) => x.copy(clearColor),
    getClearAlpha: () => clearAlpha,
    setClearColor: (x, a) => { clearColor.set(x); clearAlpha = a; },
    render: () => { passes++; },
    get passes() { return passes; },
    get xrEnabledMutations() { return xrEnabledMutations; },
    get currentClearColor() { return clearColor; },
    get currentClearAlpha() { return clearAlpha; },
    get currentTarget() { return target; },
  };
  return renderer;
}

test('water and underwater veil shaders are valid GLSL with no reserved identifiers or missing chunks/uniforms', () => {
  const mesh = makeWaterMesh({x: 0, y: 0, z: 0, w: 20, h: 4, d: 20, yaw: 0, water: normalizeWater({...waterPresets.ocean})});
  const {vertexShader: vs, fragmentShader: fs, uniforms} = mesh.material;

  // Check reserved GLSL keywords in water VS & FS
  for (const [label, src] of [['water.vs', vs], ['water.fs', fs]]) {
    for (const id of declaredIdentifiers(src)) {
      assert.ok(!GLSL_RESERVED.has(id), `${label} must not declare reserved GLSL identifier "${id}"`);
    }
    // Every #include chunk must exist in Three.js ShaderChunk
    for (const [, chunk] of src.matchAll(/#include\s+<(\w+)>/g)) {
      assert.ok(chunk in T.ShaderChunk, `${label} references unknown ShaderChunk <${chunk}>`);
    }
    // Balanced braces & parentheses
    const code = stripComments(src);
    let braces = 0, parens = 0;
    for (const ch of code) {
      if (ch === '{') braces++;
      else if (ch === '}') braces--;
      else if (ch === '(') parens++;
      else if (ch === ')') parens--;
      assert.ok(braces >= 0 && parens >= 0, `${label} has unbalanced delimiters`);
    }
    assert.equal(braces, 0, `${label} brace imbalance`);
    assert.equal(parens, 0, `${label} parenthesis imbalance`);
  }

  // Every declared uniform in VS/FS must exist in material.uniforms
  const extractUniforms = (s) => [...stripComments(s).matchAll(/\buniform\s+\w+\s+([^;]+);/g)]
    .flatMap((m) => m[1].split(',').map((x) => x.trim().replace(/\[\d+\]/, '')));
  for (const name of new Set([...extractUniforms(vs), ...extractUniforms(fs)])) {
    assert.ok(name in uniforms, `Missing uniform "${name}" on water ShaderMaterial`);
  }
  for (const fogUniform of ['fogColor', 'fogNear', 'fogFar', 'fogDensity']) {
    assert.ok(fogUniform in uniforms, `Missing Three.js fog uniform "${fogUniform}"`);
  }
  assert.equal(mesh.material.fog, true);

  // Every fragment varying must be declared in vertex shader
  const extractVaryings = (s) => [...stripComments(s).matchAll(/\bvarying\s+\w+\s+([^;]+);/g)]
    .flatMap((m) => m[1].split(',').map((x) => x.trim()));
  const vsVaryings = new Set(extractVaryings(vs));
  for (const v of extractVaryings(fs)) {
    assert.ok(vsVaryings.has(v), `Fragment varying "${v}" missing in vertex shader`);
  }

  // Fog & horizon continuity ordering: tonemapping -> colorspace -> fog_fragment -> alpha mix with fogFactor
  const iTone = fs.indexOf('#include <tonemapping_fragment>');
  const iColor = fs.indexOf('#include <colorspace_fragment>');
  const iFog = fs.indexOf('#include <fog_fragment>');
  const iAlphaFog = fs.indexOf('gl_FragColor.a=mix(gl_FragColor.a,1.,fogFactor);');
  assert.ok(iTone > 0 && iColor > iTone && iFog > iColor && iAlphaFog > iFog,
    'Fragment shader must run tonemapping, colorspace, fog_fragment, then alpha fog convergence');

  // Verify Three.js fog_fragment defines fogFactor for both linear Fog and FogExp2
  assert.match(T.ShaderChunk.fog_fragment, /#ifdef\s+FOG_EXP2[\s\S]*float\s+fogFactor[\s\S]*#else[\s\S]*float\s+fogFactor/);

  // Also validate underwater veil shader from createWaterVision
  const scene = new T.Scene();
  const applyVision = createWaterVision();
  applyVision(scene, null);
  const veil = scene.children.find((c) => c.name === 'Underwater absorption');
  assert.ok(veil, 'createWaterVision must attach underwater veil mesh');
  for (const [label, src] of [['veil.vs', veil.material.vertexShader], ['veil.fs', veil.material.fragmentShader]]) {
    for (const id of declaredIdentifiers(src)) {
      assert.ok(!GLSL_RESERVED.has(id), `${label} must not declare reserved GLSL identifier "${id}"`);
    }
  }
  mesh.geometry.dispose();
  mesh.material.dispose();
});

test('createWaterVision handles linear fog, FogExp2, fog OFF, clarity guards, and repeated surface/underwater transitions cleanly', () => {
  const volume = {config: normalizeWater({filter: '#1a4c6e', clarity: 24})};
  const apply = createWaterVision();

  // 1. Linear Fog: smooth shallow-to-deep tint, matching background, exact restore
  const scene = new T.Scene();
  const airFog = new T.Fog('#c8e4f5', 20, 120);
  const skyBg = new T.Texture();
  const sunDisk = new T.Object3D();
  sunDisk.visible = true;
  scene.fog = airFog;
  scene.background = skyBg;
  scene.userData.labSunDisk = sunDisk;

  const rShallow = apply(scene, volume, 0.05, 1.0);
  assert.ok(scene.fog.isFog && scene.fog !== airFog);
  assert.ok(scene.fog.color.equals(scene.background));
  assert.notEqual(scene.fog.color.getHexString(), 'c8e4f5');
  assert.notEqual(scene.fog.color.getHexString(), '1a4c6e');
  assert.equal(sunDisk.visible, false);

  // Calling apply again without intermediate restore must still restore original air/sky cleanly
  const rDeep = apply(scene, volume, 0.6, 2.0);
  assert.equal(scene.background.getHexString(), '1a4c6e');
  assert.ok(scene.fog.color.equals(scene.background));
  assert.equal(scene.fog.far, 24 * 0.65);
  assert.equal(airFog.far, 120);
  assert.equal(airFog.color.getHexString(), 'c8e4f5');
  rDeep();
  assert.equal(scene.fog, airFog);
  assert.equal(scene.background, skyBg);
  assert.equal(sunDisk.visible, true);
  // Extra call to old restore closure is idempotent
  rShallow();
  assert.equal(scene.fog, airFog);

  // 2. FogExp2 + zero clarity guard (unnormalized raw config)
  const expAir = new T.FogExp2('#9ab8cc', 0.015);
  scene.fog = expAir;
  sunDisk.visible = false; // initially hidden sun must remain hidden on restore
  const rExp = apply(scene, {config: {filter: '#113344', clarity: 0}}, 0.5, 3.0);
  assert.ok(scene.fog.isFogExp2 && scene.fog !== expAir);
  assert.ok(Number.isFinite(scene.fog.density) && scene.fog.density > 0);
  assert.ok(scene.fog.color.equals(scene.background));
  rExp();
  assert.equal(scene.fog, expAir);
  assert.equal(expAir.density, 0.015);
  assert.equal(sunDisk.visible, false);

  // 3. Terrestrial fog OFF: marine fog still engages and matches background, restores to null
  scene.fog = null;
  const plainBg = new T.Color('#ddeeff');
  scene.background = plainBg;
  const rNoFog = apply(scene, volume, 0.25, 4.0);
  assert.ok(scene.fog?.isFog, 'Marine fog must engage even when terrestrial fog is disabled');
  assert.ok(scene.fog.color.equals(scene.background));
  assert.equal(scene.background.getHexString(), '1a4c6e');
  rNoFog();
  assert.equal(scene.fog, null);
  assert.equal(scene.background, plainBg);
});

test('procedural ocean foam is bounded, elongated, animated, antialiased, and fades cleanly before horizon', () => {
  const oceanCfg = normalizeWater({...waterPresets.ocean});
  const mesh = makeWaterMesh({x: 0, y: 0, z: 0, w: 80, h: 4, d: 80, yaw: 0, water: oceanCfg});
  const fs = mesh.material.fragmentShader;

  // Verify required procedural foam structure & AA guards in GLSL
  assert.match(fs, /\bfoamPatch\b/);
  assert.match(fs, /\bfoamDetail\b/);
  assert.match(fs, /float\s+crestAA=clamp\(fwidth\(crestLevel\),\s*\.022,\s*\.16\);/);
  assert.match(fs, /float\s+strandAA=min\(\.18,\s*fwidth\(strand\)\);/);
  assert.match(fs, /\bfloat\s+lace=/);
  assert.match(fs, /\bfloat\s+breakup=/);
  assert.match(fs, /1\.-smoothstep\(30\.,100\.,distance\(cameraPosition,worldPoint\)\)/);
  mesh.geometry.dispose();
  mesh.material.dispose();

  // Exact numerical port of the GLSL foam function to verify bounds, selectivity, animation, and horizon fade
  const fract = (x) => x - Math.floor(x);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const mix = (a, b, t) => a + (b - a) * t;
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const waterHash = (px, py) => {
    let qx = fract(px * 0.1031), qy = fract(py * 0.1031), qz = fract(px * 0.1031);
    const d = qx * (qy + 33.33) + qy * (qz + 33.33) + qz * (qx + 33.33);
    qx += d; qy += d; qz += d;
    return fract((qx + qy) * qz);
  };
  const waterNoise = (px, py) => {
    const ix = Math.floor(px), iy = Math.floor(py);
    let fx = px - ix, fy = py - iy;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    return mix(
      mix(waterHash(ix, iy), waterHash(ix + 1, iy), fx),
      mix(waterHash(ix, iy + 1), waterHash(ix + 1, iy + 1), fx),
      fy
    );
  };

  function evalFoamMask(cfg, vol, gx, gz, t, dist, fwidthCrest = 0.03) {
    if (!(cfg.foam > 0 && vol.amplitude > 0)) return 0;
    const p = Math.sin(gx * vol.modulation[0][0] + gz * vol.modulation[0][1] - t * vol.modulation[0][2] + vol.modulation[0][3]);
    const q = Math.sin(gx * vol.modulation[1][0] + gz * vol.modulation[1][1] - t * vol.modulation[1][2] + vol.modulation[1][3]);
    let swell = 0;
    for (let i = 0; i < 6; i++) {
      const [kx, kz, spd, wt, off] = vol.terms[i];
      const skew = Math.cos(i * 1.75) * (1 - 0.09 * i);
      swell += wt * Math.sin(gx * kx + gz * kz - t * spd + off + cfg.irregularity * (1.9 * p + 1.2 * skew * q) * skew);
    }
    swell *= (1 - cfg.irregularity * 0.34 * (1 - p * q));
    const fpx = gz / Math.max(0.35, cfg.wavelength) - t * cfg.speed * 0.18;
    const fpy = -gx / Math.max(0.35, cfg.wavelength) + t * cfg.speed * 0.025;
    const wx = waterNoise(fpx * 1.4 + 4.2, fpy * 0.9 + 9.7) - 0.5;
    const wy = waterNoise(fpx * 0.9 + 13.1, fpy * 1.7 + 2.8) - 0.5;
    const wpx = fpx + wx * 0.42, wpy = fpy + wy * 0.42;
    const foamPatch = waterNoise(wpx * 2.3 + 17.3, wpy * 0.95 + 5.1);
    const foamDetail = waterNoise(wpx * 6.8 + 3.7, wpy * 2.9 + 11.4);
    const crestLevel = swell + (foamPatch - 0.5) * 0.14 + (foamDetail - 0.5) * 0.06;
    const crestAA = clamp(fwidthCrest, 0.022, 0.16);
    const crest = smoothstep(cfg.foamThreshold + 0.05 - crestAA, cfg.foamThreshold + 0.26 + crestAA, crestLevel);
    const dfx = Math.sin(gx * 0.83 - gz * 0.47 + t * cfg.speed * 0.42 + swell * 2.4);
    const dfy = Math.cos(gx * 0.39 + gz * 0.91 - t * cfg.speed * 0.29);
    const strand = waterNoise(wpx * 24 + dfx * 0.45, wpy * 5.4 + dfy * 0.45);
    const lace = 1 - smoothstep(0.04, 0.18 + Math.min(0.18, 0.04), Math.abs(strand - 0.50));
    const wisps = smoothstep(0.38, 0.78, foamDetail);
    const breakup = smoothstep(0.40, 0.72, foamPatch) * mix(0.35, 1, wisps);
    return cfg.foam * crest * breakup * lace * smoothstep(0.025, 0.18, vol.amplitude) * (1 - smoothstep(30, 100, dist));
  }

  const vol = waterVolume({x: 0, y: 0, z: 0, w: 80, h: 4, d: 80, yaw: 0, water: oceanCfg});
  let maxMask = 0, activeCount = 0, total = 0, deltaTimeSum = 0;
  for (let gx = -24; gx < 24; gx += 0.75) {
    for (let gz = -24; gz < 24; gz += 0.75) {
      total++;
      const m0 = evalFoamMask(oceanCfg, vol, gx, gz, 1.0, Math.hypot(gx, gz));
      const m1 = evalFoamMask(oceanCfg, vol, gx, gz, 3.5, Math.hypot(gx, gz));
      assert.ok(m0 >= 0 && m0 <= oceanCfg.foam + 1e-9, `Foam mask out of bounds: ${m0}`);
      if (m0 > 0.05) activeCount++;
      if (m0 > maxMask) maxMask = m0;
      deltaTimeSum += Math.abs(m1 - m0);
      // Distance >= 100m must completely extinguish foam for clean horizon continuity
      assert.equal(evalFoamMask(oceanCfg, vol, gx, gz, 1.0, 100), 0);
    }
  }
  const coverage = activeCount / total;
  assert.ok(coverage > 0.002 && coverage < 0.08, `Ocean whitecap coverage should be selective crests (got ${(coverage * 100).toFixed(2)}%)`);
  assert.ok(maxMask > 0.45, `Ocean whitecaps should reach crisp peak intensity (got ${maxMask.toFixed(3)})`);
  assert.ok(deltaTimeSum > 1, 'Ocean foam should animate over time');

  // Extreme grazing fwidth must not bleed foam into deep wave troughs (crestLevel <= 0)
  const clampedAA = Math.min(0.16, Math.max(0.022, 0.8));
  assert.ok(oceanCfg.foamThreshold + 0.05 - clampedAA > 0.15, 'Clamped crestAA keeps troughs foam-free at grazing angles');

  // Calm & rides presets must produce zero foam
  for (const preset of ['calme', 'rides']) {
    const cfg = normalizeWater({...waterPresets[preset]});
    const pVol = waterVolume({x: 0, y: 0, z: 0, w: 20, h: 2, d: 20, yaw: 0, water: cfg});
    assert.equal(evalFoamMask(cfg, pVol, 2, 3, 1, 5), 0);
  }
});

test('waterReflectionProfile 1/10..10/10 curve is monotonic, calibrated at 4/10 and 10/10, and shader implements 9-tap circular blur', () => {
  const profiles = [];
  for (let q = 1; q <= 10; q++) {
    const p = waterReflectionProfile(q);
    assert.equal(p.quality, q);
    assert.equal(p.height, Math.round(p.width * 0.6));
    profiles.push(p);
  }
  // Exact calibrated anchors
  assert.deepEqual(profiles[3], {quality: 4, width: 320, height: 192, blur: 0.90, interval: 28});
  assert.deepEqual(profiles[9], {quality: 10, width: 960, height: 576, blur: 0.05, interval: 16});

  // Strict monotonicity across 1/10..10/10
  for (let i = 1; i < profiles.length; i++) {
    assert.ok(profiles[i].width > profiles[i - 1].width, `width must increase from q=${i} to q=${i + 1}`);
    assert.ok(profiles[i].blur < profiles[i - 1].blur, `blur must decrease from q=${i} to q=${i + 1}`);
    assert.ok(profiles[i].interval <= profiles[i - 1].interval, `interval must not increase from q=${i} to q=${i + 1}`);
  }

  // Clamping and fallback defaults
  assert.equal(waterReflectionProfile(-5).quality, 1);
  assert.equal(waterReflectionProfile(0).quality, 1);
  assert.equal(waterReflectionProfile(99).quality, 10);
  assert.equal(waterReflectionProfile(NaN).quality, 7);
  assert.equal(waterReflectionProfile(undefined).quality, 7);

  // Verify 9-tap Gaussian blur in fragment shader
  const mesh = makeWaterMesh({x: 0, y: 0, z: 0, w: 12, h: 3, d: 12, yaw: 0, water: normalizeWater({...waterPresets.calme})});
  const taps = mesh.material.fragmentShader.match(/texture2D\(sceneReflection,/g) || [];
  assert.equal(taps.length, 9, 'Fragment shader must perform exactly 9 taps for sceneReflection blur');
  assert.match(mesh.material.fragmentShader, /sceneReflectionBlur/);
  assert.match(mesh.material.fragmentShader, /localReflected\.rgb\/max\(localReflected\.a,\.001\)/);
  mesh.geometry.dispose();
  mesh.material.dispose();
});

test('strict VR safety: zero planar mirror passes while WebXR is presenting, native XR preserved, baked probe reused as env lookup', () => {
  const scene = new T.Scene();
  const skyEnv = new T.Texture();
  skyEnv.mapping = T.CubeUVReflectionMapping;
  skyEnv.image = {width: 768, height: 1024};
  scene.environment = skyEnv;
  scene.environmentRotation.y = 0.85;

  const bakedProbe = new T.Texture();
  bakedProbe.mapping = T.CubeUVReflectionMapping;
  bakedProbe.image = {width: 336, height: 256};

  const piece = {x: 0, y: -1, z: 0, w: 16, h: 2, d: 16, yaw: 0, water: normalizeWater({...waterPresets.calme, localReflection: true})};
  const mesh = makeWaterMesh(piece);
  mesh.userData.bakedReflection = bakedProbe;
  const volume = waterVolume(piece);
  const surface = {mesh, volume};

  const camera = new T.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, 2, 3);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();

  // Case A: Already presenting in WebXR -> even if caller passes enabled=true, ZERO planar passes and zero XR flag mutations
  const vrRenderer = makeMockRenderer({isPresenting: true, xrEnabled: true});
  const vrReflect = createWaterReflection(vrRenderer, scene, null);
  for (let frame = 0; frame < 10; frame++) {
    vrReflect([surface], camera.position, camera, frame * 50, true, 10);
  }
  assert.equal(vrRenderer.passes, 0, 'WebXR must execute zero per-frame planar reflection passes');
  assert.equal(vrRenderer.xrEnabledMutations, 0, 'WebXR must never toggle renderer.xr.enabled');
  assert.equal(mesh.material.uniforms.sceneReflection.value, null);
  assert.equal(mesh.material.uniforms.sceneReflectionMix.value, 0);
  assert.equal(mesh.userData.bakedReflection, bakedProbe, 'Baked probe must be preserved in VR');

  // Water onBeforeRender in VR uses bakedProbe as ordinary env lookup with zero sky rotation
  mesh.onBeforeRender(vrRenderer, scene);
  assert.equal(mesh.material.uniforms.useEnvironment.value, 1);
  assert.equal(mesh.material.uniforms.localEnvironment.value, 1);
  assert.equal(mesh.material.uniforms.waterEnvironment.value, bakedProbe);
  assert.equal(mesh.material.uniforms.envRotation.value.x, 1);
  assert.equal(mesh.material.uniforms.envRotation.value.y, 0);

  // Case B: Desktop -> Enter VR transition clears active planar reflection cleanly and never renders again in VR
  const deskRenderer = makeMockRenderer({isPresenting: false, xrEnabled: true});
  const reflect = createWaterReflection(deskRenderer, scene, null);
  reflect([surface], camera.position, camera, 0, true, 4);
  assert.equal(deskRenderer.passes, 1);
  assert.equal(mesh.material.uniforms.sceneReflectionBlur.value, 0.90);
  assert.ok(mesh.material.uniforms.sceneReflectionMix.value > 0.8);

  // Upgrade quality to 10/10 on desktop -> blur drops to 0.05 and target resizes on next interval
  reflect([surface], camera.position, camera, 20, true, 10);
  assert.equal(deskRenderer.passes, 2);
  assert.equal(mesh.material.uniforms.sceneReflectionBlur.value, 0.05);

  // Transition into WebXR mid-session
  deskRenderer.xr.isPresenting = true;
  const passesBeforeVr = deskRenderer.passes;
  const xrMutBeforeVr = deskRenderer.xrEnabledMutations;
  reflect([surface], camera.position, camera, 60, true, 10);
  reflect([surface], camera.position, camera, 120, true, 10);
  assert.equal(deskRenderer.passes, passesBeforeVr, 'Entering VR must immediately halt all planar passes');
  assert.equal(deskRenderer.xrEnabledMutations, xrMutBeforeVr, 'Entering VR must not touch renderer.xr.enabled');
  assert.equal(mesh.material.uniforms.sceneReflection.value, null);
  assert.equal(mesh.material.uniforms.sceneReflectionMix.value, 0);
  assert.equal(mesh.userData.bakedReflection, bakedProbe);

  // Clearing scene.environment & baked probe clears waterEnvironment uniform without leaking stale texture
  delete mesh.userData.bakedReflection;
  scene.environment = null;
  mesh.onBeforeRender(deskRenderer, scene);
  assert.equal(mesh.material.uniforms.useEnvironment.value, 0);
  assert.equal(mesh.material.uniforms.waterEnvironment.value, null);

  mesh.geometry.dispose();
  mesh.material.dispose();
});

test('planar reflection skips capture when camera world Y is below water surface', () => {
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, -0.5, 2); // below top=0
  camera.updateMatrixWorld();
  const renderer = makeMockRenderer({isPresenting: false, xrEnabled: false});
  const piece = {x: 0, y: -1, z: 0, w: 12, h: 2, d: 12, yaw: 0, water: normalizeWater({...waterPresets.calme})};
  const mesh = makeWaterMesh(piece);
  const surface = {mesh, volume: waterVolume(piece)};
  const reflect = createWaterReflection(renderer, scene, null);
  // Even if caller passes a position vector slightly above top while camera is submerged, skip planar capture
  reflect([surface], new T.Vector3(0, 0.5, 2), camera, 0, true, 7);
  assert.equal(renderer.passes, 0);
  assert.equal(mesh.material.uniforms.sceneReflectionMix.value, 0);
  mesh.geometry.dispose();
  mesh.material.dispose();
});

test('water geometry stays within strict triangle budget on large basins and matches CPU wave height bounds', () => {
  const triCount = (mesh) => mesh.geometry.index.count / 3;

  // 1. Huge calm lake: 500m x 500m -> only 2 triangles
  const calmLake = makeWaterMesh({x: 0, y: 0, z: 0, w: 500, h: 10, d: 500, yaw: 0, water: normalizeWater({...waterPresets.calme})});
  assert.equal(triCount(calmLake), 2, 'Calm flat water should use exactly 2 triangles regardless of basin size');
  calmLake.geometry.dispose();
  calmLake.material.dispose();

  // 2. Calm bent river: 12m x 100m -> 1 column x bounded rows
  const bentRiver = makeWaterMesh({x: 0, y: 0, z: 0, w: 12, h: 4, d: 100, yaw: 0, water: normalizeWater({...waterPresets.calme, bend: 0.45})});
  assert.ok(triCount(bentRiver) <= 96 * 2, `Bent calm river triangle budget exceeded: ${triCount(bentRiver)}`);
  bentRiver.geometry.dispose();
  bentRiver.material.dispose();

  // 3. Huge animated ocean basins (200m and 2000m) + extreme raw detail override: strictly capped at 96x96x2 = 18,432 triangles
  for (const [w, d, detail] of [[200, 200, 0], [2000, 2000, 0], [400, 400, 500]]) {
    const piece = {x: 0, y: 0, z: 0, w, h: 10, d, yaw: 30, water: normalizeWater({...waterPresets.ocean, detail})};
    const ocean = makeWaterMesh(piece);
    const tris = triCount(ocean);
    assert.ok(tris <= 96 * 96 * 2, `Ocean (${w}x${d}, detail=${detail}) exceeded 18,432 triangle cap: ${tris}`);
    assert.ok(tris >= 32, 'Animated ocean must still tessellate waves');
    const vol = waterVolume(piece);
    const hCenter = waterSurfaceHeight(vol, 0, 0, 1.5);
    assert.ok(Math.abs(hCenter - vol.top) <= vol.amplitude + 1e-6, 'CPU wave height must stay within top ± amplitude');
    assert.equal(waterAt([vol], 0, 0, vol.bottom + 0.5, vol.bottom + 0.5, 1.5), vol);
    assert.equal(waterAt([vol], w * 2, d * 2, vol.bottom + 0.5, vol.bottom + 0.5, 1.5), null);
    ocean.geometry.dispose();
    ocean.material.dispose();
  }
});
