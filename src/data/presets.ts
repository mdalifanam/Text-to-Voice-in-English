import type { FemaleVoiceOption, TonePreset } from "../types";

export const SAMPLE_ENGLISH_SCRIPT = `Okay, wait—be honest with me for a second! Have you ever talked about buying iced coffee with your friend, and two minutes later your phone is like, "Hey bestie, here's a coupon for iced coffee"? 😂

Like, excuse me? When did my phone become my eavesdropping roommate?! Anyway, it's mostly just smart algorithms tracking what we click... probably. Still kinda hilarious though!`;

export const FEMALE_VOICES: FemaleVoiceOption[] = [
  {
    id: "Zephyr",
    label: "Mia",
    subtitle: "Soft, sweet & normal",
  },
  {
    id: "Kore",
    label: "Emma",
    subtitle: "Clear, bright & friendly",
  },
];

export const TONE_PRESETS: TonePreset[] = [
  {
    id: "natural-funny",
    label: "Natural & Funny",
    description: "Relaxed, witty girl next door with light humor and friendly energy",
    stylePrompt:
      "A young woman speaking completely natural, everyday conversational English in a simple, soft, normal voice with a funny and friendly personality. Sound effortless, lighthearted, and genuinely human—like joking around with a close friend, with subtle smiles, playful timing, and soft natural chuckles where appropriate. Never robotic, never overly dramatic or announcer-like.",
  },
  {
    id: "sweet-normal",
    label: "Simple & Normal",
    description: "Calm, soft, everyday natural girl voice with zero exaggeration",
    stylePrompt:
      "A young woman speaking in a very simple, soft, sweet, completely normal everyday English voice. Gentle, clear, relaxed, and warm—just like a friendly person talking casually in real life with natural breathing and smooth unhurried rhythm.",
  },
  {
    id: "friendly-warm",
    label: "Friendly & Warm",
    description: "Cheerful, approachable, and upbeat conversational storytelling",
    stylePrompt:
      "A warm, cheerful, friendly young woman speaking natural conversational English with bright approachable energy, a welcoming smile in her voice, and effortless everyday phrasing.",
  },
];

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
