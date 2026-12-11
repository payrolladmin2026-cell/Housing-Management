import React, { useRef, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { Grid, OrbitControls, Text, ContactShadows } from '@react-three/drei'
import * as THREE from 'three'

const statusColor = (building, doors, occupants, tickets) => {
  const doorIds = doors.filter((d) => d.buildingId === building.id).map((d) => d.id)
  const openTicket = tickets.some((t) => doorIds.includes(t.doorId) && !['Selesai', 'Ditolak / Tidak Valid'].includes(t.status))
  if (openTicket) return '#F2A93B'
  const totalCapacity = doors.filter((d) => d.buildingId === building.id).reduce((sum, d) => sum + Number(d.capacity || 0), 0)
  const totalResidents = occupants.filter((p) => doorIds.includes(p.doorId) && p.active !== false).length
  return totalResidents >= totalCapacity && totalCapacity > 0 ? '#718096' : '#45B98D'
}

function Tree() {
  return <group>
    <mesh position={[0, .43, 0]} castShadow><cylinderGeometry args={[.11, .16, .86, 7]} /><meshStandardMaterial color="#9C7654" /></mesh>
    <mesh position={[0, 1.15, 0]} castShadow><coneGeometry args={[.62, 1.25, 7]} /><meshStandardMaterial color="#5B9B79" roughness={1} /></mesh>
    <mesh position={[0, 1.7, 0]} castShadow><coneGeometry args={[.43, .95, 7]} /><meshStandardMaterial color="#78B58A" roughness={1} /></mesh>
  </group>
}

function Road({ building }) {
  const width = Number(building.width || 9)
  const depth = Number(building.depth || 1.15)
  return <group position={[0, .035, 0]}>
    <mesh receiveShadow><boxGeometry args={[width, .08, depth]} /><meshStandardMaterial color="#AEB9C3" roughness={1} /></mesh>
    <mesh position={[0, .045, 0]}><boxGeometry args={[width * .9, .012, .035]} /><meshStandardMaterial color="#F6E7A5" /></mesh>
  </group>
}

function SmallStructure({ building, color }) {
  const isGuard = building.type === 'guard'
  const w = Number(building.width || (isGuard ? 1.5 : 2.2))
  const d = Number(building.depth || (isGuard ? 1.5 : 1.8))
  return <group>
    <mesh position={[0, .45, 0]} castShadow><boxGeometry args={[w, .9, d]} /><meshStandardMaterial color={isGuard ? '#E3E9EC' : '#D8E4E4'} /></mesh>
    <mesh position={[0, 1.02, 0]} castShadow><boxGeometry args={[w * 1.1, .18, d * 1.1]} /><meshStandardMaterial color={isGuard ? '#334A5B' : '#376D72'} /></mesh>
    <mesh position={[0, .32, -d / 2 - .012]}><boxGeometry args={[.32, .58, .035]} /><meshStandardMaterial color="#8B624D" /></mesh>
    <mesh position={[0, 1.5, 0]}><sphereGeometry args={[.12, 10, 8]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={.25} /></mesh>
    <Text position={[0, 1.85, 0]} fontSize={.22} color="#334155" anchorX="center" outlineWidth={.01} outlineColor="#FFFFFF">{building.label || (isGuard ? 'Pos Satpam' : 'Kantor')}</Text>
  </group>
}

function MovableObject({ building, builder, selected, onPick, onMove, children }) {
  const dragging = useRef(false)
  const lastPos = useRef([building.x || 0, building.z || 0])
  const onDown = (e) => {
    if (!builder) return
    e.stopPropagation(); dragging.current = true
    e.target.setPointerCapture?.(e.pointerId)
    onPick?.(building)
  }
  const onMovePointer = (e) => {
    if (!builder || !dragging.current) return
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    const point = new THREE.Vector3(); e.ray.intersectPlane(plane, point)
    const next = [Math.round(point.x), Math.round(point.z)]
    if (next[0] !== lastPos.current[0] || next[1] !== lastPos.current[1]) {
      lastPos.current = next; onMove?.(building.id, next[0], next[1])
    }
  }
  return <group position={[building.x || 0, 0, building.z || 0]} rotation={[0, (building.rotation || 0) * Math.PI / 180, 0]} onPointerDown={onDown} onPointerMove={onMovePointer} onPointerUp={() => { dragging.current = false }} onClick={(e) => { if (builder) { e.stopPropagation(); onPick?.(building) } }}>
    {selected && builder && <mesh position={[0, .045, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[1.05, 1.12, 40]} /><meshBasicMaterial color="#438CF4" side={THREE.DoubleSide} /></mesh>}
    {children}
  </group>
}

function House({ building, doors, occupants, tickets, onDoor, builder, selected, onPick, onMove }) {
  const isCouple = building.type === 'couple'
  const isExecutive = building.type === 'executive'
  const w = Number(building.width || (isCouple ? 2.7 : isExecutive ? 2.5 : 1.8))
  const d = Number(building.depth || (isCouple ? 2.15 : isExecutive ? 2.35 : 2))
  const color = statusColor(building, doors, occupants, tickets)
  const rotation = (building.rotation || 0) * Math.PI / 180
  const dragging = useRef(false)
  const lastPos = useRef([building.x || 0, building.z || 0])
  const units = doors.filter((door) => door.buildingId === building.id)
  const selectBuilding = (e) => { if (builder) { e.stopPropagation(); onPick?.(building) } }
  const onDown = (e) => {
    if (!builder) return
    e.stopPropagation()
    dragging.current = true
    e.target.setPointerCapture?.(e.pointerId)
    onPick?.(building)
  }
  const onMovePointer = (e) => {
    if (!builder || !dragging.current) return
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    const point = new THREE.Vector3()
    e.ray.intersectPlane(plane, point)
    const next = [Math.round(point.x), Math.round(point.z)]
    if (next[0] !== lastPos.current[0] || next[1] !== lastPos.current[1]) {
      lastPos.current = next
      onMove?.(building.id, next[0], next[1])
    }
  }
  const onUp = () => { dragging.current = false }
  return <group position={[building.x || 0, 0, building.z || 0]} rotation={[0, rotation, 0]}>
    <group onPointerDown={onDown} onPointerMove={onMovePointer} onPointerUp={onUp} onClick={selectBuilding}>
      {selected && builder && <mesh position={[0, .045, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[Math.max(w, d) * .64, Math.max(w, d) * .69, 40]} /><meshBasicMaterial color="#438CF4" side={THREE.DoubleSide} /></mesh>}
      <mesh position={[0, .65, 0]} castShadow receiveShadow><boxGeometry args={[w, 1.3, d]} /><meshStandardMaterial color={isExecutive ? '#E6DDD0' : '#F0EDE5'} roughness={.92} /></mesh>
      <mesh position={[0, 1.32, 0]} castShadow><boxGeometry args={[w + .18, .16, d + .18]} /><meshStandardMaterial color={isExecutive ? '#53677A' : '#7C9891'} roughness={.88} /></mesh>
      <mesh position={[0, 1.9, 0]} castShadow><coneGeometry args={[Math.max(w, d) * .72, .95, 4]} /><meshStandardMaterial color={isExecutive ? '#4A6177' : '#B66D58'} roughness={1} /></mesh>
      <mesh position={[0, 2.42, 0]}><sphereGeometry args={[.12, 12, 10]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={.32} /></mesh>
      {Array.from({ length: isCouple ? 2 : 1 }).map((_, index) => {
        const x = isCouple ? (index === 0 ? -w * .24 : w * .24) : 0
        return <mesh key={index} position={[x, .48, -d / 2 - .012]} castShadow>
          <boxGeometry args={[isCouple ? .36 : .42, .88, .055]} />
          <meshStandardMaterial color="#946C54" />
        </mesh>
      })}
      <mesh position={[-w * .27, .9, -d / 2 - .018]}><boxGeometry args={[.28, .34, .03]} /><meshStandardMaterial color="#9DC9CE" metalness={.12} roughness={.3} /></mesh>
      {isCouple && <mesh position={[w * .27, .9, -d / 2 - .018]}><boxGeometry args={[.28, .34, .03]} /><meshStandardMaterial color="#9DC9CE" metalness={.12} roughness={.3} /></mesh>}
      <Text position={[0, 2.7, 0]} fontSize={.24} color="#334155" anchorX="center" outlineWidth={.012} outlineColor="#FFFFFF">{building.label || 'Rumah'}</Text>
      {!isCouple && <Text position={[0, .26, -d / 2 - .065]} fontSize={.16} color="#FFFFFF" anchorX="center">{units[0]?.doorCode || ''}</Text>}
    </group>
    {units.map((door, index) => {
      const doorX = isCouple ? (door.side === 'left' ? -w * .24 : door.side === 'right' ? w * .24 : (index === 0 ? -.38 : .38)) : 0
      const residents = occupants.filter((p) => p.doorId === door.id && p.active !== false).length
      const doorTicket = tickets.some((t) => t.doorId === door.id && !['Selesai', 'Ditolak / Tidak Valid'].includes(t.status))
      const doorFull = residents >= Number(door.capacity || 0) && Number(door.capacity || 0) > 0
      const doorColor = doorTicket ? '#F2A93B' : doorFull ? '#718096' : '#45B98D'
      return <group key={door.id} position={[doorX, 0, -d / 2 - .1]} rotation={[0, 0, 0]}>
        {!builder && <mesh position={[0, .48, 0]} onClick={(e) => { e.stopPropagation(); onDoor?.(door) }}>
          <boxGeometry args={[isCouple ? .68 : .78, 1.12, .18]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>}
        <mesh position={[0, 1.48, 0]}><sphereGeometry args={[.105, 12, 8]} /><meshStandardMaterial color={doorColor} emissive={doorColor} emissiveIntensity={.55} /></mesh>
        <Text position={[0, -.04, .02]} fontSize={.17} color="#52616B" anchorX="center" outlineWidth={.01} outlineColor="#FFFFFF">{door.doorCode}</Text>
      </group>
    })}
  </group>
}

function PlacementGhost({ type, position }) {
  return <group position={[position[0], 0, position[1]]}>
    <mesh position={[0, .55, 0]}><boxGeometry args={[type === 'couple' ? 2.7 : 1.8, 1.1, 2]} /><meshStandardMaterial color="#438CF4" transparent opacity={.28} /></mesh>
    <mesh position={[0, 1.5, 0]}><coneGeometry args={[1.3, .8, 4]} /><meshStandardMaterial color="#438CF4" transparent opacity={.25} /></mesh>
  </group>
}

function SceneContent({ buildings, doors, occupants, tickets, onDoor, builder, selectedId, onPick, onMove, placementType, onPlace }) {
  const [hoverPoint, setHoverPoint] = useState([0, 0])
  const visibleHouses = buildings.filter((b) => ['couple', 'single', 'executive'].includes(b.type))
  return <>
    <color attach="background" args={['#EAF0F2']} />
    <fog attach="fog" args={['#EAF0F2', 21, 44]} />
    <ambientLight intensity={1.15} />
    <directionalLight position={[8, 15, 7]} intensity={2.2} castShadow shadow-mapSize-width={2048} shadow-mapSize-height={2048} />
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -.03, 0]} receiveShadow onPointerMove={(e) => {
      if (!builder || !placementType) return
      setHoverPoint([Math.round(e.point.x), Math.round(e.point.z)])
    }} onClick={(e) => {
      if (builder && placementType) { e.stopPropagation(); onPlace?.(Math.round(e.point.x), Math.round(e.point.z)) }
    }}>
      <planeGeometry args={[28, 22]} /><meshStandardMaterial color="#DCE7DE" roughness={1} />
    </mesh>
    <Grid position={[0, .005, 0]} args={[28, 22]} cellSize={1} cellThickness={.45} cellColor="#BCD0C5" sectionSize={5} sectionThickness={.9} sectionColor="#A4BDB1" fadeDistance={28} infiniteGrid={false} />
    {buildings.filter((b) => b.type === 'road').map((b) => <MovableObject key={b.id} building={b} builder={builder} selected={selectedId === b.id} onPick={onPick} onMove={onMove}><Road building={b} /></MovableObject>)}
    {buildings.filter((b) => b.type === 'tree').map((b) => <MovableObject key={b.id} building={b} builder={builder} selected={selectedId === b.id} onPick={onPick} onMove={onMove}><Tree /></MovableObject>)}
    {buildings.filter((b) => ['guard', 'office'].includes(b.type)).map((b) => <MovableObject key={b.id} building={b} builder={builder} selected={selectedId === b.id} onPick={onPick} onMove={onMove}><SmallStructure building={b} color={statusColor(b, doors, occupants, tickets)} /></MovableObject>)}
    {visibleHouses.map((building) => <House key={building.id} building={building} doors={doors} occupants={occupants} tickets={tickets} onDoor={onDoor} builder={builder} selected={selectedId === building.id} onPick={onPick} onMove={onMove} />)}
    {builder && placementType && <PlacementGhost type={placementType} position={hoverPoint} />}
    <ContactShadows position={[0, -.025, 0]} opacity={.28} scale={28} blur={2.6} far={8} />
    <OrbitControls makeDefault minPolarAngle={.22} maxPolarAngle={Math.PI / 2.08} minDistance={7} maxDistance={34} enableDamping dampingFactor={.08} rotateSpeed={.65} panSpeed={.8} />
  </>
}

export default function Scene3D(props) {
  return <Canvas shadows dpr={[1, 1.7]} camera={{ position: [13, 14, 13], fov: 36 }} gl={{ antialias: true, alpha: false }}>
    <SceneContent {...props} />
  </Canvas>
}
