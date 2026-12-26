import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.50.0";
import { Resend } from "https://esm.sh/resend@2.0.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const OTP_TTL_MINUTES = 10;
const SEND_WINDOW_MINUTES = 15;
const MAX_SENDS_PER_WINDOW = 3;

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("cf-connecting-ip") ??
    null;
  const userAgent = req.headers.get("user-agent") ?? null;

  const audit = async (
    userId: string | null,
    email: string | null,
    event: string,
    detail?: string,
  ) => {
    try {
      await supabase.from("otp_audit_log").insert({
        user_id: userId,
        email,
        event,
        detail: detail ?? null,
        ip_address: ip,
        user_agent: userAgent,
      });
    } catch (e) {
      console.error("audit insert failed", e);
    }
  };

  const jsonResponse = (body: unknown, status: number) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!resendApiKey) throw new Error("RESEND_API_KEY is not configured");

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      await audit(null, null, "send_unauthorized", "missing auth header");
      return jsonResponse({ error: "No authorization header" }, 401);
    }

    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);

    if (authError || !user) {
      await audit(null, null, "send_unauthorized", "invalid token");
      return jsonResponse({ error: "Invalid token" }, 401);
    }

    // Rate limit: count OTP send events in the recent window
    const windowStart = new Date(Date.now() - SEND_WINDOW_MINUTES * 60 * 1000).toISOString();
    const { count } = await supabase
      .from("otp_audit_log")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("event", "send_success")
      .gte("created_at", windowStart);

    if ((count ?? 0) >= MAX_SENDS_PER_WINDOW) {
      await audit(user.id, user.email ?? null, "send_rate_limited", `${count} in ${SEND_WINDOW_MINUTES}m`);
      return jsonResponse(
        { error: `Too many codes requested. Try again in ${SEND_WINDOW_MINUTES} minutes.` },
        429,
      );
    }

    // Generate cryptographically secure 6-digit OTP
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const code = (100000 + (buf[0] % 900000)).toString();
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

    // Invalidate any prior OTPs for this user
    await supabase
      .from("otp_verifications")
      .delete()
      .eq("user_id", user.id);

    const { error: insertError } = await supabase
      .from("otp_verifications")
      .insert({
        user_id: user.id,
        email: user.email,
        code,
        expires_at: expiresAt.toISOString(),
        verified: false,
        attempts: 0,
        max_attempts: 5,
        locked: false,
      });

    if (insertError) {
      console.error("Error inserting OTP:", insertError);
      await audit(user.id, user.email ?? null, "send_db_error", insertError.message);
      throw new Error("Failed to create OTP");
    }

    const fromAddress =
      Deno.env.get("RESEND_FROM_EMAIL") || "Liqueno <onboarding@resend.dev>";
    const resend = new Resend(resendApiKey);
    const plainText = [
      "Hello,",
      "",
      `Your Liqueno sign-in verification code is: ${code}`,
      "",
      `This code expires in ${OTP_TTL_MINUTES} minutes. You have 5 attempts to enter it.`,
      "If you did not request this code, you can safely ignore this email.",
      "",
      "— Liqueno",
    ].join("\n");

    const { data: emailData, error: emailError } = await resend.emails.send({
      from: fromAddress,
      to: [user.email!],
      subject: `${code} is your Liqueno verification code`,
      text: plainText,
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #18181b; line-height: 1.5;">
          <p style="font-size: 15px; margin: 0 0 12px;">Hello,</p>
          <p style="font-size: 15px; margin: 0 0 20px;">Use the verification code below to finish signing in to your Liqueno account:</p>
          <div style="border: 1px solid #e4e4e7; background: #f4f4f5; border-radius: 8px; padding: 20px; text-align: center; margin: 0 0 20px;">
            <span style="font-size: 32px; font-weight: 700; letter-spacing: 6px; color: #09090b;">${code}</span>
          </div>
          <p style="font-size: 13px; color: #52525b; margin: 0 0 8px;">This code expires in ${OTP_TTL_MINUTES} minutes. You have 5 attempts to enter it correctly.</p>
          <p style="font-size: 13px; color: #52525b; margin: 0 0 20px;">If you did not request this sign-in, you can safely ignore this email.</p>
          <hr style="border: none; border-top: 1px solid #e4e4e7; margin: 20px 0;">
          <p style="font-size: 12px; color: #71717a; margin: 0;">Liqueno &copy; ${new Date().getFullYear()}</p>
        </div>
      `,
    });

    // Resend SDK returns { data, error } instead of throwing on API rejections
    if (emailError) {
      console.error("Resend rejected OTP email:", emailError);
      await audit(
        user.id,
        user.email ?? null,
        "send_provider_error",
        emailError.message ?? "Resend API error",
      );
      return jsonResponse(
        {
          error:
            emailError.message ||
            "Email provider rejected the verification email. Please verify your sending domain in Resend.",
        },
        502,
      );
    }

    console.log("OTP email sent:", emailData);
    await audit(user.id, user.email ?? null, "send_success");

    return jsonResponse({ success: true, message: "OTP sent to your email" }, 200);
  } catch (error: any) {
    console.error("Error in send-otp function:", error);
    return jsonResponse({ error: error.message }, 500);
  }
});
