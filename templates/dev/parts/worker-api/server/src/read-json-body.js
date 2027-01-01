const MAX_BODY_BYTES = 16 * 1024;

/**
 * 本文を JSON のオブジェクトとして読む。大きすぎる・形が違うときは { error, status } を返す。
 * Content-Length は送る側が偽れるので、読みながら数え、超えた所でやめる。
 */
export async function readJsonBody(request) {
  const tooLarge = { error: 'body_too_large', status: 413 };
  const badRequest = { error: 'bad_request', status: 400 };
  if (Number(request.headers.get('Content-Length')) > MAX_BODY_BYTES) return tooLarge;
  if (!request.body) return badRequest;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_BODY_BYTES) {
      await reader.cancel();
      return tooLarge;
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    const body = JSON.parse(text + decoder.decode());
    return body !== null && typeof body === 'object' && !Array.isArray(body) ? { body } : badRequest;
  } catch {
    return badRequest;
  }
}
