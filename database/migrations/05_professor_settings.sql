-- Migration 05: Cloud Professor Settings Table (Cross-Device Sync)
CREATE TABLE IF NOT EXISTS public."ProfessorSettings" (
    "Email" TEXT PRIMARY KEY,
    "IpCameraUrl" TEXT DEFAULT '',
    "EmailEnabled" BOOLEAN DEFAULT FALSE,
    "SmsEnabled" BOOLEAN DEFAULT FALSE,
    "UpdatedAt" TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public."ProfessorSettings" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Deny anon access" ON public."ProfessorSettings";
CREATE POLICY "Deny anon access" ON public."ProfessorSettings" FOR ALL TO anon USING (false);

DROP POLICY IF EXISTS "Service role full access" ON public."ProfessorSettings";
CREATE POLICY "Service role full access" ON public."ProfessorSettings" FOR ALL TO service_role USING (true) WITH CHECK (true);
