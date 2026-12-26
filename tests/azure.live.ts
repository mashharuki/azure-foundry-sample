import { expect, test } from "e2e";

test("公開サイトではサインインするまで質問できない", async ({ app, screen }) => {
  await app.open("/");
  await expect(screen.getByRole("button", "Microsoft でログイン")).toBeVisible();
  await expect(screen.getByRole("textbox")).toHaveCount(0);
  await expect(screen.getByRole("combobox", "デモモデル")).toHaveCount(0);
});
