// @ts-nocheck — Supabase Deno Edge Function (uses Deno runtime & URL imports)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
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
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? serviceRoleKey;

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Missing Supabase server environment configuration." }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return jsonResponse({ error: "Missing Authorization token." }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Server-side verification of authenticated caller & Owner role
    const { data: userData, error: userErr } = await adminClient.auth.getUser(jwt);
    if (userErr || !userData?.user) {
      return jsonResponse({ error: "Invalid or expired authentication session." }, 401);
    }
    const callerId = userData.user.id;

    const { data: callerProf, error: callerProfErr } = await adminClient
      .from("user_profiles")
      .select("id, role, role_type, is_original_owner, is_active, is_removed")
      .eq("id", callerId)
      .maybeSingle();

    if (callerProfErr || !callerProf) {
      return jsonResponse({ error: "Caller ERP profile not found." }, 403);
    }
    if (!callerProf.is_active || callerProf.is_removed || (callerProf.role_type !== "OWNER" && callerProf.role !== "admin")) {
      return jsonResponse({ error: "Unauthorized: Only Owner / Super Admin can manage users." }, 403);
    }

    const body = await req.json();
    const action = String(body?.action ?? "");

    if (action === "create_user") {
      const fullName = String(body?.full_name ?? "").trim();
      const rawInputUser = String(body?.username ?? "").trim().toLowerCase();
      let customEmail = String(body?.email ?? "").trim().toLowerCase();
      if (rawInputUser.includes("@")) {
        if (!customEmail) customEmail = rawInputUser;
      }
      const rawUsername = (rawInputUser.includes("@") ? rawInputUser.split("@")[0] : rawInputUser).replace(/[^a-z0-9._-]/g, "");
      const password = String(body?.password ?? "");
      const roleType = String(body?.role_type ?? "CUSTOM_ROLE");
      const roleLabel = String(body?.role_label ?? roleType).trim() || roleType;
      const mustChangePassword = Boolean(body?.must_change_password ?? true);
      const permissions = (body?.permissions && typeof body.permissions === "object") ? body.permissions : {};

      if (!fullName || !rawUsername) {
        return jsonResponse({ error: "Full name and username are required." }, 400);
      }
      if (password.length < 6) {
        return jsonResponse({ error: "Temporary PIN / Password must be at least 6 characters." }, 400);
      }
      if (!["CUSTOM_ROLE", "VIEW_ONLY", "LIMITED_ACCESS"].includes(roleType)) {
        return jsonResponse({ error: "Only CUSTOM_ROLE, VIEW_ONLY, or LIMITED_ACCESS can be assigned." }, 400);
      }

      const { data: dupUser } = await adminClient
        .from("user_profiles")
        .select("id")
        .ilike("username", rawUsername)
        .maybeSingle();
      if (dupUser) {
        return jsonResponse({ error: `Username "@${rawUsername}" is already in use.` }, 400);
      }

      const resolvedEmail = customEmail || `${rawUsername}@users.ataso.local`;
      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email: resolvedEmail,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
          username: rawUsername,
        },
      });
      if (createErr || !created?.user) {
        return jsonResponse({ error: createErr?.message || "Failed to create Auth account." }, 400);
      }

      const newUserId = created.user.id;
      await adminClient
        .from("user_profiles")
        .update({ created_by: callerId })
        .eq("id", newUserId);

      const { data: saved, error: permErr } = await userClient.rpc("rpc_admin_save_user_permissions", {
        p_target_user_id: newUserId,
        p_full_name: fullName,
        p_username: rawUsername,
        p_role_type: roleType,
        p_role_label: roleLabel,
        p_permissions: permissions,
        p_must_change_password: mustChangePassword,
        p_is_new_user_audit: true,
      });

      if (permErr) {
        await adminClient.auth.admin.deleteUser(newUserId).catch(() => {});
        return jsonResponse({ error: permErr.message || "Failed saving user permissions." }, 400);
      }

      return jsonResponse({ ok: true, user: saved, email: resolvedEmail }, 200);
    }

    if (action === "reset_password") {
      const targetId = String(body?.target_user_id ?? "");
      const newPassword = String(body?.new_password ?? "");
      const mustChange = Boolean(body?.must_change_password ?? true);
      if (!targetId || newPassword.length < 6) {
        return jsonResponse({ error: "Valid target user ID and password (>= 6 characters) required." }, 400);
      }

      const { data: targetProf } = await adminClient
        .from("user_profiles")
        .select("id, is_original_owner, role_type, full_name, username")
        .eq("id", targetId)
        .maybeSingle();
      if (!targetProf) return jsonResponse({ error: "User not found." }, 404);
      if (targetProf.is_original_owner || targetProf.role_type === "OWNER") {
        return jsonResponse({ error: "Use Settings -> Change My PIN / Password for the Original Owner account." }, 403);
      }

      const { error: updErr } = await adminClient.auth.admin.updateUserById(targetId, {
        password: newPassword,
        email_confirm: true,
      });
      if (updErr) return jsonResponse({ error: updErr.message }, 400);

      await adminClient
        .from("user_profiles")
        .update({ must_change_password: mustChange })
        .eq("id", targetId);

      return jsonResponse({ ok: true }, 200);
    }

    if (action === "set_user_active") {
      const targetId = String(body?.target_user_id ?? "");
      const isActive = Boolean(body?.is_active);
      if (!targetId) return jsonResponse({ error: "Target user ID required." }, 400);

      const { data: targetProf } = await adminClient
        .from("user_profiles")
        .select("id, is_original_owner, role_type")
        .eq("id", targetId)
        .maybeSingle();
      if (!targetProf) return jsonResponse({ error: "User not found." }, 404);
      if (targetProf.is_original_owner || targetProf.role_type === "OWNER") {
        return jsonResponse({ error: "Original Owner / Super Admin cannot be deactivated." }, 403);
      }

      const { error: rpcErr } = await userClient.rpc("rpc_admin_set_user_active", {
        p_target_user_id: targetId,
        p_is_active: isActive,
        p_reason: isActive ? "Reactivated by Owner" : "Deactivated by Owner",
      });
      if (rpcErr) return jsonResponse({ error: rpcErr.message }, 400);

      await adminClient.auth.admin.updateUserById(targetId, {
        ban_duration: isActive ? "none" : "876000h",
      });
      if (!isActive) {
        try {
          await adminClient.auth.admin.signOut(targetId, "global");
        } catch (_) {}
      }

      return jsonResponse({ ok: true, is_active: isActive }, 200);
    }

    if (action === "revoke_sessions") {
      const targetId = String(body?.target_user_id ?? "");
      const reason = String(body?.reason ?? "Revoked by Owner / Super Admin");
      if (!targetId) return jsonResponse({ error: "Target user ID required." }, 400);

      const { data: activeSess } = await adminClient
        .from("erp_device_sessions")
        .select("id")
        .eq("user_account_id", targetId)
        .eq("status", "ACTIVE");

      for (const s of (activeSess ?? [])) {
        await userClient.rpc("rpc_revoke_erp_session", {
          p_session_id: s.id,
          p_reason: reason,
        });
      }

      try {
        await adminClient.auth.admin.signOut(targetId, "global");
      } catch (_) {}

      return jsonResponse({ ok: true }, 200);
    }

    if (action === "remove_user") {
      const targetId = String(body?.target_user_id ?? "");
      const reason = String(body?.reason ?? "Removed by Owner");
      if (!targetId) return jsonResponse({ error: "Target user ID required." }, 400);

      const { data: targetProf } = await adminClient
        .from("user_profiles")
        .select("id, is_original_owner, role_type")
        .eq("id", targetId)
        .maybeSingle();
      if (!targetProf) return jsonResponse({ error: "User not found." }, 404);
      if (targetProf.is_original_owner || targetProf.role_type === "OWNER") {
        return jsonResponse({ error: "Original Owner / Super Admin cannot be removed." }, 403);
      }

      const { error: rpcErr } = await userClient.rpc("rpc_admin_remove_user", {
        p_target_user_id: targetId,
        p_reason: reason,
      });
      if (rpcErr) return jsonResponse({ error: rpcErr.message }, 400);

      await adminClient.auth.admin.updateUserById(targetId, { ban_duration: "876000h" });
      try {
        await adminClient.auth.admin.signOut(targetId, "global");
      } catch (_) {}

      return jsonResponse({ ok: true, is_removed: true }, 200);
    }

    return jsonResponse({ error: `Unsupported action: ${action}` }, 400);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "Unexpected server error." }, 500);
  }
});
