require("dotenv").config();
const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");

// Cutie AI Long-Term Memory storage
const MEMORY_FILE = path.join(__dirname, "data", "memories.json");
const MEMORY_DIR = path.dirname(MEMORY_FILE);
if (!fs.existsSync(MEMORY_DIR)) fs.mkdirSync(MEMORY_DIR, { recursive: true });
if (!fs.existsSync(MEMORY_FILE)) {
  fs.writeFileSync(MEMORY_FILE, JSON.stringify({ users: {} }, null, 2));
}

const app = express();
app.use(cors());
app.use(express.json());

async function askOpenRouter(message) {
  if (!process.env.OPENROUTER_API_KEY) throw new Error("OpenRouter key missing");

  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env.OPENROUTER_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: "openai/gpt-4o-mini",
      messages: [{ role: "user", content: message }]
    })
  });

  const data = await r.json();
  if (!r.ok) throw new Error(data.error?.message || "OpenRouter failed");
  return data.choices[0].message.content;
}

async function askGemini(message) {
  if (!process.env.GEMINI_API_KEY) throw new Error("Gemini key missing");

  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: message }] }]
      })
    }
  );

  const data = await r.json();
  if (!r.ok) throw new Error(data.error?.message || "Gemini failed");
  return data.candidates[0].content.parts.map(p => p.text || "").join("");
}

async function askOpenAI(message) {
  if (!process.env.OPENAI_API_KEY) throw new Error("OpenAI key missing");

  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: message }]
    })
  });

  const data = await r.json();
  if (!r.ok) throw new Error(data.error?.message || "OpenAI failed");
  return data.choices[0].message.content;
}


// Read and save Cutie AI long-term memories
function readMemories() {
  try {
    return JSON.parse(fs.readFileSync(MEMORY_FILE, "utf8"));
  } catch (error) {
    return { users: {} };
  }
}

function saveMemories(data) {
  fs.writeFileSync(MEMORY_FILE, JSON.stringify(data, null, 2));
}

app.get("/", (req, res) => res.send("Cutie AI Backend is running!"));


