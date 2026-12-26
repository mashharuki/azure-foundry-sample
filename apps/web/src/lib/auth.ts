import { PublicClientApplication } from "@azure/msal-browser";

export async function connect() {
  const tenant = import.meta.env.VITE_ENTRA_TENANT_ID;
  const clientId = import.meta.env.VITE_ENTRA_SPA_ID;
  const apiId = import.meta.env.VITE_ENTRA_API_ID;
  if (!tenant || !clientId || !apiId) throw new Error("Entra ID の公開設定が不足しています。");
  const redirectUri = window.location.origin + "/";
  const client = new PublicClientApplication({
    auth: { clientId, authority: "https://login.microsoftonline.com/" + tenant, redirectUri, postLogoutRedirectUri: redirectUri },
    cache: { cacheLocation: "sessionStorage" },
  });
  await client.initialize();
  const result = await client.handleRedirectPromise();
  const account = result?.account ?? client.getActiveAccount();
  if (account) client.setActiveAccount(account);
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
