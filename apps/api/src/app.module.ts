import { Module } from '@nestjs/common';
import { DbService } from './common/db.service.js';
import { QueueService } from './common/queue.service.js';
import { RedisService } from './common/redis.service.js';
import { StorageService } from './common/storage.service.js';
import { AdminTenantsController } from './modules/admin-tenants.controller.js';
import { AiController } from './modules/ai.controller.js';
import { AuthController } from './modules/auth.controller.js';
import { NotificationsController } from './modules/notifications.controller.js';
import { RunsController } from './modules/runs.controller.js';
import { TaskTypesController } from './modules/task-types.controller.js';
import { TasksController } from './modules/tasks.controller.js';
import { TenantController } from './modules/tenant.controller.js';
import { TriggersController } from './modules/triggers.controller.js';
import { WorkflowsController } from './modules/workflows.controller.js';

@Module({
  controllers: [
    AuthController,
    AdminTenantsController,
    TenantController,
    TaskTypesController,
    WorkflowsController,
    TriggersController,
    RunsController,
    TasksController,
    NotificationsController,
    AiController,
  ],
  providers: [DbService, RedisService, QueueService, StorageService],
})
export class AppModule {}
