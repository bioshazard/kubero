# Single-account OIDC

Register a confidential client with an HTTPS callback at
`https://<dashboard>/api/auth/oidc/callback`. Enable the authorization code flow,
PKCE S256, client_secret_basic, and scopes `openid profile email`. Restrict the
client to the intended account at the identity provider. Use an issuer that
controls usernames and never reassigns the allowed username.

Set all five server environment variables to enable automatic sign-in.

* `OIDC_ISSUER` is the HTTPS issuer URL for discovery.
* `OIDC_CLIENT_ID` identifies the registered client.
* `OIDC_CLIENT_SECRET` comes from a secret store.
* `OIDC_REDIRECT_URI` is the exact registered callback URL.
* `OIDC_USERNAME` must match both UserInfo's `preferred_username` and an
  existing active Kubero username. That account supplies the permissions.

The browser must reach the dashboard over HTTPS. Keep TLS verification enabled
on the server. Use `/login?local=1` to skip automatic sign-in for recovery
when local auth is enabled. Signing out clears the Kubero session only.

This flow is independent of the generic OAuth2 configuration. It does not
create users or map external groups to Kubero roles.
