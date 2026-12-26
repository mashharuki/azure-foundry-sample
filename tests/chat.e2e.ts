import { test, expect } from "e2e";

test("デモで質問し、新しい会話から履歴に戻る", async ({ app, screen }) => {
  await app.open("/");
  await expect(screen.getByText("デモモード")).toBeVisible();
  await screen.getByRole("button", "Azure の構成を教えて").tap();
  await expect(screen.getByLabel("会話")).toContainText("Container Apps");
  await screen.getByRole("button", "新しいチャット").tap();
  await screen.getByRole("button", "履歴").tap();
  await screen.getByRole("dialog").getByRole("button", "Azure の構成を教えて").tap();
  await expect(screen.getByLabel("会話")).toContainText("Container Apps");
});

test("入力欄から連続して質問し、文脈が渡る", async ({ app, screen }) => {
  await app.open("/");
  await expect(screen.getByText("デモモード")).toBeVisible();
  const input = screen.getByRole("textbox");
  for (const turn of [1, 2]) {
    await input.fill("質問" + turn);
    await input.press("Enter");
    await expect(screen.getByLabel("会話")).toContainText(turn + "回目の返信");
  }
});

test("Markdown の見出しを描画し、デモモデルを会話の途中で切り替える", async ({ app, screen }) => {
  await app.open("/");
  const selector = screen.getByRole("combobox", "デモモデル");
  await expect(selector).toBeVisible();
  await screen.getByRole("button", "React と Vite の役割は？").tap();
  await expect(screen.getByRole("heading", "React と Vite の役割")).toBeVisible();
  await expect(screen.getByLabel("会話")).not.toContainText("**React**");
  await selector.selectOption("gpt-oss-120b");
  const input = screen.getByRole("textbox");
  await input.fill("**質問**");
  await input.press("Enter");
  await expect(screen.getByText("**質問**", { exact: true })).toBeVisible();
  await expect(screen.getByRole("heading", "要点まとめ")).toBeVisible();
  await expect(screen.getByText("gpt-4.1-mini (デモ)")).toBeVisible();
  await expect(screen.getByText("gpt-oss-120b (デモ)")).toBeVisible();
  await app.screenshot("markdown-switch");
});

test("回答の途中で停止すると、未完成の会話は履歴に残らない", async ({ app, screen }) => {
  await app.open("/");
  await screen.getByRole("button", "React と Vite の役割は？").tap();
  await expect(screen.getByLabel("会話")).toContainText("画面を組み立て");
  await screen.getByRole("button", "Stop").tap();
  await expect(screen.getByRole("alert")).toContainText("回答を停止しました");
  await screen.getByRole("button", "履歴").tap();
  await expect(screen.getByRole("dialog")).toContainText("まだ会話がありません");
});

// 回答本文に加え、参照元の表示と次の質問に添付が残っていないことも確認する。
test("資料の検索結果と参照元を表示し、回答をコピーする", async ({ app, screen }) => {
  await app.open("/");
  await screen.getByRole("button","資料を添付").setInputFiles("tests/fixtures/library.md");
  await expect(screen.getByRole("button","添付を外す")).toBeVisible();
  const input = screen.getByRole("textbox");
  await input.fill("図書館の開館時間は？");
  await input.press("Enter");
  await expect(screen.getByLabel("会話")).toContainText("午前9時");
  await expect(screen.getByLabel("会話")).toContainText("library.md");
  await expect(screen.getByRole("button","資料を添付")).toBeVisible();
  await screen.getByRole("button","コピー").tap();
  await expect(screen.getByText("コピーしました")).toBeVisible();
});

test("エージェントで日本時間を取得する", async ({app,screen}) => {
  await app.open("/");
  await screen.getByRole("button","エージェント").tap();
  const input = screen.getByRole("textbox");
  await input.fill("今は何時？");
  await input.press("Enter");
  await expect(screen.getByLabel("会話")).toContainText("MCP · 日本時間");
});
