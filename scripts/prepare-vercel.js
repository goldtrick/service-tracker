import { cp, mkdir, rm } from 'node:fs/promises';

// Vercel serves public/ via its CDN. The local Express server still uses client/dist/.
await rm('public', { recursive: true, force: true });
await mkdir('public', { recursive: true });
await cp('client/dist', 'public', { recursive: true });
