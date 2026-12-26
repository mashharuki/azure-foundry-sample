import { chatRequestSchema, errorSchema, healthSchema, invalidQuestion, maxMessages, replySchema } from "shared";
import { createRoot } from "react-dom/client";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ChatComposer, ChatMessage } from "@astryxdesign/core/Chat";
import { Button } from "@astryxdesign/core/Button";
import { Cloud, Code2, Layers3, Plus, ArrowUpRight, History, X, Trash2 } from "lucide-react";
import { chatPath, healthPath, type Message } from "@foundry/api-specs";
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "./style.css";

const Answer = lazy(() => import("./Answer"));
const api = import.meta.env.VITE_API_URL ?? "";
const ideas = [
  [Cloud, "Azure の構成を教えて"],
  [Code2, "React と Vite の役割は？"],
  [Layers3, "Terraform の使い方は？"],
] as const;

function Mark() {
  return <svg width="36" height="36" viewBox="0 0 80 80" aria-hidden="true">
    <path fill="#2275fb" d="M3 42 76 9 53 72 32 54Z"/>
    <path fill="#65c4ff" d="M3 42 76 9 32 54Z"/>
    <path fill="#113eb6" d="M32 54 76 9 39 59 31 70Z"/>
  </svg>;
}

function Landscape() {
  return <svg className="landscape" aria-hidden="true" viewBox="0 0 1440 480" preserveAspectRatio="none">
    <defs>
      <linearGradient id="ridge" x2="0" y2="1">
        <stop stopColor="#97bffc"/><stop offset="1" stopColor="#e1f2ff"/>
      </linearGradient>
    </defs>
    <path fill="url(#ridge)" d="M0 40 Q90 83 180 203 T410 282 T830 325 T1210 208 T1440 30V480H0"/>
    {Array.from({length: 45}, (_, i) => <path key={i} fill="none" stroke="#fff" strokeOpacity=".54" d={`M0 ${40+i*9} Q90 ${83+i*8} 180 ${203+i*5} T410 ${282+i*5} T830 ${325+i*4} T1210 ${208+i*7} T1440 ${30+i*10}`}/>)}
    <path fill="#488afb" d="M0 170 C330 195 390 526 810 383 S1270 143 1440 222V480H0"/>
    {Array.from({length: 48}, (_, i) => <path key={i} fill="none" stroke="#a5dcff" strokeOpacity=".65" d={`M0 ${170+i*7} C330 ${195+i*8} 390 ${526-i} 810 ${383+i*4} S1270 ${143+i*10} 1440 ${222+i*4}`}/>)}
    <path fill="#245eec" d="M0 290 C430 280 490 590 960 413 S1240 390 1440 314V480H0"/>
  </svg>;
}

