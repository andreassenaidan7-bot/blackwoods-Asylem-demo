import * as THREE from 'three';
import {
  ASYLUM_GRID,
  BREAKER_CELL,
  CCTV_CAMERAS,
  CELL_SIZE,
  EXIT_GATE_CELL,
  LOCKER_CELLS,
  MAP_COLS,
  MAP_ROWS,
  PLAYABLE_CHARACTERS,
  SECURITY_MONITORS,
  SHOP_ITEMS,
  WALL_HEIGHT,
  WORLD_ITEMS,
  gridToWorld,
} from '../shared/gameData';
import {
  createBloodDecalTexture,
  createCctvStandbyTexture,
  createCeilingTextures,
  createFloorTextures,
  createMetalTextures,
  createWallTextures,
} from './textures';

export interface FlickerLightEntry {
  light: THREE.PointLight;
  bulbMat: THREE.MeshStandardMaterial;
  baseIntensity: number;
  phase: number;
  isEmergency: boolean;
  x: number;
  z: number;
}

export interface WorldInteractable {
  id: string;
  kind: 'fuse' | 'coin' | 'battery' | 'syringe' | 'locker' | 'breaker' | 'gate' | 'monitor';
  label: string;
  mesh: THREE.Group;
  floatingChild?: THREE.Object3D;
  x: number;
  z: number;
  facingYaw?: number;
  defaultCamIdx?: number;
  collected?: boolean;
}

export interface MonitorScreenEntry {
  id: string;
  x: number;
  z: number;
  defaultCamIdx: number;
  material: THREE.MeshStandardMaterial;
  fallbackTexture: THREE.Texture;
}

export interface CctvRigHeadEntry {
  head: THREE.Group;
  baseYaw: number;
  ledMat: THREE.MeshStandardMaterial;
}

