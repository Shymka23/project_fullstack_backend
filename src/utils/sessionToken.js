// Session tokens are randomBytes(30).toString('base64') in createSession.
// Cookie-parser can decode attacker-supplied JSON cookies into objects; never
// permit those values (or query operators) into MongoDB predicates.
export function isSessionToken(value) {
  return typeof value === 'string' && /^[A-Za-z0-9+/]{40}$/.test(value);
}
