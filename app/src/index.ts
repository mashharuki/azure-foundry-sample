import { chat } from "./client.ts";

// プロンプト
const prompt = process.argv.slice(2).join(" ") || "桜の花を一文で説明してください。";

try {
  // Azure CLI でログイン済みで、環境変数 AZURE_OPENAI_ENDPOINT と AZURE_OPENAI_DEPLOYMENT が設定されていることを前提としています。
  // チャットメソッドを呼び出す
  const result = await chat(prompt);
  console.log(result.text);
  console.error("モデル", result.model, "使用トークン", result.usage?.total_tokens);
} catch (error) {
  console.error(error instanceof Error ? error.message : "呼び出しに失敗しました。");
  process.exitCode = 1;
}
