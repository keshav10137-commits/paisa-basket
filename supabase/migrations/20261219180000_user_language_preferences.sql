-- Store per-user language preferences in Supabase PostgreSQL with strict RLS
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  locale TEXT NOT NULL DEFAULT 'en' CHECK (
    locale IN ('en', 'hi', 'te', 'ta', 'kn', 'ml', 'bn', 'mr', 'es', 'fr', 'de')
  ),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own language preference" ON public.user_preferences;
CREATE POLICY "Users can read own language preference"
  ON public.user_preferences
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own language preference" ON public.user_preferences;
CREATE POLICY "Users can insert own language preference"
  ON public.user_preferences
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own language preference" ON public.user_preferences;
CREATE POLICY "Users can update own language preference"
  ON public.user_preferences
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
