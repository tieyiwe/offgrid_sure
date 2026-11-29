/**
 * Help-place markers (SPEC: rounded squares, 34 px, radius 10, category colour, white icon),
 * drawn once at start-up from Lucide icon outlines onto a canvas. No sprite file needed.
 */
import { Droplet, Flame, Fuel, Hospital, type IconNode, Pill, Shield, Stethoscope, Tent, Zap } from 'lucide';
import type { HelpCategory } from '../search/search.worker';

export const PLACE_STYLE: Record<HelpCategory, { color: string; icon: IconNode }> = {
  hospital: { color: '#E5484D', icon: Hospital },
  clinic: { color: '#C93B40', icon: Stethoscope },
  pharmacy: { color: '#D98E00', icon: Pill },
  shelter: { color: '#2E9E5B', icon: Tent },
  water: { color: '#2F80D8', icon: Droplet },
  fuel: { color: '#D98E00', icon: Fuel },
  charging: { color: '#0E9F8E', icon: Zap },
  police: { color: '#3A6FD8', icon: Shield },
  fire: { color: '#D9480F', icon: Flame },
};

const SIZE = 68; // 34 pt at 2x

/** Draws one Lucide icon node (paths, circles, rects, lines, polylines) in a 24x24 box. */
function drawNode(g: CanvasRenderingContext2D, [tag, attrs]: IconNode[number]): void {
  const a = attrs as Record<string, string>;
  const n = (k: string) => Number(a[k] ?? 0);
  g.beginPath();
  if (tag === 'path') return void g.stroke(new Path2D(a.d));
  if (tag === 'circle') g.arc(n('cx'), n('cy'), n('r'), 0, Math.PI * 2);
  else if (tag === 'rect') g.roundRect(n('x'), n('y'), n('width'), n('height'), n('rx'));
  else if (tag === 'line') {
    g.moveTo(n('x1'), n('y1'));
    g.lineTo(n('x2'), n('y2'));
  } else if (tag === 'polyline' || tag === 'polygon') {
    const pts = a.points.trim().split(/[\s,]+/).map(Number);
    for (let i = 0; i < pts.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, pts[i], pts[i + 1]);
    if (tag === 'polygon') g.closePath();
  }
  g.stroke();
}

export function placeIconImage(cat: HelpCategory): ImageData {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  const { color, icon } = PLACE_STYLE[cat];
  g.fillStyle = color;
  g.strokeStyle = 'rgba(15,20,25,0.9)';
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect(2, 2, SIZE - 4, SIZE - 4, 20);
  g.fill();
  g.stroke();
  // White 24-unit icon scaled to ~38 px, centred.
  const scale = 38 / 24;
  g.translate((SIZE - 24 * scale) / 2, (SIZE - 24 * scale) / 2);
  g.scale(scale, scale);
  g.strokeStyle = '#FFFFFF';
  g.lineWidth = 2.3;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const node of icon) drawNode(g, node);
  return g.getImageData(0, 0, SIZE, SIZE);
}
