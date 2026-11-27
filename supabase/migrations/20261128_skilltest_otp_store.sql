-- Supplemental migration: OTP store for serverless Next.js API routes
-- Run this in Supabase SQL Editor after the main 20261128_skilltest_schema.sql

CREATE TABLE IF NOT EXISTS public.st_otp_store (
  email       text PRIMARY KEY,
  code        text NOT NULL,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz DEFAULT now()
);

-- Service role only: no RLS needed (backend only)
ALTER TABLE public.st_otp_store DISABLE ROW LEVEL SECURITY;
