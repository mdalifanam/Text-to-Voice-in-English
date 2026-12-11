import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Download,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { AudioWaveform } from "./components/AudioWaveform";
import {
  countWords,
  FEMALE_VOICES,
  formatTimecode,
  SAMPLE_ENGLISH_SCRIPT,
  TONE_PRESETS,
} from "./data/presets";
import type { FemaleVoiceId, GeneratedClip, ToneId } from "./types";

const STORAGE_KEY = "kontho_english_script_v1";
const SPEEDS = [0.9, 1.0, 1.1] as const;

function base64ToBlobUrl(base64: string, mimeType: string): string {
  const binaryString = window.atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || "audio/wav" });
  return URL.createObjectURL(blob);
}

export default function App() {
  const [script, setScript] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      return saved !== null ? saved : SAMPLE_ENGLISH_SCRIPT;
    } catch {
      return SAMPLE_ENGLISH_SCRIPT;
    }
  });

  const [voiceId, setVoiceId] = useState<FemaleVoiceId>("Zephyr");
  const [toneId, setToneId] = useState<ToneId>("natural-funny");

  const [clips, setClips] = useState<GeneratedClip[]>([]);
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, script);
    } catch {
      // Ignore storage quota errors
    }
  }, [script]);

  const currentVoice = useMemo(
    () => FEMALE_VOICES.find((v) => v.id === voiceId) || FEMALE_VOICES[0],
    [voiceId]
  );

  const currentTone = useMemo(
    () => TONE_PRESETS.find((t) => t.id === toneId) || TONE_PRESETS[0],
    [toneId]
  );

  const activeClip = useMemo(
    () => clips.find((c) => c.id === activeClipId) || null,
    [clips, activeClipId]
  );

  const ensureAudioGraph = useCallback(() => {
    const audioEl = audioRef.current;
    if (!audioEl) return;

    if (!audioCtxRef.current) {
      const AudioContextCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioContextCtor) return;

      const ctx = new AudioContextCtor();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;

      const source = ctx.createMediaElementSource(audioEl);
      source.connect(analyser);
      analyser.connect(ctx.destination);

      audioCtxRef.current = ctx;
      setAnalyserNode(analyser);
    }

    if (audioCtxRef.current && audioCtxRef.current.state === "suspended") {
      audioCtxRef.current.resume().catch(() => {});
    }
  }, []);

  const playUrl = useCallback(
    async (url: string) => {
      const audioEl = audioRef.current;
      if (!audioEl) return;

      ensureAudioGraph();
      if (audioEl.src !== url) {
        audioEl.src = url;
        audioEl.load();
      }
      audioEl.playbackRate = playbackRate;
      try {
        await audioEl.play();
      } catch {
        setErrorMessage("Audio is ready — click Play to listen.");
      }
    },
    [ensureAudioGraph, playbackRate]
  );

  const handleGenerate = useCallback(async () => {
    const trimmed = script.trim();
    if (!trimmed) {
      setErrorMessage("Please type or paste your English script first.");
      return;
    }

    setErrorMessage(null);
    setIsGenerating(true);
    if (audioRef.current) {
      audioRef.current.pause();
    }

    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: trimmed,
          voiceName: voiceId,
          style: currentTone.stylePrompt,
          model: "gemini-3.8-flash-tts",
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : `Voice generation failed (HTTP ${res.status}).`
        );
      }
      if (!data?.audioBase64) {
        throw new Error("No audio data was returned.");
      }

      const audioUrl = base64ToBlobUrl(
        data.audioBase64,
        data.mimeType || "audio/wav"
      );

      const preview =
        trimmed.replace(/\s+/g, " ").slice(0, 62) +
        (trimmed.length > 62 ? "…" : "");

      const newClip: GeneratedClip = {
        id: `clip-${Date.now()}`,
        createdAt: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        scriptPreview: preview,
        voiceLabel: currentVoice.label,
        toneLabel: currentTone.label,
        audioUrl,
        durationSec: 0,
      };

      setClips((prev) => [newClip, ...prev]);
      setActiveClipId(newClip.id);
      setCurrentTime(0);
      setDuration(0);

      await playUrl(audioUrl);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Something went wrong while generating the voice."
      );
    } finally {
      setIsGenerating(false);
    }
  }, [script, voiceId, currentTone, currentVoice, playUrl]);

  const handleTogglePlayPause = useCallback(async () => {
    const audioEl = audioRef.current;
    if (!audioEl || !activeClip) {
      await handleGenerate();
      return;
    }

    if (isPlaying) {
      audioEl.pause();
    } else {
      ensureAudioGraph();
      if (audioEl.src !== activeClip.audioUrl) {
        audioEl.src = activeClip.audioUrl;
      }
      if (audioEl.ended || (duration > 0 && currentTime >= duration - 0.1)) {
        audioEl.currentTime = 0;
      }
      audioEl.playbackRate = playbackRate;
      await audioEl.play().catch(() => {});
    }
  }, [
    activeClip,
    handleGenerate,
    isPlaying,
    ensureAudioGraph,
    duration,
    currentTime,
    playbackRate,
  ]);

  const handleSeek = useCallback(
    (ratio: number) => {
      const audioEl = audioRef.current;
      if (!audioEl || duration <= 0) return;
      const next = Math.max(0, Math.min(duration, ratio * duration));
      audioEl.currentTime = next;
      setCurrentTime(next);
    },
    [duration]
  );

  const handleReplay = useCallback(() => {
    const audioEl = audioRef.current;
    if (!audioEl || !activeClip) return;
    ensureAudioGraph();
    audioEl.currentTime = 0;
    setCurrentTime(0);
    audioEl.playbackRate = playbackRate;
    audioEl.play().catch(() => {});
  }, [activeClip, ensureAudioGraph, playbackRate]);

  const handleSpeedChange = useCallback((rate: number) => {
    setPlaybackRate(rate);
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
  }, []);

  const handlePlayClip = useCallback(
    async (clip: GeneratedClip) => {
      if (activeClipId === clip.id && isPlaying) {
        audioRef.current?.pause();
        return;
      }
      setActiveClipId(clip.id);
      setCurrentTime(0);
      await playUrl(clip.audioUrl);
    },
    [activeClipId, isPlaying, playUrl]
  );

  const handleDeleteClip = useCallback(
    (clipId: string) => {
      setClips((prev) => {
        const target = prev.find((c) => c.id === clipId);
        if (target) URL.revokeObjectURL(target.audioUrl);
        return prev.filter((c) => c.id !== clipId);
      });
      if (activeClipId === clipId) {
        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current.removeAttribute("src");
          audioRef.current.load();
        }
        setActiveClipId(null);
        setIsPlaying(false);
        setCurrentTime(0);
        setDuration(0);
      }
    },
    [activeClipId]
  );

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;
  const wordCount = countWords(script);

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8FA] text-[#111827]">
      <audio
        ref={audioRef}
        preload="auto"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(duration);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const dur = e.currentTarget.duration;
          if (Number.isFinite(dur) && dur > 0) {
            setDuration(dur);
            if (activeClipId) {
              setClips((prev) =>
                prev.map((c) =>
                  c.id === activeClipId ? { ...c, durationSec: dur } : c
                )
              );
            }
          }
        }}
      />

      {/* Minimal 3-Zone Top Bar */}
      <header className="h-16 px-5 sm:px-8 border-b border-slate-200 bg-white flex items-center justify-between gap-8 sticky top-0 z-20">
        <a
          href="#top"
          onClick={(e) => e.preventDefault()}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Kontho Studio
        </a>

        <nav
          aria-label="Quick script actions"
          className="hidden sm:flex items-center gap-6 text-sm font-medium text-slate-600"
        >
          <button
            type="button"
            onClick={() => {
              setScript(SAMPLE_ENGLISH_SCRIPT);
              setErrorMessage(null);
            }}
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Sample Script
          </button>
          <button
            type="button"
            onClick={() => {
              setScript("");
              setErrorMessage(null);
            }}
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Clear Script
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            disabled={isGenerating || !script.trim()}
            onClick={handleGenerate}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Generating…</span>
              </>
            ) : (
              <>
                <Volume2 className="w-4 h-4" aria-hidden="true" />
                <span>Generate Voice</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Single-Column Workspace */}
      <main id="top" className="flex-1 w-full max-w-[920px] mx-auto px-5 sm:px-8 py-8 sm:py-12 space-y-8">
        {/* Clean Editorial Header */}
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Natural English Girl Voice
          </h1>
          <p className="text-sm sm:text-[15px] text-slate-600 leading-relaxed">
            Paste your English script below and click Generate — simple, soft, funny, and naturally friendly.
          </p>
        </div>

        {/* Error Alert */}
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle
                className="w-4 h-4 text-red-600 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label="Dismiss error"
              className="text-red-500 hover:text-red-800 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Primary Studio Surface (Single Elevation — No Nested Cards) */}
        <section
          aria-label="Voice generator"
          className="rounded-xl bg-white border border-slate-200 overflow-hidden"
        >
          {/* 1. Script Input Area */}
          <div className="p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <label
                htmlFor="english-script-input"
                className="text-sm font-semibold text-slate-900"
              >
                Your English Script
              </label>
              <div className="flex items-center gap-3 text-xs text-slate-500">
                <span className="font-mono tabular-nums">{wordCount} words</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{script.length}/5000</span>
                {script.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => setScript("")}
                      className="text-slate-600 hover:text-slate-900 font-medium whitespace-nowrap"
                    >
                      Clear
                    </button>
                  </>
                )}
              </div>
            </div>

            <textarea
              id="english-script-input"
              rows={7}
              maxLength={5000}
              value={script}
              onChange={(e) => setScript(e.target.value)}
              placeholder="Type or paste your English script here..."
              className="w-full rounded-lg bg-[#F8FAFC] border border-slate-200 px-4 py-3.5 text-[16px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:outline-none resize-y transition-colors"
            />
          </div>

          {/* 2. Simple Controls Row */}
          <div className="px-5 sm:px-6 py-4 border-t border-slate-200 bg-[#FAFBFD] flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              {/* Girl Voice Toggle */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                  Voice
                </span>
                <div
                  role="radiogroup"
                  aria-label="Choose girl voice"
                  className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100"
                >
                  {FEMALE_VOICES.map((voice) => {
                    const active = voice.id === voiceId;
                    return (
                      <button
                        key={voice.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={isGenerating}
                        onClick={() => setVoiceId(voice.id)}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-8 ${
                          active
                            ? "bg-white text-slate-900 shadow-xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {voice.label} · {voice.id === "Zephyr" ? "Soft" : "Clear"}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Simple Tone Toggle */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                  Tone
                </span>
                <div
                  role="radiogroup"
                  aria-label="Choose voice tone"
                  className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100"
                >
                  {TONE_PRESETS.map((tone) => {
                    const active = tone.id === toneId;
                    return (
                      <button
                        key={tone.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={isGenerating}
                        onClick={() => setToneId(tone.id)}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-8 ${
                          active
                            ? "bg-white text-slate-900 shadow-xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {tone.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={isGenerating || !script.trim()}
              onClick={handleGenerate}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-11 rounded-lg bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white text-sm font-semibold transition-all whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Creating Voice…</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                  <span>Generate Voice</span>
                </>
              )}
            </button>
          </div>

          {/* 3. Audio Output Player */}
          <div className="p-5 sm:p-6 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500 flex items-center gap-2">
                <span className="font-semibold text-slate-800">
                  {activeClip
                    ? `${activeClip.voiceLabel} (Female)`
                    : `${currentVoice.label} (Female)`}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {activeClip ? activeClip.toneLabel : currentTone.label}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">24 kHz WAV</span>
              </div>

              {activeClip && (
                <a
                  href={activeClip.audioUrl}
                  download={`english-voice-${activeClip.voiceLabel.toLowerCase()}.wav`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-xs font-semibold text-slate-800 transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Download WAV</span>
                </a>
              )}
            </div>

            <AudioWaveform
              analyser={analyserNode}
              isPlaying={isPlaying}
              isLoading={isGenerating}
              hasAudio={Boolean(activeClip)}
              progress={progress}
              onSeek={handleSeek}
            />

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={isGenerating || (!activeClip && !script.trim())}
                  onClick={handleTogglePlayPause}
                  className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-45"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Working…</span>
                    </>
                  ) : isPlaying ? (
                    <>
                      <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                      <span>{activeClip ? "Play" : "Generate & Play"}</span>
                    </>
                  )}
                </button>

                {activeClip && (
                  <button
                    type="button"
                    onClick={handleReplay}
                    aria-label="Replay from start"
                    className="inline-flex items-center justify-center h-10 w-10 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}

                <div className="font-mono tabular-nums text-xs text-slate-600 pl-1 whitespace-nowrap">
                  <span className="text-slate-900 font-medium">
                    {formatTimecode(currentTime)}
                  </span>
                  <span className="mx-1 text-slate-400">/</span>
                  <span>{duration > 0 ? formatTimecode(duration) : "--:--"}</span>
                </div>
              </div>

              {/* Speed Selector */}
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Speed</span>
                <div
                  role="group"
                  aria-label="Playback speed"
                  className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100"
                >
                  {SPEEDS.map((speed) => (
                    <button
                      key={speed}
                      type="button"
                      onClick={() => handleSpeedChange(speed)}
                      className={`px-2.5 py-1 rounded-md text-xs font-mono tabular-nums transition-colors whitespace-nowrap ${
                        playbackRate === speed
                          ? "bg-white text-blue-600 font-semibold shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {speed.toFixed(1)}x
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Quiet Recent Clips List (only shown once clips exist) */}
        {clips.length > 0 && (
          <section aria-label="Recent voice clips" className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Recent Clips
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {clips.length} {clips.length === 1 ? "clip" : "clips"}
              </span>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 divide-y divide-slate-100">
              {clips.map((clip, idx) => {
                const isThisActive = clip.id === activeClipId;
                const isThisPlaying = isThisActive && isPlaying;
                const clipNum = clips.length - idx;

                return (
                  <div
                    key={clip.id}
                    className={`px-4 sm:px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 transition-colors ${
                      isThisActive ? "bg-blue-50/50" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {clip.scriptPreview}
                      </p>
                      <div className="text-xs text-slate-500 flex items-center gap-2">
                        <span>{clip.voiceLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>{clip.toneLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {clip.durationSec > 0
                            ? formatTimecode(clip.durationSec)
                            : "--:--"}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {clip.createdAt}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePlayClip(clip)}
                        className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                          isThisPlaying
                            ? "bg-blue-600 text-white"
                            : "bg-slate-100 text-slate-800 hover:bg-slate-200"
                        }`}
                      >
                        {isThisPlaying ? (
                          <Pause className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        )}
                        <span>{isThisPlaying ? "Pause" : "Play"}</span>
                      </button>

                      <a
                        href={clip.audioUrl}
                        download={`english-voice-${clip.voiceLabel.toLowerCase()}-${clipNum}.wav`}
                        aria-label={`Download clip ${clipNum}`}
                        className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:border-slate-300 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>

                      <button
                        type="button"
                        onClick={() => handleDeleteClip(clip.id)}
                        aria-label={`Delete clip ${clipNum}`}
                        className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-red-600 hover:border-red-200 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