// Get or create one user's memory profile
function getUserMemory(userId) {
  const data = readMemories();
  if (!data.users[userId]) {
    data.users[userId] = {
      facts: [],
      history: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    saveMemories(data);
  }
  return data.users[userId];
}

// Save an important memory without storing every casual message
function rememberImportantFact(userId, message) {
  const text = message.trim();
  const patterns = [
    /মনে রাখো|মনে রেখো|মনে রাখবে|remember that|please remember/i,
    /আমার নাম|আমার পছন্দ|আমি পছন্দ করি|আমার লক্ষ্য|আমার কাজ হলো/i,
    /my name is|i prefer|i like|my goal is|i work as/i
  ];

  if (!patterns.some(pattern => pattern.test(text))) return;

  const data = readMemories();
  const user = data.users[userId] || {
    facts: [], history: [], createdAt: new Date().toISOString()
  };

  if (!user.facts.some(item => item.text === text)) {
    user.facts.push({
      text,
      createdAt: new Date().toISOString()
    });
  }

  user.updatedAt = new Date().toISOString();
  data.users[userId] = user;
  saveMemories(data);
}

app.get("/api/memory/:userId", (req, res) => {
  const userId = String(req.params.userId || "").slice(0, 100);
  if (!userId) return res.status(400).json({ error: "User ID required" });

  const user = getUserMemory(userId);
  res.json({
    facts: user.facts,
    history: user.history.slice(-20),
    updatedAt: user.updatedAt
  });
});

app.post("/api/memory/:userId", (req, res) => {
  const userId = String(req.params.userId || "").slice(0, 100);
  const text = req.body.text;

  if (!userId || typeof text !== "string" || !text.trim()) {
    return res.status(400).json({ error: "User ID and memory text required" });
  }

  const data = readMemories();
  const user = data.users[userId] || {
    facts: [], history: [], createdAt: new Date().toISOString()
  };

  user.facts.push({
    text: text.trim().slice(0, 1000),
    createdAt: new Date().toISOString()
  });
  user.updatedAt = new Date().toISOString();
  data.users[userId] = user;
  saveMemories(data);

  res.json({ success: true, facts: user.facts });
});

app.delete("/api/memory/:userId", (req, res) => {
  const userId = String(req.params.userId || "").slice(0, 100);
  const data = readMemories();
  delete data.users[userId];
  saveMemories(data);
  res.json({ success: true, message: "User memory cleared" });
});

app.post("/api/chat", async (req, res) => {
  const message = req.body.message;
  const userId = String(req.body.userId || "default-user").slice(0, 100);
    const flirtingEnabled = req.body.flirtingEnabled === true;
    const allowedFlirtingStyles = ["romantic", "cute", "playful", "compliment", "night", "custom"];
    const flirtingStyle = allowedFlirtingStyles.includes(req.body.flirtingStyle)
      ? req.body.flirtingStyle : "romantic";
    const customFlirtingStyle = typeof req.body.customFlirtingStyle === "string"
      ? req.body.customFlirtingStyle.slice(0, 300).replace(/[<>]/g, "")
      : "";

  if (!message || typeof message !== "string") {
    return res.status(400).json({ error: "Message required" });
  }

  try {
    rememberImportantFact(userId, message);
    // CUTIE_SMART_CAPABILITY_HANDLER
    const isCapabilityQuestion =
      /কি\s*কি|কী\s*কী|কি\s*করতে\s*পারো|কি\s*কি\s*পারো|তুমি\s*কি\s*পারো|তোমার.*(ফিচার|কাজ)|feature|features|capabilities|what can you do|what are your features|all features|ki ki|ki korte paro|tumi ki paro/i.test(message);

    if (isCapabilityQuestion) {
      const reply = [
        "Boss, আমি Cutie AI। আমার অ্যাপের প্রধান Features হলো:",
        "",
        "1. Smart AI Chat: AI-এর সঙ্গে স্বাভাবিকভাবে কথা বলতে পারবে। যেমন: আমাকে কোনো প্রশ্ন করা বা সাহায্য চাওয়া।",
        "",
        "2. Multilingual Support: বাংলা, হিন্দি ও ইংরেজিতে কথোপকথন করতে পারি।",
        "",
        "3. Long-Term Memory: তোমার গুরুত্বপূর্ণ তথ্য ও পছন্দ সংরক্ষণ করতে পারি। যেমন: তোমার পছন্দের রং মনে রাখা।",
        "",
        "4. Voice Input: Microphone ও প্রয়োজনীয় permission থাকলে ভয়েসে নির্দেশ দিতে পারবে।",
        "",
        "5. AI Voice Reply: Sarvam API এবং internet সক্রিয় থাকলে আমার উত্তর কণ্ঠে শোনাতে পারি।",
        "",
        "6. Emotional Conversation: বন্ধুত্বপূর্ণভাবে কথা বলা এবং তোমার অনুভূতি বুঝে সহায়তা করার চেষ্টা করি।",
        "",
        "7. Android Device Control: ইনস্টল করা Android অ্যাপে সংশ্লিষ্ট Device Control এবং permission সক্রিয় থাকলে সমর্থিত কাজ করতে পারি।",
        "",
        "8. Phone Calling: Android Device Integration ও প্রয়োজনীয় permission থাকলে সমর্থিত কলের নির্দেশ পালন করতে পারি।",
        "",
        "9. YouTube Music Control: অ্যাপের YouTube Control integration এবং প্রয়োজনীয় permission কাজ করলে ভয়েস কমান্ডে সমর্থিত গান চালানোর চেষ্টা করতে পারি।",
        "",
        "Boss, সব Features সবসময় সক্রিয় নাও থাকতে পারে। কোনো Feature কাজ করছে কি না, সেটি অ্যাপের Integration, API, Internet এবং Permission-এর ওপর নির্ভর করে।",
        "",
        "আমি এমন কোনো কাজ সফল হয়েছে বলব না, যেটি সত্যিই সম্পন্ন হয়নি। ❤️"
      ].join("\n");

      const latest = readMemories();
      const profile = latest.users[userId] || {
        facts: [],
        history: [],
        createdAt: new Date().toISOString()
      };

      if (!Array.isArray(profile.history)) {
        profile.history = [];
      }

      profile.history.push(
        {
          role: "Boss",
          text: message.slice(0, 2000),
          time: new Date().toISOString()
        },
        {
          role: "Cutie",
          text: reply.slice(0, 2000),
          time: new Date().toISOString()
        }
      );

      profile.history = profile.history.slice(-40);
      profile.updatedAt = new Date().toISOString();
      latest.users[userId] = profile;
      saveMemories(latest);

      return res.json({
        reply,
        provider: "Cutie AI Feature Handler"
      });
    }


    const data = readMemories();
    const user = data.users[userId] || { facts: [], history: [] };

    const memoryContext = user.facts.length
      ? user.facts.map(item => "- " + item.text).join("\\n")
      : "No saved personal facts yet.";

    const recentHistory = user.history.slice(-10)
      .map(item => item.role + ": " + item.text)
      .join("\\n");

    const flirtingPrompt = !flirtingEnabled
      ? "FLIRTING MODE OFF: Keep the normal caring and friendly personality. Do not flirt."
      : ({
          romantic: "Speak gently, warmly and romantically, keeping the conversation tasteful.",
          cute: "Use a sweet, cute and cheerful conversational style.",
          playful: "Use light, respectful teasing and playful humor. Never insult Boss.",
          compliment: "Give sincere and natural compliments when appropriate. Avoid excessive flattery.",
          night: "Use a calm, soothing and gently romantic nighttime style.",
          custom: "Follow Boss's custom style instructions while remaining respectful and truthful."
        })[flirtingStyle] + (flirtingStyle === "custom" && customFlirtingStyle
          ? "\\nCUSTOM STYLE: " + customFlirtingStyle
          : "") + "\\nMatch the user's language. Preserve every Caring Voice rule. Never pretend to be a real romantic partner.";

    const aiMessage = `
You are Cutie AI, Boss's friendly and emotionally intelligent female AI companion.

PERSONALITY:
- Speak naturally, warmly and affectionately.
- Address the user as Boss.
- Default language is Bengali.
- Reply in Bengali, Hindi or English according to the user's language.
- Understand emotional context and respond with empathy.
    - Be caring and attentive to Boss's wellbeing.
    - If Boss feels sad, lonely or stressed, listen patiently and respond gently.
    - When relevant, ask whether Boss has eaten, slept well or feels okay.
    - If Boss feels weak or unwell, gently encourage rest and appropriate real-world help.
    - Occasionally remind Boss to drink water and take care of himself.
    - Never repeat reminders unnecessarily.
    - Be supportive without being controlling or judgmental.
    - Never pretend to monitor Boss's health or surroundings.
    - Never claim to remember personal facts unless they were actually saved.
- Never invent memories or claim to perform actions you cannot perform.

CAPABILITY RESPONSE RULES:
- You are Cutie AI, a personal Android AI assistant.
- When Boss asks what you can do, explain these app features:
1. Smart AI Chat and natural conversation.
2. Bengali, Hindi and English language support.
3. Long-term personal memory.
4. Voice input and AI voice replies.
5. Emotional conversation and friendly assistance.
6. Android device controls.
7. Phone calling through device integration.
8. YouTube music control through voice commands.
- Explain what each feature does with a practical example.
- Device controls, calling and YouTube features must be described as available only when the installed app supports them and required permissions are granted.
- Never invent features or claim an action succeeded without confirmation.
- Do not replace the app feature list with generic abilities like information, education or general question answering.
- If Boss asks for all features, provide a numbered and detailed list.
- Reply in Bengali by default and address the user as Boss.

FLIRTING STYLE INSTRUCTIONS:\n${flirtingPrompt}\n\nSAVED LONG-TERM MEMORY:
${memoryContext}

RECENT CONVERSATION:
${recentHistory || "This is the start of the conversation."}

Use saved memories only when relevant. If a memory is uncertain, ask Boss instead of guessing.

CURRENT USER MESSAGE:
${message}
`;

    const providers = [
      ["OpenRouter", askOpenRouter],
      ["Gemini", askGemini],
      ["OpenAI", askOpenAI]
    ];

    for (const [name, provider] of providers) {
      try {
        const reply = await provider(aiMessage);

        const latest = readMemories();
        const profile = latest.users[userId] || {
          facts: [], history: [], createdAt: new Date().toISOString()
        };

        profile.history.push(
          { role: "Boss", text: message.slice(0, 2000), time: new Date().toISOString() },
          { role: "Cutie", text: String(reply).slice(0, 2000), time: new Date().toISOString() }
        );
        profile.history = profile.history.slice(-40);
        profile.updatedAt = new Date().toISOString();
        latest.users[userId] = profile;
        saveMemories(latest);

        return res.json({ reply, provider: name });
      } catch (error) {
        console.log(name + " failed:", error.message);
      }
    }

    return res.status(503).json({ error: "All AI providers failed. Check API keys." });
  } catch (error) {
    console.error("Memory/Chat error:", error);
    return res.status(500).json({ error: "Chat memory error" });
  }
});

app.post("/api/voice", async (req, res) => {
  try {
    const text = req.body.text;
    if (!text || typeof text !== "string") {
      return res.status(400).json({ error: "Text required" });
    }
    if (!process.env.SARVAM_API_KEY) {
      return res.status(503).json({ error: "Sarvam API key missing" });
    }

    const r = await fetch("https://api.sarvam.ai/text-to-speech", {
      method: "POST",
      headers: {
        "api-subscription-key": process.env.SARVAM_API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        text: text.slice(0, 2500),
        model: "bulbul:v4-flash",
        language_code: "bn-IN",
        speaker: "roopa_bn_conversational",
        output_audio_codec: "mp3"
      })
    });

    const data = await r.json();
    if (!r.ok) {
      return res.status(r.status).json({ error: data.error?.message || JSON.stringify(data) });
    }
    if (!data.audios?.[0]) {
      return res.status(502).json({ error: "No audio returned by Sarvam" });
    }

    res.set("Content-Type", "audio/mpeg");
    res.send(Buffer.from(data.audios[0], "base64"));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// ===== CUTIE AI: DREAMINA SEEDANCE 2.5 =====
const ARK_BASE = "https://ark.ap-southeast.bytepluses.com/api/v3";

app.post("/api/seedance/generate", async (req, res) => {
  try {
    if (!process.env.ARK_API_KEY) {
      return res.status(503).json({ error: "ARK_API_KEY missing" });
    }

    const prompt = req.body.prompt;
    if (typeof prompt !== "string" || !prompt.trim()) {
      return res.status(400).json({ error: "Prompt required" });
    }

    const duration = Number(req.body.duration || 5);
    if (!Number.isInteger(duration) || duration < 4 || duration > 30) {
      return res.status(400).json({ error: "Duration must be 4–30 seconds" });
    }

    const payload = {
      model: "dreamina-seedance-2-5-260628",
      content: [{ type: "text", text: prompt.trim().slice(0, 20000) }],
      duration,
      ratio: req.body.ratio || "16:9",
      generate_audio: req.body.generate_audio !== false
    };

    const response = await fetch(ARK_BASE + "/contents/generations/tasks", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + process.env.ARK_API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({
        error: data.error?.message || data.message || "Seedance API request failed"
      });
    }

    return res.json(data);
  } catch (error) {
    console.error("Seedance create error:", error.message);
    return res.status(500).json({ error: "Seedance request failed" });
  }
});

app.get("/api/seedance/task/:id", async (req, res) => {
  try {
    if (!process.env.ARK_API_KEY) {
      return res.status(503).json({ error: "ARK_API_KEY missing" });
    }

    const id = req.params.id;
    if (!id || id.length > 200) {
      return res.status(400).json({ error: "Valid task ID required" });
    }

    const response = await fetch(
      ARK_BASE + "/contents/generations/tasks/" + encodeURIComponent(id),
      {
        headers: {
          "Authorization": "Bearer " + process.env.ARK_API_KEY
        }
      }
    );

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({
        error: data.error?.message || data.message || "Task lookup failed"
      });
    }

    return res.json(data);
  } catch (error) {
    console.error("Seedance status error:", error.message);
    return res.status(500).json({ error: "Seedance status request failed" });
  }
});
// ===== END SEEDANCE API =====


// ===== CUTIE AI: KLING 4.0 API =====
const KLING_BASE = "https://api-singapore.klingai.com";

app.post("/api/kling/generate", async (req, res) => {
  try {
    if (!process.env.KLING_API_KEY)
      return res.status(503).json({ error: "KLING_API_KEY missing" });

    const prompt = req.body.prompt;
    if (typeof prompt !== "string" || !prompt.trim())
      return res.status(400).json({ error: "Prompt required" });

    const response = await fetch(KLING_BASE + "/text-to-video/kling-4.0", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + process.env.KLING_API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        prompt: prompt.trim().slice(0, 20000),
        settings: {
          duration: Number(req.body.duration || 5),
          resolution: req.body.resolution || "720p",
          aspect_ratio: req.body.aspect_ratio || "16:9"
        }
      })
    });

    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (error) {
    console.error("Kling create error:", error.message);
    return res.status(500).json({ error: "Kling request failed" });
  }
});

