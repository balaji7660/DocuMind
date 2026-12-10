import { Router } from 'express';
import { createHealthController, type HealthCheckFn } from '../controllers/health.controller.js';

export function createHealthRoutes(checkDb?: HealthCheckFn): Router {
  const router = Router();
  router.get('/', createHealthController(checkDb));
  return router;
}
