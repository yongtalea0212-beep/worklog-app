-- 0006_line_login_hardening.sql — close the LIFF login weakness.
--
-- Before: the LIFF page derived each LINE account's password in the browser
-- from the LINE userId (sha256 of a fixed prefix + userId), so anyone who knew
-- a LINE userId could sign in as that person.
-- Now: /api/auth/line verifies LINE's ID token on the server and issues a
-- one-time login token; passwords are random and never derived.
--
-- This migration invalidates every existing derivable password immediately
-- (users simply sign in again through LINE) and records the LINE id in
-- app_metadata, which users cannot edit. No user, profile or work data is
-- changed or deleted.

-- pgcrypto lives in "extensions" on Supabase, "public" elsewhere.
set search_path = public, extensions;

update auth.users
   set encrypted_password = crypt(encode(gen_random_bytes(32), 'base64'), gen_salt('bf')),
       raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                           || jsonb_build_object('line_user_id', 'U' || substring(lower(email) from '^line_u([0-9a-f]{32})@line\.stayscape\.app$'))
 where lower(email) ~ '^line_u[0-9a-f]{32}@line\.stayscape\.app$';

-- Existing sessions keep working until they expire; refresh tokens issued
-- under the old weak password are revoked so a stolen session can't be renewed.
delete from auth.refresh_tokens
 where user_id in (select id::text from auth.users where lower(email) ~ '^line_u[0-9a-f]{32}@line\.stayscape\.app$')
   and created_at < now();
