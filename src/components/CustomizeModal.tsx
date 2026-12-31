import { useEffect, useRef, useState } from 'react';
import { Dices, X } from 'lucide-react';
import { drawCharacterTrailsWorld, drawRoundsCharacter } from '../game/characterArt';
import {
  COLOR_OPTIONS,
  createCosmeticMotionState,
  FACE_OPTIONS,
  getColorDef,
  HAT_OPTIONS,
  isTallHat,
  OUTFIT_OPTIONS,
  randomizeLoadout,
  stepCosmeticPhysics,
  type ColorId,
  type FaceId,
  type HatId,
  type OutfitId,
  type PlayerLoadout,
} from '../game/cosmetics';

interface CustomizeModalProps {
  loadout: PlayerLoadout;
  onChange: (next: PlayerLoadout) => void;
  onClose: () => void;
}

type CustomizeTab = 'color' | 'face' | 'hat' | 'outfit';

/**
 * Tiny crisp Canvas thumbnail rendering the exact shared vector face, hat, or outfit art.
 */
function CosmeticThumb({
  loadout,
  size = 52,
  radius = 13,
}: {
  loadout: PlayerLoadout;
  size?: number;
  radius?: number;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const tall = isTallHat(loadout.hatId);
    const effectiveR = tall ? Math.max(9.5, radius - 1.5) : radius;
    const cx = size * 0.5;
    const feetY = tall ? size * 0.88 : size * 0.8;
    const motion = createCosmeticMotionState();
    stepCosmeticPhysics(motion, cx, feetY - effectiveR, effectiveR, 60, 0, 1, 1, 0.016, 0.4);
    for (let i = 0; i < 4; i++) {
      stepCosmeticPhysics(
        motion,
        cx,
        feetY - effectiveR,
        effectiveR,
        90,
        0,
        1,
        1,
        0.016,
        0.4 + i * 0.02
      );
    }

    drawCharacterTrailsWorld(ctx, loadout, motion, effectiveR, 1);
    drawRoundsCharacter({
      ctx,
      cx,
      feetY,
      r: effectiveR,
      loadout,
      cosmetics: motion,
      aimAngle: -0.06,
      facing: 1,
      time: 0.65,
    });
  }, [loadout, size, radius]);

  return (
    <canvas
      ref={ref}
      style={{ width: size, height: size }}
      className="block pointer-events-none shrink-0"
      aria-hidden="true"
    />
  );
}

/**
 * Split minimalist dark-matte Character Customization modal with live interactive
 * preview (cursor-tracking face, breathing, secondary hat/cape/tendril/propeller physics, Jump/Dash test)
 * and 4 clean scrollable tabs: COLOR, FACE, HAT, OUTFIT.
 */
