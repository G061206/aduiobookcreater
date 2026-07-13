import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createProjectStore } from "./project-store.mjs";

test("project store persists characters and model-bound voice mappings", async () => {
  const directory = await mkdtemp(join(tmpdir(), "audiobook-store-"));
  const filePath = join(directory, "project.json");
  try {
    const store = createProjectStore(filePath);
    const initial = await store.read();
    assert.equal(initial.characters.length, 3);

    const added = await store.addCharacter({ name: "周槐", color: "#123456" });
    const bound = await store.bindVoice(added.id, {
      voiceId: "cosyvoice-v3.5-flash-zhouhuai-test",
      voiceLabel: "周槐复刻音色",
      sampleUrl: "https://cdn.example.com/zhouhuai.wav",
      requestId: "request-test",
    });
    assert.equal(bound.voiceStatus, "ready");

    const reloaded = JSON.parse(await readFile(filePath, "utf8"));
    const persisted = reloaded.characters.find((item) => item.id === added.id);
    assert.equal(persisted.voiceId, "cosyvoice-v3.5-flash-zhouhuai-test");
    assert.deepEqual(persisted.samples, ["https://cdn.example.com/zhouhuai.wav"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
