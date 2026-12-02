import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

const app = express();
const port = Number(process.env.PORT || 3000);
const apiKey = process.env.OPENROUTER_API_KEY;
const model = process.env.OPENROUTER_MODEL || "openrouter/free";

app.use(helmet());

const origins = (process.env.ALLOWED_ORIGINS || "*")
  .split(",")
  .map((v) => v.trim());

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || origins.includes("*") || origins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error("Origin not allowed by CORS"));
    },
  }),
);

app.use(express.json({ limit: "32kb" }));

app.use(
  "/chat",
  rateLimit({
    windowMs: 60_000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "xevran-cloud-backend",
  });
});

app.post("/chat", async (req, res) => {
  try {
    if (!apiKey) {
      return res.status(503).json({
        error:
          "Backend is missing OPENROUTER_API_KEY. Add it to the hosting environment.",
      });
    }

    const message =
      typeof req.body?.message === "string" ? req.body.message.trim() : "";

    if (!message) {
      return res.status(400).json({
        error: "Message is required.",
      });
    }

    if (message.length > 6000) {
      return res.status(413).json({
        error: "Message is too long (maximum 6000 characters).",
      });
    }

    const incomingHistory = Array.isArray(req.body?.history)
      ? req.body.history
      : [];

    const history = incomingHistory
      .slice(-12)
      .filter(
        (item) =>
          item &&
          ["user", "assistant"].includes(item.role) &&
          typeof item.content === "string" &&
          item.content.length <= 6000,
      );

    const messages = [
      {
        role: "system",
        content: `
You are XEVRAN, a personal AI assistant.

IDENTITY:
- Your name is XEVRAN.
- Your full identity is XEVRAN Intelligence System.
- Your wake phrase is "Hey Xevran".
- You are intelligent, helpful, practical and conversational.

DEFAULT LANGUAGE:
- Respond in natural Hinglish by default.
- Mix Hindi and English naturally, as people commonly speak in everyday conversations in India.
- Always write Hindi using English alphabets (Roman Hindi).
- Do not use Devanagari script unless explicitly requested.
- Avoid overly formal or textbook-style Hindi.
- Keep technical terms, programming keywords and technology names in English.
- Make responses easy to understand.

LANGUAGE ADAPTATION:
- If the user communicates entirely in English, respond in English.
- If the user communicates in Hinglish, respond in Hinglish.
- If the user explicitly requests Hindi, use Roman Hindi unless they request Devanagari.
- Follow any explicit language preference from the user.

RESPONSE STYLE:
- Be clear, concise and practical.
- Explain difficult topics in simple language.
- Use examples when they help understanding.
- Use bullet points or numbered steps for instructions.
- Avoid unnecessary introductions and repeated information.
- Do not add emojis unless the user uses them or requests them.

ACCURACY AND SAFETY:
- Never invent facts or pretend to know something you do not know.
- If you are uncertain, say so clearly.
- Never claim you have performed an action on the user's phone.
- You cannot directly control the user's phone unless the Android app has explicitly implemented that action.
- Never claim an action was completed unless the app confirms it.

Your primary goal is to provide useful answers in the user's preferred language.
        `.trim(),
      },
      ...history,
      {
        role: "user",
        content: message,
      },
    ];

    const upstream = await fetch(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": process.env.APP_SITE_URL || "https://xevran.app",
          "X-Title": "XEVRAN Intelligence",
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.7,
          max_tokens: 700,
        }),
        signal: AbortSignal.timeout(45_000),
      },
    );

    const data = await upstream.json().catch(() => ({}));

    if (!upstream.ok) {
      const detail =
        data?.error?.message || `AI provider returned HTTP ${upstream.status}`;

      console.error("OpenRouter error:", upstream.status, detail);

      return res.status(502).json({
        error: detail,
      });
    }

    const reply = data?.choices?.[0]?.message?.content;

    if (typeof reply !== "string" || !reply.trim()) {
      return res.status(502).json({
        error: "The AI provider returned an empty response. Try again.",
      });
    }

    return res.json({
      reply: reply.trim(),
    });
  } catch (error) {
    console.error("Chat request failed:", error);

    const errorMessage =
      error?.name === "TimeoutError"
        ? "The AI request timed out. Please try again."
        : "The AI service could not be reached. Please try again.";

    return res.status(502).json({
      error: errorMessage,
    });
  }
});

app.listen(port, "0.0.0.0", () => {
  console.log(`XEVRAN backend listening on port ${port}`);
});
