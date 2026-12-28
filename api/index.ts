import { handleWebApiRequest } from '../server/httpHandler.ts';

function isSecureRequest(request: Request): boolean {
  const proto = request.headers.get('x-forwarded-proto');
  if (proto) {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  if (request.url.startsWith('https://')) {
    return true;
  }
  return Boolean(process.env.VERCEL);
}

async function handler(request: Request): Promise<Response> {
  try {
    return await handleWebApiRequest(request, {
      isLocal: false,
      isSecure: isSecureRequest(request),
    });
  } catch (error) {
    console.error('[vercel-api] unhandled error:', error);
    return new Response(
      JSON.stringify({
        error: 'Unable to process request right now. Check server logs.',
        code: 'INTERNAL_ERROR',
      }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      }
    );
  }
}

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
