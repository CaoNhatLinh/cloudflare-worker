# Gemini API Proxy - Cloudflare Worker

Worker proxy để forward requests đến Google Gemini API với API key được lưu trữ an toàn.

## Cài đặt

```bash
cd cloudflare-worker
npm install
```

## Cấu hình Secrets

Trước khi deploy, bạn cần set 2 secrets:

```bash
# API Key của Gemini (lấy từ https://aistudio.google.com/app/apikey)
npx wrangler secret put GEMINI_API_KEY

# Secret để backend authenticate với Worker (tự tạo một chuỗi random)
npx wrangler secret put WORKER_SECRET
```

## Development

```bash
npm run dev
```

Worker sẽ chạy tại `http://localhost:8787`

## Deploy

```bash
npm run deploy
```

Sau khi deploy, bạn sẽ nhận được URL như:
```
https://gemini-proxy.<your-subdomain>.workers.dev
```

## Sử dụng

### List Models
```bash
curl -X GET "https://your-worker.workers.dev/v1/models" \
  -H "X-Worker-Secret: your-secret"
```

### Generate Content
```bash
curl -X POST "https://your-worker.workers.dev/v1/models/gemini-2.0-flash:generateContent" \
  -H "Content-Type: application/json" \
  -H "X-Worker-Secret: your-secret" \
  -d '{"contents":[{"parts":[{"text":"Hello"}]}]}'
```

## Cấu hình Allowed Origins

Chỉnh sửa `wrangler.toml` để thêm các domain được phép:

```toml
[vars]
ALLOWED_ORIGINS = "https://localhost:3000,https://localhost:5173,https://your-domain.com"
```
