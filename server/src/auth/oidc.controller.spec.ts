import type { Request, Response } from 'express';
import type { AuthService } from './auth.service';
import { OidcController } from './oidc.controller';
import * as client from 'openid-client';

jest.mock('openid-client', () => ({
  ClientSecretBasic: jest.fn(),
  discovery: jest.fn().mockResolvedValue({}),
  authorizationCodeGrant: jest.fn(),
  fetchUserInfo: jest.fn(),
}));

describe('OIDC callback', () => {
  const original = process.env;
  const loginOAuth2 = jest.fn().mockResolvedValue('session');
  const res = {
    cookie: jest.fn(),
    clearCookie: jest.fn(),
    redirect: jest.fn(),
  };
  const callback = (cookie = '__Host-kubero-oidc=state.nonce.verifier') =>
    new OidcController({ loginOAuth2 } as unknown as AuthService).callback(
      {
        headers: { cookie },
        originalUrl: '/callback?state=state&code=code',
      } as Request,
      res as unknown as Response,
    );

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...original,
      OIDC_ISSUER: 'https://issuer.example',
      OIDC_REDIRECT_URI: 'https://app.example/api/auth/oidc/callback',
      OIDC_USERNAME: 'owner',
    };
    (client.authorizationCodeGrant as jest.Mock).mockResolvedValue({
      access_token: 'access',
      claims: () => ({ sub: 'id' }),
    });
  });

  afterEach(() => {
    process.env = original;
  });

  it('binds the code to the browser and userinfo to the ID token subject', async () => {
    (client.fetchUserInfo as jest.Mock).mockResolvedValue({
      preferred_username: 'owner',
      sub: 'id',
    });
    await callback();
    expect(client.authorizationCodeGrant).toHaveBeenCalledWith(
      {},
      new URL(
        'https://app.example/api/auth/oidc/callback?state=state&code=code',
      ),
      {
        expectedState: 'state',
        expectedNonce: 'nonce',
        pkceCodeVerifier: 'verifier',
        idTokenExpected: true,
      },
    );
    expect(client.fetchUserInfo).toHaveBeenCalledWith({}, 'access', 'id');
    expect(loginOAuth2).toHaveBeenCalledWith(
      expect.objectContaining({ username: 'owner', provider: 'oidc' }),
    );
    expect(res.cookie).toHaveBeenCalledWith(
      'kubero.JWT_TOKEN',
      'session',
      expect.objectContaining({ secure: true }),
    );
    expect(res.redirect).toHaveBeenCalledWith('/');
  });

  it('rejects a missing browser transaction before exchanging the code', async () => {
    await callback('');
    expect(client.authorizationCodeGrant).not.toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith('/login?error=oidc');
  });

  it('rejects a different username even when the email matches', async () => {
    (client.fetchUserInfo as jest.Mock).mockResolvedValue({
      preferred_username: 'other',
      email: 'owner',
    });
    await callback();
    expect(loginOAuth2).not.toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith('/login?error=oidc');
  });
});
