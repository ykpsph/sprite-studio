import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { handleBrief, handleGenerate, handleQa, handleVariants } from './spriteBackend.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

const app = express();
app.use(express.json({ limit: '12mb' }));

app.post('/api/sprite/brief', async (req, res) => {
  const result = await handleBrief(req.body ?? {});
  return res.status(result.status).json(result.body);
});

app.post('/api/sprite/generate', async (req, res) => {
  const result = await handleGenerate(req.body ?? {});
  return res.status(result.status).json(result.body);
});

app.post('/api/sprite/qa', async (req, res) => {
  const result = await handleQa(req.body ?? {});
  return res.status(result.status).json(result.body);
});

app.post('/api/sprite/variants', async (req, res) => {
  const result = await handleVariants(req.body ?? {});
  return res.status(result.status).json(result.body);
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sprite Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Sprite Studio server:', err);
  process.exit(1);
});
