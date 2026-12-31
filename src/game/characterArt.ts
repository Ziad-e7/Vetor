// Shared ultra-sharp Canvas2D vector renderer for ROUNDS circular characters:
// 12 curated color palettes, 16 expressive faces, 24 hats with secondary bounce/motion physics,
// 22 outfits/skins, cursor-tracking eyes (blink, squint, widen, X X death), and flowing trails.
// 100% pure Canvas2D vector paths with zero per-frame shadowBlur for rock-solid 60fps.

import {
  getColorDef,
  type CosmeticMotionState,
  type FaceId,
  type HatId,
  type OutfitId,
  type PlayerLoadout,
} from './cosmetics';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const value =
    clean.length === 3
      ? parseInt(
          clean
            .split('')
            .map((c) => c + c)
            .join(''),
          16
        )
      : parseInt(clean, 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function chromaColor(time: number, offset = 0, lightness = 64): string {
  const hue = (((time * 135 + offset) % 360) + 360) % 360;
  return `hsl(${hue.toFixed(0)}, 92%, ${lightness}%)`;
}

function chromaRgba(time: number, offset: number, alpha: number, lightness = 64): string {
  const hue = (((time * 135 + offset) % 360) + 360) % 360;
  return `hsla(${hue.toFixed(0)}, 92%, ${lightness}%, ${alpha})`;
}

export interface DrawCharacterParams {
  ctx: CanvasRenderingContext2D;
  cx: number;
  feetY: number;
  r: number;
  loadout: PlayerLoadout;
  cosmetics?: CosmeticMotionState;
  scaleX?: number;
  scaleY?: number;
  tiltAngle?: number;
  aimAngle?: number;
  facing?: 1 | -1;
  time?: number;
  hitFlash?: boolean;
  slowed?: boolean;
  empowered?: boolean;
  widened?: boolean;
  blinking?: boolean;
  squintAmount?: number; // 0..1 slight aiming/shooting squint
  deadEyes?: boolean; // X X eyes right before shattering
  rimOverride?: string;
  alpha?: number;
  /** Optional world-space overlay hook drawn inside body transform (e.g. aegis/poison/dash halos) */
  beforeBody?: () => void;
}

/**
 * Draws flowing world-space cape, bandana ribbons, shadow tendrils, and loose mummy bandage
 * BEFORE the tilted body transform so physics trails drift naturally in arena coordinates.
 */
export function drawCharacterTrailsWorld(
  ctx: CanvasRenderingContext2D,
  loadout: PlayerLoadout,
  cosmetics: CosmeticMotionState | undefined,
  r: number,
  alpha = 1
): void {
  if (!cosmetics || !cosmetics.initialized) return;
  const color = getColorDef(loadout.colorId);

  ctx.save();
  ctx.globalAlpha *= alpha;

  // Flowing Cape / Scarf (behind body)
  if (loadout.outfitId === 'cape' && cosmetics.capePoints.length >= 2) {
    const pts = cosmetics.capePoints;
    const last = pts.length - 1;
    const topPts: { x: number; y: number }[] = [];
    const botPts: { x: number; y: number }[] = [];

    for (let i = 0; i <= last; i++) {
      const t = i / last;
      const topSpread = r * (0.12 + t * 0.14);
      const botSpread = r * (0.18 + Math.sin(t * Math.PI * 0.85) * 0.26 + t * 0.08);
      topPts.push({ x: pts[i].x, y: pts[i].y - topSpread });
      botPts.push({ x: pts[i].x, y: pts[i].y + botSpread });
    }

    const tailDir = Math.sign(pts[last].x - pts[0].x) || -1;
    const tipMidX = (topPts[last].x + botPts[last].x) * 0.5 + tailDir * r * 0.1;
    const tipMidY = (topPts[last].y + botPts[last].y) * 0.5;

    ctx.beginPath();
    ctx.moveTo(topPts[0].x, topPts[0].y);
    for (let i = 1; i < topPts.length; i++) {
      const prev = topPts[i - 1];
      const curr = topPts[i];
      ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + curr.x) * 0.5, (prev.y + curr.y) * 0.5);
    }
    ctx.lineTo(topPts[last].x, topPts[last].y);
    ctx.quadraticCurveTo(tipMidX, tipMidY, botPts[last].x, botPts[last].y);
    for (let i = botPts.length - 2; i >= 0; i--) {
      const next = botPts[i + 1];
      const curr = botPts[i];
      ctx.quadraticCurveTo(next.x, next.y, (next.x + curr.x) * 0.5, (next.y + curr.y) * 0.5);
    }
    ctx.lineTo(botPts[0].x, botPts[0].y);
    ctx.closePath();

    ctx.fillStyle = hexToRgba(color.accentDark, 0.94);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(color.rim, 0.78);
    ctx.lineWidth = Math.max(1.2, r * 0.055);
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y + r * 0.03);
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      ctx.quadraticCurveTo(
        prev.x,
        prev.y + r * 0.06,
        (prev.x + curr.x) * 0.5,
        (prev.y + curr.y) * 0.5 + r * 0.07
      );
    }
    ctx.strokeStyle = hexToRgba(color.body, 0.36);
    ctx.lineWidth = Math.max(1, r * 0.04);
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Shadow Tendrils (3 dark wispy creeping physics trails behind player)
  if (loadout.outfitId === 'shadow-tendrils' && cosmetics.shadowTrails) {
    const edgeHue = color.id === 'obsidian-matte' ? '#A855F7' : color.rim;
    const strokeSmoothChain = (pts: typeof cosmetics.capePoints) => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1];
        const curr = pts[i];
        ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + curr.x) * 0.5, (prev.y + curr.y) * 0.5);
      }
      const tail = pts[pts.length - 1];
      ctx.lineTo(tail.x, tail.y);
      ctx.stroke();
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let t = 0; t < cosmetics.shadowTrails.length; t++) {
      const pts = cosmetics.shadowTrails[t];
      if (pts.length < 2) continue;
      const baseW = r * (t === 1 ? 0.34 : 0.23);
      // Outer neon wisp glow
      ctx.strokeStyle = hexToRgba(edgeHue, 0.34);
      ctx.lineWidth = baseW + Math.max(1.6, r * 0.1);
      strokeSmoothChain(pts);
      // Inner void-black wisp body
      ctx.strokeStyle = 'rgba(7, 6, 12, 0.94)';
      ctx.lineWidth = baseW;
      strokeSmoothChain(pts);
      // Tapered wispy inner edge
      const last = pts[pts.length - 1];
      ctx.fillStyle = hexToRgba(edgeHue, 0.55);
      ctx.beginPath();
      ctx.arc(last.x, last.y, Math.max(1.2, baseW * 0.22), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Mummy Wrap loose trailing bandage strip
  if (loadout.outfitId === 'mummy-wrap' && cosmetics.mummyStrip && cosmetics.mummyStrip.length >= 2) {
    const pts = cosmetics.mummyStrip;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#D6CEB8';
    ctx.lineWidth = Math.max(2.6, r * 0.22);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + curr.x) * 0.5, (prev.y + curr.y) * 0.5);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(92, 82, 62, 0.55)';
    ctx.lineWidth = Math.max(1, r * 0.045);
    ctx.stroke();
  }

  // Shinobi Bandana twin flowing ribbons
  if (loadout.hatId === 'shinobi-bandana') {
    const drawRibbon = (pts: typeof cosmetics.ribbonA, width: number, fill: string) => {
      if (pts.length < 2) return;
      ctx.strokeStyle = fill;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();
    };
    drawRibbon(cosmetics.ribbonB, Math.max(2.2, r * 0.16), hexToRgba(color.body, 0.85));
    drawRibbon(cosmetics.ribbonA, Math.max(2.6, r * 0.19), hexToRgba(color.rim, 0.95));
  }

  ctx.restore();
}

