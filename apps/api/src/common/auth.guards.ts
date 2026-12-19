import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import jwt from 'jsonwebtoken';
import { tenants } from '@flowforge/database';
import { DbService } from './db.service.js';

export interface AuthPrincipal {
  kind: 'tenant_user' | 'super_admin';
  userId: string;
  email: string;
  tenantId?: string;
  role?: 'TENANT_ADMIN' | 'MEMBER';
}

export function getJwtSecret(): string {
  return process.env.JWT_SECRET ?? 'dev-flowforge-jwt-secret-change-in-prod';
}

export function signAuthToken(principal: AuthPrincipal): string {
  return jwt.sign(principal, getJwtSecret(), {
    expiresIn: (process.env.JWT_EXPIRES_IN ?? '7d') as jwt.SignOptions['expiresIn'],
  });
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const authHeader: string | undefined = req.headers?.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing Bearer token');
    }

    const token = authHeader.slice('Bearer '.length);
    let payload: AuthPrincipal;
    try {
      payload = jwt.verify(token, getJwtSecret()) as AuthPrincipal;
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }

    if (payload.kind === 'tenant_user') {
      if (!payload.tenantId) {
        throw new UnauthorizedException('Token missing tenantId');
      }
      const [tenant] = await this.db.adminDb
        .select({ status: tenants.status })
        .from(tenants)
        .where(eq(tenants.id, payload.tenantId))
        .limit(1);

      if (!tenant || tenant.status === 'SUSPENDED') {
        throw new ForbiddenException('Tenant is suspended or does not exist');
      }
    }

    req.user = payload;
    return true;
  }
}

@Injectable()
export class SuperAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const user = req.user as AuthPrincipal | undefined;
    if (!user || user.kind !== 'super_admin') {
      throw new ForbiddenException('Platform Super Admin access required');
    }
    return true;
  }
}

@Injectable()
export class TenantUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const user = req.user as AuthPrincipal | undefined;
    if (!user || user.kind !== 'tenant_user' || !user.tenantId) {
      throw new ForbiddenException('Tenant user session required');
    }
    return true;
  }
}

@Injectable()
export class TenantAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const user = req.user as AuthPrincipal | undefined;
    if (!user || user.kind !== 'tenant_user' || user.role !== 'TENANT_ADMIN') {
      throw new ForbiddenException('Tenant Admin role required');
    }
    return true;
  }
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthPrincipal => {
    const req = ctx.switchToHttp().getRequest();
    return req.user as AuthPrincipal;
  },
);
