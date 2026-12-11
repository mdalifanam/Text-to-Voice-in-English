import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_VOICES = new Set(["Zephyr", "Kore", "Puck", "Fenrir", "Charon"]);
const ALLOWED_MODELS = new Set([
  "gemini-3.8-flash-tts",
  "gemini-3.8-flash-lite-tts",
]);

const DEFAULT_STYLE =
  "A natural, friendly, slightly funny young woman speaking everyday English in a simple, soft, normal voice. Warm, relaxed, and genuinely human—like chatting effortlessly with a close friend, with light playful humor, natural pauses, and a gentle smile in her voice. Never robotic, never overly dramatic.";

// Dedicated TTS client using v1beta as required for speechMetadata and speechConfig
const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

function prepareEnglishScript(rawText: string, model: string): string {
  let processed = rawText.trim();

  // Add breathing space around punctuation if accidentally stuck together
  processed = processed
    .replace(/([.?!])([A-Za-z])/g, "$1 $2")
    .replace(/([😂🤣😆😅😄😳😱😮🤯])/g, " $1 ");

  if (model === "gemini-3.8-flash-tts") {
    processed = processed
      .replace(/[😂🤣😆😅]+/g, " <laugh> ")
      .replace(/[😳😱😮🤯]+/g, " <gasp> ");
  }

  // Strip remaining emoji glyphs so they are never read out literally
  processed = processed.replace(
    /[\p{Extended_Pictographic}\uFE0F\u200D]+/gu,
    " "
  );

  processed = processed
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");

  return processed;
}

async function generateSpeechWithRetry(
  params: {
    model: string;
    text: string;
    style: string;
    voiceName: string;
  },
  maxAttempts = 2
) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await ttsAi.models.generateContent({
        model: params.model,
        contents: [
          {
            role: "user",
            parts: [
              {
                text: params.text,
                speechMetadata: {
                  style: params.style,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: params.voiceName,
              },
            },
          },
        },
      });
      return response;
    } catch (err: unknown) {
      lastError = err;
      const status =
        typeof err === "object" && err !== null && "status" in err
          ? Number((err as { status?: number }).status)
          : 0;
      const isTransient = status === 429 || status >= 500 || status === 0;
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.post("/api/tts", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error:
            "GEMINI_API_KEY is not configured. Please check Settings > Secrets.",
        });
      }

      const rawText = typeof req.body?.text === "string" ? req.body.text : "";
      if (!rawText.trim()) {
        return res
          .status(400)
          .json({ error: "Please enter an English script first." });
      }
      if (rawText.length > 5000) {
        return res.status(400).json({
          error: "Script is too long. Please keep it under 5,000 characters.",
        });
      }

      const requestedVoice =
        typeof req.body?.voiceName === "string"
          ? req.body.voiceName
          : "Zephyr";
      const voiceName = ALLOWED_VOICES.has(requestedVoice)
        ? requestedVoice
        : "Zephyr";

      const requestedModel =
        typeof req.body?.model === "string"
          ? req.body.model
          : "gemini-3.8-flash-tts";
      const model = ALLOWED_MODELS.has(requestedModel)
        ? requestedModel
        : "gemini-3.8-flash-tts";

      const customStyle =
        typeof req.body?.style === "string" && req.body.style.trim()
          ? req.body.style.trim().slice(0, 600)
          : DEFAULT_STYLE;

      const preparedText = prepareEnglishScript(rawText, model);
      if (!preparedText) {
        return res
          .status(400)
          .json({ error: "No readable text found in your script." });
      }

      const response = await generateSpeechWithRetry({
        model,
        text: preparedText,
        style: customStyle,
        voiceName,
      });

      const audioPart = response.candidates?.[0]?.content?.parts?.find(
        (p) => p.inlineData?.data
      );
      const base64Audio = audioPart?.inlineData?.data;
      const mimeType = audioPart?.inlineData?.mimeType || "audio/wav";

      if (!base64Audio) {
        return res.status(502).json({
          error:
            "The voice synthesizer returned an empty audio response. Please try again.",
        });
      }

      return res.json({
        audioBase64: base64Audio,
        mimeType,
        voiceName,
        model,
      });
    } catch (err: unknown) {
      console.error("TTS generation error:", err);
      const message =
        err instanceof Error ? err.message : "Failed to synthesize speech.";
      const status =
        typeof err === "object" && err !== null && "status" in err
          ? Number((err as { status?: number }).status)
          : 500;
      const httpStatus = status >= 400 && status < 600 ? status : 500;

      if (httpStatus === 403 || message.includes("API_KEY_INVALID")) {
        return res.status(httpStatus).json({
          error:
            "API key permission error. Please verify your API key in Settings > Secrets.",
        });
      }
      if (httpStatus === 429 || message.includes("RESOURCE_EXHAUSTED")) {
        return res.status(429).json({
          error: "Rate limit reached. Please wait a moment and try again.",
        });
      }
      return res.status(httpStatus).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*path", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
