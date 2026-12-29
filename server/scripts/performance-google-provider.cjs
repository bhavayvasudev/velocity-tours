// Isolated benchmark only: signed OIDC fixture tokens, never real credentials.
// Uses the production OIDC verifier, PKCE, state, nonce, account association,
// session rotation and authorization middleware against the disposable DB.
const { createGoogleProvider } = require('../services/googleIdentity');

async function createBenchmarkGoogleProvider(config, user) {
  const jose = await import('jose');
  const oidc = await import('openid-client');
  const { privateKey, publicKey } = await jose.generateKeyPair('RS256');
  const jwk = { ...await jose.exportJWK(publicKey), kid: 'benchmark', use: 'sig', alg: 'RS256' };
  const codes = new Map();
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const provider = createGoogleProvider(config, async (input, options) => {
    const url = new URL(typeof input === 'string' ? input : input.url || input.href);
    if (url.pathname.includes('.well-known')) return json({ issuer: 'https://accounts.google.com',
      authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth', token_endpoint: 'https://oauth2.googleapis.com/token',
      jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs', response_types_supported: ['code'], subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['client_secret_post'] });
    if (url.pathname.endsWith('/certs')) return json({ keys: [jwk] });
    if (url.pathname === '/token') {
      const params = new URLSearchParams(options.body);
      const entry = codes.get(params.get('code'));
      codes.delete(params.get('code'));
      if (!entry || await oidc.calculatePKCECodeChallenge(params.get('code_verifier') || '') !== entry.challenge) return json({ error: 'invalid_grant' }, 400);
      const token = await new jose.SignJWT({ email: user.email, email_verified: true, name: user.name, nonce: entry.nonce })
        .setProtectedHeader({ alg: 'RS256', kid: 'benchmark' }).setSubject(user.googleId).setIssuer('https://accounts.google.com')
        .setAudience(config.clientId).setIssuedAt().setExpirationTime('5m').sign(privateKey);
      return json({ access_token: 'benchmark-only', token_type: 'Bearer', expires_in: 300, id_token: token });
    }
    throw new Error('Unexpected benchmark provider endpoint');
  });
  return { provider, callback(location) {
    const url = new URL(location);
    const code = oidc.randomState();
    codes.set(code, { nonce: url.searchParams.get('nonce'), challenge: url.searchParams.get('code_challenge') });
    return `${config.redirectUri}?${new URLSearchParams({ code, state: url.searchParams.get('state') })}`;
  } };
}
module.exports = { createBenchmarkGoogleProvider };
