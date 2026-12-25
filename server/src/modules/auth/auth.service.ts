import { Injectable } from '@nestjs/common';
import type { PublicUser } from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { UsersService } from '../users/users.service.js';
import { TokenService } from './token.service.js';

export interface Session {
  user: PublicUser;
  access: string;
  refresh: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly tokens: TokenService,
  ) {}

  /** `email` must already be normalized. FR-01. */
  async register(email: string, password: string): Promise<Session> {
    return this.issue(await this.users.create(email, password));
  }

  /** FR-02. Unknown email and wrong password are indistinguishable. */
  async login(email: string, password: string): Promise<Session> {
    const user = await this.users.verifyCredentials(email, password);
    if (!user)
      throw new ApiException(401, { code: 'AUTH_INVALID_CREDENTIALS' });
    return this.issue(user);
  }

  /**
   * Sliding refresh (ADR-0004): a valid refresh token for a user that still
   * exists yields a brand-new pair. Any failure is AUTH_REFRESH_INVALID.
   */
  async refresh(refreshToken: string | undefined): Promise<Session> {
    const verified = refreshToken
      ? await this.tokens.verifyRefresh(refreshToken)
      : null;
    const user = verified ? await this.users.findById(verified.userId) : null;
    if (!user) throw new ApiException(401, { code: 'AUTH_REFRESH_INVALID' });
    return this.issue(user);
  }

  /** The current user; a token outliving its user row is unauthenticated. */
  async me(userId: string): Promise<PublicUser> {
    const user = await this.users.findById(userId);
    if (!user) throw new ApiException(401, { code: 'UNAUTHENTICATED' });
    return user;
  }

  private async issue(user: PublicUser): Promise<Session> {
    const [access, refresh] = await Promise.all([
      this.tokens.signAccess(user.id),
      this.tokens.signRefresh(user.id),
    ]);
    return { user, access, refresh };
  }
}
