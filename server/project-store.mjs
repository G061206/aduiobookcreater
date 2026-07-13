import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { COSYVOICE_MODEL, ProviderError } from "./aliyun-cosyvoice.mjs";

const defaultCharacters = [
  { id: "narrator", name: "旁白", color: "#7c3aed", voiceLabel: "未绑定", voiceId: null },
  { id: "shenyan", name: "沈砚", color: "#2563eb", voiceLabel: "未绑定", voiceId: null },
  { id: "linwan", name: "林晚", color: "#f97316", voiceLabel: "未绑定", voiceId: null },
];

function initialState() {
  const now = new Date().toISOString();
  return {
    version: 1,
    project: { id: "rainy-night", title: "雨夜来客", provider: "aliyun-bailian", model: COSYVOICE_MODEL },
    characters: defaultCharacters.map((item) => ({ ...item, samples: [], createdAt: now, updatedAt: now })),
  };
}

function safeId(value) {
  const id = String(value || "").trim();
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
    throw new ProviderError("角色 ID 无效", { status: 400, code: "INVALID_CHARACTER_ID" });
  }
  return id;
}

export function createProjectStore(filePath = resolve(import.meta.dirname, "../data/project.json")) {
  let writeQueue = Promise.resolve();

  async function read() {
    try {
      return JSON.parse(await readFile(filePath, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      const state = initialState();
      await persist(state);
      return state;
    }
  }

  async function persist(state) {
    await mkdir(dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
    await rename(temporaryPath, filePath);
  }

  function update(mutator) {
    const operation = writeQueue.then(async () => {
      const state = await read();
      const result = await mutator(state);
      await persist(state);
      return result;
    });
    writeQueue = operation.catch(() => {});
    return operation;
  }

  return {
    read,
    addCharacter({ name, color = "#64748b" }) {
      const trimmedName = String(name || "").trim();
      if (!trimmedName || trimmedName.length > 40) {
        throw new ProviderError("角色名称需为 1–40 个字符", { status: 400, code: "INVALID_CHARACTER_NAME" });
      }
      return update((state) => {
        const now = new Date().toISOString();
        const character = {
          id: `char_${randomUUID().replaceAll("-", "").slice(0, 12)}`,
          name: trimmedName,
          color: /^#[0-9a-f]{6}$/i.test(color) ? color : "#64748b",
          voiceLabel: "未绑定",
          voiceId: null,
          samples: [],
          createdAt: now,
          updatedAt: now,
        };
        state.characters.push(character);
        return character;
      });
    },
    updateCharacter(id, patch) {
      const characterId = safeId(id);
      return update((state) => {
        const character = state.characters.find((item) => item.id === characterId);
        if (!character) throw new ProviderError("角色不存在", { status: 404, code: "CHARACTER_NOT_FOUND" });
        if (patch.name !== undefined) {
          const name = String(patch.name || "").trim();
          if (!name || name.length > 40) throw new ProviderError("角色名称需为 1–40 个字符", { status: 400, code: "INVALID_CHARACTER_NAME" });
          character.name = name;
        }
        if (patch.color && /^#[0-9a-f]{6}$/i.test(patch.color)) character.color = patch.color;
        character.updatedAt = new Date().toISOString();
        return character;
      });
    },
    bindVoice(id, { voiceId, voiceLabel, sampleUrl, requestId }) {
      const characterId = safeId(id);
      if (!String(voiceId || "").startsWith(`${COSYVOICE_MODEL}-`)) {
        throw new ProviderError("只能绑定与 cosyvoice-v3.5-flash 匹配的音色", {
          status: 400,
          code: "VOICE_MODEL_MISMATCH",
        });
      }
      return update((state) => {
        const character = state.characters.find((item) => item.id === characterId);
        if (!character) throw new ProviderError("角色不存在", { status: 404, code: "CHARACTER_NOT_FOUND" });
        character.voiceId = voiceId;
        character.voiceLabel = String(voiceLabel || "复刻音色").trim().slice(0, 40) || "复刻音色";
        character.voiceStatus = "ready";
        character.lastRequestId = requestId || null;
        if (sampleUrl && !character.samples.includes(sampleUrl)) character.samples.push(sampleUrl);
        character.updatedAt = new Date().toISOString();
        return character;
      });
    },
    removeCharacter(id) {
      const characterId = safeId(id);
      if (characterId === "narrator") {
        throw new ProviderError("旁白角色不能删除", { status: 400, code: "NARRATOR_REQUIRED" });
      }
      return update((state) => {
        const index = state.characters.findIndex((item) => item.id === characterId);
        if (index < 0) throw new ProviderError("角色不存在", { status: 404, code: "CHARACTER_NOT_FOUND" });
        return state.characters.splice(index, 1)[0];
      });
    },
  };
}
