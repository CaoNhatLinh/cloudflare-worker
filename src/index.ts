interface Env {
    GEMINI_API_KEY: string;
    WORKER_SECRET: string;
    ALLOWED_ORIGINS: string;
}

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com';

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        if (request.method === 'OPTIONS') {
            return handleCors(request, env);
        }

        const authResult = validateRequest(request, env);
        if (!authResult.valid) {
            return new Response(JSON.stringify({ error: authResult.error }), {
                status: 401,
                headers: getCorsHeaders(request, env)
            });
        }

        try {
            const url = new URL(request.url);
            const path = url.pathname;

            if (path === '/v1/models' && request.method === 'GET') {
                return await handleListModels(request, env);
            }

            if (path.includes(':generateContent') && request.method === 'POST') {
                return await handleGenerateContent(request, env, path);
            }

            if (path.includes(':streamGenerateContent') && request.method === 'POST') {
                return await handleGenerateContent(request, env, path);
            }

            return new Response(JSON.stringify({ error: 'Not Found' }), {
                status: 404,
                headers: getCorsHeaders(request, env)
            });

        } catch (error: any) {
            console.error('Worker Error:', error);
            return new Response(JSON.stringify({
                error: 'Internal Server Error',
                message: error.message
            }), {
                status: 500,
                headers: getCorsHeaders(request, env)
            });
        }
    }
};

function validateRequest(request: Request, env: Env): { valid: boolean; error?: string } {
    const secretHeader = request.headers.get('X-Worker-Secret');
    if (!secretHeader || secretHeader !== env.WORKER_SECRET) {
        return { valid: false, error: 'Invalid or missing worker secret' };
    }

    const origin = request.headers.get('Origin');
    if (origin) {
        const allowedOrigins = env.ALLOWED_ORIGINS.split(',').map(o => o.trim());
        if (!allowedOrigins.includes(origin) && !allowedOrigins.includes('*')) {
            return { valid: false, error: 'Origin not allowed' };
        }
    }

    return { valid: true };
}

async function handleListModels(request: Request, env: Env): Promise<Response> {
    const geminiUrl = `${GEMINI_API_BASE}/v1/models?key=${env.GEMINI_API_KEY}`;

    const response = await fetch(geminiUrl, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' }
    });

    const data = await response.json();

    return new Response(JSON.stringify(data), {
        status: response.status,
        headers: getCorsHeaders(request, env)
    });
}

async function handleGenerateContent(request: Request, env: Env, path: string): Promise<Response> {
    const geminiUrl = `${GEMINI_API_BASE}${path}?key=${env.GEMINI_API_KEY}`;
    const body = await request.text();

    const response = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body
    });

    const data = await response.text();

    return new Response(data, {
        status: response.status,
        headers: {
            ...getCorsHeaders(request, env),
            'Content-Type': response.headers.get('Content-Type') || 'application/json'
        }
    });
}

function handleCors(request: Request, env: Env): Response {
    return new Response(null, {
        status: 204,
        headers: getCorsHeaders(request, env)
    });
}

function getCorsHeaders(request: Request, env: Env): HeadersInit {
    const origin = request.headers.get('Origin') || '*';
    const allowedOrigins = env.ALLOWED_ORIGINS.split(',').map(o => o.trim());
    const corsOrigin = allowedOrigins.includes(origin) ? origin : allowedOrigins[0];

    return {
        'Access-Control-Allow-Origin': corsOrigin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Worker-Secret',
        'Access-Control-Max-Age': '86400'
    };
}
