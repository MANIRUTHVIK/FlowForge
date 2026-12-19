import { Body, Controller, Get, Inject, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import argon2 from 'argon2';
import { and, eq } from 'drizzle-orm';
import { LoginDtoSchema, type LoginDto } from '@flowforge/contracts';
import { platformAdmins, tenants, users } from '@flowforge/database';
import { ok } from '@flowforge/shared';
import { CurrentUser, JwtAuthGuard, signAuthToken, type AuthPrincipal } from '../common/auth.guards.js';
import { DbService } from '../common/db.service.js';
import { ZodValidationPipe } from '../common/zod.pipe.js';

@Controller('api/v1/auth')
export class AuthController {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  @Post('login')
  async login(@Body(new ZodValidationPipe(LoginDtoSchema)) body: LoginDto) {
    // 1. Check Platform Super Admin first (when no tenantSlug is forced)
    if (!body.tenantSlug) {
      const [admin] = await this.db.adminDb
        .select()
        .from(platformAdmins)
        .where(eq(platformAdmins.email, body.email))
        .limit(1);

      if (admin && (await argon2.verify(admin.passwordHash, body.password))) {
        const token = signAuthToken({
          kind: 'super_admin',
          userId: admin.id,
          email: admin.email,
        });
        return ok({
          token,
          user: { id: admin.id, email: admin.email, name: admin.name, kind: 'super_admin' },
        });
      }
    }

    // 2. Otherwise authenticate tenant user via adminDb lookup + Argon2 verification
    const rows = await this.db.adminDb
      .select({
        userId: users.id,
        tenantId: users.tenantId,
        email: users.email,
        name: users.name,
        passwordHash: users.passwordHash,
        role: users.role,
        isActive: users.isActive,
        tenantSlug: tenants.slug,
        tenantName: tenants.name,
        tenantStatus: tenants.status,
      })
      .from(users)
      .innerJoin(tenants, eq(tenants.id, users.tenantId))
      .where(
        body.tenantSlug
          ? and(eq(users.email, body.email), eq(tenants.slug, body.tenantSlug))
          : eq(users.email, body.email),
      )
      .limit(1);

    const user = rows[0];
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials or inactive user');
    }
    if (user.tenantStatus === 'SUSPENDED') {
      throw new UnauthorizedException('Tenant is suspended');
    }

    const valid = await argon2.verify(user.passwordHash, body.password);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const token = signAuthToken({
      kind: 'tenant_user',
      userId: user.userId,
      email: user.email,
      tenantId: user.tenantId,
      role: user.role,
    });

    return ok({
      token,
      user: {
        id: user.userId,
        email: user.email,
        name: user.name,
        role: user.role,
        tenantId: user.tenantId,
        tenantSlug: user.tenantSlug,
        tenantName: user.tenantName,
      },
    });
  }

  @Post('super-admin/login')
  async superAdminLogin(@Body(new ZodValidationPipe(LoginDtoSchema)) body: LoginDto) {
    const [admin] = await this.db.adminDb
      .select()
      .from(platformAdmins)
      .where(eq(platformAdmins.email, body.email))
      .limit(1);

    if (!admin) {
      throw new UnauthorizedException('Invalid super admin credentials');
    }

    const valid = await argon2.verify(admin.passwordHash, body.password);
    if (!valid) {
      throw new UnauthorizedException('Invalid super admin credentials');
    }

    const token = signAuthToken({
      kind: 'super_admin',
      userId: admin.id,
      email: admin.email,
    });

    return ok({
      token,
      user: { id: admin.id, email: admin.email, name: admin.name, kind: 'super_admin' },
    });
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() principal: AuthPrincipal) {
    return ok(principal);
  }
}
