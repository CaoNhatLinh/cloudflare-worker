interface Env {
    // Multiple Gemini API Keys for rotation (up to 10)
    GEMINI_KEY_1?: string;
    GEMINI_KEY_2?: string;
    GEMINI_KEY_3?: string;
    GEMINI_KEY_4?: string;
    GEMINI_KEY_5?: string;
    GEMINI_KEY_6?: string;
    GEMINI_KEY_7?: string;
    GEMINI_KEY_8?: string;
    GEMINI_KEY_9?: string;
    GEMINI_KEY_10?: string;
    // Legacy single key (backward compatible)
    GEMINI_API_KEY?: string;
    WORKER_SECRET: string;
    ALLOWED_ORIGINS: string;
}

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com';

/**
 * Get all available API keys from environment
 */
function getApiKeys(env: Env): string[] {
    const keys = [
        env.GEMINI_KEY_1,
        env.GEMINI_KEY_2,
        env.GEMINI_KEY_3,
        env.GEMINI_KEY_4,
        env.GEMINI_KEY_5,
        env.GEMINI_KEY_6,
        env.GEMINI_KEY_7,
        env.GEMINI_KEY_8,
        env.GEMINI_KEY_9,
        env.GEMINI_KEY_10,
        env.GEMINI_API_KEY, // Backward compatible with single key
    ].filter((key): key is string => Boolean(key));

    return keys;
}

/**
 * Shuffle array randomly for fair key distribution
 */
function shuffleArray<T>(array: T[]): T[] {
    const shuffled = [...array];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
}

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
                return await handleGenerateContentWithRotation(request, env, path);
            }

            if (path.includes(':streamGenerateContent') && request.method === 'POST') {
                return await handleGenerateContentWithRotation(request, env, path);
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
    const keys = getApiKeys(env);
    if (keys.length === 0) {
        return new Response(JSON.stringify({ error: 'No API keys configured' }), {
            status: 500,
            headers: getCorsHeaders(request, env)
        });
    }

    const geminiUrl = `${GEMINI_API_BASE}/v1/models?key=${keys[0]}`;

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

/**
 * Handle generate content with automatic key rotation on quota exceeded
 */
async function handleGenerateContentWithRotation(request: Request, env: Env, path: string): Promise<Response> {
    const keys = getApiKeys(env);

    if (keys.length === 0) {
        return new Response(JSON.stringify({ error: 'No API keys configured' }), {
            status: 500,
            headers: getCorsHeaders(request, env)
        });
    }

    const body = await request.text();
    const shuffledKeys = shuffleArray(keys);
    let lastError: any = null;
    let keysTriedCount = 0;

    for (const apiKey of shuffledKeys) {
        keysTriedCount++;
        const geminiUrl = `${GEMINI_API_BASE}${path}?key=${apiKey}`;

        try {
            const response = await fetch(geminiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: body
            });

            // Retry with next key on quota exceeded (429) or invalid/leaked key (403)
            const shouldRetryWithNextKey = response.status === 429 || response.status === 403;

            if (!shouldRetryWithNextKey) {
                const data = await response.text();
                return new Response(data, {
                    status: response.status,
                    headers: {
                        ...getCorsHeaders(request, env),
                        'Content-Type': response.headers.get('Content-Type') || 'application/json',
                        'X-Keys-Tried': keysTriedCount.toString()
                    }
                });
            }

            // Error with this key, log and try next
            const errorType = response.status === 429 ? 'quota exceeded' : 'invalid/leaked';
            console.log(`Key ${keysTriedCount}/${keys.length} ${errorType}, trying next...`);
            lastError = await response.json().catch(() => ({ status: response.status }));

        } catch (error: any) {
            console.error(`Key ${keysTriedCount} error:`, error.message);
            lastError = { error: error.message };
        }
    }

    // All keys exhausted
    return new Response(JSON.stringify({
        error: 'All API keys quota exceeded',
        keysAvailable: keys.length,
        keysTried: keysTriedCount,
        details: lastError
    }), {
        status: 429,
        headers: getCorsHeaders(request, env)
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
