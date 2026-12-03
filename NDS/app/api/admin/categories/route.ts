import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import fs from "fs";
import path from "path";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  DEFAULT_CLOTHING_CATEGORIES,
  DEFAULT_ACCESSORY_CATEGORIES,
} from "@/lib/categories-data";
import { AtelierCategory } from "@/lib/products-data";
import { verifyAdminFromCookies } from "@/lib/auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const DATA_DIR = path.join(process.cwd(), "data");
const CATEGORIES_FILE_PATH = path.join(DATA_DIR, "custom-categories.json");

function ensureDataFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(CATEGORIES_FILE_PATH)) {
    fs.writeFileSync(CATEGORIES_FILE_PATH, JSON.stringify([]), "utf-8");
  }
}

function readCustomCategoriesFromFile(): AtelierCategory[] {
  try {
    ensureDataFile();
    const data = fs.readFileSync(CATEGORIES_FILE_PATH, "utf-8");
    return JSON.parse(data || "[]");
  } catch (e) {
    console.error("Error reading custom-categories.json:", e);
    return [];
  }
}

function writeCustomCategoriesToFile(categories: AtelierCategory[]) {
  try {
    ensureDataFile();
    fs.writeFileSync(CATEGORIES_FILE_PATH, JSON.stringify(categories, null, 2), "utf-8");
  } catch (e) {
    console.error("Error writing custom-categories.json:", e);
  }
}

async function verifyAdmin(): Promise<boolean> {
  try {
    const cookieStore = await cookies();
    return verifyAdminFromCookies(cookieStore);
  } catch {
    return false;
  }
}

// GET all categories (Clothing + Accessories, with live product counts)
export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    let customCategories: AtelierCategory[] = [];

    // 1. Fetch custom categories from Supabase products table (category = '__category__')
    if (supabase) {
      const { data, error } = await supabase
        .from("products")
        .select("*")
        .eq("category", "__category__")
        .order("created_at", { ascending: false });

      if (!error && Array.isArray(data)) {
        customCategories = data.map((row) => ({
          id: row.id,
          name: row.title,
          slug: row.slug,
          type: row.category_label === "accessory" ? "accessory" : "clothing",
          description: row.description || "",
          image:
            Array.isArray(row.images) && row.images.length > 0
              ? row.images[0]
              : "https://images.unsplash.com/photo-1558769132-cb1aea458c5e?auto=format&fit=crop&w=800&q=80",
          alt: row.fabric || `Artisanal Handcrafted ${row.title}`,
          isCustom: true,
        }));
      }
    }

    // Fallback to local file backup if database empty or offline
    if (customCategories.length === 0) {
      customCategories = readCustomCategoriesFromFile();
    }

    // 2. Fetch live product counts per category
    const productCounts: Record<string, number> = {};
    if (supabase) {
      const { data: prods } = await supabase
        .from("products")
        .select("category")
        .neq("category", "__category__")
        .neq("category", "deleted");

      if (prods) {
        prods.forEach((p) => {
          if (p.category && p.category !== "uncategorized") {
            productCounts[p.category] = (productCounts[p.category] || 0) + 1;
          }
        });
      }
    }

    // Merge default + custom
    const customSlugs = new Set(customCategories.map((c) => c.slug));
    const allClothing = [
      ...customCategories.filter((c) => c.type === "clothing"),
      ...DEFAULT_CLOTHING_CATEGORIES.filter((c) => !customSlugs.has(c.slug)),
    ].map((c) => ({
      ...c,
      count: productCounts[c.slug] ?? c.count ?? 0,
    }));

    const allAccessories = [
      ...customCategories.filter((c) => c.type === "accessory"),
      ...DEFAULT_ACCESSORY_CATEGORIES.filter((c) => !customSlugs.has(c.slug)),
    ].map((c) => ({
      ...c,
      count: productCounts[c.slug] ?? c.count ?? 0,
    }));

    const allCategories = [...allClothing, ...allAccessories];

    return NextResponse.json({
      categories: allCategories,
      clothingCategories: allClothing,
      accessoryCategories: allAccessories,
      customCount: customCategories.length,
    });
  } catch (error) {
    console.error("GET /api/admin/categories error:", error);
    return NextResponse.json({ error: "Failed to load categories" }, { status: 500 });
  }
}

