import test from "node:test";
import assert from "node:assert/strict";
import {
  ProviderError,
  createDesignedVoice,
  normalizePrefix,
  providerStatus,
  synthesizeSpeech,
  validatePublicAudioUrl,
} from "./aliyun-cosyvoice.mjs";

test("normalizePrefix keeps only ten ASCII letters and digits", () => {
  assert.equal(normalizePrefix("旁白_narrator-01"), "narrator01");
  assert.equal(normalizePrefix(""), "voice");
});

test("providerStatus never returns the API key", () => {
  const previous = process.env.DASHSCOPE_API_KEY;
  process.env.DASHSCOPE_API_KEY = "secret-for-test";
  const status = providerStatus();
  assert.equal(status.configured, true);
  assert.equal(JSON.stringify(status).includes("secret-for-test"), false);
  if (previous === undefined) delete process.env.DASHSCOPE_API_KEY;
  else process.env.DASHSCOPE_API_KEY = previous;
});

test("voice design validates input before any network request", async () => {
  await assert.rejects(
    createDesignedVoice({ prompt: "", previewText: "测试" }),
    (error) => error instanceof ProviderError && error.code === "INVALID_PROMPT",
  );
});

test("synthesis blocks a voice from the wrong model", async () => {
  await assert.rejects(
    synthesizeSpeech({ text: "测试", voiceId: "cosyvoice-v3.5-plus-demo" }),
    (error) => error instanceof ProviderError && error.code === "VOICE_MODEL_MISMATCH",
  );
});

test("voice cloning accepts public URLs and rejects local URLs", () => {
  assert.equal(
    validatePublicAudioUrl("https://cdn.example.com/sample.wav"),
    "https://cdn.example.com/sample.wav",
  );
  assert.throws(
    () => validatePublicAudioUrl("http://127.0.0.1/sample.wav"),
    (error) => error instanceof ProviderError && error.code === "AUDIO_URL_NOT_PUBLIC",
  );
  assert.throws(
    () => validatePublicAudioUrl("file:///C:/sample.wav"),
    (error) => error instanceof ProviderError && error.code === "INVALID_AUDIO_URL",
  );
});
