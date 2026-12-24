import { renderToReadableStream } from "react-dom/server";
import { ServerRouter, type EntryContext } from "react-router";

/** Pages are only rendered while the site is built, so a page is written when all of it is there. */
export default async function handle(request: Request, status: number, headers: Headers, context: EntryContext) {
  let failed: unknown;
  const body = await renderToReadableStream(<ServerRouter context={context} url={request.url} />, { onError: (e) => void (failed ??= e), progressiveChunkSize: Infinity });
  await body.allReady;
  if (failed) throw failed;
  headers.set("Content-Type", "text/html");
  return new Response(body, { status, headers });
}
