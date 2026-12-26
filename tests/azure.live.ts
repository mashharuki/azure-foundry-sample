import { expect, test } from "e2e";

test("公開サイトで Foundry のモデルから回答を取得する", async ({ app, screen }) => {
  await app.open("/");
  await expect(screen.getByText("Microsoft Foundry")).toBeVisible();
  await expect(screen.getByRole("combobox", "デモモデル")).toHaveCount(0);
  const input = screen.getByRole("textbox");
  await input.fill("React と Vite の役割を日本語で簡潔に説明してください。Markdown の見出し（###）を1つ付け、各ツール名を太字にした箇条書きで回答してください。コードブロックは不要です。");
  await input.press("Enter");
  await expect(screen.getByText(/^gpt-4\.1-mini/)).toBeVisible();
  const conversation = screen.getByLabel("会話");
  await expect(conversation.getByRole("heading").first()).toBeVisible();
  await expect(conversation.getByRole("listitem").first()).toBeVisible();
  await app.screenshot("foundry-chat");
});
