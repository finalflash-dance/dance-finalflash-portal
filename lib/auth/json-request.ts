/** セッションを発行するPOSTを、別サイトのHTMLフォームから送信させない。 */
export function isAuthJsonRequest(request: Request): boolean {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  const site = request.headers.get("sec-fetch-site");
  return contentType === "application/json" && (site === null || site === "same-origin" || site === "none");
}
