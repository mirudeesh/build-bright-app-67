# Contributing to Liqueno

Thank you for your interest in contributing to **Liqueno**! Whether it's a bug fix, performance improvement, documentation update, or new feature, real contributions from the community are always appreciated.

## Finding Something to Work On

- Browse issues labeled [`good first issue`](https://github.com/mirudeesh/build-bright-app-67/labels/good%20first%20issue) for small, self-contained tasks.
- Browse [`help wanted`](https://github.com/mirudeesh/build-bright-app-67/labels/help%20wanted) for larger improvements.
- Want to propose a new idea? Open a [Feature Request](https://github.com/mirudeesh/build-bright-app-67/issues/new/choose) first so we can agree on the approach.

## Pull Request Workflow

1. **Fork** the repository on GitHub.
2. **Clone** your fork and create a focused branch:
   ```sh
   git clone https://github.com/<your-username>/build-bright-app-67.git
   cd build-bright-app-67
   git checkout -b fix/short-description
   ```
3. **Install dependencies** and configure `.env.local`:
   ```sh
   bun install   # or: npm install
   cp .env.example .env.local
   ```
4. **Make your changes** cleanly and keep the PR focused on one task.
5. **Run checks** before pushing:
   ```sh
   bun x tsc --noEmit -p tsconfig.app.json
   bun run build
   node --check server.mjs
   node --check cloudflare-worker/worker.js
   ```
6. **Commit and push** to your fork, then open a Pull Request against `main` using the PR template.

## Project Structure

- `src/pages/` — route pages (`Index`, `Settings`, `Auth`, `Legal`, `Overview`, etc.)
- `src/components/` — reusable UI components (`ChatInput`, `ChatMessage`, `ChatModelPicker`, `VoiceAssistantModal`, `TermsGate`, etc.)
- `src/hooks/` — app hooks (`useChat`, `useAuth`, etc.)
- `src/lib/` — shared config & helpers (`modelConfig.ts`, `microphone.ts`, `ttsClient.ts`, `legal.ts`)
- `cloudflare-worker/worker.js` — Cloudflare Worker API proxy (chat, image gen, TTS, model probing)
- `server.mjs` — Node 22 Cloud Run server (SPA, dynamic SEO tags, auth proxy)
- `android/` & `ios/` — Capacitor 7 mobile wrappers

> If you change AI model IDs or routing rules, keep `src/lib/modelConfig.ts`, `cloudflare-worker/worker.js`, and `server.mjs` in sync.

## Security & Secrets Rules

- **Never** commit `.env`, `.env.local`, API keys, tokens, or credentials.
- **Never** place private API keys in frontend `VITE_*` variables — server/AI keys belong strictly in Cloudflare Worker secrets or server environment variables.
- Report security issues privately by emailing `liqueno.ai@gmail.com` instead of opening a public issue.

## Code of Conduct & License

- By participating, you agree to follow our [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).
- By submitting a pull request, you agree that your contribution will be licensed under the [Apache License 2.0](./LICENSE).
- Please note the trademark notice in [NOTICE](./NOTICE): the **Liqueno** name and logo assets remain reserved by **Mirudeesh**.