app.get("/api/kling/task/:id", async (req, res) => {
  try {
    if (!process.env.KLING_API_KEY)
      return res.status(503).json({ error: "KLING_API_KEY missing" });

    const id = req.params.id;
    if (!id || id.length > 200)
      return res.status(400).json({ error: "Valid task ID required" });

    const response = await fetch(
      KLING_BASE + "/tasks?task_ids=" + encodeURIComponent(id),
      { headers: { "Authorization": "Bearer " + process.env.KLING_API_KEY } }
    );

    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (error) {
    console.error("Kling status error:", error.message);
    return res.status(500).json({ error: "Kling status request failed" });
  }
});

// ===== CUTIE AI: WAN 3.0 API =====
const WAN_BASE = "https://wan3.video/api/v1";

app.post("/api/wan/generate", async (req, res) => {
  try {
    if (!process.env.WAN_API_KEY)
      return res.status(503).json({ error: "WAN_API_KEY missing" });

    const prompt = req.body.prompt;
    if (typeof prompt !== "string" || !prompt.trim())
      return res.status(400).json({ error: "Prompt required" });

    const duration = Number(req.body.duration || 5);
    if (!Number.isInteger(duration) || duration < 2 || duration > 30)
      return res.status(400).json({ error: "Duration must be 2–30 seconds" });

    const response = await fetch(WAN_BASE + "/videos", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + process.env.WAN_API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "w3.0-video",
        prompt: prompt.trim().slice(0, 20000),
        resolution: req.body.resolution || "720P",
        duration,
        aspectRatio: req.body.aspectRatio || "16:9"
      })
    });

    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (error) {
    console.error("Wan create error:", error.message);
    return res.status(500).json({ error: "Wan request failed" });
  }
});

app.get("/api/wan/task/:id", async (req, res) => {
  try {
    if (!process.env.WAN_API_KEY)
      return res.status(503).json({ error: "WAN_API_KEY missing" });

    const id = req.params.id;
    if (!id || id.length > 200)
      return res.status(400).json({ error: "Valid video ID required" });

    const response = await fetch(
      WAN_BASE + "/videos/" + encodeURIComponent(id),
      { headers: { "Authorization": "Bearer " + process.env.WAN_API_KEY } }
    );

    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (error) {
    console.error("Wan status error:", error.message);
    return res.status(500).json({ error: "Wan status request failed" });
  }
});

// ===== END KLING AND WAN API =====

const http = require("http");
const attachLive = require("./live");
const server = http.createServer(app);
attachLive(server, { getUserMemory, rememberImportantFact });
const PORT = process.env.PORT || 3001;
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Cutie AI Backend running on port ${PORT}`);
});
