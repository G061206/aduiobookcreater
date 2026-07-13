import { useEffect, useMemo, useState } from "react";
import {
  ArrowSquareOut,
  CaretDown,
  CaretUp,
  Check,
  CheckCircle,
  CloudCheck,
  ClockCounterClockwise,
  FileText,
  FloppyDisk,
  Funnel,
  Gear,
  Info,
  List,
  LinkSimple,
  LockSimple,
  NotePencil,
  Pause,
  Play,
  Plus,
  Rows,
  SpeakerHigh,
  SpinnerGap,
  Trash,
  Warning,
  Waveform,
  X,
} from "@phosphor-icons/react";

const chapters = [
  { name: "第一章", count: "38/42", active: true },
  { name: "第二章", count: "0/48" },
  { name: "第三章", count: "0/51" },
  { name: "第四章", count: "0/47" },
  { name: "第五章", count: "0/46" },
];

const initialCharacters = {
  narrator: { name: "旁白", color: "#7c3aed", voice: "温和男声", ready: true },
  shenyan: { name: "沈砚", color: "#2563eb", voice: "低沉磁性男声", ready: true },
  linwan: { name: "林晚", color: "#f97316", voice: "温柔女声", ready: true },
};

const initialSegments = [
  { id: 34, text: "雨点敲打着窗棂，像是一串敲不完的问号。", speaker: "narrator", confidence: 99, status: "confirmed" },
  { id: 35, text: "沈砚把伞甩了甩，水珠在地板上溅开。", speaker: "shenyan", confidence: 98, status: "confirmed" },
  { id: 36, text: "他抬眼看向林晚，眉峰微挑。", speaker: "shenyan", confidence: 96, status: "confirmed" },
  { id: 37, text: "林晚没有说话，只是把手里的信封往前了推。", speaker: "linwan", confidence: 92, status: "confirmed" },
  { id: 38, text: "信封边角已经被雨水浸湿，字迹有些模糊。", speaker: "narrator", confidence: 78, status: "review" },
  { id: 39, text: "这是你要找的东西？", speaker: "shenyan", confidence: 95, status: "confirmed" },
  { id: 40, text: "林晚点了点头，声音很轻。", speaker: "linwan", confidence: 93, status: "confirmed" },
  { id: 41, text: "外面的雨忽然大了起来。", speaker: "narrator", confidence: 97, status: "missing" },
  { id: 42, text: "沈砚站起身，走向窗边。", speaker: "shenyan", confidence: 91, status: "review" },
];

const steps = ["导入文本", "识别角色", "绑定音色", "人工复核", "生成音频", "导出"];

function Status({ status }) {
  if (status === "confirmed") return <span className="status status-ok"><CheckCircle weight="fill" />已确认</span>;
  if (status === "missing") return <span className="status status-warn"><Warning weight="fill" />缺少音色</span>;
  return <span className="status status-warn"><Warning weight="fill" />待复核</span>;
}

function CharacterSelect({ value, characters, onChange, compact = false }) {
  return (
    <label className={`select-control ${compact ? "compact" : ""}`}>
      <span className="speaker-dot" style={{ background: characters[value].color }} />
      <select value={value} onChange={(event) => onChange?.(event.target.value)} aria-label="分配角色">
        {Object.entries(characters).map(([key, character]) => (
          <option key={key} value={key}>{character.name}</option>
        ))}
      </select>
      <CaretDown />
    </label>
  );
}