function drawOutfitExteriorBehind(
  ctx: CanvasRenderingContext2D,
  outfitId: OutfitId,
  r: number,
  color: ReturnType<typeof getColorDef>,
  time: number
): void {
  if (outfitId === 'shadow-tendrils') {
    // Subtle dark aura haze hugging the body silhouette
    ctx.save();
    ctx.fillStyle = 'rgba(6, 4, 12, 0.42)';
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (outfitId === 'radioactive') {
    // Pulsing toxic core aura behind body
    const pulse = 0.86 + Math.sin(time * 5.2) * 0.14;
    ctx.save();
    ctx.fillStyle = `rgba(163, 230, 53, ${(0.18 * pulse).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.28 + Math.sin(time * 5.2) * 0.06), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (outfitId === 'chroma-shift') {
    ctx.save();
    ctx.fillStyle = chromaRgba(time, 0, 0.22);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawOutfitOverlay(
  ctx: CanvasRenderingContext2D,
  outfitId: OutfitId,
  r: number,
  color: ReturnType<typeof getColorDef>,
  time: number
): void {
  if (outfitId === 'classic' || outfitId === 'chroma-shift') return;

  // Exterior orbital/energy outfits
  if (outfitId === 'void-aura') {
    ctx.save();
    ctx.strokeStyle = hexToRgba(color.rim, 0.45);
    ctx.lineWidth = Math.max(1.1, r * 0.06);
    ctx.beginPath();
    ctx.ellipse(0, r * 0.04, r * 1.48, r * 0.46, -0.22, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 3; i++) {
      const a = time * 2.4 + (i * Math.PI * 2) / 3;
      const sx = Math.cos(a) * r * 1.46;
      const sy = Math.sin(a) * r * 0.46 + r * 0.04;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(Math.PI / 4 + time);
      ctx.fillStyle = i === 0 ? '#D946EF' : color.rim;
      const d = Math.max(2.1, r * 0.12);
      ctx.fillRect(-d * 0.5, -d * 0.5, d, d);
      ctx.restore();
    }
    ctx.restore();
    return;
  }

  if (outfitId === 'orbiting-moons') {
    ctx.save();
    // Faint orbital tilt ring
    ctx.strokeStyle = hexToRgba(color.rim, 0.28);
    ctx.lineWidth = Math.max(1, r * 0.045);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.5, r * 0.52, -0.28, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 2; i++) {
      const a = time * 2.9 + i * Math.PI;
      const ox = Math.cos(a) * r * 1.5;
      const oy = Math.sin(a) * r * 0.52;
      const cosR = Math.cos(-0.28);
      const sinR = Math.sin(-0.28);
      const mx = ox * cosR - oy * sinR;
      const my = ox * sinR + oy * cosR;
      const mr = Math.max(2.2, r * (i === 0 ? 0.17 : 0.13));

      ctx.fillStyle = i === 0 ? '#E2E8F0' : color.rim;
      ctx.beginPath();
      ctx.arc(mx, my, mr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0B0D14';
      ctx.lineWidth = Math.max(0.9, r * 0.04);
      ctx.stroke();
      // Tiny satellite dot
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(mx - mr * 0.28, my - mr * 0.2, mr * 0.24, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (outfitId === 'tesla-coils') {
    ctx.save();
    // Twin side coil nodes
    for (const side of [-1, 1] as const) {
      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = Math.max(1, r * 0.055);
      ctx.beginPath();
      ctx.roundRect(side * r * 0.96 - r * 0.1, -r * 0.22, r * 0.2, r * 0.44, r * 0.06);
      ctx.fill();
      ctx.stroke();
    }
    // Animated crisp electric arcs zapping around the rim
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let arc = 0; arc < 3; arc++) {
      const baseAngle = time * 4.5 + (arc * Math.PI * 2) / 3;
      const span = 0.72;
      ctx.strokeStyle = arc % 2 === 0 ? '#67E8F9' : '#E0F2FE';
      ctx.lineWidth = Math.max(1.1, r * 0.065);
      ctx.beginPath();
      for (let s = 0; s <= 4; s++) {
        const a = baseAngle + (s / 4) * span;
        const jitter =
          s === 0 || s === 4 ? 0 : Math.sin(time * 38 + arc * 7 + s * 13) * (r * 0.16);
        const rr = r * 1.12 + jitter;
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Clipped interior outfits — stay cleanly wrapped around circular body without cluttering eyes
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r - 0.6, 0, Math.PI * 2);
  ctx.clip();

  switch (outfitId) {
    case 'cape': {
      ctx.fillStyle = hexToRgba(color.accentDark, 0.92);
      ctx.fillRect(-r, r * 0.42, r * 2, r * 0.34);
      ctx.fillStyle = color.rim;
      ctx.fillRect(-r, r * 0.42, r * 2, Math.max(1.2, r * 0.07));
      ctx.fillStyle = color.highlight;
      ctx.beginPath();
      ctx.arc(0, r * 0.56, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'tactical-vest': {
      ctx.fillStyle = 'rgba(13, 16, 23, 0.86)';
      ctx.beginPath();
      ctx.roundRect(-r * 0.72, r * 0.42, r * 1.44, r * 0.72, r * 0.14);
      ctx.fill();
      ctx.fillRect(-r * 0.68, r * 0.1, r * 0.24, r * 0.46);
      ctx.fillRect(r * 0.44, r * 0.1, r * 0.24, r * 0.46);
      ctx.strokeStyle = hexToRgba(color.rim, 0.72);
      ctx.lineWidth = Math.max(1.1, r * 0.065);
      ctx.beginPath();
      ctx.moveTo(-r * 0.64, r * 0.62);
      ctx.lineTo(r * 0.64, r * 0.62);
      ctx.stroke();
      ctx.fillStyle = color.rim;
      ctx.fillRect(-r * 0.16, r * 0.54, r * 0.32, r * 0.16);
      break;
    }

    case 'cyber-collar': {
      ctx.fillStyle = 'rgba(10, 13, 20, 0.92)';
      ctx.beginPath();
      ctx.moveTo(-r * 1.05, r * 0.28);
      ctx.lineTo(-r * 0.56, r * 0.52);
      ctx.lineTo(0, r * 0.42);
      ctx.lineTo(r * 0.56, r * 0.52);
      ctx.lineTo(r * 1.05, r * 0.28);
      ctx.lineTo(r * 1.05, r * 1.15);
      ctx.lineTo(-r * 1.05, r * 1.15);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = color.rim;
      ctx.lineWidth = Math.max(1.4, r * 0.09);
      ctx.beginPath();
      ctx.moveTo(-r * 0.96, r * 0.3);
      ctx.lineTo(-r * 0.54, r * 0.52);
      ctx.lineTo(0, r * 0.42);
      ctx.lineTo(r * 0.54, r * 0.52);
      ctx.lineTo(r * 0.96, r * 0.3);
      ctx.stroke();

      ctx.fillStyle = color.highlight;
      ctx.fillRect(-r * 0.045, r * 0.44, r * 0.09, r * 0.52);
      break;
    }

    case 'tuxedo-bowtie': {
      ctx.fillStyle = '#0B0D14';
      ctx.fillRect(-r, r * 0.38, r * 2, r * 0.8);
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.moveTo(-r * 0.36, r * 0.36);
      ctx.lineTo(r * 0.36, r * 0.36);
      ctx.lineTo(0, r * 0.92);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = color.id === 'crisp-white' ? '#F43F5E' : color.rim;
      ctx.beginPath();
      ctx.moveTo(-r * 0.28, r * 0.38);
      ctx.lineTo(-r * 0.28, r * 0.58);
      ctx.lineTo(0, r * 0.48);
      ctx.lineTo(r * 0.28, r * 0.58);
      ctx.lineTo(r * 0.28, r * 0.38);
      ctx.lineTo(0, r * 0.48);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'ronin-sash': {
      ctx.strokeStyle = '#11131A';
      ctx.lineWidth = r * 0.28;
      ctx.beginPath();
      ctx.moveTo(-r * 1.1, r * 0.72);
      ctx.lineTo(r * 1.1, r * 0.14);
      ctx.stroke();

      ctx.strokeStyle = color.rim;
      ctx.lineWidth = Math.max(1.2, r * 0.065);
      ctx.beginPath();
      ctx.moveTo(-r * 1.1, r * 0.59);
      ctx.lineTo(r * 1.1, r * 0.01);
      ctx.stroke();

      ctx.fillStyle = color.highlight;
      ctx.save();
      ctx.translate(r * 0.15, r * 0.39);
      ctx.rotate(-0.24);
      ctx.fillRect(-r * 0.14, -r * 0.1, r * 0.28, r * 0.2);
      ctx.restore();
      break;
    }

    case 'mecha-plating': {
      ctx.strokeStyle = 'rgba(10, 14, 22, 0.55)';
      ctx.lineWidth = Math.max(1.3, r * 0.075);
      ctx.beginPath();
      ctx.moveTo(-r, r * 0.44);
      ctx.lineTo(-r * 0.38, r * 0.44);
      ctx.lineTo(-r * 0.18, r * 0.62);
      ctx.lineTo(r * 0.18, r * 0.62);
      ctx.lineTo(r * 0.38, r * 0.44);
      ctx.lineTo(r, r * 0.44);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-r * 0.48, r * 0.48);
      ctx.lineTo(-r * 0.48, r);
      ctx.moveTo(r * 0.48, r * 0.48);
      ctx.lineTo(r * 0.48, r);
      ctx.stroke();

      ctx.fillStyle = hexToRgba(color.rim, 0.35);
      ctx.beginPath();
      ctx.arc(0, r * 0.78, r * 0.17, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color.id === 'obsidian-matte' ? '#00D4FF' : '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, r * 0.78, r * 0.085, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'street-hoodie': {
      ctx.fillStyle = 'rgba(12, 15, 22, 0.85)';
      ctx.beginPath();
      ctx.arc(0, r * 1.12, r * 0.96, Math.PI * 1.12, Math.PI * 1.88);
      ctx.fill();

      ctx.strokeStyle = hexToRgba(color.rim, 0.8);
      ctx.lineWidth = Math.max(1.2, r * 0.065);
      ctx.beginPath();
      ctx.arc(0, r * 1.12, r * 0.94, Math.PI * 1.18, Math.PI * 1.82);
      ctx.stroke();

      ctx.strokeStyle = '#F1F5F9';
      ctx.lineWidth = Math.max(1.2, r * 0.07);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.22, r * 0.36);
      ctx.lineTo(-r * 0.22, r * 0.68);
      ctx.moveTo(r * 0.22, r * 0.36);
      ctx.lineTo(r * 0.22, r * 0.62);
      ctx.stroke();
      break;
    }

    case 'hazard-stripes': {
      ctx.fillStyle = 'rgba(12, 14, 18, 0.9)';
      ctx.fillRect(-r, r * 0.46, r * 2, r * 0.62);

      ctx.fillStyle = color.id === 'solar-amber' ? '#FBBF24' : '#F59E0B';
      for (let i = -3; i <= 3; i++) {
        const bx = i * r * 0.36;
        ctx.beginPath();
        ctx.moveTo(bx, r * 0.48);
        ctx.lineTo(bx + r * 0.16, r * 0.48);
        ctx.lineTo(bx - r * 0.08, r * 1.05);
        ctx.lineTo(bx - r * 0.24, r * 1.05);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'shadow-tendrils': {
      // Lower creeping shadow fade inside body
      const grad = ctx.createLinearGradient(0, r * 0.2, 0, r);
      grad.addColorStop(0, 'rgba(6, 4, 12, 0)');
      grad.addColorStop(1, 'rgba(6, 4, 12, 0.72)');
      ctx.fillStyle = grad;
      ctx.fillRect(-r, r * 0.2, r * 2, r * 0.85);
      break;
    }

    case 'stitched-doll': {
      // Minimalist patchwork panel + crisp X-stitches along seams
      ctx.fillStyle = hexToRgba(color.accentDark, 0.42);
      ctx.beginPath();
      ctx.arc(-r * 0.52, r * 0.52, r * 0.65, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(10, 12, 18, 0.78)';
      ctx.lineWidth = Math.max(1.2, r * 0.065);
      ctx.beginPath();
      ctx.moveTo(-r * 0.9, r * 0.44);
      ctx.quadraticCurveTo(0, r * 0.28, r * 0.95, r * 0.5);
      ctx.stroke();

      // Tiny vertical cross-stitches
      for (let i = -3; i <= 3; i++) {
        const sx = i * r * 0.24;
        const sy = r * 0.37 + Math.abs(i) * r * 0.015;
        ctx.beginPath();
        ctx.moveTo(sx - r * 0.04, sy - r * 0.09);
        ctx.lineTo(sx + r * 0.04, sy + r * 0.09);
        ctx.stroke();
      }
      break;
    }

    case 'glitch-static': {
      // Subtle flickering RGB-split horizontal scanlines
      const tick = Math.floor(time * 12);
      for (let i = 0; i < 6; i++) {
        const gy = -r * 0.8 + ((i * 0.32 + ((tick * 0.17 + i * 0.31) % 0.3)) * r);
        const shift = (((tick + i * 5) % 3) - 1) * r * 0.12;
        const gh = Math.max(1.1, r * 0.06);
        ctx.fillStyle = 'rgba(0, 255, 255, 0.38)';
        ctx.fillRect(-r + shift, gy, r * 1.1, gh);
        ctx.fillStyle = 'rgba(255, 0, 128, 0.38)';
        ctx.fillRect(-r * 0.1 - shift, gy + gh * 0.6, r * 1.2, gh);
      }
      // Crisp faint CRT scan bands
      ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
      for (let sy = -r; sy < r; sy += Math.max(3, r * 0.18)) {
        ctx.fillRect(-r, sy, r * 2, Math.max(1, r * 0.055));
      }
      break;
    }

    case 'ribcage': {
      // Darkened torso plate + crisp glowing ribcage pattern kept below eyes
      ctx.fillStyle = 'rgba(10, 11, 18, 0.84)';
      ctx.beginPath();
      ctx.ellipse(0, r * 0.68, r * 0.72, r * 0.56, 0, 0, Math.PI * 2);
      ctx.fill();

      const bone = color.id === 'crisp-white' ? '#E2E8F0' : '#F8FAFC';
      ctx.strokeStyle = bone;
      ctx.lineWidth = Math.max(1.3, r * 0.085);
      ctx.lineCap = 'round';
      // Sternum spine
      ctx.beginPath();
      ctx.moveTo(0, r * 0.36);
      ctx.lineTo(0, r * 0.94);
      ctx.stroke();
      // 3 symmetric rib arcs
      for (let i = 0; i < 3; i++) {
        const ry = r * (0.44 + i * 0.18);
        const rw = r * (0.46 - i * 0.07);
        ctx.beginPath();
        ctx.moveTo(-rw, ry + r * 0.06);
        ctx.quadraticCurveTo(0, ry - r * 0.06, rw, ry + r * 0.06);
        ctx.stroke();
      }
      break;
    }

    case 'mummy-wrap': {
      // Layered diagonal minimalist bandage wraps across lower & side body (keeps face clear)
      ctx.strokeStyle = '#DDD5BE';
      ctx.lineWidth = Math.max(2.6, r * 0.2);
      const bands: Array<[number, number, number, number]> = [
        [-r * 1.1, r * 0.42, r * 1.1, r * 0.66],
        [-r * 1.1, r * 0.72, r * 1.1, r * 0.46],
        [-r * 1.1, r * 0.88, r * 1.1, r * 0.74],
      ];
      for (const [x1, y1, x2, y2] of bands) {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(92, 82, 62, 0.55)';
      ctx.lineWidth = Math.max(1, r * 0.04);
      for (const [x1, y1, x2, y2] of bands) {
        ctx.beginPath();
        ctx.moveTo(x1, y1 + r * 0.09);
        ctx.lineTo(x2, y2 + r * 0.09);
        ctx.stroke();
      }
      // Subtle top bandage brow strip
      ctx.strokeStyle = '#DDD5BE';
      ctx.lineWidth = Math.max(2.2, r * 0.16);
      ctx.beginPath();
      ctx.moveTo(-r * 1.1, -r * 0.56);
      ctx.lineTo(r * 1.1, -r * 0.66);
      ctx.stroke();
      break;
    }

    case 'cracked-core': {
      // Dark matte cracked shell with glowing energy veins spider-webbing along rim & lower torso
      ctx.fillStyle = 'rgba(10, 12, 18, 0.74)';
      ctx.fillRect(-r, -r, r * 2, r * 2);

      const coreGlow = color.id === 'obsidian-matte' ? '#F43F5E' : color.rim;
      ctx.strokeStyle = coreGlow;
      ctx.lineWidth = Math.max(1.2, r * 0.07);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      // Lower central fracture
      ctx.moveTo(0, r * 0.36);
      ctx.lineTo(-r * 0.14, r * 0.58);
      ctx.lineTo(r * 0.1, r * 0.76);
      ctx.lineTo(-r * 0.04, r * 1.02);
      // Left branch
      ctx.moveTo(-r * 0.14, r * 0.58);
      ctx.lineTo(-r * 0.54, r * 0.46);
      ctx.lineTo(-r * 0.88, r * 0.72);
      // Right branch
      ctx.moveTo(r * 0.1, r * 0.76);
      ctx.lineTo(r * 0.58, r * 0.56);
      ctx.lineTo(r * 0.92, r * 0.38);
      // Upper-left temple hairline crack
      ctx.moveTo(-r * 0.55, -r * 0.95);
      ctx.lineTo(-r * 0.44, -r * 0.62);
      ctx.lineTo(-r * 0.68, -r * 0.42);
      ctx.stroke();

      // Tiny bright hot center
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-r * 0.14, r * 0.58, Math.max(1.1, r * 0.07), 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'radioactive': {
      // Glowing lime core base + tiny pulsing hazard trefoil on chest
      const pulse = 0.7 + Math.sin(time * 6) * 0.3;
      ctx.fillStyle = `rgba(163, 230, 53, ${(0.28 * pulse).toFixed(3)})`;
      ctx.fillRect(-r, r * 0.32, r * 2, r * 0.75);

      ctx.save();
      ctx.translate(0, r * 0.64);
      ctx.rotate(time * 1.1);
      ctx.fillStyle = '#A3E635';
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, r * 0.28, a, a + Math.PI * 0.34);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#111808';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }

    case 'caution-tape': {
      // Crossed diagonal bright yellow/black caution tape bands across lower body
      const drawTape = (y0: number, y1: number) => {
        ctx.save();
        const angle = Math.atan2(y1 - y0, r * 2.2);
        ctx.translate(0, (y0 + y1) * 0.5);
        ctx.rotate(angle);
        ctx.fillStyle = '#FACC15';
        ctx.fillRect(-r * 1.25, -r * 0.13, r * 2.5, r * 0.26);
        ctx.fillStyle = '#11131A';
        for (let i = -4; i <= 4; i++) {
          const sx = i * r * 0.32;
          ctx.beginPath();
          ctx.moveTo(sx, -r * 0.13);
          ctx.lineTo(sx + r * 0.14, -r * 0.13);
          ctx.lineTo(sx + r * 0.02, r * 0.13);
          ctx.lineTo(sx - r * 0.12, r * 0.13);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      };
      drawTape(r * 0.44, r * 0.72);
      drawTape(r * 0.74, r * 0.48);
      break;
    }

    case 'cyber-circuit': {
      // Clean glowing microchip trace lines framing the lower rim and sides
      ctx.strokeStyle = color.id === 'crisp-white' ? '#22D3EE' : color.highlight;
      ctx.lineWidth = Math.max(1, r * 0.055);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const traces: Array<Array<[number, number]>> = [
        [[-r * 0.85, r * 0.5], [-r * 0.48, r * 0.5], [-r * 0.26, r * 0.72], [-r * 0.26, r * 0.92]],
        [[r * 0.85, r * 0.5], [r * 0.48, r * 0.5], [r * 0.26, r * 0.72], [r * 0.26, r * 0.92]],
        [[0, r * 0.46], [0, r * 0.82]],
        [[-r * 0.72, -r * 0.52], [-r * 0.46, -r * 0.52], [-r * 0.32, -r * 0.68]],
        [[r * 0.72, -r * 0.52], [r * 0.46, -r * 0.52], [r * 0.32, -r * 0.68]],
      ];
      ctx.fillStyle = color.id === 'crisp-white' ? '#67E8F9' : '#FFFFFF';
      for (const path of traces) {
        ctx.beginPath();
        ctx.moveTo(path[0][0], path[0][1]);
        for (let i = 1; i < path.length; i++) {
          ctx.lineTo(path[i][0], path[i][1]);
        }
        ctx.stroke();
        const end = path[path.length - 1];
        ctx.beginPath();
        ctx.arc(end[0], end[1], Math.max(1.2, r * 0.07), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }

  ctx.restore();

  // Floating toxic bubbles outside clip for Radioactive
  if (outfitId === 'radioactive') {
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const cycle = (time * 0.85 + i * 0.33) % 1;
      const bx = Math.sin(time * 2.2 + i * 2.4) * r * 0.85 + (i - 1) * r * 0.55;
      const by = r * 0.6 - cycle * r * 2.1;
      const br = Math.max(1.4, r * (0.1 - cycle * 0.04));
      ctx.fillStyle = `rgba(190, 242, 100, ${((1 - cycle) * 0.85).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawFaceVector(params: {
  ctx: CanvasRenderingContext2D;
  faceId: FaceId;
  r: number;
  eyeCenterX: number;
  eyeCenterY: number;
  eyeSpacing: number;
  lookX: number;
  lookY: number;
  eyeColor: string;
  pupilGlint: string;
  rimColor: string;
  color: ReturnType<typeof getColorDef>;
  widened: boolean;
  blinking: boolean;
  squintAmount: number;
  deadEyes: boolean;
  hitFlash: boolean;
  time: number;
}): void {
  const {
    ctx,
    faceId,
    r,
    eyeCenterX,
    eyeCenterY,
    eyeSpacing,
    lookX,
    lookY,
    eyeColor,
    pupilGlint,
    color,
    widened,
    blinking,
    squintAmount,
    deadEyes,
    hitFlash,
    time,
  } = params;

  const baseEyeR = widened ? r * 0.19 : r * 0.145;
  const clampedSquint = deadEyes ? 0 : Math.max(0, Math.min(1, squintAmount));
  const eyeRy = widened ? baseEyeR * 1.18 : baseEyeR * (1 - clampedSquint * 0.46);
  const pupilR = Math.max(1.1, baseEyeR * 0.34);

  // Universal crisp X X death eyes right before shattering
  if (deadEyes) {
    ctx.strokeStyle = eyeColor;
    ctx.lineWidth = Math.max(2, r * 0.11);
    ctx.lineCap = 'round';
    for (let side = -1; side <= 1; side += 2) {
      const ex = eyeCenterX + side * eyeSpacing * (0.8 + Math.abs(lookY) * 0.2);
      const ey = eyeCenterY;
      const xs = baseEyeR * 0.92;
      ctx.beginPath();
      ctx.moveTo(ex - xs, ey - xs);
      ctx.lineTo(ex + xs, ey + xs);
      ctx.moveTo(ex + xs, ey - xs);
      ctx.lineTo(ex - xs, ey + xs);
      ctx.stroke();
    }
    return;
  }

  // Helper for standard ROUNDS oval eye
  const drawStandardEye = (ex: number, ey: number, erx = baseEyeR, ery = eyeRy) => {
    if (blinking && !widened) {
      ctx.strokeStyle = eyeColor;
      ctx.lineWidth = Math.max(1.8, r * 0.1);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex - erx, ey);
      ctx.lineTo(ex + erx, ey);
      ctx.stroke();
    } else {
      ctx.fillStyle = eyeColor;
      ctx.beginPath();
      ctx.ellipse(ex, ey, erx, ery, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pupilGlint;
      ctx.beginPath();
      ctx.arc(
        ex + lookX * (erx * 0.28),
        ey + lookY * (ery * 0.26) - ery * 0.22,
        Math.max(1.0, erx * 0.34),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  };

  switch (faceId) {
    case 'classic': {
      for (let side = -1; side <= 1; side += 2) {
        const ex = eyeCenterX + side * eyeSpacing * (0.8 + Math.abs(lookY) * 0.2);
        drawStandardEye(ex, eyeCenterY);
      }
      break;
    }

    case 'focused': {
      // Sharp angled anime/tactical squinted eyes
      ctx.fillStyle = eyeColor;
      for (let side = -1; side <= 1; side += 2) {
        const ex = eyeCenterX + side * eyeSpacing * 0.92;
        const ey = eyeCenterY;
        if (blinking && !widened) {
          ctx.strokeStyle = eyeColor;
          ctx.lineWidth = Math.max(1.8, r * 0.1);
          ctx.beginPath();
          ctx.moveTo(ex - r * 0.17, ey);
          ctx.lineTo(ex + r * 0.17, ey);
          ctx.stroke();
          continue;
        }
        ctx.save();
        ctx.translate(ex, ey);
        ctx.rotate(side * -0.22);
        ctx.beginPath();
        ctx.ellipse(0, 0, baseEyeR * 1.15, eyeRy * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = pupilGlint;
        ctx.beginPath();
        ctx.arc(lookX * r * 0.05, lookY * r * 0.02, pupilR * 0.95, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = eyeColor;
      }
      break;
    }

    case 'chill': {
      // Half-lidded unbothered eyes
      for (let side = -1; side <= 1; side += 2) {
        const ex = eyeCenterX + side * eyeSpacing * 0.88;
        const ey = eyeCenterY;
        ctx.fillStyle = eyeColor;
        ctx.beginPath();
        ctx.arc(ex, ey, baseEyeR * 1.05, 0, Math.PI);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = eyeColor;
        ctx.lineWidth = Math.max(1.6, r * 0.095);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ex - baseEyeR * 1.25, ey - r * 0.01);
        ctx.lineTo(ex + baseEyeR * 1.25, ey - r * 0.01);
        ctx.stroke();
        ctx.fillStyle = pupilGlint;
        ctx.beginPath();
        ctx.arc(
          ex + lookX * baseEyeR * 0.35,
          ey + baseEyeR * 0.36 + lookY * baseEyeR * 0.12,
          pupilR * 0.85,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      break;
    }

    case 'cyclops': {
      // One large glowing central eye tracking the mouse
      const er = widened ? r * 0.36 : r * 0.31;
      const ry = blinking && !widened ? r * 0.05 : er * (1 - clampedSquint * 0.35);
      ctx.fillStyle = '#0B0D14';
      ctx.beginPath();
      ctx.ellipse(eyeCenterX, eyeCenterY, er, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      if (!(blinking && !widened)) {
        const irisColor = color.id === 'obsidian-matte' ? '#00D4FF' : hitFlash ? '#0F1016' : '#F8FAFC';
        ctx.fillStyle = irisColor;
        ctx.beginPath();
        ctx.arc(eyeCenterX + lookX * er * 0.25, eyeCenterY + lookY * ry * 0.22, er * 0.52, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0B0D14';
        ctx.beginPath();
        ctx.arc(eyeCenterX + lookX * er * 0.34, eyeCenterY + lookY * ry * 0.3, er * 0.24, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(eyeCenterX + lookX * er * 0.2 - er * 0.12, eyeCenterY + lookY * ry * 0.1 - er * 0.14, er * 0.14, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'psycho-grin': {
      // Wide manic eyes + sharp jagged smile
      for (let side = -1; side <= 1; side += 2) {
        const ex = eyeCenterX + side * eyeSpacing * 0.96;
        const ey = eyeCenterY - r * 0.07;
        const er = baseEyeR * (side === -1 ? 1.24 : 1.05);
        ctx.fillStyle = '#F8FAFC';
        ctx.beginPath();
        ctx.arc(ex, ey, er, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0B0D14';
        ctx.lineWidth = Math.max(1.2, r * 0.065);
        ctx.stroke();
        ctx.fillStyle = '#0B0D14';
        ctx.beginPath();
        ctx.arc(ex + lookX * er * 0.34, ey + lookY * er * 0.3, Math.max(1.1, er * 0.34), 0, Math.PI * 2);
        ctx.fill();
      }
      // Sharp jagged smile
      const my = eyeCenterY + r * 0.32;
      const mw = r * 0.44;
      ctx.strokeStyle = '#0B0D14';
      ctx.lineWidth = Math.max(1.5, r * 0.085);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(eyeCenterX - mw, my - r * 0.04);
      ctx.lineTo(eyeCenterX - mw * 0.55, my + r * 0.13);
      ctx.lineTo(eyeCenterX - mw * 0.18, my - r * 0.02);
      ctx.lineTo(eyeCenterX + mw * 0.18, my + r * 0.13);
      ctx.lineTo(eyeCenterX + mw * 0.55, my - r * 0.02);
      ctx.lineTo(eyeCenterX + mw, my - r * 0.04);
      ctx.stroke();
      break;
    }

    case 'spiral': {
      // Hypnotic rotating spiral eyes with crisp white disc backdrop so swirls read at all sizes
      for (let side = -1; side <= 1; side += 2) {
        const ex = eyeCenterX + side * eyeSpacing * 0.96;
        const ey = eyeCenterY;
        const maxR = baseEyeR * 1.24;
        ctx.fillStyle = '#F8FAFC';
        ctx.beginPath();
        ctx.arc(ex, ey, maxR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0B0D14';
        ctx.lineWidth = Math.max(0.9, r * 0.05);
        ctx.stroke();

        ctx.strokeStyle = '#0B0D14';
        ctx.lineWidth = Math.max(0.9, r * 0.058);
        ctx.lineCap = 'round';
        ctx.beginPath();
        const turns = 1.65;
        const steps = 18;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const a = side * (t * turns * Math.PI * 2 + time * 6.2);
          const sr = t * (maxR * 0.86);
          const px = ex + lookX * r * 0.03 + Math.cos(a) * sr;
          const py = ey + lookY * r * 0.03 + Math.sin(a) * sr;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      break;
    }

    case 'twitchy': {
      // Asymmetric O o wide/tiny pupils that subtly jitter
      const jitterX = Math.sin(time * 41) * r * 0.03;
      const jitterY = Math.cos(time * 37) * r * 0.03;
      for (let side = -1; side <= 1; side += 2) {
        const ex = eyeCenterX + side * eyeSpacing * 0.94 + (side === 1 ? jitterX : 0);
        const ey = eyeCenterY + (side === 1 ? jitterY : -jitterY * 0.5);
        const er = baseEyeR * (side === -1 ? 1.28 : 0.78);
        ctx.fillStyle = '#F8FAFC';
        ctx.beginPath();
        ctx.arc(ex, ey, er, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0B0D14';
        ctx.lineWidth = Math.max(1.2, r * 0.065);
        ctx.stroke();
        ctx.fillStyle = '#0B0D14';
        const pr = side === -1 ? er * 0.28 : er * 0.48;
        ctx.beginPath();
        ctx.arc(
          ex + lookX * er * 0.34 + (side === -1 ? jitterX : 0),
          ey + lookY * er * 0.32,
          Math.max(1.0, pr),
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      break;
    }

    case 'angry-x': {
      // Furious furrowed brows with glowing slits
      const slitColor = color.id === 'coral-crimson' ? '#FDE047' : '#F43F5E';
      for (let side = -1; side <= 1; side += 2) {
        const ex = eyeCenterX + side * eyeSpacing * 0.92;
        const ey = eyeCenterY + r * 0.04;
        // Glowing sharp slit
        ctx.fillStyle = slitColor;
        ctx.save();
        ctx.translate(ex, ey);
        ctx.rotate(side * -0.28);
        ctx.beginPath();
        ctx.ellipse(0, 0, baseEyeR * 1.12, eyeRy * 0.46, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        // Heavy furious brow
        ctx.strokeStyle = '#0B0D14';
        ctx.lineWidth = Math.max(2, r * 0.12);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ex - side * baseEyeR * 1.15, ey - r * 0.04);
        ctx.lineTo(ex + side * baseEyeR * 1.15, ey - r * 0.25);
        ctx.stroke();
      }
      break;
    }

    case 'derp': {
      // Silly cross-eyed pupils + tiny tongue sticking out
      for (let side = -1; side <= 1; side += 2) {
        const ex = eyeCenterX + side * eyeSpacing * 0.95;
        const ey = eyeCenterY + (side === -1 ? -r * 0.04 : r * 0.04);
        const er = baseEyeR * 1.18;
        ctx.fillStyle = '#F8FAFC';
        ctx.beginPath();
        ctx.arc(ex, ey, er, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0B0D14';
        ctx.lineWidth = Math.max(1.2, r * 0.06);
        ctx.stroke();
        // Crossed inward pupils slightly swayed by aim
        ctx.fillStyle = '#0B0D14';
        ctx.beginPath();
        ctx.arc(
          ex - side * er * 0.34 + lookX * er * 0.16,
          ey + lookY * er * 0.22,
          Math.max(1.1, er * 0.38),
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      // Goofy tiny smile & pink tongue
      ctx.strokeStyle = '#0B0D14';
      ctx.lineWidth = Math.max(1.4, r * 0.075);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(eyeCenterX - r * 0.24, eyeCenterY + r * 0.3);
      ctx.quadraticCurveTo(eyeCenterX, eyeCenterY + r * 0.42, eyeCenterX + r * 0.24, eyeCenterY + r * 0.3);
      ctx.stroke();
      ctx.fillStyle = '#FB7185';
      ctx.beginPath();
      ctx.arc(eyeCenterX + r * 0.1, eyeCenterY + r * 0.39, r * 0.11, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'glitch-led': {
      // Horizontal glowing digital visor eyes that flicker
      const flicker = Math.sin(time * 24) > -0.78;
      const ledColor = color.id === 'obsidian-matte' ? '#22D3EE' : '#00D4FF';
      ctx.fillStyle = '#080A10';
      ctx.beginPath();
      ctx.roundRect(eyeCenterX - r * 0.56, eyeCenterY - r * 0.2, r * 1.12, r * 0.38, r * 0.09);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(ledColor, 0.55);
      ctx.lineWidth = Math.max(1, r * 0.05);
      ctx.stroke();
      if (flicker) {
        const shift = Math.sin(time * 31) > 0.85 ? r * 0.06 : 0;
        ctx.fillStyle = ledColor;
        for (let side = -1; side <= 1; side += 2) {
          const ex = eyeCenterX + side * r * 0.24 + lookX * r * 0.06 + shift;
          const ey = eyeCenterY - r * 0.01 + lookY * r * 0.04;
          ctx.fillRect(ex - r * 0.14, ey - r * 0.055, r * 0.28, Math.max(1.8, r * 0.11));
        }
      }
      break;
    }

    case 'hollow-void': {
      // Deep black eye sockets with tiny pinprick glowing pupils
      const pinColor = color.id === 'obsidian-matte' ? '#F8FAFC' : color.highlight;
      for (let side = -1; side <= 1; side += 2) {
        const ex = eyeCenterX + side * eyeSpacing * 0.94;
        const ey = eyeCenterY;
        ctx.fillStyle = '#050509';
        ctx.beginPath();
        ctx.ellipse(ex, ey, baseEyeR * 1.16, eyeRy * 1.32, 0, 0, Math.PI * 2);
        ctx.fill();
        if (!blinking) {
          ctx.fillStyle = pinColor;
          ctx.beginPath();
          ctx.arc(ex + lookX * r * 0.07, ey + lookY * r * 0.07, Math.max(1.0, r * 0.048), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }

    case 'spider': {
      // 6 eerie glowing arachnid eyes arranged in an arc
      const dotColor = color.id === 'coral-crimson' ? '#FDE047' : '#F43F5E';
      const layout: Array<[number, number, number]> = [
        [-0.38, -0.14, 0.075],
        [-0.2, -0.22, 0.095],
        [-0.18, 0.02, 0.115],
        [0.18, 0.02, 0.115],
        [0.2, -0.22, 0.095],
        [0.38, -0.14, 0.075],
      ];
      for (const [ox, oy, sr] of layout) {
        const ex = eyeCenterX + ox * r;
        const ey = eyeCenterY + oy * r;
        const er = Math.max(1.1, sr * r);
        ctx.fillStyle = '#0B070B';
        ctx.beginPath();
        ctx.arc(ex, ey, er * 1.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = dotColor;
        ctx.beginPath();
        ctx.arc(ex + lookX * er * 0.2, ey + lookY * er * 0.2, er * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'stitched': {
      // Hollow eyes + dark stitched-shut mouth line
      for (let side = -1; side <= 1; side += 2) {
        const ex = eyeCenterX + side * eyeSpacing * 0.9;
        drawStandardEye(ex, eyeCenterY - r * 0.06, baseEyeR * 0.92, eyeRy * 0.95);
      }
      const my = eyeCenterY + r * 0.3;
      const mw = r * 0.36;
      ctx.strokeStyle = '#0B0D14';
      ctx.lineWidth = Math.max(1.5, r * 0.08);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(eyeCenterX - mw, my);
      ctx.lineTo(eyeCenterX + mw, my);
      ctx.stroke();
      for (let i = -2; i <= 2; i++) {
        const sx = eyeCenterX + i * mw * 0.38;
        ctx.beginPath();
        ctx.moveTo(sx, my - r * 0.09);
        ctx.lineTo(sx, my + r * 0.09);
        ctx.stroke();
      }
      break;
    }

    case 'shadow-smile': {
      // No eyes at all — just a wide, eerie glowing curved grin that subtly follows aim
      const my = eyeCenterY + r * 0.08;
      const mw = r * 0.56;
      const grinGlow = color.id === 'obsidian-matte' ? '#F8FAFC' : '#090B12';
      ctx.strokeStyle = color.id === 'obsidian-matte' ? '#F8FAFC' : '#05060B';
      ctx.lineWidth = Math.max(2.2, r * 0.13);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(eyeCenterX - mw, my - r * 0.06);
      ctx.quadraticCurveTo(eyeCenterX + lookX * r * 0.08, my + r * 0.42 + lookY * r * 0.06, eyeCenterX + mw, my - r * 0.06);
      ctx.stroke();

      ctx.strokeStyle = color.id === 'obsidian-matte' ? '#22D3EE' : grinGlow;
      ctx.lineWidth = Math.max(1, r * 0.045);
      // Tiny eerie inner grin highlight dots
      for (let i = -2; i <= 2; i++) {
        const tx = eyeCenterX + i * mw * 0.32;
        const ty = my + r * (0.14 - Math.abs(i) * 0.032);
        ctx.fillStyle = '#F8FAFC';
        ctx.beginPath();
        ctx.arc(tx, ty, Math.max(0.8, r * 0.036), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'skull': {
      // Minimalist hollow skull eyes + nose slit + vertical teeth lines
      for (let side = -1; side <= 1; side += 2) {
        const ex = eyeCenterX + side * eyeSpacing * 0.94;
        const ey = eyeCenterY - r * 0.07;
        ctx.fillStyle = '#08090F';
        ctx.beginPath();
        ctx.ellipse(ex, ey, baseEyeR * 1.15, eyeRy * 1.24, side * 0.12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#F8FAFC';
        ctx.beginPath();
        ctx.arc(ex + lookX * r * 0.06, ey + lookY * r * 0.06, Math.max(0.9, r * 0.04), 0, Math.PI * 2);
        ctx.fill();
      }
      // Nose notch
      ctx.fillStyle = '#08090F';
      ctx.beginPath();
      ctx.moveTo(eyeCenterX, eyeCenterY + r * 0.06);
      ctx.lineTo(eyeCenterX - r * 0.06, eyeCenterY + r * 0.2);
      ctx.lineTo(eyeCenterX + r * 0.06, eyeCenterY + r * 0.2);
      ctx.closePath();
      ctx.fill();
      // Vertical teeth lines
      const ty = eyeCenterY + r * 0.32;
      ctx.strokeStyle = '#08090F';
      ctx.lineWidth = Math.max(1.2, r * 0.065);
      ctx.beginPath();
      ctx.moveTo(eyeCenterX - r * 0.28, ty);
      ctx.lineTo(eyeCenterX + r * 0.28, ty);
      for (let i = -2; i <= 2; i++) {
        const tx = eyeCenterX + i * r * 0.12;
        ctx.moveTo(tx, ty - r * 0.08);
        ctx.lineTo(tx, ty + r * 0.08);
      }
      ctx.stroke();
      break;
    }

    case 'cracked-mask': {
      // Blank porcelain face with sharp dark crack + one glowing eye peeking through
      ctx.save();
      ctx.fillStyle = '#E2E8F0';
      ctx.beginPath();
      ctx.ellipse(eyeCenterX, eyeCenterY + r * 0.04, r * 0.64, r * 0.68, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = Math.max(1.1, r * 0.055);
      ctx.stroke();
      // Dark fissure running down the right side
      ctx.strokeStyle = '#0B0D14';
      ctx.lineWidth = Math.max(1.5, r * 0.085);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(eyeCenterX + r * 0.1, eyeCenterY - r * 0.6);
      ctx.lineTo(eyeCenterX + r * 0.22, eyeCenterY - r * 0.16);
      ctx.lineTo(eyeCenterX + r * 0.12, eyeCenterY + r * 0.12);
      ctx.lineTo(eyeCenterX + r * 0.3, eyeCenterY + r * 0.56);
      ctx.stroke();
      // Hollow left crack slit
      ctx.fillStyle = '#0B0D14';
      ctx.beginPath();
      ctx.ellipse(eyeCenterX - r * 0.24, eyeCenterY - r * 0.04, r * 0.11, r * 0.045, 0.2, 0, Math.PI * 2);
      ctx.fill();
      // Glowing peeking right eye inside the crack socket
      ctx.fillStyle = '#0B0D14';
      ctx.beginPath();
      ctx.ellipse(eyeCenterX + r * 0.22, eyeCenterY - r * 0.04, r * 0.15, r * 0.13, -0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color.id === 'obsidian-matte' ? '#F43F5E' : color.rim;
      ctx.beginPath();
      ctx.arc(eyeCenterX + r * 0.22 + lookX * r * 0.05, eyeCenterY - r * 0.04 + lookY * r * 0.04, Math.max(1.2, r * 0.065), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }
  }
}

function drawHatVector(
  ctx: CanvasRenderingContext2D,
  hatId: HatId,
  r: number,
  color: ReturnType<typeof getColorDef>,
  facing: 1 | -1,
  aimAngle: number,
  hatOffsetY: number,
  hatTilt: number,
  antennaAngle: number,
  propellerAngle: number,
  jesterSwing: number,
  time: number
): void {
  if (hatId === 'none' || hatId === 'tactical-visor') return;

  ctx.save();
  ctx.translate(0, hatOffsetY);
  ctx.rotate(hatTilt);

  switch (hatId) {
    case 'neon-crown': {
      const hover = Math.sin(time * 4.2) * (r * 0.08);
      ctx.translate(0, -r * 1.02 + hover);
      ctx.fillStyle = 'rgba(251, 191, 36, 0.2)';
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.18, r * 0.72, r * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-r * 0.56, r * 0.04);
      ctx.lineTo(-r * 0.64, -r * 0.52);
      ctx.lineTo(-r * 0.24, -r * 0.22);
      ctx.lineTo(0, -r * 0.68);
      ctx.lineTo(r * 0.24, -r * 0.22);
      ctx.lineTo(r * 0.64, -r * 0.52);
      ctx.lineTo(r * 0.56, r * 0.04);
      ctx.closePath();
      ctx.fillStyle = '#FBBF24';
      ctx.fill();
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = Math.max(1.2, r * 0.075);
      ctx.lineJoin = 'round';
      ctx.stroke();
      break;
    }

    case 'cyber-halo': {
      const hover = Math.sin(time * 3.8) * (r * 0.09);
      ctx.translate(0, -r * 1.32 + hover);
      ctx.rotate(-0.14);
      ctx.strokeStyle = hexToRgba(color.id === 'obsidian-matte' ? '#00D4FF' : color.rim, 0.28);
      ctx.lineWidth = Math.max(3.8, r * 0.24);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.76, r * 0.19, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = color.id === 'obsidian-matte' ? '#67E8F9' : color.highlight;
      ctx.lineWidth = Math.max(1.5, r * 0.095);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.76, r * 0.19, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case 'oni-horns': {
      const drawHorn = (side: -1 | 1) => {
        ctx.save();
        ctx.scale(side, 1);
        ctx.beginPath();
        ctx.moveTo(r * 0.26, -r * 0.78);
        ctx.quadraticCurveTo(r * 0.58, -r * 1.18, r * 0.78, -r * 1.48);
        ctx.quadraticCurveTo(r * 0.88, -r * 1.02, r * 0.62, -r * 0.62);
        ctx.closePath();
        ctx.fillStyle = '#0F131D';
        ctx.fill();
        ctx.strokeStyle = color.id === 'coral-crimson' ? '#FDE047' : '#F43F5E';
        ctx.lineWidth = Math.max(1.3, r * 0.08);
        ctx.stroke();
        ctx.restore();
      };
      drawHorn(-1);
      drawHorn(1);
      break;
    }

    case 'street-beanie': {
      ctx.translate(0, -r * 0.36);
      ctx.beginPath();
      ctx.arc(0, -r * 0.14, r * 0.94, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = '#1E2433';
      ctx.fill();
      ctx.strokeStyle = hexToRgba(color.rim, 0.55);
      ctx.lineWidth = Math.max(1.1, r * 0.06);
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(-r * 1.0, -r * 0.32, r * 2.0, r * 0.36, r * 0.14);
      ctx.fillStyle = '#0F131D';
      ctx.fill();
      ctx.strokeStyle = color.rim;
      ctx.lineWidth = Math.max(1.2, r * 0.07);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = Math.max(1, r * 0.045);
      for (const tx of [-0.52, 0, 0.52]) {
        ctx.beginPath();
        ctx.moveTo(tx * r, -r * 0.28);
        ctx.lineTo(tx * r, -r * 0.02);
        ctx.stroke();
      }
      break;
    }

    case 'outlaw-hat': {
      ctx.translate(0, -r * 0.68);
      ctx.beginPath();
      ctx.moveTo(-r * 1.48, r * 0.08);
      ctx.quadraticCurveTo(0, -r * 0.16, r * 1.48, r * 0.08);
      ctx.quadraticCurveTo(0, r * 0.24, -r * 1.48, r * 0.08);
      ctx.closePath();
      ctx.fillStyle = '#141219';
      ctx.fill();
      ctx.strokeStyle = color.rim;
      ctx.lineWidth = Math.max(1.2, r * 0.07);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-r * 0.66, 0);
      ctx.lineTo(-r * 0.52, -r * 0.72);
      ctx.lineTo(-r * 0.12, -r * 0.54);
      ctx.lineTo(0, -r * 0.64);
      ctx.lineTo(r * 0.12, -r * 0.54);
      ctx.lineTo(r * 0.52, -r * 0.72);
      ctx.lineTo(r * 0.66, 0);
      ctx.closePath();
      ctx.fillStyle = '#1C1924';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color.id === 'warm-copper' ? '#FBBF24' : color.rim;
      ctx.fillRect(-r * 0.62, -r * 0.2, r * 1.24, r * 0.13);
      break;
    }

    case 'shinobi-bandana': {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, r + 1.2, Math.PI * 1.06, Math.PI * 1.94);
      ctx.lineTo(r * 0.96, -r * 0.36);
      ctx.lineTo(-r * 0.96, -r * 0.36);
      ctx.closePath();
      ctx.fillStyle = '#0F131D';
      ctx.fill();
      ctx.strokeStyle = color.rim;
      ctx.lineWidth = Math.max(1.1, r * 0.065);
      ctx.stroke();
      ctx.fillStyle = '#CBD5E1';
      ctx.beginPath();
      ctx.roundRect(-r * 0.38, -r * 0.62, r * 0.76, r * 0.26, r * 0.05);
      ctx.fill();
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = Math.max(1, r * 0.05);
      ctx.stroke();
      ctx.strokeStyle = color.id === 'coral-crimson' ? '#F43F5E' : '#0F172A';
      ctx.lineWidth = Math.max(1, r * 0.05);
      ctx.beginPath();
      ctx.moveTo(-r * 0.22, -r * 0.49);
      ctx.lineTo(r * 0.22, -r * 0.49);
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'top-hat': {
      ctx.translate(0, -r * 0.74);
      ctx.beginPath();
      ctx.roundRect(-r * 0.56, -r * 1.18, r * 1.12, r * 1.18, r * 0.08);
      ctx.fillStyle = '#0D1018';
      ctx.fill();
      ctx.strokeStyle = hexToRgba('#E2E8F0', 0.48);
      ctx.lineWidth = Math.max(1.1, r * 0.065);
      ctx.stroke();
      ctx.fillStyle = color.id === 'obsidian-matte' ? '#F43F5E' : color.rim;
      ctx.fillRect(-r * 0.55, -r * 0.3, r * 1.1, r * 0.2);
      ctx.beginPath();
      ctx.roundRect(-r * 0.96, -r * 0.08, r * 1.92, r * 0.2, r * 0.08);
      ctx.fillStyle = '#0D1018';
      ctx.fill();
      ctx.strokeStyle = color.rim;
      ctx.lineWidth = Math.max(1.1, r * 0.065);
      ctx.stroke();
      break;
    }

    case 'apex-cap': {
      ctx.translate(0, -r * 0.52);
      ctx.save();
      ctx.scale(facing, 1);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.92, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = '#151924';
      ctx.fill();
      ctx.strokeStyle = color.rim;
      ctx.lineWidth = Math.max(1.2, r * 0.07);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(r * 0.22, -r * 0.08);
      ctx.lineTo(r * 1.38, r * 0.02);
      ctx.lineTo(r * 1.24, r * 0.18);
      ctx.lineTo(r * 0.16, r * 0.08);
      ctx.closePath();
      ctx.fillStyle = color.accentDark;
      ctx.fill();
      ctx.strokeStyle = color.rim;
      ctx.stroke();
      ctx.fillStyle = color.rim;
      ctx.beginPath();
      ctx.arc(0, -r * 0.92, Math.max(1.8, r * 0.1), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }

    case 'mystic-cone': {
      ctx.translate(0, -r * 0.66);
      ctx.rotate(-facing * 0.08);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.28, r * 0.2, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#17122B';
      ctx.fill();
      ctx.strokeStyle = '#A78BFA';
      ctx.lineWidth = Math.max(1.2, r * 0.07);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-r * 0.68, 0);
      ctx.lineTo(-facing * r * 0.42, -r * 1.48);
      ctx.lineTo(r * 0.68, 0);
      ctx.closePath();
      ctx.fillStyle = '#1E1638';
      ctx.fill();
      ctx.strokeStyle = '#C4B5FD';
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.strokeStyle = color.rim;
      ctx.lineWidth = Math.max(2.2, r * 0.16);
      ctx.beginPath();
      ctx.moveTo(-r * 0.58, -r * 0.18);
      ctx.lineTo(r * 0.58, -r * 0.18);
      ctx.stroke();
      break;
    }

    case 'signal-antenna': {
      ctx.translate(0, -r * 0.94);
      ctx.rotate(antennaAngle);
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(-r * 0.2, -r * 0.14, r * 0.4, r * 0.22);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = Math.max(1.6, r * 0.1);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.08);
      ctx.lineTo(0, -r * 0.96);
      ctx.stroke();
      const pulse = 0.72 + Math.sin(time * 7) * 0.28;
      const tipColor = color.id === 'crisp-white' ? '#00D4FF' : color.rim;
      ctx.fillStyle = hexToRgba(tipColor, 0.32 * pulse);
      ctx.beginPath();
      ctx.arc(0, -r * 1.0, r * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = tipColor;
      ctx.beginPath();
      ctx.arc(0, -r * 1.0, Math.max(2.4, r * 0.18), 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    // --- 4 NEW CREEPY HATS ---
    case 'floating-eye': {
      const hover = Math.sin(time * 3.4) * (r * 0.1);
      const ey = -r * 1.48 + hover;
      // Subtle glow ring
      ctx.fillStyle = hexToRgba('#F43F5E', 0.16);
      ctx.beginPath();
      ctx.arc(0, ey, r * 0.56, 0, Math.PI * 2);
      ctx.fill();
      // Eerie sclera almond
      ctx.fillStyle = '#F8FAFC';
      ctx.strokeStyle = '#0F131D';
      ctx.lineWidth = Math.max(1.3, r * 0.075);
      ctx.beginPath();
      ctx.ellipse(0, ey, r * 0.44, r * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Iris tracking mouse aim
      const ix = Math.cos(aimAngle) * r * 0.15;
      const iy = Math.sin(aimAngle) * r * 0.09;
      ctx.fillStyle = color.id === 'coral-crimson' ? '#A855F7' : '#F43F5E';
      ctx.beginPath();
      ctx.arc(ix, ey + iy, r * 0.17, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#090A10';
      ctx.beginPath();
      ctx.arc(ix, ey + iy, r * 0.085, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'broken-halo': {
      const hover = Math.sin(time * 3.5) * (r * 0.07);
      const flicker = Math.sin(time * 21) > -0.7 ? 1 : 0.38;
      ctx.translate(0, -r * 1.32 + hover);
      ctx.rotate(0.28);
      ctx.strokeStyle = hexToRgba('#F43F5E', 0.25 * flicker);
      ctx.lineWidth = Math.max(3.4, r * 0.22);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.76, r * 0.19, 0, 0.25, Math.PI * 1.35);
      ctx.stroke();
      ctx.strokeStyle = hexToRgba('#FDA4AF', flicker);
      ctx.lineWidth = Math.max(1.4, r * 0.09);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.76, r * 0.19, 0, 0.25, Math.PI * 1.35);
      ctx.stroke();
      // Detached floating cracked shard
      ctx.beginPath();
      ctx.ellipse(r * 0.1, -r * 0.12, r * 0.76, r * 0.19, 0, Math.PI * 1.52, Math.PI * 2.08);
      ctx.stroke();
      break;
    }

    case 'void-tentacles': {
      // 3 minimalist dark-neon tendrils wiggling with physics on top of the head
      const specs = [
        { ox: -0.34, h: 0.78, lean: -0.36, ph: 0 },
        { ox: 0.02, h: 0.96, lean: 0.08, ph: 1.8 },
        { ox: 0.34, h: 0.72, lean: 0.42, ph: 3.4 },
      ];
      ctx.lineCap = 'round';
      for (const s of specs) {
        const bx = s.ox * r;
        const by = -r * 0.78;
        const sway = Math.sin(time * 4.5 + s.ph) * r * 0.18 + antennaAngle * r * 0.45;
        const tx = bx + s.lean * r * 0.6 + sway;
        const ty = by - s.h * r;
        const cx1 = bx + s.lean * r * 0.2 - sway * 0.4;
        const cy1 = by - s.h * r * 0.45;
        ctx.strokeStyle = color.id === 'obsidian-matte' ? '#A855F7' : color.rim;
        ctx.lineWidth = Math.max(2.6, r * 0.19);
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(cx1, cy1, tx, ty);
        ctx.stroke();
        ctx.strokeStyle = '#090912';
        ctx.lineWidth = Math.max(1.6, r * 0.12);
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(cx1, cy1, tx, ty);
        ctx.stroke();
      }
      break;
    }

    case 'crown-of-thorns': {
      ctx.translate(0, -r * 0.84);
      ctx.strokeStyle = '#0E0D14';
      ctx.lineWidth = Math.max(2.6, r * 0.16);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.78, r * 0.16, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = Math.max(1.1, r * 0.06);
      ctx.stroke();
      // Sharp jagged thorn spikes
      const thornX = [-0.66, -0.34, 0, 0.34, 0.66];
      ctx.fillStyle = '#0E0D14';
      ctx.strokeStyle = color.id === 'coral-crimson' ? '#F43F5E' : '#94A3B8';
      ctx.lineWidth = Math.max(1, r * 0.05);
      for (let i = 0; i < thornX.length; i++) {
        const tx = thornX[i] * r;
        const th = (i === 2 ? 0.46 : i % 2 === 1 ? 0.34 : 0.28) * r;
        ctx.beginPath();
        ctx.moveTo(tx - r * 0.09, -r * 0.02);
        ctx.lineTo(tx + (i - 2) * r * 0.07, -th);
        ctx.lineTo(tx + r * 0.09, -r * 0.02);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      break;
    }

    // --- 5 NEW CRAZY / FUNNY HATS ---
    case 'propeller-cap': {
      ctx.translate(0, -r * 0.56);
      // Striped playful dome
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.86, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = '#2563EB';
      ctx.fill();
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.86);
      ctx.lineTo(-r * 0.32, 0);
      ctx.lineTo(r * 0.32, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = Math.max(1.1, r * 0.06);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.86, Math.PI, 0);
      ctx.closePath();
      ctx.stroke();
      // Mast + spinning propeller blade
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = Math.max(1.4, r * 0.08);
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.84);
      ctx.lineTo(0, -r * 1.16);
      ctx.stroke();
      const span = Math.max(0.18, Math.abs(Math.cos(propellerAngle))) * r * 0.92;
      ctx.fillStyle = '#F43F5E';
      ctx.beginPath();
      ctx.ellipse(-span * 0.52, -r * 1.16, span * 0.5, r * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.ellipse(span * 0.52, -r * 1.16, span * 0.5, r * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(0, -r * 1.16, Math.max(1.6, r * 0.1), 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'traffic-cone': {
      ctx.translate(r * 0.06, -r * 0.72);
      ctx.rotate(0.14);
      // Square orange base
      ctx.fillStyle = '#EA580C';
      ctx.beginPath();
      ctx.roundRect(-r * 0.82, -r * 0.06, r * 1.64, r * 0.22, r * 0.05);
      ctx.fill();
      ctx.strokeStyle = '#FDBA74';
      ctx.lineWidth = Math.max(1, r * 0.055);
      ctx.stroke();
      // Tapered cone
      ctx.beginPath();
      ctx.moveTo(-r * 0.52, -r * 0.06);
      ctx.lineTo(-r * 0.12, -r * 1.16);
      ctx.lineTo(r * 0.12, -r * 1.16);
      ctx.lineTo(r * 0.52, -r * 0.06);
      ctx.closePath();
      ctx.fillStyle = '#F97316';
      ctx.fill();
      ctx.stroke();
      // Reflective white stripe
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.moveTo(-r * 0.34, -r * 0.48);
      ctx.lineTo(-r * 0.24, -r * 0.74);
      ctx.lineTo(r * 0.24, -r * 0.74);
      ctx.lineTo(r * 0.34, -r * 0.48);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'flaming-mohawk': {
      // Animated rising minimalist fire triangles/sparks
      ctx.translate(0, -r * 0.8);
      const spikes = [
        { ox: -0.34, h: 0.58, col: '#F97316', ph: 0 },
        { ox: 0, h: 0.9, col: '#FACC15', ph: 1.5 },
        { ox: 0.34, h: 0.62, col: '#F97316', ph: 2.8 },
      ];
      for (const s of spikes) {
        const flick = Math.sin(time * 13 + s.ph) * r * 0.14;
        const sway = Math.cos(time * 9 + s.ph) * r * 0.08;
        ctx.fillStyle = '#EF4444';
        ctx.beginPath();
        ctx.moveTo(s.ox * r - r * 0.22, r * 0.06);
        ctx.lineTo(s.ox * r + sway, -s.h * r + flick);
        ctx.lineTo(s.ox * r + r * 0.22, r * 0.06);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = s.col;
        ctx.beginPath();
        ctx.moveTo(s.ox * r - r * 0.12, r * 0.06);
        ctx.lineTo(s.ox * r + sway * 0.7, -s.h * r * 0.68 + flick * 0.6);
        ctx.lineTo(s.ox * r + r * 0.12, r * 0.06);
        ctx.closePath();
        ctx.fill();
      }
      // Rising spark dot
      const sparkT = (time * 1.9) % 1;
      ctx.fillStyle = `rgba(254, 240, 138, ${(1 - sparkT).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(Math.sin(time * 7) * r * 0.32, -r * (0.7 + sparkT * 0.8), Math.max(1.2, r * 0.075), 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'jester-hat': {
      // 2-pronged bouncy jester hat with physics-swinging bell tips
      ctx.translate(0, -r * 0.62);
      const drawProng = (side: -1 | 1, fill: string) => {
        const swing = jesterSwing * r * 0.9;
        const tipX = side * r * 0.96 + swing;
        const tipY = -r * 0.38 + Math.abs(jesterSwing) * r * 0.18;
        ctx.beginPath();
        ctx.moveTo(-side * r * 0.04, -r * 0.08);
        ctx.quadraticCurveTo(side * r * 0.42 + swing * 0.35, -r * 1.15, tipX, tipY);
        ctx.quadraticCurveTo(side * r * 0.56, -r * 0.58, side * r * 0.44, -r * 0.02);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = Math.max(1, r * 0.055);
        ctx.stroke();
        // Bell orb at tip
        ctx.fillStyle = '#FACC15';
        ctx.beginPath();
        ctx.arc(tipX, tipY, Math.max(2, r * 0.16), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      };
      drawProng(-1, '#D946EF');
      drawProng(1, '#22D3EE');
      // Center trim band
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.roundRect(-r * 0.66, -r * 0.14, r * 1.32, r * 0.22, r * 0.08);
      ctx.fill();
      break;
    }

    case 'tin-foil': {
      // Crinkled sharp-angled metallic-gray conspiracy hat
      ctx.translate(0, -r * 0.66);
      ctx.beginPath();
      ctx.moveTo(-r * 0.88, r * 0.04);
      ctx.lineTo(-r * 0.42, -r * 0.68);
      ctx.lineTo(-r * 0.12, -r * 0.52);
      ctx.lineTo(r * 0.04, -r * 1.24);
      ctx.lineTo(r * 0.28, -r * 0.44);
      ctx.lineTo(r * 0.52, -r * 0.56);
      ctx.lineTo(r * 0.88, r * 0.04);
      ctx.closePath();
      ctx.fillStyle = '#94A3B8';
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = Math.max(1.1, r * 0.06);
      ctx.lineJoin = 'bevel';
      ctx.stroke();
      // Sharp foil crinkle highlight facets
      ctx.fillStyle = '#CBD5E1';
      ctx.beginPath();
      ctx.moveTo(-r * 0.18, -r * 0.02);
      ctx.lineTo(r * 0.04, -r * 1.24);
      ctx.lineTo(r * 0.24, -r * 0.02);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = Math.max(0.9, r * 0.045);
      ctx.beginPath();
      ctx.moveTo(-r * 0.42, -r * 0.68);
      ctx.lineTo(r * 0.06, -r * 0.24);
      ctx.lineTo(r * 0.52, -r * 0.56);
      ctx.stroke();
      break;
    }

    // --- 3 NEW COOL / MINIMAL HATS ---
    case 'samurai-kabuto': {
      ctx.translate(0, -r * 0.58);
      // Dark lacquered helmet dome
      ctx.beginPath();
      ctx.arc(0, -r * 0.08, r * 0.94, Math.PI, 0);
      ctx.lineTo(r * 1.12, r * 0.06);
      ctx.lineTo(-r * 1.12, r * 0.06);
      ctx.closePath();
      ctx.fillStyle = '#11131D';
      ctx.fill();
      ctx.strokeStyle = color.id === 'obsidian-matte' ? '#F43F5E' : color.rim;
      ctx.lineWidth = Math.max(1.2, r * 0.065);
      ctx.stroke();
      // Sleek horned golden crescent crest (kuwagata)
      ctx.strokeStyle = '#FBBF24';
      ctx.lineWidth = Math.max(2.2, r * 0.14);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, -r * 0.72, r * 0.56, Math.PI * 0.16, Math.PI * 0.84);
      ctx.stroke();
      ctx.fillStyle = '#FBBF24';
      ctx.beginPath();
      ctx.arc(0, -r * 0.16, Math.max(1.8, r * 0.12), 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'cat-ears': {
      for (const side of [-1, 1] as const) {
        ctx.save();
        ctx.scale(side, 1);
        ctx.beginPath();
        ctx.moveTo(r * 0.22, -r * 0.72);
        ctx.lineTo(r * 0.58, -r * 1.28);
        ctx.lineTo(r * 0.78, -r * 0.52);
        ctx.closePath();
        ctx.fillStyle = '#141622';
        ctx.fill();
        ctx.strokeStyle = color.id === 'obsidian-matte' ? '#F472B6' : color.rim;
        ctx.lineWidth = Math.max(1.2, r * 0.07);
        ctx.lineJoin = 'round';
        ctx.stroke();
        // Glowing inner ear triangle
        ctx.fillStyle = color.id === 'crisp-white' ? '#FB7185' : color.highlight;
        ctx.beginPath();
        ctx.moveTo(r * 0.36, -r * 0.7);
        ctx.lineTo(r * 0.56, -r * 1.06);
        ctx.lineTo(r * 0.66, -r * 0.6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      break;
    }

    case 'mini-ufo': {
      const hover = Math.sin(time * 3.8) * (r * 0.08);
      const uy = -r * 1.46 + hover;
      // Faint tractor beam onto the player's head
      const beam = ctx.createLinearGradient(0, uy + r * 0.08, 0, -r * 0.85);
      beam.addColorStop(0, 'rgba(56, 189, 248, 0.32)');
      beam.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(-r * 0.24, uy + r * 0.08);
      ctx.lineTo(-r * 0.68, -r * 0.82);
      ctx.lineTo(r * 0.68, -r * 0.82);
      ctx.lineTo(r * 0.24, uy + r * 0.08);
      ctx.closePath();
      ctx.fill();
      // Glass dome
      ctx.fillStyle = 'rgba(125, 211, 252, 0.85)';
      ctx.beginPath();
      ctx.arc(0, uy - r * 0.04, r * 0.34, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      // Metallic saucer body
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = Math.max(1, r * 0.055);
      ctx.beginPath();
      ctx.ellipse(0, uy, r * 0.72, r * 0.17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Tiny rim beacon dots
      for (const lx of [-0.42, 0, 0.42]) {
        ctx.fillStyle = Math.sin(time * 9 + lx * 10) > 0 ? '#67E8F9' : '#38BDF8';
        ctx.beginPath();
        ctx.arc(lx * r, uy + r * 0.02, Math.max(1.1, r * 0.065), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }

  ctx.restore();
}

export function drawRoundsCharacter(params: DrawCharacterParams): void {
  const {
    ctx,
    cx,
    feetY,
    r,
    loadout,
    cosmetics,
    scaleX = 1,
    scaleY = 1,
    tiltAngle = 0,
    aimAngle = 0,
    facing = 1,
    time = 0,
    hitFlash = false,
    slowed = false,
    empowered = false,
    widened = false,
    blinking = false,
    squintAmount = 0,
    deadEyes = false,
    rimOverride,
    alpha = 1,
    beforeBody,
  } = params;

  const color = getColorDef(loadout.colorId);
  const bodyColor = hitFlash ? '#FFFFFF' : slowed ? '#7DD3FC' : color.body;
  const isChroma = loadout.outfitId === 'chroma-shift' && !hitFlash && !rimOverride;
  const rimColor = hitFlash
    ? '#FFFFFF'
    : rimOverride
      ? rimOverride
      : isChroma
        ? chromaColor(time, 0, 65)
        : empowered
          ? '#FACC15'
          : slowed
            ? '#38BDF8'
            : color.rim;

  ctx.save();
  ctx.globalAlpha *= alpha;

  // Anchor squash/stretch cleanly to the feet contact point
  ctx.translate(cx, feetY);
  ctx.rotate(tiltAngle);
  ctx.scale(scaleX, scaleY);
  ctx.translate(0, -r + 0.5);

  beforeBody?.();

  if (!hitFlash) {
    drawOutfitExteriorBehind(ctx, loadout.outfitId, r, color, time);
  }

  // Subtle soft neon rim halo (zero shadowBlur!)
  ctx.fillStyle = isChroma
    ? chromaRgba(time, 0, 0.24)
    : hexToRgba(rimColor, color.id === 'obsidian-matte' ? 0.22 : 0.15);
  ctx.beginPath();
  ctx.arc(0, 0, r + 2.6, 0, Math.PI * 2);
  ctx.fill();

  // Main circular ROUNDS body
  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  // Crisp inner crescent highlight near upper-left for minimalist depth
  if (!hitFlash) {
    ctx.strokeStyle = hexToRgba(color.highlight, color.id === 'obsidian-matte' ? 0.5 : 0.65);
    ctx.lineWidth = Math.max(1.3, r * 0.09);
    ctx.beginPath();
    ctx.arc(0, 0, r - 2.3, Math.PI * 1.12, Math.PI * 1.68);
    ctx.stroke();
  }

  // Subtle bottom dark shading arc
  ctx.strokeStyle = 'rgba(8, 10, 16, 0.2)';
  ctx.lineWidth = Math.max(1.6, r * 0.1);
  ctx.beginPath();
  ctx.arc(0, 0, r - 2.1, 0.35, Math.PI - 0.35);
  ctx.stroke();

  // Crisp outer rim stroke
  ctx.strokeStyle = rimColor;
  ctx.lineWidth = empowered || isChroma ? 2.2 : color.id === 'obsidian-matte' ? 1.85 : 1.4;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  // Outfits / Skins wrapped cleanly around circular body
  if (!hitFlash) {
    drawOutfitOverlay(ctx, loadout.outfitId, r, color, time);
  }

  // Tactical Visor band sits right behind/across eyes (translucent so faces ALWAYS stay readable)
  const lookX = Math.cos(aimAngle);
  const lookY = Math.sin(aimAngle);
  const eyeCenterX = lookX * (r * 0.26);
  const eyeCenterY = lookY * (r * 0.2) - r * 0.08;
  const eyeSpacing = r * 0.28;

  if (loadout.hatId === 'tactical-visor') {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r + 1.2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(8, 12, 22, 0.84)';
    ctx.beginPath();
    ctx.roundRect(-r * 1.05, eyeCenterY - r * 0.24, r * 2.1, r * 0.44, r * 0.1);
    ctx.fill();
    ctx.strokeStyle = color.id === 'crisp-white' ? '#00D4FF' : color.rim;
    ctx.lineWidth = Math.max(1.3, r * 0.08);
    ctx.stroke();
    ctx.restore();
  }

  // All 16 expressive faces (always readable above outfits & visor!)
  const eyeColor =
    loadout.hatId === 'tactical-visor'
      ? color.id === 'crisp-white'
        ? '#67E8F9'
        : color.highlight
      : hitFlash
        ? '#0F1016'
        : color.eyeColor;
  const pupilGlint =
    loadout.hatId === 'tactical-visor'
      ? '#FFFFFF'
      : hitFlash
        ? '#FFFFFF'
        : color.pupilGlint;

  drawFaceVector({
    ctx,
    faceId: loadout.faceId ?? 'classic',
    r,
    eyeCenterX,
    eyeCenterY,
    eyeSpacing,
    lookX,
    lookY,
    eyeColor,
    pupilGlint,
    rimColor,
    color,
    widened,
    blinking,
    squintAmount,
    deadEyes,
    hitFlash,
    time,
  });

  // All 24 vector hats drawn on top with secondary bounce/motion physics
  drawHatVector(
    ctx,
    loadout.hatId,
    r,
    color,
    facing,
    aimAngle,
    cosmetics?.hatOffsetY ?? 0,
    cosmetics?.hatTilt ?? 0,
    cosmetics?.antennaAngle ?? 0,
    cosmetics?.propellerAngle ?? 0,
    cosmetics?.jesterSwing ?? 0,
    time
  );

  ctx.restore();
}
