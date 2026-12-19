import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Box,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  Eye,
  Grid,
  Layers,
  Magnet,
  MousePointer,
  Move,
  QrCode,
  Redo2,
  RotateCw,
  Save,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  getBuildingDimensions,
  getEnvironmentDimensions,
  rotateY90Degrees,
  snapToGrid,
} from '../lib/builder';
import { getCategoryColorInfo } from '../lib/qr';
import type {
  BuilderObjectType,
  InventarisItem,
  MapLayoutObject,
  MasterUnit,
  PenghuniRecord,
  QRCodeRecord,
  WilayahRecord,
} from '../types/housing';

type BuilderTool = 'select' | 'move' | 'clone' | 'delete' | 'place';

interface BuilderMap3DProps {
  wilayahList: WilayahRecord[];
  units: MasterUnit[];
  penghuni: PenghuniRecord[];
  inventaris: InventarisItem[];
  qrCodes: QRCodeRecord[];
  mapLayouts: MapLayoutObject[];
  canEdit: boolean;
  onSaveLayout: (wilayah: string, expectedVersion: number, objects: MapLayoutObject[]) => Promise<void>;
  onPreviewQr: (unit: MasterUnit, qr: QRCodeRecord) => void;
}

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createProceduralGroundTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#C9D6C0';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 650; i++) {
    const x = (i * 73) % 256;
    const y = (i * 139) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(90,115,82,0.12)' : 'rgba(255,255,255,0.08)';
    ctx.fillRect(x, y, 3, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(24, 24);
  return tex;
}

function createRoadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#E2E8F0';
  for (let x = 16; x < 256; x += 48) {
    ctx.fillRect(x, 60, 26, 8);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.45)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLabelSprite(text: string, bgHex: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 80;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.beginPath();
  ctx.roundRect(16, 14, 224, 52, 12);
  ctx.fill();
  ctx.fillStyle = bgHex;
  ctx.fillRect(16, 14, 10, 52);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 24px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 14), 132, 40);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(4.2, 1.3, 1);
  return sprite;
}

function buildCompositeBuildingGroup(
  obj: MapLayoutObject,
  unit: MasterUnit | undefined,
  shadowTex: THREE.CanvasTexture,
  isSelected: boolean,
  isGhost = false,
): THREE.Group {
  const group = new THREE.Group();
  const dims = unit
    ? getBuildingDimensions(unit.Kategori_Mess, unit.Jumlah_Kamar)
    : getBuildingDimensions('Mess Single', 2);

  const opacity = isGhost ? 0.55 : 1;
  const transparent = isGhost;

  // 1. Contact shadow disc
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: isGhost ? 0.2 : 0.42,
  });
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(Math.max(dims.width, dims.depth) * 0.72, 24),
    shadowMat,
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.015;
  group.add(shadowDisc);

  // 2. Concrete plinth foundation
  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.88,
    metalness: 0.05,
    transparent,
    opacity,
  });
  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(dims.width + 0.5, 0.28, dims.depth + 0.5),
    plinthMat,
  );
  plinth.position.y = 0.14;
  plinth.castShadow = !isGhost;
  plinth.receiveShadow = true;
  group.add(plinth);

  // 3. Primary masonry body
  const wallHeight = dims.height * 0.68;
  const wallMat = new THREE.MeshStandardMaterial({
    color: isSelected ? 0xe0f2fe : 0xf1f5f9,
    roughness: 0.8,
    metalness: 0.04,
    transparent,
    opacity,
  });
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(dims.width, wallHeight, dims.depth),
    wallMat,
  );
  body.position.y = 0.28 + wallHeight / 2;
  body.castShadow = !isGhost;
  body.receiveShadow = true;
  group.add(body);

  // 4. Category accent fascia band
  const accentMat = new THREE.MeshStandardMaterial({
    color: dims.accentHex,
    roughness: 0.35,
    metalness: 0.35,
    transparent,
    opacity,
  });
  const fascia = new THREE.Mesh(
    new THREE.BoxGeometry(dims.width + 0.18, 0.22, dims.depth + 0.18),
    accentMat,
  );
  fascia.position.y = 0.28 + wallHeight;
  group.add(fascia);

  // 5. Beveled extruded gable roof
  const roofShape = new THREE.Shape();
  const halfW = (dims.width + 0.6) / 2;
  const roofPeak = dims.height * 0.42;
  roofShape.moveTo(-halfW, 0);
  roofShape.lineTo(halfW, 0);
  roofShape.lineTo(0, roofPeak);
  roofShape.closePath();

  const roofGeo = new THREE.ExtrudeGeometry(roofShape, {
    steps: 1,
    depth: dims.depth + 0.6,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  roofGeo.translate(0, 0, -(dims.depth + 0.6) / 2);
  const roofMat = new THREE.MeshStandardMaterial({
    color: dims.roofHex,
    roughness: 0.38,
    metalness: 0.28,
    transparent,
    opacity,
  });
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.y = 0.28 + wallHeight + 0.1;
  roof.castShadow = !isGhost;
  group.add(roof);

  // 6. Porch overhang + columns + front door
  const doorMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.5,
    metalness: 0.2,
    transparent,
    opacity,
  });
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.75, 0.12), doorMat);
  door.position.set(0, 0.28 + 0.88, dims.depth / 2 + 0.04);
  group.add(door);

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.14, 0.9), accentMat);
  canopy.position.set(0, 0.28 + 1.95, dims.depth / 2 + 0.45);
  group.add(canopy);

  // 7. Room windows scaled to Jumlah_Kamar
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.12,
    metalness: 0.25,
    transparent,
    opacity: isGhost ? 0.45 : 0.9,
  });
  const roomCount = Math.max(1, Math.min(6, unit?.Jumlah_Kamar || 2));
  const spacing = dims.width / (roomCount + 1);
  for (let i = 0; i < roomCount; i++) {
    const winX = -dims.width / 2 + spacing * (i + 1);
    const winBack = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.78, 0.08), windowMat);
    winBack.position.set(winX, 0.28 + wallHeight * 0.55, -dims.depth / 2 - 0.03);
    group.add(winBack);
    if (Math.abs(winX) > 0.9) {
      const winFront = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.75, 0.08), windowMat);
      winFront.position.set(winX, 0.28 + wallHeight * 0.55, dims.depth / 2 + 0.03);
      group.add(winFront);
    }
  }

  // 8. Selection ring indicator
  if (isSelected && !isGhost) {
    const selRing = new THREE.Mesh(
      new THREE.RingGeometry(
        Math.max(dims.width, dims.depth) * 0.68,
        Math.max(dims.width, dims.depth) * 0.76,
        32,
      ),
      new THREE.MeshBasicMaterial({ color: 0x1d4ed8, side: THREE.DoubleSide }),
    );
    selRing.rotation.x = -Math.PI / 2;
    selRing.position.y = 0.04;
    group.add(selRing);
  }

  // 9. Label Sprite
  if (!isGhost) {
    const labelText = unit ? `${unit.Nomor_Rumah} · ${unit.Jumlah_Kamar}K` : obj.Object_Name;
    const sprite = createLabelSprite(labelText, dims.accentHex);
    sprite.position.set(0, dims.height + 1.4, 0);
    group.add(sprite);
  }

  return group;
}

