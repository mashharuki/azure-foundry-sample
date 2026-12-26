import { PublicClientApplication } from "@azure/msal-browser";

export async function connect() {
  // VITE_ の値はビルド後の JavaScript に含まれる。ここでは公開可能なテナントとアプリの ID だけを参照する。
  const tenant = import.meta.env.VITE_ENTRA_TENANT_ID;
  const clientId = import.meta.env.VITE_ENTRA_SPA_ID;
  const apiId = import.meta.env.VITE_ENTRA_API_ID;
  if (!tenant || !clientId || !apiId) throw new Error("Entra ID の公開設定が不足しています。");
  // Terraform の SPA 登録と同じ URL に戻る。ローカルの Azure モードでは localhost を使う。
  const redirectUri = window.location.origin + "/";
  const client = new PublicClientApplication({
    auth: { clientId, authority: "https://login.microsoftonline.com/" + tenant, redirectUri, postLogoutRedirectUri: redirectUri },
    cache: { cacheLocation: "sessionStorage" },
  });
  await client.initialize();
  // ログインから戻った直後はリダイレクト結果を優先し、再読み込み時はタブ内に保存されたアカウントを使う。
  const result = await client.handleRedirectPromise();
  const account = result?.account ?? client.getActiveAccount();
  if (account) client.setActiveAccount(account);
  // 自作 API の委任スコープを指定する。Foundry や Cosmos DB を呼び出す権限は API 側で管理する。
  const scopes = ["api://" + apiId + "/chat.access"];
  return {
    account,
    login: () => client.loginRedirect({ scopes, prompt: "select_account" }),
    logout: () => client.logoutRedirect({ account }),
    async token() {
      if (!account) throw new Error("ログインが必要です。");
      return (await client.acquireTokenSilent({ scopes, account })).accessToken;
    },
  };
}

export type Session = Awaited<ReturnType<typeof connect>>;
