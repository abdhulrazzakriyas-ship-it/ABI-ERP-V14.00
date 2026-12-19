// @ts-nocheck — Supabase Deno Edge Function (uses Deno runtime & URL imports)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function cleanVapidValue(raw: string): string {
  return raw
    .trim()
    .replace(/^['"`]+|['"`]+$/g, "")
    .replace(/^VAPID_(?:PUBLIC|PRIVATE)_KEY\s*=\s*/i, "")
    .trim();
}

function readEnvTrimmed(targetName: string): string {
  const direct = Deno.env.get(targetName);
  if (direct && direct.trim()) return cleanVapidValue(direct);
  try {
    const all = Deno.env.toObject();
    for (const [k, v] of Object.entries(all)) {
      if (k.trim().toUpperCase() === targetName.toUpperCase() && v && v.trim()) {
        return cleanVapidValue(v);
      }
    }
  } catch (_) {}
  return "";
}

function setupVapid() {
  const pub = readEnvTrimmed("VAPID_PUBLIC_KEY");
  const priv = readEnvTrimmed("VAPID_PRIVATE_KEY");
  const rawSubject = readEnvTrimmed("VAPID_SUBJECT");
  const fallbackSub = (Deno.env.get("SUPABASE_URL") ?? "https://supabase.co").trim();
  // Apple Push (web.push.apple.com) can reject .local mailto domains; use public https URL when .local or unset
  const subject = (!rawSubject || /\.local$/i.test(rawSubject)) ? fallbackSub : rawSubject;
  const configured = Boolean(pub && priv);
  if (configured) {
    webpush.setVapidDetails(subject, pub, priv);
  }
  return { configured, publicKey: pub, hasPublicKey: Boolean(pub), hasPrivateKey: Boolean(priv) };
}

async function getEligibleOwnerIds(
  adminClient: ReturnType<typeof createClient>,
): Promise<string[]> {
  // Notifications & Web Push are restricted strictly to active Owner / Super Admin accounts
  const { data: profiles } = await adminClient
    .from("user_profiles")
    .select("id, role, role_type, is_active, is_removed")
    .eq("is_active", true)
    .eq("is_removed", false);

  return (profiles ?? [])
    .filter((p) => p.role_type === "OWNER" || p.role === "admin")
    .map((p) => String(p.id));
}

async function sendWebPushBatch(
  adminClient: ReturnType<typeof createClient>,
  subs: Array<{ id: string; endpoint: string; p256dh: string; auth: string }>,
  payload: string,
  urgency: "high" | "normal" = "high",
) {
  let sent = 0;
  let failed = 0;
  const errors: string[] = [];
  const nowIso = new Date().toISOString();

  await Promise.allSettled(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
          { TTL: 86400, urgency },
        );
        sent += 1;
        await adminClient
          .from("erp_push_subscriptions")
          .update({ last_error: "", last_used_at: nowIso })
          .eq("id", sub.id);
      } catch (err: unknown) {
        failed += 1;
        const statusCode = (err as { statusCode?: number })?.statusCode;
        const bodyTxt = String((err as { body?: string })?.body ?? "");
        const msg = [
          statusCode ? `HTTP ${statusCode}` : "",
          err instanceof Error ? err.message : String(err),
          bodyTxt,
        ]
          .filter(Boolean)
          .join(" — ")
          .slice(0, 220);
        errors.push(msg);
        if (statusCode === 404 || statusCode === 410) {
          await adminClient
            .from("erp_push_subscriptions")
            .update({ is_active: false, last_error: `Subscription expired (${statusCode})` })
            .eq("id", sub.id);
        } else {
          await adminClient
            .from("erp_push_subscriptions")
            .update({ last_error: msg })
            .eq("id", sub.id);
        }
      }
    }),
  );

  return { sent, failed, errors };
}

