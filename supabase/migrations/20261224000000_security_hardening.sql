-- Security hardening: OTP records must never be readable or writable by client roles.
-- Edge Functions use the service_role key and remain able to manage OTP records.
DROP POLICY IF EXISTS "Users can view own OTP records" ON public.otp_verifications;
DROP POLICY IF EXISTS "Users can create own OTP records" ON public.otp_verifications;
DROP POLICY IF EXISTS "Users can update own OTP records" ON public.otp_verifications;
REVOKE ALL ON TABLE public.otp_verifications FROM anon, authenticated;
GRANT ALL ON TABLE public.otp_verifications TO service_role;

-- Prevent authenticated users from probing another user's role membership through RPC.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    (_user_id = auth.uid() OR auth.role() = 'service_role')
    AND EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_id = _user_id AND role = _role
    );
$$;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

-- Defense in depth: only authenticated requests may invoke OTP endpoints.
