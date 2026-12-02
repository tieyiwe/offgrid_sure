/** Human wording of a route step, shared by the step list, the nav card and voice guidance. */
import type { TFunction } from 'i18next';
import type { RouteStep } from '../routing/instructions';

export function stepText(step: RouteStep, t: TFunction): string {
  const name = step.name;
  switch (step.maneuver) {
    case 'depart': return name ? t('route.maneuver.depart', { name }) : t('route.maneuver.departUnnamed');
    case 'arrive': return t('route.maneuver.arrive');
    case 'border': return name ? t('route.maneuver.border', { region: step.region, name }) : t('route.maneuver.borderUnnamed', { region: step.region });
    case 'uturn': return t('route.maneuver.uturn');
    case 'continue': return t('route.maneuver.continue', { name: name || t('route.unnamedRoad') });
    default: {
      const modifier = t(`route.modifier.${step.modifier}`);
      return name ? t('route.maneuver.turn', { modifier, name }) : t('route.maneuver.turnUnnamed', { modifier });
    }
  }
}
