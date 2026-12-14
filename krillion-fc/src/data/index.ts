import type { FootballPrompt } from '../types.ts';
import { WORLD_CUP_PROMPTS } from './worldCup.ts';
import { CHAMPIONS_LEAGUE_PROMPTS } from './championsLeague.ts';
import { PREMIER_LEAGUE_PROMPTS } from './premierLeague.ts';
import { CLUBS_AND_LEAGUES_PROMPTS } from './clubsAndLeagues.ts';
import { ICONS_AND_LORE_PROMPTS } from './iconsAndLore.ts';

export const ALL_PROMPTS: FootballPrompt[] = [
  ...WORLD_CUP_PROMPTS,
  ...CHAMPIONS_LEAGUE_PROMPTS,
  ...PREMIER_LEAGUE_PROMPTS,
  ...CLUBS_AND_LEAGUES_PROMPTS,
  ...ICONS_AND_LORE_PROMPTS,
];
