import { describe, expect, it } from 'vitest';
import { ALL_PROMPTS } from '../src/data/index.ts';
import { evaluateAnswer, normalizeText, stripClubNoise } from '../src/engine/matcher.ts';
import { getArchivePacks, getDailyPrompts, getMatchdayNumber } from '../src/engine/daily.ts';
import { buildShareText } from '../src/engine/share.ts';
import { TIERS } from '../src/engine/constants.ts';
import type { FootballPrompt, RoundOutcome } from '../src/types.ts';

function getPrompt(id: string): FootballPrompt {
  const p = ALL_PROMPTS.find((x) => x.id === id);
  if (!p) throw new Error(`Missing prompt: ${id}`);
  return p;
}

describe('normalizeText & club noise stripping', () => {
  it('folds diacritics, special European letters, and punctuation', () => {
    expect(normalizeText('Steaua București')).toBe('steaua bucuresti');
    expect(normalizeText('Martin Ødegaard')).toBe('martin odegaard');
    expect(normalizeText('Łukasz & Müller')).toBe('lukasz and muller');
    expect(normalizeText("N'Golo Kanté")).toBe('ngolo kante');
    expect(normalizeText('Saint-Étienne')).toBe('saint etienne');
  });

  it('strips leading/trailing football club abbreviations without erasing names', () => {
    expect(stripClubNoise('fc porto')).toBe('porto');
    expect(stripClubNoise('ac milan')).toBe('milan');
    expect(stripClubNoise('malmo ff')).toBe('malmo ff');
    expect(stripClubNoise('liverpool fc')).toBe('liverpool');
  });
});

describe('evaluateAnswer matching & autocorrect', () => {
  it('scores exact, alias, accentless, and club-prefix variants accurately', () => {
    const ucl = getPrompt('ucl-winners');

    const tapIn = evaluateAnswer(ucl, 'Real Madrid');
    expect(tapIn.matched).toBe(true);
    expect(tapIn.tier).toBe('tap-in');
    expect(tapIn.depthMeters).toBe(100);
    expect(tapIn.autocorrected).toBe(false);

    const trap = evaluateAnswer(ucl, 'Nottingham Forest');
    expect(trap.matched).toBe(true);
    expect(trap.tier).toBe('too-clever');
    expect(trap.depthMeters).toBe(150);

    const krillion = evaluateAnswer(ucl, 'Steaua Bucharest');
    expect(krillion.matched).toBe(true);
    expect(krillion.tier).toBe('krillion');
    expect(krillion.depthMeters).toBe(1000);

    const prefixStripped = evaluateAnswer(ucl, 'FC Porto');
    expect(prefixStripped.matched).toBe(true);
    expect(prefixStripped.entry?.display).toBe('Porto');
  });

  it('auto-corrects typos, missing spaces, phonetic spellings, and double-letter slips', () => {
    const ucl = getPrompt('ucl-winners');
    const ballon = getPrompt('ballon-dor-winners');
    const plBoot = getPrompt('pl-golden-boot');

    const spaceless = evaluateAnswer(ucl, 'realmadrid');
    expect(spaceless.matched).toBe(true);
    expect(spaceless.autocorrected).toBe(true);
    expect(spaceless.entry?.display).toBe('Real Madrid');

    const multiTypo = evaluateAnswer(ucl, 'Notingham Forst');
    expect(multiTypo.matched).toBe(true);
    expect(multiTypo.matchKind).toBe('autocorrect');
    expect(multiTypo.entry?.display).toBe('Nottingham Forest');

    const barca = evaluateAnswer(ucl, 'Barcalona');
    expect(barca.matched).toBe(true);
    expect(barca.entry?.display).toBe('Barcelona');

    const bayern = evaluateAnswer(ucl, 'Bayren Munich');
    expect(bayern.matched).toBe(true);
    expect(bayern.entry?.display).toBe('Bayern Munich');

    const steaua = evaluateAnswer(ucl, 'Steua Buchrest');
    expect(steaua.matched).toBe(true);
    expect(steaua.entry?.display).toBe('Steaua București');

    const haaland = evaluateAnswer(plBoot, 'Haland');
    expect(haaland.matched).toBe(true);
    expect(haaland.entry?.display).toBe('Erling Haaland');

    const messi = evaluateAnswer(ballon, 'Mssi');
    expect(messi.matched).toBe(true);
    expect(messi.entry?.display).toBe('Lionel Messi');

    const ronaldinho = evaluateAnswer(ballon, 'Ronaldinio');
    expect(ronaldinho.matched).toBe(true);
    expect(ronaldinho.entry?.display).toBe('Ronaldinho');

    const wrong = evaluateAnswer(ucl, 'Arsenal');
    expect(wrong.matched).toBe(false);
    expect(wrong.tier).toBe('miss');
    expect(wrong.depthMeters).toBe(0);
  });

  it('never fuzzy-matches short 3-letter codes into different clubs or wrong digits', () => {
    const ucl = getPrompt('ucl-winners');
    expect(evaluateAnswer(ucl, 'psr').matched).toBe(false);
    expect(evaluateAnswer(ucl, 'psv').entry?.display).toBe('PSV Eindhoven');
    expect(evaluateAnswer(ucl, 'psg').entry?.display).toBe('Paris Saint-Germain');

    const bundesliga = getPrompt('bundesliga-winners');
    expect(evaluateAnswer(bundesliga, '1860 Munich').matched).toBe(true);
    expect(evaluateAnswer(bundesliga, '1960 Munich').matched).toBe(false);
  });

  it('accepts updated 2025–2026 football milestones', () => {
    expect(evaluateAnswer(getPrompt('ballon-dor-winners'), 'Ousmane Dembele').matched).toBe(true);
    expect(evaluateAnswer(getPrompt('ballon-dor-winners'), 'Harry Kane').matched).toBe(true);
    expect(evaluateAnswer(getPrompt('wc-hosts'), 'Canada').matched).toBe(true);
    expect(evaluateAnswer(getPrompt('fa-cup-winners'), 'Crystal Palace').matched).toBe(true);
    expect(evaluateAnswer(getPrompt('uel-winners'), 'Aston Villa').matched).toBe(true);
  });
});

