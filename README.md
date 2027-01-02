# Liqueno

Fast, multimodal AI assistant founded and developed by **Mirudeesh**.

- **Live Web App:** [https://liqueno.cloud.run](https://liqueno.cloud.run)
- **Android APK Releases:** [GitHub Releases](https://github.com/mirudeesh/build-bright-app-67/releases)
- **License:** [Apache License 2.0](./LICENSE) *(brand & logo reserved — see [NOTICE](./NOTICE))*

## Features

- **Smart Auto Routing:** Automatically picks the best model for each prompt and shows which one replied right in the chat picker (`Auto · Qwen 4`, `Auto · DeepSeek`, `Auto · Gemini`):
  - **Qwen 4 35B-A3B** (via NVIDIA NIM) for fast everyday replies
  - **DeepSeek V4.1 Flash** (via DeepSeek API / OpenRouter) for coding, debugging, and deep reasoning
  - **Google Gemini** for web search grounding, writing, summaries, image prompts, and vision analysis
  - Manual selection for **Google Gemini**, **DeepSeek V4.1 Flash**, **Qwen 4**, and **NVIDIA Nemotron** models
- **Image Generation & Detailed Prompts:** Generate images via `/api/image`, get a copy-ready `### Detailed Image Prompt` block when uploading images, and tap **Make it** to render directly in chat
- **Voice Assistant & Neural Voices:** Hands-free microphone conversations with automatic language detection and configurable voices in Settings
- **Privacy & Security:** Firebase Auth, owner-only Firestore rules (`liqueno-db`), Incognito mode (memory-only chats), single-turn shared message links, rate limiting, and strict security headers
- **Mobile App:** Capacitor 7 Android/iOS wrapper (see [MOBILE_APP.md](./MOBILE_APP.md))

## Tech Stack

- **Frontend:** React 18, TypeScript, Vite 5, Tailwind CSS, shadcn-ui
- **Backend / Proxy:**
  - `cloudflare-worker/worker.js` — hardened Cloudflare Worker proxy (Firebase ID token verification, rate limiting, CORS allowlist, AI routing, TTS, image generation)
  - `server.mjs` — Node.js 22 Cloud Run server (static SPA serving, dynamic per-route SEO tags, Firebase auth proxy, APK PKCE sign-in endpoints)
- **Data & Auth:** Firebase Authentication & Google Cloud Firestore
- **Mobile:** Capacitor 7 (`android/`, `ios/`)

## Quick Start

### Prerequisites
- Node.js 20+ (or [Bun](https://bun.sh/))
- Git

### Local Development

```sh
# 1. Clone the repository
git clone https://github.com/mirudeesh/build-bright-app-67.git
cd build-bright-app-67

# 2. Install dependencies
bun install
# or: npm install

# 3. Create your local environment file (never commit real secrets)
cp .env.example .env.local

# 4. Start the Vite dev server
bun run dev
# or: npm run dev
```

### Verification Commands

Before opening a pull request, run:

```sh
bun x tsc --noEmit -p tsconfig.app.json
bun run build
node --check server.mjs
node --check cloudflare-worker/worker.js
node --test tests/auto-routing.test.mjs
```

## Contributing

Contributions are warmly welcomed! Please read:

- [CONTRIBUTING.md](./CONTRIBUTING.md) — setup, coding conventions, and PR workflow
- [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) — community standards
- [`good first issue`](https://github.com/mirudeesh/build-bright-app-67/labels/good%20first%20issue) — beginner-friendly tasks ready to pick up
- [`help wanted`](https://github.com/mirudeesh/build-bright-app-67/labels/help%20wanted) — areas that need attention

## License & Trademarks

- Source code is licensed under the **Apache License, Version 2.0** — see [LICENSE](./LICENSE).
- The **Liqueno** name, wordmark, Liquid Wave logo, favicons, app icons, and branding assets are **not** licensed under Apache 2.0 and remain exclusively reserved by **Mirudeesh** — see [NOTICE](./NOTICE).
