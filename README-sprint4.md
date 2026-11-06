# Holochain Video — Sprint 4 Creator Studio

This branch adds a **Creator Studio** tab to the shared web/Electron video app. It is a **local draft and video preparation workflow**: no video is uploaded, published or sold.

## Try it

With Node 22.12+ and FFmpeg installed:

\`\`\`bash
npm install
npm run demo:vod
npm run dev
\`\`\`

Open http://127.0.0.1:5173, select **Creator Studio**, choose a local video, complete the rights confirmations and download the JSON draft.

To prepare HLS and a poster from a source you have rights to distribute:

\`\`\`bash
npm run creator:prepare -- --input ./my-owned-video.mp4 --draft ~/Downloads/holochain-video-creator-draft.json --output creator-packages/my-film
\`\`\`

Output is unpublished and deliberately kept outside \`public/\`. The local video does not pass through Notion, GitHub or any remote API. Creator rights assertions are not verified.

## Test commands

\`\`\`bash
npm run demo:vod
npm run test
npm run test:fixtures
npm run test:vod
npm run test:creator
npm run build
npx playwright install chromium
npm run test:browser
\`\`\`

If you cloned Sprint 1 with \`--single-branch\`, use:

\`\`\`bash
git fetch origin sprint-4/creator-studio:refs/remotes/origin/sprint-4/creator-studio
git switch --track -c sprint-4/creator-studio origin/sprint-4/creator-studio
\`\`\`

See [SPRINT-04.md](./SPRINT-04.md) for the complete scope, security boundaries and manual validation.
