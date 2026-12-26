import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

export function AnswerActions({text, source}: {text:string; source?:string}) {
  const [state, setState] = useState<"ready" | "copied" | "manual">("ready");
  useEffect(() => {
    if (state !== "copied") return;
    // 成功表示は短時間で元に戻す。会話を切り替えて部品が消える場合もタイマーを解除する。
    const timer = setTimeout(() => setState("ready"), 2500);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      // 画面の装飾を含めず、コードブロックや見出しを再利用できる Markdown 原文をコピーする。
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      // クリップボードが制限された環境では、選択済みの原文を手動コピーできるようにする。
      setState("manual");
    }
  }
  return <div className="answer-actions">
    {source && <span>{source}</span>}
    <button type="button" onClick={copy} aria-live="polite">
      {state === "copied" ? <><Check size={14}/>コピーしました</> : <><Copy size={14}/>コピー</>}
    </button>
    {state === "manual" && <div className="manual-copy">
      <label>自動コピーが許可されていません。選択した本文をコピーしてください。
        <textarea readOnly value={text} autoFocus onFocus={event => event.target.select()}/>
      </label>
      <button type="button" onClick={() => setState("ready")}>閉じる</button>
    </div>}
  </div>;
}
