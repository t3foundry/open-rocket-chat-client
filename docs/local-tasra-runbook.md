# Set up Rocket.Chat with Tasra locally

## 1. Get the development issuer and setup script

Obtain these files from Wally:

- `.env.tasra-issuer`, containing the approved development `TASRA_ISSUER_SEED`. Receive this file securely; do not commit it or paste its contents into chat.
- `tasra-status-proxy.mjs`, supplied with this runbook in the client's `scripts` directory.

Use the supplied issuer with this development slot:

```text
0xd12a952616f9eb1fb6d9ea1350774540d1a2519ae44417438a36a1f69a4ec58a
```

Do not generate a replacement issuer seed for this slot.

## 2. Install the prerequisites

Install Node.js 24.13.0, pnpm, Docker Desktop, Git, and ngrok. Start Docker Desktop and configure your free ngrok account:

```bash
node --version
docker version
ngrok config add-authtoken 'PASTE_YOUR_NGROK_AUTHTOKEN'
```

Stop any previous Rocket.Chat client, gateway, status proxy, and ngrok processes. Disable any launcher that automatically restarts an old ngrok tunnel. Keep ports `3300`, `4400`, `4403`, and `5273` free.

## 3. Clone the repositories

Run these commands from your workspace directory:

```bash
git clone --branch develop git@github.com:t3foundry/rocket-chat-gateway.git open-rocket-chat-gateway
git clone --branch develop git@github.com:t3foundry/open-rocket-chat-client.git open-rocket-chat-client
```

Keep both checkouts in the same parent directory with those exact names. Place `.env.tasra-issuer` in the client repository root and the supplied proxy script at `open-rocket-chat-client/scripts/tasra-status-proxy.mjs`.

```text
workspace/
  open-rocket-chat-client/
    .env.tasra-issuer
    scripts/tasra-status-proxy.mjs
  open-rocket-chat-gateway/
```

## 4. Install dependencies and build the gateway

From the gateway repository:

```bash
pnpm --version
pnpm install --frozen-lockfile
pnpm run build
```

Use the repository's declared pnpm version: `10.28.2` for the gateway. From the client repository, install its dependencies using pnpm `12.16.1`:

```bash
pnpm --version
pnpm install --frozen-lockfile
chmod 600 .env.tasra-issuer
```

Configure your pnpm launcher to honor each repository's `packageManager` field if the displayed version differs.

## 5. Start a fresh Rocket.Chat database

From the gateway repository, create the local Compose override:

```bash
cat > /tmp/orc-micha-local.override.yml <<'YAML'
services:
  mongodb:
    image: mongo:8.0.38
    environment:
      GLIBC_TUNABLES: glibc.pthread.rseq=1
  mongo-init-replica:
    image: mongo:8.0.38
  rocketchat:
    environment:
      ROOT_URL: http://127.0.0.1:3300
YAML

RC_PORT=3300 docker compose -p orc-micha-local \
  -f docker/rocketchat.compose.yml \
  -f /tmp/orc-micha-local.override.yml up -d

docker compose -p orc-micha-local \
  -f docker/rocketchat.compose.yml ps
```

Wait until `mongodb` and `rocketchat` are healthy, then check Rocket.Chat:

```bash
curl --fail --silent --show-error http://127.0.0.1:3300/api/info
```

Use a previously unused Compose project name if `orc-micha-local` already contains data you want to keep. Use that same name in every subsequent Compose command.

## 6. Start the status-list proxy

In a new terminal, from the client repository:

```bash
node scripts/tasra-status-proxy.mjs
```

Leave this terminal running. The proxy listens on `127.0.0.1:4403` and serves only the signed status-list route. Wait until the gateway is running before checking that route.

## 7. Start ngrok

In another terminal:

```bash
ngrok http http://127.0.0.1:4403 --inspect=false --log=stdout
```

Leave ngrok running. Copy the HTTPS origin it prints, such as `https://your-assigned-name.ngrok-free.dev`. Point this tunnel at `4403`; do not point it at the client or gateway ports. Use your free account's assigned domain exclusively for this setup while testing.

## 8. Create the gateway configuration

From the gateway repository, set `NGROK_ORIGIN` to the HTTPS origin from step 7:

