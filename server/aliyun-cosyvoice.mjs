const DEFAULT_BASE_URL = "https://dashscope.aliyuncs.com/api/v1";

export const COSYVOICE_MODEL = "cosyvoice-v3.5-flash";

export class ProviderError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = "ProviderError";
    this.status = options.status ?? 502;
    this.code = options.code ?? "PROVIDER_ERROR";
    this.requestId = options.requestId;
  }
}

function getApiKey() {
  const apiKey = process.env.DASHSCOPE_API_KEY?.trim();
  if (!apiKey) {
    throw new ProviderError("未配置 DASHSCOPE_API_KEY", {
      status: 503,
      code: "PROVIDER_NOT_CONFIGURED",
    });
  }
  return apiKey;
}

function getBaseUrl() {
  return (process.env.DASHSCOPE_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, "");
}

async function callDashScope(path, body, timeoutMs = 180_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${getBaseUrl()}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${getApiKey()}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.code) {
      throw new ProviderError(payload.message || `百炼请求失败 (${response.status})`, {
        status: response.status >= 400 && response.status < 500 ? response.status : 502,
        code: payload.code || "DASHSCOPE_HTTP_ERROR",
        requestId: payload.request_id,
      });
    }
    return payload;
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (error.name === "AbortError") {
      throw new ProviderError("百炼请求超时", { status: 504, code: "DASHSCOPE_TIMEOUT" });
    }
    throw new ProviderError(`无法连接百炼：${error.message}`, {
      status: 502,
      code: "DASHSCOPE_NETWORK_ERROR",
    });
  } finally {
    clearTimeout(timer);
  }
}

export function normalizePrefix(value) {
  const prefix = String(value || "voice").replace(/[^a-zA-Z0-9]/g, "").slice(0, 10);
  return prefix || "voice";
}

export function validatePublicAudioUrl(value) {
  let url;
  try {
    url = new URL(String(value || ""));
  } catch {
    throw new ProviderError("样音 URL 无效", { status: 400, code: "INVALID_AUDIO_URL" });
  }

  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new ProviderError("样音必须使用无需鉴权的 HTTP 或 HTTPS 公网地址", {
      status: 400,
      code: "INVALID_AUDIO_URL",
    });
  }

  const hostname = url.hostname.toLowerCase();
  const isPrivateIpv4 = /^(10\.|127\.|169\.254\.|192\.168\.)/.test(hostname)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(hostname);
  if (hostname === "localhost" || hostname === "::1" || hostname === "[::1]" || hostname === "0.0.0.0" || hostname.endsWith(".local") || isPrivateIpv4) {
    throw new ProviderError("样音 URL 必须能被百炼从公网直接访问", {
      status: 400,
      code: "AUDIO_URL_NOT_PUBLIC",
    });
  }

  if (url.href.length > 2048) {
    throw new ProviderError("样音 URL 过长", { status: 400, code: "AUDIO_URL_TOO_LONG" });
  }
  return url.href;
}

export async function listVoices({ model = COSYVOICE_MODEL, prefix } = {}) {
  const input = { action: "list_voice", page_size: 100, page_index: 0 };
  if (prefix) input.prefix = normalizePrefix(prefix);

  const payload = await callDashScope("/services/audio/tts/customization", {
    model: "voice-enrollment",
    input,
  }, 60_000);

  const voices = (payload.output?.voice_list || [])
    .filter((voice) => !model || voice.voice_id?.startsWith(`${model}-`))
    .map((voice) => ({
      voiceId: voice.voice_id,
      status: voice.status,
      createdAt: voice.gmt_create,
      modifiedAt: voice.gmt_modified,
      prompt: voice.voice_prompt,
      previewText: voice.preview_text,
    }));

  return { requestId: payload.request_id, voices };
}

export async function createDesignedVoice({ prompt, previewText, prefix = "narrator", model = COSYVOICE_MODEL }) {
  if (!prompt?.trim()) throw new ProviderError("音色描述不能为空", { status: 400, code: "INVALID_PROMPT" });
  if (!previewText?.trim()) throw new ProviderError("试听文本不能为空", { status: 400, code: "INVALID_PREVIEW_TEXT" });
  if (prompt.length > 500) throw new ProviderError("音色描述不能超过 500 字符", { status: 400, code: "PROMPT_TOO_LONG" });
  if (previewText.length > 200) throw new ProviderError("试听文本不能超过 200 字符", { status: 400, code: "PREVIEW_TOO_LONG" });

  const payload = await callDashScope("/services/audio/tts/customization", {
    model: "voice-enrollment",
    input: {
      action: "create_voice",
      target_model: model,
      voice_prompt: prompt.trim(),
      preview_text: previewText.trim(),
      prefix: normalizePrefix(prefix),
      language_hints: ["zh"],
    },
    parameters: { sample_rate: 24_000, response_format: "wav" },
  });

  return {
    requestId: payload.request_id,
    voiceId: payload.output?.voice_id,
    model: payload.output?.target_model || model,
    preview: payload.output?.preview_audio,
  };
}

