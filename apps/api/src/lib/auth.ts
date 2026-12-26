import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

// 検証に成功したときだけ Cosmos DB のパーティションキーを返す。
// テストでは公開鍵の取得関数を差し替え、Entra ID に接続せず署名を検証する。
export function entra(tenant: string, audience: string, client: string, keys?: JWTVerifyGetKey) {
  const authority = "https://login.microsoftonline.com/" + tenant;
  // 鍵の取得先を設定済みテナントに固定し、公開鍵のキャッシュをリクエスト間で共有する。
  const jwks = keys ?? createRemoteJWKSet(new URL(authority + "/discovery/v2.0/keys"));
  return async (request: Request) => {
    const bearer = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "");
    if (!bearer) return null;
    try {
      // 署名と期限に加えて発行元と宛先を検証し、別の API 向けのトークンを拒否する。
      const { payload } = await jwtVerify(bearer[1], jwks, {
        algorithms: ["RS256"], issuer: authority + "/v2.0", audience,
        requiredClaims: ["exp", "tid", "oid", "azp", "scp"],
      });
      // azp はログインに使った SPA、scp は委任された権限を示す。権限名は空白で区切って完全一致で判定する。
      if (payload.tid !== tenant || payload.azp !== client ||
          typeof payload.scp !== "string" || !payload.scp.split(" ").includes("chat.access") ||
          typeof payload.oid !== "string" || !payload.oid) return null;
      // 表示名が変わっても同じ履歴を開けるよう、テナント ID とオブジェクト ID を組み合わせる。
      return tenant + ":" + payload.oid;
    } catch {
      return null;
    }
  };
}
