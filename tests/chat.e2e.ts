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