export async function createClonedVoice({
  audioUrl,
  prefix = "voice",
  language = "zh",
  maxPromptAudioLength = 20,
  enablePreprocess = true,
  model = COSYVOICE_MODEL,
}) {
  if (model !== COSYVOICE_MODEL) {
    throw new ProviderError("当前项目只允许创建 cosyvoice-v3.5-flash 音色", {
      status: 400,
      code: "UNSUPPORTED_MODEL",
    });
  }
  const normalizedUrl = validatePublicAudioUrl(audioUrl);
  const duration = Math.min(30, Math.max(3, Number(maxPromptAudioLength) || 20));
  const supportedLanguages = new Set(["zh", "en", "fr", "de", "ja", "ko", "ru", "pt", "th", "id", "vi"]);
  const languageHint = supportedLanguages.has(language) ? language : "zh";

  const payload = await callDashScope("/services/audio/tts/customization", {
    model: "voice-enrollment",
    input: {
      action: "create_voice",
      target_model: model,
      prefix: normalizePrefix(prefix),
      url: normalizedUrl,
      language_hints: [languageHint],
      max_prompt_audio_length: duration,
      enable_preprocess: Boolean(enablePreprocess),
    },
  });

  const voiceId = payload.output?.voice_id;
  if (!voiceId) {
    throw new ProviderError("百炼未返回复刻音色 ID", {
      status: 502,
      code: "MISSING_VOICE_ID",
      requestId: payload.request_id,
    });
  }

  return { requestId: payload.request_id, voiceId, model, audioUrl: normalizedUrl };
}

export async function synthesizeSpeech({
  text,
  voiceId,
  instruction = "",
  rate = 1,
  pitch = 1,
  seed = 42,
  model = COSYVOICE_MODEL,
}) {
  if (!text?.trim()) throw new ProviderError("合成文本不能为空", { status: 400, code: "INVALID_TEXT" });
  if (!voiceId?.trim()) throw new ProviderError("必须选择音色", { status: 400, code: "INVALID_VOICE" });
  if (!voiceId.startsWith(`${model}-`)) {
    throw new ProviderError("音色与合成模型不匹配", { status: 400, code: "VOICE_MODEL_MISMATCH" });
  }
  if (instruction.length > 100) {
    throw new ProviderError("表达指令不能超过 100 字符", { status: 400, code: "INSTRUCTION_TOO_LONG" });
  }

  const input = {
    text: text.trim(),
    voice: voiceId,
    format: "wav",
    sample_rate: 24_000,
    rate: Math.min(2, Math.max(0.5, Number(rate) || 1)),
    pitch: Math.min(2, Math.max(0.5, Number(pitch) || 1)),
    seed: Math.min(65_535, Math.max(0, Number(seed) || 0)),
  };
  if (instruction.trim()) input.instruction = instruction.trim();

  const payload = await callDashScope("/services/audio/tts/SpeechSynthesizer", { model, input });
  const audio = payload.output?.audio;
  if (!audio?.url) {
    throw new ProviderError("百炼未返回音频地址", {
      status: 502,
      code: "MISSING_AUDIO_URL",
      requestId: payload.request_id,
    });
  }

  return {
    requestId: payload.request_id,
    characters: payload.usage?.characters || 0,
    audioUrl: audio.url,
    audioId: audio.id,
    expiresAt: audio.expires_at,
  };
}

export async function downloadAudio(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new ProviderError(`音频下载失败 (${response.status})`, {
      status: 502,
      code: "AUDIO_DOWNLOAD_FAILED",
    });
  }
  return Buffer.from(await response.arrayBuffer());
}

export function providerStatus() {
  return {
    provider: "aliyun-bailian",
    model: COSYVOICE_MODEL,
    configured: Boolean(process.env.DASHSCOPE_API_KEY?.trim()),
    endpoint: getBaseUrl().includes("dashscope.aliyuncs.com") ? "beijing-legacy" : "workspace",
  };
}
