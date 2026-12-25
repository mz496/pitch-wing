export type GameScreen = 'title' | 'countdown' | 'playing' | 'gameover';

export type MicStatus = 'idle' | 'requesting' | 'active' | 'denied' | 'unavailable';

export type MicBlockReason =
  | 'none'
  | 'opaque_origin'
  | 'insecure_context'
  | 'permissions_policy'
  | 'audio_session'
  | 'permission_denied'
  | 'not_found'
  | 'busy'
  | 'unsupported'
  | 'other';

export interface OctaveRange {
  id: string;
  label: string;
  rootMidi: number; // Bottom note MIDI number (e.g. C4 = 60)
  topMidi: number;  // Top note MIDI number (rootMidi + 12)
  voiceHint: string;
}

export const OCTAVE_RANGES: OctaveRange[] = [
  { id: 'C3-C4', label: 'C3–C4', rootMidi: 48, topMidi: 60, voiceHint: 'Low' },
  { id: 'F3-F4', label: 'F3–F4', rootMidi: 53, topMidi: 65, voiceHint: 'Baritone' },
  { id: 'A3-A4', label: 'A3–A4', rootMidi: 57, topMidi: 69, voiceHint: 'Alto' },
  { id: 'C4-C5', label: 'C4–C5', rootMidi: 60, topMidi: 72, voiceHint: 'Middle' },
  { id: 'F4-F5', label: 'F4–F5', rootMidi: 65, topMidi: 77, voiceHint: 'Mezzo' },
  { id: 'A4-A5', label: 'A4–A5', rootMidi: 69, topMidi: 81, voiceHint: 'High' },
];

export const DEFAULT_OCTAVE_ID = 'C4-C5';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}

export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const noteIdx = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  return `${NOTE_NAMES[noteIdx]}${octave}`;
}

export function midiToPitchClass(midi: number): string {
  const rounded = Math.round(midi);
  const noteIdx = ((rounded % 12) + 12) % 12;
  return NOTE_NAMES[noteIdx];
}

export function isNaturalNote(midi: number): boolean {
  const noteIdx = ((Math.round(midi) % 12) + 12) % 12;
  return noteIdx === 0 || noteIdx === 2 || noteIdx === 4 || noteIdx === 5 || noteIdx === 7 || noteIdx === 9 || noteIdx === 11;
}

export function getOctaveById(id: string): OctaveRange {
  return OCTAVE_RANGES.find((o) => o.id === id) ?? OCTAVE_RANGES[3];
}

export interface Pipe {
  id: number;
  x: number;
  width: number;
  targetSemitone: number; // 0..11 within selected octave
  gapHalf: number; // half of the opening height in px, fixed at spawn from the current level
  cleared: boolean;
  clearedAt: number; // game time when cleared (for the green flash)
}

export interface Cloud {
  x: number;
  yFrac: number; // 0..1 of viewport height
  scale: number;
  speed: number;
  opacity: number;
  variant: number;
}

export interface PitchReading {
  frequency: number;
  midi: number;
  semitone: number; // continuous offset from octave root (can be slightly outside 0..12)
  centsOff: number; // -50..+50 relative to nearest integer semitone
  clarity: number;  // 0..1
  rms: number;
}

export interface BirdState {
  x: number;
  y: number;
  semitone: number;       // smoothed continuous semitone (0..12)
  targetSemitone: number; // target semitone from mic or fallback
  velocityY: number;
  wingPhase: number;
  tilt: number;
  singing: boolean;
}

export interface SavedData {
  schemaVersion: number;
  highScore: number;
  selectedOctaveId: string;
  showNoteRail: boolean;
  clickToDrag: boolean;
}

export const DEFAULT_SAVED_DATA: SavedData = {
  schemaVersion: 1,
  highScore: 0,
  selectedOctaveId: DEFAULT_OCTAVE_ID,
  showNoteRail: false,
  clickToDrag: false,
};

export interface GamePublicState {
  screen: GameScreen;
  score: number;
  highScore: number;
  lives: number;
  level: number; // 1-based
  octaveId: string;
  countdownValue: number;
  currentNote: string;
  targetNote: string;
  micStatus: MicStatus;
  micError: string;
  micBlockReason: MicBlockReason;
  micLevel: number;
  showNoteRail: boolean;
  clickToDrag: boolean;
  player: {
    x: number;
    y: number;
    semitone: number;
  };
}

export interface GameHandle {
  state: GamePublicState;
  sim(seconds: number): void;
  setPitchSemitone(semitone: number): void;
  setClickToDrag(enabled: boolean): void;
  startGame(): void;
  pause(): void;
  resume(): void;
}

declare global {
  interface Window {
    game?: GameHandle;
  }
}
