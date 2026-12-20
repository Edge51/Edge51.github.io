/**
 * /merry-christmas — a little 3D Christmas card.
 *
 * Source for assets/js/merry-christmas.js.
 * Rebuild (from the repository root):
 *   npm install three@0.160.0 esbuild
 *   NODE_PATH=./node_modules npx esbuild _src/merry-christmas.js \
 *     --bundle --minify --format=iife --target=es2019 \
 *     --outfile=assets/js/merry-christmas.js
 *
 * Everything in the scene is procedural: no image/model downloads.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const MOBILE_BREAKPOINT = 900;

/* -------------------------------------------------------------------------- */
/*  Small utilities                                                           */
/* -------------------------------------------------------------------------- */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sceneRandom = mulberry32(20261225);
const rr = (min, max) => min + (max - min) * sceneRandom();
const pick = (list) => list[Math.floor(sceneRandom() * list.length)];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const smoothstep = (min, max, value) => {
  const x = clamp((value - min) / (max - min), 0, 1);
  return x * x * (3 - 2 * x);
};

/* -------------------------------------------------------------------------- */
/*  Procedural textures & geometry helpers                                    */
/* -------------------------------------------------------------------------- */

function createGlowTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.18, 'rgba(255,255,255,0.92)');
  gradient.addColorStop(0.42, 'rgba(255,255,255,0.4)');
  gradient.addColorStop(0.72, 'rgba(255,255,255,0.08)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

function createBarkTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(99);
  ctx.fillStyle = '#3d2919';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < 190; i += 1) {
    const x = rand() * canvas.width;
    const y = rand() * canvas.height;
    const length = 18 + rand() * 90;
    const light = rand() > 0.52;
    ctx.strokeStyle = light
      ? `rgba(126, 88, 54, ${0.1 + rand() * 0.24})`
      : `rgba(22, 12, 7, ${0.12 + rand() * 0.3})`;
    ctx.lineWidth = 0.6 + rand() * 2.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(
      x + (rand() - 0.5) * 7, y + length * 0.35,
      x + (rand() - 0.5) * 9, y + length * 0.7,
      x + (rand() - 0.5) * 7, y + length
    );
    ctx.stroke();
  }

  for (let i = 0; i < 7; i += 1) {
    const x = rand() * canvas.width;
    const y = rand() * canvas.height;
    ctx.strokeStyle = 'rgba(18, 10, 6, 0.45)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(x, y, 8 + rand() * 9, 3 + rand() * 4, rand() * Math.PI, 0, TAU);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  return texture;
}

function createSnowBumpTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  const noise = mulberry32(5150);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x / size) * TAU;
      const v = (y / size) * TAU;
      let n = 0.5
        + 0.2 * Math.sin(u * 3 + v * 2)
        + 0.1 * Math.sin(u * 7 - v * 5 + 1.3)
        + 0.06 * Math.sin(u * 13 + v * 11 + 0.7)
        + 0.05 * Math.sin(u * 19 - v * 17 + 2.1)
        + (noise() - 0.5) * 0.22;
      n = clamp(n, 0, 1);
      const value = Math.round(n * 255);
      const index = (y * size + x) * 4;
      image.data[index] = value;
      image.data[index + 1] = value;
      image.data[index + 2] = value;
      image.data[index + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(38, 38);
  return texture;
}

function createCandyStripeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f7eedf';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#bd1720';
  for (let x = -64; x < 128; x += 32) {
    ctx.fillRect(x, 0, 16, 64);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(0, 0, 64, 3);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function createStarShape(outerRadius, innerRadius) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = Math.PI / 2 + (i * Math.PI) / 5;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function createSnowflakeGeometry() {
  const pieces = [];

  const addBar = (angle, length, width, offset = 0) => {
    const bar = new THREE.BoxGeometry(width, length, 0.02);
    // Rotating a Y-aligned bar by angle points it along (-sin, cos).
    bar.rotateZ(angle);
    bar.translate(-Math.sin(angle) * offset, Math.cos(angle) * offset, 0);
    pieces.push(bar);
  };

  const armAngles = [0, Math.PI / 3, (Math.PI * 2) / 3];
  for (const angle of armAngles) {
    addBar(angle, 0.5, 0.03);
    for (const side of [-1, 1]) {
      for (const offset of [0.14, 0.195]) {
        const branchAngle = angle + side * 0.62;
        const bar = new THREE.BoxGeometry(0.018, 0.13, 0.02);
        bar.rotateZ(branchAngle);
        bar.translate(-Math.sin(angle) * offset, Math.cos(angle) * offset, 0);
        pieces.push(bar);
      }
    }
  }

  const geometry = mergeGeometries(pieces, false);
  pieces.forEach((piece) => piece.dispose());
  geometry.center();
  return geometry;
}

function createCaneGeometry(texture) {
  const points = [
    new THREE.Vector3(0, -0.45, 0),
    new THREE.Vector3(0, -0.1, 0),
    new THREE.Vector3(0, 0.12, 0),
    new THREE.Vector3(0.018, 0.25, 0),
    new THREE.Vector3(0.075, 0.335, 0),
    new THREE.Vector3(0.155, 0.365, 0),
    new THREE.Vector3(0.225, 0.32, 0),
    new THREE.Vector3(0.26, 0.23, 0),
    new THREE.Vector3(0.265, 0.14, 0),
  ];
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.35);
  const geometry = new THREE.TubeGeometry(curve, 64, 0.031, 8, false);
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i += 1) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    uv.setXY(i, v + u * 4.2, u);
  }
  uv.needsUpdate = true;
  geometry.userData.texture = texture;
  return geometry;
}

function createBellGeometry() {
  const profile = [
    new THREE.Vector2(0.155, 0.0),
    new THREE.Vector2(0.15, 0.016),
    new THREE.Vector2(0.125, 0.04),
    new THREE.Vector2(0.09, 0.09),
    new THREE.Vector2(0.068, 0.15),
    new THREE.Vector2(0.05, 0.22),
    new THREE.Vector2(0.03, 0.27),
    new THREE.Vector2(0.015, 0.295),
    new THREE.Vector2(0.0, 0.31),
  ];
  const geometry = new THREE.LatheGeometry(profile, 24);
  geometry.translate(0, -0.155, 0);
  geometry.computeVertexNormals();
  return geometry;
}

/* -------------------------------------------------------------------------- */
/*  The scene                                                                 */
/* -------------------------------------------------------------------------- */

