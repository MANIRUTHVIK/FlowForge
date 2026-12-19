import { Controller, Get, Inject, NotFoundException, Param, Patch, UseGuards } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { notifications } from '@flowforge/database';
import { ok } from '@flowforge/shared';
import { CurrentUser, JwtAuthGuard, TenantUserGuard, type AuthPrincipal } from '../common/auth.guards.js';
import { DbService } from '../common/db.service.js';

@Controller('api/v1/notifications')
@UseGuards(JwtAuthGuard, TenantUserGuard)
export class NotificationsController {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  @Get()
  async list(@CurrentUser() user: AuthPrincipal) {
    const rows = await this.db.withTenant(user.tenantId!, async (tx) =>
      tx
        .select()
        .from(notifications)
        .where(eq(notifications.userId, user.userId))
        .orderBy(desc(notifications.createdAt))
        .limit(50),
    );
    return ok(rows);
  }

  @Patch(':id/read')
  async markRead(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    const updated = await this.db.withTenant(user.tenantId!, async (tx) => {
      const [row] = await tx
        .update(notifications)
        .set({ isRead: true })
        .where(and(eq(notifications.id, id), eq(notifications.userId, user.userId)))
        .returning();
      if (!row) throw new NotFoundException('Notification not found');
      return row;
    });
    return ok(updated);
  }
}
