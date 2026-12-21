import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  BREAKER_CELL,
  CCTV_CAMERAS,
  EXIT_GATE_CELL,
  MAP_COLS,
  MAP_ROWS,
  PLAYER_SPAWN_CELL,
  SHOP_ITEMS,
  STALKER_PATROL_CELLS,
  gridToWorld,
  isWallCell,
  worldToGrid,
  type RemotePlayerState,
  type StalkerSyncState,
} from '../shared/gameData';
import { HorrorAudioEngine } from './audio';
import {
  buildAsylumWorld,
  createStalkerRig,
  createSurvivorRig,
  type BuiltAsylumWorld,
  type StalkerRig,
  type SurvivorRig,
} from './worldBuilder';

const HorrorVignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    dread: { value: 0 },
    scareFlash: { value: 0 },
    insanity: { value: 0 },
    cctvMode: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform float dread;
    uniform float scareFlash;
    uniform float insanity;
    uniform float cctvMode;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 dir = vUv - 0.5;
      float dist = length(dir);

      // VHS horizontal tear during jump scare, severe low-sanity spikes, or CCTV signal interference
      vec2 uv = vUv;
      float warpAmp = scareFlash > 0.05 ? scareFlash : (insanity > 0.45 ? (insanity - 0.45) * 0.45 : 0.0);
      if (cctvMode > 0.5 && dread > 0.35) {
        warpAmp = max(warpAmp, dread * 0.35);
      }
      if (warpAmp > 0.04) {
        float tear = sin(uv.y * 42.0 + time * 72.0) * 0.018 * warpAmp;
        uv.x += tear;
      }

      // Subtle heat-haze / peripheral swim when sanity is low
      if (insanity > 0.15 && cctvMode < 0.5) {
        float swim = sin(uv.y * 9.0 + time * 3.4) * 0.0045 * insanity * dist;
        uv.x += swim;
      }

      float ca = 0.002 + dread * 0.008 + scareFlash * 0.022 + insanity * 0.011;
      float r = texture2D(tDiffuse, uv - dir * ca * dist).r;
      float g = texture2D(tDiffuse, uv).g;
      float b = texture2D(tDiffuse, uv + dir * ca * dist).b;
      vec3 col = vec3(r, g, b);

      // Phosphor night-vision CCTV grading + CRT scanlines
      if (cctvMode > 0.5) {
        float luma = dot(col, vec3(0.299, 0.587, 0.114));
        float scan = 0.88 + 0.12 * sin(uv.y * 540.0 + time * 14.0);
        vec3 phosphor = vec3(luma * 0.42, luma * 1.18 + 0.025, luma * 0.68) * scan;
        col = mix(col * scan, phosphor, 0.85);
      } else if (insanity > 0.05) {
        // Desaturate and chill shadows as sanity erodes
        float luma = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 sickly = vec3(luma * 0.92, luma * 1.02, luma * 1.1);
        col = mix(col, sickly, insanity * 0.52);
      }

      // Film grain
      float grainAmp = cctvMode > 0.5 ? 0.085 : (0.045 + dread * 0.06 + insanity * 0.075);
      float grain = (rand(uv * (time * 3.1 + 1.0)) - 0.5) * grainAmp;
      col += grain;

      // Vignette (tightens & pulses under low sanity) & red dread edge
      float pulse = 1.0 + sin(time * 3.8) * 0.08 * insanity;
      float outerEdge = cctvMode > 0.5 ? 0.82 : mix(0.88, 0.62, insanity * 0.65) * pulse;
      float vig = smoothstep(outerEdge, 0.25, dist);
      col *= mix(0.22, 1.0, vig);
      col.r += dread * smoothstep(0.32, 0.88, dist) * 0.34;
      if (cctvMode < 0.5) {
        col.b += insanity * smoothstep(0.38, 0.90, dist) * 0.14;
      }
      col += vec3(0.45, 0.06, 0.05) * scareFlash * 0.35;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export interface EngineHudSnapshot {
  health: number;
  maxHealth: number;
  stamina: number;
  battery: number;
  sanity: number;
  maxSanity: number;
  inDarkness: boolean;
  hallucinating: boolean;
  flashlightOn: boolean;
  fusesCollected: number;
  powerRestored: boolean;
  matchCredits: number;
  hiding: boolean;
  downed: boolean;
  cctvOpen: boolean;
  cctvCameraIndex: number;
  cctvMonitorLabel: string | null;
  cctvNightVision: boolean;
  cctvWardenDetectedCamIndices: number[];
  cctvWardenX: number | null;
  cctvWardenZ: number | null;
  promptText: string | null;
  dreadLevel: number;
  jumpScareBanner: string | null;
  pointerLocked: boolean;
  crouching: boolean;
  playerX: number;
  playerZ: number;
}

export interface HorrorEngineCallbacks {
  onHudUpdate: (hud: EngineHudSnapshot) => void;
  onCollectItem: (itemId: string, kind: 'fuse' | 'coin' | 'battery' | 'syringe', creditsEarned: number) => void;
  onActivateBreaker: () => void;
  onReviveTeammate: (targetId: string) => void;
  onGameOver: (escaped: boolean, creditsEarned: number) => void;
  onLocalStateSync: (state: Omit<RemotePlayerState, 'id' | 'name' | 'isPremium'>) => void;
  onTogglePause: () => void;
  onPushToTalkChange: (pressed: boolean) => void;
}

export type GraphicsQuality = 'auto' | 'low' | 'medium' | 'high';

// Module-level preallocated math objects (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

export class HorrorEngine {
  private container: HTMLElement;
  private callbacks: HorrorEngineCallbacks;
  public audio = new HorrorAudioEngine();

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private horrorPass: ShaderPass | null = null;
  private isSoftwareGl: boolean;
  private quality: GraphicsQuality = 'auto';
  private adaptiveLevel: 0 | 1 | 2 = 1; // 0=low, 1=medium, 2=high
  private frameTimeSum = 0;
  private frameTimeCount = 0;
  private lowFpsStrikes = 0;
  private highFpsStreak = 0;
  private currentPixelRatio = 1;
  private baseViewWidth = 1;
  private baseViewHeight = 1;

  private world: BuiltAsylumWorld;
  private stalkerRig: StalkerRig;
  private hallucinationRig: StalkerRig;
  private titleShowcaseRig: SurvivorRig;
  private selfCctvRig: SurvivorRig;
  private titleShowcaseSpin = 0;
  private hallucinationTimer = 0;
  private hallucinationStyle: 'peek' | 'peripheral' | 'surge' = 'peek';
  private hallucinationDirX = 0;
  private hallucinationDirZ = 0;

  private flashlight: THREE.SpotLight;
  private flashlightTarget: THREE.Object3D;
  private flashlightBaseIntensity = 44;
  private titleKeyLight: THREE.SpotLight;
  private titleKeyTarget: THREE.Object3D;
  private titleRimLight: THREE.PointLight;
  private titleLightsAttached = false;
  private cctvIrLight: THREE.SpotLight;
  private cctvIrTarget: THREE.Object3D;
  private previewCamera: THREE.PerspectiveCamera;
  private monitorRenderTarget: THREE.WebGLRenderTarget | null = null;
  private monitorPreviewTimer = 0;
  private activePreviewMonitor: BuiltAsylumWorld['monitorScreens'][number] | null = null;
  private lastActiveCctvLedIdx = -2;
  private ambientFill: THREE.HemisphereLight;

  // Player state
  private mode: 'title' | 'playing' | 'paused' | 'ended' = 'title';
  private isMultiplayer = false;
  private playerX = 0;
  private playerY = 1.65;
  private playerZ = 0;
  private yaw = 0;
  private pitch = 0;
  private smoothYaw = 0;
  private smoothPitch = 0;

  private health = 3;
  private maxHealth = 3;
  private stamina = 100;
  private maxStamina = 100;
  private battery = 100;
  private maxBattery = 100;
  private sanity = 100;
  private maxSanity = 100;
  private inDarkness = false;
  private sanityHallucinationCooldown = 7.0;
  private baseFov = 72;
  private currentFov = 72;
  private flashlightOn = true;
  private hiding = false;
  private hidingSavedPos = { x: 0, z: 0 };
  private downed = false;
  private downedTimer = 0;
  private matchCredits = 0;
  private fusesCollected = 0;
  private powerRestored = false;
  private hitstopTimer = 0;
  private shakeIntensity = 0;
  private scareFlash = 0;
  private scareBannerTimer = 0;
  private jumpScareBanner: string | null = null;
  private invulnTimer = 0;
  private lightCutTimer = 0;

  // CCTV Surveillance State
  private cctvOpen = false;
  private cctvCameraIndex = 0;
  private cctvMonitorLabel: string | null = null;
  private cctvPanYaw = 0;
  private cctvTiltPitch = 0;
  private cctvNightVision = true;

  // Loadout
  private flashlightId = 'halogen_standard';
  private outfitId = 'orderly_gray';
  private characterId = 'elena';
  private isPremium = false;
  private drainRate = 1.0;
  private stealthFactor = 1.0;
  private uvReveal = false;
  private sanityDrainFactor = 1.0;

  // Solo Stalker AI state
  private soloStalker = {
    x: 0,
    z: 0,
    yaw: 0,
    mode: 'patrol' as 'patrol' | 'investigate' | 'chase' | 'lunge',
    waypointIdx: 1,
    lungeCooldown: 0,
    ambientScareTimer: 18,
  };
  private remoteStalkerTarget: StalkerSyncState | null = null;