function buildCompositeEnvironmentGroup(
  obj: MapLayoutObject,
  roadTex: THREE.CanvasTexture,
  shadowTex: THREE.CanvasTexture,
  isSelected: boolean,
  isGhost = false,
): THREE.Group {
  const group = new THREE.Group();
  const type = obj.Object_Type as Exclude<BuilderObjectType, 'Unit'>;
  const dims = getEnvironmentDimensions(type);
  const opacity = isGhost ? 0.55 : 1;
  const transparent = isGhost;

  if (type === 'Jalan Kompleks') {
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.85,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      transparent,
      opacity,
    });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(dims.width, 0.1, dims.depth), roadMat);
    slab.position.y = 0.05;
    slab.receiveShadow = true;
    group.add(slab);

    const curbMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.8,
      transparent,
      opacity,
    });
    const curbA = new THREE.Mesh(new THREE.BoxGeometry(dims.width, 0.16, 0.25), curbMat);
    curbA.position.set(0, 0.08, dims.depth / 2);
    const curbB = curbA.clone();
    curbB.position.set(0, 0.08, -dims.depth / 2);
    group.add(curbA, curbB);
  } else if (type === 'Pohon') {
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(1.3, 18),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.4 }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.015;
    group.add(shadow);

    const trunkPoints = [
      new THREE.Vector2(0.32, 0),
      new THREE.Vector2(0.22, 0.8),
      new THREE.Vector2(0.16, 2.2),
      new THREE.Vector2(0.08, 2.5),
    ];
    const trunk = new THREE.Mesh(
      new THREE.LatheGeometry(trunkPoints, 10),
      new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.92, transparent, opacity }),
    );
    trunk.castShadow = !isGhost;
    group.add(trunk);

    const leafMat1 = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.78, transparent, opacity });
    const leafMat2 = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.72, transparent, opacity });
    const c1 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.15, 1), leafMat1);
    c1.position.set(0, 2.8, 0);
    c1.castShadow = !isGhost;
    const c2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 1), leafMat2);
    c2.position.set(0.45, 3.6, 0.2);
    const c3 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 1), leafMat1);
    c3.position.set(-0.4, 3.3, -0.25);
    group.add(c1, c2, c3);
  } else if (type === 'Taman') {
    const lawn = new THREE.Mesh(
      new THREE.BoxGeometry(dims.width, 0.14, dims.depth),
      new THREE.MeshStandardMaterial({ color: 0x4ade80, roughness: 0.85, transparent, opacity }),
    );
    lawn.position.y = 0.07;
    lawn.receiveShadow = true;
    group.add(lawn);

    const planter = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 1.7, 0.45, 16),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.75, transparent, opacity }),
    );
    planter.position.y = 0.24;
    const bush = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.1, 1),
      new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.7, transparent, opacity }),
    );
    bush.position.y = 0.85;
    group.add(planter, bush);
  } else if (type === 'Pos Keamanan') {
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(dims.width, 0.2, dims.depth),
      new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85, transparent, opacity }),
    );
    base.position.y = 0.1;
    const booth = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 2.2, 2.4),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.75, transparent, opacity }),
    );
    booth.position.y = 1.3;
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(2.1, 0.85, 4),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.35, transparent, opacity }),
    );
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 2.82;
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(2.48, 0.85, 1.6),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15, metalness: 0.25, transparent, opacity }),
    );
    glass.position.y = 1.65;
    const barrier = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 0.12, 0.12),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, transparent, opacity }),
    );
    barrier.position.set(dims.width / 2 + 1.2, 1.0, 0);
    group.add(base, booth, roof, glass, barrier);
  } else {
    // Kantor Wilayah
    const plaza = new THREE.Mesh(
      new THREE.BoxGeometry(dims.width + 1, 0.3, dims.depth + 1),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85, transparent, opacity }),
    );
    plaza.position.y = 0.15;
    const hall = new THREE.Mesh(
      new THREE.BoxGeometry(dims.width, 3.2, dims.depth),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.72, transparent, opacity }),
    );
    hall.position.y = 1.9;
    hall.castShadow = !isGhost;
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(dims.width + 0.8, 0.45, dims.depth + 0.8),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.4, transparent, opacity }),
    );
    roof.position.y = 3.7;
    const atrium = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 2.4, 0.4),
      new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.15, metalness: 0.3, transparent, opacity }),
    );
    atrium.position.set(0, 1.5, dims.depth / 2 + 0.15);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.08, 5.2, 8),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25, metalness: 0.8, transparent, opacity }),
    );
    pole.position.set(dims.width / 2 - 0.6, 2.6, dims.depth / 2 + 0.8);
    group.add(plaza, hall, roof, atrium, pole);
  }

  if (isSelected && !isGhost) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(dims.width, dims.depth) * 0.55, Math.max(dims.width, dims.depth) * 0.62, 24),
      new THREE.MeshBasicMaterial({ color: 0x1d4ed8, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    group.add(ring);
  }

  return group;
}