type DisplayMessage = Message & { model?: string };
type Thread = { id: number; messages: DisplayMessage[] };
function App() {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [id, setId] = useState(0);
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState("接続中");
  const [models, setModels] = useState<string[]>([]);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const history = useRef<HTMLDialogElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const messages = threads.find(t => t.id === id)?.messages ?? [];
  useEffect(() => {
    fetch(api + healthPath).then(r => r.json()).then(data => healthSchema.parse(data)).then(data => {
      setMode(data.mode === "demo" ? "デモモード" : "Microsoft Foundry");
      if (data.mode === "demo" && data.models) {
        setModels(data.models);
        setSelected(data.models[0]);
      }
    }).catch(() => setMode("未接続"));
  }, []);
  useEffect(() => { bottom.current?.scrollIntoView({block:"end"}); }, [id, messages.length, busy]);
  function select(next = Date.now()) {
    setId(next);
    setDraft("");
    setError("");
    history.current?.close();
  }
  async function send(value: string) {
    if (!value.trim() || busy) return;
    const next: DisplayMessage[] = [...messages, {role:"user", content:value.trim()}];
    const request = chatRequestSchema.safeParse({messages: next.slice(-maxMessages), model: selected || undefined});
    if (!request.success) {
      setDraft(value);
      setError(invalidQuestion);
      return;
    }
    function save(items: DisplayMessage[]) {
      setThreads(old => [{id, messages: items}, ...old.filter(t => t.id !== id)].filter(t => t.messages.length));
    }
    save(next);
    setBusy(true);
    setError("");
    setDraft("");
    try {
      const response = await fetch(api + chatPath, {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify(request.data),
        signal: AbortSignal.timeout(60000),
      });
      const body: unknown = await response.json().catch(() => null);
      const result = replySchema.safeParse(body);
      if (!response.ok || !result.success) {
        const failure = errorSchema.safeParse(body);
        setError(failure.success ? failure.data.error : "回答を取得できませんでした。");
        save(messages);
        setDraft(value);
        return;
      }
      const reply = result.data;
      save([...next, {role:"assistant", content:reply.text, model:reply.model}]);
    } catch {
      save(messages);
      setDraft(value);
      setError("API に接続できません。接続を確認して再送してください。");
    } finally { setBusy(false); }
  }
  const empty = !messages.length;
  return <main className={empty ? "welcome" : "conversation"}>
    <header className="top">
      <div className="brand"><Mark/>Sora<span>Foundry Chat</span></div>
      <nav>
        <Button label="履歴" variant="ghost" icon={<History size={18}/>} onClick={() => history.current?.showModal()} isDisabled={busy}/>
        <Button label="新しいチャット" variant="secondary" icon={<Plus size={18}/>} onClick={() => select()} isDisabled={busy}/>
      </nav>
    </header>
    {empty && <Landscape/>}
    <section className="center">
      {empty ? <div className="intro">
        <Mark/><h1>今日は何を話しましょう？</h1>
      </div> : <div className="timeline" role="log" aria-label="会話">
        {messages.map((message,i) => <ChatMessage key={i} sender={message.role}
          name={message.role === "assistant" ? <span>Sora · <span>{message.model}</span></span> : "あなた"}>
          {message.role === "assistant"
            ? <Suspense fallback={<span>表示中…</span>}><Answer text={message.content}/></Suspense>
            : <p className="bubble">{message.content}</p>}
        </ChatMessage>)}
        {busy && <div role="status">回答を準備しています…</div>}
        <div ref={bottom}/>
      </div>}
      {error && <div role="alert">{error}</div>}
      <div className="composer">
        <ChatComposer elevation="none" key={id} value={draft} onChange={setDraft} placeholder="メッセージを入力…" onSubmit={send}
          isDisabled={busy} footerActions={
            <div className="mode">
              <i/><span>{mode}</span>
              {models.length > 1 && <select aria-label="デモモデル" value={selected} disabled={busy}
                onChange={event => setSelected(event.target.value)}>
                {models.map(model => <option key={model} value={model}>{model}</option>)}
              </select>}
            </div>
          }/>
      </div>
      {empty && <div className="ideas">{ideas.map(([Icon, question]) =>
        <button key={question} onClick={() => send(question)}><Icon size={18}/>{question}<ArrowUpRight size={15}/></button>
      )}</div>}
      <small>{mode === "デモモード" ? "デモの回答はサンプルです。実モデルへの通信はありません。" : "機密情報や個人情報は入力しないでください。"}</small>
    </section>
    <dialog ref={history} aria-label="チャット履歴">
      <div className="row"><h2>チャット履歴</h2>
        <Button label="閉じる" isIconOnly icon={<X size={18}/>} variant="ghost" onClick={() => history.current?.close()}/>
      </div>
      <p>履歴はこのページを閉じるか、再読み込みすると消えます。</p>
      {threads.map(t => <div key={t.id} className="row">
        <button className="thread" onClick={() => select(t.id)}>{t.messages[0].content}</button>
        <Button label="削除" isIconOnly variant="ghost" icon={<Trash2 size={16}/>} onClick={() => {
          setThreads(threads.filter(other => other.id !== t.id));
          if (t.id === id) select();
        }}/>
      </div>)}
    </dialog>
  </main>;
}
createRoot(document.getElementById("root")!).render(<App/>);