export function CustomizeModal({ loadout, onChange, onClose }: CustomizeModalProps) {
  const [tab, setTab] = useState<CustomizeTab>('color');
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const loadoutRef = useRef<PlayerLoadout>(loadout);
  loadoutRef.current = loadout;

  const animRef = useRef({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    scaleX: 1,
    scaleY: 1,
    tilt: 0,
    facing: 1 as 1 | -1,
    dashTimer: 0,
    dashDir: 1 as 1 | -1,
    squint: 0,
    mouseX: 260,
    mouseY: 180,
    hasMouse: false,
    blinkTimer: 2.2,
    blinkActive: 0,
    time: 0,
    ghosts: [] as Array<{
      x: number;
      y: number;
      r: number;
      scaleX: number;
      scaleY: number;
      life: number;
      color: string;
    }>,
    cosmetics: createCosmeticMotionState(),
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas) return;
    let rafId = 0;
    let last = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;

      const rect = canvas.getBoundingClientRect();
      const w = Math.max(240, rect.width || 360);
      const h = Math.max(240, rect.height || 340);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const st = animRef.current;
      st.time += dt;
      const curLoadout = loadoutRef.current;
      const colorDef = getColorDef(curLoadout.colorId);
      const groundY = h * 0.74;
      const baseX = w * 0.5;
      const r = Math.min(52, Math.max(38, w * 0.128));

      // Physics step for interactive Jump / Dash preview
      if (st.dashTimer > 0) {
        st.dashTimer = Math.max(0, st.dashTimer - dt);
        st.vx = st.dashDir * 520;
        st.vy *= 0.65;
        st.scaleX = 1.24;
        st.scaleY = 0.8;
        st.ghosts.push({
          x: baseX + st.x,
          y: groundY + st.y - r,
          r,
          scaleX: st.scaleX,
          scaleY: st.scaleY,
          life: 0.24,
          color: colorDef.dashTint,
        });
      } else {
        st.vy += 1280 * dt;
        const springX = -st.x * 16;
        st.vx = (st.vx + springX * dt) * Math.exp(-5.4 * dt);
      }

      st.x += st.vx * dt;
      st.y += st.vy * dt;

      if (st.x < -w * 0.28) {
        st.x = -w * 0.28;
        st.vx = Math.abs(st.vx) * 0.4;
      } else if (st.x > w * 0.28) {
        st.x = w * 0.28;
        st.vx = -Math.abs(st.vx) * 0.4;
      }

      let grounded = false;
      if (st.y >= 0) {
        if (st.vy > 180) {
          st.scaleX = 1.24;
          st.scaleY = 0.78;
        }
        st.y = 0;
        st.vy = 0;
        grounded = true;
      }

      const breath = grounded && st.dashTimer <= 0 ? Math.sin(st.time * 2.8) * 0.024 : 0;
      st.scaleX += (1 + breath - st.scaleX) * (1 - Math.exp(-12 * dt));
      st.scaleY += (1 - breath - st.scaleY) * (1 - Math.exp(-12 * dt));
      const targetTilt = Math.max(-0.22, Math.min(0.22, st.vx * 0.00045));
      st.tilt += (targetTilt - st.tilt) * (1 - Math.exp(-13 * dt));

      // Natural blinking
      if (st.blinkActive > 0) {
        st.blinkActive = Math.max(0, st.blinkActive - dt);
      } else {
        st.blinkTimer -= dt;
        if (st.blinkTimer <= 0) {
          st.blinkActive = 0.11;
          st.blinkTimer = 2.6 + Math.random() * 2.2;
        }
      }

      const cx = baseX + st.x;
      const feetY = groundY + st.y;
      const aimAngle = st.hasMouse
        ? Math.atan2(st.mouseY - (feetY - r), st.mouseX - cx)
        : Math.sin(st.time * 0.9) * 0.12;
      if (st.dashTimer > 0) {
        st.facing = st.dashDir;
      } else if (st.hasMouse) {
        st.facing = st.mouseX >= cx ? 1 : -1;
      }

      const targetSquint = st.dashTimer > 0 ? 0.65 : 0;
      st.squint += (targetSquint - st.squint) * (1 - Math.exp(-12 * dt));

      stepCosmeticPhysics(
        st.cosmetics,
        cx,
        feetY - r,
        r,
        st.vx,
        st.vy,
        st.facing,
        st.scaleY,
        dt,
        st.time
      );

      // Subtle moody gloomy-neon backdrop grid inside preview
      ctx.fillStyle = '#0D0E14';
      ctx.fillRect(0, 0, w, h);

      const glow = ctx.createRadialGradient(cx, feetY - r, r * 0.3, cx, feetY - r, w * 0.56);
      glow.addColorStop(0, `${colorDef.rim}18`);
      glow.addColorStop(1, 'rgba(13, 14, 20, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(255,255,255,0.045)';
      ctx.lineWidth = 1;
      const step = 32;
      for (let gx = (w % step) * 0.5; gx < w; gx += step) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = (h % step) * 0.5; gy < h; gy += step) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      // Platform line under feet
      ctx.fillStyle = '#141620';
      ctx.fillRect(w * 0.14, groundY + 2, w * 0.72, 10);
      ctx.strokeStyle = `${colorDef.rim}88`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(w * 0.14, groundY + 2);
      ctx.lineTo(w * 0.86, groundY + 2);
      ctx.stroke();

      // Dynamic ground shadow
      const heightRatio = Math.max(0.32, 1 - Math.abs(st.y) / 220);
      ctx.fillStyle = `rgba(0, 0, 0, ${(0.45 * heightRatio).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(cx, groundY + 1, r * 0.86 * heightRatio, 6 * heightRatio, 0, 0, Math.PI * 2);
      ctx.fill();

      // Dash afterimage ghosts
      for (let i = st.ghosts.length - 1; i >= 0; i--) {
        const g = st.ghosts[i];
        g.life -= dt;
        if (g.life <= 0) {
          st.ghosts.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = (g.life / 0.24) * 0.34;
        ctx.translate(g.x, g.y);
        ctx.scale(g.scaleX, g.scaleY);
        ctx.fillStyle = g.color;
        ctx.beginPath();
        ctx.arc(0, 0, g.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // World-space trails + character
      drawCharacterTrailsWorld(ctx, curLoadout, st.cosmetics, r, 1);
      drawRoundsCharacter({
        ctx,
        cx,
        feetY,
        r,
        loadout: curLoadout,
        cosmetics: st.cosmetics,
        scaleX: st.scaleX,
        scaleY: st.scaleY,
        tiltAngle: st.tilt,
        aimAngle,
        facing: st.facing,
        time: st.time,
        blinking: st.blinkActive > 0,
        squintAmount: st.squint,
      });

      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    animRef.current.mouseX = e.clientX - rect.left;
    animRef.current.mouseY = e.clientY - rect.top;
    animRef.current.hasMouse = true;
  };

  const handleTestJump = () => {
    const st = animRef.current;
    st.vy = -560;
    st.scaleX = 0.78;
    st.scaleY = 1.26;
    st.cosmetics.hatVelY = -120;
    st.cosmetics.jesterVel = (Math.random() > 0.5 ? 1 : -1) * 3.5;
  };

  const handleTestDash = () => {
    const st = animRef.current;
    st.dashDir = st.dashDir === 1 ? -1 : 1;
    st.dashTimer = 0.16;
    st.vy = -65;
  };

  const handleRandomize = () => {
    onChange(randomizeLoadout());
    handleTestJump();
  };

  const activeColor = getColorDef(loadout.colorId);
  const activeFace = FACE_OPTIONS.find((f) => f.id === loadout.faceId)?.name ?? 'Classic';
  const activeHat = HAT_OPTIONS.find((h) => h.id === loadout.hatId)?.name ?? 'None';
  const activeOutfit =
    OUTFIT_OPTIONS.find((o) => o.id === loadout.outfitId)?.name ?? 'Classic Minimal';

  const setColor = (colorId: ColorId) => onChange({ ...loadout, colorId });
  const setFace = (faceId: FaceId) => onChange({ ...loadout, faceId });
  const setHat = (hatId: HatId) => onChange({ ...loadout, hatId });
  const setOutfit = (outfitId: OutfitId) => onChange({ ...loadout, outfitId });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Character Loadout Customization"
      data-testid="customize-modal"
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#090A0F]/82 p-4 sm:p-6"
    >
      <div className="w-full max-w-[960px] h-[min(600px,90vh)] bg-[#12131A] border border-white/14 rounded-sm overflow-hidden flex flex-col">
        {/* Top Bar */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3.5 border-b border-white/10">
          <div className="flex items-baseline gap-3 min-w-0">
            <h2 className="shrink-0 text-sm font-semibold uppercase tracking-[0.16em] text-[#F1F5F9]">
              Loadout
            </h2>
            <span className="font-mono-hud text-[11px] text-[#94A3B8] truncate">
              {activeColor.name} · {activeFace} · {activeHat} · {activeOutfit}
            </span>
          </div>

          <div className="shrink-0 flex items-center gap-2">
            <button
              type="button"
              data-testid="customize-randomize"
              onClick={handleRandomize}
              className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#191B24] border border-white/14 text-[#E2E8F0] text-[11px] font-medium uppercase tracking-[0.1em] rounded-sm hover:border-white/35 hover:text-white transition-colors whitespace-nowrap"
            >
              <Dices className="w-3.5 h-3.5" aria-hidden="true" />
              Randomize
            </button>
            <button
              type="button"
              aria-label="Close customization"
              onClick={onClose}
              className="cursor-pointer w-8 h-8 flex items-center justify-center rounded-sm bg-[#191B24] border border-white/14 text-[#94A3B8] hover:text-white hover:border-white/35 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Split Body: Left Live Interactive Preview · Right 4 Tabs + Scrollable Grid */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[1.02fr_1.08fr] overflow-hidden">
          {/* Left: Live Interactive Character Preview */}
          <div className="relative flex flex-col border-b md:border-b-0 md:border-r border-white/10 bg-[#0D0E14] min-h-[220px]">
            <canvas
              ref={previewRef}
              onMouseMove={handleMouseMove}
              onMouseLeave={() => {
                animRef.current.hasMouse = false;
              }}
              aria-label="Interactive character preview"
              className="w-full h-full block cursor-crosshair"
            />

            <div className="pointer-events-auto absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2">
              <button
                type="button"
                data-testid="preview-jump-btn"
                onClick={handleTestJump}
                className="cursor-pointer px-4 py-1.5 bg-[#141620]/95 border border-white/20 text-[#F1F5F9] text-[11px] font-mono-hud uppercase tracking-[0.12em] rounded-sm hover:border-white/50 transition-colors whitespace-nowrap"
              >
                Jump
              </button>
              <button
                type="button"
                data-testid="preview-dash-btn"
                onClick={handleTestDash}
                className="cursor-pointer px-4 py-1.5 bg-[#141620]/95 border text-[#F1F5F9] text-[11px] font-mono-hud uppercase tracking-[0.12em] rounded-sm hover:brightness-125 transition-all whitespace-nowrap"
                style={{ borderColor: `${activeColor.rim}99` }}
              >
                Dash
              </button>
            </div>
          </div>

          {/* Right: 4 Clean Tabs + Scrollable Selector Grid + Pinned Footer */}
          <div className="flex flex-col min-h-0 p-4 sm:p-5 gap-3">
            <div className="shrink-0 grid grid-cols-4 gap-1 p-1 bg-[#0D0E14] border border-white/10 rounded-sm">
              {(['color', 'face', 'hat', 'outfit'] as const).map((t) => {
                const active = tab === t;
                return (
                  <button
                    key={t}
                    type="button"
                    data-testid={`customize-tab-${t}`}
                    aria-pressed={active}
                    onClick={() => setTab(t)}
                    className={`cursor-pointer py-2 text-[11px] font-semibold uppercase tracking-[0.12em] rounded-sm transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#202330] text-[#F1F5F9]'
                        : 'text-[#8F96AA] hover:text-[#E2E8F0]'
                    }`}
                  >
                    {t}
                  </button>
                );
              })}
            </div>

            {/* Scrollable Tab Content */}
            <div className="flex-1 min-h-0 overflow-y-auto pr-1 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.18)_transparent]">
              {/* Category 1: COLOR (12 curated palettes) */}
              {tab === 'color' && (
                <div className="grid grid-cols-3 gap-2">
                  {COLOR_OPTIONS.map((col) => {
                    const active = loadout.colorId === col.id;
                    return (
                      <button
                        key={col.id}
                        type="button"
                        data-color-id={col.id}
                        aria-pressed={active}
                        onClick={() => setColor(col.id)}
                        className="cursor-pointer group flex flex-col items-center gap-2 p-2.5 rounded-sm border bg-[#0E1017] transition-colors"
                        style={{
                          borderColor: active ? col.rim : 'rgba(255,255,255,0.09)',
                          backgroundColor: active ? `${col.rim}18` : '#0E1017',
                        }}
                      >
                        <span
                          className="w-8 h-8 rounded-full border-2 block transition-transform group-hover:scale-105"
                          style={{
                            backgroundColor: col.body,
                            borderColor: col.rim,
                          }}
                          aria-hidden="true"
                        />
                        <span className="text-[11px] font-medium text-[#CBD5E1] leading-tight text-center truncate w-full">
                          {col.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Category 2: FACE (16 minimal, crazy & creepy faces) */}
              {tab === 'face' && (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {FACE_OPTIONS.map((face) => {
                    const active = loadout.faceId === face.id;
                    return (
                      <button
                        key={face.id}
                        type="button"
                        data-face-id={face.id}
                        aria-pressed={active}
                        onClick={() => setFace(face.id)}
                        className="cursor-pointer flex flex-col items-center gap-0.5 px-1.5 py-2 rounded-sm border bg-[#0E1017] transition-colors"
                        style={{
                          borderColor: active ? activeColor.rim : 'rgba(255,255,255,0.09)',
                          backgroundColor: active ? `${activeColor.rim}16` : '#0E1017',
                        }}
                      >
                        <CosmeticThumb
                          loadout={{
                            colorId: loadout.colorId,
                            faceId: face.id,
                            hatId: 'none',
                            outfitId: 'classic',
                          }}
                          size={48}
                          radius={14}
                        />
                        <span className="text-[10.5px] font-medium text-[#CBD5E1] leading-tight text-center truncate w-full">
                          {face.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Category 3: HAT (24 crisp vector hats) */}
              {tab === 'hat' && (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {HAT_OPTIONS.map((hat) => {
                    const active = loadout.hatId === hat.id;
                    return (
                      <button
                        key={hat.id}
                        type="button"
                        data-hat-id={hat.id}
                        aria-pressed={active}
                        onClick={() => setHat(hat.id)}
                        className="cursor-pointer flex flex-col items-center gap-0.5 px-1.5 py-2 rounded-sm border bg-[#0E1017] transition-colors"
                        style={{
                          borderColor: active ? activeColor.rim : 'rgba(255,255,255,0.09)',
                          backgroundColor: active ? `${activeColor.rim}16` : '#0E1017',
                        }}
                      >
                        <CosmeticThumb
                          loadout={{
                            colorId: loadout.colorId,
                            faceId: loadout.faceId,
                            hatId: hat.id,
                            outfitId: 'classic',
                          }}
                          size={50}
                          radius={12}
                        />
                        <span className="text-[10.5px] font-medium text-[#CBD5E1] leading-tight text-center truncate w-full">
                          {hat.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Category 4: OUTFIT / SKIN (22 minimalist, crazy & creepy skins) */}
              {tab === 'outfit' && (
                <div className="grid grid-cols-2 gap-2">
                  {OUTFIT_OPTIONS.map((outfit) => {
                    const active = loadout.outfitId === outfit.id;
                    return (
                      <button
                        key={outfit.id}
                        type="button"
                        data-outfit-id={outfit.id}
                        aria-pressed={active}
                        onClick={() => setOutfit(outfit.id)}
                        className="cursor-pointer flex items-center gap-2.5 px-2.5 py-2 rounded-sm border bg-[#0E1017] text-left transition-colors"
                        style={{
                          borderColor: active ? activeColor.rim : 'rgba(255,255,255,0.09)',
                          backgroundColor: active ? `${activeColor.rim}16` : '#0E1017',
                        }}
                      >
                        <CosmeticThumb
                          loadout={{
                            colorId: loadout.colorId,
                            faceId: 'classic',
                            hatId: 'none',
                            outfitId: outfit.id,
                          }}
                          size={44}
                          radius={12}
                        />
                        <span className="text-[11px] font-medium text-[#CBD5E1] truncate">
                          {outfit.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Pinned Footer */}
            <div className="shrink-0 pt-2 border-t border-white/10 flex items-center justify-between gap-2">
              <span className="font-mono-hud text-[10px] uppercase tracking-[0.14em] text-[#64748B]">
                {tab === 'color'
                  ? `${COLOR_OPTIONS.length} colors`
                  : tab === 'face'
                    ? `${FACE_OPTIONS.length} faces`
                    : tab === 'hat'
                      ? `${HAT_OPTIONS.length} hats`
                      : `${OUTFIT_OPTIONS.length} skins`}
              </span>
              <button
                type="button"
                data-testid="customize-done"
                onClick={onClose}
                className="cursor-pointer px-6 py-2 bg-[#F1F5F9] text-[#0E0F14] text-xs font-semibold uppercase tracking-[0.14em] rounded-sm hover:bg-white transition-colors whitespace-nowrap"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