export function App() {
  const [segments, setSegments] = useState(initialSegments);
  const [selectedId, setSelectedId] = useState(38);
  const [filter, setFilter] = useState("all");
  const [draft, setDraft] = useState({ speaker: "narrator", threshold: "75", voice: "温和男声", note: "" });
  const [notice, setNotice] = useState("");
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [provider, setProvider] = useState({ loading: true, configured: false, model: "cosyvoice-v3.5-flash" });
  const [remoteVoices, setRemoteVoices] = useState([]);
  const [providerError, setProviderError] = useState("");
  const [testingVoice, setTestingVoice] = useState(false);
  const [testAudio, setTestAudio] = useState("");
  const [characters, setCharacters] = useState(initialCharacters);
  const [projectLoaded, setProjectLoaded] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);
  const [managerCharacterId, setManagerCharacterId] = useState("narrator");
  const [cloneBusy, setCloneBusy] = useState(false);
  const [newCharacterName, setNewCharacterName] = useState("");
  const [cloneDraft, setCloneDraft] = useState({
    audioUrl: "",
    prefix: "narrator",
    language: "zh",
    voiceLabel: "旁白复刻音色",
    existingVoiceId: "",
  });

  const loadProject = async () => {
    const response = await fetch("/api/project");
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error?.message || "读取本地项目失败");
    const mapped = Object.fromEntries(payload.characters.map((character) => [character.id, {
      ...character,
      voice: character.voiceLabel || "未绑定",
      ready: Boolean(character.voiceId),
    }]));
    setCharacters(mapped);
    setProjectLoaded(true);
    return mapped;
  };

  useEffect(() => {
    let cancelled = false;
    async function loadProvider() {
      try {
        await loadProject();
        const healthResponse = await fetch("/api/health");
        if (!healthResponse.ok) throw new Error("本地语音服务未启动");
        const health = await healthResponse.json();
        if (cancelled) return;
        setProvider({ loading: false, ...health });
        if (!health.configured) return;

        const voiceResponse = await fetch(`/api/voices?model=${encodeURIComponent(health.model)}`);
        const voicePayload = await voiceResponse.json();
        if (!voiceResponse.ok) throw new Error(voicePayload.error?.message || "读取音色失败");
        if (!cancelled) setRemoteVoices(voicePayload.voices || []);
      } catch (error) {
        if (!cancelled) {
          setProvider((current) => ({ ...current, loading: false, configured: false }));
          setProviderError(error.message);
          setProjectLoaded(true);
        }
      }
    }
    loadProvider();
    return () => { cancelled = true; };
  }, []);

  const visibleSegments = useMemo(() => {
    if (filter === "review") return segments.filter((segment) => segment.status === "review");
    if (filter === "issue") return segments.filter((segment) => segment.status === "missing");
    return segments;
  }, [filter, segments]);

  const selected = segments.find((segment) => segment.id === selectedId);
  const missing = segments.filter((segment) => segment.status === "missing" || !characters[segment.speaker]?.ready).length;

  const selectSegment = (segment) => {
    setSelectedId(segment.id);
    setDraft({
      speaker: segment.speaker,
      threshold: "75",
      voice: characters[segment.speaker]?.voice || "未绑定",
      note: "",
    });
  };

  const applyDraft = () => {
    setSegments((items) => items.map((item) => item.id === selectedId
      ? { ...item, speaker: draft.speaker, status: "confirmed", confidence: Math.max(item.confidence, 88) }
      : item));
    setNotice(`第 ${selectedId} 段已确认并保存`);
    window.setTimeout(() => setNotice(""), 2600);
  };

  const startGeneration = () => {
    if (generating) return;
    setGenerating(true);
    setProgress(8);
    const timer = window.setInterval(() => {
      setProgress((current) => {
        const next = Math.min(current + 17, 100);
        if (next === 100) {
          window.clearInterval(timer);
          window.setTimeout(() => {
            setGenerating(false);
            setNotice("38 个已确认片段已完成生成");
          }, 350);
        }
        return next;
      });
    }, 360);
  };

  const testRealVoice = async () => {
    const selectedVoiceId = selected ? characters[selected.speaker]?.voiceId : null;
    const voice = selectedVoiceId
      ? { voiceId: selectedVoiceId }
      : remoteVoices.find((item) => item.status === "OK") || remoteVoices[0];
    if (!voice) {
      setProviderError("没有可用的 Flash 音色，请先创建或复刻一个角色音色");
      return;
    }

    setTestingVoice(true);
    setProviderError("");
    setTestAudio("");
    try {
      const response = await fetch("/api/synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: selected?.text || "雨声敲打着窗棂，夜色渐渐笼罩了城市。",
          voiceId: voice.voiceId,
          instruction: "沉稳克制地讲述，语速稍慢，保持悬疑感。",
          seed: 42,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message || "试听生成失败");
      setTestAudio(payload.audioPath);
      setNotice(`真实试听已生成，计费 ${payload.characters} 字符`);
    } catch (error) {
      setProviderError(error.message);
    } finally {
      setTestingVoice(false);
    }
  };

  const openManager = (characterId = Object.keys(characters)[0]) => {
    const character = characters[characterId];
    setManagerCharacterId(characterId);
    setCloneDraft({
      audioUrl: character?.samples?.at(-1) || "",
      prefix: characterId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || "voice",
      language: "zh",
      voiceLabel: character?.voiceLabel && character.voiceLabel !== "未绑定" ? character.voiceLabel : `${character?.name || "角色"}复刻音色`,
      existingVoiceId: character?.voiceId || "",
    });
    setManagerOpen(true);
    setProviderError("");
  };

  const selectManagerCharacter = (characterId) => {
    const character = characters[characterId];
    setManagerCharacterId(characterId);
    setCloneDraft((current) => ({
      ...current,
      audioUrl: character?.samples?.at(-1) || "",
      prefix: characterId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || "voice",
      voiceLabel: character?.voiceLabel && character.voiceLabel !== "未绑定" ? character.voiceLabel : `${character?.name || "角色"}复刻音色`,
      existingVoiceId: character?.voiceId || "",
    }));
  };

  const bindExistingVoice = async () => {
    if (!cloneDraft.existingVoiceId) return;
    setCloneBusy(true);
    setProviderError("");
    try {
      const response = await fetch(`/api/characters/${managerCharacterId}/bind`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voiceId: cloneDraft.existingVoiceId, voiceLabel: cloneDraft.voiceLabel }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message || "绑定音色失败");
      await loadProject();
      setNotice(`${payload.name} 已绑定音色`);
    } catch (error) {
      setProviderError(error.message);
    } finally {
      setCloneBusy(false);
    }
  };

  const cloneCharacterVoice = async () => {
    setCloneBusy(true);
    setProviderError("");
    try {
      const response = await fetch(`/api/characters/${managerCharacterId}/clone`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audioUrl: cloneDraft.audioUrl,
          prefix: cloneDraft.prefix,
          language: cloneDraft.language,
          voiceLabel: cloneDraft.voiceLabel,
          maxPromptAudioLength: 20,
          enablePreprocess: true,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message || "声音复刻失败");
      await Promise.all([loadProject(), fetch(`/api/voices?model=${encodeURIComponent(provider.model)}`)
        .then((result) => result.json()).then((result) => setRemoteVoices(result.voices || []))]);
      setCloneDraft((current) => ({ ...current, existingVoiceId: payload.voiceId }));
      setNotice(`${payload.character.name} 的复刻音色已创建并绑定`);
    } catch (error) {
      setProviderError(error.message);
    } finally {
      setCloneBusy(false);
    }
  };

  const addCharacter = async () => {
    if (!newCharacterName.trim()) return;
    setCloneBusy(true);
    try {
      const response = await fetch("/api/characters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newCharacterName.trim() }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message || "新增角色失败");
      await loadProject();
      setNewCharacterName("");
      selectManagerCharacter(payload.id);
    } catch (error) {
      setProviderError(error.message);
    } finally {
      setCloneBusy(false);
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <span className="brand-icon"><Waveform weight="bold" /></span>
          <strong>雨夜来客</strong>
          <CaretDown />
          <span className="local-state"><CheckCircle weight="fill" /> 本地项目 · 已保存 10:42</span>
          <span className={`provider-state ${provider.configured ? "connected" : ""}`}>
            {provider.loading ? <SpinnerGap className="spin" /> : <CloudCheck />}
            {provider.loading ? "检测百炼" : provider.configured ? "百炼已连接" : "本地演示"}
          </span>
        </div>
        <nav className="top-actions" aria-label="项目操作">
          <button><FloppyDisk />保存</button>
          <button><ClockCounterClockwise />版本历史</button>
          <button><Gear />项目设置</button>
          <button className="icon-button" aria-label="更多菜单"><List /></button>
        </nav>
      </header>

      <div className="workspace">
        <aside className="sidebar">
          <div className="project-label"><span>项目</span><strong>雨夜来客</strong></div>
          <div className="sidebar-heading"><span>章节</span><button aria-label="添加章节"><Plus /></button></div>
          <nav className="chapters" aria-label="章节列表">
            {chapters.map((chapter) => (
              <button className={chapter.active ? "active" : ""} key={chapter.name}>
                <FileText /> <span>{chapter.name}</span><small>{chapter.count}</small>
              </button>
            ))}
            <button className="more-chapters"><span>···</span></button>
          </nav>
          <div className="sidebar-bottom">
            <button><Trash />回收站</button>
            <button><ArrowSquareOut />导入新章节</button>
          </div>
        </aside>

        <main className="main-area">
          <section className="steps" aria-label="制作流程">
            {steps.map((step, index) => (
              <div className={`step ${index < 3 ? "done" : ""} ${index === 3 ? "current" : ""}`} key={step}>
                <span className="step-number">{index < 3 ? <Check /> : index + 1}</span>
                <span>{step}</span>
                {index < steps.length - 1 && <i />}
              </div>
            ))}
          </section>

          <div className="content-grid">
            <section className="review-panel">
              <div className="review-header">
                <div>
                  <div className="title-line"><h1>第一章</h1><span>人工复核</span></div>
                  <div className="completion"><span>38 / 42 段已确认</span><div><i /></div></div>
                </div>
                <div className="filters" role="group" aria-label="片段筛选">
                  <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>全部 <b>42</b></button>
                  <button className={filter === "review" ? "active" : ""} onClick={() => setFilter("review")}><span className="orange-dot" />待复核 <b>4</b></button>
                  <button className={filter === "issue" ? "active" : ""} onClick={() => setFilter("issue")}>问题 <b>{missing}</b></button>
                  <button><Funnel />筛选</button>
                </div>
              </div>

              <div className="segment-table">
                <div className="table-head">
                  <span><input type="checkbox" aria-label="全选" /></span>
                  <span>段落</span><span>分配角色</span><span>置信度 <Info /></span><span>音色状态</span><span>操作</span>
                </div>
                <div className="table-body">
                  {visibleSegments.map((segment) => {
                    const isSelected = selectedId === segment.id;
                    const character = characters[segment.speaker] || initialCharacters.narrator;
                    const effectiveStatus = character.ready ? segment.status : "missing";
                    return (
                      <div className={`segment ${isSelected ? "selected" : ""}`} key={segment.id}>
                        <button className="segment-row" onClick={() => selectSegment(segment)}>
                          <span><input type="checkbox" checked={isSelected} onChange={() => selectSegment(segment)} onClick={(event) => event.stopPropagation()} aria-label={`选择第 ${segment.id} 段`} /></span>
                          <span className="segment-copy"><b>{segment.id}</b>{segment.text}</span>
                          <span className="speaker"><i style={{ background: character.color }} />{character.name}</span>
                          <span className={`confidence ${segment.confidence < 80 ? "low" : ""}`}>{segment.confidence}%</span>
                          <Status status={effectiveStatus} />
                          <span className="row-actions"><NotePencil />{isSelected ? <CaretUp /> : <Rows />}</span>
                        </button>

                        {isSelected && selected && (
                          <div className="segment-editor">
                            <div className="editor-grid">
                              <label><span>分配角色</span><CharacterSelect value={draft.speaker} characters={characters} onChange={(value) => setDraft((item) => ({ ...item, speaker: value, voice: characters[value].voice }))} /></label>
                              <label><span>置信度阈值</span><div className="field"><select value={draft.threshold} onChange={(event) => setDraft((item) => ({ ...item, threshold: event.target.value }))}><option>75</option><option>80</option><option>85</option></select><span>%</span><CaretDown /></div><small>当前置信度：<b>{selected.confidence}%</b></small></label>
                              <label><span>音色选择</span><div className="field wide"><select value={draft.voice} onChange={(event) => setDraft((item) => ({ ...item, voice: event.target.value }))}><option>{characters[draft.speaker]?.voice || "未绑定"}</option></select><CaretDown /></div></label>
                              <label><span>备注 <em>（可选）</em></span><input className="text-input" placeholder="请输入备注" value={draft.note} onChange={(event) => setDraft((item) => ({ ...item, note: event.target.value }))} /></label>
                            </div>
                            <div className="preview-block">
                              <span>识别结果预览 <em>（自动分段可能有误，请校对）</em></span>
                              <div>{selected.text}</div>
                              <div className="editor-actions"><button onClick={() => setSelectedId(null)}>取消</button><button className="primary-small" onClick={applyDraft}>应用</button></div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {visibleSegments.length === 0 && <div className="empty">当前筛选下没有片段</div>}
                </div>
              </div>

              <footer className="batchbar">
                <span>已选择 {selectedId ? 1 : 0} 段</span>
                <button>批量分配角色</button><button>批量绑定音色</button><button><Check />标记为已确认</button><button><Warning />标记为问题</button><button>更多<CaretDown /></button>
              </footer>
            </section>

            <aside className="summary-panel">
              <section>
                <div className="summary-title"><h2>角色与音色</h2><button onClick={() => openManager()}>管理角色</button></div>
                <div className="cast-list">
                  {Object.entries(characters).map(([key, character]) => (
                    <button className="cast-row" key={key} onClick={() => openManager(key)}>
                      <span><i style={{ background: character.color }} />{character.name}</span>
                      <small>{character.voice}</small>
                      <b className={character.ready ? "ready" : "missing"}>
                        {character.ready ? <CheckCircle weight="fill" /> : <Warning weight="fill" />}
                        {character.ready ? "已就绪" : "待绑定"}
                      </b>
                    </button>
                  ))}
                </div>
              </section>

              <section className="summary-card">
                <h3>预计用量与成本 <Info /></h3>
                <dl><div><dt>预计字数</dt><dd>15,842</dd></div><div><dt>预计时长</dt><dd>01:46:38</dd></div><div><dt>预计消耗</dt><dd>2,138 字</dd></div><div><dt>预计成本</dt><dd>¥4.28</dd></div></dl>
                <button className="text-link">计费规则说明</button>
              </section>

              <section className="summary-card unresolved">
                <h3>未解决项</h3>
                <dl><div><dt>待复核片段</dt><dd>{segments.filter((item) => item.status === "review").length}</dd></div><div><dt>缺少音色</dt><dd>{missing}</dd></div><div><dt>低置信度 (&lt;75%)</dt><dd>0</dd></div><div><dt>未分配角色</dt><dd>0</dd></div></dl>
                <button className="text-link">查看详情</button>
              </section>

              <button className="generate-button" onClick={startGeneration} disabled={generating}>
                {generating ? <Pause weight="fill" /> : <Play weight="fill" />}
                <span>{generating ? `正在生成 ${progress}%` : "开始生成已确认片段"}<small>{generating ? "正在合成本章音频" : "将生成 38 段 / 约 01:36:22"}</small></span>
              </button>
              {generating && <div className="generation-progress"><i style={{ width: `${progress}%` }} /></div>}

              <button className="locked-button" disabled><LockSimple />生成全部（含待复核）<small>请先处理未解决项</small></button>

              <button className="output-settings"><Gear /><span>输出设置<small>MP3 · 48kHz · 128kbps</small></span><CaretDown /></button>

              <section className="provider-card">
                <div className="provider-card-title">
                  <span><CloudCheck />百炼 API</span>
                  <b className={provider.configured ? "online" : "offline"}>{provider.configured ? "已连接" : "未连接"}</b>
                </div>
                <small>{provider.model} · {remoteVoices.length} 个可用音色</small>
                <button onClick={testRealVoice} disabled={!provider.configured || testingVoice}>
                  {testingVoice ? <SpinnerGap className="spin" /> : <SpeakerHigh />}
                  {testingVoice ? "正在合成" : "生成当前片段试听（计费）"}
                </button>
                {providerError && <p>{providerError}</p>}
                {testAudio && <audio controls src={testAudio} preload="metadata" />}
              </section>
            </aside>
          </div>
        </main>
      </div>
      {managerOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setManagerOpen(false)}>
          <section className="voice-manager" role="dialog" aria-modal="true" aria-labelledby="voice-manager-title">
            <header>
              <div><span>角色库</span><h2 id="voice-manager-title">管理角色与 CosyVoice 音色</h2></div>
              <button className="modal-close" onClick={() => setManagerOpen(false)} aria-label="关闭"><X /></button>
            </header>

            <div className="voice-manager-body">
              <aside>
                <div className="character-tabs">
                  {Object.entries(characters).map(([key, character]) => (
                    <button className={managerCharacterId === key ? "active" : ""} key={key} onClick={() => selectManagerCharacter(key)}>
                      <i style={{ background: character.color }} />
                      <span>{character.name}<small>{character.ready ? character.voice : "尚未绑定音色"}</small></span>
                      {character.ready ? <CheckCircle weight="fill" /> : <Warning weight="fill" />}
                    </button>
                  ))}
                </div>
                <div className="add-character">
                  <input value={newCharacterName} onChange={(event) => setNewCharacterName(event.target.value)} placeholder="新角色名称" maxLength={40} />
                  <button onClick={addCharacter} disabled={cloneBusy || !newCharacterName.trim()}><Plus />添加</button>
                </div>
              </aside>

              <main>
                <div className="manager-callout"><Info weight="fill" /><span>CosyVoice 复刻需要公网直链。样音建议 10–20 秒、WAV/MP3/M4A、无背景音乐与其他人声。</span></div>
                <label className="manager-field"><span>样音公网 URL</span><div><LinkSimple /><input value={cloneDraft.audioUrl} onChange={(event) => setCloneDraft((item) => ({ ...item, audioUrl: event.target.value }))} placeholder="https://.../角色样音.wav" /></div><small>本机路径和 localhost 无法被百炼读取；稍后可接 OSS 自动上传。</small></label>
                <div className="manager-grid">
                  <label className="manager-field"><span>音色名称</span><div><input value={cloneDraft.voiceLabel} onChange={(event) => setCloneDraft((item) => ({ ...item, voiceLabel: event.target.value }))} maxLength={40} /></div></label>
                  <label className="manager-field"><span>音色前缀</span><div><input value={cloneDraft.prefix} onChange={(event) => setCloneDraft((item) => ({ ...item, prefix: event.target.value }))} maxLength={10} /></div></label>
                  <label className="manager-field"><span>样音语言</span><div><select value={cloneDraft.language} onChange={(event) => setCloneDraft((item) => ({ ...item, language: event.target.value }))}><option value="zh">中文</option><option value="en">英语</option><option value="ja">日语</option><option value="ko">韩语</option></select><CaretDown /></div></label>
                </div>
                <button className="clone-button" onClick={cloneCharacterVoice} disabled={cloneBusy || !provider.configured || !cloneDraft.audioUrl.trim()}>
                  {cloneBusy ? <SpinnerGap className="spin" /> : <Waveform />}
                  {cloneBusy ? "正在创建并绑定" : "创建复刻音色并绑定角色"}
                </button>

                <div className="existing-divider"><span>或者绑定已有 Flash 音色</span></div>
                <div className="existing-bind">
                  <select value={cloneDraft.existingVoiceId} onChange={(event) => setCloneDraft((item) => ({ ...item, existingVoiceId: event.target.value }))}>
                    <option value="">选择已有音色</option>
                    {remoteVoices.map((voice) => <option key={voice.voiceId} value={voice.voiceId}>{voice.voiceId}</option>)}
                  </select>
                  <button onClick={bindExistingVoice} disabled={cloneBusy || !cloneDraft.existingVoiceId}>绑定</button>
                </div>
                {providerError && <p className="manager-error">{providerError}</p>}
                <footer><span>{projectLoaded ? "角色映射会自动保存到本地项目" : "正在读取本地项目"}</span><button onClick={() => setManagerOpen(false)}>完成</button></footer>
              </main>
            </div>
          </section>
        </div>
      )}
      {notice && <div className="toast"><CheckCircle weight="fill" />{notice}<button onClick={() => setNotice("")}><X /></button></div>}
    </div>
  );
}
