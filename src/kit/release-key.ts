/**
 * The key that signs the list of a release's programs (SHA256SUMS), as both installers pin it: an Ed25519 public key in its
 * DER form, base64. Only its public half lives here. scripts/pin-release-key.ts writes all three places at once, and
 * tests/kit-pack.test.ts holds them to each other. It is never downloaded: whoever could replace a program could replace that too.
 */
export const RELEASE_KEY = "MCowBQYDK2VwAyEAoeoLzC8fs/bb5EjXzee7Dgc/nC+Ygxc0nnapscwgfyg=";
