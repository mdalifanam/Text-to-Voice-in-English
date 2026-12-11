export type FemaleVoiceId = "Zephyr" | "Kore";

export type ToneId = "natural-funny" | "sweet-normal" | "friendly-warm";

export interface FemaleVoiceOption {
  id: FemaleVoiceId;
  label: string;
  subtitle: string;
}

export interface TonePreset {
  id: ToneId;
  label: string;
  description: string;
  stylePrompt: string;
}

export interface GeneratedClip {
  id: string;
  createdAt: string;
  scriptPreview: string;
  voiceLabel: string;
  toneLabel: string;
  audioUrl: string;
  durationSec: number;
}
