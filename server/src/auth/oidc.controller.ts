import { Controller, Get, Logger, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { parse } from 'cookie';
import type { Configuration } from 'openid-client';
import { AuthService } from './auth.service';
import { userInfoProfile } from './strategies/oauth2.strategy';

const transactionCookie = '__Host-kubero-oidc';
const cookieOptions = {
  secure: true,
  httpOnly: true,
  sameSite: 'lax',
  path: '/',
} as const;

@Controller('api/auth/oidc')
export class OidcController {
  private readonly logger = new Logger(OidcController.name);
  private readonly redirectUri = process.env.OIDC_REDIRECT_URI!;
  private configuration?: Configuration;

  constructor(private readonly auth: AuthService) {}

  private async provider() {
    const client = await import('openid-client');
    if (!this.configuration) {
      this.configuration = await client.discovery(
        new URL(process.env.OIDC_ISSUER!),
        process.env.OIDC_CLIENT_ID!,
        undefined,
        client.ClientSecretBasic(process.env.OIDC_CLIENT_SECRET!),
        { execute: [client.enableNonRepudiationChecks] },
      );
    }
    return { client, config: this.configuration };
  }

  @Get()
  async start(@Res() res: Response) {
    try {
      const { client, config } = await this.provider();
      const verifier = client.randomPKCECodeVerifier();
      const state = client.randomState();
      const nonce = client.randomNonce();
      const url = client.buildAuthorizationUrl(config, {
        redirect_uri: this.redirectUri,
        scope: 'openid profile email',
        response_type: 'code',
        code_challenge: await client.calculatePKCECodeChallenge(verifier),
        code_challenge_method: 'S256',
        state,
        nonce,
      });
      res.cookie(transactionCookie, [state, nonce, verifier].join('.'), {
        ...cookieOptions,
        maxAge: 300_000,
      });
      res.redirect(url.href);
    } catch {
      this.logger.warn('OIDC discovery failed');
      res.redirect('/login?error=oidc');
    }
  }

  @Get('callback')
  async callback(@Req() req: Request, @Res() res: Response) {
    const transaction = parse(req.headers.cookie ?? '')[transactionCookie];
    res.clearCookie(transactionCookie, cookieOptions);
    const [expectedState, expectedNonce, pkceCodeVerifier] =
      transaction?.split('.') ?? [];
    if (!expectedState || !expectedNonce || !pkceCodeVerifier) {
      return res.redirect('/login?error=oidc');
    }
    try {
      const { client, config } = await this.provider();
      const callback = new URL(this.redirectUri);
      callback.search = new URL(req.originalUrl, this.redirectUri).search;
      const tokens = await client.authorizationCodeGrant(config, callback, {
        expectedState,
        expectedNonce,
        pkceCodeVerifier,
        idTokenExpected: true,
      });
      const claims = await client.fetchUserInfo(
        config,
        tokens.access_token,
        tokens.claims()!.sub,
      );
      if (
        !claims.preferred_username ||
        claims.preferred_username !== process.env.OIDC_USERNAME
      ) {
        return res.redirect('/login?error=oidc');
      }
      const profile = userInfoProfile(claims);
      const token = await this.auth.loginOAuth2({
        ...profile,
        provider: 'oidc',
      });
      // Kubero's SPA reads the session token to authenticate API and socket requests.
      res.cookie('kubero.JWT_TOKEN', token, {
        secure: true,
        sameSite: 'lax',
        path: '/',
      });
      res.redirect('/');
    } catch {
      this.logger.warn('OIDC callback failed');
      res.redirect('/login?error=oidc');
    }
  }
}