export function BuilderMap3D({
  wilayahList,
  units,
  penghuni,
  inventaris,
  qrCodes,
  mapLayouts,
  canEdit,
  onSaveLayout,
  onPreviewQr,
}: BuilderMap3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [selectedWilayah, setSelectedWilayah] = useState<string>(
    wilayahList[0]?.Kode_Wilayah || units[0]?.Wilayah || '',
  );
  const [isEditMode, setIsEditMode] = useState(false);
  const [viewDim, setViewDim] = useState<'3d' | '2d'>('3d');
  const [activeTool, setActiveTool] = useState<BuilderTool>('select');
  const [showGrid, setShowGrid] = useState(true);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(true);

  const [placeTemplate, setPlaceTemplate] = useState<{
    objectType: BuilderObjectType;
    masterUnitId: string;
    name: string;
  } | null>(null);
  const [placeRotationY, setPlaceRotationY] = useState(0);

  const wilayahServerObjects = useMemo(
    () =>
      mapLayouts.filter(
        (l) => !selectedWilayah || l.Wilayah.toUpperCase() === selectedWilayah.toUpperCase(),
      ),
    [mapLayouts, selectedWilayah],
  );
  const serverVersion = useMemo(
    () => wilayahServerObjects.reduce((m, o) => Math.max(m, o.Layout_Version || 0), 0),
    [wilayahServerObjects],
  );

  const [draftObjects, setDraftObjects] = useState<MapLayoutObject[]>(wilayahServerObjects);
  const [undoStack, setUndoStack] = useState<MapLayoutObject[][]>([]);
  const [redoStack, setRedoStack] = useState<MapLayoutObject[][]>([]);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedWilayah && (wilayahList[0]?.Kode_Wilayah || units[0]?.Wilayah)) {
      setSelectedWilayah(wilayahList[0]?.Kode_Wilayah || units[0]?.Wilayah || '');
    }
  }, [wilayahList, units, selectedWilayah]);

  useEffect(() => {
    if (!hasUnsavedChanges) {
      setDraftObjects(wilayahServerObjects);
    }
  }, [wilayahServerObjects, hasUnsavedChanges]);

  const commitDraftChange = useCallback((nextObjects: MapLayoutObject[]) => {
    setDraftObjects((prev) => {
      setUndoStack((u) => [...u.slice(-24), prev]);
      setRedoStack([]);
      return nextObjects;
    });
    setHasUnsavedChanges(true);
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      const previous = u[u.length - 1];
      setDraftObjects((curr) => {
        setRedoStack((r) => [...r, curr]);
        return previous;
      });
      setHasUnsavedChanges(true);
      return u.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const restored = r[r.length - 1];
      setDraftObjects((curr) => {
        setUndoStack((u) => [...u, curr]);
        return restored;
      });
      setHasUnsavedChanges(true);
      return r.slice(0, -1);
    });
  }, []);

  const handleRotateSelectedOrGhost = useCallback(() => {
    if (activeTool === 'place' && placeTemplate) {
      setPlaceRotationY((r) => rotateY90Degrees(r));
      return;
    }
    if (isEditMode && selectedObjectId) {
      const next = draftObjects.map((obj) =>
        obj.Object_ID === selectedObjectId
          ? { ...obj, Rotation_Y: rotateY90Degrees(obj.Rotation_Y) }
          : obj,
      );
      commitDraftChange(next);
    }
  }, [activeTool, placeTemplate, isEditMode, selectedObjectId, draftObjects, commitDraftChange]);

  // Keep latest state accessible to Three.js event handlers without tearing down WebGL
  const stateRef = useRef({
    isEditMode,
    viewDim,
    activeTool,
    snapEnabled,
    placeTemplate,
    placeRotationY,
    selectedObjectId,
    draftObjects,
    selectedWilayah,
    units,
    commitDraftChange,
    setSelectedObjectId,
    setActiveTool,
    setPlaceTemplate,
    setPlaceRotationY,
    handleRotateSelectedOrGhost,
  });
  stateRef.current = {
    isEditMode,
    viewDim,
    activeTool,
    snapEnabled,
    placeTemplate,
    placeRotationY,
    selectedObjectId,
    draftObjects,
    selectedWilayah,
    units,
    commitDraftChange,
    setSelectedObjectId,
    setActiveTool,
    setPlaceTemplate,
    setPlaceRotationY,
    handleRotateSelectedOrGhost,
  };

  // Three.js scene refs
  const threeRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    objectsGroup: THREE.Group;
    ghostGroup: THREE.Group;
    gridHelper: THREE.GridHelper;
    shadowTex: THREE.CanvasTexture;
    roadTex: THREE.CanvasTexture;
    interactables: THREE.Object3D[];
    requestRender: () => void;
    applyCameraMode: (dim: '3d' | '2d') => void;
  } | null>(null);

  // Mount Three.js once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setSize(container.clientWidth || 960, container.clientHeight || 600);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xdce7f3);
    scene.fog = new THREE.FogExp2(0xdce7f3, 0.0052);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      48,
      (container.clientWidth || 960) / (container.clientHeight || 600),
      0.5,
      450,
    );
    camera.position.set(28, 26, 32);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 8;
    controls.maxDistance = 140;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.target.set(0, 0, 0);

    // Lighting: warm directional key + cool HemisphereLight
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x64748b, 0.72);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff5e4, 1.55);
    sunLight.position.set(35, 52, 28);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 140;
    const d = 55;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);

    const groundTex = createProceduralGroundTexture();
    const roadTex = createRoadTexture();
    const shadowTex = createContactShadowTexture();

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshStandardMaterial({
        map: groundTex,
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.02,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    const gridHelper = new THREE.GridHelper(120, 60, 0x64748b, 0x94a3b8);
    gridHelper.position.y = 0.025;
    scene.add(gridHelper);

    const objectsGroup = new THREE.Group();
    const ghostGroup = new THREE.Group();
    scene.add(objectsGroup, ghostGroup);

    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const interactables: THREE.Object3D[] = [];

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    const keysPressed = new Set<string>();
    let lastTickTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.1, (now - lastTickTime) / 1000);
        lastTickTime = now;

        // Keyboard WASD / Arrow movement
        const hasMoveKey =
          keysPressed.has('KeyW') ||
          keysPressed.has('KeyS') ||
          keysPressed.has('KeyA') ||
          keysPressed.has('KeyD') ||
          keysPressed.has('ArrowUp') ||
          keysPressed.has('ArrowDown') ||
          keysPressed.has('ArrowLeft') ||
          keysPressed.has('ArrowRight');

        if (hasMoveKey) {
          const boost =
            keysPressed.has('ShiftLeft') || keysPressed.has('ShiftRight') ? 2.2 : 1;
          const speed = 26 * boost * dt;
          camera.getWorldDirection(_forward);
          _forward.y = 0;
          if (_forward.lengthSq() < 0.0001) {
            _forward.set(0, 0, -1);
          } else {
            _forward.normalize();
          }
          _right.crossVectors(_forward, camera.up).normalize();

          _vec3A.set(0, 0, 0);
          if (keysPressed.has('KeyW') || keysPressed.has('ArrowUp')) _vec3A.add(_forward);
          if (keysPressed.has('KeyS') || keysPressed.has('ArrowDown')) _vec3A.sub(_forward);
          if (keysPressed.has('KeyD') || keysPressed.has('ArrowRight')) _vec3A.add(_right);
          if (keysPressed.has('KeyA') || keysPressed.has('ArrowLeft')) _vec3A.sub(_right);

          if (_vec3A.lengthSq() > 0) {
            _vec3A.normalize().multiplyScalar(speed);
            camera.position.add(_vec3A);
            controls.target.add(_vec3A);
            renderDirty = true;
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || hasMoveKey) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    function applyCameraMode(dim: '3d' | '2d') {
      if (dim === '2d') {
        camera.position.set(controls.target.x, 62, controls.target.z + 0.01);
        controls.enableRotate = false;
        controls.minPolarAngle = 0;
        controls.maxPolarAngle = 0.05;
        controls.mouseButtons = {
          LEFT: THREE.MOUSE.PAN,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        };
      } else {
        camera.position.set(controls.target.x + 24, 24, controls.target.z + 28);
        controls.enableRotate = true;
        controls.minPolarAngle = 0.1;
        controls.maxPolarAngle = Math.PI / 2 - 0.05;
        updateMouseButtonsForTool();
      }
      requestRender();
    }

    function updateMouseButtonsForTool() {
      const s = stateRef.current;
      if (s.viewDim === '2d') {
        controls.mouseButtons = {
          LEFT: THREE.MOUSE.PAN,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        };
        return;
      }
      if (s.isEditMode && (s.activeTool === 'place' || s.activeTool === 'move')) {
        // Lock left-click camera rotation during placement/move! Right click rotates.
        controls.mouseButtons = {
          LEFT: null as unknown as THREE.MOUSE,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.ROTATE,
        };
      } else {
        controls.mouseButtons = {
          LEFT: THREE.MOUSE.ROTATE,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        };
      }
    }

    controls.addEventListener('change', requestRender);

    const updatePointer = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const getGroundPoint = (): THREE.Vector3 | null => {
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.ray.intersectPlane(groundPlane, _vec3B);
      return hit ? hit.clone() : null;
    };

    let downPos = { x: 0, y: 0 };
    const onPointerDown = (ev: PointerEvent) => {
      downPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerMove = (ev: PointerEvent) => {
      const s = stateRef.current;
      if (!s.isEditMode || s.activeTool !== 'place' || !s.placeTemplate) {
        if (ghostGroup.children.length > 0) {
          ghostGroup.clear();
          requestRender();
        }
        return;
      }
      updatePointer(ev);
      const pt = getGroundPoint();
      if (!pt) return;
      const gx = snapToGrid(pt.x, 2, s.snapEnabled);
      const gz = snapToGrid(pt.z, 2, s.snapEnabled);

      if (ghostGroup.children.length === 0) {
        const fakeObj: MapLayoutObject = {
          Object_ID: 'GHOST',
          Wilayah: s.selectedWilayah,
          Object_Type: s.placeTemplate.objectType,
          Master_Unit_ID: s.placeTemplate.masterUnitId,
          Object_Name: s.placeTemplate.name,
          Position_X: gx,
          Position_Y: 0,
          Position_Z: gz,
          Rotation_X: 0,
          Rotation_Y: s.placeRotationY,
          Rotation_Z: 0,
          Scale_X: 1,
          Scale_Y: 1,
          Scale_Z: 1,
          Updated_By: '',
          Updated_At: '',
          Layout_Version: 1,
        };
        if (fakeObj.Object_Type === 'Unit') {
          const u = s.units.find((un) => un.Master_Unit_ID === fakeObj.Master_Unit_ID);
          ghostGroup.add(buildCompositeBuildingGroup(fakeObj, u, shadowTex, false, true));
        } else {
          ghostGroup.add(buildCompositeEnvironmentGroup(fakeObj, roadTex, shadowTex, false, true));
        }
      }
      ghostGroup.position.set(gx, 0, gz);
      ghostGroup.rotation.y = s.placeRotationY;
      requestRender();
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (ev.button !== 0) return;
      const moved = Math.hypot(ev.clientX - downPos.x, ev.clientY - downPos.y);
      if (moved > 6) return; // Was a drag/pan, not a click

      updatePointer(ev);
      const s = stateRef.current;

      // Placement click
      if (s.isEditMode && s.activeTool === 'place' && s.placeTemplate) {
        const pt = getGroundPoint();
        if (!pt) return;
        const gx = snapToGrid(pt.x, 2, s.snapEnabled);
        const gz = snapToGrid(pt.z, 2, s.snapEnabled);

        const existingIndex =
          s.placeTemplate.objectType === 'Unit' && s.placeTemplate.masterUnitId
            ? s.draftObjects.findIndex((o) => o.Master_Unit_ID === s.placeTemplate?.masterUnitId)
            : -1;

        const newObj: MapLayoutObject = {
          Object_ID:
            existingIndex >= 0
              ? s.draftObjects[existingIndex].Object_ID
              : `OBJ-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(16).slice(2, 5)}`,
          Wilayah: s.selectedWilayah,
          Object_Type: s.placeTemplate.objectType,
          Master_Unit_ID: s.placeTemplate.masterUnitId,
          Object_Name: s.placeTemplate.name,
          Position_X: gx,
          Position_Y: 0,
          Position_Z: gz,
          Rotation_X: 0,
          Rotation_Y: s.placeRotationY,
          Rotation_Z: 0,
          Scale_X: 1,
          Scale_Y: 1,
          Scale_Z: 1,
          Updated_By: '',
          Updated_At: new Date().toISOString(),
          Layout_Version: 1,
        };

        const next =
          existingIndex >= 0
            ? s.draftObjects.map((o, idx) => (idx === existingIndex ? newObj : o))
            : [...s.draftObjects, newObj];
        s.commitDraftChange(next);
        s.setSelectedObjectId(newObj.Object_ID);
        if (s.placeTemplate.objectType === 'Unit') {
          s.setPlaceTemplate(null);
          s.setActiveTool('select');
          ghostGroup.clear();
        }
        return;
      }

      // Move selected object to ground click
      if (s.isEditMode && s.activeTool === 'move' && s.selectedObjectId) {
        raycaster.setFromCamera(pointer, camera);
        const hitObj = raycaster.intersectObjects(interactables, true);
        if (hitObj.length > 0) {
          let cur: THREE.Object3D | null = hitObj[0].object;
          while (cur && !cur.userData?.objectId) cur = cur.parent;
          if (cur?.userData?.objectId) {
            s.setSelectedObjectId(cur.userData.objectId);
            return;
          }
        }
        const pt = getGroundPoint();
        if (pt) {
          const gx = snapToGrid(pt.x, 2, s.snapEnabled);
          const gz = snapToGrid(pt.z, 2, s.snapEnabled);
          const next = s.draftObjects.map((o) =>
            o.Object_ID === s.selectedObjectId
              ? { ...o, Position_X: gx, Position_Z: gz }
              : o,
          );
          s.commitDraftChange(next);
        }
        return;
      }

      // Raycast existing objects
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactables, true);
      if (hits.length > 0) {
        let cur: THREE.Object3D | null = hits[0].object;
        while (cur && !cur.userData?.objectId) cur = cur.parent;
        const hitId = cur?.userData?.objectId as string | undefined;
        if (!hitId) return;

        if (s.isEditMode && s.activeTool === 'delete') {
          s.commitDraftChange(s.draftObjects.filter((o) => o.Object_ID !== hitId));
          if (s.selectedObjectId === hitId) s.setSelectedObjectId(null);
          return;
        }

        if (s.isEditMode && s.activeTool === 'clone') {
          const src = s.draftObjects.find((o) => o.Object_ID === hitId);
          if (src && src.Object_Type !== 'Unit') {
            s.setPlaceTemplate({
              objectType: src.Object_Type,
              masterUnitId: '',
              name: src.Object_Name,
            });
            s.setPlaceRotationY(src.Rotation_Y);
            s.setActiveTool('place');
          } else {
            s.setSelectedObjectId(hitId);
          }
          return;
        }

        s.setSelectedObjectId(hitId);
      } else {
        s.setSelectedObjectId(null);
      }
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement ||
        document.activeElement instanceof HTMLSelectElement
      ) {
        return;
      }
      const s = stateRef.current;
      if (ev.code === 'KeyR') {
        s.handleRotateSelectedOrGhost();
        return;
      }
      if (ev.code === 'Escape') {
        s.setPlaceTemplate(null);
        s.setActiveTool('select');
        s.setSelectedObjectId(null);
        ghostGroup.clear();
        requestRender();
        return;
      }
      if (
        ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(
          ev.code,
        )
      ) {
        keysPressed.add(ev.code);
        requestRender();
      }
    };

    const onKeyUp = (ev: KeyboardEvent) => {
      keysPressed.delete(ev.code);
    };

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 600;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    threeRef.current = {
      scene,
      camera,
      controls,
      objectsGroup,
      ghostGroup,
      gridHelper,
      shadowTex,
      roadTex,
      interactables,
      requestRender,
      applyCameraMode,
    };

    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      groundTex.dispose();
      roadTex.dispose();
      shadowTex.dispose();
      renderer.dispose();
      threeRef.current = null;
    };
  }, []);

  // Sync scene meshes, grid visibility, and camera mouse lock whenever draft/mode changes
  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;

    ctx.gridHelper.visible = showGrid;
    ctx.objectsGroup.clear();
    ctx.interactables.length = 0;

    if (activeTool !== 'place') {
      ctx.ghostGroup.clear();
    }

    if (viewDim === '3d') {
      if (isEditMode && (activeTool === 'place' || activeTool === 'move')) {
        ctx.controls.mouseButtons = {
          LEFT: null as unknown as THREE.MOUSE,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.ROTATE,
        };
      } else {
        ctx.controls.mouseButtons = {
          LEFT: THREE.MOUSE.ROTATE,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        };
      }
    }

    for (const obj of draftObjects) {
      const isSelected = obj.Object_ID === selectedObjectId;
      let grp: THREE.Group;
      if (obj.Object_Type === 'Unit') {
        const unit = units.find((u) => u.Master_Unit_ID === obj.Master_Unit_ID);
        grp = buildCompositeBuildingGroup(obj, unit, ctx.shadowTex, isSelected, false);
      } else {
        grp = buildCompositeEnvironmentGroup(
          obj,
          ctx.roadTex,
          ctx.shadowTex,
          isSelected,
          false,
        );
      }
      grp.position.set(obj.Position_X, obj.Position_Y, obj.Position_Z);
      grp.rotation.set(obj.Rotation_X, obj.Rotation_Y, obj.Rotation_Z);
      grp.scale.set(obj.Scale_X || 1, obj.Scale_Y || 1, obj.Scale_Z || 1);
      grp.userData.objectId = obj.Object_ID;
      ctx.objectsGroup.add(grp);
      ctx.interactables.push(grp);
    }

    ctx.requestRender();
  }, [draftObjects, selectedObjectId, showGrid, units, isEditMode, activeTool, viewDim]);

  const handleToggleDim = (dim: '3d' | '2d') => {
    setViewDim(dim);
    threeRef.current?.applyCameraMode(dim);
  };

  const handleEnterEdit = () => {
    setIsEditMode(true);
    setActiveTool('select');
    setStatusNotice(null);
  };

  const handleExitEdit = () => {
    if (hasUnsavedChanges) {
      const ok = window.confirm(
        'Terdapat perubahan denah yang belum disimpan. Keluar tanpa menyimpan perubahan?',
      );
      if (!ok) return;
      setDraftObjects(wilayahServerObjects);
      setHasUnsavedChanges(false);
      setUndoStack([]);
      setRedoStack([]);
    }
    setPlaceTemplate(null);
    setActiveTool('select');
    setIsEditMode(false);
  };

  const handleSave = async () => {
    if (!selectedWilayah) return;
    setSaving(true);
    setStatusNotice(null);
    try {
      await onSaveLayout(selectedWilayah, serverVersion, draftObjects);
      setHasUnsavedChanges(false);
      setStatusNotice('Denah wilayah tersinkronisasi ke Google Sheets.');
    } catch (err: unknown) {
      setStatusNotice(err instanceof Error ? err.message : 'Gagal menyimpan denah.');
    } finally {
      setSaving(false);
    }
  };

  const selectedObj = draftObjects.find((o) => o.Object_ID === selectedObjectId) || null;
  const selectedUnit =
    selectedObj?.Object_Type === 'Unit'
      ? units.find((u) => u.Master_Unit_ID === selectedObj.Master_Unit_ID) || null
      : null;
  const selectedUnitResidents = selectedUnit
    ? penghuni.filter(
        (p) => p.Master_Unit_ID === selectedUnit.Master_Unit_ID && p.Status_Penghuni === 'Aktif',
      )
    : [];
  const selectedUnitInventory = selectedUnit
    ? inventaris.filter((i) => i.Master_Unit_ID === selectedUnit.Master_Unit_ID)
    : [];
  const selectedUnitQr = selectedUnit
    ? qrCodes.find((q) => q.QR_ID === selectedUnit.QR_ID && q.Status === 'Aktif') || null
    : null;

  const wilayahUnits = units.filter(
    (u) => !selectedWilayah || u.Wilayah.toUpperCase() === selectedWilayah.toUpperCase(),
  );

  const envCatalog: Array<{ type: Exclude<BuilderObjectType, 'Unit'>; label: string }> = [
    { type: 'Jalan Kompleks', label: 'Jalan Kompleks' },
    { type: 'Pos Keamanan', label: 'Pos Keamanan' },
    { type: 'Taman', label: 'Taman' },
    { type: 'Pohon', label: 'Pohon' },
    { type: 'Kantor Wilayah', label: 'Kantor Wilayah' },
  ];

  const containerClass = isEditMode
    ? 'fixed inset-0 z-40 flex flex-col bg-slate-900'
    : 'relative flex h-[calc(100vh-8.5rem)] min-h-[540px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-100';

  return (
    <div className={containerClass} data-testid="builder-map-root">
      {/* Top compact header bar */}
      <div className="z-10 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="builder-wilayah-select" className="text-xs font-semibold text-slate-700">
            Wilayah:
          </label>
          <select
            id="builder-wilayah-select"
            value={selectedWilayah}
            onChange={(e) => {
              if (hasUnsavedChanges) {
                const ok = window.confirm('Buang perubahan denah yang belum disimpan?');
                if (!ok) return;
              }
              setSelectedWilayah(e.target.value);
              setHasUnsavedChanges(false);
              setSelectedObjectId(null);
            }}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
          >
            {wilayahList.length === 0 && <option value="">Belum ada wilayah</option>}
            {wilayahList.map((w) => (
              <option key={w.Wilayah_ID} value={w.Kode_Wilayah}>
                {w.Kode_Wilayah} — {w.Nama_Wilayah}
              </option>
            ))}
          </select>
          <span className="font-mono-tabular text-xs text-slate-500">
            v{serverVersion} · {draftObjects.length} objek
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => handleToggleDim('3d')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 text-xs font-semibold ${
                viewDim === '3d' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <Box className="h-3.5 w-3.5" />
              3D
            </button>
            <button
              type="button"
              onClick={() => handleToggleDim('2d')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 text-xs font-semibold ${
                viewDim === '2d' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              2D
            </button>
          </div>

          {!isEditMode && canEdit && (
            <button
              type="button"
              onClick={handleEnterEdit}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit Denah Wilayah
            </button>
          )}

          {isEditMode && (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Menyimpan...' : 'Simpan Denah'}
              </button>
              <button
                type="button"
                onClick={handleExitEdit}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Eye className="h-3.5 w-3.5" />
                Kembali ke Mode View
              </button>
            </>
          )}
        </div>
      </div>

      {statusNotice && (
        <div className="z-10 border-b border-slate-200 bg-slate-900 px-4 py-2 text-xs font-medium text-white">
          {statusNotice}
        </div>
      )}

      {/* Main WebGL Viewport */}
      <div className="relative flex-1 overflow-hidden">
        <div ref={mountRef} className="h-full w-full" data-testid="threejs-canvas-mount" />

        {/* Edit Catalog Drawer (only in Edit Mode) */}
        {isEditMode && (
          <div className="absolute left-3 top-3 z-20 w-64 max-w-[82vw] rounded-xl border border-slate-700 bg-slate-900/95 text-slate-100 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2">
              <span className="text-xs font-bold">Katalog Unit & Lingkungan</span>
              <button
                type="button"
                onClick={() => setCatalogOpen((o) => !o)}
                aria-label="Toggle katalog builder"
                className="inline-flex h-8 w-8 items-center justify-center rounded text-slate-300 hover:bg-slate-800"
              >
                {catalogOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
            </div>
            {catalogOpen && (
              <div className="max-h-[55vh] space-y-3 overflow-y-auto p-3">
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold text-slate-400">
                    Unit Rumah ({wilayahUnits.length})
                  </p>
                  {wilayahUnits.length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      Tambahkan Master Unit pada menu Manajemen Rumah terlebih dahulu.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {wilayahUnits.map((u) => {
                        const placed = draftObjects.some((o) => o.Master_Unit_ID === u.Master_Unit_ID);
                        const cat = getCategoryColorInfo(u.Kategori_Mess);
                        return (
                          <button
                            key={u.Master_Unit_ID}
                            type="button"
                            onClick={() => {
                              setPlaceTemplate({
                                objectType: 'Unit',
                                masterUnitId: u.Master_Unit_ID,
                                name: `${u.Nomor_Rumah} (${u.Kategori_Mess})`,
                              });
                              setActiveTool('place');
                            }}
                            className="flex min-h-[40px] w-full items-center justify-between rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-left text-xs hover:border-blue-500"
                          >
                            <span className="truncate font-semibold text-white">
                              {u.Nomor_Rumah} · {u.Jumlah_Kamar}K
                            </span>
                            <span className="text-[10px]" style={{ color: cat.hex }}>
                              {placed ? 'Terpasang' : cat.badgeText}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <p className="mb-1.5 text-[11px] font-semibold text-slate-400">
                    Objek Lingkungan
                  </p>
                  <div className="grid grid-cols-1 gap-1.5">
                    {envCatalog.map((item) => (
                      <button
                        key={item.type}
                        type="button"
                        onClick={() => {
                          setPlaceTemplate({
                            objectType: item.type,
                            masterUnitId: '',
                            name: item.label,
                          });
                          setActiveTool('place');
                        }}
                        className="flex min-h-[38px] items-center justify-between rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-left text-xs text-slate-100 hover:border-blue-500"
                      >
                        <span>{item.label}</span>
                        <span className="text-[10px] text-slate-400">+ Letakkan</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Selected Building / Object Detail Panel */}
        {selectedObj && (
          <div className="absolute right-3 top-3 z-20 w-80 max-w-[90vw] rounded-xl border border-slate-200 bg-white p-4 shadow-lg">
            <div className="mb-3 flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  {selectedUnit ? `Rumah ${selectedUnit.Nomor_Rumah}` : selectedObj.Object_Name}
                </h4>
                <p className="text-xs text-slate-500">
                  {selectedUnit
                    ? `${selectedUnit.Wilayah} · ${selectedUnit.Kategori_Mess}`
                    : selectedObj.Object_Type}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedObjectId(null)}
                aria-label="Tutup detail bangunan"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {selectedUnit ? (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2.5">
                  <div>
                    <span className="text-slate-500">Kamar</span>
                    <p className="font-mono-tabular font-bold text-slate-900">
                      {selectedUnit.Jumlah_Kamar} Kamar
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Okupansi</span>
                    <p className="font-mono-tabular font-bold text-slate-900">
                      {selectedUnitResidents.length} / {selectedUnit.Kapasitas_Maksimum} org
                    </p>
                  </div>
                </div>

                <div>
                  <p className="mb-1 font-semibold text-slate-700">
                    Inventaris Ringkas ({selectedUnitInventory.length} item)
                  </p>
                  {selectedUnitInventory.length === 0 ? (
                    <p className="text-slate-500">Belum ada inventaris.</p>
                  ) : (
                    <ul className="max-h-28 space-y-1 overflow-y-auto">
                      {selectedUnitInventory.slice(0, 6).map((inv) => (
                        <li key={inv.Inventory_ID} className="flex justify-between text-slate-700">
                          <span>
                            {inv.Nama_Barang} ({inv.Jumlah})
                          </span>
                          <span className="font-medium text-slate-500">{inv.Kondisi_Barang}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {selectedUnitQr && (
                  <button
                    type="button"
                    onClick={() => onPreviewQr(selectedUnit, selectedUnitQr)}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <QrCode className="h-4 w-4" />
                    Preview & Cetak QR ({selectedUnit.Nomor_Rumah})
                  </button>
                )}
              </div>
            ) : (
              <div className="text-xs text-slate-600">
                <p>
                  Posisi: X={selectedObj.Position_X}, Z={selectedObj.Position_Z}
                </p>
                <p className="mt-1">
                  Rotasi Y: {Math.round((selectedObj.Rotation_Y * 180) / Math.PI)}°
                </p>
              </div>
            )}
          </div>
        )}

        {/* Collapsible Bottom Control Dock (only in Edit Mode, zero backdrop-filter over WebGL) */}
        {isEditMode && (
          <div className="pointer-events-none absolute bottom-3 left-0 right-0 z-20 flex flex-col items-center px-3">
            <button
              type="button"
              onClick={() => setDockCollapsed((c) => !c)}
              className="pointer-events-auto mb-1 inline-flex items-center gap-1 rounded-t-lg border border-b-0 border-slate-700 bg-slate-900 px-3 py-1 text-[11px] font-medium text-slate-200"
            >
              {dockCollapsed ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" /> Tampilkan Toolbar
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" /> Sembunyikan Toolbar
                </>
              )}
            </button>

            {!dockCollapsed && (
              <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setPlaceTemplate(null);
                    setActiveTool('select');
                  }}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ${
                    activeTool === 'select' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <MousePointer className="h-3.5 w-3.5" />
                  Select
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlaceTemplate(null);
                    setActiveTool('move');
                  }}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ${
                    activeTool === 'move' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Move className="h-3.5 w-3.5" />
                  Move
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlaceTemplate(null);
                    setActiveTool('clone');
                  }}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ${
                    activeTool === 'clone' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Clone
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlaceTemplate(null);
                    setActiveTool('delete');
                  }}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ${
                    activeTool === 'delete' ? 'bg-red-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
                <span className="mx-1 h-5 w-px bg-slate-700" aria-hidden="true" />
                <button
                  type="button"
                  onClick={handleRotateSelectedOrGhost}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                  title="Putar 90° (R)"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Rotate
                </button>
                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Undo
                </button>
                <button
                  type="button"
                  disabled={redoStack.length === 0}
                  onClick={handleRedo}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                  Redo
                </button>
                <button
                  type="button"
                  onClick={() => setShowGrid((g) => !g)}
                  className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold ${
                    showGrid ? 'bg-slate-700 text-white' : 'text-slate-400 hover:bg-slate-800'
                  }`}
                >
                  <Grid className="h-3.5 w-3.5" />
                  Grid
                </button>
                <button
                  type="button"
                  onClick={() => setSnapEnabled((s) => !s)}
                  className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold ${
                    snapEnabled ? 'bg-slate-700 text-white' : 'text-slate-400 hover:bg-slate-800'
                  }`}
                >
                  <Magnet className="h-3.5 w-3.5" />
                  Snap
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
