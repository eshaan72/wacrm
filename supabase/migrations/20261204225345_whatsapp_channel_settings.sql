
-- ============================================================
-- Fashion Bay CRM - WhatsApp Channel Settings
-- Migration: 20261204225345
--
-- Stores the account-wide WhatsApp operating mode.
-- Existing API configurations remain untouched.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.whatsapp_channel_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  account_id uuid NOT NULL UNIQUE
    REFERENCES public.accounts(id) ON DELETE CASCADE,

  mode text NOT NULL DEFAULT 'manual'
    CHECK (mode IN ('manual', 'api')),

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Enable Row Level Security.
ALTER TABLE public.whatsapp_channel_settings
  ENABLE ROW LEVEL SECURITY;

-- Account members can read the channel setting.
DROP POLICY IF EXISTS whatsapp_channel_settings_select
  ON public.whatsapp_channel_settings;

CREATE POLICY whatsapp_channel_settings_select
  ON public.whatsapp_channel_settings
  FOR SELECT
  USING (public.is_account_member(account_id));

-- Only admins and owners can create settings.
DROP POLICY IF EXISTS whatsapp_channel_settings_insert
  ON public.whatsapp_channel_settings;

CREATE POLICY whatsapp_channel_settings_insert
  ON public.whatsapp_channel_settings
  FOR INSERT
  WITH CHECK (public.is_account_member(account_id, 'admin'));

-- Only admins and owners can change the mode.
DROP POLICY IF EXISTS whatsapp_channel_settings_update
  ON public.whatsapp_channel_settings;

CREATE POLICY whatsapp_channel_settings_update
  ON public.whatsapp_channel_settings
  FOR UPDATE
  USING (public.is_account_member(account_id, 'admin'))
  WITH CHECK (public.is_account_member(account_id, 'admin'));

-- Only admins and owners can delete the setting.
DROP POLICY IF EXISTS whatsapp_channel_settings_delete
  ON public.whatsapp_channel_settings;

CREATE POLICY whatsapp_channel_settings_delete
  ON public.whatsapp_channel_settings
  FOR DELETE
  USING (public.is_account_member(account_id, 'admin'));

-- Keep updated_at current.
CREATE OR REPLACE FUNCTION
  public.update_whatsapp_channel_settings_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS whatsapp_channel_settings_updated_at
  ON public.whatsapp_channel_settings;

CREATE TRIGGER whatsapp_channel_settings_updated_at
  BEFORE UPDATE ON public.whatsapp_channel_settings
  FOR EACH ROW
  EXECUTE FUNCTION
    public.update_whatsapp_channel_settings_updated_at();

-- Create a setting for every existing account.
-- Accounts with existing WhatsApp credentials retain API mode.
INSERT INTO public.whatsapp_channel_settings (account_id, mode)
SELECT
  a.id,
  CASE
    WHEN EXISTS (
      SELECT 1
      FROM public.whatsapp_config wc
      WHERE wc.account_id = a.id
    )
    THEN 'api'
    ELSE 'manual'
  END
FROM public.accounts a
ON CONFLICT (account_id) DO NOTHING;

-- Automatically create Manual Mode settings for future accounts.
CREATE OR REPLACE FUNCTION
  public.create_default_whatsapp_channel_settings()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.whatsapp_channel_settings (account_id, mode)
  VALUES (NEW.id, 'manual')
  ON CONFLICT (account_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS accounts_create_whatsapp_channel_settings
  ON public.accounts;

CREATE TRIGGER accounts_create_whatsapp_channel_settings
  AFTER INSERT ON public.accounts
  FOR EACH ROW
  EXECUTE FUNCTION
    public.create_default_whatsapp_channel_settings();
