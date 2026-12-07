import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import crypto from "crypto";
import { getSupabaseAdmin, getSupabaseServerClient } from "@/lib/supabase/admin";
import { createClient as createSupabaseServerClient } from "@/lib/supabase/server";
import { verifyAdminFromCookies } from "@/lib/auth-server";
import { sanitizeText } from "@/lib/security";

async function verifyAdmin(): Promise<boolean> {
  try {
    const cookieStore = await cookies();
    return verifyAdminFromCookies(cookieStore);
  } catch {
    return false;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function dbOrderToRecord(order: any, items: any[] = []) {
  return {
    id: order.id,
    date: new Date(order.created_at).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
    status: order.status,
    paymentStatus: order.payment_status || (order.status === "Confirmed" ? "Paid" : "Pending"),
    utr: order.utr || null,
    total: Number(order.total),
    shippingAddress: `${order.customer_name}, ${order.shipping_address}, ${order.shipping_city}, ${order.shipping_state} - ${order.shipping_pincode}`,
    paymentMethod: order.payment_method,
    customer: {
      name: order.customer_name,
      email: order.customer_email,
      phone: order.customer_phone,
      address: order.shipping_address,
      city: order.shipping_city,
      state: order.shipping_state,
      pincode: order.shipping_pincode,
    },
    items: items.map((item) => ({
      product: {
        id: item.product_id,
        title: item.product_title,
        price: Number(item.unit_price),
        images: item.product_image ? [item.product_image] : [],
      },
      quantity: item.quantity,
      selectedSize: item.size || "",
    })),
  };
}

// ── GET ──────────────────────────────────────────────────────────────────────
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const userId = searchParams.get("userId");
  const email = searchParams.get("email");

  const isAdmin = await verifyAdmin();
  let authenticatedUserEmail: string | null = null;

  // If requesting the full orders list (not for a specific user), admin authentication is strictly required
  if (!userId && !email) {
    if (!isAdmin) {
      return NextResponse.json(
        { error: "Unauthorized atelier administrator access required." },
        { status: 401 }
      );
    }
  } else {
    // If not admin, verify that requester is authenticated and owns the requested records
    if (!isAdmin) {
      try {
        const { createClient } = await import("@/lib/supabase/server");
        const supabaseServer = await createClient();
        let {
          data: { user },
        } = await supabaseServer.auth.getUser();

        // Also check Authorization header for Bearer token
        if (!user) {
          const authHeader = request.headers.get("authorization") || request.headers.get("Authorization");
          if (authHeader && authHeader.startsWith("Bearer ")) {
            const token = authHeader.replace("Bearer ", "").trim();
            const tokenRes = await supabaseServer.auth.getUser(token);
            if (tokenRes.data?.user) {
              user = tokenRes.data.user;
            }
          }
        }

        if (!user) {
          return NextResponse.json(
            { error: "Authentication required to view order history." },
            { status: 401 }
          );
        }

        authenticatedUserEmail = user.email ? user.email.toLowerCase() : null;

        // Verify that caller only requests their own orders
        const isOwnerById = userId ? user.id === userId : false;
        const isOwnerByEmail = email ? (authenticatedUserEmail && authenticatedUserEmail === email.trim().toLowerCase()) : false;

        if (!isOwnerById && !isOwnerByEmail) {
          return NextResponse.json(
            { error: "Unauthorized. You may only view your own order records." },
            { status: 403 }
          );
        }
      } catch {
        return NextResponse.json(
          { error: "Authentication verification failed." },
          { status: 401 }
        );
      }
    }
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ orders: [] }, { status: 200 });
  }

  try {
    let query = supabase
      .from("orders")
      .select("*")
      .order("created_at", { ascending: false });

    const isValidUuid = (val: any): boolean =>
      typeof val === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val);

    const hasValidUuid = isValidUuid(userId);
    const targetEmail = (email || authenticatedUserEmail || "").trim().toLowerCase().replace(/["\\,()]/g, "");

    if (hasValidUuid && targetEmail) {
      query = query.or(`user_id.eq.${userId},customer_email.ilike."${targetEmail}"`);
    } else if (hasValidUuid) {
      query = query.eq("user_id", userId);
    } else if (targetEmail) {
      query = query.ilike("customer_email", targetEmail);
    }

    const { data: ordersData, error: ordersError } = await query;

    if (ordersError || !ordersData || ordersData.length === 0) {
      if (ordersError) console.error("Error fetching orders:", ordersError);
      return NextResponse.json({ orders: [] }, { status: 200 });
    }

    const orderIds = ordersData.map((o) => o.id);
    const { data: itemsData, error: itemsError } = await supabase
      .from("order_items")
      .select("*")
      .in("order_id", orderIds);

    if (itemsError) {
      console.warn("Could not fetch order items:", itemsError);
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const itemsByOrderId: Record<string, any[]> = {};
    for (const item of itemsData || []) {
      if (!itemsByOrderId[item.order_id]) itemsByOrderId[item.order_id] = [];
      itemsByOrderId[item.order_id].push(item);
    }

    const orders = ordersData.map((order) =>
      dbOrderToRecord(order, itemsByOrderId[order.id] || [])
    );

    return NextResponse.json({ orders });
  } catch (err) {
    console.error("GET /api/admin/orders error:", err);
    return NextResponse.json({ orders: [] }, { status: 200 });
  }
}

// ── POST ─────────────────────────────────────────────────────────────────────
export async function POST(request: Request) {
  const supabase = getSupabaseServerClient();
  if (!supabase) {
    // Supabase not configured — checkout still succeeds via localStorage
    return NextResponse.json({ success: true, fallback: true }, { status: 200 });
  }

  try {
    const body = await request.json();
    const {
      id,
      userId,
      customerName,
      customerEmail,
      customerPhone,
      shippingAddress,
      shippingCity,
      shippingState,
      shippingPincode,
      paymentMethod,
      total,
      giftPackaging,
      giftMessage,
      utr,
      items,
    } = body;

    if (!id || !total) {
      return NextResponse.json(
        { error: "Missing required order fields" },
        { status: 400 }
      );
    }

    const isValidUuid = (val: unknown): boolean =>
      typeof val === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val);

    // Derive user_id strictly from authenticated session to prevent spoofing another user's ID
    let safeUserId: string | null = null;
    try {
      const authClient = await createSupabaseServerClient();
      const { data: { user: sessionUser } } = await authClient.auth.getUser();
      if (sessionUser?.id && isValidUuid(sessionUser.id)) {
        safeUserId = sessionUser.id;
      }
    } catch {
      safeUserId = null;
    }

    const cleanUtr = utr && typeof utr === "string" ? utr.trim().replace(/[^a-zA-Z0-9]/g, "").slice(0, 30) : null;
    let guestCancellationToken: string | null = null;
    let cancellationTokenHash: string | null = null;

    if (!safeUserId) {
      guestCancellationToken = crypto.randomBytes(24).toString("hex");
      cancellationTokenHash = crypto.createHash("sha256").update(guestCancellationToken).digest("hex");
    }

    let { error: orderError } = await supabase.from("orders").insert({
      id,
      user_id: safeUserId,
      customer_name: customerName || null,
      customer_email: customerEmail || null,
      customer_phone: customerPhone || null,
      shipping_address: shippingAddress || null,
      shipping_city: shippingCity || null,
      shipping_state: shippingState || null,
      shipping_pincode: shippingPincode || null,
      payment_method: "UPI",
      status: "Payment Pending",
      payment_status: "Pending",
      utr: cleanUtr,
      cancellation_token_hash: cancellationTokenHash,
      total: Number(total),
      gift_packaging: giftPackaging || false,
      gift_message: giftMessage || null,
    });

    if (orderError) {
      console.warn("Full order insert failed, attempting resilient fallback insert:", orderError);
      const fallbackResult = await supabase.from("orders").insert({
        id,
        user_id: safeUserId,
        customer_name: customerName || null,
        customer_email: customerEmail || null,
        customer_phone: customerPhone || null,
        shipping_address: shippingAddress || null,
        shipping_city: shippingCity || null,
        shipping_state: shippingState || null,
        shipping_pincode: shippingPincode || null,
        payment_method: "UPI",
        status: "Payment Pending",
        total: Number(total),
        gift_packaging: giftPackaging || false,
        gift_message: cleanUtr ? `UTR: ${cleanUtr}` : (giftMessage || null),
      });
      orderError = fallbackResult.error;
    }

    if (orderError) {
      console.error("Error inserting order:", orderError);
      return NextResponse.json(
        { error: "Failed to save order" },
        { status: 500 }
      );
    }

    if (Array.isArray(items) && items.length > 0) {
      const itemRows = items.map((item) => ({
        order_id: id,
        product_id: item.productId || null,
        product_title: item.productTitle || null,
        product_image: item.productImage || null,
        size: item.size || null,
        quantity: Number(item.quantity) || 1,
        unit_price: Number(item.unitPrice) || 0,
      }));

      const { error: itemsError } = await supabase
        .from("order_items")
        .insert(itemRows);

      if (itemsError) {
        console.warn("Could not save order items:", itemsError);
      }
    }

    return NextResponse.json({
      success: true,
      orderId: id,
      ...(guestCancellationToken ? { guestCancellationToken } : {}),
    }, { status: 201 });
  } catch (err) {
    console.error("POST /api/admin/orders error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

// ── PUT ──────────────────────────────────────────────────────────────────────
export async function PUT(request: Request) {
  const isAdmin = await verifyAdmin();
  if (!isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ success: true, fallback: true }, { status: 200 });
  }

  try {
    const body = await request.json();
    const { id, status, paymentStatus } = body;

    if (!id || (!status && !paymentStatus)) {
      return NextResponse.json(
        { error: "Missing id or update parameters (status, paymentStatus)" },
        { status: 400 }
      );
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const updates: Record<string, any> = { updated_at: new Date().toISOString() };
    if (status) updates.status = status;
    if (paymentStatus) updates.payment_status = paymentStatus;

    const { error } = await supabase
      .from("orders")
      .update(updates)
      .eq("id", id);

    if (error) {
      console.error("Error updating order status:", error);
      return NextResponse.json(
        { error: "Failed to update status" },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("PUT /api/admin/orders error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
