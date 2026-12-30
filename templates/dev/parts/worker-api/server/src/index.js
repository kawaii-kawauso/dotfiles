import { reserveBudget } from './budget.js';
import { groupByLine } from './line.js';
import { readJsonBody } from './read-json-body.js';

function reply(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

const fail = (error, status) => reply({ error }, status);

// お金のかかる処理の見本。外の API を呼ぶ前に、必ず reserveBudget で押さえる
async function runPaidWork(request, env, nowMs) {
  const { body, error, status } = await readJsonBody(request);
  if (error) return fail(error, status);
  if (typeof body.text !== 'string' || body.text === '') return fail('bad_request', 400);
  const isReserved = await reserveBudget(env.DB, { amount: 1, limit: Number(env.DAILY_BUDGET), nowMs });
  if (!isReserved) return fail('daily_budget_used_up', 503);
  return reply({ length: body.text.length });
}

async function route(request, env, nowMs) {
  const { pathname } = new URL(request.url);
  if (request.method === 'GET' && pathname === '/v1/health') return reply({ ok: true });

  // データベースに触る前に数える。鍵の合わない要求や、無い住所への要求も含める
  const line = groupByLine(request.headers.get('CF-Connecting-IP') ?? 'unknown');
  const { success } = await env.LINE_LIMITER.limit({ key: line });
  if (!success) return fail('rate_limited', 429);

  if (request.method === 'POST' && pathname === '/v1/work') return runPaidWork(request, env, nowMs);
  return fail('not_found', 404);
}

function withCors(response, request, env) {
  const origin = request.headers.get('Origin');
  response.headers.append('Vary', 'Origin');
  if (!origin || !env.ALLOWED_ORIGINS.split(',').includes(origin)) return response;
  response.headers.set('Access-Control-Allow-Origin', origin);
  response.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  response.headers.set('Access-Control-Max-Age', '86400');
  return response;
}

/** テストからは nowMs を渡して日付を固定する */
export async function handleRequest(request, env, nowMs = Date.now()) {
  if (request.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }), request, env);
  try {
    return withCors(await route(request, env, nowMs), request, env);
  } catch (error) {
    // 中の事情を外に出さない。くわしくは Cloudflare のログで見る
    console.error(error);
    return withCors(fail('server_error', 500), request, env);
  }
}

export default {
  fetch: (request, env) => handleRequest(request, env),
};
