import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { AuthController } from './controllers/auth.controller.js';
import { ChatController } from './controllers/chat.controller.js';
import { DocumentController } from './controllers/document.controller.js';
import type { HealthCheckFn } from './controllers/health.controller.js';
import { createAuthMiddleware } from './middleware/auth.middleware.js';
import { csrfProtection } from './middleware/csrf.middleware.js';
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js';
import { generalRateLimiter } from './middleware/rateLimit.middleware.js';
import { PrismaChunkRepository } from './repositories/chunk.repository.js';
import { PrismaConversationRepository } from './repositories/conversation.repository.js';
import { PrismaDocumentRepository } from './repositories/document.repository.js';
import type {
  ChunkRepository,
  ConversationRepository,
  DocumentRepository,
  UserRepository,
} from './repositories/interfaces.js';
import { PrismaUserRepository } from './repositories/user.repository.js';
import { createAuthRoutes } from './routes/auth.routes.js';
import { createChatRoutes } from './routes/chat.routes.js';
import { createConversationRoutes } from './routes/conversation.routes.js';
import { createDocumentRoutes } from './routes/document.routes.js';
import { createHealthRoutes } from './routes/health.routes.js';
import { AuthService } from './services/auth.service.js';
import { DocumentService } from './services/document.service.js';
import { GeminiEmbeddingService, type EmbeddingProvider } from './services/embedding.service.js';
import { GeminiService, type TextGenerationProvider } from './services/gemini.service.js';
import { PdfJsExtractor, type PdfExtractor } from './services/pdf.service.js';
import { RagService } from './services/rag.service.js';
import { LocalPrivateFileStorage, type FileStorage } from './utils/storage.js';

export interface AppDependencies {
  userRepo?: UserRepository;
  documentRepo?: DocumentRepository;
  chunkRepo?: ChunkRepository;
  conversationRepo?: ConversationRepository;
  storage?: FileStorage;
  pdfExtractor?: PdfExtractor;
  embeddingService?: EmbeddingProvider;
  geminiService?: TextGenerationProvider;
  healthCheck?: HealthCheckFn;
  awaitDocumentProcessing?: boolean;
  ragSimilarityThreshold?: number;
}

export function createApp(deps: AppDependencies = {}): Express {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      // Cross-origin API (e.g. Vercel frontend -> Railway API) requires cross-origin CORP;
      // origin access remains strictly enforced by CORS allowlist + HttpOnly JWT + CSRF.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'no-referrer' },
    })
  );

  // Prevent proxies or shared caches from caching private API responses
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow server-to-server / curl / Supertest requests with no Origin header
        if (!origin) {
          callback(null, true);
          return;
        }
        const normalized = origin.replace(/\/$/, '');
        if (env.allowedOrigins.includes(normalized)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
      exposedHeaders: ['X-CSRF-Token'],
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(generalRateLimiter);
  app.use(csrfProtection);

  // Repositories
  const userRepo = deps.userRepo ?? new PrismaUserRepository();
  const documentRepo = deps.documentRepo ?? new PrismaDocumentRepository();
  const chunkRepo = deps.chunkRepo ?? new PrismaChunkRepository();
  const conversationRepo = deps.conversationRepo ?? new PrismaConversationRepository();

  // Infrastructure & AI Services
  const storage = deps.storage ?? new LocalPrivateFileStorage();
  const pdfExtractor = deps.pdfExtractor ?? new PdfJsExtractor();
  const embeddingService = deps.embeddingService ?? new GeminiEmbeddingService();
  const geminiService = deps.geminiService ?? new GeminiService();

  // Application Services
  const authService = new AuthService(userRepo);
  const documentService = new DocumentService(
    documentRepo,
    storage,
    pdfExtractor,
    embeddingService,
    { awaitProcessing: deps.awaitDocumentProcessing }
  );
  const ragService = new RagService(
    chunkRepo,
    documentRepo,
    conversationRepo,
    embeddingService,
    geminiService,
    { similarityThreshold: deps.ragSimilarityThreshold }
  );

  // Middleware & Controllers
  const requireAuth = createAuthMiddleware(userRepo);
  const authController = new AuthController(authService);
  const documentController = new DocumentController(documentService);
  const chatController = new ChatController(ragService, conversationRepo);

  // REST API Routes
  app.use('/api/health', createHealthRoutes(deps.healthCheck));
  app.use('/api/auth', createAuthRoutes(authController, requireAuth));
  app.use('/api/documents', createDocumentRoutes(documentController, requireAuth));
  app.use('/api/chat', createChatRoutes(chatController, requireAuth));
  app.use('/api/conversations', createConversationRoutes(chatController, requireAuth));

  // Error Handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