// POST create new category (separate for clothing and accessories)
export async function POST(request: NextRequest) {
  const isAdmin = await verifyAdmin();
  if (!isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { name, type = "clothing", description = "", image = "", slug: customSlug } = body;

    if (!name || typeof name !== "string" || !name.trim()) {
      return NextResponse.json({ error: "Category name is required" }, { status: 400 });
    }

    if (type !== "clothing" && type !== "accessory") {
      return NextResponse.json(
        { error: "Invalid type. Must be 'clothing' or 'accessory'" },
        { status: 400 }
      );
    }

    const cleanName = name.trim();
    const baseSlug = (customSlug || cleanName)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)+/g, "");

    const categoryId = `cat-${type}-${baseSlug}-${Date.now().toString().slice(-4)}`;

    const fallbackImage =
      type === "clothing"
        ? "https://images.unsplash.com/photo-1558769132-cb1aea458c5e?auto=format&fit=crop&w=800&q=80"
        : "https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?auto=format&fit=crop&w=800&q=80";

    const newCategory: AtelierCategory = {
      id: categoryId,
      name: cleanName,
      slug: baseSlug,
      type,
      description: description.trim() || `${cleanName} collection crafted for the discerning atelier.`,
      image: image.trim() || fallbackImage,
      alt: `Artisanal Handcrafted ${cleanName}`,
      count: 0,
      isCustom: true,
    };

    // 1. Save to Supabase (using products table with category = '__category__')
    const supabase = getSupabaseAdmin();
    if (supabase) {
      const { error: insertError } = await supabase.from("products").upsert({
        id: newCategory.id,
        slug: newCategory.slug,
        title: newCategory.name,
        category: "__category__",
        category_label: newCategory.type,
        sub_category: newCategory.type === "accessory" ? "Accessory Category" : "Clothing Category",
        price: 0,
        images: [newCategory.image],
        description: newCategory.description,
        fabric: newCategory.alt,
        in_stock: true,
        updated_at: new Date().toISOString(),
      });

      if (insertError) {
        console.error("Supabase category insert error:", insertError);
      }
    }

    // 2. Also save to local file backup
    const fileCategories = readCustomCategoriesFromFile();
    // Replace if exists, or prepend
    const existingIdx = fileCategories.findIndex((c) => c.slug === newCategory.slug);
    if (existingIdx > -1) {
      fileCategories[existingIdx] = newCategory;
    } else {
      fileCategories.unshift(newCategory);
    }
    writeCustomCategoriesToFile(fileCategories);

    return NextResponse.json({ success: true, category: newCategory }, { status: 201 });
  } catch (error) {
    console.error("POST /api/admin/categories error:", error);
    return NextResponse.json({ error: "Failed to create category" }, { status: 500 });
  }
}

// PUT update existing category (clothing or accessory)
export async function PUT(request: NextRequest) {
  const isAdmin = await verifyAdmin();
  if (!isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const {
      id,
      originalSlug,
      slug: customSlug,
      name,
      type = "clothing",
      description = "",
      image = "",
      alt = "",
    } = body;

    if (!name || typeof name !== "string" || !name.trim()) {
      return NextResponse.json({ error: "Category name is required" }, { status: 400 });
    }

    if (type !== "clothing" && type !== "accessory") {
      return NextResponse.json(
        { error: "Invalid type. Must be 'clothing' or 'accessory'" },
        { status: 400 }
      );
    }

    const cleanName = name.trim();
    const cleanSlug = (customSlug || originalSlug || cleanName)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)+/g, "");

    const categoryId = id || `cat-${type}-${cleanSlug}`;

    const fallbackImage =
      type === "clothing"
        ? "https://images.unsplash.com/photo-1558769132-cb1aea458c5e?auto=format&fit=crop&w=800&q=80"
        : "https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?auto=format&fit=crop&w=800&q=80";

    const cleanImage = image && typeof image === "string" && image.trim() ? image.trim() : fallbackImage;
    const cleanDescription =
      description && typeof description === "string" && description.trim()
        ? description.trim()
        : `${cleanName} collection crafted for the discerning atelier.`;
    const cleanAlt =
      alt && typeof alt === "string" && alt.trim() ? alt.trim() : `Artisanal Handcrafted ${cleanName}`;

    const updatedCategory: AtelierCategory = {
      id: categoryId,
      name: cleanName,
      slug: cleanSlug,
      type,
      description: cleanDescription,
      image: cleanImage,
      alt: cleanAlt,
      count: 0,
      isCustom: true,
    };

    // 1. Save to Supabase (using products table with category = '__category__')
    const supabase = getSupabaseAdmin();
    if (supabase) {
      // If slug was renamed, migrate any products that used the old slug and remove old category record
      if (originalSlug && originalSlug !== cleanSlug) {
        try {
          await supabase.from("products").delete().eq("slug", originalSlug).eq("category", "__category__");
          await supabase.from("products").update({ category: cleanSlug }).eq("category", originalSlug);
        } catch (e) {
          console.warn("Could not migrate products on category slug rename:", e);
        }
      }

      const { error: upsertError } = await supabase.from("products").upsert({
        id: categoryId,
        slug: cleanSlug,
        title: cleanName,
        category: "__category__",
        category_label: type,
        sub_category: type === "accessory" ? "Accessory Category" : "Clothing Category",
        price: 0,
        images: [cleanImage],
        description: cleanDescription,
        fabric: cleanAlt,
        in_stock: true,
        updated_at: new Date().toISOString(),
      });

      if (upsertError) {
        console.error("Supabase category update error:", upsertError);
      }
    }

    // 2. Also save to local file backup
    const fileCategories = readCustomCategoriesFromFile();
    const filtered = fileCategories.filter(
      (c) => c.id !== categoryId && c.slug !== cleanSlug && (originalSlug ? c.slug !== originalSlug : true)
    );
    filtered.unshift(updatedCategory);
    writeCustomCategoriesToFile(filtered);

    return NextResponse.json({ success: true, category: updatedCategory });
  } catch (error) {
    console.error("PUT /api/admin/categories error:", error);
    return NextResponse.json({ error: "Failed to update category" }, { status: 500 });
  }
}

