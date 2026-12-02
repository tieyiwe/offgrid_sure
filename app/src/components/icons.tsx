/** Icon choices shared across components (Lucide stroke icons, no emoji). */
import {
  ArrowUp, ArrowUpLeft, Zap, ArrowUpRight, Building2, CornerUpLeft, CornerUpRight, Droplet, Flag, Fuel, Hospital,
  type LucideIcon, MapPin, Navigation, Pill, Shield, Siren, Stethoscope, Tent, Undo2, Home as HomeIcon, Signpost, Milestone,
} from 'lucide-react';
import type { Modifier, Maneuver } from '../routing/instructions';
import type { RankedHit } from '../search/query';

export function maneuverIcon(maneuver: Maneuver, modifier: Modifier): LucideIcon {
  if (maneuver === 'depart') return Navigation;
  if (maneuver === 'arrive') return Flag;
  if (maneuver === 'border') return Milestone;
  if (maneuver === 'uturn' || modifier === 'uturn') return Undo2;
  switch (modifier) {
    case 'slight-left': return ArrowUpLeft;
    case 'left': case 'sharp-left': return CornerUpLeft;
    case 'slight-right': return ArrowUpRight;
    case 'right': case 'sharp-right': return CornerUpRight;
    default: return ArrowUp;
  }
}

/** Icon + colour classes for a search hit; emergency categories use the SPEC category colours. */
export function hitStyle(h: RankedHit): { Icon: LucideIcon; tile: string } {
  switch (h.category) {
    case 'hospital': return { Icon: Hospital, tile: 'bg-danger-soft text-hospital' };
    case 'clinic': return { Icon: Stethoscope, tile: 'bg-danger-soft text-hospital' };
    case 'pharmacy': return { Icon: Pill, tile: 'bg-accent-soft text-warning' };
    case 'fuel': return { Icon: Fuel, tile: 'bg-accent-soft text-warning' };
    case 'charging':
    case 'charging_station': return { Icon: Zap, tile: 'bg-success-soft text-[#2DD4BF]' };
    case 'water': return { Icon: Droplet, tile: 'bg-info-soft text-info' };
    case 'shelter': return { Icon: Tent, tile: 'bg-success-soft text-success' };
    case 'police': return { Icon: Shield, tile: 'bg-info-soft text-info' };
    case 'fire': return { Icon: Siren, tile: 'bg-danger-soft text-hospital' };
  }
  if (h.kind === 'address') return { Icon: HomeIcon, tile: 'bg-surface-2 text-text-2' };
  if (h.kind === 'street') return { Icon: Signpost, tile: 'bg-surface-2 text-text-2' };
  if (h.kind === 'place') return { Icon: Building2, tile: 'bg-surface-2 text-text-2' };
  return { Icon: MapPin, tile: 'bg-surface-2 text-text-2' };
}
