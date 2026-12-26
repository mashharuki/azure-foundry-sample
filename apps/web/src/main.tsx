import "@astryxdesign/core/astryx.css";
import { Button } from "@astryxdesign/core/Button";
import { ChatComposer, ChatMessage } from "@astryxdesign/core/Chat";
import "@astryxdesign/core/reset.css";
import { AnswerActions } from "./components/AnswerActions";
import { ChatTools } from "./components/ChatTools";
import { type Attachment, healthPath, threadsPath, type Message, type ThreadSummary } from "@foundry/api-specs";
import { ArrowUpRight, Cloud, Code2, History, Layers3, Plus, Trash2, X } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { chatRequestSchema, healthSchema, invalidQuestion, maxMessages, summarySchema, threadSchema } from "shared";
import type { Session } from "./lib/auth";
import { ApiError, request, streamReply } from "./lib/requests";
import "./css/style.css";

// 初期画面では Markdown の描画処理を読み込まず、回答を表示するときに取得する。
const Answer = lazy(() => import("./components/Answer"));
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

type Thread = { id: string; messages: Message[] };
function App() {
  // デモは全会話をタブ内に保持する。Azure 版は開いている会話の本文と履歴一覧の要約を別々に持つ。
  const [threads, setThreads] = useState<Thread[]>([]);
  const [id, setId] = useState(() => crypto.randomUUID() as string);
  const [saved, setSaved] = useState<ThreadSummary[]>([]);
  const [session, setSession] = useState<Session>();
  const [attachment, setAttachment] = useState<Attachment>();
  const [agent, setAgent] = useState(false);
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState("接続中");
  const [models, setModels] = useState<string[]>([]);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  // 受信途中の回答は表示専用。停止や切断で途切れた本文を次の質問の文脈に含めない。
  const [partial, setPartial] = useState("");
  const [error, setError] = useState("");
  const cancel = useRef<AbortController | null>(null);
  const history = useRef<HTMLDialogElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const messages = threads.find(t => t.id === id)?.messages ?? [];
  const ready = mode === "デモモード" || Boolean(session?.account);

  useEffect(() => {
    // 接続先 API の動作モードを確認してから認証を初期化する。デモでは MSAL の読み込みも不要。
    async function boot() {
      const data = healthSchema.parse(await (await request(healthPath)).json());
      if (data.mode === "demo") {
        setMode("デモモード");
        setModels(data.models ?? []);
        setSelected(data.models?.[0] ?? "");
      } else {
        setMode("Microsoft Foundry");
        const { connect } = await import("./lib/auth");
        setSession(await connect());
      }
    }
    boot().catch(() => {
      setMode("未接続");
      setError("接続できません。API とログイン設定を確認して再読み込みしてください。");
    });
    return () => cancel.current?.abort();
  }, []);
  useEffect(() => { bottom.current?.scrollIntoView({block:"end"}); }, [id, messages.length, busy, partial]);

  // 会話を切り替えるときは下書きと添付を破棄し、別の会話に誤送信するのを防ぐ。
  function select(next: string = crypto.randomUUID()) {
    setAttachment(undefined);
    setAgent(false);
    setId(next);
    setDraft("");
    setError("");
    history.current?.close();
  }
  function showError(e: unknown) {
    setError(e instanceof ApiError ? e.message : "通信に失敗しました。再度お試しください。");
  }
  async function withHistory(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await operation(); }
    catch (err) { history.current?.close(); showError(err); }
    finally { setBusy(false); }
  }
  // 別タブでの更新を反映するため、Azure 版では履歴を開くたびに最新の一覧を取得する。
  function openHistory() {
    return withHistory(async () => {
      if (session) setSaved(summarySchema.array().parse(await (await request(threadsPath, session)).json()));
      history.current?.showModal();
    });
  }
  // 選択した会話だけ本文を取得する。読み込みに失敗した場合は現在の会話を維持する。
  function restore(key: string) {
    return withHistory(async () => {
      if (session) {
        const response = await request(threadsPath + "/" + key, session);
        setThreads([threadSchema.parse(await response.json())]);
      }
      select(key);
    });
  }
  function remove(key: string) {
    return withHistory(async () => {
      if (session) await request(threadsPath + "/" + key, session, {method:"DELETE"});
      setSaved(old => old.filter(t => t.id !== key));
      setThreads(old => old.filter(t => t.id !== key));
      if (key === id) select();
    });
  }
  async function send(value: string) {
    if (!value.trim() || busy || !ready) return;
    const question: Message = {role:"user", content:value.trim()};
    const next = [...messages, question];
    // Azure 版は会話 ID と新しい質問を送り、過去の発言は API が復元する。
    // デモは保存先がブラウザだけなので、送信する発言数をここで制限する。
    const payload = chatRequestSchema.safeParse({
      attachment, agent,
      messages: session ? [question] : next.slice(-maxMessages),
      threadId: session && messages.length ? id : undefined,
      model: selected || undefined,
    });
    if (!payload.success) {
      setDraft(value);
      setError(invalidQuestion);
      return;
    }
    function save(items: Message[], key = id) {
      setThreads(old => [{id:key, messages:items}, ...(session ? [] : old.filter(t => t.id !== id))].filter(t => t.messages.length));
    }
    const controller = new AbortController();
    cancel.current = controller;
    // 応答を待つ間も質問を見せるため、先に画面に反映する。失敗時の復元用に元の messages を残す。
    save(next);
    setBusy(true);
    setError("");
    setDraft("");
    try {
      const reply = await streamReply(payload.data, session, controller.signal, part => setPartial(old => old + part));
      setAttachment(undefined);
      // Azure での初回保存後は、画面が仮に付けた ID を API が返した正式な ID に切り替える。
      const key = reply.threadId ?? id;
      save([...next, {role:"assistant", content:reply.text, model:reply.model, source:reply.source}], key);
      setId(key);
    } catch (err) {
      // 停止や通信エラーでは会話を送信前に戻し、質問と添付は再送できる状態にする。
      save(messages);
      setDraft(value);
      if (controller.signal.aborted) setError("回答を停止しました。質問を編集して再送できます。");
      else showError(err);
    } finally {
      cancel.current = null;
      setPartial("");
      setBusy(false);
    }
  }
  const entries = session ? saved : threads.map(t => ({id:t.id, title:t.messages[0].content}));
  const empty = !messages.length;
  return <main className={empty ? "welcome" : "conversation"}>
    <header className="top">
      <div className="brand"><Mark/>Sora<span>Foundry Chat</span></div>
      <nav>
        <Button label="履歴" variant="ghost" icon={<History size={18}/>} onClick={openHistory} isDisabled={busy || !ready}/>
        <Button label="新しいチャット" variant="secondary" icon={<Plus size={18}/>} onClick={() => select()} isDisabled={busy || !ready}/>
        {session?.account && <Button label="ログアウト" variant="ghost" isDisabled={busy}
          onClick={() => { setThreads([]); setSaved([]); setDraft(""); setAttachment(undefined); void session.logout().catch(showError); }}/>}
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
            ? <><Suspense fallback={<span>表示中…</span>}><Answer text={message.content}/></Suspense>
              <AnswerActions key={id} text={message.content} source={message.source}/></>
            : <p className="bubble">{message.content}</p>}
        </ChatMessage>)}
        {busy && cancel.current && <ChatMessage sender="assistant" name="Sora">
          {partial ? <Suspense fallback={<span>受信中…</span>}><Answer text={partial}/></Suspense>
            : <span role="status">回答を準備しています…</span>}
        </ChatMessage>}
        <div ref={bottom}/>
      </div>}
      {error && <div role="alert">{error}</div>}
      {session && !session.account && <div className="signin">
        <p>ログインすると、自分の会話を保存して次回も続けられます。</p>
        <Button label="Microsoft でログイン" onClick={() => void session.login().catch(showError)}/>
      </div>}
      {ready && <ChatTools agent={agent} attachment={attachment} disabled={busy} loading={setBusy}
        toggle={() => setAgent(value => !value)} attach={setAttachment} error={setError}/>}
      {ready && <div className="composer">
        <ChatComposer elevation="none" key={id} value={draft} onChange={setDraft} placeholder="メッセージを入力…" onSubmit={send}
          isDisabled={busy} isStopShown={Boolean(cancel.current)} onStop={() => cancel.current?.abort()} footerActions={
            <div className="mode">
              <i/><span>{mode}</span>
              {models.length > 1 && <select aria-label="デモモデル" value={selected} disabled={busy}
                onChange={event => setSelected(event.target.value)}>
                {models.map(model => <option key={model} value={model}>{model}</option>)}
              </select>}
            </div>
          }/>
      </div>}
      {ready && empty && <div className="ideas">{ideas.map(([Icon, question]) =>
        <button key={question} onClick={() => send(question)}><Icon size={18}/>{question}<ArrowUpRight size={15}/></button>
      )}</div>}
      <small>{mode === "デモモード" ? "デモの回答はサンプルです。実モデルへの通信はありません。" : "機密情報や個人情報は入力しないでください。"}</small>
    </section>
    <dialog ref={history} aria-label="チャット履歴">
      <div className="row"><h2>チャット履歴</h2>
        <Button label="閉じる" isIconOnly icon={<X size={18}/>} variant="ghost" onClick={() => history.current?.close()}/>
      </div>
      <p>{session ? "ログイン中のアカウントに保存された会話です。" : "デモの履歴は再読み込みで消えます。"}</p>
      {!entries.length && <p>まだ会話がありません。</p>}
      {entries.map(t => <div key={t.id} className="row">
        <button className="thread" disabled={busy} onClick={() => restore(t.id)}>{t.title}</button>
        <Button label="削除" isDisabled={busy} isIconOnly variant="ghost" icon={<Trash2 size={16}/>} onClick={() => remove(t.id)}/>
      </div>)}
    </dialog>
  </main>;
}
createRoot(document.getElementById("root")!).render(<App/>);
