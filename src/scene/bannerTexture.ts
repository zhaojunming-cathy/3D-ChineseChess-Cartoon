import * as THREE from 'three';
import { PIECE_LABELS } from '../game/constants';
import { Faction, PieceType } from '../game/types';

const bannerCache = new Map<string, THREE.CanvasTexture>();

/**
 * Generates high-DPI (384x576) crisp calligraphic Sashimono war-banner textures
 * matching Style B's crimson & gold / obsidian & gold tactical banners!
 */
export function getBannerTexture(
  faction: Faction,
  type: PieceType,
  maxAnisotropy: number = 8
): THREE.CanvasTexture {
  const key = `${faction}_${type}`;
  const cached = bannerCache.get(key);
  if (cached) return cached;

  const W = 384;
  const H = 576;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const isRed = faction === 'red';

  // 1. Rich woven fabric base gradient
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  if (isRed) {
    grad.addColorStop(0, '#b52822');
    grad.addColorStop(0.55, '#991e1a');
    grad.addColorStop(1, '#751512');
  } else {
    grad.addColorStop(0, '#28303a');
    grad.addColorStop(0.55, '#1d232b');
    grad.addColorStop(1, '#13171d');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle fabric weave cross-hatching
  ctx.strokeStyle = isRed ? 'rgba(255, 215, 160, 0.045)' : 'rgba(200, 220, 245, 0.04)';
  ctx.lineWidth = 2;
  for (let y = 0; y < H; y += 10) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // 2. Traditional double gold tactical border frame
  const goldStroke = isRed ? '#e5b85c' : '#deb052';
  ctx.strokeStyle = goldStroke;
  ctx.lineWidth = 11;
  ctx.strokeRect(18, 18, W - 36, H - 46);

  ctx.strokeStyle = isRed ? 'rgba(245, 210, 130, 0.55)' : 'rgba(235, 195, 110, 0.5)';
  ctx.lineWidth = 3.5;
  ctx.strokeRect(32, 32, W - 64, H - 74);

  // Corner geometric fret accents
  ctx.fillStyle = goldStroke;
  const cSize = 16;
  ctx.fillRect(18, 18, cSize, cSize);
  ctx.fillRect(W - 18 - cSize, 18, cSize, cSize);
  ctx.fillRect(18, H - 28 - cSize, cSize, cSize);
  ctx.fillRect(W - 18 - cSize, H - 28 - cSize, cSize, cSize);

  // Top & bottom subtle emblem bar
  ctx.beginPath();
  ctx.moveTo(56, 76);
  ctx.lineTo(W - 56, 76);
  ctx.moveTo(56, H - 92);
  ctx.lineTo(W - 56, H - 92);
  ctx.stroke();

  // 3. Crisp Calligraphic Chinese Character (帥/將/車/馬/炮/相/仕/兵/卒)
  const label = PIECE_LABELS[faction][type];
  ctx.save();
  ctx.font = '900 226px "STKaiti", "Kaiti SC", "Songti SC", "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Deep embossed drop shadow for instant readability at 45° tactical zoom
  ctx.fillStyle = 'rgba(10, 8, 6, 0.72)';
  ctx.fillText(label, W * 0.5 + 5, H * 0.48 + 7);

  // Bright warm ivory-gold character fill
  const textGrad = ctx.createLinearGradient(0, H * 0.25, 0, H * 0.72);
  if (isRed) {
    textGrad.addColorStop(0, '#fff4d2');
    textGrad.addColorStop(1, '#e8b958');
  } else {
    textGrad.addColorStop(0, '#ffe8a3');
    textGrad.addColorStop(1, '#d9a13b');
  }
  ctx.fillStyle = textGrad;
  ctx.fillText(label, W * 0.5, H * 0.48);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  bannerCache.set(key, tex);
  return tex;
}
