-- Keep password hashing off the CPU-constrained Cloudflare Worker.
-- pgcrypto's crypt()/gen_salt() retain standard bcrypt hash compatibility.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