  // Remote multiplayer survivors
  private remoteSurvivors = new Map<string, { state: RemotePlayerState; rig: SurvivorRig }>();

  // Input
  private heldKeys = new Set<string>();
  private pointerLocked = false;
  private draggingLook = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchSprint = false;
  private touchCrouch = false;
  private touchControlsMode = false;
  private touchLookSensitivity = 1.0;
  private lookTouchId: number | null = null;
  private lookTouchStartX = 0;
  private lookTouchStartY = 0;
  private lookTouchLastX = 0;
  private lookTouchLastY = 0;
  private titleTouchAxis: 'none' | 'horizontal' | 'vertical' = 'none';

  // Timing & sync
  private frameId = 0;
  private disposed = false;
  private lastTime = performance.now();
  private elapsed = 0;
  private hudSyncTimer = 0;
  private netSyncTimer = 0;
  private gateOpenAnim = 0;

  constructor(container: HTMLElement, callbacks: HorrorEngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.baseViewWidth = width;
    this.baseViewHeight = height;

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    const initialDpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.25);
    this.currentPixelRatio = initialDpr;
    this.renderer.setPixelRatio(initialDpr);
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x050608);
    this.scene.fog = new THREE.FogExp2(0x050608, 0.068);

    // Subtle procedural environment reflection for wet floors & rusted steel
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.2;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(72, width / height, 0.12, 52);
    this.camera.rotation.order = 'YXZ';

    // Atmospheric Horror Lighting Rig
    this.ambientFill = new THREE.HemisphereLight(0x1f2b3d, 0x090707, 0.24);
    this.scene.add(this.ambientFill);

    this.flashlight = new THREE.SpotLight(0xffe3b3, 44, 26, Math.PI / 5.4, 0.65, 1.8);
    this.flashlight.castShadow = !this.isSoftwareGl;
    this.flashlight.shadow.mapSize.width = 512;
    this.flashlight.shadow.mapSize.height = 512;
    this.flashlight.shadow.camera.near = 0.25;
    this.flashlight.shadow.camera.far = 22;
    this.flashlight.shadow.bias = -0.0006;

    this.flashlightTarget = new THREE.Object3D();
    this.scene.add(this.flashlight, this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;

    // Night-vision IR floodlight mounted to active CCTV camera
    this.cctvIrLight = new THREE.SpotLight(0xa7f3d0, 0, 30, Math.PI / 3.4, 0.55, 1.5);
    this.cctvIrLight.castShadow = false;
    this.cctvIrTarget = new THREE.Object3D();
    this.scene.add(this.cctvIrLight, this.cctvIrTarget);
    this.cctvIrLight.target = this.cctvIrTarget;

    // Dedicated Title-Screen human character key + rim lights (detached during gameplay)
    this.titleKeyLight = new THREE.SpotLight(0xffe6c7, 28, 12, Math.PI / 4, 0.55, 1.2);
    this.titleKeyLight.castShadow = false;
    this.titleKeyLight.position.set(-0.2, 2.45, 6.9);
    this.titleKeyTarget = new THREE.Object3D();
    this.titleKeyTarget.position.set(1.12, 1.15, 4.0);
    this.titleKeyLight.target = this.titleKeyTarget;

    this.titleRimLight = new THREE.PointLight(0x60a5fa, 7.5, 7, 1.5);
    this.titleRimLight.position.set(2.35, 2.0, 2.55);
    this.setTitleLightsAttached(true);

    this.previewCamera = new THREE.PerspectiveCamera(78, 192 / 120, 0.15, 36);
    this.previewCamera.rotation.order = 'YXZ';

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.world = buildAsylumWorld(this.scene, maxAniso, this.isSoftwareGl);

    this.titleShowcaseRig = createSurvivorRig('Survivor', false, {
      showNameplate: false,
      characterId: this.characterId,
      withFlashlightLight: false,
    });
    this.titleShowcaseRig.group.position.set(1.12, 0, 4.0);
    this.scene.add(this.titleShowcaseRig.group);

    this.selfCctvRig = createSurvivorRig('You', false, {
      showNameplate: false,
      characterId: this.characterId,
      withFlashlightLight: false,
    });
    this.selfCctvRig.group.visible = false;
    this.scene.add(this.selfCctvRig.group);

    this.stalkerRig = createStalkerRig({ withEyeLight: true });
    const sStart = gridToWorld(STALKER_PATROL_CELLS[0].col, STALKER_PATROL_CELLS[0].row);
    this.soloStalker.x = sStart.x;
    this.soloStalker.z = sStart.z;
    this.stalkerRig.group.position.set(sStart.x, 0, sStart.z);
    this.scene.add(this.stalkerRig.group);

    this.hallucinationRig = createStalkerRig({ withEyeLight: false });
    this.hallucinationRig.group.visible = false;
    this.scene.add(this.hallucinationRig.group);

    // GPU Post-Processing & live CRT preview target (skipped on software WebGL per Three.js directives)
    if (!this.isSoftwareGl) {
      this.monitorRenderTarget = new THREE.WebGLRenderTarget(192, 120, { depthBuffer: true });
      this.monitorRenderTarget.texture.colorSpace = THREE.SRGBColorSpace;

      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2))),
        0.38,
        0.4,
        0.84,
      );
      this.composer.addPass(this.bloomPass);
      this.horrorPass = new ShaderPass(HorrorVignetteShader);
      this.composer.addPass(this.horrorPass);

      this.renderer.compile(this.scene, this.camera);
    }

    this.applyQualityTier();
    this.bindEvents();
    this.resetMatchState(false);
    this.startLoop();
  }

  private setTitleLightsAttached(attached: boolean) {
    if (this.titleLightsAttached === attached) return;
    this.titleLightsAttached = attached;
    if (attached) {
      this.scene.add(this.titleKeyLight, this.titleKeyTarget, this.titleRimLight);
    } else {
      this.scene.remove(this.titleKeyLight, this.titleKeyTarget, this.titleRimLight);
    }
  }

  public setGraphicsQuality(mode: GraphicsQuality) {
    this.quality = mode;
    if (mode === 'low') this.adaptiveLevel = 0;
    else if (mode === 'medium') this.adaptiveLevel = 1;
    else if (mode === 'high') this.adaptiveLevel = 2;
    else {
      this.adaptiveLevel = this.isSoftwareGl ? 0 : 1;
      this.lowFpsStrikes = 0;
      this.highFpsStreak = 0;
    }
    this.applyQualityTier();
  }

  private getEffectiveTier(): 0 | 1 | 2 {
    if (this.isSoftwareGl) return 0;
    if (this.quality === 'low') return 0;
    if (this.quality === 'medium') return 1;
    if (this.quality === 'high') return 2;
    return this.adaptiveLevel;
  }

  private applyQualityTier() {
    const tier = this.getEffectiveTier();
    const dpr = window.devicePixelRatio || 1;
    const targetPr = this.isSoftwareGl
      ? 1
      : tier === 0
        ? Math.min(dpr, 0.85)
        : tier === 1
          ? Math.min(dpr, 1.1)
          : Math.min(dpr, 1.5);

    if (Math.abs(targetPr - this.currentPixelRatio) > 0.01) {
      this.currentPixelRatio = targetPr;
      this.renderer.setPixelRatio(targetPr);
      this.renderer.setSize(this.baseViewWidth, this.baseViewHeight);
      if (this.composer) {
        this.composer.setPixelRatio(targetPr);
        this.composer.setSize(this.baseViewWidth, this.baseViewHeight);
      }
    }

    if (this.bloomPass) {
      this.bloomPass.enabled = tier >= 2;
      this.bloomPass.resolution.set(
        Math.max(1, Math.floor(this.baseViewWidth / 2)),
        Math.max(1, Math.floor(this.baseViewHeight / 2)),
      );
    }

    const wantShadows = !this.isSoftwareGl && tier >= 1;
    if (this.renderer.shadowMap.enabled !== wantShadows) {
      this.renderer.shadowMap.enabled = wantShadows;
      this.flashlight.castShadow = wantShadows;
      this.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) m.needsUpdate = true;
        }
      });
    }

    const desiredMapSize = tier >= 2 ? 1024 : 512;
    if (this.flashlight.shadow.mapSize.width !== desiredMapSize) {
      this.flashlight.shadow.mapSize.width = desiredMapSize;
      this.flashlight.shadow.mapSize.height = desiredMapSize;
      this.flashlight.shadow.map?.dispose();
      this.flashlight.shadow.map = null;
    }

    if (tier === 0 && this.activePreviewMonitor) {
      this.activePreviewMonitor.material.map = this.activePreviewMonitor.fallbackTexture;
      this.activePreviewMonitor.material.emissiveMap = this.activePreviewMonitor.fallbackTexture;
      this.activePreviewMonitor = null;
    }
  }

  public setCharacter(characterId: string) {
    this.characterId = characterId;
    this.titleShowcaseRig.updateCosmetics(this.flashlightId, this.outfitId, this.characterId);
    this.selfCctvRig.updateCosmetics(this.flashlightId, this.outfitId, this.characterId);
  }

  public rotateTitleShowcase(deltaYaw: number) {
    this.titleShowcaseSpin += deltaYaw;
  }

  public setLoadout(opts: {
    flashlightId: string;
    outfitId: string;
    characterId?: string;
    ownedItems: string[];
    isPremium: boolean;
  }) {
    this.flashlightId = opts.flashlightId;
    this.outfitId = opts.outfitId;
    if (opts.characterId) {
      this.characterId = opts.characterId;
    }
    this.isPremium = opts.isPremium;

    this.titleShowcaseRig.updateCosmetics(this.flashlightId, this.outfitId, this.characterId);
    this.selfCctvRig.updateCosmetics(this.flashlightId, this.outfitId, this.characterId);

    const itemDef = SHOP_ITEMS.find((i) => i.id === opts.flashlightId);
    const fl = itemDef?.flashlightConfig;
    if (fl && itemDef) {
      this.flashlight.color.set(itemDef.colorHex);
      this.flashlight.intensity = fl.intensity;
      this.flashlightBaseIntensity = fl.intensity;
      this.flashlight.angle = fl.angle;
      this.flashlight.penumbra = fl.penumbra;
      this.flashlight.distance = Math.min(fl.distance, 30);
      this.drainRate = fl.drainRate;
      this.stealthFactor = fl.stealthFactor;
      this.uvReveal = fl.uvReveal;
    }

    this.maxBattery = opts.ownedItems.includes('lithium_cell') ? 135 : 100;
    this.maxStamina = opts.ownedItems.includes('adrenaline_shot') ? 125 : 100;
    this.sanityDrainFactor = opts.ownedItems.includes('adrenaline_shot') ? 0.72 : 1.0;
  }

  public startGame(opts: { isMultiplayer: boolean; collectedItemIds?: string[]; fusesCollected?: number; powerRestored?: boolean }) {
    this.audio.init();
    this.isMultiplayer = opts.isMultiplayer;
    this.resetMatchState(true);

    if (opts.collectedItemIds) {
      opts.collectedItemIds.forEach((id) => this.markItemCollected(id));
    }
    if (typeof opts.fusesCollected === 'number') {
      this.fusesCollected = opts.fusesCollected;
      this.updateBreakerLeds();
    }
    if (opts.powerRestored) {
      this.applyPowerRestored();
    }

    this.currentFov = this.baseFov;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.mode = 'playing';
    this.requestPointerLock();
  }

  public setMode(mode: 'title' | 'playing' | 'paused' | 'ended') {
    this.mode = mode;
    if (mode !== 'playing' && document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
  }

  public requestPointerLock() {
    if (this.touchControlsMode) return;
    if (this.mode === 'playing' && this.renderer.domElement.requestPointerLock) {
      try {
        this.renderer.domElement.requestPointerLock();
      } catch {
        // ignore if pointer lock blocked in sandbox
      }
    }
  }

  public resetMatchState(activePlay: boolean) {
    const spawn = gridToWorld(PLAYER_SPAWN_CELL.col, PLAYER_SPAWN_CELL.row);
    this.playerX = spawn.x;
    this.playerY = 1.65;
    this.playerZ = spawn.z;
    this.yaw = 0;
    this.pitch = 0;
    this.smoothYaw = 0;
    this.smoothPitch = 0;

    this.health = this.maxHealth;
    this.stamina = this.maxStamina;
    this.battery = this.maxBattery;
    this.sanity = this.maxSanity;
    this.inDarkness = false;
    this.sanityHallucinationCooldown = 7.0;
    this.hallucinationTimer = 0;
    this.hallucinationRig.group.visible = false;
    this.currentFov = this.baseFov;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.density = 0.068;
    }
    this.flashlightOn = true;
    this.hiding = false;
    this.downed = false;
    this.downedTimer = 0;
    this.cctvOpen = false;
    this.cctvCameraIndex = 0;
    this.cctvMonitorLabel = null;
    this.cctvPanYaw = 0;
    this.cctvTiltPitch = 0;
    this.cctvNightVision = true;
    this.cctvIrLight.intensity = 0;
    if (this.horrorPass) {
      this.horrorPass.uniforms.cctvMode.value = 0;
    }
    this.matchCredits = 0;
    this.fusesCollected = 0;
    this.powerRestored = false;
    this.gateOpenAnim = 0;
    this.world.exitGateLeft.rotation.y = 0;
    this.world.exitGateRight.rotation.y = 0;
    this.world.gateBeaconMat.color.setHex(0xff2a2a);
    this.world.gateBeaconMat.emissive.setHex(0xd91c1c);
    this.world.gateBeaconLight.color.setHex(0xff2a2a);

    this.world.interactables.forEach((it) => {
      if (it.kind === 'fuse' || it.kind === 'coin' || it.kind === 'battery' || it.kind === 'syringe') {
        it.collected = false;
        it.mesh.visible = true;
      }
    });
    this.updateBreakerLeds();

    const sStart = gridToWorld(STALKER_PATROL_CELLS[0].col, STALKER_PATROL_CELLS[0].row);
    this.soloStalker.x = sStart.x;
    this.soloStalker.z = sStart.z;
    this.soloStalker.mode = 'patrol';
    this.soloStalker.waypointIdx = 1;
    this.soloStalker.lungeCooldown = 0;
    this.stalkerRig.group.position.set(sStart.x, 0, sStart.z);

    if (!activePlay) {
      this.mode = 'title';
    }
    this.emitHud();
  }

  public markItemCollected(itemId: string) {
    const found = this.world.interactables.find((i) => i.id === itemId);
    if (found && !found.collected) {
      found.collected = true;
      found.mesh.visible = false;
    }
  }

  public syncFusesFromServer(fusesCollected: number) {
    this.fusesCollected = fusesCollected;
    this.updateBreakerLeds();
  }

  public applyPowerRestored() {
    if (this.powerRestored) return;
    this.powerRestored = true;
    this.audio.playPowerRestored();
    this.world.gateBeaconMat.color.setHex(0x10b981);
    this.world.gateBeaconMat.emissive.setHex(0x10b981);
    this.world.gateBeaconLight.color.setHex(0x10b981);
    this.triggerBanner('MAIN POWER RESTORED · SANCTUM EXIT GATE UNLOCKED', 4.0);
  }

  public syncRemotePlayers(players: RemotePlayerState[], selfId: string | null) {
    const seen = new Set<string>();
    for (const p of players) {
      if (p.id === selfId) continue;
      seen.add(p.id);
      let entry = this.remoteSurvivors.get(p.id);
      const charId = p.characterId || 'elena';
      if (!entry) {
        const rig = createSurvivorRig(p.name, p.isPremium, { characterId: charId });
        rig.updateCosmetics(p.flashlightId, p.outfitId, charId);
        this.scene.add(rig.group);
        entry = { state: p, rig };
        this.remoteSurvivors.set(p.id, entry);
      } else {
        entry.state = p;
        entry.rig.updateCosmetics(p.flashlightId, p.outfitId, charId);
      }
      entry.rig.group.visible = !p.hiding && !p.escaped;
      entry.rig.group.position.set(p.x, 0, p.z);
      entry.rig.group.rotation.y = p.yaw + Math.PI;
    }

    for (const [id, entry] of this.remoteSurvivors) {
      if (!seen.has(id)) {
        this.scene.remove(entry.rig.group);
        entry.rig.dispose();
        this.remoteSurvivors.delete(id);
      }
    }
  }

  public removeRemotePlayer(playerId: string) {
    const entry = this.remoteSurvivors.get(playerId);
    if (entry) {
      this.scene.remove(entry.rig.group);
      entry.rig.dispose();
      this.remoteSurvivors.delete(playerId);
    }
  }

  public syncRemoteStalker(stalker: StalkerSyncState) {
    this.remoteStalkerTarget = stalker;
  }

  public triggerServerStalkerAttack(targetId: string, selfId: string | null) {
    if (targetId === selfId && this.mode === 'playing' && !this.hiding && !this.downed) {
      this.applyStalkerHit();
    }
  }

  public triggerServerScare(kind: string) {
    if (this.mode !== 'playing') return;
    if (kind === 'power_flicker') {
      this.lightCutTimer = 3.2;
      this.audio.playDoorSlam();
    } else {
      this.audio.playDoorSlam();
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.14);
    }
  }

  public reviveSelf() {
    if (this.downed) {
      this.downed = false;
      this.health = 1;
      this.invulnTimer = 3.0;
      this.triggerBanner('REVIVED BY SQUADMATE', 2.5);
    }
  }

  private updateBreakerLeds() {
    this.world.breakerLeds.forEach((mat, idx) => {
      if (idx < this.fusesCollected) {
        mat.color.setHex(0x10b981);
        mat.emissive.setHex(0x10b981);
      } else {
        mat.color.setHex(0xff2222);
        mat.emissive.setHex(0xcc1111);
      }
    });
  }

  private triggerBanner(text: string, duration = 2.8) {
    this.jumpScareBanner = text;
    this.scareBannerTimer = duration;
  }

  private triggerHallucinationScare(
    style: 'peek' | 'peripheral' | 'surge' = 'peek',
    bannerText?: string,
  ) {
    const dist = style === 'surge' ? 4.4 : style === 'peripheral' ? 3.2 : 2.8;
    const angleOffset =
      style === 'peripheral' ? (Math.random() < 0.5 ? 0.72 : -0.72) : 0;
    const spawnYaw = this.yaw + angleOffset;
    const fx = -Math.sin(spawnYaw) * dist;
    const fz = -Math.cos(spawnYaw) * dist;
    const tx = this.playerX + fx;
    const tz = this.playerZ + fz;
    const cell = worldToGrid(tx, tz);
    if (isWallCell(cell.col, cell.row)) {
      if (style === 'peripheral') {
        // Fallback straight ahead if peripheral side is blocked by a wall
        this.triggerHallucinationScare('peek', bannerText);
      }
      return;
    }

    this.hallucinationStyle = style;
    const toPlayerDx = this.playerX - tx;
    const toPlayerDz = this.playerZ - tz;
    const len = Math.hypot(toPlayerDx, toPlayerDz) || 1;
    this.hallucinationDirX = toPlayerDx / len;
    this.hallucinationDirZ = toPlayerDz / len;

    this.hallucinationRig.group.position.set(tx, 0, tz);
    this.hallucinationRig.group.lookAt(this.playerX, 0, this.playerZ);
    this.hallucinationRig.group.visible = true;
    this.hallucinationTimer = style === 'surge' ? 0.58 : 0.44;
    this.scareFlash = style === 'surge' ? 0.85 : 0.65;
    this.shakeIntensity = Math.max(this.shakeIntensity, style === 'surge' ? 0.3 : 0.2);

    if (style === 'surge') {
      this.audio.playJumpScare('minor');
    } else {
      this.audio.playSanityWhisper(1 - this.sanity / 100);
    }

    if (bannerText) {
      this.triggerBanner(bannerText, 2.2);
    }
  }

  private computeIsInTotalDarkness(): boolean {
    if (this.hiding) return true;
    if (this.cctvOpen && this.lightCutTimer <= 0) return false;
    if (this.flashlightOn && this.battery > 0 && !this.downed) return false;
    if (this.powerRestored && this.lightCutTimer <= 0) return false;

    if (this.lightCutTimer <= 0) {
      for (const fl of this.world.flickerLights) {
        if (fl.light.intensity <= 0.35) continue;
        const dist = Math.hypot(fl.x - this.playerX, fl.z - this.playerZ);
        if (dist < 6.8) return false;
      }
    }

    for (const entry of this.remoteSurvivors.values()) {
      if (!entry.state.hiding && !entry.state.downed && entry.state.flashlightOn) {
        const dist = Math.hypot(entry.state.x - this.playerX, entry.state.z - this.playerZ);
        if (dist < 6.8) return false;
      }
    }

    return true;
  }

  private updateSanityAndHallucinations(dt: number, dread: number) {
    this.inDarkness = this.computeIsInTotalDarkness();

    if (this.inDarkness) {
      let drain = this.hiding ? 1.85 : 4.2;
      if (this.lightCutTimer > 0) drain += 2.1;
      if (dread > 0.45) drain += dread * 1.9;
      this.sanity = Math.max(0, this.sanity - drain * this.sanityDrainFactor * dt);
    } else {
      let nearCeilingLamp = false;
      if (this.lightCutTimer <= 0) {
        for (const fl of this.world.flickerLights) {
          if (fl.light.intensity <= 0.35) continue;
          if (Math.hypot(fl.x - this.playerX, fl.z - this.playerZ) < 6.8) {
            nearCeilingLamp = true;
            break;
          }
        }
      }
      const recovery =
        this.powerRestored && this.lightCutTimer <= 0
          ? 5.5
          : nearCeilingLamp
            ? 3.4
            : dread < 0.45
              ? 1.25
              : 0;
      this.sanity = Math.min(this.maxSanity, this.sanity + recovery * dt);
    }

    const insanity = THREE.MathUtils.clamp((55 - this.sanity) / 55, 0, 1);

    // Camera FOV breathing & fog closing in (skipped while operating CCTV feed)
    if (!this.cctvOpen) {
      const hallucinatingPulse = this.hallucinationTimer > 0 ? 5.2 : 0;
      const targetFov =
        this.baseFov +
        Math.sin(this.elapsed * 2.1) * insanity * 4.2 +
        hallucinatingPulse;
      if (Math.abs(targetFov - this.currentFov) > 0.08) {
        this.currentFov = targetFov;
        this.camera.fov = targetFov;
        this.camera.updateProjectionMatrix();
      }

      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.density = 0.068 + insanity * 0.034;
      }
    }

    if (this.horrorPass) {
      this.horrorPass.uniforms.insanity.value = insanity;
    }

    // Trigger visual hallucinations when sanity drops below 45%
    if (this.sanity < 45 && !this.downed && !this.hiding) {
      this.sanityHallucinationCooldown -= dt;
      if (this.sanityHallucinationCooldown <= 0) {
        const severe = this.sanity < 22;
        this.sanityHallucinationCooldown = severe
          ? 3.6 + Math.random() * 3.0
          : 7.5 + Math.random() * 5.0;

        const roll = Math.random();
        const whispers = [
          'SHADOWS ARE MOVING IN THE DARK',
          'DID YOU JUST SEE SOMETHING?',
          'YOUR MIND IS FRACTURING · FIND LIGHT',
          'IT IS BEHIND YOUR EYES',
        ];
        const msg = whispers[Math.floor(Math.random() * whispers.length)];

        if (severe && roll < 0.42) {
          this.triggerHallucinationScare('surge', msg);
        } else if (roll < 0.72) {
          this.triggerHallucinationScare('peripheral', severe ? msg : undefined);
        } else {
          this.lightCutTimer = Math.max(this.lightCutTimer, 0.65);
          this.triggerHallucinationScare('peek', msg);
        }
      }
    } else if (this.sanity >= 45) {
      this.sanityHallucinationCooldown = Math.min(this.sanityHallucinationCooldown, 4.5);
    }

    return insanity;
  }

  private applyStalkerHit() {
    if (this.invulnTimer > 0 || this.hiding || this.downed) return;
    if (this.cctvOpen) {
      this.closeCctv();
    }
    this.invulnTimer = 3.2;
    this.health = Math.max(0, this.health - 1);
    this.sanity = Math.max(0, this.sanity - 20);

    // Visceral Jump Scare Impact
    this.hitstopTimer = 0.065;
    this.shakeIntensity = 0.55;
    this.scareFlash = 1.0;
    this.audio.playJumpScare('major');

    // Snap camera slightly toward Stalker face
    const dx = this.stalkerRig.group.position.x - this.playerX;
    const dz = this.stalkerRig.group.position.z - this.playerZ;
    this.yaw = Math.atan2(-dx, -dz);
    this.smoothYaw = this.yaw;
    this.pitch = 0.12;
    this.smoothPitch = 0.12;

    if (this.health <= 0) {
      if (this.isMultiplayer && this.remoteSurvivors.size > 0) {
        this.downed = true;
        this.downedTimer = 25;
        this.triggerBanner('DOWNED · CALL ON VOICE CHAT FOR A REVIVE', 4.5);
      } else {
        this.mode = 'ended';
        if (document.pointerLockElement === this.renderer.domElement) {
          document.exitPointerLock();
        }
        this.callbacks.onGameOver(false, this.matchCredits);
      }
    } else {
      this.triggerBanner('THE HOLLOW WARDEN STRUCK YOU · RUN OR HIDE', 3.0);
    }
  }

  public setTouchControlsActive(enabled: boolean) {
    this.touchControlsMode = enabled;
    if (enabled && document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    if (!enabled) {
      this.touchMoveX = 0;
      this.touchMoveY = 0;
      this.touchSprint = false;
      this.touchCrouch = false;
    }
    this.emitHud();
  }

  public setTouchSensitivity(multiplier: number) {
    this.touchLookSensitivity = THREE.MathUtils.clamp(multiplier, 0.5, 2.2);
  }

  public setTouchMove(x: number, y: number, sprint: boolean) {
    this.touchMoveX = Math.max(-1, Math.min(1, x));
    this.touchMoveY = Math.max(-1, Math.min(1, y));
    this.touchSprint = sprint;
  }

  public setTouchSprint(sprint: boolean) {
    this.touchSprint = sprint;
  }

  public toggleTouchCrouch() {
    this.touchCrouch = !this.touchCrouch;
  }

  public toggleFlashlight() {
    if (this.mode !== 'playing') return;
    this.audio.init();
    if (this.battery > 0) {
      this.flashlightOn = !this.flashlightOn;
      this.audio.playClick(this.flashlightOn ? 1350 : 880);
    }
  }

  public triggerInteract() {
    if (this.mode !== 'playing') return;
    this.audio.init();
    this.tryInteract();
  }

  public addLookDelta(dx: number, dy: number) {
    if (this.mode !== 'playing') return;
    const s = this.touchLookSensitivity;
    if (this.cctvOpen) {
      this.panCctv(-dx * 0.004 * s, -dy * 0.003 * s);
      return;
    }
    this.yaw -= dx * 0.0048 * s;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.0044 * s, -1.25, 1.25);
  }

  public selectCctvCamera(index: number) {
    const count = CCTV_CAMERAS.length;
    this.cctvCameraIndex = ((index % count) + count) % count;
    this.cctvPanYaw = 0;
    this.cctvTiltPitch = 0;
    this.audio.playClick(1040);
    this.emitHud();
  }

  public panCctv(dYaw: number, dPitch: number) {
    this.cctvPanYaw = THREE.MathUtils.clamp(this.cctvPanYaw + dYaw, -0.78, 0.78);
    this.cctvTiltPitch = THREE.MathUtils.clamp(this.cctvTiltPitch + dPitch, -0.28, 0.25);
  }

  public toggleCctvNightVision() {
    this.cctvNightVision = !this.cctvNightVision;
    this.audio.playClick(920);
    this.emitHud();
  }

  public closeCctv() {
    if (!this.cctvOpen) return;
    this.cctvOpen = false;
    this.cctvMonitorLabel = null;
    this.cctvIrLight.intensity = 0;
    this.currentFov = this.baseFov;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    if (this.horrorPass) {
      this.horrorPass.uniforms.cctvMode.value = 0;
    }
    this.audio.playClick(740);
    this.emitHud();
  }

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);

    const el = this.renderer.domElement;
    el.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    el.addEventListener('touchstart', this.onTouchStart, { passive: false });
    el.addEventListener('touchmove', this.onTouchMove, { passive: false });
    el.addEventListener('touchend', this.onTouchEnd);
    el.addEventListener('touchcancel', this.onTouchEnd);
  }

  private onResize = () => {
    if (this.disposed) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.baseViewWidth = width;
    this.baseViewHeight = height;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (this.composer) {
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(
        Math.max(1, Math.floor(width / 2)),
        Math.max(1, Math.floor(height / 2)),
      );
    }
  };

  private onBlur = () => {
    this.heldKeys.clear();
    this.draggingLook = false;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchSprint = false;
    this.lookTouchId = null;
    this.titleTouchAxis = 'none';
  };

  private onPointerLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
  };

  private onMouseDown = (e: MouseEvent) => {
    if (this.mode === 'title') {
      this.draggingLook = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      return;
    }
    if (this.mode !== 'playing') return;
    this.audio.init();
    if (this.cctvOpen) {
      this.draggingLook = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      return;
    }
    if (!this.pointerLocked) {
      this.requestPointerLock();
      this.draggingLook = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.mode === 'title') {
      if (this.draggingLook) {
        const dx = e.clientX - this.lastPointerX;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.titleShowcaseSpin += dx * 0.012;
      }
      return;
    }
    if (this.mode !== 'playing') return;
    if (this.cctvOpen) {
      if (this.draggingLook) {
        const dx = e.clientX - this.lastPointerX;
        const dy = e.clientY - this.lastPointerY;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.panCctv(-dx * 0.004, -dy * 0.003);
      }
      return;
    }
    if (this.pointerLocked) {
      this.yaw -= e.movementX * 0.0022;
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * 0.0022, -1.25, 1.25);
    } else if (this.draggingLook) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.yaw -= dx * 0.004;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.004, -1.25, 1.25);
    }
  };

  private onMouseUp = () => {
    this.draggingLook = false;
  };

  private onTouchStart = (e: TouchEvent) => {
    if (this.mode === 'title') {
      if (this.lookTouchId === null && e.changedTouches.length > 0) {
        const t = e.changedTouches[0];
        this.lookTouchId = t.identifier;
        this.lookTouchStartX = t.clientX;
        this.lookTouchStartY = t.clientY;
        this.lookTouchLastX = t.clientX;
        this.lookTouchLastY = t.clientY;
        this.titleTouchAxis = 'none';
      }
      return;
    }
    if (this.mode !== 'playing') return;
    this.audio.init();
    if (this.lookTouchId === null && e.changedTouches.length > 0) {
      const t = e.changedTouches[0];
      this.lookTouchId = t.identifier;
      this.lookTouchLastX = t.clientX;
      this.lookTouchLastY = t.clientY;
    }
  };

  private onTouchMove = (e: TouchEvent) => {
    if (this.lookTouchId === null) return;
    if (this.mode !== 'playing' && this.mode !== 'title') return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this.lookTouchId) {
        const dx = t.clientX - this.lookTouchLastX;
        const dy = t.clientY - this.lookTouchLastY;
        this.lookTouchLastX = t.clientX;
        this.lookTouchLastY = t.clientY;
        if (this.mode === 'title') {
          if (this.titleTouchAxis === 'none') {
            const totalDx = Math.abs(t.clientX - this.lookTouchStartX);
            const totalDy = Math.abs(t.clientY - this.lookTouchStartY);
            if (totalDx < 6 && totalDy < 6) return;
            this.titleTouchAxis = totalDx > totalDy ? 'horizontal' : 'vertical';
          }
          if (this.titleTouchAxis === 'horizontal') {
            e.preventDefault();
            this.titleShowcaseSpin += dx * 0.012;
          }
        } else if (this.cctvOpen) {
          e.preventDefault();
          this.panCctv(-dx * 0.0045 * this.touchLookSensitivity, -dy * 0.0035 * this.touchLookSensitivity);
        } else {
          e.preventDefault();
          this.yaw -= dx * 0.0052 * this.touchLookSensitivity;
          this.pitch = THREE.MathUtils.clamp(
            this.pitch - dy * 0.0048 * this.touchLookSensitivity,
            -1.25,
            1.25,
          );
        }
        break;
      }
    }
  };

  private onTouchEnd = (e: TouchEvent) => {
    if (this.lookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.lookTouchId) {
        this.lookTouchId = null;
        this.titleTouchAxis = 'none';
        break;
      }
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    this.heldKeys.add(e.code);

    if (e.code === 'KeyV') {
      this.callbacks.onPushToTalkChange(true);
    }

    if (this.mode !== 'playing') return;

    if (this.cctvOpen) {
      if ((e.code === 'Escape' || e.code === 'KeyE') && !e.repeat) {
        this.closeCctv();
      } else if (e.code === 'KeyQ' && !e.repeat) {
        this.selectCctvCamera(this.cctvCameraIndex - 1);
      } else if (e.code === 'KeyR' && !e.repeat) {
        this.selectCctvCamera(this.cctvCameraIndex + 1);
      } else if (e.code === 'KeyN' && !e.repeat) {
        this.toggleCctvNightVision();
      } else if (!e.repeat && e.code.startsWith('Digit')) {
        const digit = Number(e.code.replace('Digit', ''));
        if (digit >= 1 && digit <= CCTV_CAMERAS.length) {
          this.selectCctvCamera(digit - 1);
        }
      }
      return;
    }

    if (e.code === 'KeyF' && !e.repeat) {
      if (this.battery > 0) {
        this.flashlightOn = !this.flashlightOn;
        this.audio.playClick(this.flashlightOn ? 1350 : 880);
      }
    } else if (e.code === 'KeyE' && !e.repeat) {
      this.tryInteract();
    } else if (e.code === 'Escape' && !e.repeat) {
      this.callbacks.onTogglePause();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.heldKeys.delete(e.code);
    if (e.code === 'KeyV') {
      this.callbacks.onPushToTalkChange(false);
    }
  };

  private getNearestInteraction(): {
    label: string;
    action: () => void;
  } | null {
    if (this.hiding) {
      return {
        label: '[E] Exit Locker',
        action: () => {
          this.hiding = false;
          this.playerX = this.hidingSavedPos.x;
          this.playerZ = this.hidingSavedPos.z;
          this.audio.playDoorSlam();
        },
      };
    }

    if (this.downed) return null;

    // Check downed teammates in multiplayer first
    for (const [id, entry] of this.remoteSurvivors) {
      if (entry.state.downed && entry.state.alive) {
        const d = Math.hypot(entry.state.x - this.playerX, entry.state.z - this.playerZ);
        if (d < 2.6) {
          return {
            label: `[E] Revive ${entry.state.name}`,
            action: () => {
              this.callbacks.onReviveTeammate(id);
              this.matchCredits += this.isPremium ? 150 : 75;
              this.audio.playPickup('utility');
            },
          };
        }
      }
    }

    let bestDist = 2.65;
    let best: { label: string; action: () => void } | null = null;

    for (const item of this.world.interactables) {
      if (item.collected) continue;
      const d = Math.hypot(item.x - this.playerX, item.z - this.playerZ);
      if (d > bestDist) continue;

      if (item.kind === 'fuse' || item.kind === 'coin' || item.kind === 'battery' || item.kind === 'syringe') {
        const pickupKind = item.kind;
        bestDist = d;
        best = {
          label: `[E] Collect ${item.label}`,
          action: () => {
            item.collected = true;
            item.mesh.visible = false;
            const mul = this.isPremium ? 2 : 1;
            let earned = 0;
            if (pickupKind === 'fuse') {
              if (!this.isMultiplayer) {
                this.fusesCollected = Math.min(5, this.fusesCollected + 1);
                this.updateBreakerLeds();
              }
              earned = 50 * mul;
              this.audio.playPickup('fuse');
              this.triggerBanner(`POWER FUSE SECURED (${Math.min(5, this.fusesCollected + (this.isMultiplayer ? 1 : 0))}/5)`, 2.2);
            } else if (pickupKind === 'coin') {
              earned = 25 * mul;
              this.audio.playPickup('coin');
            } else if (pickupKind === 'battery') {
              this.battery = Math.min(this.maxBattery, this.battery + 45);
              earned = 10 * mul;
              this.audio.playPickup('utility');
            } else if (pickupKind === 'syringe') {
              this.stamina = this.maxStamina;
              this.health = Math.min(this.maxHealth, this.health + 1);
              this.sanity = Math.min(this.maxSanity, this.sanity + 35);
              earned = 10 * mul;
              this.audio.playPickup('utility');
              this.triggerBanner('ADRENALINE SYRINGE · +1 HP & +35% SANITY', 2.0);
            }
            this.matchCredits += earned;
            this.callbacks.onCollectItem(item.id, pickupKind, earned);
          },
        };
      } else if (item.kind === 'locker') {
        bestDist = d;
        best = {
          label: '[E] Hide Inside Locker',
          action: () => {
            this.hidingSavedPos = { x: this.playerX, z: this.playerZ };
            this.hiding = true;
            this.flashlightOn = false;
            this.playerX = item.x;
            this.playerZ = item.z;
            this.yaw = item.facingYaw || 0;
            this.audio.playDoorSlam();
          },
        };
      } else if (item.kind === 'breaker') {
        bestDist = d;
        best = {
          label: this.powerRestored
            ? 'Main Power Online'
            : this.fusesCollected >= 5
              ? '[E] Activate Main Breaker'
              : `Main Breaker (${this.fusesCollected}/5 Fuses Needed)`,
          action: () => {
            if (this.fusesCollected >= 5 && !this.powerRestored) {
              if (this.isMultiplayer) {
                this.callbacks.onActivateBreaker();
              } else {
                this.applyPowerRestored();
              }
              this.matchCredits += this.isPremium ? 200 : 100;
            }
          },
        };
      } else if (item.kind === 'monitor') {
        const camIdx = item.defaultCamIdx ?? 0;
        const monLabel = item.label;
        bestDist = d;
        best = {
          label: `[E] Access ${monLabel}`,
          action: () => {
            this.cctvOpen = true;
            this.cctvCameraIndex = camIdx;
            this.cctvMonitorLabel = monLabel;
            this.cctvPanYaw = 0;
            this.cctvTiltPitch = 0;
            if (document.pointerLockElement === this.renderer.domElement) {
              document.exitPointerLock();
            }
            this.audio.playClick(1180);
            this.emitHud();
          },
        };
      } else if (item.kind === 'gate') {
        bestDist = d;
        best = {
          label: this.powerRestored
            ? '[E] Escape Blackwood Asylum'
            : 'Sanctum Exit Locked (Restore Breaker First)',
          action: () => {
            if (this.powerRestored) {
              const escapeBonus = this.isPremium ? 500 : 250;
              this.matchCredits += escapeBonus;
              this.mode = 'ended';
              if (document.pointerLockElement === this.renderer.domElement) {
                document.exitPointerLock();
              }
              this.callbacks.onGameOver(true, this.matchCredits);
            }
          },
        };
      }
    }

    return best;
  }

  private tryInteract() {
    const nearest = this.getNearestInteraction();
    if (nearest) {
      nearest.action();
    }
  }

  private canOccupy(x: number, z: number, radius = 0.42): boolean {
    const offsets = [
      [radius, radius],
      [-radius, radius],
      [radius, -radius],
      [-radius, -radius],
    ];
    for (const [ox, oz] of offsets) {
      const { col, row } = worldToGrid(x + ox, z + oz);
      if (col < 0 || col >= MAP_COLS || row < 0 || row >= MAP_ROWS) return false;
      if (isWallCell(col, row)) return false;
    }
    return true;
  }

  private updateSoloStalker(dt: number) {
    const s = this.soloStalker;
    s.lungeCooldown = Math.max(0, s.lungeCooldown - dt);
    s.ambientScareTimer -= dt;
    if (s.ambientScareTimer <= 0) {
      s.ambientScareTimer = 22 + Math.random() * 18;
      if (Math.random() < 0.55) {
        this.triggerHallucinationScare();
      } else {
        this.lightCutTimer = 3.0;
        this.audio.playDoorSlam();
      }
    }

    const distToPlayer = Math.hypot(this.playerX - s.x, this.playerZ - s.z);
    const crouching = this.heldKeys.has('KeyC');
    let detectRange = 16.5;
    if (this.flashlightOn) detectRange += 6.5 * this.stealthFactor;
    if (crouching) detectRange *= 0.6;
    if (this.powerRestored) detectRange += 4.5;

    let targetX = s.x;
    let targetZ = s.z;
    let speed = 2.65;

    if (!this.hiding && distToPlayer < detectRange) {
      s.mode = distToPlayer < 2.1 ? 'lunge' : 'chase';
      targetX = this.playerX;
      targetZ = this.playerZ;
      speed = this.powerRestored ? 5.2 : 4.45;
      if (distToPlayer < 1.85 && s.lungeCooldown <= 0) {
        s.lungeCooldown = 4.2;
        this.applyStalkerHit();
      }
    } else {
      s.mode = 'patrol';
      const wp = STALKER_PATROL_CELLS[s.waypointIdx % STALKER_PATROL_CELLS.length];
      const wpW = gridToWorld(wp.col, wp.row);
      targetX = wpW.x;
      targetZ = wpW.z;
      if (Math.hypot(targetX - s.x, targetZ - s.z) < 0.85) {
        s.waypointIdx = (s.waypointIdx + 1) % STALKER_PATROL_CELLS.length;
      }
    }

    const dx = targetX - s.x;
    const dz = targetZ - s.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.05) {
      const nx = dx / d;
      const nz = dz / d;
      const step = Math.min(d, speed * dt);
      let moved = false;
      if (this.canOccupy(s.x + nx * step, s.z, 0.42)) {
        s.x += nx * step;
        moved = true;
      }
      if (this.canOccupy(s.x, s.z + nz * step, 0.42)) {
        s.z += nz * step;
        moved = true;
      }
      if (!moved && s.mode === 'patrol') {
        s.waypointIdx = (s.waypointIdx + 1) % STALKER_PATROL_CELLS.length;
      }
      s.yaw = Math.atan2(nx, nz);
    }

    this.stalkerRig.group.position.set(s.x, 0, s.z);
    this.stalkerRig.group.rotation.y = s.yaw;
    this.stalkerRig.update(this.elapsed, s.mode, true);
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;

      const now = performance.now();
      const rawDt = (now - this.lastTime) / 1000;
      this.lastTime = now;

      // Skip GPU work while tab is hidden or paused/ended modal is covering viewport
      if (document.hidden || this.mode === 'paused' || this.mode === 'ended') {
        this.frameId = requestAnimationFrame(tick);
        return;
      }

      const dt = Math.min(rawDt, 0.05);

      // Adaptive performance scaling when quality === 'auto'
      if (!this.isSoftwareGl && this.quality === 'auto' && rawDt > 0 && rawDt < 0.5) {
        this.frameTimeSum += rawDt;
        this.frameTimeCount++;
        if (this.frameTimeCount >= 30) {
          const avg = this.frameTimeSum / this.frameTimeCount;
          this.frameTimeSum = 0;
          this.frameTimeCount = 0;
          if (avg > 0.032) {
            this.highFpsStreak = 0;
            this.lowFpsStrikes++;
            if (this.lowFpsStrikes >= 2 && this.adaptiveLevel > 0) {
              this.adaptiveLevel = (this.adaptiveLevel - 1) as 0 | 1 | 2;
              this.lowFpsStrikes = 0;
              this.applyQualityTier();
            }
          } else if (avg < 0.019) {
            this.lowFpsStrikes = 0;
            this.highFpsStreak++;
            if (this.highFpsStreak >= 6 && this.adaptiveLevel < 2) {
              this.adaptiveLevel = (this.adaptiveLevel + 1) as 0 | 1 | 2;
              this.highFpsStreak = 0;
              this.applyQualityTier();
            }
          } else {
            this.lowFpsStrikes = 0;
            this.highFpsStreak = 0;
          }
        }
      }

      if (this.hitstopTimer > 0) {
        this.hitstopTimer -= dt;
      } else {
        this.elapsed += dt;
        this.stepSimulation(dt);
      }

      if (this.isSoftwareGl || !this.composer) {
        this.renderer.render(this.scene, this.camera);
      } else {
        this.composer.render();
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    this.frameId = requestAnimationFrame(tick);
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private stepSimulation(dt: number) {
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 1.4);
    this.scareFlash = Math.max(0, this.scareFlash - dt * 1.8);
    this.lightCutTimer = Math.max(0, this.lightCutTimer - dt);

    if (this.scareBannerTimer > 0) {
      this.scareBannerTimer -= dt;
      if (this.scareBannerTimer <= 0) this.jumpScareBanner = null;
    }

    if (this.hallucinationTimer > 0) {
      this.hallucinationTimer -= dt;
      if (this.hallucinationTimer <= 0) {
        this.hallucinationRig.group.visible = false;
      } else {
        if (this.hallucinationStyle === 'surge') {
          this.hallucinationRig.group.position.x += this.hallucinationDirX * 4.8 * dt;
          this.hallucinationRig.group.position.z += this.hallucinationDirZ * 4.8 * dt;
        }
        this.hallucinationRig.group.lookAt(this.playerX, 0, this.playerZ);
        this.hallucinationRig.update(this.elapsed, 'lunge', true);
      }
    }

    // Animate spinning floating pickups (cached child reference — zero tree traversal)
    for (const item of this.world.interactables) {
      if (item.collected || !item.floatingChild) continue;
      item.floatingChild.rotation.y = this.elapsed * 1.6;
      item.floatingChild.position.y = 0.88 + Math.sin(this.elapsed * 2.5 + item.x) * 0.06;
    }

    // Animate Exit Gate opening when power is restored
    if (this.powerRestored && this.gateOpenAnim < 1) {
      this.gateOpenAnim = Math.min(1, this.gateOpenAnim + dt * 0.8);
      this.world.exitGateLeft.rotation.y = -this.gateOpenAnim * (Math.PI * 0.45);
      this.world.exitGateRight.rotation.y = this.gateOpenAnim * (Math.PI * 0.45);
    }

    // Flickering realistic corridor lights
    for (const fl of this.world.flickerLights) {
      if (this.lightCutTimer > 0) {
        fl.light.intensity = 0;
        fl.bulbMat.emissiveIntensity = 0.05;
      } else if (fl.isEmergency) {
        const pulse = 0.45 + 0.55 * Math.sin(this.elapsed * 4.5 + fl.phase);
        fl.light.intensity = fl.baseIntensity * (this.powerRestored ? 1.25 : 0.75) * pulse;
        fl.bulbMat.emissiveIntensity = 1.8 * pulse;
      } else {
        const noise =
          Math.sin(this.elapsed * 23 + fl.phase) *
          Math.sin(this.elapsed * 7.3 + fl.phase) *
          Math.cos(this.elapsed * 3.1);
        const flicker = noise > 0.65 ? 0.12 : 1.0;
        fl.light.intensity = fl.baseIntensity * flicker * (this.powerRestored ? 1.35 : 1.0);
        fl.bulbMat.emissiveIntensity = 1.1 * flicker;
      }
    }

    // Animate Ceiling CCTV Patrol Cameras (only mutate LED materials on active-index change)
    const activeLedIdx = this.cctvOpen ? this.cctvCameraIndex : -1;
    const ledChanged = activeLedIdx !== this.lastActiveCctvLedIdx;
    if (ledChanged) this.lastActiveCctvLedIdx = activeLedIdx;

    for (let idx = 0; idx < this.world.cctvRigHeads.length; idx++) {
      const rig = this.world.cctvRigHeads[idx];
      if (idx === activeLedIdx) {
        rig.head.rotation.y = rig.baseYaw + this.cctvPanYaw;
        if (ledChanged) {
          rig.ledMat.color.setHex(0x10b981);
          rig.ledMat.emissive.setHex(0x10b981);
        }
      } else {
        rig.head.rotation.y = rig.baseYaw + Math.sin(this.elapsed * 0.65 + idx * 1.4) * 0.28;
        if (ledChanged) {
          rig.ledMat.color.setHex(0xef4444);
          rig.ledMat.emissive.setHex(0xdc2626);
        }
      }
    }

    if (this.mode === 'title') {
      // Title Screen: frame the selected 3D Human Survivor on the right side over the receding corridor
      this.titleShowcaseRig.group.visible = true;
      this.selfCctvRig.group.visible = false;
      this.setTitleLightsAttached(true);
      this.titleKeyLight.intensity = 28;
      this.titleRimLight.intensity = 7.5;
      this.cctvIrLight.intensity = 0;

      if (Math.abs(this.camera.fov - 50) > 0.2) {
        this.currentFov = 50;
        this.camera.fov = 50;
        this.camera.updateProjectionMatrix();
      }
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.density = 0.055;
      }

      this.camera.position.set(0.08, 1.16, 7.05);
      this.camera.rotation.set(-0.045, -0.095, 0);

      this.titleShowcaseRig.group.position.set(1.12, 0, 4.0);
      this.titleShowcaseRig.group.rotation.y =
        -0.36 + this.titleShowcaseSpin + Math.sin(this.elapsed * 0.52) * 0.22;
      this.titleShowcaseRig.updateState(this.elapsed, false, false, true, false, false, true);

      this.flashlight.position.copy(this.camera.position);
      this.flashlightTarget.position.set(-0.2, 1.1, -6.0);
      this.flashlight.intensity = 10;

      this.stalkerRig.group.position.set(-0.25, 0, -5.5);
      this.stalkerRig.group.rotation.y = 0.08;
      this.stalkerRig.update(this.elapsed, 'patrol', false);
      return;
    }

    this.titleShowcaseRig.group.visible = false;
    this.setTitleLightsAttached(false);

    if (this.mode !== 'playing') {
      this.selfCctvRig.group.visible = false;
      return;
    }

    const crouching = this.heldKeys.has('KeyC') || this.touchCrouch;
    let moving = false;
    let sprinting = false;

    if (this.cctvOpen) {
      // Keyboard / touch pad pans & tilts the remote CCTV camera
      let panYawDelta = 0;
      let panPitchDelta = 0;
      if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) panYawDelta += 1;
      if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) panYawDelta -= 1;
      if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) panPitchDelta += 1;
      if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) panPitchDelta -= 1;
      panYawDelta -= this.touchMoveX;
      panPitchDelta += this.touchMoveY;
      if (panYawDelta !== 0 || panPitchDelta !== 0) {
        this.panCctv(panYawDelta * 1.15 * dt, panPitchDelta * 0.7 * dt);
      }
    } else {
      // Keyboard turn fallback (ArrowLeft / ArrowRight)
      if (this.heldKeys.has('ArrowLeft')) this.yaw += 1.9 * dt;
      if (this.heldKeys.has('ArrowRight')) this.yaw -= 1.9 * dt;

      this.smoothYaw = THREE.MathUtils.damp(this.smoothYaw, this.yaw, 24, dt);
      this.smoothPitch = THREE.MathUtils.damp(this.smoothPitch, this.pitch, 24, dt);

      if (!this.hiding && !this.downed) {
        let fwd = this.touchMoveY;
        let strafe = this.touchMoveX;
        if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) fwd += 1;
        if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) fwd -= 1;
        if (this.heldKeys.has('KeyA')) strafe -= 1;
        if (this.heldKeys.has('KeyD')) strafe += 1;

        if (Math.abs(fwd) > 0.08 || Math.abs(strafe) > 0.08) {
          moving = true;
          const wantsSprint =
            (this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight') || this.touchSprint) && !crouching;
          if (wantsSprint && this.stamina > 2) {
            sprinting = true;
            this.stamina = Math.max(0, this.stamina - 22 * dt);
          }
          const analogScale = Math.min(1, Math.hypot(fwd, strafe));
          const moveSpeed = (sprinting ? 6.2 : crouching ? 2.15 : 3.85) * analogScale;
          const len = Math.hypot(fwd, strafe);
          const nf = fwd / len;
          const ns = strafe / len;

          const sinY = Math.sin(this.smoothYaw);
          const cosY = Math.cos(this.smoothYaw);
          const vx = (-sinY * nf + cosY * ns) * moveSpeed * dt;
          const vz = (-cosY * nf - sinY * ns) * moveSpeed * dt;

          if (this.canOccupy(this.playerX + vx, this.playerZ)) {
            this.playerX += vx;
          }
          if (this.canOccupy(this.playerX, this.playerZ + vz)) {
            this.playerZ += vz;
          }
          this.audio.playFootstep(sprinting);
        }
      }
    }

    if (!sprinting) {
      this.stamina = Math.min(this.maxStamina, this.stamina + 14 * dt);
    }

    if (this.downed) {
      this.downedTimer -= dt;
      if (this.downedTimer <= 0) {
        this.mode = 'ended';
        this.callbacks.onGameOver(false, this.matchCredits);
        return;
      }
    }

    // Target eye height + head bob
    const targetEyeY = this.downed ? 0.55 : crouching ? 1.08 : 1.65;
    const bob = moving && !this.hiding ? Math.sin(this.elapsed * (sprinting ? 13 : 8.5)) * 0.045 : 0;
    this.playerY = THREE.MathUtils.damp(this.playerY, targetEyeY + bob, 14, dt);

    const shakeX = (Math.random() - 0.5) * this.shakeIntensity * 0.25;
    const shakeY = (Math.random() - 0.5) * this.shakeIntensity * 0.25;

    if (!this.cctvOpen) {
      this.camera.position.set(this.playerX + shakeX, this.playerY + shakeY, this.playerZ);
      this.camera.rotation.set(this.smoothPitch, this.smoothYaw, 0);
    }

    // Battery & Flashlight Flicker near Stalker
    if (this.flashlightOn && !this.hiding && !this.downed) {
      this.battery = Math.max(0, this.battery - 1.35 * this.drainRate * dt);
      if (this.battery <= 0) {
        this.flashlightOn = false;
        this.audio.playClick(760);
      }
    }

    // Stalker Update (Solo vs Multiplayer Sync)
    if (this.isMultiplayer) {
      if (this.remoteStalkerTarget) {
        this.stalkerRig.group.position.x = THREE.MathUtils.damp(
          this.stalkerRig.group.position.x,
          this.remoteStalkerTarget.x,
          9,
          dt,
        );
        this.stalkerRig.group.position.z = THREE.MathUtils.damp(
          this.stalkerRig.group.position.z,
          this.remoteStalkerTarget.z,
          9,
          dt,
        );
        this.stalkerRig.group.rotation.y = this.remoteStalkerTarget.yaw;
        this.stalkerRig.update(this.elapsed, this.remoteStalkerTarget.mode, true);
      }
    } else {
      this.updateSoloStalker(dt);
    }

    // Update remote survivor animations
    for (const entry of this.remoteSurvivors.values()) {
      entry.rig.updateState(
        this.elapsed,
        true,
        entry.state.crouching,
        entry.state.flashlightOn,
        entry.state.speaking,
        entry.state.downed,
      );
    }

    const stalkerDist = Math.hypot(
      this.stalkerRig.group.position.x - this.playerX,
      this.stalkerRig.group.position.z - this.playerZ,
    );
    const dread = THREE.MathUtils.clamp(1 - stalkerDist / 18, 0, 1);
    const insanity = this.updateSanityAndHallucinations(dt, dread);

    if (this.cctvOpen) {
      // Render player's own 3D human character at the monitor when watching security cameras
      this.selfCctvRig.group.visible = !this.hiding;
      this.selfCctvRig.group.position.set(this.playerX, 0, this.playerZ);
      this.selfCctvRig.group.rotation.y = this.smoothYaw + Math.PI;
      this.selfCctvRig.updateState(this.elapsed, false, crouching, this.flashlightOn, false, this.downed);

      // Position main viewport camera at the selected ceiling CCTV node
      const camDef = CCTV_CAMERAS[this.cctvCameraIndex] || CCTV_CAMERAS[0];
      const camWorld = gridToWorld(camDef.col, camDef.row);
      const camYaw = camDef.lookYaw + this.cctvPanYaw;
      const camPitch = -0.34 + this.cctvTiltPitch;
      this.camera.position.set(camWorld.x, 3.38, camWorld.z);
      this.camera.rotation.set(camPitch, camYaw, 0);
      if (Math.abs(this.camera.fov - 80) > 0.2) {
        this.currentFov = 80;
        this.camera.fov = 80;
        this.camera.updateProjectionMatrix();
      }
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.density = 0.032;
      }

      this.cctvIrLight.position.set(camWorld.x, 3.32, camWorld.z);
      _v2.set(0, 0, -12).applyEuler(this.camera.rotation).add(this.camera.position);
      this.cctvIrTarget.position.copy(_v2);
      this.cctvIrLight.intensity = this.cctvNightVision && this.lightCutTimer <= 0 ? 44 : 12;
      this.flashlight.intensity = 0;

      if (stalkerDist < 6.5 && this.scareBannerTimer <= 0) {
        this.triggerBanner('WARNING · HOLLOW WARDEN NEAR YOUR TERMINAL', 1.6);
      }
    } else {
      this.selfCctvRig.group.visible = false;
      this.cctvIrLight.intensity = 0;
      const tiltZ =
        insanity > 0.1
          ? Math.sin(this.elapsed * 1.45) * insanity * 0.032 +
            (this.hallucinationTimer > 0 ? Math.sin(this.elapsed * 26) * 0.028 : 0)
          : 0;
      this.camera.rotation.z = tiltZ;

      // Smoothly damped handheld flashlight rig
      _v1.set(0.24, -0.18, -0.25).applyEuler(this.camera.rotation).add(this.camera.position);
      this.flashlight.position.lerp(_v1, 1 - Math.exp(-22 * dt));
      _v2.set(0, 0, -10).applyEuler(this.camera.rotation).add(this.camera.position);
      this.flashlightTarget.position.lerp(_v2, 1 - Math.exp(-18 * dt));

      const baseInt = this.flashlightBaseIntensity;
      if (!this.flashlightOn || this.hiding || this.downed) {
        this.flashlight.intensity = 0;
      } else {
        // EMF flicker when Stalker is close, sanity is fractured, or battery < 18%
        const lowBatFlicker = this.battery < 18 && Math.sin(this.elapsed * 31) > 0.35 ? 0.25 : 1;
        const emfFlicker = dread > 0.45 && Math.sin(this.elapsed * 42) > 0.55 ? 0.18 : 1;
        const sanityFlicker =
          insanity > 0.55 && Math.sin(this.elapsed * 37) * Math.cos(this.elapsed * 13) > 0.68
            ? 0.28
            : 1;
        this.flashlight.intensity = baseInt * lowBatFlicker * emfFlicker * sanityFlicker;
      }

      // Live CRT patrol feed preview on nearest hallway monitor (Medium/High GPU only, shadow-free, throttled)
      if (!this.isSoftwareGl && this.monitorRenderTarget && this.getEffectiveTier() >= 1) {
        this.monitorPreviewTimer += dt;
        const interval = this.getEffectiveTier() >= 2 ? 0.35 : 0.6;
        if (this.monitorPreviewTimer >= interval) {
          this.monitorPreviewTimer = 0;
          let nearestScreen = null as (typeof this.world.monitorScreens)[number] | null;
          let nearestDist = 8.5;
          for (const ms of this.world.monitorScreens) {
            const d = Math.hypot(ms.x - this.playerX, ms.z - this.playerZ);
            if (d < nearestDist) {
              nearestDist = d;
              nearestScreen = ms;
            }
          }

          if (this.activePreviewMonitor && this.activePreviewMonitor !== nearestScreen) {
            this.activePreviewMonitor.material.map = this.activePreviewMonitor.fallbackTexture;
            this.activePreviewMonitor.material.emissiveMap = this.activePreviewMonitor.fallbackTexture;
            this.activePreviewMonitor = null;
          }

          if (nearestScreen) {
            const camDef = CCTV_CAMERAS[nearestScreen.defaultCamIdx] || CCTV_CAMERAS[0];
            const camW = gridToWorld(camDef.col, camDef.row);
            this.previewCamera.position.set(camW.x, 3.38, camW.z);
            this.previewCamera.rotation.set(-0.34, camDef.lookYaw + Math.sin(this.elapsed * 0.5) * 0.2, 0);

            this.cctvIrLight.position.set(camW.x, 3.32, camW.z);
            _v2.set(0, 0, -12).applyEuler(this.previewCamera.rotation).add(this.previewCamera.position);
            this.cctvIrTarget.position.copy(_v2);
            this.cctvIrLight.intensity = 34;

            const prevShadowUpdate = this.renderer.shadowMap.autoUpdate;
            this.renderer.shadowMap.autoUpdate = false;
            this.renderer.setRenderTarget(this.monitorRenderTarget);
            this.renderer.render(this.scene, this.previewCamera);
            this.renderer.setRenderTarget(null);
            this.renderer.shadowMap.autoUpdate = prevShadowUpdate;
            this.cctvIrLight.intensity = 0;

            if (this.activePreviewMonitor !== nearestScreen) {
              nearestScreen.material.map = this.monitorRenderTarget.texture;
              nearestScreen.material.emissiveMap = this.monitorRenderTarget.texture;
              this.activePreviewMonitor = nearestScreen;
            }
          }
        }
      }
    }

    this.audio.updateProximityDread(Math.min(stalkerDist, 20 - insanity * 11));

    if (this.horrorPass) {
      this.horrorPass.uniforms.time.value = this.elapsed;
      this.horrorPass.uniforms.dread.value = dread;
      this.horrorPass.uniforms.scareFlash.value = this.scareFlash;
      this.horrorPass.uniforms.cctvMode.value = this.cctvOpen ? 1 : 0;
    }

    // Periodic HUD snapshot (10Hz so React never slows down the 3D render loop)
    this.hudSyncTimer += dt;
    if (this.hudSyncTimer >= 0.1) {
      this.hudSyncTimer = 0;
      this.emitHud(dread);
    }

    // Periodic Multiplayer state emission (15Hz)
    if (this.isMultiplayer) {
      this.netSyncTimer += dt;
      if (this.netSyncTimer >= 0.066) {
        this.netSyncTimer = 0;
        this.callbacks.onLocalStateSync({
          x: this.playerX,
          y: this.playerY,
          z: this.playerZ,
          yaw: this.smoothYaw,
          pitch: this.smoothPitch,
          crouching,
          flashlightOn: this.flashlightOn,
          hiding: this.hiding,
          alive: this.health > 0 || this.downed,
          downed: this.downed,
          escaped: false,
          speaking: false,
          flashlightId: this.flashlightId,
          outfitId: this.outfitId,
          characterId: this.characterId,
        });
      }
    }
  }

  private emitHud(dreadLevel = 0) {
    const rawPrompt =
      this.mode === 'playing' && !this.cctvOpen
        ? this.getNearestInteraction()?.label || null
        : null;
    const prompt =
      rawPrompt && this.touchControlsMode
        ? rawPrompt.replace('[E] ', 'Tap Use · ')
        : rawPrompt;

    const detectedIndices: number[] = [];
    const sx = this.stalkerRig.group.position.x;
    const sz = this.stalkerRig.group.position.z;
    if (this.cctvOpen) {
      CCTV_CAMERAS.forEach((cam, idx) => {
        const cw = gridToWorld(cam.col, cam.row);
        if (Math.hypot(sx - cw.x, sz - cw.z) < 13.5) {
          detectedIndices.push(idx);
        }
      });
    }

    this.callbacks.onHudUpdate({
      health: this.health,
      maxHealth: this.maxHealth,
      stamina: Math.round(this.stamina),
      battery: Math.round(this.battery),
      sanity: Math.round(this.sanity),
      maxSanity: this.maxSanity,
      inDarkness: this.inDarkness,
      hallucinating: this.hallucinationTimer > 0,
      flashlightOn: this.flashlightOn,
      fusesCollected: this.fusesCollected,
      powerRestored: this.powerRestored,
      matchCredits: this.matchCredits,
      hiding: this.hiding,
      downed: this.downed,
      cctvOpen: this.cctvOpen,
      cctvCameraIndex: this.cctvCameraIndex,
      cctvMonitorLabel: this.cctvMonitorLabel,
      cctvNightVision: this.cctvNightVision,
      cctvWardenDetectedCamIndices: detectedIndices,
      cctvWardenX: this.cctvOpen && detectedIndices.length > 0 ? sx : null,
      cctvWardenZ: this.cctvOpen && detectedIndices.length > 0 ? sz : null,
      promptText: prompt,
      dreadLevel,
      jumpScareBanner: this.jumpScareBanner,
      pointerLocked: this.pointerLocked,
      crouching: this.heldKeys.has('KeyC') || this.touchCrouch,
      playerX: this.playerX,
      playerZ: this.playerZ,
    });
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    const el = this.renderer.domElement;
    el.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    el.removeEventListener('touchstart', this.onTouchStart);
    el.removeEventListener('touchmove', this.onTouchMove);
    el.removeEventListener('touchend', this.onTouchEnd);
    el.removeEventListener('touchcancel', this.onTouchEnd);

    this.monitorRenderTarget?.dispose();
    this.remoteSurvivors.forEach((entry) => entry.rig.dispose());
    this.remoteSurvivors.clear();
    this.titleShowcaseRig.dispose();
    this.selfCctvRig.dispose();
    this.world.dispose();
    this.audio.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    if (el.parentNode) el.parentNode.removeChild(el);
  }
}
