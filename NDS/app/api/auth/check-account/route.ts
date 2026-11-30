import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { checkRateLimit, getClientIp } from "@/lib/security";

export async function POST(request: Request) {
  // Rate-limit to prevent bulk email enumeration (5 req/min per IP)
  const clientIp = getClientIp(request);
  const rateLimit = checkRateLimit(`check-account:${clientIp}`, 5, 60);
  if (!rateLimit.allowed) {
    // Return same shape as "not found" to avoid revealing rate-limit hit
    return NextResponse.json({ exists: false });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";

    if (!email) {
      return NextResponse.json({ exists: false });
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json({ exists: false });
    }

    // List users from Supabase Auth admin API to verify if email exists
    const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (error || !data?.users) {
      return NextResponse.json({ exists: false });
    }

    const found = data.users.some(
      (u) => u.email?.trim().toLowerCase() === email
    );

    return NextResponse.json({ exists: found });
  } catch {
    return NextResponse.json({ exists: false });
  }
}
