import React, { useEffect, useRef } from "react";

interface AudioWaveformProps {
  analyser: AnalyserNode | null;
  isPlaying: boolean;
  isLoading: boolean;
  hasAudio: boolean;
  progress: number;
  onSeek: (ratio: number) => void;
}

export function AudioWaveform({
  analyser,
  isPlaying,
  isLoading,
  hasAudio,
  progress,
  onSeek,
}: AudioWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;
    const barCount = 68;
    const freqData = analyser
      ? new Uint8Array(analyser.frequencyBinCount)
      : new Uint8Array(128);

    const staticProfile = Array.from({ length: barCount }, (_, i) => {
      const t = i / barCount;
      const wave =
        Math.sin(t * Math.PI * 4.5) * 0.25 +
        Math.cos(t * Math.PI * 9.8) * 0.14 +
        Math.sin(t * Math.PI * 1.9) * 0.2;
      return Math.max(0.14, Math.min(0.84, 0.42 + wave));
    });

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = container.getBoundingClientRect();
      const width = Math.max(200, Math.floor(rect.width));
      const height = Math.max(56, Math.floor(rect.height));

      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const centerY = height / 2;

      if (analyser && isPlaying) {
        analyser.getByteFrequencyData(freqData);
      }

      const gap = 3;
      const barWidth = Math.max(2, (width - gap * (barCount - 1)) / barCount);
      phase += 0.065;

      for (let i = 0; i < barCount; i++) {
        const ratio = i / (barCount - 1);
        let amplitude = staticProfile[i] * (hasAudio ? 0.56 : 0.24);

        if (isLoading) {
          const pulse = Math.sin(phase - i * 0.22) * 0.5 + 0.5;
          amplitude = 0.18 + pulse * 0.5;
        } else if (isPlaying && analyser) {
          const binIndex = Math.min(
            freqData.length - 1,
            Math.floor(2 + (i / barCount) * 56)
          );
          const norm = freqData[binIndex] / 255;
          const mirrorBin = Math.min(
            freqData.length - 1,
            Math.floor(2 + ((barCount - 1 - i) / barCount) * 40)
          );
          const energy = Math.max(norm, (freqData[mirrorBin] / 255) * 0.5);
          amplitude = Math.max(0.12, Math.min(0.94, 0.14 + energy * 0.86));
        }

        const barHeight = Math.max(4, amplitude * (height - 12));
        const x = i * (barWidth + gap);
        const y = centerY - barHeight / 2;

        const isPassed = hasAudio && ratio <= progress;

        if (isLoading) {
          ctx.fillStyle = "rgba(37, 99, 235, 0.45)";
        } else if (isPassed) {
          ctx.fillStyle = "#2563EB";
        } else if (hasAudio) {
          ctx.fillStyle = "#CBD5E1";
        } else {
          ctx.fillStyle = "#E2E8F0";
        }

        const radius = Math.min(barWidth / 2, 2);
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, radius);
        ctx.fill();
      }

      ctx.restore();

      if (isPlaying || isLoading) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    render();

    const handleResize = () => {
      if (!isPlaying && !isLoading) render();
    };
    window.addEventListener("resize", handleResize);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
    };
  }, [analyser, isPlaying, isLoading, hasAudio, progress]);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!hasAudio || isLoading || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio);
  };

  return (
    <div
      ref={containerRef}
      onClick={handleClick}
      role={hasAudio ? "slider" : undefined}
      aria-label={hasAudio ? "Audio playback position" : "Audio waveform"}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      tabIndex={hasAudio ? 0 : -1}
      onKeyDown={(e) => {
        if (!hasAudio) return;
        if (e.key === "ArrowRight") {
          e.preventDefault();
          onSeek(Math.min(1, progress + 0.05));
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          onSeek(Math.max(0, progress - 0.05));
        }
      }}
      className={`h-16 w-full select-none rounded-lg bg-[#F8FAFC] px-3 py-1.5 transition-colors ${
        hasAudio ? "cursor-pointer hover:bg-[#F1F5F9]" : ""
      }`}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
