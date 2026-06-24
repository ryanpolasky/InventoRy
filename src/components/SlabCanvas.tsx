"use client";

import { Suspense, useCallback, useEffect, useRef, type ComponentRef } from "react";
import { Canvas } from "@react-three/fiber";
import { Environment, Lightformer, OrbitControls } from "@react-three/drei";
import { ACESFilmicToneMapping } from "three";
import type { GradedCard } from "@/lib/types";
import { styleFor } from "@/lib/grades";
import Slab from "./Slab";

export default function SlabCanvas({
  card,
  pulling = false,
  onLoaded,
}: {
  card: GradedCard;
  pulling?: boolean;
  onLoaded?: () => void;
}) {
  const style = styleFor(card.gradeType);
  const interacted = useRef(false);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);

  // runs on every control change. (1) keep the orbit target leashed to the slab:
  // zoomToCursor nudges the target toward the pointer, and without a bound a
  // zoom-in → move → zoom-out loop walks it (and the camera) away forever - so
  // clamp it to a small sphere around the slab center. (2) the first manual rotate
  // off the front-facing zero unlocks a full 360° spin (front-locked until then).
  const handleChange = useCallback(() => {
    const c = controls.current;
    if (!c) return;
    const t = c.target;
    const dx = t.x;
    const dy = t.y + 0.2; // center is (0, -0.2, 0)
    const dz = t.z;
    const max = 1.6;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > max * max) {
      const k = max / Math.sqrt(d2);
      t.set(dx * k, -0.2 + dy * k, dz * k);
    }
    if (!interacted.current && Math.abs(c.getAzimuthalAngle()) > 0.001) {
      interacted.current = true;
      c.minAzimuthAngle = -Infinity;
      c.maxAzimuthAngle = Infinity;
    }
  }, []);

  // a new card (prev/next) returns to the front-locked, ambient resting state.
  useEffect(() => {
    const c = controls.current;
    interacted.current = false;
    if (!c) return;
    c.minAzimuthAngle = -Math.PI / 2;
    c.maxAzimuthAngle = Math.PI / 2;
    // recenter the target - zoomToCursor drifts it, so reset per card.
    c.target.set(0, -0.2, 0);
    c.setAzimuthalAngle(0);
    c.update();
  }, [card.id]);

  return (
    <Canvas
      camera={{ position: [0, 0, 11], fov: 33 }}
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true, toneMapping: ACESFilmicToneMapping, toneMappingExposure: 0.82 }}
      style={{ width: "100%", height: "100%", touchAction: "none" }}
    >
      {/* direct studio lighting */}
      <ambientLight intensity={0.24} />
      <directionalLight position={[4, 6, 6]} intensity={1.28} castShadow />
      <directionalLight position={[-5, 2, 4]} intensity={0.48} color="#bcd2ff" />
      <pointLight position={[0, -3, 4]} intensity={0.26} color={style.glow} />
      {/* rear fill: lights the back of the slab (card back + barcode label) when
          spun around - without it the reverse is lit by ambient only and reads
          near-black, since every other light sits in front (+z). */}
      <directionalLight position={[-2, 3, -7]} intensity={1.45} color="#eaf0ff" />

      <Suspense fallback={null}>
        <Slab card={card} interactedRef={interacted} pulling={pulling} onLoaded={onLoaded} />

        {/* a small studio rig baked into an env map: bright strips that streak
            across the acrylic + foil as the slab turns. no external hdr. */}
        <Environment resolution={256}>
          <Lightformer
            form="rect"
            intensity={1.45}
            position={[0, 2.4, 4]}
            scale={[8, 2.4, 1]}
            color="#fff6e6"
          />
          <Lightformer
            form="rect"
            intensity={0.78}
            position={[-3.5, 0, 3]}
            rotation={[0, Math.PI / 2, 0]}
            scale={[6, 5, 1]}
            color="#cfe0ff"
          />
          <Lightformer
            form="rect"
            intensity={0.78}
            position={[3.5, 0, 3]}
            rotation={[0, -Math.PI / 2, 0]}
            scale={[6, 5, 1]}
            color="#ffe9cf"
          />
          <Lightformer
            form="ring"
            intensity={0.5}
            position={[0, -3, 2]}
            scale={[3, 3, 1]}
            color={style.glow}
          />
        </Environment>
      </Suspense>

      {/* azimuth starts hard-capped to the front hemisphere (the ambient resting
          state); the first manual rotate unlocks a full 360° spin (see handleChange).
          starts fully zoomed out (position z === maxDistance). the canvas now fills
          the whole open area (see InspectModal), so there's horizontal room; the
          target is dropped to the card center and minDistance held so the closest
          zoom still frames the entire card with no edges clipped. */}
      <OrbitControls
        ref={controls}
        makeDefault
        target={[0, -0.2, 0]}
        enablePan={false}
        enableZoom
        zoomToCursor
        minDistance={6.3}
        maxDistance={11}
        rotateSpeed={0.58}
        enableDamping
        dampingFactor={0.08}
        minPolarAngle={Math.PI * 0.2}
        maxPolarAngle={Math.PI * 0.8}
        minAzimuthAngle={-Math.PI / 2}
        maxAzimuthAngle={Math.PI / 2}
        onChange={handleChange}
      />
    </Canvas>
  );
}
