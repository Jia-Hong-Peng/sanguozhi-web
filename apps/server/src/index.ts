import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { balance } from '@sgz/data';
import { buildApp } from './app';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../../..');

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const dbPath = process.env.DB_PATH ?? resolve(root, 'data/game.sqlite');
const speed = Number(process.env.GAME_SPEED ?? 1);
if (![1, 2, 5].includes(speed)) {
  console.warn(`GAME_SPEED=${speed} 不是 1 / 2 / 5,仍然使用。`);
}

const { app } = await buildApp({
  dbPath,
  config: { ...balance, gameSpeed: speed },
  webDist: resolve(root, 'apps/web/dist'),
  logger: true,
  npc: process.env.NPC !== '0',
  encounters: process.env.ENCOUNTERS !== '0',
  approaches: process.env.APPROACHES !== '0',
  trustProxy: process.env.TRUST_PROXY === '1',
  authRateLimit: process.env.AUTH_RATE_LIMIT === '0' ? undefined : { loginPerMinute: Number(process.env.LOGIN_PER_MINUTE ?? 20), registerPerHour: Number(process.env.REGISTER_PER_HOUR ?? 10) },
});

await app.listen({ port, host });
console.log(`三國志WEB 伺服器已啟動:http://${host}:${port}(遊戲速度 ×${speed})`);