export interface BuiltAsylumWorld {
  root: THREE.Group;
  flickerLights: FlickerLightEntry[];
  interactables: WorldInteractable[];
  breakerLeds: THREE.MeshStandardMaterial[];
  monitorScreens: MonitorScreenEntry[];
  cctvRigHeads: CctvRigHeadEntry[];
  exitGateLeft: THREE.Group;
  exitGateRight: THREE.Group;
  gateBeaconLight: THREE.PointLight;
  gateBeaconMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export function buildAsylumWorld(
  scene: THREE.Scene,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): BuiltAsylumWorld {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const aniso = Math.min(maxAnisotropy, 4);
  const wallTex = createWallTextures(aniso);
  const floorTex = createFloorTextures(aniso);
  const ceilTex = createCeilingTextures(aniso);
  const metalTex = createMetalTextures(aniso, '#383d42', true);
  const darkMetalTex = createMetalTextures(aniso, '#1d2024', true);
  const bloodTex = createBloodDecalTexture();

  [wallTex, floorTex, ceilTex, metalTex, darkMetalTex].forEach((set) => {
    disposables.push(set.map, set.normalMap, set.roughnessMap);
  });
  disposables.push(bloodTex);

  const wallMat = new THREE.MeshStandardMaterial({
    map: wallTex.map,
    normalMap: wallTex.normalMap,
    roughnessMap: wallTex.roughnessMap,
    roughness: 0.92,
    metalness: 0.06,
  });

  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex.map,
    normalMap: floorTex.normalMap,
    roughnessMap: floorTex.roughnessMap,
    roughness: 0.85,
    metalness: 0.08,
  });

  const ceilMat = new THREE.MeshStandardMaterial({
    map: ceilTex.map,
    normalMap: ceilTex.normalMap,
    roughnessMap: ceilTex.roughnessMap,
    roughness: 0.95,
    metalness: 0.1,
  });

  const rustMetalMat = new THREE.MeshStandardMaterial({
    map: metalTex.map,
    normalMap: metalTex.normalMap,
    roughnessMap: metalTex.roughnessMap,
    roughness: 0.62,
    metalness: 0.78,
  });

  const darkIronMat = new THREE.MeshStandardMaterial({
    map: darkMetalTex.map,
    normalMap: darkMetalTex.normalMap,
    roughnessMap: darkMetalTex.roughnessMap,
    roughness: 0.55,
    metalness: 0.85,
  });

  const trimWoodMat = new THREE.MeshStandardMaterial({
    color: 0x2b1e16,
    roughness: 0.86,
    metalness: 0.04,
  });

  disposables.push(wallMat, floorMat, ceilMat, rustMetalMat, darkIronMat, trimWoodMat);

  // Floor & Ceiling spans
  const totalW = MAP_COLS * CELL_SIZE;
  const totalH = MAP_ROWS * CELL_SIZE;

  const floorGeo = new THREE.PlaneGeometry(totalW, totalH);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.receiveShadow = true;
  root.add(floorMesh);

  const ceilGeo = new THREE.PlaneGeometry(totalW, totalH);
  ceilGeo.rotateX(Math.PI / 2);
  const ceilMesh = new THREE.Mesh(ceilGeo, ceilMat);
  ceilMesh.position.y = WALL_HEIGHT;
  root.add(ceilMesh);
  disposables.push(floorGeo, ceilGeo);

  // Instanced wall blocks & doorway lintels for crisp 60fps draw calls
  let wallCount = 0;
  let doorCount = 0;
  for (let r = 0; r < MAP_ROWS; r++) {
    for (let c = 0; c < MAP_COLS; c++) {
      const ch = ASYLUM_GRID[r][c];
      if (ch === '#') wallCount++;
      else if (ch === 'D') doorCount++;
    }
  }

  const wallGeo = new THREE.BoxGeometry(CELL_SIZE, WALL_HEIGHT, CELL_SIZE);
  const wallInst = new THREE.InstancedMesh(wallGeo, wallMat, wallCount);
  wallInst.castShadow = !isSoftwareGl;
  wallInst.receiveShadow = true;

  const lintelGeo = new THREE.BoxGeometry(CELL_SIZE, 1.15, 0.75);
  const lintelInst = new THREE.InstancedMesh(lintelGeo, wallMat, doorCount);
  lintelInst.castShadow = !isSoftwareGl;
  lintelInst.receiveShadow = true;

  const pillarGeo = new THREE.BoxGeometry(0.42, WALL_HEIGHT, 0.88);
  const pillarInst = new THREE.InstancedMesh(pillarGeo, trimWoodMat, doorCount * 2);

  const dummy = new THREE.Object3D();
  let wi = 0;
  let di = 0;
  let pi = 0;

  for (let r = 0; r < MAP_ROWS; r++) {
    for (let c = 0; c < MAP_COLS; c++) {
      const ch = ASYLUM_GRID[r][c];
      const { x, z } = gridToWorld(c, r);
      if (ch === '#') {
        dummy.position.set(x, WALL_HEIGHT / 2, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        wallInst.setMatrixAt(wi++, dummy.matrix);
      } else if (ch === 'D') {
        const horizWall = (c > 0 && ASYLUM_GRID[r][c - 1] === '#') || (c < MAP_COLS - 1 && ASYLUM_GRID[r][c + 1] === '#');
        const rotY = horizWall ? 0 : Math.PI / 2;

        dummy.position.set(x, WALL_HEIGHT - 0.575, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        lintelInst.setMatrixAt(di++, dummy.matrix);

        // Two door frame jamb pillars
        const offset = CELL_SIZE * 0.46;
        for (const side of [-1, 1]) {
          dummy.position.set(
            x + (horizWall ? side * offset : 0),
            WALL_HEIGHT / 2,
            z + (horizWall ? 0 : side * offset),
          );
          dummy.rotation.set(0, rotY, 0);
          dummy.updateMatrix();
          pillarInst.setMatrixAt(pi++, dummy.matrix);
        }
      }
    }
  }
  wallInst.instanceMatrix.needsUpdate = true;
  lintelInst.instanceMatrix.needsUpdate = true;
  pillarInst.instanceMatrix.needsUpdate = true;
  wallInst.computeBoundingSphere();
  lintelInst.computeBoundingSphere();
  pillarInst.computeBoundingSphere();
  root.add(wallInst, lintelInst, pillarInst);
  disposables.push(wallGeo, lintelGeo, pillarGeo);

  // Overhead rusty ceiling pipes running down main corridors
  const pipeGeo = new THREE.CylinderGeometry(0.08, 0.08, totalW * 0.88, 10);
  pipeGeo.rotateZ(Math.PI / 2);
  for (const row of [6, 10, 16, 19]) {
    const pos = gridToWorld(12, row);
    const pipe = new THREE.Mesh(pipeGeo, rustMetalMat);
    pipe.position.set(0, WALL_HEIGHT - 0.25, pos.z - 0.8);
    root.add(pipe);
  }
  disposables.push(pipeGeo);

  // Blood splatter floor decals (polygonOffset prevents z-fighting)
  const bloodMat = new THREE.MeshStandardMaterial({
    map: bloodTex,
    transparent: true,
    roughness: 0.18,
    metalness: 0.05,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const bloodGeo = new THREE.PlaneGeometry(2.6, 2.6);
  bloodGeo.rotateX(-Math.PI / 2);
  const bloodSpots = [
    [1, 3],
    [12, 13],
    [19, 12],
    [5, 19],
    [12, 8],
    [22, 2],
  ];
  for (const [c, r] of bloodSpots) {
    const p = gridToWorld(c, r);
    const decal = new THREE.Mesh(bloodGeo, bloodMat);
    decal.position.set(p.x, 0.02, p.z);
    decal.rotation.y = (c * 1.3 + r) % (Math.PI * 2);
    root.add(decal);
  }
  disposables.push(bloodMat, bloodGeo);

  // Flickering Caged Ceiling Lights (keep count <= 6 dynamic PointLights for 60fps PBR)
  const flickerLights: FlickerLightEntry[] = [];
  const lightPositions: Array<{ col: number; row: number; emergency: boolean }> = [
    { col: 12, row: 21, emergency: false }, // Spawn intake
    { col: 12, row: 13, emergency: true },  // Central Atrium
    { col: 4, row: 10, emergency: false },  // West Wing
    { col: 20, row: 10, emergency: false }, // East Wing
    { col: 12, row: 4, emergency: true },   // North Breaker Hall
    { col: 4, row: 19, emergency: false },  // South-West Surgical
  ];

  const fixtureMountGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.14, 12);
  const bulbGeo = new THREE.SphereGeometry(0.14, 12, 10);
  const cageGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.24, 8, 1, true);
  disposables.push(fixtureMountGeo, bulbGeo, cageGeo);

  lightPositions.forEach((lp, idx) => {
    const world = gridToWorld(lp.col, lp.row);
    const fixture = new THREE.Group();
    fixture.position.set(world.x, WALL_HEIGHT, world.z);

    const mount = new THREE.Mesh(fixtureMountGeo, darkIronMat);
    mount.position.y = -0.07;

    const bulbMat = new THREE.MeshStandardMaterial({
      color: lp.emergency ? 0xff3b30 : 0xcbd5c0,
      emissive: lp.emergency ? 0xd9261c : 0x9eb89e,
      emissiveIntensity: lp.emergency ? 1.8 : 1.1,
      roughness: 0.2,
    });
    disposables.push(bulbMat);

    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.y = -0.2;

    const cage = new THREE.Mesh(cageGeo, rustMetalMat);
    cage.position.y = -0.22;

    const pt = new THREE.PointLight(
      lp.emergency ? 0xff2e24 : 0xaec4b4,
      lp.emergency ? 4.5 : 5.5,
      15,
      1.8,
    );
    pt.position.set(0, -0.35, 0);
    pt.castShadow = false; // Flashlight handles primary crisp shadows at 60fps

    fixture.add(mount, bulb, cage, pt);
    root.add(fixture);

    flickerLights.push({
      light: pt,
      bulbMat,
      baseIntensity: lp.emergency ? 4.5 : 5.5,
      phase: idx * 1.9,
      isEmergency: lp.emergency,
      x: world.x,
      z: world.z,
    });
  });

  // Composite 3-12 part Hiding Lockers
  const interactables: WorldInteractable[] = [];
  const lockerBodyGeo = new THREE.BoxGeometry(1.1, 2.35, 0.95);
  const lockerDoorGeo = new THREE.BoxGeometry(0.98, 2.18, 0.08);
  const lockerSlitGeo = new THREE.BoxGeometry(0.64, 0.05, 0.1);
  const lockerHandleGeo = new THREE.BoxGeometry(0.06, 0.22, 0.1);
  disposables.push(lockerBodyGeo, lockerDoorGeo, lockerSlitGeo, lockerHandleGeo);

  LOCKER_CELLS.forEach((lc) => {
    const pos = gridToWorld(lc.col, lc.row);
    const locker = new THREE.Group();
    locker.position.set(pos.x, 0, pos.z);
    locker.rotation.y = lc.facingYaw;

    const body = new THREE.Mesh(lockerBodyGeo, rustMetalMat);
    body.position.y = 1.175;
    body.castShadow = !isSoftwareGl;
    body.receiveShadow = true;

    const door = new THREE.Mesh(lockerDoorGeo, darkIronMat);
    door.position.set(0, 1.175, 0.46);

    const handle = new THREE.Mesh(lockerHandleGeo, rustMetalMat);
    handle.position.set(0.36, 1.18, 0.52);

    locker.add(body, door, handle);
    for (let s = 0; s < 3; s++) {
      const slit = new THREE.Mesh(lockerSlitGeo, darkIronMat);
      slit.position.set(0, 1.85 - s * 0.11, 0.49);
      locker.add(slit);
    }

    root.add(locker);
    interactables.push({
      id: lc.id,
      kind: 'locker',
      label: 'Hide in Steel Locker',
      mesh: locker,
      x: pos.x,
      z: pos.z,
      facingYaw: lc.facingYaw,
    });
  });

  // Composite Main Circuit Breaker Cabinet
  const breakerPos = gridToWorld(BREAKER_CELL.col, BREAKER_CELL.row);
  const breakerGroup = new THREE.Group();
  breakerGroup.position.set(breakerPos.x, 0, breakerPos.z - 1.35);

  const cabGeo = new THREE.BoxGeometry(1.4, 1.9, 0.55);
  const pedGeo = new THREE.BoxGeometry(1.5, 0.3, 0.68);
  const leverArmGeo = new THREE.BoxGeometry(0.1, 0.55, 0.1);
  const ledGeo = new THREE.SphereGeometry(0.055, 8, 8);
  disposables.push(cabGeo, pedGeo, leverArmGeo, ledGeo);

  const cab = new THREE.Mesh(cabGeo, rustMetalMat);
  cab.position.y = 1.1;
  cab.castShadow = !isSoftwareGl;
  const ped = new THREE.Mesh(pedGeo, darkIronMat);
  ped.position.y = 0.15;
  const lever = new THREE.Mesh(leverArmGeo, darkIronMat);
  lever.position.set(0.45, 1.2, 0.3);
  lever.rotation.x = 0.35;
  breakerGroup.add(cab, ped, lever);

  const breakerLeds: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 5; i++) {
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0xff2222,
      emissive: 0xcc1111,
      emissiveIntensity: 2.0,
      roughness: 0.25,
    });
    disposables.push(ledMat);
    breakerLeds.push(ledMat);
    const led = new THREE.Mesh(ledGeo, ledMat);
    led.position.set(-0.4 + i * 0.18, 1.55, 0.29);
    breakerGroup.add(led);
  }
  const breakerLight = new THREE.PointLight(0xff3322, 2.2, 6, 2);
  breakerLight.position.set(0, 1.65, 0.6);
  breakerGroup.add(breakerLight);

  root.add(breakerGroup);
  interactables.push({
    id: 'main_breaker',
    kind: 'breaker',
    label: 'Restore Main Breaker',
    mesh: breakerGroup,
    x: breakerPos.x,
    z: breakerPos.z - 1.0,
  });

  // Composite Sanctum Exit Gate (South Gate)
  const gatePos = gridToWorld(EXIT_GATE_CELL.col, EXIT_GATE_CELL.row);
  const gateRoot = new THREE.Group();
  gateRoot.position.set(gatePos.x, 0, gatePos.z + 1.45);

  const exitGateLeft = new THREE.Group();
  exitGateLeft.position.set(-1.6, 0, 0);
  const exitGateRight = new THREE.Group();
  exitGateRight.position.set(1.6, 0, 0);

  const gateFrameGeo = new THREE.BoxGeometry(1.55, 0.16, 0.18);
  const gateBarGeo = new THREE.CylinderGeometry(0.045, 0.045, 3.2, 8);
  disposables.push(gateFrameGeo, gateBarGeo);

  const buildGateLeaf = (leaf: THREE.Group, dir: number) => {
    const topBar = new THREE.Mesh(gateFrameGeo, darkIronMat);
    topBar.position.set(dir * 0.78, 3.1, 0);
    const botBar = new THREE.Mesh(gateFrameGeo, darkIronMat);
    botBar.position.set(dir * 0.78, 0.15, 0);
    leaf.add(topBar, botBar);
    for (let b = 0; b < 5; b++) {
      const bar = new THREE.Mesh(gateBarGeo, rustMetalMat);
      bar.position.set(dir * (0.18 + b * 0.3), 1.65, 0);
      leaf.add(bar);
    }
  };
  buildGateLeaf(exitGateLeft, 1);
  buildGateLeaf(exitGateRight, -1);

  const gateBeaconMat = new THREE.MeshStandardMaterial({
    color: 0xff2a2a,
    emissive: 0xd91c1c,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  disposables.push(gateBeaconMat);
  const beaconMesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), gateBeaconMat);
  beaconMesh.position.set(0, 3.55, 0.1);
  const gateBeaconLight = new THREE.PointLight(0xff2a2a, 3.5, 10, 2);
  gateBeaconLight.position.set(0, 3.4, 0.4);

  gateRoot.add(exitGateLeft, exitGateRight, beaconMesh, gateBeaconLight);
  root.add(gateRoot);

  interactables.push({
    id: 'exit_gate',
    kind: 'gate',
    label: 'Sanctum Exit Gate',
    mesh: gateRoot,
    x: gatePos.x,
    z: gatePos.z + 1.0,
  });

  // World Pickups (Fuses, Coins/Relics, Batteries, Syringes) placed on weathered pedestals/crates
  const crateGeo = new THREE.BoxGeometry(0.85, 0.65, 0.85);
  const fuseTubeGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.42, 12);
  const fuseCapGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.09, 12);
  const coinGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.05, 18);
  const batGeo = new THREE.BoxGeometry(0.22, 0.34, 0.14);
  const syrGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.38, 10);
  disposables.push(crateGeo, fuseTubeGeo, fuseCapGeo, coinGeo, batGeo, syrGeo);

  const fuseGlowMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.8,
    roughness: 0.15,
    metalness: 0.2,
  });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xb48a3e, roughness: 0.32, metalness: 0.88 });
  const coinMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0x78350f,
    emissiveIntensity: 0.85,
    roughness: 0.24,
    metalness: 0.92,
  });
  const batMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: 0x047857,
    emissiveIntensity: 0.9,
    roughness: 0.38,
    metalness: 0.35,
  });
  const syrMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0x991b1b,
    emissiveIntensity: 1.1,
    roughness: 0.2,
    metalness: 0.25,
  });
  disposables.push(fuseGlowMat, brassMat, coinMat, batMat, syrMat);

  WORLD_ITEMS.forEach((item) => {
    const pos = gridToWorld(item.col, item.row);
    const holder = new THREE.Group();
    holder.position.set(pos.x, 0, pos.z);

    // Crate pedestal so item sits naturally off the floor
    const crate = new THREE.Mesh(crateGeo, trimWoodMat);
    crate.position.y = 0.325;
    crate.castShadow = false;
    crate.receiveShadow = true;
    holder.add(crate);

    const itemGroup = new THREE.Group();
    itemGroup.position.set(0, 0.88, 0);
    itemGroup.name = 'floatingPickup';

    if (item.kind === 'fuse') {
      const tube = new THREE.Mesh(fuseTubeGeo, fuseGlowMat);
      tube.rotation.z = Math.PI / 2;
      const capL = new THREE.Mesh(fuseCapGeo, brassMat);
      capL.rotation.z = Math.PI / 2;
      capL.position.x = -0.22;
      const capR = new THREE.Mesh(fuseCapGeo, brassMat);
      capR.rotation.z = Math.PI / 2;
      capR.position.x = 0.22;
      itemGroup.add(tube, capL, capR);
    } else if (item.kind === 'coin') {
      const coin = new THREE.Mesh(coinGeo, coinMat);
      coin.rotation.x = Math.PI / 2;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 8, 18), brassMat);
      itemGroup.add(coin, rim);
    } else if (item.kind === 'battery') {
      const body = new THREE.Mesh(batGeo, batMat);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.1), brassMat);
      cap.position.y = 0.19;
      itemGroup.add(body, cap);
    } else {
      const tube = new THREE.Mesh(syrGeo, syrMat);
      tube.rotation.z = 0.45;
      const plunger = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.12), darkIronMat);
      plunger.position.set(-0.08, 0.18, 0);
      itemGroup.add(tube, plunger);
    }

    holder.add(itemGroup);
    root.add(holder);

    interactables.push({
      id: item.id,
      kind: item.kind,
      label: item.label,
      mesh: holder,
      floatingChild: itemGroup,
      x: pos.x,
      z: pos.z,
      collected: false,
    });
  });

  // Composite 6-part Interactive Security Monitor Consoles in Asylum Hallways
  const monitorScreens: MonitorScreenEntry[] = [];
  const cctvStandbyTex = createCctvStandbyTexture(aniso);
  disposables.push(cctvStandbyTex);

  const deskBodyGeo = new THREE.BoxGeometry(0.95, 0.92, 0.54);
  const deskTopGeo = new THREE.BoxGeometry(1.04, 0.08, 0.62);
  const keypadGeo = new THREE.BoxGeometry(0.54, 0.05, 0.2);
  const crtBodyGeo = new THREE.BoxGeometry(0.74, 0.52, 0.42);
  const crtScreenGeo = new THREE.PlaneGeometry(0.6, 0.39);
  const statusLedGeo = new THREE.SphereGeometry(0.04, 8, 8);
  const conduitGeo = new THREE.CylinderGeometry(0.045, 0.045, WALL_HEIGHT - 1.25, 8);
  disposables.push(deskBodyGeo, deskTopGeo, keypadGeo, crtBodyGeo, crtScreenGeo, statusLedGeo, conduitGeo);

  const monitorLedMat = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: 0x10b981,
    emissiveIntensity: 2.0,
    roughness: 0.25,
  });
  disposables.push(monitorLedMat);

  SECURITY_MONITORS.forEach((mon) => {
    const cellPos = gridToWorld(mon.col, mon.row);
    const wx = cellPos.x + mon.offsetX;
    const wz = cellPos.z + mon.offsetZ;

    const consoleGroup = new THREE.Group();
    consoleGroup.position.set(wx, 0, wz);
    consoleGroup.rotation.y = mon.facingYaw;

    const base = new THREE.Mesh(deskBodyGeo, darkIronMat);
    base.position.y = 0.46;
    base.castShadow = false;
    base.receiveShadow = true;

    const topPlate = new THREE.Mesh(deskTopGeo, rustMetalMat);
    topPlate.position.y = 0.94;
    topPlate.castShadow = false;
    topPlate.receiveShadow = true;

    const keypad = new THREE.Mesh(keypadGeo, darkIronMat);
    keypad.position.set(0, 0.99, 0.16);
    keypad.rotation.x = 0.14;

    const crtCasing = new THREE.Mesh(crtBodyGeo, rustMetalMat);
    crtCasing.position.set(0, 1.24, -0.05);
    crtCasing.castShadow = false;

    const screenMat = new THREE.MeshStandardMaterial({
      color: 0xd1fae5,
      map: cctvStandbyTex,
      emissive: new THREE.Color(0x86efac),
      emissiveMap: cctvStandbyTex,
      emissiveIntensity: 1.35,
      roughness: 0.22,
      metalness: 0.1,
    });
    disposables.push(screenMat);

    const screenMesh = new THREE.Mesh(crtScreenGeo, screenMat);
    screenMesh.position.set(0, 1.25, 0.165);

    const statusLed = new THREE.Mesh(statusLedGeo, monitorLedMat);
    statusLed.position.set(0.29, 1.04, 0.17);

    const conduit = new THREE.Mesh(conduitGeo, darkIronMat);
    conduit.position.set(0, 1.25 + (WALL_HEIGHT - 1.25) / 2, -0.18);

    consoleGroup.add(base, topPlate, keypad, crtCasing, screenMesh, statusLed, conduit);
    root.add(consoleGroup);

    monitorScreens.push({
      id: mon.id,
      x: wx,
      z: wz,
      defaultCamIdx: mon.defaultCamIdx,
      material: screenMat,
      fallbackTexture: cctvStandbyTex,
    });

    interactables.push({
      id: mon.id,
      kind: 'monitor',
      label: mon.label,
      mesh: consoleGroup,
      x: wx,
      z: wz,
      facingYaw: mon.facingYaw,
      defaultCamIdx: mon.defaultCamIdx,
    });
  });

  // Composite 4-part Ceiling-Mounted CCTV Patrol Cameras
  const cctvRigHeads: CctvRigHeadEntry[] = [];
  const camMountGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.08, 10);
  const camArmGeo = new THREE.BoxGeometry(0.08, 0.42, 0.08);
  const camBodyGeo = new THREE.BoxGeometry(0.22, 0.18, 0.44);
  const camLensGeo = new THREE.CylinderGeometry(0.065, 0.08, 0.14, 12);
  camLensGeo.rotateX(Math.PI / 2);
  const camLedGeo = new THREE.SphereGeometry(0.032, 8, 8);
  disposables.push(camMountGeo, camArmGeo, camBodyGeo, camLensGeo, camLedGeo);

  CCTV_CAMERAS.forEach((cam) => {
    const pos = gridToWorld(cam.col, cam.row);
    const camRoot = new THREE.Group();
    camRoot.position.set(pos.x, WALL_HEIGHT, pos.z);

    const mount = new THREE.Mesh(camMountGeo, darkIronMat);
    mount.position.y = -0.04;

    const arm = new THREE.Mesh(camArmGeo, rustMetalMat);
    arm.position.y = -0.25;

    const head = new THREE.Group();
    head.position.y = -0.48;
    head.rotation.y = cam.lookYaw;

    const body = new THREE.Mesh(camBodyGeo, rustMetalMat);
    body.rotation.x = -0.32;

    const lens = new THREE.Mesh(camLensGeo, darkIronMat);
    lens.position.set(0, -0.08, -0.24);
    lens.rotation.x = -0.32;

    const ledMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 2.2,
      roughness: 0.25,
    });
    disposables.push(ledMat);
    const recLed = new THREE.Mesh(camLedGeo, ledMat);
    recLed.position.set(0.08, 0.04, -0.2);

    head.add(body, lens, recLed);
    camRoot.add(mount, arm, head);
    root.add(camRoot);

    cctvRigHeads.push({ head, baseYaw: cam.lookYaw, ledMat });
  });

  scene.add(root);

  return {
    root,
    flickerLights,
    interactables,
    breakerLeds,
    monitorScreens,
    cctvRigHeads,
    exitGateLeft,
    exitGateRight,
    gateBeaconLight,
    gateBeaconMat,
    dispose: () => {
      scene.remove(root);
      disposables.forEach((d) => d.dispose());
    },
  };
}

