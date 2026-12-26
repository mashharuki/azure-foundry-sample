import { Bot, Paperclip, X } from "lucide-react";
import { useRef } from "react";
import type { Attachment } from "@foundry/api-specs";
import { attachmentSchema, maxFileBytes } from "shared";

type Props = {
  disabled: boolean;
  agent: boolean;
  attachment?: Attachment;
  toggle: () => void;
  attach: (file?: Attachment) => void;
  error: (message: string) => void;
  loading: (value: boolean) => void;
};

export function ChatTools({disabled, agent, attachment, toggle, attach, error, loading}: Props) {
  const input = useRef<HTMLInputElement>(null);
  async function select(file?: File) {
    if (!file) return;
    // 読み込み中は送信と会話切り替えを止め、別の会話に添付が混ざるのを防ぐ。
    loading(true);
    error("");
    try {
      // 読み込み前にバイト数を制限する。UTF-8 として復元できない場合も文字化けしたまま送信しない。
      if (file.size > maxFileBytes) throw new Error();
      const text = new TextDecoder("utf-8", {fatal:true}).decode(await file.arrayBuffer());
      // この時点では画面に保持するだけ。質問の送信時に本文と名前をまとめて API に渡す。
      attach(attachmentSchema.parse({name:file.name, text}));
    } catch {
      error("32 KiB 以内で、本文のある UTF-8 の .txt / .md を選んでください。");
    } finally {
      loading(false);
    }
  }
  return <div className="chat-tools">
    <input hidden ref={input} type="file" accept=".txt,.md" disabled={disabled} aria-label="添付ファイル"
      onChange={event => { void select(event.target.files?.[0]); event.target.value = ""; }}/>
    {attachment ?
      <button type="button" disabled={disabled} onClick={() => attach()} aria-label="添付を外す">
        <span>{attachment.name}</span><X size={15}/>
      </button> :
      <button type="button" disabled={disabled} onClick={() => input.current?.click()} title="UTF-8 の .txt / .md、最大32 KiB">
        <Paperclip size={15}/>資料を添付
      </button>}
    <button type="button" aria-pressed={agent} disabled={disabled} onClick={toggle}>
      <Bot size={16}/>エージェント
    </button>
    {(agent || attachment) && <span className="tool-hint">{agent
      ? attachment ? "資料検索または日本時間を取得" : "日本時間を取得"
      : "今回の質問で資料を検索"}</span>}
  </div>;
}