// DELETE category
export async function DELETE(request: NextRequest) {
  const isAdmin = await verifyAdmin();
  if (!isAdmin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    const slug = searchParams.get("slug");

    if (!id && !slug) {
      return NextResponse.json({ error: "Category ID or slug is required" }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    let targetSlug = slug;

    if (supabase) {
      // Resolve slug from category record if only id was provided
      if (!targetSlug && id) {
        const { data: catRow } = await supabase
          .from("products")
          .select("slug")
          .eq("id", id)
          .eq("category", "__category__")
          .maybeSingle();
        if (catRow?.slug) {
          targetSlug = catRow.slug;
        }
      }

      if (id) {
        await supabase.from("products").delete().eq("id", id).eq("category", "__category__");
      }
      if (targetSlug) {
        await supabase.from("products").delete().eq("slug", targetSlug).eq("category", "__category__");

        // Reassign any products in this category to 'uncategorized' in the database
        // so they remain in the catalog without auto-synthesizing the deleted category
        const { error: prodUpdateError } = await supabase
          .from("products")
          .update({
            category: "uncategorized",
            category_label: "Uncategorized",
            updated_at: new Date().toISOString(),
          })
          .eq("category", targetSlug);

        if (prodUpdateError) {
          console.error("Error reassigning products on category delete:", prodUpdateError);
          return NextResponse.json(
            { error: "Failed to update products belonging to this category" },
            { status: 500 }
          );
        }
      }
    }

    // Remove from local file
    let fileCategories = readCustomCategoriesFromFile();
    fileCategories = fileCategories.filter(
      (c) => (id ? c.id !== id : true) && (targetSlug ? c.slug !== targetSlug : true)
    );
    writeCustomCategoriesToFile(fileCategories);

    // Also update local custom-products.json fallback if present
    if (targetSlug) {
      const productsFilePath = path.join(DATA_DIR, "custom-products.json");
      if (fs.existsSync(productsFilePath)) {
        try {
          const rawProds = fs.readFileSync(productsFilePath, "utf-8");
          const parsedProds = JSON.parse(rawProds || "[]");
          if (Array.isArray(parsedProds)) {
            let changed = false;
            const updatedProds = parsedProds.map((p) => {
              if (p.category === targetSlug) {
                changed = true;
                return { ...p, category: "uncategorized", categoryLabel: "Uncategorized" };
              }
              return p;
            });
            if (changed) {
              fs.writeFileSync(productsFilePath, JSON.stringify(updatedProds, null, 2), "utf-8");
            }
          }
        } catch (e) {
          console.warn("Could not update local custom-products.json on category delete:", e);
        }
      }
    }

    return NextResponse.json({ success: true, deleted: id || targetSlug });
  } catch (error) {
    console.error("DELETE /api/admin/categories error:", error);
    return NextResponse.json({ error: "Failed to delete category" }, { status: 500 });
  }
}

