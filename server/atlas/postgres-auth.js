const {
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
} = require("node:crypto");
const { promisify } = require("node:util");
const { AtlasError, text } = require("./validation");

const deriveKey = promisify(scrypt);
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const USER_ROLES = new Set(["editor", "reviewer", "publisher", "reader"]);
const hashToken = (token) => createHash("sha256").update(token).digest("hex");

function createPostgresAuth(client) {
  return {
    async addUser(username, password, role = "publisher") {
      text(username, "Username", 100);
      text(password, "Password", 200);
      if (password.length < 12)
        throw new AtlasError("Use a password of at least 12 characters");
      if (!USER_ROLES.has(role)) throw new AtlasError("Invalid user role");
      const salt = randomBytes(16).toString("hex");
      const hash = (await deriveKey(password, salt, 64)).toString("hex");
      const result = await client.query(
        "INSERT INTO atlas.users (username, role, salt, hash) VALUES ($1, $2, $3, $4) ON CONFLICT (username) DO NOTHING",
        [username, role, salt, hash],
      );
      if (result.rowCount === 0)
        throw new AtlasError(
          "This account already exists. Use a different username.",
          409,
          "account_exists",
        );
    },

    async login(username, password) {
      text(username, "Username", 100);
      text(password, "Password", 200);
      const {
        rows: [user],
      } = await client.query(
        "SELECT role, salt, hash FROM atlas.users WHERE username = $1",
        [username],
      );
      const supplied = await deriveKey(
        password,
        user?.salt || "invalid-user",
        64,
      );
      const expected = user ? Buffer.from(user.hash, "hex") : Buffer.alloc(64);
      const matches =
        expected.length === supplied.length &&
        timingSafeEqual(supplied, expected);
      if (!user || !matches)
        throw new AtlasError(
          "Incorrect account or password",
          401,
          "unauthorized",
        );

      const now = Date.now();
      const token = randomBytes(32).toString("base64url");
      await client.query("DELETE FROM atlas.sessions WHERE expires_at <= $1", [
        now,
      ]);
      await client.query(
        "INSERT INTO atlas.sessions (token_hash, username, expires_at) VALUES ($1, $2, $3)",
        [hashToken(token), username, now + SESSION_TTL_MS],
      );
      return { token, user: { username, role: user.role } };
    },

    async authenticate(token) {
      if (!token) return null;
      const { rows } = await client.query(
        "SELECT u.username, u.role FROM atlas.sessions AS s JOIN atlas.users AS u USING (username) WHERE s.token_hash = $1 AND s.expires_at > $2",
        [hashToken(token), Date.now()],
      );
      return rows[0] || null;
    },

    async logout(token) {
      if (token)
        await client.query("DELETE FROM atlas.sessions WHERE token_hash = $1", [
          hashToken(token),
        ]);
    },
  };
}

module.exports = { createPostgresAuth };