```bash
export NGROK_ORIGIN='https://YOUR_ASSIGNED_DOMAIN.ngrok-free.dev'

node <<'NODE'
const fs = require('node:fs');
const { randomBytes } = require('node:crypto');
const { createRequire } = require('node:module');
const { parseEnv } = require('node:util');
const sdk = createRequire(process.cwd() + '/apps/gateway/package.json');
const { createIdentity } = sdk('@t3foundry/tasra-sdk/app');
const { hexToBytes } = sdk('@t3foundry/tasra-sdk');
const issuer = parseEnv(fs.readFileSync('../open-rocket-chat-client/.env.tasra-issuer', 'utf8'));
if (!/^0x[0-9a-fA-F]{64}$/.test(issuer.TASRA_ISSUER_SEED ?? '')) {
  throw new Error('The approved development issuer file is missing a valid seed');
}
const identity = createIdentity({ seed: hexToBytes(issuer.TASRA_ISSUER_SEED) });
const expected = 'did:jwk:eyJrdHkiOiJPS1AiLCJjcnYiOiJFZDI1NTE5IiwieCI6Ik5MZzRDOEIzeWZnM3BNbTJMMFpIZGNhSkdnbVZqU0ZFbmprRWJ0YWo3VkEifQ';
try {
  if (identity.did !== expected) throw new Error('This issuer does not match the development slot');
} finally {
  identity.destroy();
}
const origin = new URL(process.env.NGROK_ORIGIN);
if (origin.protocol !== 'https:') throw new Error('Use the HTTPS origin from ngrok');
const env = parseEnv(fs.readFileSync('apps/gateway/.env.example', 'utf8'));
Object.assign(env, {
  ROCKETCHAT_SERVERS: 'http://127.0.0.1:3300',
  HOST: '127.0.0.1',
  PORT: '4400',
  CORS_ORIGINS: 'http://127.0.0.1:5273',
  LOG_LEVEL: 'info',
  SESSION_COOKIE_NAME: 'orc_micha_local',
  SESSION_SECRET: randomBytes(48).toString('base64'),
  TASRA_ISSUER_SEED: issuer.TASRA_ISSUER_SEED,
  TASRA_STATUS_LIST_URL: origin.origin + '/api/v1/tasra/status/document-reader',
});
fs.writeFileSync('apps/gateway/.env.micha-local',
  Object.entries(env).map(([key, value]) => `${key}='${value}'`).join('\n') + '\n',
  { mode: 0o600, flag: 'wx' });
NODE
```

Keep the generated file for subsequent starts. Do not overwrite it by rerunning this step. Remove conflicting `TASRA_*`, `PORT`, or session settings exported in your terminal before starting the gateway.

## 9. Start the gateway and check the public status list

From the gateway repository:

```bash
node --env-file=apps/gateway/.env.micha-local apps/gateway/dist/main.js
```

Leave this terminal running. In another terminal, replace the domain below with your ngrok domain and check both routes:

```bash
curl --fail --silent --show-error http://127.0.0.1:4400/api/v1/health
curl --fail --silent --show-error \
  'https://YOUR_ASSIGNED_DOMAIN.ngrok-free.dev/api/v1/tasra/status/document-reader'
```

Continue when the first response is `{"status":"ok"}` and the second is a compact JWT beginning with `eyJ`. Resolve any HTML response, login challenge, or HTTP error before proceeding.

## 10. Start the client

From the client's `apps/web` directory:

```bash
VITE_GATEWAY_URL=http://127.0.0.1:4400 \
VITE_TASRA_NETWORK_MANIFEST= \
VITE_TASRA_AGENT_PROFILE= \
VITE_TASRA_SNAPSHOT_HOSTS= \
VITE_TASRA_VERIFIER_POLICY= \
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5273 --strictPort
```

Leave this terminal running. Open **http://127.0.0.1:5273** in a fresh browser profile or private window. Use this exact hostname and port throughout the test.

## 11. Create the single Tasra channel

Sign in with username `admin` and password `admin-password-123`. Wait for **Connected** in the sidebar.

Create one ordinary public channel with:

- **Name:** `tasra-local`
- **Description:** `tasra:0xd12a952616f9eb1fb6d9ea1350774540d1a2519ae44417438a36a1f69a4ec58a`
- **Encrypted:** leave Rocket.Chat's built-in switch off.

Open the room menu for the `Rocket.Cat` welcome conversation and choose **Hide**, leaving only `tasra-local` visible. Open `tasra-local` and wait for its Tasra public key to load before sending.

## 12. Verify decryption

Send `Hello Micha - Tasra is working locally.` through the message composer. Open a second fresh browser profile or private window, sign in, and open `tasra-local`.

Confirm that the second session displays the plaintext message without a decryption error. Send a reply from that session and confirm it arrives in the first. Keep the gateway, client, proxy, and ngrok running while using Tasra.

## 13. Stop and restart the same instance

Stop the four foreground processes with Ctrl-C in their terminals. From the gateway repository, stop the database containers without deleting their volume:

```bash
docker compose -p orc-micha-local -f docker/rocketchat.compose.yml stop
```

To resume, recreate the temporary Compose override if it no longer exists, run the Compose `up -d` command from step 5, and repeat steps 6, 7, 9, and 10. Reuse `.env.micha-local` and the existing `tasra-local` channel.

If ngrok gives you a different HTTPS origin, update only `TASRA_STATUS_LIST_URL` in `.env.micha-local`, restart the gateway, and sign in again. Keep the issuer seed unchanged.
