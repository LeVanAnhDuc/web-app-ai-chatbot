# AI Chatbot

A ChatGPT-style web app: sign in, chat with Gemini, Groq, OpenRouter, Cloudflare Workers AI and Vaaya from one box, switch
model mid-conversation, and keep your conversations per account. Built as a pnpm monorepo
(NestJS + Prisma + PostgreSQL API, Next.js client). Parts 1 to 3 — accounts and the app shell,
chat, and conversation history — are done.

## Features

- Email + password accounts with persistent JWT sessions and an app shell that works from phone to desktop.
- Streamed chat with 11 free models of Gemini, OpenRouter, Cloudflare Workers AI, Vaaya and Groq (those that cannot use apps are tagged "chat only"), switchable mid-conversation, with stop, regenerate and clear provider errors.
- Attach images, PDFs, Word, Excel and text files (pick, paste or drop); models that cannot see images are marked in the picker.
- Web search, switched on per chat: the AI searches and reads pages, and the answer lists its sources.
- When a free model is overloaded, out of quota or silent, another one answers instead and says so (can be switched off).
- Web pages and SVG drawings the AI writes open next to the chat and run in an isolated frame, with versions, code view and download.
- Preview those pages at phone, tablet, desktop or custom size, and edit their code as a new version the AI continues from
- See every file you have sent, open images and PDF pages in full, and delete files
- Open Word and Excel files in the app: pages close to Word's, and sheets with their formulas
- Edit Word and Excel files in the app or let the AI edit and create them, with every version kept
- Speak instead of typing, and have an answer read aloud, in Vietnamese and English
- Share a chat or a page by a read-only link that can be turned off at any time
- Ask two models the same question side by side, pick the better answer and go on from it.
- Account instructions applied to every chat, and reusable skills called for one message by typing `/`.
- Projects with their own instructions, documents (pasted or .txt/.md), default model and chats, kept apart from everything else.
- Conversation history per account: grouped by day, loads as you scroll, rename in place, delete with confirmation.
- Search projects by name, and conversations by name or by any message in them, no accents needed, from the sidebar.
- Long conversations open on the newest messages and load older ones as you scroll up; a link can open one at a given message.
- Edit a sent message and ask again: everything after it is replaced by the new answer.
- Daily token limits per model: everyone sees their own usage; admins set limits, manage roles and watch what is left of the provider keys.
- Admin overview: questions, tokens, active users and storage of the last 30 days as charts, in a layout of its own that settings share.
- Light, dark or device colours, remembered by each browser.
- Interface in Vietnamese or English, switchable in the settings and on the login page.
- Install apps from a built-in marketplace (Context7, DeepWiki) and let the AI look things up in them while it answers, step by step.
- Log in to Notion and Linear, choose per tool whether it runs, asks or is blocked, and allow or decline changes right in the chat.
- Call a ready-made skill of an installed app by typing `/` (`/notion:tom-tat`).
- Add an app the marketplace does not have by pasting its MCP address; all its tools ask before they run.

## Setup

Requires Node >= 22, pnpm 10 and a local PostgreSQL.

```bash
pnpm install --frozen-lockfile
cp server/.env.example server/.env        # fill DATABASE_URL, the two JWT secrets and CREDENTIALS_KEY
cp client/.env.example client/.env.local
pnpm build:shared
pnpm --filter @ai-chatbot/server prisma:migrate

pnpm --filter @ai-chatbot/shared dev      # terminal 1
pnpm --filter @ai-chatbot/server start:dev   # terminal 2, http://localhost:5400
pnpm --filter @ai-chatbot/client dev         # terminal 3, http://localhost:3400
```

`CREDENTIALS_KEY` encrypts the logins of the apps and the server does not start without it. It is 32
bytes in base64; make one with
`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. A new value disconnects
every app.

The first admin is made on the server, from an account that already exists:
`pnpm --filter @ai-chatbot/server admin:grant <email>`.

Tests: stop the `shared dev` watcher first, then `pnpm test` (it rebuilds `shared`); or with the
watcher running, use per-package `pnpm --filter @ai-chatbot/<shared|server|client> test`. Full command list and conventions: [`CLAUDE.md`](CLAUDE.md). Product and
design docs: [`docs/README.md`](docs/README.md).
