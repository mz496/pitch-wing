/**
 * Difficulty levels, measured from the reference game (444x960 viewport, 43.1px per semitone).
 * Speeds and gaps are in semitone-steps so they scale with the playfield.
 */
export interface LevelConfig {
  minScore: number;
  /** Pipe scroll speed in semitone-steps per second. */
  speedSteps: number;
  /** Vertical opening between pipes, in semitone-steps. */
  gapSteps: number;
  /** Whether sharps/flats can appear as targets (otherwise naturals only). */
  chromatic: boolean;
  skyTop: string;
  skyBottom: string;
}

export const LEVELS: LevelConfig[] = [
  { minScore: 0, speedSteps: 2.044, gapSteps: 2.808, chromatic: false, skyTop: 'rgb(182,223,254)', skyBottom: 'rgb(239,248,255)' },
  { minScore: 5, speedSteps: 2.489, gapSteps: 2.297, chromatic: false, skyTop: 'rgb(128,194,255)', skyBottom: 'rgb(215,238,254)' },
  { minScore: 12, speedSteps: 3.012, gapSteps: 1.926, chromatic: false, skyTop: 'rgb(255,223,155)', skyBottom: 'rgb(255,244,216)' },
  { minScore: 20, speedSteps: 3.012, gapSteps: 1.926, chromatic: true, skyTop: 'rgb(254,171,146)', skyBottom: 'rgb(254,225,191)' },
  { minScore: 30, speedSteps: 3.536, gapSteps: 1.926, chromatic: true, skyTop: 'rgb(241,170,208)', skyBottom: 'rgb(255,223,230)' },
  { minScore: 40, speedSteps: 3.536, gapSteps: 1.601, chromatic: true, skyTop: 'rgb(175,158,244)', skyBottom: 'rgb(244,206,238)' },
];

/** Seconds between pipe spawns (constant across levels). */
export const PIPE_INTERVAL_SEC = 3.0;

/** Playable notes per run: C..B (12 semitone slots, indices 0..11). */
export const NOTE_COUNT = 12;

export const NATURAL_SEMITONES = [0, 2, 4, 5, 7, 9, 11];

export function levelIndexForScore(score: number): number {
  let idx = 0;
  for (let i = 0; i < LEVELS.length; i++) {
    if (score >= LEVELS[i].minScore) idx = i;
  }
  return idx;
}