describe('daily seeding, archive packs & share card', () => {
  it('generates deterministic, balanced 7-prompt daily matchdays', () => {
    const dayA1 = getDailyPrompts(ALL_PROMPTS, '2026-12-13');
    const dayA2 = getDailyPrompts(ALL_PROMPTS, '2026-12-13');
    const dayB = getDailyPrompts(ALL_PROMPTS, '2026-12-14');

    expect(dayA1).toHaveLength(7);
    expect(dayA1.map((p) => p.id)).toEqual(dayA2.map((p) => p.id));
    expect(dayA1.map((p) => p.id)).not.toEqual(dayB.map((p) => p.id));

    const cats = new Set(dayA1.map((p) => p.category));
    expect(cats.size).toBe(5);
    expect(getMatchdayNumber('2026-12-13')).toBe(13);
  });

  it('splits all 35 prompts cleanly into 5 balanced archive packs with no repeats', () => {
    const packs = getArchivePacks(ALL_PROMPTS);
    expect(packs).toHaveLength(5);
    const seen = new Set<string>();
    for (const pack of packs) {
      expect(pack.prompts).toHaveLength(7);
      for (const p of pack.prompts) {
        expect(seen.has(p.id)).toBe(false);
        seen.add(p.id);
      }
    }
    expect(seen.size).toBe(35);
  });

  it('builds a clean spoiler-free share card', () => {
    const prompts = getDailyPrompts(ALL_PROMPTS, '2026-12-13');
    const outcomes: RoundOutcome[] = prompts.map((prompt) => {
      const sample = prompt.answers[0];
      const meta = TIERS[sample.tier];
      return {
        prompt,
        result: {
          matched: true,
          entry: sample,
          tier: sample.tier,
          points: meta.points,
          depthMeters: meta.depthMeters,
          matchKind: 'exact',
          submitted: sample.display,
        },
        timeRemainingSec: 18.2,
        timedOut: false,
        attempts: 1,
        wrongGuesses: [],
      };
    });

    const card = buildShareText(
      { kind: 'daily', dateKey: '2026-12-13', matchdayNumber: 13 },
      outcomes,
    );
    expect(card).toContain('KRILLION FC — Matchday #13 (2026-12-13)');
    expect(card).toContain('Depth:');
    expect(card).not.toContain(prompts[0].answers[0].display);
  });
});
