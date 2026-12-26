import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export function entra(tenant: string, audience: string, client: string, keys?: JWTVerifyGetKey) {
  const authority = "https://login.microsoftonline.com/" + tenant;
  const jwks = keys ?? createRemoteJWKSet(new URL(authority + "/discovery/v2.0/keys"));
  return async (request: Request) => {
    const bearer = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "");
    if (!bearer) return null;
    try {
      const { payload } = await jwtVerify(bearer[1], jwks, {
        algorithms: ["RS256"], issuer: authority + "/v2.0", audience,
        requiredClaims: ["exp", "tid", "oid", "azp", "scp"],
      });
      if (payload.tid !== tenant || payload.azp !== client ||
          typeof payload.scp !== "string" || !payload.scp.split(" ").includes("chat.access") ||
          typeof payload.oid !== "string" || !payload.oid) return null;
      return tenant + ":" + payload.oid;
    } catch {
      return null;
    }
  };
}
