import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import {
  COSYVOICE_MODEL,
  ProviderError,
  createClonedVoice,
  createDesignedVoice,
  downloadAudio,
  listVoices,
  providerStatus,
  synthesizeSpeech,
} from "./aliyun-cosyvoice.mjs";
import { createProjectStore } from "./project-store.mjs";

const host = process.env.API_HOST || "127.0.0.1";
const port = Number(process.env.API_PORT || 8787);
const projectRoot = resolve(import.meta.dirname, "..");
const generatedDir = join(projectRoot, "generated");
const testOutputDir = join(projectRoot, "test-output");
const distDir = join(projectRoot, "dist");
await mkdir(generatedDir, { recursive: true });
const projectStore = createProjectStore();

const mimeTypes = {
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".json": "application/json; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 1_000_000) throw new ProviderError("请求体过大", { status: 413, code: "BODY_TOO_LARGE" });
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ProviderError("JSON 请求体无效", { status: 400, code: "INVALID_JSON" });
  }
}

async function serveFile(response, root, requestedPath) {
  const relativePath = decodeURIComponent(requestedPath).replace(/^\/+/, "");
  const filePath = resolve(root, relativePath);
  if (filePath !== root && !filePath.startsWith(`${root}${sep}`)) {
    sendJson(response, 403, { error: { code: "FORBIDDEN", message: "禁止访问" } });
    return;
  }
  try {
    const data = await readFile(filePath);
    response.writeHead(200, {
      "Content-Type": mimeTypes[extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-store",
      "Content-Length": data.length,
    });
    response.end(data);
  } catch {
    sendJson(response, 404, { error: { code: "NOT_FOUND", message: "文件不存在" } });
  }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || `${host}:${port}`}`);

  try {
    if (request.method === "GET" && url.pathname === "/api/health") {
      sendJson(response, 200, { ok: true, ...providerStatus() });
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/project") {
      sendJson(response, 200, await projectStore.read());
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/characters") {
      sendJson(response, 201, await projectStore.addCharacter(await readJson(request)));
      return;
    }

    const characterMatch = url.pathname.match(/^\/api\/characters\/([a-zA-Z0-9_-]+)(?:\/(bind|clone))?$/);
    if (characterMatch) {
      const [, characterId, action] = characterMatch;
      if (request.method === "PATCH" && !action) {
        sendJson(response, 200, await projectStore.updateCharacter(characterId, await readJson(request)));
        return;
      }
      if (request.method === "DELETE" && !action) {
        sendJson(response, 200, await projectStore.removeCharacter(characterId));
        return;
      }
      if (request.method === "POST" && action === "bind") {
        sendJson(response, 200, await projectStore.bindVoice(characterId, await readJson(request)));
        return;
      }
      if (request.method === "POST" && action === "clone") {
        const state = await projectStore.read();
        const character = state.characters.find((item) => item.id === characterId);
        if (!character) throw new ProviderError("角色不存在", { status: 404, code: "CHARACTER_NOT_FOUND" });
        const input = await readJson(request);
        const cloned = await createClonedVoice(input);
        const bound = await projectStore.bindVoice(characterId, {
          voiceId: cloned.voiceId,
          voiceLabel: input.voiceLabel || `${character.name}复刻音色`,
          sampleUrl: cloned.audioUrl,
          requestId: cloned.requestId,
        });
        sendJson(response, 201, { requestId: cloned.requestId, voiceId: cloned.voiceId, character: bound });
        return;
      }
    }

    if (request.method === "GET" && url.pathname === "/api/voices") {
      const result = await listVoices({ model: url.searchParams.get("model") || COSYVOICE_MODEL });
      sendJson(response, 200, result);
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/voices/design") {
      const result = await createDesignedVoice(await readJson(request));
      sendJson(response, 201, result);
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/synthesize") {
      const synthesis = await synthesizeSpeech(await readJson(request));
      const audio = await downloadAudio(synthesis.audioUrl);
      const filename = `${Date.now()}-${randomUUID().slice(0, 8)}.wav`;
      await writeFile(join(generatedDir, filename), audio);
      sendJson(response, 201, {
        requestId: synthesis.requestId,
        characters: synthesis.characters,
        audioId: synthesis.audioId,
        expiresAt: synthesis.expiresAt,
        audioPath: `/generated/${filename}`,
        bytes: audio.length,
      });
      return;
    }

    if (request.method === "GET" && url.pathname.startsWith("/generated/")) {
      await serveFile(response, generatedDir, url.pathname.slice("/generated/".length));
      return;
    }

    if (request.method === "GET" && url.pathname.startsWith("/test-output/")) {
      await serveFile(response, testOutputDir, url.pathname.slice("/test-output/".length));
      return;
    }

    if (request.method === "GET" && !url.pathname.startsWith("/api/")) {
      const requestedFile = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      await serveFile(response, distDir, requestedFile.includes(".") ? requestedFile : "index.html");
      return;
    }

    sendJson(response, 404, { error: { code: "NOT_FOUND", message: "接口不存在" } });
  } catch (error) {
    const providerError = error instanceof ProviderError
      ? error
      : new ProviderError("本地服务发生未知错误", { status: 500, code: "INTERNAL_ERROR" });
    console.error(`[${providerError.code}] ${providerError.message}`);
    sendJson(response, providerError.status, {
      error: {
        code: providerError.code,
        message: providerError.message,
        requestId: providerError.requestId,
      },
    });
  }
});

server.listen(port, host, () => {
  const status = providerStatus();
  console.log(`Audiobook local API: http://${host}:${port}`);
  console.log(`Aliyun CosyVoice: ${status.configured ? "configured" : "missing DASHSCOPE_API_KEY"}`);
});