export interface StalkerRig {
  group: THREE.Group;
  head: THREE.Group;
  jaw: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  eyeLight: THREE.PointLight | null;
  update: (elapsed: number, mode: 'patrol' | 'investigate' | 'chase' | 'lunge', moving: boolean) => void;
}

// 10-part composite horror entity ("The Hollow Warden")
export function createStalkerRig(options?: { withEyeLight?: boolean }): StalkerRig {
  const withEyeLight = options?.withEyeLight !== false;
  const group = new THREE.Group();

  const fleshMat = new THREE.MeshStandardMaterial({
    color: 0x3b3532,
    roughness: 0.72,
    metalness: 0.12,
  });
  const boneMat = new THREE.MeshStandardMaterial({
    color: 0x9e9589,
    roughness: 0.65,
    metalness: 0.08,
  });
  const shroudMat = new THREE.MeshStandardMaterial({
    color: 0x111012,
    roughness: 0.94,
    metalness: 0.05,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0xff2222,
    emissive: 0xff1e00,
    emissiveIntensity: 3.4,
    roughness: 0.1,
  });

  const leftLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.06, 1.05, 8), fleshMat);
  leftLeg.position.set(-0.18, 0.52, 0);
  const rightLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.06, 1.05, 8), fleshMat);
  rightLeg.position.set(0.18, 0.52, 0);

  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.24, 0.28), shroudMat);
  pelvis.position.set(0, 1.08, 0);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.2, 0.85, 8), shroudMat);
  torso.position.set(0, 1.56, 0.04);
  torso.rotation.x = 0.16;

  // Exposed ribcage bars
  for (let r = 0; r < 3; r++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.24 - r * 0.02, 0.025, 6, 12, Math.PI * 1.2), boneMat);
    rib.position.set(0, 1.72 - r * 0.13, 0.1);
    rib.rotation.x = Math.PI / 2;
    rib.rotation.z = -Math.PI * 0.1;
    group.add(rib);
  }

  const head = new THREE.Group();
  head.position.set(0, 2.08, 0.14);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), boneMat);
  skull.scale.set(0.88, 1.15, 0.96);

  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.2), boneMat);
  jaw.position.set(0, -0.17, 0.04);

  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), eyeMat);
  eyeL.position.set(-0.08, 0.03, 0.18);
  const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), eyeMat);
  eyeR.position.set(0.08, 0.03, 0.18);

  const eyeLight = withEyeLight ? new THREE.PointLight(0xff2200, 1.8, 5, 2) : null;
  if (eyeLight) {
    eyeLight.position.set(0, 0.05, 0.35);
    head.add(skull, jaw, eyeL, eyeR, eyeLight);
  } else {
    head.add(skull, jaw, eyeL, eyeR);
  }

  const buildArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.36, 1.88, 0.06);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.055, 0.62, 8), fleshMat);
    upper.position.set(0, -0.3, 0);
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.035, 0.68, 8), fleshMat);
    lower.position.set(0, -0.82, 0.16);
    lower.rotation.x = -0.45;
    const claw = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.26, 6), boneMat);
    claw.position.set(0, -1.16, 0.34);
    claw.rotation.x = Math.PI * 0.7;
    arm.add(upper, lower, claw);
    return arm;
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  group.add(leftLeg, rightLeg, pelvis, torso, head, leftArm, rightArm);

  return {
    group,
    head,
    jaw,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    eyeLight,
    update: (elapsed, mode, moving) => {
      const speedMul = mode === 'chase' || mode === 'lunge' ? 9.5 : 4.2;
      const swing = moving ? Math.sin(elapsed * speedMul) * 0.55 : 0;

      leftLeg.rotation.x = swing;
      rightLeg.rotation.x = -swing;

      if (mode === 'chase' || mode === 'lunge') {
        leftArm.rotation.x = -1.25 + Math.sin(elapsed * 12) * 0.25;
        rightArm.rotation.x = -1.25 - Math.sin(elapsed * 12) * 0.25;
        jaw.position.y = -0.22 - Math.abs(Math.sin(elapsed * 16)) * 0.08;
        head.rotation.z = Math.sin(elapsed * 22) * 0.18;
        if (eyeLight) eyeLight.intensity = 3.2;
      } else {
        leftArm.rotation.x = -swing * 0.5 - 0.15;
        rightArm.rotation.x = swing * 0.5 - 0.15;
        jaw.position.y = -0.16;
        // Creepy intermittent head twitch
        const twitch = Math.sin(elapsed * 1.7) > 0.92 ? Math.sin(elapsed * 45) * 0.32 : 0;
        head.rotation.z = twitch;
        if (eyeLight) eyeLight.intensity = 1.6;
      }
    },
  };
}

