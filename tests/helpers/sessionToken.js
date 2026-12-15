// Sessions are cookie-only: the token is no longer in the response body.
export function tokenFrom(res) {
  const cookie = (res.headers["set-cookie"] || []).find((c) => c.startsWith("mm_token="));
  return cookie ? cookie.split(";")[0].slice("mm_token=".length) : undefined;
}
