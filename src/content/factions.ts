/**
 * E1 · What each crew looks like and how its name agrees, shared by the morro renderer and the UI (pure data).
 * `map` is the province / plaza tint on the hill; `ui` is the brighter chip and border colour on screen.
 */

import type { FactionId } from '../sim/strategic/types';

export const FACTION_STYLE: Record<FactionId, { map: string; ui: string; g: 'm' | 'f' }> = {
  bonde: { map: '#c86438', ui: '#e06834', g: 'm' }, // terracotta-sodium (the attackers' bandana)
  firma: { map: '#3f82b8', ui: '#358fd6', g: 'f' }, // cold steel-blue (the milícia)
  areal: { map: '#c09a3a', ui: '#e0b84a', g: 'f' }, // sand
  novo: { map: '#3a9e74', ui: '#46c48f', g: 'm' }, // spray-paint green
  velha: { map: '#8a5cba', ui: '#ad7ce0', g: 'f' }, // old-guard violet
};