function boot() {
  if (window.__XMAS_BOOTED__) return;
  window.__XMAS_BOOTED__ = true;

  const canvas = document.getElementById('scene');
  const loader = document.getElementById('loader');
  if (!canvas) return;

  const isMobile = () => window.innerWidth <= MOBILE_BREAKPOINT;
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const motionScale = prefersReducedMotion ? 0.3 : 1;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile() ? 1.5 : 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x03060d);
  scene.fog = new THREE.FogExp2(0x0c182c, 0.013);

  // Cool night (default) and a warmer, amber-lit counterpoint. The UI switch
  // blends these values in the render loop, while the matching CSS rules warm
  // the overlays, controls and cards.
  const themeBase = {
    background: new THREE.Color(0x03060d),
    fog: new THREE.Color(0x0c182c),
    exposure: 1.02,
    skyTop: new THREE.Color(0x02040b),
    skyMid: new THREE.Color(0x081123),
    skyHorizon: new THREE.Color(0x13213a),
    skyWarm: new THREE.Color(0x3b2517),
    hemisphereSky: new THREE.Color(0x9cb8e8),
    hemisphereGround: new THREE.Color(0x080d16),
    hemisphereIntensity: 0.6,
    key: new THREE.Color(0xfff0dc),
    keyIntensity: 3.4,
    rim: new THREE.Color(0x6c91ff),
    rimIntensity: 2.0,
    fill: new THREE.Color(0xc7dcff),
    fillIntensity: 1.05,
    treeGlow: new THREE.Color(0xffb768),
    treeGlowIntensity: 5.5,
    starLight: new THREE.Color(0xffc980),
    snow: new THREE.Color(0xd7e4f3),
    snowmanSnow: new THREE.Color(0xe8f1fc),
    snowTint: new THREE.Color().setRGB(0.9, 0.94, 1.0),
    moon: new THREE.Color(0x9fb9ff),
    moonCore: new THREE.Color(0xe4ecff),
    moonOpacity: 0.34,
    moonCoreOpacity: 0.85,
  };
  const themeWarm = {
    background: new THREE.Color(0x0b0605),
    fog: new THREE.Color(0x20100d),
    exposure: 1.03,
    skyTop: new THREE.Color(0x090505),
    skyMid: new THREE.Color(0x1d0e0f),
    skyHorizon: new THREE.Color(0x352017),
    skyWarm: new THREE.Color(0x6e2f14),
    hemisphereSky: new THREE.Color(0xf7cfa8),
    hemisphereGround: new THREE.Color(0x160a07),
    hemisphereIntensity: 0.65,
    key: new THREE.Color(0xffdfba),
    keyIntensity: 3.45,
    rim: new THREE.Color(0xffa35a),
    rimIntensity: 2.15,
    fill: new THREE.Color(0xffd0a5),
    fillIntensity: 1.05,
    treeGlow: new THREE.Color(0xff9a4a),
    treeGlowIntensity: 5.9,
    starLight: new THREE.Color(0xffb05a),
    snow: new THREE.Color(0xe2cbb0),
    snowmanSnow: new THREE.Color(0xe4d1b7),
    snowTint: new THREE.Color().setRGB(1.0, 0.92, 0.82),
    moon: new THREE.Color(0xffb36a),
    moonCore: new THREE.Color(0xffedcf),
    moonOpacity: 0.34,
    moonCoreOpacity: 0.85,
    starColor: new THREE.Color(0xffd4a4),
    lightTint: new THREE.Color(0xffae60),
  };
  let warmMix = 0;
  let warmMixTarget = 0;

  const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.1, 400);
  camera.position.set(0, 4.8, 15.5);

  /* -------------------------------- Lights -------------------------------- */

  const hemisphere = new THREE.HemisphereLight(0x9cb8e8, 0x080d16, 0.6);
  scene.add(hemisphere);

  const keyLight = new THREE.DirectionalLight(0xfff0dc, 3.4);
  keyLight.position.set(8, 13, 8);
  keyLight.target.position.set(0, 3.6, 0);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(isMobile() ? 1024 : 2048, isMobile() ? 1024 : 2048);
  keyLight.shadow.camera.left = -9;
  keyLight.shadow.camera.right = 9;
  keyLight.shadow.camera.top = 9;
  keyLight.shadow.camera.bottom = -6;
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 38;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.035;
  keyLight.shadow.camera.updateProjectionMatrix();
  scene.add(keyLight);
  scene.add(keyLight.target);

  const rimLight = new THREE.DirectionalLight(0x6c91ff, 2.0);
  rimLight.position.set(-9, 7, -8);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xc7dcff, 1.05);
  fillLight.position.set(-3, 2, 12);
  scene.add(fillLight);

  const treeGlow = new THREE.PointLight(0xffb768, 5.5, 9, 2);
  treeGlow.position.set(0, 3.3, 0);
  scene.add(treeGlow);

  const starLight = new THREE.PointLight(0xffc980, 3, 10, 2);
  starLight.position.set(0, 7.55, 0);
  scene.add(starLight);

  /* ------------------------------ Environment ----------------------------- */

  function createEnvironmentMap() {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x02040a);
    const plane = new THREE.PlaneGeometry(1, 1);

    const addPanel = (rgb, position, scale) => {
      const material = new THREE.MeshBasicMaterial({
        color: new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2]),
        side: THREE.DoubleSide,
        fog: false,
      });
      const panel = new THREE.Mesh(plane, material);
      panel.position.set(position[0], position[1], position[2]);
      panel.scale.set(scale[0], scale[1], 1);
      panel.lookAt(0, 3.8, 0);
      envScene.add(panel);
    };

    // Warm window light, cool moon light and a few crisp glints.
    addPanel([4.2, 2.3, 1.0], [11, 7, 7], [8, 8]);
    addPanel([0.55, 1.15, 3.0], [-12, 6, -5], [9, 8]);
    addPanel([1.5, 1.35, 1.2], [0, 15, 1], [6, 10]);
    addPanel([1.8, 0.22, 0.2], [-7, 2.5, 8], [3, 5]);
    addPanel([0.25, 1.1, 0.5], [8, 1.5, -7], [3, 4]);
    addPanel([7.0, 4.2, 1.9], [7, 5, 10], [1.2, 1.2]);
    addPanel([1.6, 3.8, 6.5], [-8, 5, 6], [1.2, 1.2]);
    addPanel([4.8, 4.0, 3.2], [-1, 8, 12], [0.8, 0.8]);

    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const target = pmrem.fromScene(envScene, 0.035);
    pmrem.dispose();
    envScene.traverse((object) => {
      if (object.isMesh) {
        object.geometry.dispose();
        object.material.dispose();
      }
    });
    return target.texture;
  }

  scene.environment = createEnvironmentMap();

  /* --------------------------------- Sky ---------------------------------- */

  const skyMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(0x02040b) },
      uMid: { value: new THREE.Color(0x081123) },
      uHorizon: { value: new THREE.Color(0x13213a) },
      uWarm: { value: new THREE.Color(0x3b2517) },
    },
    vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: `
      varying vec3 vWorldPosition;
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uWarm;
      void main() {
        vec3 direction = normalize(vWorldPosition);
        float height = direction.y;
        vec3 color = mix(uHorizon, uMid, smoothstep(0.0, 0.24, height));
        color = mix(color, uTop, smoothstep(0.2, 0.86, height));
        float band = exp(-pow(height * 4.4, 2.0));
        float azimuth = atan(direction.x, direction.z);
        color += uWarm * band * (0.38 + 0.18 * sin(azimuth * 2.0 + 0.8));
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(150, 40, 24), skyMaterial);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  const glowTexture = createGlowTexture(128);
  const dotTexture = createGlowTexture(64);

  // A soft moon behind the tree, far enough away that it never feels in front.
  const moon = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0x9fb9ff,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  moon.position.set(38, 30, -92);
  moon.scale.set(9, 9, 1);
  scene.add(moon);

  const moonCore = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0xe4ecff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  moonCore.position.copy(moon.position);
  moonCore.scale.set(1.6, 1.6, 1);
  scene.add(moonCore);

  /* -------------------------------- Stars --------------------------------- */

  const starGroups = [];
  function addStarGroup(count, size, minY, opacityBase) {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const color = new THREE.Color();
    for (let i = 0; i < count; i += 1) {
      const theta = rr(0, TAU);
      const y = rr(minY, 0.96);
      const ring = Math.sqrt(Math.max(0, 1 - y * y));
      const radius = rr(85, 138);
      positions[i * 3] = Math.cos(theta) * ring * radius;
      positions[i * 3 + 1] = y * radius;
      positions[i * 3 + 2] = Math.sin(theta) * ring * radius;
      const tint = sceneRandom();
      if (tint < 0.12) color.setHSL(0.08, 0.5, rr(0.62, 0.9));
      else if (tint < 0.35) color.setHSL(0.6, 0.35, rr(0.6, 0.88));
      else color.setHSL(0.58, 0.08, rr(0.65, 0.95));
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({
      size,
      map: dotTexture,
      transparent: true,
      opacity: opacityBase,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      sizeAttenuation: true,
      fog: false,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    scene.add(points);
    starGroups.push({ material, baseColor: material.color.clone(), opacityBase, phase: rr(0, TAU), speed: rr(0.35, 0.7) });
  }
  addStarGroup(isMobile() ? 420 : 720, 0.34, 0.03, 0.72);
  addStarGroup(isMobile() ? 180 : 300, 0.62, 0.12, 0.9);

  /* --------------------------------- Ground ------------------------------- */

  const snowBump = createSnowBumpTexture();
  const snowMaterial = new THREE.MeshStandardMaterial({
    color: 0xd7e4f3,
    roughness: 0.82,
    metalness: 0.0,
    bumpMap: snowBump,
    bumpScale: 0.06,
    envMapIntensity: 0.22,
  });
  // Invisible hit targets used for tap / click interactions. They never write
  // colour or depth, but remain raycastable.
  const interactiveHitMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    colorWrite: false,
  });

  const groundGeometry = new THREE.PlaneGeometry(170, 170, 120, 120);
  groundGeometry.rotateX(-Math.PI / 2);
  {
    const position = groundGeometry.attributes.position;
    for (let i = 0; i < position.count; i += 1) {
      const x = position.getX(i);
      const z = position.getZ(i);
      const distance = Math.hypot(x, z);
      const fade = smoothstep(4.5, 14, distance);
      const height = (
        Math.sin(x * 0.33 + 1.4) * Math.cos(z * 0.27 - 0.6) * 0.17
        + Math.sin((x + z) * 0.45) * 0.05
      ) * fade;
      position.setY(i, height - 0.03);
    }
    groundGeometry.computeVertexNormals();
  }
  const ground = new THREE.Mesh(groundGeometry, snowMaterial);
  ground.receiveShadow = true;
  ground.frustumCulled = false;
  scene.add(ground);

  // A gentle snow mound under the tree, and a few drifts around it.
  const driftGeometry = new THREE.SphereGeometry(1, 48, 24, 0, TAU, 0, Math.PI / 2);
  function addDrift(x, y, z, sx, sy, sz, castShadow = false) {
    const drift = new THREE.Mesh(driftGeometry, snowMaterial);
    drift.position.set(x, y, z);
    drift.scale.set(sx, sy, sz);
    drift.receiveShadow = true;
    drift.castShadow = castShadow;
    drift.frustumCulled = false;
    scene.add(drift);
  }
  addDrift(0, 0, 0, 3.75, 0.16, 3.75);
  addDrift(5.7, 0, 2.8, 2.2, 0.27, 1.6);
  addDrift(-5.4, 0, 3.4, 1.85, 0.22, 1.45);
  addDrift(-6.8, 0, -3.6, 2.5, 0.3, 1.8);
  addDrift(7.1, 0, -4.2, 2.65, 0.28, 2.0);
  addDrift(2.6, 0, 6.3, 1.7, 0.18, 1.15);
  addDrift(-2.8, 0, 6.6, 1.45, 0.15, 1.0);

  // Snow ground sparkles.
  {
    const count = isMobile() ? 90 : 150;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const angle = rr(0, TAU);
      const radius = Math.sqrt(sceneRandom()) * 9.5;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = rr(0.04, 0.28);
      positions[i * 3 + 2] = Math.sin(angle) * radius;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      size: 0.085,
      map: dotTexture,
      color: 0xdbe9ff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      fog: false,
    });
    const sparkles = new THREE.Points(geometry, material);
    sparkles.frustumCulled = false;
    scene.add(sparkles);
    starGroups.push({ material, baseColor: material.color.clone(), opacityBase: 0.85, phase: 1.7, speed: 0.55 });
  }

  /* --------------------------------- Tree --------------------------------- */

  const TREE = {
    yStart: 1.0,
    yEnd: 7.05,
    tierCount: 14,
    baseRadius: 2.6,
    tipRadius: 0.18,
  };

  const radiusAt = (y) => {
    const u = clamp((y - TREE.yStart) / (TREE.yEnd - TREE.yStart), 0, 1);
    return TREE.tipRadius + TREE.baseRadius * Math.pow(1 - u, 1.08);
  };

  const treeGroup = new THREE.Group();
  scene.add(treeGroup);

  const trunkTexture = createBarkTexture();
  const trunkMaterial = new THREE.MeshStandardMaterial({
    map: trunkTexture,
    roughness: 0.93,
    metalness: 0.0,
    envMapIntensity: 0.18,
  });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.27, 1.45, 18, 5), trunkMaterial);
  trunk.position.y = 0.72;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  treeGroup.add(trunk);

  // A dark inner cone gives the needles something to sit in front of.
  {
    const points = [];
    const steps = 28;
    for (let i = 0; i <= steps; i += 1) {
      const y = 0.82 + (i / steps) * 6.4;
      points.push(new THREE.Vector2(Math.max(0.035, radiusAt(y) * 0.58), y));
    }
    const geometry = new THREE.LatheGeometry(points, 48);
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i += 1) {
      const x = position.getX(i);
      const z = position.getZ(i);
      const y = position.getY(i);
      const theta = Math.atan2(z, x);
      const radial = Math.hypot(x, z);
      if (radial > 0.04) {
        const scale = 1 + 0.055 * Math.sin(theta * 11 + y * 2.6) + 0.025 * Math.sin(theta * 23 - y * 5.1);
        position.setX(i, x * scale);
        position.setZ(i, z * scale);
      }
    }
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      color: 0x05110a,
      roughness: 0.98,
      metalness: 0.0,
      envMapIntensity: 0.08,
    });
    const inner = new THREE.Mesh(geometry, material);
    inner.castShadow = true;
    inner.receiveShadow = true;
    inner.frustumCulled = false;
    treeGroup.add(inner);
  }

  const needlePalette = [];
  for (let i = 0; i < 14; i += 1) {
    const c = new THREE.Color();
    c.setHSL(rr(0.32, 0.38), rr(0.42, 0.68), rr(0.16, 0.31));
    needlePalette.push(c);
  }
  const lightNeedlePalette = [];
  for (let i = 0; i < 8; i += 1) {
    const c = new THREE.Color();
    c.setHSL(rr(0.32, 0.38), rr(0.4, 0.6), rr(0.3, 0.41));
    lightNeedlePalette.push(c);
  }

  const needleItems = [];
  const boneItems = [];
  const tiers = [];
  const bonePalette = [];
  for (let i = 0; i < 6; i += 1) {
    const c = new THREE.Color();
    c.setHSL(0.08, rr(0.25, 0.4), rr(0.12, 0.2));
    bonePalette.push(c);
  }

  function addBone(from, to, radius, color) {
    boneItems.push({ from: from.clone(), to: to.clone(), radius, color });
  }

  function addNeedleSpray(point, tangent, options = {}) {
    const {
      count = 4,
      minSpread = 0.5,
      maxSpread = 1.1,
      minScale = 0.75,
      maxScale = 1.3,
      lightChance = 0.16,
    } = options;
    let side = new THREE.Vector3().crossVectors(tangent, UP);
    if (side.lengthSq() < 1e-5) side.set(1, 0, 0);
    side.normalize();
    const normal = new THREE.Vector3().crossVectors(side, tangent).normalize();
    const palette = sceneRandom() < lightChance ? lightNeedlePalette : needlePalette;

    for (let i = 0; i < count; i += 1) {
      const spread = rr(minSpread, maxSpread);
      const phi = rr(0, TAU);
      const direction = tangent.clone().multiplyScalar(Math.cos(spread));
      direction.addScaledVector(side, Math.sin(spread) * Math.cos(phi));
      direction.addScaledVector(normal, Math.sin(spread) * Math.sin(phi));
      direction.y -= 0.16;
      direction.normalize();

      const quaternion = new THREE.Quaternion().setFromUnitVectors(UP, direction);
      quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(UP, rr(0, TAU)));

      needleItems.push({
        position: point.clone().addScaledVector(direction, rr(0, 0.025)),
        quaternion,
        scale: new THREE.Vector3(rr(0.85, 1.2), rr(minScale, maxScale), rr(0.55, 0.82)),
        color: pick(palette),
      });
    }
  }

  for (let tierIndex = 0; tierIndex < TREE.tierCount; tierIndex += 1) {
    const u = tierIndex / (TREE.tierCount - 1);
    const y = TREE.yStart + Math.pow(u, 0.94) * (TREE.yEnd - TREE.yStart);
    const radius = TREE.tipRadius + TREE.baseRadius * Math.pow(1 - u, 1.07);
    const detailFactor = isMobile() ? 0.82 : 1;
    const branchCount = Math.max(6, Math.round((18 - 10 * u) * detailFactor));
    tiers.push({ index: tierIndex, u, y, radius });

    for (let branchIndex = 0; branchIndex < branchCount; branchIndex += 1) {
      const angle = (branchIndex / branchCount) * TAU + tierIndex * 2.399 + rr(-0.16, 0.16);
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const length = radius * rr(0.79, 1.0);
      const droop = length * rr(0.2, 0.34) + 0.08;
      const bend = rr(-0.2, 0.2) * length;

      const p0 = new THREE.Vector3(cos * 0.07, y + rr(0.05, 0.13), sin * 0.07);
      const p1 = new THREE.Vector3(
        cos * length * 0.52 - sin * bend * 0.35,
        y + rr(0.0, 0.06),
        sin * length * 0.52 + cos * bend * 0.35
      );
      const p2 = new THREE.Vector3(
        cos * length - sin * bend,
        y - droop,
        sin * length + cos * bend
      );
      const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);

      const boneColor = pick(bonePalette);
      const thickness = (1 - 0.4 * u) * rr(0.016, 0.024);
      const segments = 4;
      for (let s = 0; s < segments; s += 1) {
        addBone(
          curve.getPoint(s / segments),
          curve.getPoint((s + 1) / segments),
          thickness * (1 - 0.24 * (s / segments)),
          boneColor
        );
      }

      // Bottle-brush needles along the branch.
      const stations = Math.max(3, Math.round(length / 0.17));
      for (let s = 0; s < stations; s += 1) {
        const t = 0.16 + ((s + rr(0, 0.75)) / stations) * 0.84;
        addNeedleSpray(curve.getPoint(t), curve.getTangent(t).normalize(), {
          count: 4 + (sceneRandom() < 0.32 ? 1 : 0),
          minSpread: 0.5,
          maxSpread: 1.15,
        });
      }
      addNeedleSpray(curve.getPoint(1), curve.getTangent(1).normalize(), {
        count: 8,
        minSpread: 0.15,
        maxSpread: 0.85,
      });

      // A couple of side twigs per branch give a fuller, less conical silhouette.
      const twigCount = radius > 0.9 ? 2 : radius > 0.38 ? 1 : 0;
      for (let tw = 0; tw < twigCount; tw += 1) {
        const t = tw === 0 ? rr(0.34, 0.52) : rr(0.62, 0.82);
        const twigStart = curve.getPoint(t);
        const twigTangent = curve.getTangent(t).normalize();
        const sideSign = tw === 0 ? -1 : 1;
        const twigAngle = sideSign * rr(0.55, 0.95);
        const twigDir = twigTangent.clone().applyAxisAngle(UP, twigAngle);
        twigDir.y -= rr(0.15, 0.32);
        twigDir.normalize();
        const twigLength = Math.max(0.18, length * rr(0.22, 0.35));
        const twigEnd = twigStart.clone().addScaledVector(twigDir, twigLength);
        addBone(twigStart, twigEnd, thickness * 0.62, boneColor);

        const twigStations = Math.max(2, Math.round(twigLength / 0.14));
        for (let s = 0; s < twigStations; s += 1) {
          const p = twigStart.clone().addScaledVector(twigDir, (s + rr(0.2, 0.9)) / twigStations * twigLength);
          addNeedleSpray(p, twigDir, {
            count: 3 + (sceneRandom() < 0.25 ? 1 : 0),
            minSpread: 0.45,
            maxSpread: 1.1,
          });
        }
        addNeedleSpray(twigEnd, twigDir, { count: 5, minSpread: 0.12, maxSpread: 0.8 });
      }
    }
  }

  const needleGeometry = new THREE.ConeGeometry(0.017, 0.3, 4, 1, false);
  needleGeometry.translate(0, 0.15, 0);
  const needleMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.66,
    metalness: 0.0,
    envMapIntensity: 0.12,
  });
  function buildInstanced(geometry, material, items, options = {}) {
    const {
      castShadow = true,
      receiveShadow = true,
      frustumCulled = false,
      withColor = items.some((item) => item.color),
    } = options;
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3(1, 1, 1);
    const white = new THREE.Color(0xffffff);
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      matrix.compose(item.position, item.quaternion || quaternion.identity(), item.scale || scale);
      mesh.setMatrixAt(i, matrix);
      if (withColor) mesh.setColorAt(i, item.color || white);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.frustumCulled = frustumCulled;
    if (mesh.computeBoundingSphere) mesh.computeBoundingSphere();
    return mesh;
  }

  {
    const needles = buildInstanced(needleGeometry, needleMaterial, needleItems, {
      castShadow: !isMobile(),
      receiveShadow: true,
    });
    treeGroup.add(needles);

    const boneGeometry = new THREE.CylinderGeometry(0.7, 1, 1, 5, 1, false);
    boneGeometry.translate(0, 0.5, 0);
    const boneMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.16,
    });
    const boneMeshItems = boneItems.map((bone) => {
      const direction = bone.to.clone().sub(bone.from);
      const length = direction.length();
      direction.normalize();
      return {
        position: bone.from,
        quaternion: new THREE.Quaternion().setFromUnitVectors(UP, direction),
        scale: new THREE.Vector3(bone.radius, length, bone.radius),
        color: bone.color,
      };
    });
    const bones = buildInstanced(boneGeometry, boneMaterial, boneMeshItems, {
      castShadow: true,
      receiveShadow: true,
    });
    treeGroup.add(bones);
  }

  /* --------------------------- Ornaments & details ------------------------- */

  const ornamentsGroup = new THREE.Group();
  scene.add(ornamentsGroup);

  const occupied = [];
  function claimSpot(visualRadius, frontOnly = false) {
    for (let attempt = 0; attempt < 70; attempt += 1) {
      // Weighted to the lower, fuller tiers.
      const tier = tiers[Math.min(
        tiers.length - 1,
        Math.floor(Math.pow(sceneRandom(), 1.22) * tiers.length)
      )];
      if (tier.index >= TREE.tierCount - 1) continue;
      const angle = frontOnly ? rr(0.18, Math.PI - 0.18) : rr(0, TAU);
      const hang = tier.radius * rr(0.2, 0.32) + rr(0.08, 0.22) + visualRadius * 0.25;
      const y = Math.max(0.48, tier.y - hang);
      const radial = tier.radius * rr(0.83, 1.0);
      const position = new THREE.Vector3(Math.cos(angle) * radial, y, Math.sin(angle) * radial);
      if (occupied.some((other) => other.position.distanceTo(position) < (other.radius + visualRadius) * 1.35)) {
        continue;
      }
      occupied.push({ position, radius: visualRadius });
      return { position, tier, angle, radial };
    }
    return null;
  }

  const ballPalette = [
    0xc1121f, 0xc1121f, 0xd8202b, 0x8f0c16, 0xd4a23e, 0xe6c782,
    0xf1e6d1, 0xc4c9d1, 0x8b94a3, 0x173a85, 0x1d4aa3, 0x0c5a35,
    0x6e1b50, 0xb02e4d, 0xa81722,
  ];
  const pickBallColor = () => {
    const color = new THREE.Color(pick(ballPalette));
    color.multiplyScalar(rr(0.88, 1.05));
    return color;
  };

  const glossyBalls = [];
  const matteBalls = [];
  const ballCaps = [];
  const ballCount = isMobile() ? 42 : 58;
  for (let i = 0; i < ballCount; i += 1) {
    const hero = i < (isMobile() ? 6 : 9);
    const scale = rr(0.095, 0.175) * (hero ? 1.18 : 1);
    const spot = claimSpot(scale * 1.12, hero || sceneRandom() < 0.22);
    if (!spot) continue;
    const item = {
      position: spot.position.clone(),
      scale: new THREE.Vector3(scale, scale, scale),
      color: pickBallColor(),
    };
    if (sceneRandom() < 0.24) matteBalls.push(item);
    else glossyBalls.push(item);
    ballCaps.push({
      position: new THREE.Vector3(spot.position.x, spot.position.y + scale * 0.93, spot.position.z),
      scale: new THREE.Vector3(scale, scale, scale),
      color: new THREE.Color(0xcda960).multiplyScalar(rr(0.85, 1.1)),
    });
  }

  {
    const ballGeometry = new THREE.SphereGeometry(1, 26, 20);
    const glossyMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.07,
      metalness: 0.82,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.65,
    });
    const matteMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.58,
      metalness: 0.16,
      envMapIntensity: 0.8,
    });
    if (glossyBalls.length) ornamentsGroup.add(buildInstanced(ballGeometry, glossyMaterial, glossyBalls));
    if (matteBalls.length) ornamentsGroup.add(buildInstanced(ballGeometry, matteMaterial, matteBalls));

    const capGeometry = new THREE.CylinderGeometry(0.16, 0.22, 0.16, 12);
    const capMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.24,
      metalness: 1.0,
      envMapIntensity: 1.6,
    });
    if (ballCaps.length) {
      ornamentsGroup.add(buildInstanced(capGeometry, capMaterial, ballCaps, {
        castShadow: false,
        receiveShadow: true,
      }));
    }
  }

  // Bells.
  const bellItems = [];
  const clapperItems = [];
  const bellCount = isMobile() ? 4 : 7;
  const bellPalette = [0xe3b455, 0xe2b552, 0xd0d4da, 0xd6a26b, 0xb9894b];
  for (let i = 0; i < bellCount; i += 1) {
    const scale = rr(0.68, 0.95);
    const spot = claimSpot(0.155, i < 2);
    if (!spot) continue;
    bellItems.push({
      position: spot.position.clone().add(new THREE.Vector3(0, -0.03, 0)),
      quaternion: new THREE.Quaternion().setFromAxisAngle(UP, rr(0, TAU)),
      scale: new THREE.Vector3(scale, scale, scale),
      color: new THREE.Color(pick(bellPalette)),
    });
    clapperItems.push({
      position: spot.position.clone().add(new THREE.Vector3(0, -0.03 - 0.145 * scale, 0)),
      scale: new THREE.Vector3(scale * 0.038, scale * 0.038, scale * 0.038),
      color: new THREE.Color(0x7b5a28),
    });
  }
  if (bellItems.length) {
    const bellGeometry = createBellGeometry();
    const bellMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.24,
      metalness: 1.0,
      envMapIntensity: 1.75,
      side: THREE.DoubleSide,
    });
    ornamentsGroup.add(buildInstanced(bellGeometry, bellMaterial, bellItems));
    const clapperGeometry = new THREE.SphereGeometry(1, 10, 8);
    const clapperMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.3,
      metalness: 0.85,
      envMapIntensity: 1.2,
    });
    ornamentsGroup.add(buildInstanced(clapperGeometry, clapperMaterial, clapperItems, {
      castShadow: false,
    }));
  }

  // Little golden stars.
  const starShape = createStarShape(0.62, 0.27);
  const starExtrudeSettings = {
    depth: 0.12,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.035,
    bevelThickness: 0.035,
    curveSegments: 1,
  };
  const starGeometry = new THREE.ExtrudeGeometry(starShape, starExtrudeSettings);
  starGeometry.center();
  {
    const items = [];
    const count = isMobile() ? 4 : 7;
    for (let i = 0; i < count; i += 1) {
      const scale = rr(0.16, 0.24);
      const spot = claimSpot(0.15, i < 2);
      if (!spot) continue;
      const outward = new THREE.Vector3(spot.position.x, 0.2, spot.position.z).normalize();
      const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), outward);
      quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rr(0, TAU)));
      items.push({
        position: spot.position.clone(),
        quaternion,
        scale: new THREE.Vector3(scale, scale, scale),
        color: new THREE.Color(0xe7bd67),
      });
    }
    if (items.length) {
      const material = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.2,
        metalness: 1.0,
        emissive: 0xffa94e,
        emissiveIntensity: 0.3,
        envMapIntensity: 1.6,
      });
      ornamentsGroup.add(buildInstanced(starGeometry, material, items));
    }
  }

  // Snowflake ornaments.
  {
    const items = [];
    const count = isMobile() ? 5 : 8;
    for (let i = 0; i < count; i += 1) {
      const scale = rr(0.5, 0.72);
      const spot = claimSpot(0.15, i < 2);
      if (!spot) continue;
      const outward = new THREE.Vector3(spot.position.x, 0.2, spot.position.z).normalize();
      const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), outward);
      quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rr(0, TAU)));
      items.push({
        position: spot.position.clone(),
        quaternion,
        scale: new THREE.Vector3(scale, scale, scale),
        color: new THREE.Color(i % 2 ? 0xdfe4eb : 0xe7d3aa),
      });
    }
    if (items.length) {
      const geometry = createSnowflakeGeometry();
      const material = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.2,
        metalness: 1.0,
        envMapIntensity: 1.7,
        side: THREE.DoubleSide,
      });
      ornamentsGroup.add(buildInstanced(geometry, material, items));
    }
  }

  // Candy canes.
  {
    const items = [];
    const count = isMobile() ? 5 : 8;
    for (let i = 0; i < count; i += 1) {
      const scale = rr(0.78, 0.98);
      const spot = claimSpot(0.16, i < 2);
      if (!spot) continue;
      items.push({
        position: spot.position.clone().add(new THREE.Vector3(0, 0.12, 0)),
        quaternion: new THREE.Quaternion().setFromEuler(
          new THREE.Euler(rr(-0.16, 0.16), rr(0, TAU), rr(-0.22, 0.22), 'YXZ')
        ),
        scale: new THREE.Vector3(scale, scale, scale),
      });
    }
    if (items.length) {
      const stripeTexture = createCandyStripeTexture();
      const geometry = createCaneGeometry(stripeTexture);
      const material = new THREE.MeshPhysicalMaterial({
        map: stripeTexture,
        roughness: 0.3,
        metalness: 0.0,
        clearcoat: 0.65,
        clearcoatRoughness: 0.22,
        envMapIntensity: 0.85,
        side: THREE.DoubleSide,
      });
      ornamentsGroup.add(buildInstanced(geometry, material, items, { withColor: false }));
    }
  }

  // Gold garland, spiralling from the lower branches to the top.
  {
    const points = [];
    const turns = 4.5;
    for (let i = 0; i <= 360; i += 1) {
      const u = i / 360;
      const y = 1.8 + u * 4.95;
      const theta = u * turns * TAU + 0.7;
      const radial = radiusAt(y) * 0.95 + 0.025;
      const wobble = Math.sin(theta * 2.0 + u * 11.0) * 0.018;
      points.push(new THREE.Vector3(
        Math.cos(theta) * (radial + wobble),
        y + Math.sin(theta * 3.0) * 0.035,
        Math.sin(theta) * (radial + wobble)
      ));
    }
    const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.5);
    const geometry = new THREE.TubeGeometry(curve, 820, 0.03, 6, false);
    const material = new THREE.MeshStandardMaterial({
      color: 0xd3a347,
      roughness: 0.2,
      metalness: 1.0,
      envMapIntensity: 1.75,
    });
    const garland = new THREE.Mesh(geometry, material);
    garland.castShadow = true;
    garland.frustumCulled = false;
    treeGroup.add(garland);
  }

  // Twinkling fairy lights.
  const lightItems = [];
  const lightCount = isMobile() ? 150 : 200;
  const lightPalette = [
    { color: 0xffd39a, weight: 0.55 },
    { color: 0xffc164, weight: 0.09 },
    { color: 0xff5a48, weight: 0.07 },
    { color: 0x7dff9f, weight: 0.07 },
    { color: 0x86c9ff, weight: 0.08 },
    { color: 0xfff3df, weight: 0.14 },
  ];
  function pickLightColor() {
    let value = sceneRandom();
    for (const entry of lightPalette) {
      value -= entry.weight;
      if (value <= 0) return entry.color;
    }
    return lightPalette[0].color;
  }
  for (let i = 0; i < lightCount; i += 1) {
    const u = i / (lightCount - 1);
    const y = 1.2 + u * 5.55;
    const theta = u * 5.6 * TAU + 2.25;
    const radial = radiusAt(y) * 0.94 + 0.02;
    const position = new THREE.Vector3(
      Math.cos(theta) * radial,
      y + rr(-0.025, 0.025),
      Math.sin(theta) * radial
    );
    const baseColor = new THREE.Color(pickLightColor());
    baseColor.multiplyScalar(rr(1.0, 1.55));
    const scale = rr(0.8, 1.4);
    lightItems.push({
      position,
      quaternion: new THREE.Quaternion().setFromAxisAngle(UP, rr(0, TAU)),
      scale: new THREE.Vector3(scale, scale, scale),
      color: baseColor,
      phase: rr(0, TAU),
      speed: rr(1.1, 2.6),
      base: baseColor.clone(),
    });
  }
  const lightGeometry = new THREE.SphereGeometry(0.043, 10, 8);
  const lightMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
  });
  const lights = buildInstanced(lightGeometry, lightMaterial, lightItems, {
    castShadow: false,
    receiveShadow: false,
  });
  treeGroup.add(lights);

  // A generous invisible cone for "tap the tree to shake it". It sits slightly
  // inside the real branches so gifts and the puppies in front still win.
  const treeHit = new THREE.Mesh(
    new THREE.ConeGeometry(2.5, 5.9, 20, 1, true),
    interactiveHitMaterial
  );
  treeHit.position.y = 3.9;
  treeHit.userData.isTreeHit = true;
  treeHit.castShadow = false;
  treeHit.receiveShadow = false;
  treeHit.frustumCulled = false;
  treeGroup.add(treeHit);

  /* -------------------------------- Star topper --------------------------- */

  const starGroup = new THREE.Group();
  starGroup.position.set(0, 7.52, 0);
  scene.add(starGroup);
  {
    const starMaterial = new THREE.MeshStandardMaterial({
      color: 0xf4c35e,
      roughness: 0.16,
      metalness: 1.0,
      emissive: 0xffae4a,
      emissiveIntensity: 1.15,
      envMapIntensity: 2.1,
    });
    const topper = new THREE.Mesh(starGeometry, starMaterial);
    topper.castShadow = false;
    topper.frustumCulled = false;
    topper.scale.setScalar(1.0);
    starGroup.add(topper);

    const stemMaterial = new THREE.MeshStandardMaterial({
      color: 0xc39a49,
      roughness: 0.32,
      metalness: 0.9,
      envMapIntensity: 1.3,
    });
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.035, 0.5, 8), stemMaterial);
    stem.position.set(0, -0.62, 0);
    starGroup.add(stem);

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: 0xffc36b,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    );
    halo.scale.set(1.45, 1.45, 1);
    halo.position.set(0, 0.02, 0);
    starGroup.add(halo);
    starGroup.userData.halo = halo;
    starGroup.userData.light = starLight;
  }
  const starHit = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 16, 12),
    interactiveHitMaterial
  );
  starHit.userData.isStarHit = true;
  starHit.castShadow = false;
  starHit.receiveShadow = false;
  starHit.frustumCulled = false;
  starGroup.add(starHit);

  /* --------------------------------- Gifts -------------------------------- */

  const giftGroup = new THREE.Group();
  scene.add(giftGroup);

  const ribbonMaterial = new THREE.MeshStandardMaterial({
    color: 0xd2a54c,
    roughness: 0.26,
    metalness: 0.95,
    envMapIntensity: 1.6,
  });
  const redRibbonMaterial = new THREE.MeshStandardMaterial({
    color: 0x9c111b,
    roughness: 0.42,
    metalness: 0.2,
    envMapIntensity: 0.7,
  });
  const giftSnowMaterial = snowMaterial;
  const giftInteractives = [];

  function makeGift({
    width, height, depth, color, ribbon = ribbonMaterial,
    x, z, rotation = 0, snow = true, message = '', image = '',
  }) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = rotation;

    const paper = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.72,
      metalness: 0.05,
      envMapIntensity: 0.4,
    });
    const box = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), paper);
    box.position.y = height / 2;
    box.castShadow = true;
    box.receiveShadow = true;
    group.add(box);

    // Ribbons wrap the box in both directions.
    const ribbonX = new THREE.Mesh(
      new THREE.BoxGeometry(width * 1.015, height * 1.012, Math.min(0.085, depth * 0.18)),
      ribbon
    );
    ribbonX.position.y = height / 2;
    ribbonX.castShadow = true;
    ribbonX.receiveShadow = true;
    group.add(ribbonX);

    const ribbonZ = new THREE.Mesh(
      new THREE.BoxGeometry(Math.min(0.085, width * 0.18), height * 1.012, depth * 1.015),
      ribbon
    );
    ribbonZ.position.y = height / 2;
    ribbonZ.castShadow = true;
    ribbonZ.receiveShadow = true;
    group.add(ribbonZ);

    if (snow) {
      const snowClump = new THREE.Mesh(
        new THREE.SphereGeometry(1, 20, 10, 0, TAU, 0, Math.PI / 2),
        giftSnowMaterial
      );
      snowClump.scale.set(width * 0.32, 0.055, depth * 0.32);
      snowClump.position.set(-width * 0.12, height + 0.012, depth * 0.08);
      snowClump.receiveShadow = true;
      group.add(snowClump);

      const snowClump2 = new THREE.Mesh(
        new THREE.SphereGeometry(1, 16, 8, 0, TAU, 0, Math.PI / 2),
        giftSnowMaterial
      );
      snowClump2.scale.set(width * 0.24, 0.045, depth * 0.25);
      snowClump2.position.set(width * 0.18, height + 0.01, -depth * 0.1);
      snowClump2.receiveShadow = true;
      group.add(snowClump2);
    }

    // A small ribbon bow: two flattened loops and a knot.
    const bow = new THREE.Group();
    bow.position.y = height + (snow ? 0.07 : 0.03);
    const loopGeometry = new THREE.TorusGeometry(0.115, 0.03, 7, 20);
    for (const side of [-1, 1]) {
      const loop = new THREE.Mesh(loopGeometry, ribbon);
      loop.scale.set(1, 0.76, 0.55);
      loop.rotation.set(0, 0, side * 0.55);
      loop.position.x = side * 0.105;
      loop.castShadow = true;
      bow.add(loop);
    }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), ribbon);
    knot.castShadow = true;
    bow.add(knot);
    group.add(bow);

    group.userData.isGift = true;
    group.userData.giftMessage = message;
    group.userData.giftImage = image;
    group.userData.height = height;
    group.userData.baseRotationY = rotation;
    group.userData.bow = bow;
    group.userData.bowBaseY = bow.position.y;
    group.userData.animating = false;
    group.userData.animTime = 0;

    giftInteractives.push(group);
    giftGroup.add(group);
  }

  const giftConfigs = [
    {
      width: 0.78, height: 0.96, depth: 0.78, color: 0x123f2c,
      x: 0.15, z: 2.72, rotation: 0.12,
      message: '愿所有期待，都在这个冬天如约而至。',
      image: '/merry-christmas/gift-images/gift-2.svg',
    },
    {
      width: 0.7, height: 0.5, depth: 0.7, color: 0x172c5e,
      x: -0.95, z: 2.55, rotation: 0.5,
      message: '愿你的冬夜有灯、有梦，也有一夜好眠。',
      image: '/merry-christmas/gift-images/gift-3.svg',
    },
    {
      width: 0.72, height: 0.62, depth: 0.72, color: 0xd8cbb6,
      x: 2.95, z: 0.55, rotation: -0.35,
      message: '圣诞快乐！愿快乐像雪一样，轻轻落在你身上。',
      image: '/merry-christmas/gift-images/gift-4.svg',
    },
  ];
  giftConfigs.forEach((config) => {
    makeGift(config);
  });

  /* -------------------------------- Snowman ------------------------------- */

  const snowmanSnowMaterial = snowMaterial.clone();
  snowmanSnowMaterial.color.setHex(0xe8f1fc);
  snowmanSnowMaterial.roughness = 0.78;
  snowmanSnowMaterial.bumpScale = 0.025;
  const snowmanCoalMaterial = new THREE.MeshStandardMaterial({
    color: 0x14151a, roughness: 0.5, envMapIntensity: 0.25,
  });
  const snowmanCarrotMaterial = new THREE.MeshStandardMaterial({
    color: 0xe8842a, roughness: 0.62, envMapIntensity: 0.3,
  });
  const snowmanHatMaterial = new THREE.MeshStandardMaterial({
    color: 0x101117, roughness: 0.55, metalness: 0.05,
  });
  const snowmanBandMaterial = new THREE.MeshStandardMaterial({
    color: 0xa51d26, roughness: 0.62,
  });
  const snowmanTwigMaterial = new THREE.MeshStandardMaterial({
    color: 0x4a3626, roughness: 0.85,
  });
  const snowmanScarfMaterial = new THREE.MeshStandardMaterial({
    color: 0xb32631, roughness: 0.68,
  });
  const snowmanGoldMaterial = new THREE.MeshStandardMaterial({
    color: 0xe6bf69, roughness: 0.32, metalness: 0.55, envMapIntensity: 0.9,
  });

  function createSnowman() {
    const group = new THREE.Group();
    const ballGeometry = new THREE.SphereGeometry(1, 32, 24);
    const ballMaterial = snowmanSnowMaterial;
    const addBall = (radius, y, scaleY = 1) => {
      const ball = new THREE.Mesh(ballGeometry, ballMaterial);
      ball.position.set(0, y, 0);
      ball.scale.set(radius, radius * scaleY, radius);
      ball.castShadow = true;
      ball.receiveShadow = true;
      group.add(ball);
      return ball;
    };
    addBall(0.56, 0.5, 0.95);
    addBall(0.4, 1.03, 0.97);
    addBall(0.3, 1.48, 0.98);

    // Coal eyes, smile and buttons.
    const coalGeometry = new THREE.SphereGeometry(1, 12, 10);
    const addCoal = (x, y, z, size) => {
      const coal = new THREE.Mesh(coalGeometry, snowmanCoalMaterial);
      coal.position.set(x, y, z);
      coal.scale.setScalar(size);
      coal.castShadow = true;
      group.add(coal);
      return coal;
    };
    addCoal(-0.11, 1.58, 0.27, 0.035);
    addCoal(0.11, 1.58, 0.27, 0.035);
    addCoal(-0.13, 1.38, 0.275, 0.022);
    addCoal(-0.065, 1.355, 0.29, 0.022);
    addCoal(0, 1.345, 0.3, 0.022);
    addCoal(0.065, 1.355, 0.29, 0.022);
    addCoal(0.13, 1.38, 0.275, 0.022);
    addCoal(0, 1.18, 0.385, 0.04);
    addCoal(0, 0.97, 0.385, 0.045);
    addCoal(0, 0.76, 0.45, 0.05);

    // Carrot nose.
    const nose = new THREE.Mesh(
      new THREE.ConeGeometry(0.06, 0.3, 12),
      snowmanCarrotMaterial
    );
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 1.48, 0.41);
    nose.castShadow = true;
    group.add(nose);

    // Top hat, red band and snow on top.
    const hat = new THREE.Group();
    const brim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.31, 0.31, 0.045, 28),
      snowmanHatMaterial
    );
    brim.position.y = 1.754;
    brim.castShadow = true;
    hat.add(brim);
    const crown = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.225, 0.3, 28),
      snowmanHatMaterial
    );
    crown.position.y = 1.91;
    crown.castShadow = true;
    hat.add(crown);
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.195, 0.23, 0.06, 28),
      snowmanBandMaterial
    );
    band.position.y = 1.79;
    band.castShadow = true;
    hat.add(band);
    const buckle = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.075, 0.02),
      snowmanGoldMaterial
    );
    buckle.position.set(0, 1.79, 0.225);
    hat.add(buckle);
    const hatSnow = new THREE.Mesh(ballGeometry, ballMaterial);
    hatSnow.scale.set(0.18, 0.035, 0.18);
    hatSnow.position.y = 2.07;
    hat.add(hatSnow);
    hat.rotation.z = 0.045;
    group.add(hat);

    // Twig arms with small branches.
    const makeArm = (side) => {
      const arm = new THREE.Group();
      arm.position.set(side * 0.47, 1.12, 0.02);
      const direction = new THREE.Vector3(side * 0.8, 0.54, 0.16).normalize();
      const branch = new THREE.Mesh(
        new THREE.CylinderGeometry(0.017, 0.024, 0.52, 6),
        snowmanTwigMaterial
      );
      branch.quaternion.setFromUnitVectors(UP, direction);
      branch.position.copy(direction).multiplyScalar(0.26);
      branch.castShadow = true;
      arm.add(branch);
      const end = direction.clone().multiplyScalar(0.5);
      const twigDirections = [
        new THREE.Vector3(side * 0.35, 0.35, 0.15).normalize(),
        new THREE.Vector3(-side * 0.25, 0.6, 0.1).normalize(),
      ];
      for (const twigDirection of twigDirections) {
        const twig = new THREE.Mesh(
          new THREE.CylinderGeometry(0.01, 0.014, 0.2, 5),
          snowmanTwigMaterial
        );
        twig.quaternion.setFromUnitVectors(UP, twigDirection);
        twig.position.copy(end).addScaledVector(twigDirection, 0.08);
        twig.castShadow = true;
        arm.add(twig);
      }
      group.add(arm);
      return arm;
    };
    const leftArm = makeArm(-1);
    const rightArm = makeArm(1);

    // Red scarf with hanging tails and fringe.
    const scarf = new THREE.Mesh(
      new THREE.TorusGeometry(0.27, 0.055, 10, 32),
      snowmanScarfMaterial
    );
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 1.29;
    scarf.castShadow = true;
    group.add(scarf);
    const tailGeometry = new THREE.BoxGeometry(0.095, 0.29, 0.04);
    for (const [x, y, z, rz] of [[-0.18, 1.13, 0.25, 0.16], [-0.07, 1.08, 0.29, -0.1]]) {
      const tail = new THREE.Mesh(tailGeometry, snowmanScarfMaterial);
      tail.position.set(x, y, z);
      tail.rotation.z = rz;
      tail.castShadow = true;
      group.add(tail);
      for (let i = 0; i < 3; i += 1) {
        const fringe = new THREE.Mesh(
          new THREE.CylinderGeometry(0.007, 0.008, 0.07, 5),
          snowmanScarfMaterial
        );
        fringe.position.set(x - 0.03 + i * 0.03, y - 0.175, z);
        fringe.castShadow = true;
        group.add(fringe);
      }
    }

    // Snow dusting on shoulders.
    const shoulderSnow = new THREE.Mesh(ballGeometry, ballMaterial);
    shoulderSnow.scale.set(0.19, 0.05, 0.16);
    shoulderSnow.position.set(0.18, 1.32, 0.05);
    group.add(shoulderSnow);

    const hitSphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.64, 12, 8),
      interactiveHitMaterial
    );
    hitSphere.position.y = 1.15;
    hitSphere.castShadow = false;
    hitSphere.receiveShadow = false;
    group.add(hitSphere);

    group.userData.isSnowman = true;
    group.userData.wobble = 0;
    group.userData.rightArm = rightArm;
    group.userData.leftArm = leftArm;
    group.userData.rightArmBase = rightArm.rotation.z;
    group.userData.leftArmBase = leftArm.rotation.z;
    group.userData.messages = [
      'Merry Christmas! 我是 Queue Ice 的小雪人，帽子上还落着雪，愿你今天开心。',
      '今天的风有点冷，但我的围巾很暖。圣诞快乐！',
      '小雪人向你挥手：愿你在这个冬天，收获满满的惊喜和温暖。',
    ];
    group.scale.setScalar(0.86);
    group.position.set(-2.05, 0, 2.55);
    group.rotation.y = 0.14;
    scene.add(group);
    return group;
  }
  const snowman = createSnowman();

  /* ------------------------------ Line puppies ---------------------------- */

  // Soft matte "sticker in 3D" look: simple dot eyes, small nose and a wide
  // smile, no outlines. Colours are kept a little darker than the sticker so
  // the white dog stays below the bloom threshold instead of glowing.
  const dogFurBlackMaterial = new THREE.MeshStandardMaterial({
    color: 0x17181d, roughness: 0.48, metalness: 0.0, envMapIntensity: 0.25,
  });
  const dogSoftWhiteMaterial = new THREE.MeshStandardMaterial({
    color: 0xd9d3c6, roughness: 0.74, metalness: 0.0, envMapIntensity: 0.18,
  });
  const dogRedMaterial = new THREE.MeshStandardMaterial({
    color: 0xb32631, roughness: 0.66, metalness: 0.0, envMapIntensity: 0.22,
  });
  const dogGreenMaterial = new THREE.MeshStandardMaterial({
    color: 0x2f7a4d, roughness: 0.66, metalness: 0.0, envMapIntensity: 0.22,
  });
  const dogGoldMaterial = new THREE.MeshStandardMaterial({
    color: 0xe6bf69, roughness: 0.34, metalness: 0.45, envMapIntensity: 0.8,
  });
  const dogPlushSnowMaterial = new THREE.MeshStandardMaterial({
    color: 0xbfcfe3, roughness: 0.76, metalness: 0.0, envMapIntensity: 0.18,
  });

  function createSoftShadowTexture() {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    const gradient = context.createRadialGradient(
      size / 2, size / 2, size * 0.04,
      size / 2, size / 2, size * 0.5
    );
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
    gradient.addColorStop(0.5, 'rgba(0, 0, 0, 0.22)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
    return new THREE.CanvasTexture(canvas);
  }

  function createKnitBumpTexture() {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    context.fillStyle = '#808080';
    context.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 8) {
      context.strokeStyle = 'rgba(255, 255, 255, 0.38)';
      context.lineWidth = 1.4;
      for (let x = 0; x < size; x += 8) {
        context.beginPath();
        context.moveTo(x, y + 6);
        context.lineTo(x + 4, y + 2);
        context.lineTo(x + 8, y + 6);
        context.stroke();
      }
      context.fillStyle = 'rgba(0, 0, 0, 0.26)';
      context.fillRect(0, y + 7, size, 1);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(4, 2);
    return texture;
  }

  const dogSoftShadow = createSoftShadowTexture();
  const dogKnitBump = createKnitBumpTexture();
  const dogSphereGeometry = new THREE.SphereGeometry(1, 32, 24);
  const dogVec = (x, y, z) => new THREE.Vector3(x, y, z);
  const dogSmileGeometry = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([
      dogVec(-0.085, -0.06, 0.233),
      dogVec(-0.042, -0.095, 0.24),
      dogVec(0, -0.068, 0.245),
      dogVec(0.042, -0.095, 0.24),
      dogVec(0.085, -0.06, 0.233),
    ]),
    14,
    0.0075,
    6,
    false
  );

  function createLineDog(options) {
    const {
      furColor, accent = 'red', hat = 'santa', prop = 'gift', messages, position,
      rotation = 0, scale = 1, headTilt = 0,
    } = options;
    const group = new THREE.Group();
    const fur = new THREE.MeshStandardMaterial({
      color: furColor, roughness: 0.7, metalness: 0.0, envMapIntensity: 0.2,
    });
    const accentMaterial = accent === 'red' ? dogRedMaterial : dogGreenMaterial;
    const hatMaterial = hat === 'santa' ? dogRedMaterial : dogGreenMaterial;
    const knit = new THREE.MeshStandardMaterial({
      color: accentMaterial.color,
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.18,
      bumpMap: dogKnitBump,
      bumpScale: 0.004,
    });

    const add = (geometry, material, scaleVector, offset, parent = group, rotation = null) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.copy(offset);
      mesh.scale.copy(scaleVector);
      if (rotation) mesh.rotation.set(rotation.x, rotation.y, rotation.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    // Rounded body, feet and little arms holding a Christmas prop.
    add(dogSphereGeometry, fur, dogVec(0.3, 0.37, 0.25), dogVec(0, 0.43, 0));
    for (const side of [-1, 1]) {
      add(dogSphereGeometry, fur, dogVec(0.085, 0.055, 0.11), dogVec(side * 0.13, 0.055, 0.15));
      add(dogSphereGeometry, fur, dogVec(0.07, 0.15, 0.07), dogVec(side * 0.23, 0.47, 0.13), group, {
        x: -0.7, y: 0, z: -side * 0.28,
      });
    }

    // Head with floppy ears, simple face.
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.86, 0.02);
    headGroup.rotation.z = headTilt;
    group.add(headGroup);
    add(dogSphereGeometry, fur, dogVec(0.28, 0.26, 0.25), dogVec(0, 0, 0), headGroup);
    for (const side of [-1, 1]) {
      add(dogSphereGeometry, fur, dogVec(0.09, 0.2, 0.065), dogVec(side * 0.25, -0.06, 0), headGroup, {
        x: 0, y: 0, z: side * 0.16,
      });
      add(dogSphereGeometry, dogFurBlackMaterial, dogVec(0.034, 0.037, 0.02), dogVec(side * 0.1, 0.045, 0.222), headGroup);
    }
    add(dogSphereGeometry, dogFurBlackMaterial, dogVec(0.046, 0.034, 0.03), dogVec(0, -0.01, 0.238), headGroup);
    const smile = new THREE.Mesh(dogSmileGeometry, dogFurBlackMaterial);
    headGroup.add(smile);

    // Christmas hat: Santa (red) or elf (green), with a soft trim and a pom-pom.
    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 0.17, 0);
    hatGroup.rotation.set(0.1, 0, hat === 'santa' ? -0.14 : 0.16);
    headGroup.add(hatGroup);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.2, hat === 'santa' ? 0.36 : 0.4, 28), hatMaterial);
    cone.position.y = hat === 'santa' ? 0.18 : 0.2;
    cone.castShadow = true;
    hatGroup.add(cone);
    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.042, 10, 32), dogSoftWhiteMaterial);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.01;
    trim.castShadow = true;
    hatGroup.add(trim);
    const pom = new THREE.Mesh(dogSphereGeometry, hat === 'santa' ? dogSoftWhiteMaterial : dogRedMaterial);
    pom.scale.setScalar(0.062);
    pom.position.set(hat === 'santa' ? 0.03 : -0.035, hat === 'santa' ? 0.37 : 0.41, 0.02);
    pom.castShadow = true;
    hatGroup.add(pom);

    // Knitted scarf with a hanging tail and fringe.
    const scarfBand = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.046, 12, 36), knit);
    scarfBand.rotation.x = Math.PI / 2;
    scarfBand.position.y = 0.69;
    scarfBand.castShadow = true;
    group.add(scarfBand);
    const scarfTail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.27, 0.038), knit);
    scarfTail.position.set(0.14, 0.56, 0.2);
    scarfTail.rotation.set(-0.12, 0.08, 0.14);
    scarfTail.castShadow = true;
    group.add(scarfTail);
    for (let i = 0; i < 4; i += 1) {
      const fringe = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.008, 0.065, 6), accentMaterial);
      fringe.position.set(0.1 + i * 0.026, 0.415, 0.232);
      fringe.castShadow = true;
      group.add(fringe);
    }
    const bell = new THREE.Mesh(dogSphereGeometry, dogGoldMaterial);
    bell.scale.setScalar(0.034);
    bell.position.set(0.03, 0.66, 0.235);
    bell.castShadow = true;
    group.add(bell);

    // Small Christmas prop held in front: a gift or a tiny snowman.
    const held = new THREE.Group();
    held.position.set(0.02, 0.42, 0.27);
    group.add(held);
    if (prop === 'gift') {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.13, 0.15), dogRedMaterial);
      box.castShadow = true;
      held.add(box);
      for (const [w, d] of [[0.156, 0.032], [0.032, 0.156]]) {
        const ribbon = new THREE.Mesh(new THREE.BoxGeometry(w, 0.136, d), dogGoldMaterial);
        ribbon.castShadow = true;
        held.add(ribbon);
      }
      for (const side of [-1, 1]) {
        const loop = new THREE.Mesh(dogSphereGeometry, dogGoldMaterial);
        loop.scale.set(0.032, 0.022, 0.02);
        loop.position.set(side * 0.026, 0.082, 0);
        held.add(loop);
      }
    } else {
      for (const [radius, y] of [[0.07, 0], [0.05, 0.105]]) {
        const ball = new THREE.Mesh(dogSphereGeometry, dogPlushSnowMaterial);
        ball.scale.setScalar(radius);
        ball.position.y = y;
        ball.castShadow = true;
        held.add(ball);
      }
      const plushHat = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.05, 14), snowmanHatMaterial);
      plushHat.position.y = 0.168;
      held.add(plushHat);
      const plushBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.01, 14), snowmanHatMaterial);
      plushBrim.position.y = 0.146;
      held.add(plushBrim);
      for (const side of [-1, 1]) {
        const eye = new THREE.Mesh(dogSphereGeometry, snowmanCoalMaterial);
        eye.scale.setScalar(0.009);
        eye.position.set(side * 0.018, 0.115, 0.046);
        held.add(eye);
      }
      const plushNose = new THREE.Mesh(new THREE.ConeGeometry(0.01, 0.03, 8), snowmanCarrotMaterial);
      plushNose.rotation.x = Math.PI / 2;
      plushNose.position.set(0, 0.1, 0.062);
      held.add(plushNose);
    }

    // Curly tail in a group so it can wag.
    const tailGroup = new THREE.Group();
    tailGroup.position.set(0.28, 0.4, -0.13);
    group.add(tailGroup);
    for (const [px, py, pz, size] of [[0, 0, 0, 0.07], [0.05, 0.08, -0.02, 0.055], [0.08, 0.16, -0.01, 0.04]]) {
      add(dogSphereGeometry, fur, dogVec(size, size, size), dogVec(px, py, pz), tailGroup);
    }

    const hitSphere = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 8), interactiveHitMaterial);
    hitSphere.position.y = 0.62;
    hitSphere.castShadow = false;
    hitSphere.receiveShadow = false;
    group.add(hitSphere);

    group.userData.isDog = true;
    group.userData.wobble = 0;
    group.userData.head = headGroup;
    group.userData.headBaseZ = headTilt;
    group.userData.tail = tailGroup;
    group.userData.tailBaseY = tailGroup.rotation.y;
    group.userData.messages = messages;
    group.scale.setScalar(scale);
    group.position.copy(position);
    group.rotation.y = rotation;
    scene.add(group);

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.05),
      new THREE.MeshBasicMaterial({
        map: dogSoftShadow,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        color: 0x000000,
        toneMapped: false,
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(position.x, 0.025, position.z);
    shadow.scale.setScalar(scale);
    shadow.renderOrder = 1;
    scene.add(shadow);

    return group;
  }

  const dogMessagesA = [
    'Ice，圣诞快乐！汪！',
    'Ice，今天的雪很软，星星也很亮。',
    'Ice，愿你今天也开开心心。',
  ];
  const dogMessagesB = [
    '汪呜～ Ice，圣诞快乐！',
    'Ice，愿你的冬天有雪、有光、有小惊喜。',
    'Ice，要记得抬头看看星星呀。',
    'Ice，愿你平安喜乐，万事胜意。汪！',
  ];
  const dogs = [
    createLineDog({
      furColor: 0xc2bbad,
      accent: 'red',
      hat: 'santa',
      prop: 'snowman',
      messages: dogMessagesA,
      position: new THREE.Vector3(0.9, 0, 3.0),
      rotation: -0.12,
      scale: 1.18,
      headTilt: -0.04,
    }),
    createLineDog({
      furColor: 0xc9a85f,
      accent: 'green',
      hat: 'elf',
      prop: 'gift',
      messages: dogMessagesB,
      position: new THREE.Vector3(2.05, 0, 2.35),
      rotation: -0.24,
      scale: 1.08,
      headTilt: 0.07,
    }),
  ];

  /* -------------------------------- Snow fall ------------------------------ */

  const snowCount = isMobile() ? 520 : 900;
  const snowPositions = new Float32Array(snowCount * 3);
  const snowSizes = new Float32Array(snowCount);
  const snowSpeeds = new Float32Array(snowCount);
  const snowPhases = new Float32Array(snowCount);
  for (let i = 0; i < snowCount; i += 1) {
    snowPositions[i * 3] = rr(-17, 17);
    snowPositions[i * 3 + 1] = rr(0, 16);
    snowPositions[i * 3 + 2] = rr(-14, 14);
    snowSizes[i] = rr(0.028, 0.075);
    snowSpeeds[i] = rr(0.38, 1.1);
    snowPhases[i] = rr(0, 1);
  }
  const snowGeometry = new THREE.BufferGeometry();
  snowGeometry.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  snowGeometry.setAttribute('aSize', new THREE.BufferAttribute(snowSizes, 1));
  snowGeometry.setAttribute('aSpeed', new THREE.BufferAttribute(snowSpeeds, 1));
  snowGeometry.setAttribute('aPhase', new THREE.BufferAttribute(snowPhases, 1));
  const snowUniforms = {
    uTime: { value: 0 },
    uTint: { value: new THREE.Color().setRGB(0.9, 0.94, 1.0) },
    uScale: { value: 1000 },
    uPixelRatio: { value: renderer.getPixelRatio() },
  };
  const snowMaterialPoints = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: snowUniforms,
    vertexShader: `
      attribute float aSize;
      attribute float aSpeed;
      attribute float aPhase;
      uniform float uTime;
      uniform float uScale;
      uniform float uPixelRatio;
      varying float vAlpha;
      void main() {
        float fall = mod(position.y + 100.0 - uTime * aSpeed, 16.0);
        vec3 p = position;
        p.y = fall - 1.0;
        p.x += sin(uTime * 0.32 + aPhase * 6.283 + p.y * 0.28) * 0.56;
        p.z += cos(uTime * 0.26 + aPhase * 6.283) * 0.36;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp(aSize * uScale / max(0.1, -mvPosition.z), 1.0, 16.0 * uPixelRatio);
        vAlpha = smoothstep(-1.0, 1.4, p.y) * (1.0 - smoothstep(12.2, 15.0, p.y));
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      uniform vec3 uTint;
      void main() {
        float distanceToCenter = length(gl_PointCoord - vec2(0.5));
        float alpha = smoothstep(0.5, 0.06, distanceToCenter) * vAlpha * 0.9;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uTint, alpha);
      }
    `,
  });
  const snow = new THREE.Points(snowGeometry, snowMaterialPoints);
  snow.frustumCulled = false;
  scene.add(snow);

  function applyTheme(mix) {
    scene.background.copy(themeBase.background).lerp(themeWarm.background, mix);
    scene.fog.color.copy(themeBase.fog).lerp(themeWarm.fog, mix);
    renderer.toneMappingExposure = themeBase.exposure + (themeWarm.exposure - themeBase.exposure) * mix;

    skyMaterial.uniforms.uTop.value.copy(themeBase.skyTop).lerp(themeWarm.skyTop, mix);
    skyMaterial.uniforms.uMid.value.copy(themeBase.skyMid).lerp(themeWarm.skyMid, mix);
    skyMaterial.uniforms.uHorizon.value.copy(themeBase.skyHorizon).lerp(themeWarm.skyHorizon, mix);
    skyMaterial.uniforms.uWarm.value.copy(themeBase.skyWarm).lerp(themeWarm.skyWarm, mix);

    hemisphere.color.copy(themeBase.hemisphereSky).lerp(themeWarm.hemisphereSky, mix);
    hemisphere.groundColor.copy(themeBase.hemisphereGround).lerp(themeWarm.hemisphereGround, mix);
    hemisphere.intensity = themeBase.hemisphereIntensity + (themeWarm.hemisphereIntensity - themeBase.hemisphereIntensity) * mix;

    keyLight.color.copy(themeBase.key).lerp(themeWarm.key, mix);
    keyLight.intensity = themeBase.keyIntensity + (themeWarm.keyIntensity - themeBase.keyIntensity) * mix;
    rimLight.color.copy(themeBase.rim).lerp(themeWarm.rim, mix);
    rimLight.intensity = themeBase.rimIntensity + (themeWarm.rimIntensity - themeBase.rimIntensity) * mix;
    fillLight.color.copy(themeBase.fill).lerp(themeWarm.fill, mix);
    fillLight.intensity = themeBase.fillIntensity + (themeWarm.fillIntensity - themeBase.fillIntensity) * mix;
    treeGlow.color.copy(themeBase.treeGlow).lerp(themeWarm.treeGlow, mix);
    treeGlow.intensity = themeBase.treeGlowIntensity + (themeWarm.treeGlowIntensity - themeBase.treeGlowIntensity) * mix;
    starLight.color.copy(themeBase.starLight).lerp(themeWarm.starLight, mix);

    snowMaterial.color.copy(themeBase.snow).lerp(themeWarm.snow, mix);
    snowmanSnowMaterial.color.copy(themeBase.snowmanSnow).lerp(themeWarm.snowmanSnow, mix);
    snowUniforms.uTint.value.copy(themeBase.snowTint).lerp(themeWarm.snowTint, mix);

    moon.material.color.copy(themeBase.moon).lerp(themeWarm.moon, mix);
    moon.material.opacity = themeBase.moonOpacity + (themeWarm.moonOpacity - themeBase.moonOpacity) * mix;
    moonCore.material.color.copy(themeBase.moonCore).lerp(themeWarm.moonCore, mix);
    moonCore.material.opacity = themeBase.moonCoreOpacity + (themeWarm.moonCoreOpacity - themeBase.moonCoreOpacity) * mix;

    for (const group of starGroups) {
      group.material.color.copy(group.baseColor).lerp(themeWarm.starColor, mix);
    }
  }
  applyTheme(0);

  /* ------------------------------- Post-processing ------------------------ */

  const composer = new EffectComposer(renderer);
  composer.setSize(window.innerWidth, window.innerHeight);
  composer.addPass(new RenderPass(scene, camera));
  const bloomStrength = isMobile() ? 0.4 : 0.48;
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    bloomStrength,
    0.65,
    0.85
  );
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const msaaSamples = isMobile() ? 2 : 4;
  if (composer.renderTarget1) {
    composer.renderTarget1.samples = msaaSamples;
    composer.renderTarget2.samples = msaaSamples;
  }

  /* ------------------------------- Controls ------------------------------- */

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.055;
  controls.rotateSpeed = 0.62;
  controls.zoomSpeed = 0.86;
  controls.enablePan = false;
  controls.minDistance = 6.3;
  controls.maxDistance = 29;
  controls.minPolarAngle = 0.3;
  controls.maxPolarAngle = 1.6;
  controls.autoRotateSpeed = 0.55;

  let autoRotateWanted = !prefersReducedMotion;
  let snowVisible = true;
  let interacting = false;
  let resumeTimer = 0;
  let introActive = false;

  const autoButton = document.getElementById('toggle-auto');
  const snowButton = document.getElementById('toggle-snow');
  const resetButton = document.getElementById('reset-view');
  const warmButton = document.getElementById('toggle-warm');
  let warmEnabled = false;

  function setWarmMode(enabled) {
    warmEnabled = enabled;
    warmMixTarget = enabled ? 1 : 0;
    document.documentElement.classList.toggle('warm', enabled);
    document.body.classList.toggle('warm', enabled);
    if (warmButton) {
      warmButton.classList.toggle('is-active', enabled);
      warmButton.setAttribute('aria-pressed', String(enabled));
      warmButton.setAttribute('title', enabled ? '暖色模式（已开启）' : '暖色模式');
      warmButton.setAttribute('aria-label', enabled ? '切换为冷色模式' : '切换为暖色模式');
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', enabled ? '#1a0f0b' : '#040810');
  }

  if (warmButton) {
    warmButton.addEventListener('click', () => {
      setWarmMode(!warmEnabled);
    });
  }

  function setAutoButtonState() {
    if (!autoButton) return;
    autoButton.setAttribute('aria-pressed', String(autoRotateWanted));
    autoButton.classList.toggle('is-active', autoRotateWanted);
  }
  function setSnowButtonState() {
    if (!snowButton) return;
    snowButton.setAttribute('aria-pressed', String(snowVisible));
    snowButton.classList.toggle('is-active', snowVisible);
  }
  function applyAutoRotate() {
    controls.autoRotate = autoRotateWanted && !interacting;
  }

  controls.addEventListener('start', () => {
    interacting = true;
    window.clearTimeout(resumeTimer);
    applyAutoRotate();
  });
  controls.addEventListener('end', () => {
    interacting = false;
    window.clearTimeout(resumeTimer);
    resumeTimer = window.setTimeout(() => {
      if (!interacting) applyAutoRotate();
    }, 4200);
  });

  function resetView() {
    // Flush any damping inertia before restoring the saved home view, so the
    // reset is exact even if it was clicked mid-drag.
    const damping = controls.enableDamping;
    const auto = controls.autoRotate;
    controls.enableDamping = false;
    controls.autoRotate = false;
    controls.update();
    controls.reset();
    controls.enableDamping = damping;
    controls.autoRotate = auto;
    introActive = false;
    // Reset does not change the temporary pause state, but it should not leave
    // the scene stuck if the reset was triggered while auto-rotation was on.
    if (!interacting) {
      window.clearTimeout(resumeTimer);
      applyAutoRotate();
    }
  }

  if (autoButton) {
    setAutoButtonState();
    autoButton.addEventListener('click', () => {
      autoRotateWanted = !autoRotateWanted;
      window.clearTimeout(resumeTimer);
      setAutoButtonState();
      applyAutoRotate();
    });
  }
  if (snowButton) {
    setSnowButtonState();
    snowButton.addEventListener('click', () => {
      snowVisible = !snowVisible;
      snow.visible = snowVisible;
      setSnowButtonState();
    });
  }
  if (resetButton) resetButton.addEventListener('click', resetView);
  canvas.addEventListener('dblclick', resetView);

  /* ------------------------- Camera framing & resize ----------------------- */

  function setViewOffset(width, height) {
    camera.aspect = width / height;
    if (width > MOBILE_BREAKPOINT) {
      camera.setViewOffset(width, height, -width * 0.105, 0, width, height);
    } else {
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();
  }

  function updateSnowScale() {
    const height = window.innerHeight * renderer.getPixelRatio();
    snowUniforms.uScale.value = height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    snowUniforms.uPixelRatio.value = renderer.getPixelRatio();
  }

  function homeView() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const narrow = width <= MOBILE_BREAKPOINT;
    const aspect = width / height;
    let distance;
    let targetY;
    let cameraY;
    if (narrow) {
      distance = aspect < 0.62 ? 23.3 : 21.4;
      // Short screens (landscape phones, tiny older phones) need a little
      // extra breathing room between the tree and the bottom toolbar.
      if (height < 650) distance += 1.6;
      targetY = aspect < 0.62 ? 5.3 : 5.05;
      cameraY = targetY + 0.95;
    } else {
      distance = aspect < 1.35 ? 18.7 : 16.6;
      targetY = 4.05;
      cameraY = 4.74;
    }
    return {
      position: new THREE.Vector3(0, cameraY, distance),
      target: new THREE.Vector3(0, targetY, 0),
    };
  }

  const home = homeView();
  camera.position.copy(home.position);
  controls.target.copy(home.target);
  setViewOffset(window.innerWidth, window.innerHeight);
  controls.update();
  controls.saveState();
  updateSnowScale();
  // Auto-rotation waits for the short camera reveal to finish.
  controls.autoRotate = false;

  // Start slightly farther away and let the camera ease in for a graceful reveal.
  const startPosition = home.position.clone().multiplyScalar(1.18);
  startPosition.y = home.position.y + 1.2;
  camera.position.copy(startPosition);
  controls.update();
  let introTime = 0;
  const introDuration = prefersReducedMotion ? 0.01 : 2.4;
  introActive = true;
  window.__XMAS_STATS__ = {
    needles: needleItems.length,
    branches: boneItems.length,
    ornaments: glossyBalls.length + matteBalls.length,
    lights: lightItems.length,
    snowflakes: snowCount,
  };
  if (new URLSearchParams(window.location.search).has('debug')) {
    window.__XMAS_DEBUG__ = {
      scene,
      camera,
      renderer,
      composer,
      controls,
      bloom,
      keyLight,
      treeGlow,
      starLight,
      treeGroup,
      ornamentsGroup,
      giftGroup,
      starGroup,
      snow,
      snowUniforms,
      needleMaterial,
      lights,
      lightItems,
      tiers,
      treeHit,
      starHit,
      dogs,
      snowman,
      giftInteractives,
    };
  }

  function easeOutCubic(x) {
    return 1 - Math.pow(1 - x, 3);
  }

  function handleResize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile() ? 1.5 : 1.75));
    renderer.setSize(width, height);
    composer.setSize(width, height);
    setViewOffset(width, height);
    updateSnowScale();
  }
  window.addEventListener('resize', handleResize);

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    if (window.__xmasFail) window.__xmasFail('3D 画面暂时无法继续显示，请刷新页面再试一下。');
  });

  /* ------------------------------ UI reveal ------------------------------- */

  function reveal() {
    const body = document.body;
    body.classList.add('is-ready');
    if (loader) {
      loader.classList.add('is-hidden');
      loader.setAttribute('aria-hidden', 'true');
    }
    window.__XMAS_READY__ = true;
    document.documentElement.dataset.xmas = 'ready';
    queuePlayHint();
  }

  /* ------------------------------ Interactions ---------------------------- */

  const blessingEl = document.getElementById('blessing');
  const blessingKicker = document.getElementById('blessing-kicker');
  const blessingTitle = document.getElementById('blessing-title');
  const blessingText = document.getElementById('blessing-text');
  const blessingClose = document.getElementById('blessing-close');
  const blessingImage = document.getElementById('blessing-image');
  const playHint = document.getElementById('play-hint');
  if (blessingImage) {
    blessingImage.addEventListener('error', () => { blessingImage.hidden = true; });
  }

  const wishMessages = [
    '愿你的每一个心愿，都被星光温柔听见。',
    '愿你所求皆如愿，所行化坦途。',
    '愿这个冬天，所有期待都如约而至。',
  ];


  let blessingTimer = 0;
  let playHintTimer = 0;
  let playHintScheduled = false;
  let playHintDismissed = false;

  let snowTime = 0;
  let shakeEnergy = 0;
  let wishEnergy = 0;
  const activeEffects = [];
  const motionAmp = prefersReducedMotion ? 0.35 : 1;

  function hideBlessing() {
    if (blessingTimer) {
      window.clearTimeout(blessingTimer);
      blessingTimer = 0;
    }
    if (blessingEl) blessingEl.hidden = true;
  }

  function showBlessing(kicker, title, text, imageUrl = '') {
    if (!blessingEl) return;
    blessingEl.hidden = false;
    if (blessingKicker) blessingKicker.textContent = kicker;
    if (blessingTitle) blessingTitle.textContent = title;
    if (blessingText) blessingText.textContent = text;
    if (blessingImage) {
      if (imageUrl) {
        blessingImage.src = imageUrl;
        blessingImage.hidden = false;
      } else {
        blessingImage.hidden = true;
        blessingImage.removeAttribute('src');
      }
    }
    if (blessingTimer) window.clearTimeout(blessingTimer);
    blessingTimer = window.setTimeout(hideBlessing, 10000);
    hidePlayHint();
  }

  function hidePlayHint() {
    playHintDismissed = true;
    if (playHintTimer) {
      window.clearTimeout(playHintTimer);
      playHintTimer = 0;
    }
    if (playHint) playHint.classList.remove('is-visible');
  }

  function queuePlayHint() {
    if (!playHint || playHintDismissed || playHintScheduled) return;
    playHintScheduled = true;
    window.setTimeout(() => {
      if (!playHint || playHintDismissed) return;
      playHint.classList.add('is-visible');
      if (playHintTimer) window.clearTimeout(playHintTimer);
      playHintTimer = window.setTimeout(() => {
        if (playHint) playHint.classList.remove('is-visible');
      }, 10000);
    }, 1300);
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const interactiveTargets = [giftGroup, ...dogs, snowman, starHit, treeHit];

  function pickInteraction(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    camera.updateMatrixWorld();
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(interactiveTargets, true);
    if (!hits.length) return null;
    hits.sort((a, b) => a.distance - b.distance);
    let object = hits[0].object;
    while (object) {
      const data = object.userData;
      if (data) {
        if (data.isGift) return { type: 'gift', gift: object, hit: hits[0] };
        if (data.isDog) return { type: 'dog', dog: object, hit: hits[0] };
        if (data.isSnowman) return { type: 'snowman', hit: hits[0] };
        if (data.isStarHit) return { type: 'star', hit: hits[0] };
        if (data.isTreeHit) return { type: 'tree', hit: hits[0] };
      }
      object = object.parent;
    }
    return null;
  }

  function spawnSparkles(center, count, color, options = {}) {
    const {
      spread = 0.25,
      speed = 0.8,
      life = 1.2,
      up = 0.3,
    } = options;
    for (let i = 0; i < count; i += 1) {
      const angle = rr(0, TAU);
      const elevation = rr(-0.15, 0.95);
      const horizontal = Math.sqrt(Math.max(0, 1 - elevation * elevation));
      const direction = new THREE.Vector3(
        Math.cos(angle) * horizontal,
        elevation,
        Math.sin(angle) * horizontal
      ).normalize();
      const material = new THREE.SpriteMaterial({
        map: glowTexture,
        color,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.position.copy(center).addScaledVector(direction, rr(0, spread));
      const scale = rr(0.14, 0.28);
      sprite.scale.setScalar(scale);
      scene.add(sprite);
      const velocity = direction.clone().multiplyScalar(rr(speed * 0.45, speed));
      velocity.y += up;
      activeEffects.push({
        sprite,
        material,
        velocity,
        age: 0,
        life: rr(life * 0.7, life),
        scale,
        opacity: 0.9,
      });
    }
  }

  function triggerShake() {
    shakeEnergy = Math.min(1.4, shakeEnergy + 0.85);
    if (window.__xmasToast) {
      window.__xmasToast(snowVisible ? '下雪啦 ❄️' : '圣诞树晃了晃，彩灯更亮了 ✨');
    }
  }

  function triggerWish() {
    wishEnergy = Math.min(1.5, wishEnergy + 0.9);
    spawnSparkles(
      starGroup.position.clone().add(new THREE.Vector3(0, 0.1, 0)),
      18,
      0xffd27a,
      { spread: 0.35, speed: 1.2, life: 1.5, up: 0.2 }
    );
    showBlessing('MAKE A WISH', '愿望已收到 ✨', pick(wishMessages), '/merry-christmas/gift-images/gift-2.svg');
  }

  function triggerGift(gift) {
    if (!gift) return;
    gift.userData.animating = true;
    gift.userData.animTime = 0;
    const center = new THREE.Vector3(gift.position.x, gift.userData.height + 0.18, gift.position.z);
    spawnSparkles(center, 12, 0xffd6a0, { spread: 0.22, speed: 0.85, life: 1.2, up: 0.35 });
    showBlessing('A LITTLE GIFT', '拆到一份祝福', gift.userData.giftMessage || '圣诞快乐！', gift.userData.giftImage);
  }

  function triggerDog(dog) {
    if (!dog) return;
    dog.userData.wobble = 1;
    spawnSparkles(
      dog.position.clone().add(new THREE.Vector3(0, 1.15, 0)),
      8,
      0xe4f2ff,
      { spread: 0.25, speed: 0.65, life: 1.2, up: 0.2 }
    );
    showBlessing('LINE PUPPY', '小狗有话说', pick(dog.userData.messages), '/merry-christmas/gift-images/puppies.svg');
  }

  function triggerSnowman() {
    snowman.userData.wobble = 1;
    spawnSparkles(
      snowman.position.clone().add(new THREE.Vector3(0, 1.55, 0)),
      10,
      0xcfe4ff,
      { spread: 0.28, speed: 0.7, life: 1.2, up: 0.25 }
    );
    showBlessing('SNOWMAN SAYS', '小雪人向你问好', pick(snowman.userData.messages), '/merry-christmas/gift-images/snowman.svg');
  }

  function handleTap(clientX, clientY) {
    hidePlayHint();
    const result = pickInteraction(clientX, clientY);
    if (!result) return;
    if (result.type === 'gift') triggerGift(result.gift);
    else if (result.type === 'dog') triggerDog(result.dog);
    else if (result.type === 'snowman') triggerSnowman();
    else if (result.type === 'star') triggerWish();
    else if (result.type === 'tree') triggerShake();
  }

  let pointerDown = false;
  let tapCandidate = null;
  let lastHoverAt = 0;
  const activePointers = new Set();

  function updateHover(event) {
    if (event.pointerType === 'touch') return;
    const now = performance.now();
    if (now - lastHoverAt < 90) return;
    lastHoverAt = now;
    const result = pickInteraction(event.clientX, event.clientY);
    canvas.classList.toggle('is-pointing', !!result);
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    activePointers.add(event.pointerId);
    if (activePointers.size === 1) {
      tapCandidate = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        time: performance.now(),
      };
    } else {
      tapCandidate = null;
    }
    pointerDown = true;
    canvas.classList.remove('is-pointing');
    hidePlayHint();
  });

  canvas.addEventListener('pointermove', (event) => {
    if (tapCandidate && tapCandidate.id === event.pointerId) {
      if (Math.hypot(event.clientX - tapCandidate.x, event.clientY - tapCandidate.y) > 8) {
        tapCandidate = null;
      }
      return;
    }
    if (!pointerDown) updateHover(event);
  });

  canvas.addEventListener('pointerup', (event) => {
    if (!activePointers.has(event.pointerId)) return;
    activePointers.delete(event.pointerId);
    if (activePointers.size === 0) pointerDown = false;
    if (tapCandidate && tapCandidate.id === event.pointerId) {
      const duration = performance.now() - tapCandidate.time;
      const moved = Math.hypot(event.clientX - tapCandidate.x, event.clientY - tapCandidate.y);
      tapCandidate = null;
      if (duration < 650 && moved < 9) {
        handleTap(event.clientX, event.clientY);
      }
    }
    if (!pointerDown) {
      window.setTimeout(() => {
        if (!pointerDown) {
          const result = pickInteraction(event.clientX, event.clientY);
          canvas.classList.toggle('is-pointing', !!result);
        }
      }, 0);
    }
  });

  canvas.addEventListener('pointercancel', (event) => {
    activePointers.delete(event.pointerId);
    if (activePointers.size === 0) pointerDown = false;
    tapCandidate = null;
  });

  canvas.addEventListener('pointerleave', () => {
    if (!pointerDown) canvas.classList.remove('is-pointing');
  });

  canvas.addEventListener('wheel', hidePlayHint, { passive: true });

  if (blessingClose) blessingClose.addEventListener('click', hideBlessing);
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hideBlessing();
  });
  document.querySelectorAll('.toolbar button').forEach((button) => {
    button.addEventListener('click', hidePlayHint);
  });

  if (window.__XMAS_DEBUG__) {
    window.__XMAS_DEBUG__.interactions = {
      triggerShake,
      triggerWish,
      triggerDog,
      triggerSnowman,
      setWarmMode,
      triggerGift,
      pickAt: (clientX, clientY) => {
        const result = pickInteraction(clientX, clientY);
        if (!result) return null;
        return {
          type: result.type,
          message: result.gift ? result.gift.userData.giftMessage : null,
        };
      },
      getState: () => ({
        shakeEnergy,
        wishEnergy,
        snowTime,
        dogWobble: dogs.map((dog) => dog.userData.wobble),
        snowmanWobble: snowman.userData.wobble,
        warmMix,
        warmTarget: warmMixTarget,
        activeEffects: activeEffects.length,
        pointerDown,
        activePointers: activePointers.size,
        tapCandidate: !!tapCandidate,
      }),
    };
  }

  /* ------------------------------- Animation ------------------------------ */

  let sceneTime = 0;
  let previousTime = performance.now();
  const updateColor = new THREE.Color();

  function animate(now) {
    const delta = Math.min((now - previousTime) / 1000, 0.05);
    previousTime = now;
    sceneTime += delta * motionScale;
    shakeEnergy = Math.max(0, shakeEnergy - delta * 1.35);
    wishEnergy = Math.max(0, wishEnergy - delta * 1.7);

    if (introActive) {
      if (interacting) {
        introActive = false;
        applyAutoRotate();
      } else {
        introTime += delta;
        const progress = clamp(introTime / introDuration, 0, 1);
        const eased = easeOutCubic(progress);
        camera.position.lerpVectors(startPosition, home.position, eased);
        controls.target.lerp(home.target, eased);
        if (progress >= 1) {
          introActive = false;
          applyAutoRotate();
        }
      }
    }

    controls.update();

    if (Math.abs(warmMix - warmMixTarget) > 0.0005) {
      warmMix += (warmMixTarget - warmMix) * (1 - Math.exp(-delta * 2.5));
      if (Math.abs(warmMix - warmMixTarget) < 0.0005) warmMix = warmMixTarget;
      applyTheme(warmMix);
    }

    // Twinkling bulbs.
    const lightBoost = 1 + shakeEnergy * 0.5 + wishEnergy * 0.1;
    for (let i = 0; i < lightItems.length; i += 1) {
      const item = lightItems[i];
      const pulse = 0.55 + 0.45 * Math.sin(sceneTime * item.speed + item.phase);
      updateColor.copy(item.base).multiplyScalar((0.45 + 0.55 * pulse) * lightBoost);
      if (warmMix > 0.001) updateColor.lerp(themeWarm.lightTint, warmMix * 0.28);
      lights.setColorAt(i, updateColor);
    }
    if (lights.instanceColor) lights.instanceColor.needsUpdate = true;

    // Stars twinkle in loose groups.
    for (let i = 0; i < starGroups.length; i += 1) {
      const group = starGroups[i];
      group.material.opacity = group.opacityBase * (0.78 + 0.22 * Math.sin(sceneTime * group.speed + group.phase));
    }

    snowTime += delta * motionScale * (1 + shakeEnergy * 4.5);
    snowUniforms.uTime.value = snowTime;
    snow.visible = snowVisible;

    // Gentle star sway, breathing halo, and wish / shake pulse.
    const star = starGroup;
    star.rotation.y = sceneTime * 0.22;
    star.rotation.z = Math.sin(sceneTime * 16 + 0.5) * 0.05 * shakeEnergy * motionAmp;
    const halo = star.userData.halo;
    const starLight = starGroup.userData.light;
    const breathe = 0.5 + 0.5 * Math.sin(sceneTime * 1.4);
    star.scale.setScalar(1 + Math.sin(sceneTime * 8.5) * 0.06 * wishEnergy * motionAmp);
    if (halo) halo.material.opacity = 0.34 + 0.11 * breathe + 0.22 * wishEnergy;
    if (starLight) {
      starLight.intensity = 2.5 + 1.2 * breathe + 5 * wishEnergy + 1.5 * shakeEnergy;
    }

    // The whole tree can be shaken; ornaments follow their own copy of the sway.
    const baseSway = Math.sin(sceneTime * 0.45) * 0.0025;
    const extraSway = Math.sin(sceneTime * 17) * 0.014 * shakeEnergy * motionAmp;
    treeGroup.rotation.z = baseSway + extraSway;
    treeGroup.rotation.x = Math.sin(sceneTime * 13 + 0.7) * 0.004 * shakeEnergy * motionAmp;
    ornamentsGroup.rotation.z = treeGroup.rotation.z;
    ornamentsGroup.rotation.x = treeGroup.rotation.x;

    // Gift bounce + bow pop.
    for (let i = 0; i < giftInteractives.length; i += 1) {
      const gift = giftInteractives[i];
      if (!gift.userData.animating) continue;
      gift.userData.animTime += delta;
      const t = Math.min(gift.userData.animTime / 1.05, 1);
      gift.position.y = Math.sin(t * Math.PI) * 0.16 * motionAmp;
      gift.rotation.y = gift.userData.baseRotationY
        + Math.sin(t * Math.PI * 2) * 0.05 * (1 - t) * motionAmp;
      const bow = gift.userData.bow;
      if (bow) {
        bow.position.y = gift.userData.bowBaseY + Math.sin(t * Math.PI) * 0.16 * motionAmp;
        bow.scale.setScalar(1 + Math.sin(t * Math.PI) * 0.14 * motionAmp);
        bow.rotation.z = Math.sin(t * Math.PI * 4) * 0.15 * (1 - t) * motionAmp;
      }
      if (t >= 1) {
        gift.userData.animating = false;
        gift.position.y = 0;
        gift.rotation.y = gift.userData.baseRotationY;
        if (bow) {
          bow.position.y = gift.userData.bowBaseY;
          bow.scale.setScalar(1);
          bow.rotation.z = 0;
        }
      }
    }

    // Snowman wobble + wave.
    if (snowman) {
      const wobble = snowman.userData.wobble;
      if (wobble > 0) {
        snowman.userData.wobble = Math.max(0, wobble - delta * 1.6);
        const w = snowman.userData.wobble;
        snowman.rotation.z = Math.sin(sceneTime * 19) * 0.065 * w * motionAmp;
        snowman.rotation.x = Math.sin(sceneTime * 15) * 0.03 * w * motionAmp;
        if (snowman.userData.rightArm) {
          snowman.userData.rightArm.rotation.z = snowman.userData.rightArmBase
            + Math.sin(sceneTime * 22) * 0.3 * w * motionAmp;
        }
      } else {
        snowman.rotation.z = 0;
        snowman.rotation.x = 0;
        if (snowman.userData.rightArm) {
          snowman.userData.rightArm.rotation.z = snowman.userData.rightArmBase;
        }
      }
    }

    // Puppies hop, tilt their heads and wag when tapped.
    for (let i = 0; i < dogs.length; i += 1) {
      const dog = dogs[i];
      const wobble = dog.userData.wobble;
      if (wobble > 0) {
        dog.userData.wobble = Math.max(0, wobble - delta * 1.5);
        const w = dog.userData.wobble;
        dog.position.y = Math.abs(Math.sin(sceneTime * 9)) * 0.09 * w * motionAmp;
        dog.rotation.z = Math.sin(sceneTime * 18) * 0.055 * w * motionAmp;
        dog.rotation.x = Math.sin(sceneTime * 14) * 0.022 * w * motionAmp;
        if (dog.userData.head) {
          dog.userData.head.rotation.z = dog.userData.headBaseZ
            + Math.sin(sceneTime * 16) * 0.12 * w * motionAmp;
        }
        if (dog.userData.tail) {
          dog.userData.tail.rotation.y = dog.userData.tailBaseY
            + Math.sin(sceneTime * 24) * 0.65 * w * motionAmp;
        }
      } else {
        dog.position.y = 0;
        dog.rotation.z = 0;
        dog.rotation.x = 0;
        if (dog.userData.head) dog.userData.head.rotation.z = dog.userData.headBaseZ;
        if (dog.userData.tail) dog.userData.tail.rotation.y = dog.userData.tailBaseY;
      }
    }

    // Temporary sparkle sprites.
    for (let i = activeEffects.length - 1; i >= 0; i -= 1) {
      const effect = activeEffects[i];
      effect.age += delta;
      if (effect.age >= effect.life) {
        scene.remove(effect.sprite);
        effect.material.dispose();
        activeEffects.splice(i, 1);
        continue;
      }
      const progress = effect.age / effect.life;
      effect.sprite.position.addScaledVector(effect.velocity, delta);
      effect.velocity.y -= 0.35 * delta;
      effect.material.opacity = effect.opacity * Math.pow(1 - progress, 1.7);
      effect.sprite.scale.setScalar(effect.scale * (0.8 + 0.7 * progress));
    }

    composer.render();
    window.requestAnimationFrame(animate);
  }

  // First render, then reveal the card.
  camera.position.copy(startPosition);
  controls.target.copy(home.target);
  controls.update();
  composer.render();

  window.requestAnimationFrame((now) => {
    reveal();
    previousTime = now;
    window.requestAnimationFrame(animate);
  });
}

try {
  boot();
} catch (error) {
  console.error('[merry-christmas] 3D scene failed to start:', error);
  if (window.__xmasFail) {
    window.__xmasFail('3D 圣诞树暂时无法显示，请换用支持 WebGL 的浏览器打开。');
  }
}
