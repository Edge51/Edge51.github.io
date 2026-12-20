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
 * The outdoor scene is procedural except for a CC0 realistic, rigged Santa
 * model from Grab3D (see merry-christmas/models/CREDITS.txt), which is also
 * instanced in the optional warm room environment. The room adds CC0 PBR
 * textures from Poly Haven (see merry-christmas/textures/CREDITS.txt). The
 * room, fire, snow, artwork and lighting are procedural; the procedural Santa
 * remains as a load fallback.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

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
  const outdoorGroup = new THREE.Group();
  scene.add(outdoorGroup);
  const skyGroup = new THREE.Group();
  scene.add(skyGroup);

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
  skyGroup.add(sky);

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
  skyGroup.add(moon);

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
  skyGroup.add(moonCore);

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
    skyGroup.add(points);
    starGroups.push({ material, opacityBase, phase: rr(0, TAU), speed: rr(0.35, 0.7) });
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
  outdoorGroup.add(ground);

  // A gentle snow mound under the tree, and a few drifts around it.
  const driftGeometry = new THREE.SphereGeometry(1, 48, 24, 0, TAU, 0, Math.PI / 2);
  function addDrift(x, y, z, sx, sy, sz, castShadow = false) {
    const drift = new THREE.Mesh(driftGeometry, snowMaterial);
    drift.position.set(x, y, z);
    drift.scale.set(sx, sy, sz);
    drift.receiveShadow = true;
    drift.castShadow = castShadow;
    drift.frustumCulled = false;
    outdoorGroup.add(drift);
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
    outdoorGroup.add(sparkles);
    starGroups.push({ material, opacityBase: 0.85, phase: 1.7, speed: 0.55 });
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
    const hatMaterial = accentMaterial;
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
      accent: 'red',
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
      void main() {
        float distanceToCenter = length(gl_PointCoord - vec2(0.5));
        float alpha = smoothstep(0.5, 0.06, distanceToCenter) * vAlpha * 0.9;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(0.9, 0.94, 1.0, alpha);
      }
    `,
  });
  const snow = new THREE.Points(snowGeometry, snowMaterialPoints);
  snow.frustumCulled = false;
  outdoorGroup.add(snow);

  /* ------------------------------- Warm room ------------------------------- */

  const roomTextureLoader = new THREE.TextureLoader();
  const roomAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  function loadRoomTexture(file, repeatX, repeatY, srgb) {
    const texture = roomTextureLoader.load(`/merry-christmas/textures/${file}`);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
    texture.anisotropy = roomAnisotropy;
    texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return texture;
  }

  function loadRoomPbr(name, repeatX, repeatY) {
    return {
      map: loadRoomTexture(`${name}_diff.webp`, repeatX, repeatY, true),
      normalMap: loadRoomTexture(`${name}_nor.webp`, repeatX, repeatY, false),
      roughnessMap: loadRoomTexture(`${name}_rough.webp`, repeatX, repeatY, false),
    };
  }

  function makeRoomCanvasTexture(width, height, draw) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    draw(context, width, height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = roomAnisotropy;
    return texture;
  }

  function createRoom() {
    const group = new THREE.Group();
    group.visible = false;
    const half = 18;
    const height = 11.6;
    const wallThickness = 0.35;

    const floorPbr = loadRoomPbr('floor', 4, 4);
    const wallPbr = loadRoomPbr('wall', 3, 1.5);
    const brickPbr = loadRoomPbr('brick', 1.8, 1.8);
    const woodPbr = loadRoomPbr('wood', 2, 1);
    const beamPbr = loadRoomPbr('wood', 6, 1);
    const wainscotPbr = loadRoomPbr('wood', 5, 1);
    const herringbonePbr = loadRoomPbr('fabric_herringbone', 2, 2);
    const knitPbr = loadRoomPbr('fabric_knit', 2, 2);
    const velvetPbr = loadRoomPbr('velvet', 1.5, 1.5);
    const rugPbr = loadRoomPbr('rug', 2, 2);

    const floorMaterial = new THREE.MeshStandardMaterial({
      map: floorPbr.map, normalMap: floorPbr.normalMap, roughnessMap: floorPbr.roughnessMap,
      roughness: 0.9, metalness: 0.02, normalScale: new THREE.Vector2(0.75, 0.75), envMapIntensity: 0.28,
    });
    const wallMaterial = new THREE.MeshStandardMaterial({
      map: wallPbr.map, normalMap: wallPbr.normalMap, roughnessMap: wallPbr.roughnessMap,
      roughness: 0.95, metalness: 0.0, normalScale: new THREE.Vector2(0.35, 0.35),
      color: 0xead8c2, envMapIntensity: 0.08,
    });
    const brickMaterial = new THREE.MeshStandardMaterial({
      map: brickPbr.map, normalMap: brickPbr.normalMap, roughnessMap: brickPbr.roughnessMap,
      roughness: 0.92, metalness: 0.0, normalScale: new THREE.Vector2(0.9, 0.9),
      color: 0xf0dfd0, envMapIntensity: 0.06,
    });
    const woodMaterial = new THREE.MeshStandardMaterial({
      map: woodPbr.map, normalMap: woodPbr.normalMap, roughnessMap: woodPbr.roughnessMap,
      roughness: 0.8, metalness: 0.02, normalScale: new THREE.Vector2(0.55, 0.55),
      color: 0xc69a70, envMapIntensity: 0.14,
    });
    const beamMaterial = new THREE.MeshStandardMaterial({
      map: beamPbr.map, normalMap: beamPbr.normalMap, roughnessMap: beamPbr.roughnessMap,
      roughness: 0.86, metalness: 0.01, normalScale: new THREE.Vector2(0.5, 0.5),
      color: 0x8a5c3b, envMapIntensity: 0.1,
    });
    const wainscotMaterial = new THREE.MeshStandardMaterial({
      map: wainscotPbr.map, normalMap: wainscotPbr.normalMap, roughnessMap: wainscotPbr.roughnessMap,
      roughness: 0.82, metalness: 0.01, normalScale: new THREE.Vector2(0.5, 0.5),
      color: 0xb07b52, envMapIntensity: 0.12,
    });
    const trimCreamMaterial = new THREE.MeshStandardMaterial({ color: 0xd9c6aa, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.08 });
    const darkWoodMaterial = new THREE.MeshStandardMaterial({ color: 0x2d1c11, roughness: 0.82, metalness: 0.02, envMapIntensity: 0.12 });
    const ironMaterial = new THREE.MeshStandardMaterial({ color: 0x1b1b1c, roughness: 0.48, metalness: 0.78, envMapIntensity: 0.7 });
    const brassMaterial = new THREE.MeshStandardMaterial({ color: 0xc99b52, roughness: 0.32, metalness: 0.82, envMapIntensity: 0.9 });
    const goldMaterial = new THREE.MeshStandardMaterial({ color: 0xb88a45, roughness: 0.36, metalness: 0.72, envMapIntensity: 0.8 });
    const stoneMaterial = new THREE.MeshStandardMaterial({
      map: wallPbr.map, normalMap: wallPbr.normalMap, roughnessMap: wallPbr.roughnessMap,
      roughness: 0.82, metalness: 0.04, normalScale: new THREE.Vector2(0.7, 0.7),
      color: 0x5c5852, envMapIntensity: 0.2,
    });
    const herringboneMaterial = new THREE.MeshStandardMaterial({
      map: herringbonePbr.map, normalMap: herringbonePbr.normalMap, roughnessMap: herringbonePbr.roughnessMap,
      roughness: 0.94, metalness: 0.0, normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 0.1,
    });
    const sofaMaterial = herringboneMaterial.clone();
    sofaMaterial.color.setHex(0x862d31);
    const armchairMaterial = herringboneMaterial.clone();
    armchairMaterial.color.setHex(0x355440);
    const redFabricMaterial = new THREE.MeshStandardMaterial({ color: 0x8a2f32, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.08 });
    const greenFabricMaterial = new THREE.MeshStandardMaterial({ color: 0x2f4b39, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.08 });
    const creamFabricMaterial = new THREE.MeshStandardMaterial({
      map: knitPbr.map, normalMap: knitPbr.normalMap, roughnessMap: knitPbr.roughnessMap,
      roughness: 0.96, metalness: 0.0, normalScale: new THREE.Vector2(0.55, 0.55),
      color: 0xe6d0ad, envMapIntensity: 0.08,
    });
    const throwMaterial = new THREE.MeshStandardMaterial({
      map: knitPbr.map, normalMap: knitPbr.normalMap, roughnessMap: knitPbr.roughnessMap,
      roughness: 0.96, metalness: 0.0, normalScale: new THREE.Vector2(0.55, 0.55),
      color: 0xb88558, envMapIntensity: 0.08, side: THREE.DoubleSide,
    });
    const velvetMaterial = new THREE.MeshStandardMaterial({
      map: velvetPbr.map, normalMap: velvetPbr.normalMap, roughnessMap: velvetPbr.roughnessMap,
      roughness: 0.88, metalness: 0.0, normalScale: new THREE.Vector2(0.45, 0.45),
      color: 0x9a2b30, envMapIntensity: 0.12, side: THREE.DoubleSide,
    });
    const rugMaterial = new THREE.MeshStandardMaterial({
      map: rugPbr.map, normalMap: rugPbr.normalMap, roughnessMap: rugPbr.roughnessMap,
      roughness: 0.96, metalness: 0.0, normalScale: new THREE.Vector2(0.5, 0.5),
      color: 0xffffff, envMapIntensity: 0.08,
    });
    const rugBorderMaterial = new THREE.MeshStandardMaterial({
      map: velvetPbr.map, normalMap: velvetPbr.normalMap, roughnessMap: velvetPbr.roughnessMap,
      roughness: 0.9, metalness: 0.0, normalScale: new THREE.Vector2(0.45, 0.45),
      color: 0x692025, envMapIntensity: 0.1,
    });
    const fringeMaterial = new THREE.MeshStandardMaterial({ color: 0xd8c4a4, roughness: 0.95, metalness: 0.0 });
    const sootMaterial = new THREE.MeshStandardMaterial({ color: 0x120d0b, roughness: 0.98, metalness: 0.0 });
    const exteriorSnowMaterial = new THREE.MeshStandardMaterial({
      color: 0xbfd2e8, roughness: 0.86, metalness: 0.0, bumpMap: snowBump, bumpScale: 0.06, envMapIntensity: 0.24,
    });
    const pineMaterial = new THREE.MeshStandardMaterial({ color: 0x163326, roughness: 0.92, metalness: 0.0 });
    const pineSnowMaterial = new THREE.MeshStandardMaterial({ color: 0xdbe6f3, roughness: 0.9, metalness: 0.0 });
    const barkMaterial = new THREE.MeshStandardMaterial({ color: 0x2d1e14, roughness: 0.95, metalness: 0.0 });
    const potMaterial = new THREE.MeshStandardMaterial({ color: 0x8a5c43, roughness: 0.75, metalness: 0.0, envMapIntensity: 0.2 });
    const ceramicMaterial = new THREE.MeshStandardMaterial({ color: 0xe5d8c2, roughness: 0.45, metalness: 0.0, envMapIntensity: 0.4 });
    const bookMaterials = [0x8e2f2f, 0x2f4b39, 0xba8d4b, 0xd9c29c, 0x6b3d2d, 0x304a5c].map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0.0 })
    );

    const addMesh = (geometry, material, x, y, z, castShadow = false, receiveShadow = false) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      group.add(mesh);
      return mesh;
    };
    const addBox = (widthValue, heightValue, depthValue, x, y, z, material, castShadow = false, receiveShadow = false) => (
      addMesh(new THREE.BoxGeometry(widthValue, heightValue, depthValue), material, x, y, z, castShadow, receiveShadow)
    );
    const addRounded = (widthValue, heightValue, depthValue, radius, x, y, z, material, castShadow = true, receiveShadow = true, segments = 3) => (
      addMesh(new RoundedBoxGeometry(widthValue, heightValue, depthValue, segments, radius), material, x, y, z, castShadow, receiveShadow)
    );
    const addCylinder = (radiusTop, radiusBottom, heightValue, radialSegments, x, y, z, material, castShadow = false, receiveShadow = false) => (
      addMesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, heightValue, radialSegments), material, x, y, z, castShadow, receiveShadow)
    );

    const flameTexture = makeRoomCanvasTexture(128, 256, (context, widthValue, heightValue) => {
      context.clearRect(0, 0, widthValue, heightValue);
      const outer = context.createLinearGradient(0, heightValue, 0, 0);
      outer.addColorStop(0, 'rgba(255, 86, 20, 0.94)');
      outer.addColorStop(0.48, 'rgba(255, 158, 42, 0.88)');
      outer.addColorStop(0.82, 'rgba(255, 224, 122, 0.6)');
      outer.addColorStop(1, 'rgba(255, 240, 190, 0)');
      context.fillStyle = outer;
      context.beginPath();
      context.moveTo(64, 250);
      context.bezierCurveTo(28, 206, 18, 142, 54, 88);
      context.bezierCurveTo(72, 56, 58, 22, 66, 4);
      context.bezierCurveTo(98, 72, 120, 158, 96, 206);
      context.bezierCurveTo(88, 232, 78, 244, 64, 250);
      context.fill();
      context.fillStyle = 'rgba(255, 241, 178, 0.86)';
      context.beginPath();
      context.moveTo(66, 226);
      context.bezierCurveTo(48, 194, 48, 146, 70, 104);
      context.bezierCurveTo(84, 142, 92, 184, 80, 214);
      context.fill();
      context.fillStyle = 'rgba(120, 190, 255, 0.3)';
      context.beginPath();
      context.arc(64, 228, 9, 0, Math.PI * 2);
      context.fill();
    });

    const shadowTexture = makeRoomCanvasTexture(256, 256, (context, widthValue, heightValue) => {
      const gradient = context.createRadialGradient(128, 128, 8, 128, 128, 126);
      gradient.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
      gradient.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
      gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
      context.fillStyle = gradient;
      context.fillRect(0, 0, widthValue, heightValue);
    });
    const addContactShadow = (widthValue, depthValue, x, z, opacity = 0.55) => {
      const material = new THREE.MeshBasicMaterial({
        map: shadowTexture, transparent: true, opacity, depthWrite: false, color: 0x000000, toneMapped: false,
      });
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(widthValue, depthValue), material);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(x, 0.047, z);
      group.add(shadow);
      return shadow;
    };

    // Floor, ceiling and heavy beams. The ceiling is grouped so it can be
    // hidden while the camera orbits above the room instead of blocking it.
    const ceilingGroup = new THREE.Group();
    group.add(ceilingGroup);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, half * 2), floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    group.add(floor);
    ceilingGroup.add(addBox(half * 2, 0.25, half * 2, 0, height, 0, trimCreamMaterial, false, true));
    for (const z of [-12, -4, 4, 12]) {
      ceilingGroup.add(addBox(half * 2, 0.28, 0.34, 0, height - 0.28, z, beamMaterial, false, true));
      for (const x of [-17.25, 17.25]) {
        ceilingGroup.add(addBox(0.42, 0.46, 0.5, x, height - 0.62, z, beamMaterial));
      }
    }

    // Back wall with a window opening on the right and a fireplace on the left.
    const windowLeft = 4;
    const windowRight = 10;
    const windowBottom = 3;
    const windowTop = 7.5;
    addBox(22, height, wallThickness, -7, height / 2, -half + wallThickness / 2, wallMaterial, false, true);
    addBox(8, height, wallThickness, 14, height / 2, -half + wallThickness / 2, wallMaterial, false, true);
    addBox(6, windowBottom, wallThickness, 7, windowBottom / 2, -half + wallThickness / 2, wallMaterial, false, true);
    addBox(6, height - windowTop, wallThickness, 7, windowTop + (height - windowTop) / 2, -half + wallThickness / 2, wallMaterial, false, true);
    addBox(wallThickness, height, half * 2, -half + wallThickness / 2, height / 2, 0, wallMaterial, false, true);
    addBox(wallThickness, height, half * 2, half - wallThickness / 2, height / 2, 0, wallMaterial, false, true);
    addBox(half * 2, height, wallThickness, 0, height / 2, half - wallThickness / 2, wallMaterial, false, true);

    // Wood wainscot, chair rail, baseboards and crown molding.
    const wainscotHeight = 2.65;
    addBox(half * 2, wainscotHeight, 0.08, 0, wainscotHeight / 2, -half + 0.415, wainscotMaterial, false, true);
    addBox(half * 2, wainscotHeight, 0.08, 0, wainscotHeight / 2, half - 0.415, wainscotMaterial, false, true);
    addBox(0.08, wainscotHeight, half * 2, -half + 0.415, wainscotHeight / 2, 0, wainscotMaterial, false, true);
    addBox(0.08, wainscotHeight, half * 2, half - 0.415, wainscotHeight / 2, 0, wainscotMaterial, false, true);
    for (let x = -16.8; x <= 16.81; x += 2.4) {
      addBox(0.11, wainscotHeight, 0.07, x, wainscotHeight / 2, -half + 0.49, wainscotMaterial);
      addBox(0.11, wainscotHeight, 0.07, x, wainscotHeight / 2, half - 0.49, wainscotMaterial);
    }
    for (let z = -16.8; z <= 16.81; z += 2.4) {
      addBox(0.07, wainscotHeight, 0.11, -half + 0.49, wainscotHeight / 2, z, wainscotMaterial);
      addBox(0.07, wainscotHeight, 0.11, half - 0.49, wainscotHeight / 2, z, wainscotMaterial);
    }
    for (const side of [-1, 1]) {
      addBox(half * 2, 0.16, 0.17, 0, 2.78, side * (half - 0.48), woodMaterial, false, true);
      addBox(0.17, 0.16, half * 2, side * (half - 0.48), 2.78, 0, woodMaterial, false, true);
      addBox(half * 2, 0.32, 0.15, 0, 0.18, side * (half - 0.5), woodMaterial, false, true);
      addBox(0.15, 0.32, half * 2, side * (half - 0.5), 0.18, 0, woodMaterial, false, true);
      addBox(half * 2, 0.3, 0.22, 0, height - 0.38, side * (half - 0.44), trimCreamMaterial, false, true);
      addBox(0.22, 0.3, half * 2, side * (half - 0.44), height - 0.38, 0, trimCreamMaterial, false, true);
    }

    // Window casing, frame, glass and muntins.
    addBox(7.2, 0.34, 0.24, 7, windowTop + 0.34, -half + 0.44, woodMaterial);
    addBox(7.2, 0.28, 0.86, 7, windowBottom - 0.2, -half + 0.72, woodMaterial, true, true);
    for (const x of [windowLeft - 0.24, windowRight + 0.24]) {
      addBox(0.34, windowTop - windowBottom + 0.68, 0.24, x, (windowTop + windowBottom) / 2, -half + 0.44, woodMaterial);
    }
    for (const x of [windowLeft, windowRight]) {
      addBox(0.2, windowTop - windowBottom + 0.4, 0.44, x, (windowTop + windowBottom) / 2, -half + 0.42, woodMaterial);
    }
    addBox(6.2, 0.2, 0.44, 7, windowBottom, -half + 0.42, woodMaterial);
    addBox(6.2, 0.2, 0.44, 7, windowTop, -half + 0.42, woodMaterial);
    addBox(0.11, 4.45, 0.16, 7, 5.25, -half + 0.28, woodMaterial);
    addBox(5.95, 0.11, 0.16, 7, 5.25, -half + 0.28, woodMaterial);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(6.05, 4.55), new THREE.MeshBasicMaterial({
      color: 0xa9c2e6, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, fog: false,
    }));
    glass.position.set(7, 5.25, -half + 0.26);
    group.add(glass);

    // Exterior seen through the window: snow hills, pines, a cabin, moon and snow.
    const hillGeometry = new THREE.SphereGeometry(1, 40, 20, 0, TAU, 0, Math.PI / 2);
    const hillA = new THREE.Mesh(hillGeometry, exteriorSnowMaterial);
    hillA.position.set(7, 0.7, -27);
    hillA.scale.set(14, 4.2, 8);
    group.add(hillA);
    const hillB = new THREE.Mesh(hillGeometry, exteriorSnowMaterial);
    hillB.position.set(-2, 0.5, -25.5);
    hillB.scale.set(8, 4.2, 6);
    group.add(hillB);

    const addPine = (x, z, scaleValue, baseY) => {
      const pine = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * scaleValue, 0.2 * scaleValue, 1.4 * scaleValue, 8), barkMaterial);
      trunk.position.y = 0.7 * scaleValue;
      pine.add(trunk);
      const tiers = [
        [1.25, 1.75, 1.35], [1.0, 1.55, 2.25], [0.74, 1.35, 3.1], [0.46, 1.05, 3.85],
      ];
      for (const [radius, tierHeight, y] of tiers) {
        const foliage = new THREE.Mesh(new THREE.ConeGeometry(radius * scaleValue, tierHeight * scaleValue, 10), pineMaterial);
        foliage.position.y = y * scaleValue;
        pine.add(foliage);
        const snow = new THREE.Mesh(new THREE.ConeGeometry(radius * scaleValue * 0.92, tierHeight * scaleValue * 0.36, 10), pineSnowMaterial);
        snow.position.y = (y + tierHeight * 0.34) * scaleValue;
        pine.add(snow);
      }
      pine.position.set(x, baseY, z);
      group.add(pine);
    };
    addPine(2.9, -24.2, 0.95, 1.4);
    addPine(5.7, -26.8, 1.16, 0.9);
    addPine(9.4, -25.0, 1.02, 1.2);
    addPine(12.2, -27.4, 1.22, 0.9);

    {
      const cabin = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.0, 2.2), darkWoodMaterial);
      body.position.y = 1.0;
      cabin.add(body);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.25, 1.45, 4), exteriorSnowMaterial);
      roof.position.y = 2.62;
      roof.rotation.y = Math.PI / 4;
      cabin.add(roof);
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.05, 0.34), brickMaterial);
      chimney.position.set(0.75, 2.85, -0.3);
      cabin.add(chimney);
      for (const wx of [-0.7, 0.7]) {
        const window = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.55), new THREE.MeshBasicMaterial({ color: 0xffcf8a, fog: false }));
        window.position.set(wx, 1.2, 1.11);
        cabin.add(window);
      }
      cabin.position.set(10.1, 3.3, -31.5);
      cabin.rotation.y = -0.28;
      group.add(cabin);
    }

    const windowMoonGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture, color: 0xffe9ba, transparent: true, opacity: 0.3,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    windowMoonGlow.position.set(6.9, 6.65, -36);
    windowMoonGlow.scale.set(5.4, 5.4, 1);
    group.add(windowMoonGlow);
    const windowMoon = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture, color: 0xfff3cf, transparent: true, opacity: 0.92,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    windowMoon.position.set(6.9, 6.65, -36);
    windowMoon.scale.set(1.35, 1.35, 1);
    group.add(windowMoon);

    const windowSnowCount = 90;
    const windowSnowPositions = new Float32Array(windowSnowCount * 3);
    const windowSnowSpeeds = new Float32Array(windowSnowCount);
    for (let i = 0; i < windowSnowCount; i += 1) {
      windowSnowPositions[i * 3] = 4.25 + Math.random() * 5.5;
      windowSnowPositions[i * 3 + 1] = 3.2 + Math.random() * 4.0;
      windowSnowPositions[i * 3 + 2] = -half - 0.03;
      windowSnowSpeeds[i] = 0.25 + Math.random() * 0.5;
    }
    const windowSnowGeometry = new THREE.BufferGeometry();
    windowSnowGeometry.setAttribute('position', new THREE.BufferAttribute(windowSnowPositions, 3));
    const windowSnowMaterial = new THREE.PointsMaterial({
      size: 0.075, map: dotTexture, color: 0xe8f2ff, transparent: true, opacity: 0.82,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false,
    });
    const windowSnow = new THREE.Points(windowSnowGeometry, windowSnowMaterial);
    windowSnow.frustumCulled = false;
    group.add(windowSnow);

    const makeCurtainGeometry = (widthValue, heightValue) => {
      const geometry = new THREE.PlaneGeometry(widthValue, heightValue, 16, 14);
      const position = geometry.attributes.position;
      for (let i = 0; i < position.count; i += 1) {
        const x = position.getX(i);
        const y = position.getY(i);
        const u = x / widthValue + 0.5;
        const v = y / heightValue + 0.5;
        const fold = Math.sin(u * Math.PI * 6.5 + 0.6) * 0.11 + Math.sin(v * Math.PI * 2.4 + u * 3.1) * 0.025;
        position.setZ(i, fold + (1 - u) * 0.12);
      }
      geometry.computeVertexNormals();
      return geometry;
    };
    for (const x of [3.42, 10.58]) {
      const curtain = new THREE.Mesh(makeCurtainGeometry(1.55, 5.8), velvetMaterial);
      curtain.position.set(x, 5.35, -half + 0.58);
      curtain.receiveShadow = true;
      group.add(curtain);
    }
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 8.7, 14), brassMaterial);
    rod.rotation.z = Math.PI / 2;
    rod.position.set(7, 8.55, -half + 0.58);
    group.add(rod);
    for (const x of [2.62, 11.38]) {
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 10), brassMaterial);
      finial.position.set(x, 8.55, -half + 0.58);
      group.add(finial);
    }
    for (let i = 0; i < 5; i += 1) {
      for (const x of [3.0 + i * 0.2, 11.0 - i * 0.2]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.018, 8, 16), brassMaterial);
        ring.position.set(x, 8.5, -half + 0.58);
        group.add(ring);
      }
    }

    // Brick fireplace with a recessed firebox, stone hearth, mantel and fire.
    const fireplaceX = -7;
    const fireBackZ = -half + 0.2;
    addBox(1.45, 7.7, 0.88, -9.175, 3.85, -half + 0.63, brickMaterial, false, true);
    addBox(1.45, 7.7, 0.88, -4.825, 3.85, -half + 0.63, brickMaterial, false, true);
    addBox(2.9, 4.1, 0.88, fireplaceX, 5.65, -half + 0.63, brickMaterial, false, true);
    addBox(2.9, 0.35, 0.88, fireplaceX, 0.175, -half + 0.63, brickMaterial, false, true);
    addBox(2.9, 3.25, 0.12, fireplaceX, 1.975, fireBackZ - 0.07, sootMaterial, false, true);
    addBox(0.08, 3.25, 0.78, -8.41, 1.975, -half + 0.68, sootMaterial, false, true);
    addBox(0.08, 3.25, 0.78, -5.59, 1.975, -half + 0.68, sootMaterial, false, true);
    addBox(2.9, 0.08, 0.78, fireplaceX, 3.56, -half + 0.68, sootMaterial, false, true);
    addRounded(6.7, 0.18, 1.75, 0.06, fireplaceX, 0.09, -half + 1.35, stoneMaterial, true, true);
    addBox(6.7, 0.26, 1.0, fireplaceX, 5.14, -half + 1.32, woodMaterial, true, true);
    addBox(6.28, 0.13, 0.82, fireplaceX, 4.96, -half + 1.25, woodMaterial, true, true);
    for (const x of [-9.45, -4.55]) {
      addRounded(0.28, 0.68, 0.56, 0.06, x, 4.62, -half + 1.25, woodMaterial, true, true);
    }
    for (const [x, offset, tilt] of [[-7, 0.42, 0], [-7.12, 0.55, 0.15], [-6.86, 0.6, -0.12]]) {
      const log = addCylinder(0.13, 0.16, 2.0, 10, x, offset, -half + 0.82, barkMaterial, true, true);
      log.rotation.z = Math.PI / 2;
      log.rotation.y = tilt;
    }
    for (const x of [-8.15, -5.85]) {
      const andiron = addCylinder(0.045, 0.045, 0.9, 8, x, 0.62, -half + 0.72, ironMaterial, true, true);
      andiron.rotation.x = 0.18;
    }
    const fireFlames = [];
    for (const [x, scaleValue, opacity] of [[-0.36, 0.85, 0.8], [0.16, 1.08, 0.92], [0.5, 0.68, 0.68]]) {
      const material = new THREE.SpriteMaterial({
        map: flameTexture, color: 0xffc267, transparent: true, opacity,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      });
      const flame = new THREE.Sprite(material);
      flame.position.set(fireplaceX + x, 1.23, -half + 0.8);
      flame.scale.set(0.52 * scaleValue, 0.98 * scaleValue, 1);
      flame.userData.baseScaleY = 0.98 * scaleValue;
      flame.userData.baseOpacity = opacity;
      group.add(flame);
      fireFlames.push(flame);
    }
    const emberGeometry = new THREE.BufferGeometry();
    {
      const count = 26;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) {
        positions[i * 3] = -8.1 + Math.random() * 2.2;
        positions[i * 3 + 1] = 0.42 + Math.random() * 0.5;
        positions[i * 3 + 2] = -half + 0.82 + Math.random() * 0.24;
      }
      emberGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    }
    const embers = new THREE.Points(emberGeometry, new THREE.PointsMaterial({
      size: 0.075, map: dotTexture, color: 0xffa04a, transparent: true, opacity: 0.8,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false,
    }));
    embers.frustumCulled = false;
    group.add(embers);
    const fireLight = new THREE.PointLight(0xff9650, 2.8, 12, 2);
    fireLight.position.set(fireplaceX, 1.7, -half + 1.55);
    group.add(fireLight);

    const stockingMaterials = [redFabricMaterial, creamFabricMaterial, greenFabricMaterial];
    for (const [index, x] of [-8.2, -7, -5.8].entries()) {
      const body = addRounded(0.52, 0.78, 0.12, 0.17, x, 4.38, -half + 1.2, stockingMaterials[index], true, true);
      body.rotation.z = index === 0 ? 0.04 : index === 2 ? -0.04 : 0;
      addRounded(0.62, 0.21, 0.15, 0.07, x, 4.78, -half + 1.2, creamFabricMaterial, true, true);
      addRounded(0.3, 0.17, 0.12, 0.06, x + (index === 2 ? 0.16 : index === 0 ? -0.16 : 0), 4.04, -half + 1.21, stockingMaterials[index], true, true);
    }

    const candleMaterial = new THREE.MeshStandardMaterial({ color: 0xf1e2c6, roughness: 0.65, metalness: 0.0 });
    const addCandle = (x, z, heightValue) => {
      addCylinder(0.075, 0.09, heightValue, 14, x, 5.27 + heightValue / 2, z, candleMaterial, true, true);
      addCylinder(0.012, 0.012, 0.08, 6, x, 5.27 + heightValue + 0.04, z, ironMaterial);
      const material = new THREE.SpriteMaterial({
        map: flameTexture, color: 0xffd58c, transparent: true, opacity: 0.92,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      });
      const flame = new THREE.Sprite(material);
      flame.position.set(x, 5.27 + heightValue + 0.14, z);
      flame.scale.set(0.12, 0.27, 1);
      flame.userData.baseScaleY = 0.27;
      flame.userData.baseOpacity = 0.92;
      group.add(flame);
      fireFlames.push(flame);
    };
    addCandle(-8.75, -half + 1.35, 0.36);
    addCandle(-8.35, -half + 1.28, 0.25);
    addCandle(-5.15, -half + 1.32, 0.31);

    const garlandMaterial = new THREE.MeshStandardMaterial({ color: 0x214530, roughness: 0.94, metalness: 0.0 });
    const berryMaterial = new THREE.MeshStandardMaterial({ color: 0x9e2429, roughness: 0.62, metalness: 0.0 });
    const bulbMaterial = new THREE.MeshBasicMaterial({ color: 0xffd38a, toneMapped: false, fog: false });
    for (let i = 0; i < 22; i += 1) {
      const x = -9.55 + i * 0.24;
      const y = 5.34 + Math.sin(i * 1.35) * 0.07;
      const z = -half + 1.72;
      const sprig = addMesh(new THREE.ConeGeometry(0.13, 0.46, 6), garlandMaterial, x, y, z, true, true);
      sprig.rotation.z = Math.PI / 2 + Math.sin(i * 1.7) * 0.5;
      if (i % 4 === 0) {
        const bulb = addMesh(new THREE.SphereGeometry(0.045, 10, 8), bulbMaterial, x + 0.08, y - 0.1, z + 0.08);
        bulb.castShadow = false;
      }
      if (i % 5 === 1) {
        addMesh(new THREE.SphereGeometry(0.055, 10, 8), berryMaterial, x - 0.05, y + 0.1, z + 0.06, true, true);
      }
    }

    const wreathGroup = new THREE.Group();
    const wreathBase = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.13, 10, 34), garlandMaterial);
    wreathGroup.add(wreathBase);
    for (let i = 0; i < 28; i += 1) {
      const angle = (i / 28) * TAU;
      const needle = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.38, 6), garlandMaterial);
      needle.position.set(Math.cos(angle) * 0.82, Math.sin(angle) * 0.82, 0.08);
      needle.rotation.z = -angle + Math.PI / 2;
      wreathGroup.add(needle);
      if (i % 6 === 0) {
        const berry = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), berryMaterial);
        berry.position.set(Math.cos(angle + 0.15) * 0.83, Math.sin(angle + 0.15) * 0.83, 0.16);
        wreathGroup.add(berry);
      }
    }
    const bowLeft = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.07, 8, 18, Math.PI * 1.25), redFabricMaterial);
    bowLeft.position.set(-0.25, -0.08, 0.22);
    bowLeft.rotation.z = 0.7;
    wreathGroup.add(bowLeft);
    const bowRight = bowLeft.clone();
    bowRight.position.x = 0.25;
    bowRight.rotation.z = -0.7;
    wreathGroup.add(bowRight);
    wreathGroup.position.set(fireplaceX, 8.25, -half + 1.25);
    group.add(wreathGroup);

    addCylinder(0.28, 0.32, 0.08, 16, -9.62, 0.24, -half + 1.68, ironMaterial, true, true);
    addCylinder(0.035, 0.045, 1.25, 8, -9.62, 0.88, -half + 1.68, ironMaterial, true, true);
    for (const dx of [-0.16, 0.0, 0.16]) {
      const tool = addCylinder(0.022, 0.022, 1.25, 6, -9.62 + dx, 1.02, -half + 1.68, ironMaterial, true, true);
      tool.rotation.z = dx * 1.4;
    }

    // Rectangular patterned rug with a deep red border and fringe.
    const rugPlane = new THREE.Mesh(new THREE.PlaneGeometry(18, 12), rugMaterial);
    rugPlane.rotation.x = -Math.PI / 2;
    rugPlane.position.set(0, 0.022, 1.0);
    rugPlane.receiveShadow = true;
    group.add(rugPlane);
    addBox(18, 0.026, 0.58, 0, 0.035, -5.0 + 0.29, rugBorderMaterial, false, true);
    addBox(18, 0.026, 0.58, 0, 0.035, 7.0 - 0.29, rugBorderMaterial, false, true);
    addBox(0.58, 0.026, 10.84, -9.0 + 0.29, 0.035, 1.0, rugBorderMaterial, false, true);
    addBox(0.58, 0.026, 10.84, 9.0 - 0.29, 0.035, 1.0, rugBorderMaterial, false, true);
    for (const x of [-8.36, 8.36]) addBox(0.075, 0.028, 10.65, x, 0.04, 1.0, goldMaterial, false, true);
    for (const z of [-4.68, 6.68]) addBox(17.95, 0.028, 0.075, 0, 0.04, z, goldMaterial, false, true);
    for (const z of [-5.02, 7.02]) {
      for (let x = -8.82; x <= 8.83; x += 0.32) {
        addBox(0.055, 0.018, 0.34, x, 0.018, z + Math.sign(z - 1.0) * 0.18, fringeMaterial);
      }
    }

    // Sofa and armchair with rounded cushions, legs, pillows and a throw.
    const makeSeat = (widthValue, depthValue, fabric, backHeight, pillowMaterials) => {
      const seat = new THREE.Group();
      const addSeat = (mesh) => {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        seat.add(mesh);
        return mesh;
      };
      const base = new THREE.Mesh(new RoundedBoxGeometry(widthValue, 0.5, depthValue, 3, 0.12), fabric);
      base.position.set(0, 0.32, 0);
      addSeat(base);
      const cushionCount = widthValue > 3.6 ? 2 : 1;
      const cushionWidth = (widthValue - 0.38) / cushionCount;
      for (let i = 0; i < cushionCount; i += 1) {
        const cushion = new THREE.Mesh(new RoundedBoxGeometry(cushionWidth, 0.27, depthValue - 0.5, 4, 0.12), fabric);
        cushion.position.set(-widthValue / 2 + 0.19 + cushionWidth / 2 + i * cushionWidth, 0.72, 0.06);
        addSeat(cushion);
      }
      const back = new THREE.Mesh(new RoundedBoxGeometry(widthValue, backHeight, 0.48, 3, 0.14), fabric);
      back.position.set(0, 0.5 + backHeight / 2, -depthValue / 2 + 0.22);
      addSeat(back);
      for (let i = 0; i < cushionCount; i += 1) {
        const backCushion = new THREE.Mesh(new RoundedBoxGeometry(cushionWidth * 0.94, backHeight * 0.6, 0.28, 4, 0.12), fabric);
        backCushion.position.set(-widthValue / 2 + 0.19 + cushionWidth / 2 + i * cushionWidth, 0.55 + backHeight * 0.5, -depthValue / 2 + 0.5);
        addSeat(backCushion);
      }
      for (const side of [-1, 1]) {
        const arm = new THREE.Mesh(new RoundedBoxGeometry(0.52, 1.28, depthValue, 3, 0.15), fabric);
        arm.position.set(side * (widthValue / 2 - 0.26), 0.98, 0);
        addSeat(arm);
      }
      for (const [lx, lz] of [[-widthValue / 2 + 0.34, -depthValue / 2 + 0.32], [widthValue / 2 - 0.34, -depthValue / 2 + 0.32], [-widthValue / 2 + 0.34, depthValue / 2 - 0.32], [widthValue / 2 - 0.34, depthValue / 2 - 0.32]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.28, 10), darkWoodMaterial);
        leg.position.set(lx, 0.14, lz);
        leg.castShadow = true;
        seat.add(leg);
      }
      for (let i = 0; i < pillowMaterials.length; i += 1) {
        const pillow = new THREE.Mesh(new RoundedBoxGeometry(0.74, 0.68, 0.3, 4, 0.16), pillowMaterials[i]);
        pillow.position.set((i === 0 ? -1 : 1) * widthValue * 0.24, 1.36, -depthValue * 0.1);
        pillow.rotation.y = (i === 0 ? 1 : -1) * 0.22;
        pillow.rotation.z = (i === 0 ? 1 : -1) * 0.08;
        addSeat(pillow);
      }
      const throwFold = new THREE.Mesh(new RoundedBoxGeometry(1.65, 0.16, 1.0, 4, 0.07), throwMaterial);
      throwFold.position.set(widthValue * 0.18, 0.99, 0.32);
      throwFold.rotation.y = -0.16;
      addSeat(throwFold);
      const throwDrape = new THREE.Mesh(new RoundedBoxGeometry(1.55, 0.92, 0.14, 4, 0.07), throwMaterial);
      throwDrape.position.set(widthValue * 0.18, 1.42, depthValue / 2 - 0.12);
      throwDrape.rotation.x = -0.12;
      addSeat(throwDrape);
      return seat;
    };
    const sofa = makeSeat(4.9, 2.7, sofaMaterial, 2.12, [velvetMaterial, creamFabricMaterial]);
    sofa.position.set(7.0, 0, -15.2);
    sofa.rotation.y = 0;
    group.add(sofa);
    const armchair = makeSeat(2.95, 2.45, armchairMaterial, 1.94, [creamFabricMaterial, velvetMaterial]);
    armchair.position.set(-8.4, 0, -4.8);
    armchair.rotation.y = 0.56;
    group.add(armchair);
    addContactShadow(5.6, 3.3, 7.0, -15.2, 0.5);
    addContactShadow(3.5, 2.8, -8.4, -4.8, 0.48);

    // Side table, warm lamp, books and a mug.
    const tableX = 10.2;
    const tableZ = -12.0;
    addCylinder(0.82, 0.82, 0.11, 28, tableX, 1.18, tableZ, woodMaterial, true, true);
    addCylinder(0.72, 0.76, 0.18, 24, tableX, 1.03, tableZ, woodMaterial, true, true);
    addCylinder(0.11, 0.2, 0.92, 14, tableX, 0.52, tableZ, darkWoodMaterial, true, true);
    addCylinder(0.42, 0.48, 0.11, 20, tableX, 0.07, tableZ, darkWoodMaterial, true, true);
    addCylinder(0.16, 0.22, 0.12, 16, tableX, 1.3, tableZ, brassMaterial, true, true);
    addCylinder(0.055, 0.085, 0.65, 12, tableX, 1.66, tableZ, brassMaterial, true, true);
    addCylinder(0.05, 0.055, 0.22, 12, tableX, 2.08, tableZ, brassMaterial, true, true);
    const lampShadeMaterial = new THREE.MeshStandardMaterial({
      map: knitPbr.map, normalMap: knitPbr.normalMap, roughnessMap: knitPbr.roughnessMap,
      color: 0xf2d8ad, emissive: 0xffb45f, emissiveIntensity: 0.58, roughness: 0.9, side: THREE.DoubleSide,
    });
    addCylinder(0.46, 0.7, 0.58, 28, tableX, 2.52, tableZ, lampShadeMaterial, true, true);
    addMesh(new THREE.SphereGeometry(0.11, 14, 10), new THREE.MeshBasicMaterial({ color: 0xfff0c8, toneMapped: false }), tableX, 2.42, tableZ);
    const lampLight = new THREE.PointLight(0xffc07a, 2.2, 10, 2);
    lampLight.position.set(tableX, 2.62, tableZ);
    group.add(lampLight);
    for (const [index, color] of [[0, 0x8e2f2f], [1, 0x2f4b39], [2, 0xba8d4b]]) {
      const book = addRounded(0.62, 0.09, 0.46, 0.025, tableX + 0.32, 1.31 + index * 0.1, tableZ - 0.34, bookMaterials[color]);
      book.rotation.y = 0.16 + index * 0.2;
    }
    addCylinder(0.13, 0.1, 0.2, 18, tableX - 0.36, 1.35, tableZ + 0.18, ceramicMaterial, true, true);
    const mugHandle = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.025, 8, 16, Math.PI * 1.2), ceramicMaterial);
    mugHandle.position.set(tableX - 0.25, 1.36, tableZ + 0.18);
    mugHandle.rotation.y = Math.PI / 2;
    group.add(mugHandle);
    addContactShadow(2.2, 2.2, tableX, tableZ, 0.48);

    // Bookshelf on the back wall with individual books and small ornaments.
    addBox(4.3, 7.0, 0.14, -14.5, 3.5, -half + 0.6, woodMaterial, true, true);
    addBox(0.13, 7.0, 0.68, -16.6, 3.5, -half + 1.0, woodMaterial, true, true);
    addBox(0.13, 7.0, 0.68, -12.4, 3.5, -half + 1.0, woodMaterial, true, true);
    addBox(4.55, 0.22, 0.78, -14.5, 7.08, -half + 1.0, woodMaterial, true, true);
    for (let shelf = 0; shelf < 5; shelf += 1) {
      addBox(4.0, 0.09, 0.66, -14.5, 0.82 + shelf * 1.22, -half + 1.0, woodMaterial, true, true);
      const bookCount = 7 + (shelf % 2);
      for (let book = 0; book < bookCount; book += 1) {
        const heightValue = 0.45 + Math.random() * 0.34;
        const bookMesh = addBox(0.19, heightValue, 0.24, -16.2 + book * 0.4, 0.86 + shelf * 1.22 + heightValue / 2, -half + 1.16, bookMaterials[(shelf + book) % bookMaterials.length], true, true);
        if (book === 3) bookMesh.rotation.z = 0.14;
      }
    }
    addCylinder(0.18, 0.22, 0.42, 14, -15.5, 7.42, -half + 1.0, ceramicMaterial, true, true);
    const shelfPlant = addMesh(new THREE.SphereGeometry(0.28, 12, 10), garlandMaterial, -15.5, 7.75, -half + 1.0, true, true);
    shelfPlant.scale.set(0.85, 1.0, 0.85);
    addContactShadow(4.8, 1.5, -14.5, -half + 1.0, 0.45);

    // Front door, casing and wreath (visible when orbiting around).
    addBox(3.5, 6.7, 0.22, 0, 3.35, half - 0.36, woodMaterial, true, true);
    for (const [y, h] of [[4.55, 2.05], [2.15, 2.05]]) {
      addBox(2.45, h, 0.08, 0, y, half - 0.48, darkWoodMaterial);
    }
    addBox(4.0, 0.34, 0.28, 0, 6.84, half - 0.32, woodMaterial);
    for (const x of [-1.86, 1.86]) addBox(0.34, 6.95, 0.28, x, 3.48, half - 0.32, woodMaterial);
    const doorKnob = addMesh(new THREE.SphereGeometry(0.12, 14, 10), brassMaterial, 1.15, 3.05, half - 0.58, true, true);
    doorKnob.scale.set(1, 1, 0.7);
    const doorWreath = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.12, 10, 28), garlandMaterial);
    doorWreath.position.set(0, 4.75, half - 0.62);
    group.add(doorWreath);
    const doorBow = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.06, 8, 16, Math.PI * 1.2), redFabricMaterial);
    doorBow.position.set(0, 4.2, half - 0.7);
    doorBow.rotation.z = 0.5;
    group.add(doorBow);

    // Framed winter artwork on the side walls.
    const makeArtTexture = (kind) => makeRoomCanvasTexture(512, 640, (context, widthValue, heightValue) => {
      const sky = context.createLinearGradient(0, 0, 0, heightValue);
      if (kind === 0) {
        sky.addColorStop(0, '#12233d');
        sky.addColorStop(0.55, '#2d4a68');
        sky.addColorStop(1, '#7b8ea3');
      } else {
        sky.addColorStop(0, '#182f49');
        sky.addColorStop(0.6, '#47637d');
        sky.addColorStop(1, '#b4a58c');
      }
      context.fillStyle = sky;
      context.fillRect(0, 0, widthValue, heightValue);
      const moon = context.createRadialGradient(360, 130, 4, 360, 130, 80);
      moon.addColorStop(0, 'rgba(255, 242, 200, 0.85)');
      moon.addColorStop(1, 'rgba(255, 242, 200, 0)');
      context.fillStyle = moon;
      context.fillRect(240, 20, 240, 240);
      context.fillStyle = '#f3e2b5';
      context.beginPath();
      context.arc(360, 130, 27, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = '#d8e4ef';
      context.beginPath();
      context.moveTo(0, heightValue * 0.78);
      context.bezierCurveTo(widthValue * 0.24, heightValue * 0.66, widthValue * 0.45, heightValue * 0.86, widthValue * 0.68, heightValue * 0.76);
      context.bezierCurveTo(widthValue * 0.82, heightValue * 0.7, widthValue * 0.92, heightValue * 0.82, widthValue, heightValue * 0.78);
      context.lineTo(widthValue, heightValue);
      context.lineTo(0, heightValue);
      context.closePath();
      context.fill();
      for (const [x, base, scaleValue] of [[90, 0.56, 1.2], [170, 0.62, 0.85], [390, 0.57, 1.05], [458, 0.65, 0.9]]) {
        context.fillStyle = '#122b25';
        context.beginPath();
        context.moveTo(x, heightValue * base);
        context.lineTo(x - 45 * scaleValue, heightValue * (base + 0.27));
        context.lineTo(x + 45 * scaleValue, heightValue * (base + 0.27));
        context.closePath();
        context.fill();
        context.beginPath();
        context.moveTo(x, heightValue * (base - 0.08));
        context.lineTo(x - 34 * scaleValue, heightValue * (base + 0.15));
        context.lineTo(x + 34 * scaleValue, heightValue * (base + 0.15));
        context.closePath();
        context.fill();
      }
      if (kind === 1) {
        context.fillStyle = '#49352a';
        context.fillRect(300, 360, 80, 62);
        context.fillStyle = '#ffd28d';
        context.fillRect(316, 382, 18, 20);
        context.fillRect(344, 382, 18, 20);
        context.fillStyle = '#e7edf5';
        context.beginPath();
        context.moveTo(284, 360);
        context.lineTo(340, 318);
        context.lineTo(396, 360);
        context.closePath();
        context.fill();
      }
    });
    const addArtwork = (x, y, z, widthValue, heightValue, rotationY, texture) => {
      const artwork = new THREE.Group();
      const artMaterial = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.92, metalness: 0.0 });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(widthValue - 0.18, heightValue - 0.18), artMaterial);
      plane.position.z = 0.08;
      artwork.add(plane);
      const frameDepth = 0.14;
      const top = new THREE.Mesh(new THREE.BoxGeometry(widthValue, 0.12, frameDepth), goldMaterial);
      top.position.set(0, heightValue / 2, 0.02);
      artwork.add(top);
      const bottom = top.clone();
      bottom.position.y = -heightValue / 2;
      artwork.add(bottom);
      for (const side of [-1, 1]) {
        const sideFrame = new THREE.Mesh(new THREE.BoxGeometry(0.12, heightValue, frameDepth), goldMaterial);
        sideFrame.position.set(side * (widthValue / 2 - 0.06), 0, 0.02);
        artwork.add(sideFrame);
      }
      artwork.position.set(x, y, z);
      artwork.rotation.y = rotationY;
      artwork.traverse((object) => {
        if (object.isMesh) object.castShadow = true;
      });
      group.add(artwork);
    };
    addArtwork(-half + 0.45, 6.85, -2.7, 2.0, 2.5, Math.PI / 2, makeArtTexture(0));
    addArtwork(half - 0.45, 6.85, -1.5, 2.3, 1.85, -Math.PI / 2, makeArtTexture(1));
    addArtwork(-14.5, 9.15, -half + 0.45, 2.2, 1.8, 0, makeArtTexture(1));

    // Ceiling fixture and room lighting.
    ceilingGroup.add(addCylinder(0.045, 0.045, 0.7, 8, 0, height - 0.7, 2, brassMaterial));
    ceilingGroup.add(addCylinder(0.55, 0.78, 0.34, 24, 0, height - 1.18, 2, creamFabricMaterial, true, true));
    const ceilingBulb = addMesh(new THREE.SphereGeometry(0.13, 14, 10), new THREE.MeshBasicMaterial({ color: 0xfff0c8, toneMapped: false }), 0, height - 1.44, 2);
    ceilingBulb.castShadow = false;
    ceilingGroup.add(ceilingBulb);
    const ceilingLight = new THREE.PointLight(0xffd9b4, 1.65, 26, 2);
    ceilingLight.position.set(0, height - 1.55, 2);
    group.add(ceilingLight);

    const windowGlow = new THREE.PointLight(0xa9c8ff, 1.25, 11, 2);
    windowGlow.position.set(7, 5.6, -half + 1.1);
    group.add(windowGlow);

    // A gentle, detailed Santa standing beside the tree.
    const santaGroup = new THREE.Group();
    const santaCoatMaterial = new THREE.MeshStandardMaterial({
      map: velvetPbr.map, normalMap: velvetPbr.normalMap, roughnessMap: velvetPbr.roughnessMap,
      color: 0xc52930, roughness: 0.86, metalness: 0.0, normalScale: new THREE.Vector2(0.4, 0.4), envMapIntensity: 0.12,
    });
    const santaFurMaterial = new THREE.MeshStandardMaterial({
      map: knitPbr.map, normalMap: knitPbr.normalMap, roughnessMap: knitPbr.roughnessMap,
      color: 0xf4ecdf, roughness: 0.97, metalness: 0.0, normalScale: new THREE.Vector2(0.5, 0.5), envMapIntensity: 0.08,
    });
    const santaBeardMaterial = new THREE.MeshStandardMaterial({
      color: 0xf7f1e6, roughness: 0.9, metalness: 0.0, normalMap: knitPbr.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28), envMapIntensity: 0.08,
    });
    const santaSkinMaterial = new THREE.MeshStandardMaterial({ color: 0xedb792, roughness: 0.56, metalness: 0.0, envMapIntensity: 0.24 });
    const santaNoseMaterial = new THREE.MeshStandardMaterial({ color: 0xdd8b70, roughness: 0.46, metalness: 0.0, envMapIntensity: 0.3 });
    const santaBlushMaterial = new THREE.MeshStandardMaterial({
      color: 0xeb8d7b, roughness: 0.72, metalness: 0.0, transparent: true, opacity: 0.52, depthWrite: false,
    });
    const santaEyeWhiteMaterial = new THREE.MeshStandardMaterial({ color: 0xfaf6ee, roughness: 0.32, metalness: 0.0 });
    const santaPupilMaterial = new THREE.MeshStandardMaterial({ color: 0x2a1a12, roughness: 0.18, metalness: 0.0 });
    const santaDarkMaterial = new THREE.MeshStandardMaterial({ color: 0x171210, roughness: 0.48, metalness: 0.06, envMapIntensity: 0.3 });
    const santaGoldMaterial = new THREE.MeshStandardMaterial({ color: 0xc99b52, roughness: 0.3, metalness: 0.82, envMapIntensity: 0.9 });
    const santaGiftMaterial = new THREE.MeshStandardMaterial({ color: 0x2f5a44, roughness: 0.82, metalness: 0.0, envMapIntensity: 0.12 });
    const santaGiftRibbonMaterial = new THREE.MeshStandardMaterial({ color: 0xd3aa64, roughness: 0.35, metalness: 0.55, envMapIntensity: 0.7 });
    const santaSackMaterial = new THREE.MeshStandardMaterial({
      map: herringbonePbr.map, normalMap: herringbonePbr.normalMap, roughnessMap: herringbonePbr.roughnessMap,
      color: 0x8a3b2e, roughness: 0.96, metalness: 0.0, normalScale: new THREE.Vector2(0.5, 0.5), envMapIntensity: 0.08,
    });
    const santaBootMaterial = new THREE.MeshStandardMaterial({ color: 0x171210, roughness: 0.44, metalness: 0.08, envMapIntensity: 0.35 });
    const santaSkinShadowMaterial = new THREE.MeshStandardMaterial({ color: 0xc98f6c, roughness: 0.68, metalness: 0.0, envMapIntensity: 0.1 });
    const santaIrisMaterial = new THREE.MeshStandardMaterial({ color: 0x5b3b24, roughness: 0.24, metalness: 0.0 });
    const santaLipMaterial = new THREE.MeshStandardMaterial({ color: 0xc97a6a, roughness: 0.5, metalness: 0.0 });

    const santaMesh = (geometry, material, x = 0, y = 0, z = 0, parent = santaGroup) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const santaSphere = (radius, material, x, y, z, sx = 1, sy = 1, sz = 1, parent = santaGroup) => {
      const mesh = santaMesh(new THREE.SphereGeometry(radius, 24, 18), material, x, y, z, parent);
      mesh.scale.set(sx, sy, sz);
      return mesh;
    };

    // Boots and short legs.
    for (const side of [-1, 1]) {
      const leg = santaMesh(new THREE.CapsuleGeometry(0.16, 0.34, 8, 14), santaCoatMaterial, side * 0.27, 0.58, 0);
      leg.scale.set(1, 1, 0.9);
      const boot = santaMesh(new RoundedBoxGeometry(0.34, 0.28, 0.56, 4, 0.12), santaBootMaterial, side * 0.27, 0.16, 0.08);
      boot.rotation.y = side * 0.04;
      santaMesh(new RoundedBoxGeometry(0.37, 0.055, 0.6, 3, 0.028), santaDarkMaterial, side * 0.27, 0.03, 0.1);
      santaMesh(new THREE.TorusGeometry(0.18, 0.055, 10, 24), santaFurMaterial, side * 0.27, 0.35, 0.02).rotation.x = Math.PI / 2;
    }

    // Stout coat.
    const coatPoints = [
      new THREE.Vector2(0.0, 0.42), new THREE.Vector2(0.56, 0.42), new THREE.Vector2(0.69, 0.6),
      new THREE.Vector2(0.76, 0.9), new THREE.Vector2(0.74, 1.16), new THREE.Vector2(0.68, 1.42),
      new THREE.Vector2(0.58, 1.64), new THREE.Vector2(0.44, 1.8), new THREE.Vector2(0.0, 1.84),
    ];
    const coat = santaMesh(new THREE.LatheGeometry(coatPoints, 44), santaCoatMaterial, 0, 0, 0);
    coat.scale.z = 0.9;
    santaMesh(new THREE.TorusGeometry(0.63, 0.09, 12, 36), santaFurMaterial, 0, 0.5, 0).scale.z = 0.9;
    santaMesh(new THREE.TorusGeometry(0.39, 0.1, 12, 32), santaFurMaterial, 0, 1.84, 0).scale.z = 0.9;
    const placket = santaMesh(new RoundedBoxGeometry(0.15, 0.7, 0.07, 4, 0.03), santaFurMaterial, 0, 0.95, 0.665);
    placket.scale.z = 0.9;
    for (const y of [1.16, 1.38, 1.59]) {
      santaSphere(0.045, santaGoldMaterial, 0, y, 0.7, 1, 1, 0.55);
    }
    const belt = santaMesh(new THREE.CylinderGeometry(0.77, 0.79, 0.15, 40, 1, true), santaDarkMaterial, 0, 1.0, 0);
    belt.scale.z = 0.9;
    santaMesh(new RoundedBoxGeometry(0.27, 0.23, 0.09, 4, 0.04), santaGoldMaterial, 0, 1.0, 0.71);
    santaMesh(new RoundedBoxGeometry(0.17, 0.13, 0.1, 3, 0.03), santaDarkMaterial, 0, 1.0, 0.735);

    // Head, face and kind expression.
    santaMesh(new THREE.CylinderGeometry(0.2, 0.24, 0.24, 22), santaSkinMaterial, 0, 1.94, 0);
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 2.16, 0);
    headGroup.scale.setScalar(0.9);
    santaGroup.add(headGroup);
    const head = santaMesh(new THREE.SphereGeometry(0.4, 36, 28), santaSkinMaterial, 0, 0, 0, headGroup);
    head.scale.set(1, 0.96, 0.9);
    for (const side of [-1, 1]) {
      santaSphere(0.1, santaSkinMaterial, side * 0.37, 0.02, 0.02, 0.6, 1, 0.8, headGroup);
      santaSphere(0.13, santaBeardMaterial, side * 0.35, 0.02, 0.06, 1, 1.1, 0.9, headGroup);
    }
    // Eyes with irises, catchlights, round brass spectacles and bushy brows.
    const eyeGroups = [];
    for (const side of [-1, 1]) {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(side * 0.14, 0.075, 0.33);
      headGroup.add(eyeGroup);
      santaSphere(0.072, santaEyeWhiteMaterial, 0, 0, 0, 1, 1, 0.7, eyeGroup);
      santaSphere(0.05, santaIrisMaterial, 0, -0.002, 0.036, 1, 1, 0.55, eyeGroup);
      santaSphere(0.034, santaPupilMaterial, 0, -0.002, 0.058, 1, 1, 0.55, eyeGroup);
      santaSphere(0.014, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 0.014, 0.018, 0.08, 1, 1, 0.6, eyeGroup);
      const upperLid = santaSphere(0.077, santaSkinMaterial, 0, 0.039, 0, 1.03, 0.52, 0.8, eyeGroup);
      upperLid.castShadow = false;
      eyeGroups.push(eyeGroup);
      const brow = santaMesh(new THREE.CapsuleGeometry(0.035, 0.13, 8, 12), santaBeardMaterial, side * 0.14, 0.205, 0.36, headGroup);
      brow.rotation.z = side * 0.16;
      brow.rotation.x = -0.1;
      const ring = santaMesh(new THREE.TorusGeometry(0.105, 0.013, 10, 28), santaGoldMaterial, side * 0.14, 0.075, 0.405, headGroup);
      ring.castShadow = false;
      santaMesh(new THREE.CylinderGeometry(0.008, 0.008, 0.085, 6), santaGoldMaterial, side * 0.245, 0.075, 0.39, headGroup).rotation.z = Math.PI / 2;
      santaMesh(new THREE.CylinderGeometry(0.008, 0.008, 0.26, 6), santaGoldMaterial, side * 0.32, 0.075, 0.25, headGroup).rotation.x = Math.PI / 2;
      santaSphere(0.11, santaBlushMaterial, side * 0.22, -0.075, 0.31, 1, 0.72, 0.32, headGroup).castShadow = false;
    }
    santaMesh(new THREE.CylinderGeometry(0.008, 0.008, 0.1, 6), santaGoldMaterial, 0, 0.075, 0.405, headGroup).rotation.z = Math.PI / 2;
    santaSphere(0.1, santaNoseMaterial, 0, -0.02, 0.43, 1, 1.05, 1.08, headGroup);
    for (const side of [-1, 1]) {
      santaSphere(0.022, santaDarkMaterial, side * 0.036, -0.068, 0.485, 1.1, 0.75, 0.55, headGroup).castShadow = false;
      const smileLine = santaMesh(new THREE.CapsuleGeometry(0.008, 0.11, 6, 8), santaSkinShadowMaterial, side * 0.17, -0.1, 0.36, headGroup);
      smileLine.rotation.z = side * 0.4;
      smileLine.rotation.x = -0.16;
      smileLine.castShadow = false;
      for (const angle of [-0.38, 0, 0.38]) {
        const crow = santaMesh(new THREE.CapsuleGeometry(0.006, 0.085, 6, 8), santaSkinShadowMaterial, side * 0.255, 0.075 + Math.sin(angle) * 0.04, 0.32, headGroup);
        crow.rotation.z = side * (Math.PI / 2 + angle);
        crow.castShadow = false;
      }
    }
    for (const y of [0.24, 0.29]) {
      const foreheadLine = santaMesh(new THREE.CapsuleGeometry(0.006, 0.16, 6, 8), santaSkinShadowMaterial, 0, y, 0.315, headGroup);
      foreheadLine.rotation.z = Math.PI / 2;
      foreheadLine.castShadow = false;
    }
    // Smile and lower lip under the moustache.
    const smile = santaMesh(new THREE.TorusGeometry(0.085, 0.012, 8, 18, Math.PI), santaDarkMaterial, 0, -0.2, 0.405, headGroup);
    smile.rotation.z = Math.PI;
    smile.castShadow = false;
    santaSphere(0.055, santaLipMaterial, 0, -0.205, 0.412, 1.25, 0.42, 0.35, headGroup).castShadow = false;
    // Moustache.
    for (const side of [-1, 1]) {
      const moustache = santaMesh(new THREE.CapsuleGeometry(0.062, 0.2, 8, 14), santaBeardMaterial, side * 0.12, -0.13, 0.39, headGroup);
      moustache.rotation.z = side * 0.58;
      moustache.rotation.x = -0.1;
      santaSphere(0.065, santaBeardMaterial, side * 0.24, -0.105, 0.38, 1.15, 0.8, 0.8, headGroup);
    }
    // Full layered beard.
    santaSphere(0.42, santaBeardMaterial, 0, -0.42, 0.02, 1.08, 1.35, 0.78, headGroup);
    const beardLocks = [
      [0, -0.86, 0.29, 0, 0.11, 0.42], [-0.22, -0.78, 0.26, 0.24, 0.1, 0.36],
      [0.22, -0.78, 0.26, -0.24, 0.1, 0.36], [-0.38, -0.62, 0.14, 0.42, 0.09, 0.32],
      [0.38, -0.62, 0.14, -0.42, 0.09, 0.32], [-0.13, -0.92, 0.2, 0.12, 0.085, 0.34],
      [0.13, -0.92, 0.2, -0.12, 0.085, 0.34], [-0.32, -0.88, 0.17, 0.28, 0.07, 0.28],
      [0.32, -0.88, 0.17, -0.28, 0.07, 0.28], [-0.06, -1.0, 0.23, 0.06, 0.065, 0.27],
      [0.06, -1.0, 0.23, -0.06, 0.065, 0.27], [-0.47, -0.52, 0.08, 0.52, 0.07, 0.26],
      [0.47, -0.52, 0.08, -0.52, 0.07, 0.26],
    ];
    for (const [x, y, z, rz, radius, length] of beardLocks) {
      const lock = santaMesh(new THREE.CapsuleGeometry(radius, length, 8, 14), santaBeardMaterial, x, y, z, headGroup);
      lock.rotation.z = rz;
    }
    // Hat with a soft fur brim and a floppy pom-pom tip.
    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 0.32, 0);
    hatGroup.rotation.z = -0.07;
    headGroup.add(hatGroup);
    santaMesh(new THREE.TorusGeometry(0.37, 0.09, 12, 36), santaFurMaterial, 0, 0.02, 0, hatGroup).scale.z = 0.92;
    const hatCone = santaMesh(new THREE.ConeGeometry(0.37, 0.78, 36), santaCoatMaterial, 0, 0.43, 0, hatGroup);
    hatCone.rotation.z = 0.03;
    const hatTip = santaMesh(new THREE.CapsuleGeometry(0.075, 0.28, 8, 14), santaCoatMaterial, 0.18, 0.83, 0, hatGroup);
    hatTip.rotation.z = -0.95;
    santaSphere(0.125, santaFurMaterial, 0.36, 0.94, 0, 1, 1, 1, hatGroup);

    // Arms: one raised in a gentle wave, one holding a small present.
    const buildArm = (side, rotationZ, holdingGift) => {
      const arm = new THREE.Group();
      arm.position.set(side * 0.62, 1.62, 0);
      arm.rotation.z = rotationZ;
      santaGroup.add(arm);
      santaMesh(new THREE.CapsuleGeometry(0.19, 0.32, 8, 16), santaCoatMaterial, 0, -0.2, 0, arm);
      santaMesh(new THREE.CapsuleGeometry(0.17, 0.28, 8, 16), santaCoatMaterial, 0, -0.53, 0, arm);
      const cuff = santaMesh(new THREE.TorusGeometry(0.175, 0.055, 10, 24), santaFurMaterial, 0, -0.7, 0, arm);
      cuff.rotation.x = Math.PI / 2;
      const hand = new THREE.Group();
      hand.position.set(0, -0.86, 0);
      arm.add(hand);
      santaMesh(new RoundedBoxGeometry(0.21, 0.19, 0.13, 4, 0.06), santaCoatMaterial, 0, 0, 0, hand);
      for (let i = 0; i < 4; i += 1) {
        const finger = santaMesh(new THREE.CapsuleGeometry(0.03, 0.1, 6, 10), santaCoatMaterial, -0.075 + i * 0.05, -0.13, 0.02, hand);
        if (holdingGift) {
          finger.rotation.x = 1.15;
          finger.position.set(-0.075 + i * 0.05, -0.09, 0.1);
        } else {
          finger.rotation.x = -0.08;
          finger.rotation.z = (i - 1.5) * 0.06;
        }
      }
      const thumb = santaMesh(new THREE.CapsuleGeometry(0.035, 0.1, 6, 10), santaCoatMaterial, side * 0.115, -0.02, 0.05, hand);
      thumb.rotation.z = side * 0.7;
      thumb.rotation.x = holdingGift ? 0.9 : 0.15;
      if (holdingGift) {
        const gift = new THREE.Group();
        gift.position.set(0, -1.02, 0.12);
        arm.add(gift);
        santaMesh(new RoundedBoxGeometry(0.33, 0.26, 0.27, 4, 0.055), santaGiftMaterial, 0, 0, 0, gift);
        santaMesh(new THREE.BoxGeometry(0.345, 0.055, 0.28), santaGiftRibbonMaterial, 0, 0, 0, gift);
        santaMesh(new THREE.BoxGeometry(0.055, 0.27, 0.28), santaGiftRibbonMaterial, 0, 0, 0, gift);
        const bowA = santaMesh(new THREE.TorusGeometry(0.075, 0.025, 8, 16), santaGiftRibbonMaterial, -0.06, 0.15, 0, gift);
        bowA.rotation.z = 0.5;
        const bowB = santaMesh(new THREE.TorusGeometry(0.075, 0.025, 8, 16), santaGiftRibbonMaterial, 0.06, 0.15, 0, gift);
        bowB.rotation.z = -0.5;
      }
      return arm;
    };
    const waveArm = buildArm(-1, -2.45, false);
    const giftArm = buildArm(1, 0.35, true);

    // Sack with gifts and a striped candy cane.
    const sackGroup = new THREE.Group();
    sackGroup.position.set(-0.98, 0, -0.42);
    santaGroup.add(sackGroup);
    const sackPoints = [
      new THREE.Vector2(0, 0), new THREE.Vector2(0.42, 0), new THREE.Vector2(0.53, 0.18),
      new THREE.Vector2(0.5, 0.42), new THREE.Vector2(0.4, 0.68), new THREE.Vector2(0.28, 0.88),
      new THREE.Vector2(0.16, 1.0), new THREE.Vector2(0, 1.02),
    ];
    const sack = santaMesh(new THREE.LatheGeometry(sackPoints, 32), santaSackMaterial, 0, 0, 0, sackGroup);
    sack.scale.z = 0.92;
    santaMesh(new THREE.TorusGeometry(0.17, 0.035, 8, 20), santaGiftRibbonMaterial, 0, 1.0, 0, sackGroup).rotation.x = Math.PI / 2;
    santaMesh(new RoundedBoxGeometry(0.26, 0.22, 0.24, 4, 0.05), santaGiftMaterial, 0.04, 1.1, 0.02, sackGroup).rotation.y = 0.35;
    santaMesh(new RoundedBoxGeometry(0.22, 0.2, 0.2, 4, 0.045), santaGiftMaterial, -0.22, 1.06, 0.08, sackGroup).rotation.y = -0.4;
    santaMesh(new THREE.BoxGeometry(0.27, 0.045, 0.25), santaGiftRibbonMaterial, 0.04, 1.1, 0.02, sackGroup).rotation.y = 0.35;
    santaMesh(new THREE.BoxGeometry(0.23, 0.04, 0.21), santaGiftRibbonMaterial, -0.22, 1.06, 0.08, sackGroup).rotation.y = -0.4;

    const candyTexture = makeRoomCanvasTexture(64, 256, (context, widthValue, heightValue) => {
      context.fillStyle = '#f5eee1';
      context.fillRect(0, 0, widthValue, heightValue);
      context.strokeStyle = '#b52b30';
      context.lineWidth = 24;
      for (let y = -80; y < heightValue + 80; y += 64) {
        context.beginPath();
        context.moveTo(-20, y);
        context.lineTo(widthValue + 20, y + 70);
        context.stroke();
      }
    });
    candyTexture.wrapS = THREE.RepeatWrapping;
    candyTexture.wrapT = THREE.RepeatWrapping;
    candyTexture.repeat.set(1, 3);
    const candyCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.55, 0), new THREE.Vector3(0, 0.82, 0),
      new THREE.Vector3(0.12, 1.0, 0), new THREE.Vector3(0.32, 1.0, 0), new THREE.Vector3(0.42, 0.86, 0),
    ]);
    const candy = santaMesh(new THREE.TubeGeometry(candyCurve, 32, 0.042, 8, false), new THREE.MeshStandardMaterial({
      map: candyTexture, roughness: 0.36, metalness: 0.0, envMapIntensity: 0.35,
    }), 0.24, 0.86, 0.02, sackGroup);
    candy.rotation.z = -0.18;
    candy.scale.setScalar(0.86);

    santaGroup.position.set(-3.0, 0, -3.1);
    santaGroup.rotation.y = 0.14;
    santaGroup.scale.setScalar(0.86);
    santaGroup.visible = false;
    group.add(santaGroup);
    const santaShadow = addContactShadow(2.5, 1.8, -3.0, -3.1, 0.55);
    const sackShadow = addContactShadow(1.6, 1.5, -3.85, -3.45, 0.42);

    const santaHit = new THREE.Mesh(new THREE.SphereGeometry(1.35, 16, 12), interactiveHitMaterial);
    santaHit.position.set(-3.0, 1.45, -3.1);
    santaHit.castShadow = false;
    santaHit.receiveShadow = false;
    santaHit.userData.isSanta = true;
    santaHit.userData.santaZone = 'room';
    group.add(santaHit);

    const santa = {
      group: santaGroup,
      dollGroup: santaGroup,
      head: headGroup,
      eyes: eyeGroups,
      waveArm,
      waveBase: -2.45,
      waveBoost: 0,
      waveSmooth: 0,
      kind: 'doll',
      hit: santaHit,
      sack: sackGroup,
      shadow: santaShadow,
      sackShadow,
    };

    // A soft front fill so Santa's face and beard read clearly in the room.
    const santaFill = new THREE.PointLight(0xffe9d2, 4.2, 7.0, 2);
    santaFill.position.set(-3.0, 3.2, -1.2);
    group.add(santaFill);
    santa.fill = santaFill;
    const santaSpot = new THREE.SpotLight(0xffead2, 34, 12, 0.36, 0.85, 2);
    santaSpot.position.set(-2.0, 4.3, 1.2);
    santaSpot.target.position.set(-3.0, 1.9, -3.0);
    group.add(santaSpot);
    group.add(santaSpot.target);
    santa.spot = santaSpot;


    return { group, ceilingGroup, ceilingHidden: false, windowSnow, windowSnowPositions, windowSnowSpeeds, windowSnowCount, fireFlames, fireLight, lampLight, santa };
  }
  const room = createRoom();
  room.group.visible = false;
  scene.add(room.group);

  // Load the realistic CC0 Santa only after the page is ready. The procedural
  // fallback stays available until (or unless) the GLB arrives. A second,
  // independently posed instance is added to the outdoor snow scene.
  const SANTA_MODEL_VERSION = '20261220d';
  let santaModelRequested = false;
  let outdoorSanta = null;
  function loadSantaModel() {
    if (santaModelRequested || !room.santa) return;
    santaModelRequested = true;
    const loader = new GLTFLoader();
    loader.load(`/merry-christmas/models/santa.glb?v=${SANTA_MODEL_VERSION}`, (gltf) => {
      const santa = room.santa;
      const model = gltf.scene;
      const prepareMaterials = (root) => {
        root.traverse((object) => {
          if (object.isMesh) {
            object.castShadow = true;
            object.receiveShadow = true;
            object.frustumCulled = false;
            if (object.material) {
              object.material.envMapIntensity = 0.35;
              object.material.needsUpdate = true;
            }
          }
        });
      };
      prepareMaterials(model);
      const outdoorModel = cloneSkeleton(model);
      prepareMaterials(outdoorModel);

      const poseModel = (root) => {
        const rest = {};
        const bones = {};
        root.traverse((object) => {
          if (object.isBone) {
            bones[object.name] = object;
            rest[object.name] = object.quaternion.clone();
          }
        });
        const base = {};
        const walk = gltf.animations.find((clip) => clip.name === 'walk') || gltf.animations[0];
        if (walk) {
          const mixer = new THREE.AnimationMixer(root);
          const action = mixer.clipAction(walk);
          action.play();
          mixer.setTime(0);
          for (const name of ['LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase']) {
            if (bones[name] && rest[name]) bones[name].quaternion.copy(rest[name]);
          }
          root.updateMatrixWorld(true);
          for (const name of Object.keys(bones)) base[name] = bones[name].quaternion.clone();
          mixer.stopAllAction();
          mixer.uncacheRoot(root);
        } else {
          for (const name of Object.keys(bones)) base[name] = bones[name].quaternion.clone();
        }
        return { root, bones, base };
      };

      // Room Santa.
      const anchor = new THREE.Group();
      anchor.position.set(-3.0, 0, -3.1);
      anchor.rotation.y = 0.14;
      room.group.add(anchor);
      model.scale.setScalar(3.2);
      anchor.add(model);
      const roomPose = poseModel(model);
      santa.kind = 'model';
      santa.dollGroup.visible = false;
      santa.group = anchor;
      santa.model = { anchor, ...roomPose };
      santa.waveSmooth = 0;
      santa.hit.position.set(-3.0, 2.9, -3.1);
      santa.hit.scale.setScalar(2.3);
      if (santa.shadow) {
        santa.shadow.scale.set(1.75, 1.55, 1);
        santa.shadow.position.set(-3.0, 0.047, -3.1);
      }
      if (santa.sack) {
        room.group.updateMatrixWorld(true);
        room.group.attach(santa.sack);
        santa.sack.position.set(-4.45, 0, -3.2);
        santa.sack.scale.multiplyScalar(2.0);
      }
      if (santa.sackShadow) {
        santa.sackShadow.scale.set(2.0, 1.9, 1);
        santa.sackShadow.position.set(-4.45, 0.047, -3.2);
      }
      if (santa.fill) santa.fill.position.set(-3.0, 5.4, -0.7);
      if (santa.spot) {
        santa.spot.position.set(-2.0, 8.0, 2.0);
        santa.spot.target.position.set(-3.0, 4.0, -3.0);
        santa.spot.target.updateMatrixWorld();
      }

      // Outdoor snow Santa.
      const outdoorAnchor = new THREE.Group();
      outdoorAnchor.position.set(-2.6, 0, -1.8);
      outdoorAnchor.rotation.y = 0.12;
      outdoorGroup.add(outdoorAnchor);
      outdoorModel.scale.setScalar(3.2);
      outdoorAnchor.add(outdoorModel);
      const outdoorPose = poseModel(outdoorModel);
      const outdoorHit = new THREE.Mesh(new THREE.SphereGeometry(1.35, 16, 12), interactiveHitMaterial);
      outdoorHit.position.set(-2.6, 2.9, -1.8);
      outdoorHit.scale.setScalar(2.3);
      outdoorHit.castShadow = false;
      outdoorHit.receiveShadow = false;
      outdoorHit.userData.isSanta = true;
      outdoorHit.userData.santaZone = 'outdoor';
      outdoorGroup.add(outdoorHit);
      const outdoorFill = new THREE.PointLight(0xffe9d2, 2.8, 8.5, 2);
      outdoorFill.position.set(-2.6, 5.2, 0.6);
      outdoorGroup.add(outdoorFill);
      outdoorSanta = {
        kind: 'model',
        group: outdoorAnchor,
        model: { anchor: outdoorAnchor, ...outdoorPose },
        hit: outdoorHit,
        waveBoost: 0,
        waveSmooth: 0,
        fill: outdoorFill,
        fillBase: 2.8,
      };
      if (Array.isArray(interactiveTargets)) interactiveTargets.push(outdoorHit);
      if (roomEnabled && window.__xmasToast) {
        window.__xmasToast('Santa 到了，点一下他试试 ✨');
      }
    }, undefined, (error) => {
      console.warn('[merry-christmas] Santa model unavailable; showing the fallback figure.', error);
      if (room.santa && room.santa.dollGroup) {
        room.santa.modelFailed = true;
        room.santa.dollGroup.visible = true;
        if (roomEnabled && window.__xmasToast) {
          window.__xmasToast('备用圣诞老人已就位');
        }
      }
    });
  }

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
  const roomButton = document.getElementById('toggle-room');
  let roomEnabled = false;
  let savedOutdoorView = null;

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
  function setRoomMode(enabled) {
    roomEnabled = enabled;
    room.group.visible = enabled;
    outdoorGroup.visible = !enabled;
    if (!enabled) {
      room.ceilingHidden = false;
      room.ceilingGroup.visible = true;
    }
    room.windowSnow.visible = enabled && snowVisible;
    room.fireLight.intensity = enabled ? 2.8 : 0;
    room.lampLight.intensity = enabled ? 2.3 : 0;
    scene.fog.density = enabled ? 0.0045 : 0.013;
    controls.maxDistance = enabled ? 17.2 : 29;
    keyLight.shadow.camera.left = enabled ? -20 : -9;
    keyLight.shadow.camera.right = enabled ? 20 : 9;
    keyLight.shadow.camera.top = enabled ? 18 : 9;
    keyLight.shadow.camera.bottom = enabled ? -12 : -6;
    keyLight.shadow.camera.updateProjectionMatrix();
    const narrowRoom = enabled && window.innerWidth <= MOBILE_BREAKPOINT
      && window.innerWidth / window.innerHeight < 0.8;
    const nextFov = narrowRoom ? 56 : 36;
    if (camera.fov !== nextFov) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
      updateSnowScale();
    }

    // Light the room warmly without touching the page's UI palette.
    hemisphere.color.setHex(enabled ? 0xffead8 : 0x9cb8e8);
    hemisphere.groundColor.setHex(enabled ? 0x3a2c20 : 0x080d16);
    hemisphere.intensity = enabled ? 0.82 : 0.6;
    keyLight.color.setHex(enabled ? 0xfff4e6 : 0xfff0dc);
    keyLight.intensity = enabled ? 2.7 : 3.4;
    rimLight.color.setHex(enabled ? 0xffcda8 : 0x6c91ff);
    rimLight.intensity = enabled ? 0.7 : 2.0;
    fillLight.color.setHex(enabled ? 0xffe2ca : 0xc7dcff);
    fillLight.intensity = enabled ? 0.72 : 1.05;
    treeGlow.color.setHex(0xffb768);
    treeGlow.intensity = enabled ? 5.9 : 5.5;
    starLight.color.setHex(0xffc980);

    if (enabled) {
      savedOutdoorView = {
        position: camera.position.clone(),
        target: controls.target.clone(),
      };
      introActive = false;
      if (window.innerWidth <= MOBILE_BREAKPOINT) {
        controls.target.y = 4.5;
      }
      const offset = camera.position.clone().sub(controls.target);
      if (offset.length() > 17.2) {
        offset.setLength(17.2);
        camera.position.copy(controls.target).add(offset);
      }
      controls.update();
    } else if (savedOutdoorView) {
      camera.position.copy(savedOutdoorView.position);
      controls.target.copy(savedOutdoorView.target);
      controls.update();
      savedOutdoorView = null;
    }

    document.body.classList.toggle('room', enabled);
    if (enabled && window.__xmasToast) {
      window.__xmasToast(
        room.santa.kind === 'model'
          ? '点一下 Santa，会有祝福出现 ✨'
          : (room.santa.modelFailed ? '备用圣诞老人已就位，点一下试试 ✨' : 'Santa 正在赶来…')
      );
    }
    if (roomButton) {
      roomButton.classList.toggle('is-active', enabled);
      roomButton.setAttribute('aria-pressed', String(enabled));
      roomButton.setAttribute('title', enabled ? '暖光房间（点击回到雪夜）' : '暖光房间');
      roomButton.setAttribute('aria-label', enabled ? '回到雪夜环境' : '切换暖光房间环境');
    }
  }

  if (roomButton) {
    roomButton.addEventListener('click', () => {
      setRoomMode(!roomEnabled);
    });
  }
  setRoomMode(false);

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
    if (roomEnabled) {
      if (window.innerWidth <= MOBILE_BREAKPOINT) controls.target.y = 4.5;
      const offset = camera.position.clone().sub(controls.target);
      if (offset.length() > 17.2) {
        offset.setLength(17.2);
        camera.position.copy(controls.target).add(offset);
      }
      controls.update();
    }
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
      if (room.windowSnow) room.windowSnow.visible = roomEnabled && snowVisible;
      setSnowButtonState();
    });
  }
  if (resetButton) resetButton.addEventListener('click', resetView);
  canvas.addEventListener('dblclick', resetView);

  /* -------------------------------- Music --------------------------------- */

  const bgm = document.getElementById('bgm');
  const musicButton = document.getElementById('toggle-music');
  const MUSIC_VOLUME = 0.34;
  let musicEnabled = true;
  let musicStarted = false;
  let musicFadeTimer = 0;

  function setMusicButtonState() {
    if (!musicButton) return;
    musicButton.setAttribute('aria-pressed', String(musicEnabled));
    musicButton.classList.toggle('is-active', musicEnabled);
    musicButton.setAttribute('aria-label', musicEnabled ? '关闭圣诞背景音乐' : '开启圣诞背景音乐');
    musicButton.setAttribute('title', musicEnabled ? '背景音乐（开）' : '背景音乐（关）');
  }

  function fadeMusicTo(target, duration, done) {
    if (!bgm) return;
    if (musicFadeTimer) {
      window.clearInterval(musicFadeTimer);
      musicFadeTimer = 0;
    }
    const from = bgm.volume;
    const start = performance.now();
    if (duration <= 0) {
      bgm.volume = target;
      if (done) done();
      return;
    }
    musicFadeTimer = window.setInterval(() => {
      const t = Math.min(1, (performance.now() - start) / duration);
      bgm.volume = Math.max(0, Math.min(1, from + (target - from) * t));
      if (t >= 1) {
        window.clearInterval(musicFadeTimer);
        musicFadeTimer = 0;
        if (done) done();
      }
    }, 40);
  }

  function startMusic() {
    if (!bgm || !musicEnabled) return;
    if (musicFadeTimer) {
      window.clearInterval(musicFadeTimer);
      musicFadeTimer = 0;
    }
    musicStarted = true;
    if (!bgm.paused && !bgm.ended) {
      fadeMusicTo(MUSIC_VOLUME, 900);
      return;
    }
    bgm.volume = 0;
    let playPromise;
    try {
      playPromise = bgm.play();
    } catch (error) {
      musicStarted = false;
      return;
    }
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise.then(() => {
        if (musicEnabled && musicStarted) fadeMusicTo(MUSIC_VOLUME, 1800);
      }).catch(() => {
        musicStarted = false;
      });
    } else {
      fadeMusicTo(MUSIC_VOLUME, 1800);
    }
  }

  function stopMusic() {
    if (!bgm) return;
    fadeMusicTo(0, 550, () => {
      if (bgm) bgm.pause();
      musicStarted = false;
    });
  }

  function handleMusicToggle() {
    if (!bgm) return;
    if (!musicEnabled) {
      musicEnabled = true;
      setMusicButtonState();
      startMusic();
      return;
    }
    if (!musicStarted) {
      startMusic();
      return;
    }
    musicEnabled = false;
    setMusicButtonState();
    stopMusic();
  }

  if (musicButton) {
    setMusicButtonState();
    musicButton.addEventListener('click', handleMusicToggle);
  }
  if (bgm) {
    bgm.addEventListener('error', () => {
      console.warn('[merry-christmas] Background music could not be loaded.');
    });
    // Autoplay needs a gesture: start on the first interaction anywhere else.
    window.addEventListener('pointerdown', (event) => {
      if (!musicEnabled || musicStarted) return;
      const target = event.target;
      if (target && target.closest && target.closest('#toggle-music')) return;
      startMusic();
    }, { passive: true });
  }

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
      room,
      get outdoorSanta() { return outdoorSanta; },
      outdoorGroup,
      skyGroup,
      THREE,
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
    loadSantaModel();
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

  const santaMessages = [
    '圣诞快乐，愿这个冬天对你格外温柔。',
    '愿你的冬夜有灯、有梦，也有一份不期而遇的惊喜。',
    '把这一刻的暖意收好，愿你接下来的日子都顺顺当当。',
    '愿你被这个冬天温柔以待，平安喜乐。',
  ];


  let blessingTimer = 0;
  let blessingDelayTimer = 0;
  let playHintTimer = 0;
  let playHintScheduled = false;
  let playHintDismissed = false;

  let snowTime = 0;
  let shakeEnergy = 0;
  let wishEnergy = 0;
  const activeEffects = [];
  const motionAmp = prefersReducedMotion ? 0.35 : 1;

  function cancelPendingBlessing() {
    if (blessingDelayTimer) {
      window.clearTimeout(blessingDelayTimer);
      blessingDelayTimer = 0;
    }
  }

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

  function scheduleBlessing(kicker, title, text, imageUrl = '', delay = 700) {
    cancelPendingBlessing();
    hideBlessing();
    if (delay > 0) {
      blessingDelayTimer = window.setTimeout(() => {
        blessingDelayTimer = 0;
        showBlessing(kicker, title, text, imageUrl);
      }, delay);
    } else {
      showBlessing(kicker, title, text, imageUrl);
    }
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
  if (room.santa && room.santa.hit) interactiveTargets.push(room.santa.hit);

  function pickInteraction(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    camera.updateMatrixWorld();
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(interactiveTargets, true)
      .filter((hit) => {
        const data = hit.object.userData;
        if (!data || !data.isSanta) return true;
        return roomEnabled ? data.santaZone === 'room' : data.santaZone === 'outdoor';
      });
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
        if (data.isSanta) {
          const controller = data.santaZone === 'outdoor' ? outdoorSanta : room.santa;
          if (!controller) return null;
          if (controller.kind === 'doll' && !controller.dollGroup.visible) return null;
          return { type: 'santa', santa: controller, hit: hits[0] };
        }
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
    cancelPendingBlessing();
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
    scheduleBlessing('MAKE A WISH', '愿望已收到 ✨', pick(wishMessages), '/merry-christmas/gift-images/gift-2.svg');
  }

  function triggerGift(gift) {
    if (!gift) return;
    gift.userData.animating = true;
    gift.userData.animTime = 0;
    const center = new THREE.Vector3(gift.position.x, gift.userData.height + 0.18, gift.position.z);
    spawnSparkles(center, 12, 0xffd6a0, { spread: 0.22, speed: 0.85, life: 1.2, up: 0.35 });
    scheduleBlessing('A LITTLE GIFT', '拆到一份祝福', gift.userData.giftMessage || '圣诞快乐！', gift.userData.giftImage);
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
    scheduleBlessing('LINE PUPPY', '小狗有话说', pick(dog.userData.messages), '/merry-christmas/gift-images/puppies.svg');
  }

  function triggerSnowman() {
    snowman.userData.wobble = 1;
    spawnSparkles(
      snowman.position.clone().add(new THREE.Vector3(0, 1.55, 0)),
      10,
      0xcfe4ff,
      { spread: 0.28, speed: 0.7, life: 1.2, up: 0.25 }
    );
    scheduleBlessing('SNOWMAN SAYS', '小雪人向你问好', pick(snowman.userData.messages), '/merry-christmas/gift-images/snowman.svg');
  }

  function triggerSanta(santa) {
    const target = santa || room.santa;
    if (!target) return;
    target.waveBoost = 1;
    spawnSparkles(
      target.group.position.clone().add(new THREE.Vector3(0, 3.8, 0)),
      16,
      0xffd7a0,
      { spread: 0.42, speed: 0.85, life: 1.5, up: 0.32 }
    );
    // On phones the card covers the figure; let the wave play first.
    scheduleBlessing('SANTA SAYS', '来自圣诞夜的祝福', pick(santaMessages), '/merry-christmas/gift-images/santa.svg', isMobile() ? 1100 : 700);
  }

  function handleTap(clientX, clientY) {
    hidePlayHint();
    const result = pickInteraction(clientX, clientY);
    if (!result) return;
    if (result.type === 'gift') triggerGift(result.gift);
    else if (result.type === 'dog') triggerDog(result.dog);
    else if (result.type === 'snowman') triggerSnowman();
    else if (result.type === 'santa') triggerSanta(result.santa);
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
    if (event.key === 'Escape') {
      cancelPendingBlessing();
      hideBlessing();
    }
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
      triggerSanta,
      setRoomMode,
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
        roomEnabled,
        activeEffects: activeEffects.length,
        pointerDown,
        activePointers: activePointers.size,
        tapCandidate: !!tapCandidate,
      }),
    };
  }

  /* ------------------------------- Animation ------------------------------ */

  let sceneTime = 0;
  const santaTmpEuler = new THREE.Euler();
  const santaTmpQuat = new THREE.Quaternion();
  const santaTmpQuatB = new THREE.Quaternion();
  const santaTmpQuatC = new THREE.Quaternion();
  const santaTmpVecA = new THREE.Vector3();
  const santaTmpVecB = new THREE.Vector3();
  const santaTmpVecC = new THREE.Vector3();
  const santaTmpVecD = new THREE.Vector3();
  const santaTmpMatA = new THREE.Matrix4();
  const santaTmpMatB = new THREE.Matrix4();
  const santaHandLocalF = new THREE.Vector3(0, 1, 0);
  const santaHandLocalP = new THREE.Vector3(0.67, 0, -0.73).normalize();
  const santaHandLocalS = new THREE.Vector3().crossVectors(santaHandLocalF, santaHandLocalP).normalize();
  let previousTime = performance.now();
  const updateColor = new THREE.Color();

  function updateModelSanta(santa, delta) {
    if (!santa || santa.kind !== 'model' || !santa.model) return;
    const boost = santa.waveBoost || 0;
    santa.waveBoost = Math.max(0, boost - delta * 0.3);
    const { anchor, bones, base } = santa.model;
    anchor.position.y = Math.sin(sceneTime * 0.9) * 0.012 * motionAmp;
    const dx = camera.position.x - anchor.position.x;
    const dz = camera.position.z - anchor.position.z;
    const localYaw = Math.atan2(dx, dz) - anchor.rotation.y;
    const yaw = clamp(localYaw, -0.6, 0.6) * 0.72;
    const dy = camera.position.y - (anchor.position.y + 4.6);
    const pitch = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -0.3, 0.35);
    santa.waveSmooth = (santa.waveSmooth || 0) + (Math.min(1, boost * 1.4) - (santa.waveSmooth || 0)) * Math.min(1, delta * 5);
    const wave = santa.waveSmooth || 0;
    if (bones.Head && base.Head) {
      bones.Head.quaternion.copy(base.Head)
        .multiply(santaTmpQuat.setFromEuler(santaTmpEuler.set(-pitch * 0.55, yaw, Math.sin(sceneTime * 0.55) * 0.02 * motionAmp + wave * Math.sin(sceneTime * 4.2) * 0.025)));
    }
    if (bones.LeftArm && base.LeftArm) {
      // Raise the upper arm a little, then let the elbow do most of the work.
      bones.LeftArm.quaternion.copy(base.LeftArm)
        .multiply(santaTmpQuat.setFromEuler(santaTmpEuler.set(0, 0, wave * 0.9 + Math.sin(sceneTime * 5.2) * 0.04 * wave)));
    }
    if (bones.LeftForeArm && base.LeftForeArm) {
      bones.LeftForeArm.quaternion.copy(base.LeftForeArm)
        .multiply(santaTmpQuat.setFromEuler(santaTmpEuler.set(0, 0, wave * 1.3 + Math.sin(sceneTime * 5.2 + 0.7) * 0.1 * wave)));
    }
    if (bones.LeftHand && base.LeftHand && wave > 0.001) {
      // Point the open palm toward the viewer with fingers up, so the wave
      // reads as a real greeting instead of the back/side of a stiff glove.
      bones.LeftHand.quaternion.copy(base.LeftHand);
      bones.LeftHand.getWorldPosition(santaTmpVecA);
      bones.LeftHand.parent.getWorldQuaternion(santaTmpQuatB);
      const palmDir = santaTmpVecB.copy(camera.position).sub(santaTmpVecA).normalize();
      const upDir = santaTmpVecC.set(0, 1, 0);
      upDir.addScaledVector(palmDir, -upDir.dot(palmDir)).normalize();
      const sideDir = santaTmpVecD.crossVectors(upDir, palmDir).normalize();
      santaTmpMatA.makeBasis(sideDir, upDir, palmDir);
      santaTmpMatB.makeBasis(santaHandLocalS, santaHandLocalF, santaHandLocalP);
      santaTmpMatB.transpose();
      santaTmpMatA.multiply(santaTmpMatB);
      santaTmpQuatC.setFromRotationMatrix(santaTmpMatA);
      santaTmpQuat.setFromAxisAngle(palmDir, Math.sin(sceneTime * 6.4) * 0.18 * wave);
      santaTmpQuatC.multiply(santaTmpQuat);
      santaTmpQuatB.invert();
      santaTmpQuatC.premultiply(santaTmpQuatB);
      bones.LeftHand.quaternion.copy(base.LeftHand).slerp(santaTmpQuatC, wave);
    }
    if (santa.fill) santa.fill.intensity = (santa.fillBase || 4.2) + boost * 1.6;
  }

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

    // Twinkling bulbs.
    const lightBoost = 1 + shakeEnergy * 0.5 + wishEnergy * 0.1;
    for (let i = 0; i < lightItems.length; i += 1) {
      const item = lightItems[i];
      const pulse = 0.55 + 0.45 * Math.sin(sceneTime * item.speed + item.phase);
      updateColor.copy(item.base).multiplyScalar((0.45 + 0.55 * pulse) * lightBoost);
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

    if (room.windowSnow) {
      room.windowSnow.visible = roomEnabled && snowVisible;
      if (roomEnabled && snowVisible) {
        const positions = room.windowSnowPositions;
        for (let i = 0; i < room.windowSnowCount; i += 1) {
          const idx = i * 3;
          positions[idx + 1] -= room.windowSnowSpeeds[i] * delta;
          positions[idx] += Math.sin(sceneTime * 0.45 + i * 1.7) * delta * 0.035;
          if (positions[idx + 1] < 3.25) {
            positions[idx + 1] = 7.28;
            positions[idx] = 4.25 + Math.random() * 5.5;
          }
        }
        room.windowSnow.geometry.attributes.position.needsUpdate = true;
      }
    }
    if (!roomEnabled) {
      updateModelSanta(outdoorSanta, delta);
    }
    if (roomEnabled) {
      const cameraHeight = camera.position.y;
      const hideCeiling = room.ceilingHidden ? cameraHeight > 9.6 : cameraHeight > 10.6;
      if (hideCeiling !== room.ceilingHidden) {
        room.ceilingHidden = hideCeiling;
        room.ceilingGroup.visible = !hideCeiling;
      }
      if (room.santa) {
        const santa = room.santa;
        const boost = santa.waveBoost || 0;
        if (santa.kind === 'model' && santa.model) {
          updateModelSanta(santa, delta);
        } else {
          santa.waveBoost = Math.max(0, boost - delta * 0.3);
          santa.group.position.y = Math.sin(sceneTime * 0.9) * 0.012 * motionAmp;
          const dx = camera.position.x - santa.group.position.x;
          const dz = camera.position.z - santa.group.position.z;
          const localYaw = Math.atan2(dx, dz) - santa.group.rotation.y;
          const targetYaw = clamp(localYaw, -0.55, 0.55) * 0.75 + Math.sin(sceneTime * 0.36) * 0.025 * motionAmp;
          santa.head.rotation.y += (targetYaw - santa.head.rotation.y) * Math.min(1, delta * 2.4);
          santa.head.rotation.z = Math.sin(sceneTime * 0.55) * 0.02 * motionAmp + boost * Math.sin(sceneTime * 4.2) * 0.03;
          santa.head.rotation.x = Math.sin(sceneTime * 0.45) * 0.012 * motionAmp;
          santa.waveArm.rotation.z = santa.waveBase + Math.sin(sceneTime * 2.1) * 0.09 * motionAmp + Math.sin(sceneTime * 5.2) * 0.24 * boost;
          santa.waveArm.rotation.x = Math.sin(sceneTime * 1.35) * 0.03 * motionAmp + boost * 0.08;
          const blinkCycle = (sceneTime + 1.7) % 5.2;
          const blink = blinkCycle > 5.0 ? Math.sin(((blinkCycle - 5.0) / 0.2) * Math.PI) : 0;
          for (const eye of santa.eyes) eye.scale.y = 1 - blink * 0.92;
          if (santa.fill) santa.fill.intensity = 4.2 + boost * 1.6;
        }
      }
      for (let i = 0; i < room.fireFlames.length; i += 1) {
        const flame = room.fireFlames[i];
        const flicker = 0.82 + 0.18 * Math.sin(sceneTime * (9 + i * 2.7) + i * 1.9);
        flame.scale.y = (flame.userData.baseScaleY || 0.95) * (0.8 + flicker * 0.35);
        flame.material.opacity = flame.userData.baseOpacity * flicker;
      }
      room.fireLight.intensity = 2.8 * (0.82 + 0.18 * Math.sin(sceneTime * 8.5 + 0.8));
    }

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
