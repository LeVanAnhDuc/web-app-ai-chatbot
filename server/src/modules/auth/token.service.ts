import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ENV } from '../../config/env.token.js';
import type { Env } from '../../config/env.js';

export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 30 * 24 * 3600;

const ALGORITHM = 'HS256';
const REFRESH_TYP = 'refresh';

interface TokenPayload {
  sub?: unknown;
  typ?: unknown;
}

/**
 * Access and refresh tokens use different secrets AND a `typ` claim (ADR-0004,
 * invariant #13): a refresh token can never be accepted as an access token.
 * Verify methods never throw - any failure is `null`.
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  signAccess(userId: string): Promise<string> {
    return this.jwt.signAsync(
      { sub: userId },
      {
        secret: this.env.JWT_ACCESS_SECRET,
        algorithm: ALGORITHM,
        expiresIn: ACCESS_TTL_SECONDS,
      },
    );
  }

  signRefresh(userId: string): Promise<string> {
    return this.jwt.signAsync(
      { sub: userId, typ: REFRESH_TYP },
      {
        secret: this.env.JWT_REFRESH_SECRET,
        algorithm: ALGORITHM,
        expiresIn: REFRESH_TTL_SECONDS,
      },
    );
  }

  async verifyAccess(token: string): Promise<{ userId: string } | null> {
    const payload = await this.verify(token, this.env.JWT_ACCESS_SECRET);
    if (!payload || payload.typ !== undefined) return null;
    return toResult(payload);
  }

  async verifyRefresh(token: string): Promise<{ userId: string } | null> {
    const payload = await this.verify(token, this.env.JWT_REFRESH_SECRET);
    if (!payload || payload.typ !== REFRESH_TYP) return null;
    return toResult(payload);
  }

  private async verify(
    token: string,
    secret: string,
  ): Promise<TokenPayload | null> {
    try {
      return await this.jwt.verifyAsync<TokenPayload>(token, {
        secret,
        algorithms: [ALGORITHM],
      });
    } catch {
      return null;
    }
  }
}

function toResult(payload: TokenPayload): { userId: string } | null {
  return typeof payload.sub === 'string' && payload.sub.length > 0
    ? { userId: payload.sub }
    : null;
}