async function dispatchWebPushForRecord(
  adminClient: ReturnType<typeof createClient>,
  ntf: Record<string, unknown>,
  vapidConfigured: boolean,
) {
  if (!vapidConfigured) {
    return { sent: 0, failed: 0, errors: [], skipped: "VAPID keys not configured yet in Edge Function secrets" };
  }

  const eligibleUserIds = await getEligibleOwnerIds(adminClient);
  if (eligibleUserIds.length === 0) {
    return { sent: 0, failed: 0, errors: [] };
  }

  const { data: subs } = await adminClient
    .from("erp_push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth")
    .eq("is_active", true)
    .in("user_id", eligibleUserIds);

  const activeSubs = subs ?? [];
  if (activeSubs.length === 0) {
    return { sent: 0, failed: 0 };
  }

  const payload = JSON.stringify({
    title: `[ATASO ERP] ${String(ntf.title ?? "ERP Notification")}`,
    body: String(ntf.message ?? ""),
    notif_code: String(ntf.notification_code ?? ""),
    notification_id: String(ntf.id ?? ""),
    category: String(ntf.category ?? "DASHBOARD"),
    severity: String(ntf.severity ?? "INFO"),
    module_key: String(ntf.module_key ?? "notifications"),
    url: "./index.html#notifications",
  });

  const batchRes = await sendWebPushBatch(
    adminClient,
    activeSubs,
    payload,
    "high",
  );

  if (ntf.id) {
    await adminClient
      .from("erp_notifications")
      .update({ push_dispatched: true, push_dispatched_at: new Date().toISOString() })
      .eq("id", ntf.id);
  }

  return batchRes;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const cronSecret = (Deno.env.get("CRON_SECRET") ?? "").trim();

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Missing Supabase server configuration." }, 500);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const vapid = setupVapid();
    const body = await req.json().catch(() => ({}));

    // 1. Direct Supabase Database Webhook on INSERT into public.erp_notifications
    if (body?.type === "INSERT" && body?.table === "erp_notifications" && body?.record) {
      const res = await dispatchWebPushForRecord(adminClient, body.record, vapid.configured);
      return jsonResponse({ ok: true, mode: "webhook", ...res }, 200);
    }

    const action = String(body?.action ?? "");

    // 2. Scheduled 2-hour cron check (via CRON_SECRET header or authenticated Owner)
    if (action === "cron_low_stock") {
      const incomingSecret = (req.headers.get("x-cron-secret") ?? "").trim();
      let authorized = Boolean(cronSecret && incomingSecret && incomingSecret === cronSecret);

      if (!authorized) {
        const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
        if (jwt) {
          const { data: uData } = await adminClient.auth.getUser(jwt);
          if (uData?.user) {
            const { data: prof } = await adminClient
              .from("user_profiles")
              .select("role, role_type, is_active, is_removed")
              .eq("id", uData.user.id)
              .maybeSingle();
            authorized = Boolean(prof && prof.is_active && !prof.is_removed && (prof.role_type === "OWNER" || prof.role === "admin"));
          }
        }
      }

      if (!authorized) {
        return jsonResponse({ error: "Unauthorized cron trigger." }, 401);
      }

      const { data: checkRes, error: checkErr } = await adminClient.rpc("rpc_run_low_stock_alert_check", {
        p_force: Boolean(body?.force ?? false),
      });
      if (checkErr) return jsonResponse({ error: checkErr.message }, 400);

      let pushResult: Record<string, unknown> = { sent: 0 };
      if (checkRes?.notification_id) {
        const { data: ntfRow } = await adminClient
          .from("erp_notifications")
          .select("*")
          .eq("id", checkRes.notification_id)
          .maybeSingle();
        if (ntfRow) {
          pushResult = await dispatchWebPushForRecord(adminClient, ntfRow, vapid.configured);
        }
      }
      return jsonResponse({ ok: true, check: checkRes, push: pushResult }, 200);
    }

    // All interactive actions require an active authenticated user JWT
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!jwt) return jsonResponse({ error: "Missing Authorization token." }, 401);

    const { data: authData, error: authErr } = await adminClient.auth.getUser(jwt);
    if (authErr || !authData?.user) {
      return jsonResponse({ error: `Invalid or expired session${authErr?.message ? `: ${authErr.message}` : "."}` }, 401);
    }
    const uid = authData.user.id;
    const { data: callerProf } = await adminClient
      .from("user_profiles")
      .select("id, full_name, role, role_type, is_active, is_removed")
      .eq("id", uid)
      .maybeSingle();

    if (!callerProf || !callerProf.is_active || callerProf.is_removed) {
      return jsonResponse({ error: "Inactive or removed user." }, 403);
    }
    if (callerProf.role_type !== "OWNER" && callerProf.role !== "admin") {
      return jsonResponse({ error: "Unauthorized: Notifications and device push are restricted to Owner / Super Admin only." }, 403);
    }

    if (action === "get_vapid_public_key") {
      return jsonResponse({
        ok: true,
        configured: vapid.configured,
        hasPublicKey: vapid.hasPublicKey,
        hasPrivateKey: vapid.hasPrivateKey,
        publicKey: vapid.publicKey,
        vapid_public_key: vapid.publicKey,
      }, 200);
    }

    if (action === "test_push") {
      if (!vapid.configured) {
        return jsonResponse({
          ok: false,
          error: "VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not yet configured in Supabase Edge Function Secrets.",
        }, 400);
      }
      const ownerIds = await getEligibleOwnerIds(adminClient);
      const targetIds = ownerIds.length > 0 ? ownerIds : [uid];
      const { data: mySubs } = await adminClient
        .from("erp_push_subscriptions")
        .select("id, endpoint, p256dh, auth")
        .in("user_id", targetIds)
        .eq("is_active", true);

      if (!mySubs || mySubs.length === 0) {
        return jsonResponse({ ok: false, error: "No active Owner push subscriptions found. Tap Enable Device Push on your iPhone / PC first." }, 400);
      }

      const delaySec = Math.min(10, Math.max(0, Number(body?.delay_seconds ?? 0) || 0));
      if (delaySec > 0) {
        await new Promise((r) => setTimeout(r, delaySec * 1000));
      }

      const payload = JSON.stringify({
        title: delaySec > 0 ? "[ATASO ERP] Lock-Screen Push Test" : "[ATASO ERP] Push Notification Verified",
        body: `Push delivery active for ${callerProf.full_name} across ${mySubs.length} Owner device(s).`,
        tag: `ataso-test-${Date.now()}`,
        severity: "CRITICAL",
        module_key: "notifications",
        url: "./index.html#notifications",
      });

      const batchRes = await sendWebPushBatch(adminClient, mySubs, payload, "high");
      if (batchRes.sent === 0 && batchRes.failed > 0) {
        return jsonResponse({
          ok: false,
          ...batchRes,
          error: `Background push delivery failed (${batchRes.errors[0] || "Push service rejected request"}).`,
        }, 400);
      }
      return jsonResponse({ ok: true, ...batchRes }, 200);
    }

    if (action === "dispatch_pending") {
      // Dispatches recent un-pushed notifications created within the last 10 minutes
      const sinceIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const { data: pendingRows } = await adminClient
        .from("erp_notifications")
        .select("*")
        .eq("push_dispatched", false)
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: true })
        .limit(20);

      let totalSent = 0;
      let totalFailed = 0;
      for (const row of pendingRows ?? []) {
        const res = await dispatchWebPushForRecord(adminClient, row, vapid.configured);
        totalSent += res.sent;
        totalFailed += res.failed;
      }
      return jsonResponse({ ok: true, processed: (pendingRows ?? []).length, sent: totalSent, failed: totalFailed, vapidConfigured: vapid.configured }, 200);
    }

    return jsonResponse({ error: `Unsupported action: ${action}` }, 400);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "Unexpected server error." }, 500);
  }
});