export interface SurvivorRig {
  group: THREE.Group;
  bodyRoot: THREE.Group;
  head: THREE.Group;
  flashlightCone: THREE.Mesh;
  flashlightLight: THREE.SpotLight | null;
  speakingHalo: THREE.Mesh;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  updateCosmetics: (flashlightId: string, outfitId: string, characterId?: string) => void;
  updateState: (
    elapsed: number,
    moving: boolean,
    crouching: boolean,
    flashlightOn: boolean,
    speaking: boolean,
    downed: boolean,
    showcaseIdle?: boolean,
  ) => void;
  dispose: () => void;
}

export function createSurvivorRig(
  name: string,
  isPremium: boolean,
  options?: { showNameplate?: boolean; characterId?: string; withFlashlightLight?: boolean },
): SurvivorRig {
  const showNameplate = options?.showNameplate !== false;
  const withFlashlightLight = options?.withFlashlightLight !== false;
  const group = new THREE.Group();
  const bodyRoot = new THREE.Group();
  group.add(bodyRoot);

  // Materials calibrated for realistic human skin, hair, fabric, and leather
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe2b89b, roughness: 0.62, metalness: 0.02 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x3b2419, roughness: 0.85, metalness: 0.04 });
  const lipMat = new THREE.MeshStandardMaterial({ color: 0x9e5b52, roughness: 0.55 });
  const scleraMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.25 });
  const irisMat = new THREE.MeshStandardMaterial({ color: 0x221b18, roughness: 0.18, metalness: 0.1 });

  const jacketMat = new THREE.MeshStandardMaterial({ color: 0x6b252b, roughness: 0.82, metalness: 0.05 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xd6cfc7, roughness: 0.86, metalness: 0.02 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x252b36, roughness: 0.88, metalness: 0.04 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x221914, roughness: 0.55, metalness: 0.18 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xc28340, roughness: 0.45, metalness: 0.42 });

  // Articulated Human Legs (hip pivot at y = 0.88 so boot soles sit flush at y = 0)
  const buildLeg = (xOffset: number) => {
    const leg = new THREE.Group();
    leg.position.set(xOffset, 0.88, 0);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.086, 0.07, 0.42, 12), pantsMat);
    thigh.position.y = -0.21;
    thigh.castShadow = true;

    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), pantsMat);
    knee.position.y = -0.43;

    const calf = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.052, 0.39, 12), pantsMat);
    calf.position.y = -0.625;
    calf.castShadow = true;

    const bootShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.058, 0.09, 10), bootMat);
    bootShaft.position.y = -0.82;

    const shoeSole = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.075, 0.22), bootMat);
    shoeSole.position.set(0, -0.842, 0.04);
    shoeSole.castShadow = true;

    const shoeToe = new THREE.Mesh(new THREE.SphereGeometry(0.054, 10, 8), bootMat);
    shoeToe.scale.set(1.0, 0.65, 1.15);
    shoeToe.position.set(0, -0.846, 0.13);

    leg.add(thigh, knee, calf, bootShaft, shoeSole, shoeToe);
    return leg;
  };

  const leftLeg = buildLeg(-0.105);
  const rightLeg = buildLeg(0.105);

  // Pelvis, Waist & Belt
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.158, 0.18, 14), pantsMat);
  pelvis.scale.set(1.16, 1, 0.76);
  pelvis.position.set(0, 0.94, 0);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.156, 0.156, 0.045, 14), bootMat);
  belt.scale.set(1.16, 1, 0.78);
  belt.position.set(0, 1.02, 0);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.042, 0.025), accentMat);
  buckle.position.set(0, 1.02, 0.125);

  // Sculpted Human Torso, Shirt Collar & Coat Tail
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.148, 0.44, 14), jacketMat);
  torso.scale.set(1.18, 1, 0.74);
  torso.position.set(0, 1.24, 0);
  torso.castShadow = true;

  const shirtFront = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.065, 0.34, 10), shirtMat);
  shirtFront.scale.set(1.0, 1, 0.45);
  shirtFront.position.set(0, 1.28, 0.105);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.024, 8, 14), accentMat);
  collar.rotation.x = Math.PI / 2 - 0.18;
  collar.position.set(0, 1.455, 0.01);

  const coatSkirt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.165, 0.215, 0.34, 14, 1, true),
    jacketMat,
  );
  coatSkirt.scale.set(1.14, 1, 0.78);
  coatSkirt.position.set(0, 0.89, -0.01);
  coatSkirt.material.side = THREE.DoubleSide;

  const shoulderL = new THREE.Mesh(new THREE.SphereGeometry(0.078, 12, 10), jacketMat);
  shoulderL.position.set(-0.225, 1.39, 0);
  const shoulderR = new THREE.Mesh(new THREE.SphereGeometry(0.078, 12, 10), jacketMat);
  shoulderR.position.set(0.225, 1.39, 0);

  // Human Neck & Detailed Head with Facial Features
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.062, 0.14, 12), skinMat);
  neck.position.set(0, 1.50, 0.01);

  const head = new THREE.Group();
  head.position.set(0, 1.655, 0.01);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.132, 16, 14), skinMat);
  cranium.scale.set(0.86, 1.06, 0.94);
  cranium.castShadow = true;

  const jawline = new THREE.Mesh(new THREE.SphereGeometry(0.092, 14, 10), skinMat);
  jawline.scale.set(0.8, 0.82, 0.92);
  jawline.position.set(0, -0.056, 0.02);

  // Ears
  const earGeo = new THREE.SphereGeometry(0.026, 8, 8);
  const earL = new THREE.Mesh(earGeo, skinMat);
  earL.scale.set(0.45, 1.0, 0.7);
  earL.position.set(-0.114, -0.01, -0.008);
  const earR = new THREE.Mesh(earGeo, skinMat);
  earR.scale.set(0.45, 1.0, 0.7);
  earR.position.set(0.114, -0.01, -0.008);

  // Eyes, Irises & Eyebrows
  const scleraGeo = new THREE.SphereGeometry(0.018, 10, 8);
  const irisGeo = new THREE.SphereGeometry(0.01, 8, 8);
  const browGeo = new THREE.BoxGeometry(0.036, 0.009, 0.016);

  const eyeL = new THREE.Mesh(scleraGeo, scleraMat);
  eyeL.scale.set(1.1, 0.85, 0.7);
  eyeL.position.set(-0.042, 0.016, 0.112);
  const irisL = new THREE.Mesh(irisGeo, irisMat);
  irisL.position.set(-0.042, 0.016, 0.123);
  const browL = new THREE.Mesh(browGeo, hairMat);
  browL.position.set(-0.042, 0.042, 0.114);
  browL.rotation.z = 0.08;

  const eyeR = new THREE.Mesh(scleraGeo, scleraMat);
  eyeR.scale.set(1.1, 0.85, 0.7);
  eyeR.position.set(0.042, 0.016, 0.112);
  const irisR = new THREE.Mesh(irisGeo, irisMat);
  irisR.position.set(0.042, 0.016, 0.123);
  const browR = new THREE.Mesh(browGeo, hairMat);
  browR.position.set(0.042, 0.042, 0.114);
  browR.rotation.z = -0.08;

  // Nose & Mouth
  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.017, 0.048, 8), skinMat);
  nose.rotation.x = -0.35;
  nose.position.set(0, -0.01, 0.128);

  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.011, 0.014), lipMat);
  mouth.position.set(0, -0.068, 0.11);

  // Distinct 3D Hairstyles / Headwear Groups
  const hairPonytail = new THREE.Group();
  const ptCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.138, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat,
  );
  ptCap.scale.set(0.88, 1.06, 0.98);
  ptCap.rotation.x = -0.18;
  const ptTail = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.022, 0.22, 10), hairMat);
  ptTail.position.set(0, -0.06, -0.145);
  ptTail.rotation.x = 0.35;
  const ptSideL = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.14, 0.08), hairMat);
  ptSideL.position.set(-0.105, -0.01, 0.03);
  const ptSideR = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.14, 0.08), hairMat);
  ptSideR.position.set(0.105, -0.01, 0.03);
  hairPonytail.add(ptCap, ptTail, ptSideL, ptSideR);

  const hairFade = new THREE.Group();
  const fadeCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.136, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.48),
    hairMat,
  );
  fadeCap.scale.set(0.87, 1.06, 0.96);
  fadeCap.position.y = 0.01;
  fadeCap.rotation.x = -0.12;
  hairFade.add(fadeCap);

  const hairBob = new THREE.Group();
  const bobCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.142, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.62),
    hairMat,
  );
  bobCap.scale.set(0.9, 1.06, 1.0);
  bobCap.rotation.x = -0.22;
  const bobCurtainL = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.2, 8), hairMat);
  bobCurtainL.position.set(-0.104, -0.045, 0.01);
  const bobCurtainR = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.2, 8), hairMat);
  bobCurtainR.position.set(0.104, -0.045, 0.01);
  const bobBack = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.125, 0.18, 10), hairMat);
  bobBack.scale.set(0.92, 1, 0.55);
  bobBack.position.set(0, -0.055, -0.072);
  hairBob.add(bobCap, bobCurtainL, bobCurtainR, bobBack);

  const hairBeanie = new THREE.Group();
  const beanieDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.142, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
    accentMat,
  );
  beanieDome.scale.set(0.9, 1.12, 0.98);
  beanieDome.position.y = 0.018;
  beanieDome.rotation.x = -0.15;
  const beanieCuff = new THREE.Mesh(new THREE.TorusGeometry(0.122, 0.026, 8, 18), accentMat);
  beanieCuff.rotation.x = Math.PI / 2 - 0.15;
  beanieCuff.scale.set(0.9, 1.02, 1);
  beanieCuff.position.set(0, 0.036, 0.0);
  const beanieFringe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.04), hairMat);
  beanieFringe.position.set(0, 0.045, 0.105);
  hairBeanie.add(beanieDome, beanieCuff, beanieFringe);

  head.add(
    cranium,
    jawline,
    earL,
    earR,
    eyeL,
    irisL,
    browL,
    eyeR,
    irisR,
    browR,
    nose,
    mouth,
    hairPonytail,
    hairFade,
    hairBob,
    hairBeanie,
  );

  // Articulated Left Arm (swinging naturally)
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.24, 1.38, 0);
  const lUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.048, 0.27, 10), jacketMat);
  lUpper.position.y = -0.135;
  lUpper.castShadow = true;
  const lFore = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.036, 0.25, 10), jacketMat);
  lFore.position.set(0, -0.37, 0.03);
  lFore.rotation.x = -0.22;
  const lHand = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), skinMat);
  lHand.scale.set(0.76, 1.15, 0.92);
  lHand.position.set(0, -0.51, 0.06);
  leftArm.add(lUpper, lFore, lHand);

  // Articulated Right Arm + Hand Holding Flashlight
  const rightArm = new THREE.Group();
  rightArm.position.set(0.24, 1.38, 0);
  const rUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.048, 0.27, 10), jacketMat);
  rUpper.position.y = -0.135;
  rUpper.castShadow = true;
  const rFore = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.036, 0.25, 10), jacketMat);
  rFore.position.set(0, -0.24, 0.13);
  rFore.rotation.x = -Math.PI / 2.25;
  const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), skinMat);
  rHand.scale.set(0.85, 0.95, 1.12);
  rHand.position.set(0, -0.22, 0.27);

  const torch = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.22, 10), accentMat);
  torch.rotation.x = Math.PI / 2;
  torch.position.set(0, -0.22, 0.36);

  // Volumetric-style additive beam cone for teammate visibility in fog
  const coneGeo = new THREE.ConeGeometry(1.15, 5.2, 14, 1, true);
  coneGeo.translate(0, -2.6, 0);
  coneGeo.rotateX(Math.PI / 2);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xffe3b3,
    transparent: true,
    opacity: 0.09,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const flashlightCone = new THREE.Mesh(coneGeo, coneMat);
  flashlightCone.position.set(0, -0.22, 0.45);

  const flashlightLight = withFlashlightLight
    ? new THREE.SpotLight(0xffe3b3, 18, 16, Math.PI / 5, 0.6, 2)
    : null;
  if (flashlightLight) {
    flashlightLight.position.set(0, -0.22, 0.45);
    const targetObj = new THREE.Object3D();
    targetObj.position.set(0, -0.35, 6.0);
    rightArm.add(targetObj);
    flashlightLight.target = targetObj;
    rightArm.add(rUpper, rFore, rHand, torch, flashlightCone, flashlightLight);
  } else {
    rightArm.add(rUpper, rFore, rHand, torch, flashlightCone);
  }

  // Speaking ring around feet
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const speakingHalo = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.45, 24), haloMat);
  speakingHalo.rotation.x = -Math.PI / 2;
  speakingHalo.position.y = 0.04;

  bodyRoot.add(
    leftLeg,
    rightLeg,
    pelvis,
    belt,
    buckle,
    torso,
    shirtFront,
    collar,
    coatSkirt,
    shoulderL,
    shoulderR,
    neck,
    head,
    leftArm,
    rightArm,
  );
  group.add(speakingHalo);

  if (showNameplate) {
    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = 256;
    labelCanvas.height = 64;
    const lCtx = labelCanvas.getContext('2d')!;
    lCtx.fillStyle = 'rgba(8, 10, 14, 0.72)';
    lCtx.fillRect(12, 12, 232, 40);
    lCtx.strokeStyle = isPremium ? '#fbbf24' : 'rgba(255,255,255,0.22)';
    lCtx.lineWidth = 2;
    lCtx.strokeRect(12, 12, 232, 40);
    lCtx.fillStyle = isPremium ? '#fde68a' : '#f4f4f5';
    lCtx.font = '600 20px "Plus Jakarta Sans", sans-serif';
    lCtx.textAlign = 'center';
    lCtx.textBaseline = 'middle';
    lCtx.fillText(isPremium ? `★ ${name}` : name, 128, 32);

    const spriteTex = new THREE.CanvasTexture(labelCanvas);
    spriteTex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: spriteTex, transparent: true }));
    sprite.position.set(0, 2.15, 0);
    sprite.scale.set(1.6, 0.4, 1);
    group.add(sprite);
  }

  const applyCharacterAndCosmetics = (flashlightId: string, outfitId: string, characterId = 'elena') => {
    const fl = SHOP_ITEMS.find((i) => i.id === flashlightId);
    if (fl) {
      coneMat.color.set(fl.colorHex);
      if (flashlightLight) flashlightLight.color.set(fl.colorHex);
    }

    const charDef = PLAYABLE_CHARACTERS.find((c) => c.id === characterId) || PLAYABLE_CHARACTERS[0];
    skinMat.color.set(charDef.skinHex);
    hairMat.color.set(charDef.hairHex);
    shirtMat.color.set(charDef.shirtHex);
    pantsMat.color.set(charDef.pantsHex);
    bootMat.color.set(charDef.bootHex);
    accentMat.color.set(charDef.accentHex);

    // Default 'orderly_gray' displays character's signature outfit; special shop suits layer over jacket/pants
    const shopOutfit = outfitId !== 'orderly_gray' ? SHOP_ITEMS.find((i) => i.id === outfitId) : null;
    if (shopOutfit) {
      jacketMat.color.set(shopOutfit.colorHex);
      accentMat.color.set(shopOutfit.accentHex || charDef.accentHex);
    } else {
      jacketMat.color.set(charDef.jacketHex);
    }

    hairPonytail.visible = charDef.hairStyle === 'ponytail';
    hairFade.visible = charDef.hairStyle === 'fade';
    hairBob.visible = charDef.hairStyle === 'bob';
    hairBeanie.visible = charDef.hairStyle === 'beanie';

    coatSkirt.visible = charDef.coatLength === 'labcoat' || charDef.coatLength === 'parka';

    bodyRoot.scale.set(
      charDef.buildScale.shoulder,
      charDef.buildScale.height,
      charDef.buildScale.waist,
    );
  };

  applyCharacterAndCosmetics('halogen_standard', 'orderly_gray', options?.characterId || 'elena');

  return {
    group,
    bodyRoot,
    head,
    flashlightCone,
    flashlightLight,
    speakingHalo,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    updateCosmetics: applyCharacterAndCosmetics,
    updateState: (
      elapsed,
      moving,
      crouching,
      flashlightOn,
      speaking,
      downed,
      showcaseIdle = false,
    ) => {
      flashlightCone.visible = flashlightOn && !downed;
      if (flashlightLight) {
        flashlightLight.intensity = flashlightOn && !downed ? (showcaseIdle ? 6 : 18) : 0;
      }
      haloMat.opacity = speaking ? 0.65 + Math.sin(elapsed * 10) * 0.2 : 0;

      if (downed) {
        bodyRoot.rotation.x = -Math.PI / 2.2;
      } else {
        bodyRoot.rotation.x = 0;
        const charScaleY = bodyRoot.scale.y;
        group.scale.y = crouching ? 0.72 : 1.0;
        if (showcaseIdle) {
          leftLeg.rotation.x = 0.04;
          rightLeg.rotation.x = -0.04;
          leftArm.rotation.x = Math.sin(elapsed * 1.6) * 0.05;
          rightArm.rotation.x = Math.sin(elapsed * 1.1) * 0.04;
          head.rotation.y = Math.sin(elapsed * 0.75) * 0.14;
          head.rotation.x = Math.sin(elapsed * 1.3) * 0.04;
          bodyRoot.position.y = Math.sin(elapsed * 2.1) * 0.012 * charScaleY;
        } else {
          const walk = moving ? Math.sin(elapsed * 8) * 0.48 : 0;
          leftLeg.rotation.x = walk;
          rightLeg.rotation.x = -walk;
          leftArm.rotation.x = -walk * 0.65;
          rightArm.rotation.x = walk * 0.12;
          head.rotation.y = 0;
          head.rotation.x = 0;
          bodyRoot.position.y = 0;
        }
      }
    },
    dispose: () => {
      const disposedMats = new Set<THREE.Material>();
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Sprite) {
          if (obj instanceof THREE.Mesh) obj.geometry.dispose();
          const mat = obj.material;
          const list = Array.isArray(mat) ? mat : [mat];
          for (const m of list) {
            if (!disposedMats.has(m)) {
              disposedMats.add(m);
              if (m instanceof THREE.SpriteMaterial && m.map) m.map.dispose();
              m.dispose();
            }
          }
        }
      });
    },
  };
}
