import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../src/app.js';
import { LocalPrivateFileStorage } from '../../src/utils/storage.js';
import {
  DeterministicTestEmbeddingService,
  InMemoryTestDatabase,
  TestGeminiService,
} from './test-harness.js';

/**
 * Starts the real DocuMind Express API with real AuthService (bcrypt+JWT+CSRF),
 * real PdfJsExtractor, real chunkPdfPages, real LocalPrivateFileStorage, and real RagService
 * backed by an ephemeral test store so Playwright can execute the complete 13-step E2E user journey
 * without requiring Docker or external API credits.
 */
async function main() {
  const port = Number(process.env.E2E_BACKEND_PORT || 4050);
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3050';
  process.env.FRONTEND_URL = frontendUrl;

  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'documind-e2e-'));
  const db = new InMemoryTestDatabase();
  const app = createApp({
    userRepo: db.userRepo,
    documentRepo: db.documentRepo,
    chunkRepo: db.chunkRepo,
    conversationRepo: db.conversationRepo,
    storage: new LocalPrivateFileStorage(storageDir),
    embeddingService: new DeterministicTestEmbeddingService(),
    geminiService: new TestGeminiService(),
    healthCheck: async () => ({ connected: true, pgvectorEnabled: true }),
    awaitDocumentProcessing: true,
    ragSimilarityThreshold: 0.12,
  });

  const server = app.listen(port, '127.0.0.1', () => {
    console.log(`E2E_BACKEND_READY:${port}`);
  });

  const cleanup = async () => {
    server.close();
    await fs.rm(storageDir, { recursive: true, force: true }).catch(() => undefined);
    process.exit(0);
  };

  process.on('SIGINT', () => void cleanup());
  process.on('SIGTERM', () => void cleanup());
}

void main();
