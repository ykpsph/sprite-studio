import { handleBrief, handleGenerate, handleQa, handleVariants } from '../../spriteBackend.ts';

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export default async function handler(req: Request): Promise<Response> {
  try {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204 });
    }
    if (req.method !== 'POST') {
      return jsonResponse(405, { error: 'Method not allowed. Use POST.' });
    }

    let body: Record<string, unknown> = {};
    try {
      const text = await req.text();
      if (text.trim()) {
        body = JSON.parse(text) as Record<string, unknown>;
      }
    } catch {
      return jsonResponse(400, { error: 'Invalid JSON request body.' });
    }

    const pathname = new URL(req.url).pathname.replace(/\/+$/, '');
    const action = pathname.split('/').filter(Boolean).pop() ?? '';

    if (action === 'brief') {
      const result = await handleBrief(body);
      return jsonResponse(result.status, result.body);
    }
    if (action === 'generate') {
      const result = await handleGenerate(body);
      return jsonResponse(result.status, result.body);
    }
    if (action === 'qa') {
      const result = await handleQa(body);
      return jsonResponse(result.status, result.body);
    }
    if (action === 'variants') {
      const result = await handleVariants(body);
      return jsonResponse(result.status, result.body);
    }

    return jsonResponse(404, { error: `Unknown sprite API endpoint: ${pathname}` });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse(500, { error: `Sprite API function error: ${message}` });
  }
}
