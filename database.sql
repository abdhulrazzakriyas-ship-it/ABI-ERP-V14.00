-- ============================================================================
-- ATASO BOOK INDUSTRIES — Stock Inventory Management & Billing ERP
-- Complete Supabase PostgreSQL Setup Script
-- ============================================================================
-- Project URL: https://itawlewzjqxfilgvmlqa.supabase.co
-- Run inside:  Supabase Dashboard -> SQL Editor -> New Query -> Run
--
-- Safety Guarantees:
--   - Uses CREATE TABLE IF NOT EXISTS & ADD COLUMN IF NOT EXISTS
--   - Never drops existing tables or overwrites existing business data
--   - Preserves full compatibility with index.html & script.js
--   - Enables Row Level Security (RLS) on all tables for authenticated users
--   - Enables Supabase Realtime across all live ERP tables
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. UTILITY TRIGGER
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. USER PROFILES & COMPANY SETTINGS (SUPABASE AUTH)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT UNIQUE NOT NULL,
    username TEXT UNIQUE,
    full_name TEXT NOT NULL DEFAULT 'Authorized User',
    role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff')),
    role_type TEXT NOT NULL DEFAULT 'LIMITED_ACCESS' CHECK (role_type IN ('OWNER', 'CUSTOM_ROLE', 'VIEW_ONLY', 'LIMITED_ACCESS')),
    role_label TEXT NOT NULL DEFAULT 'Limited Access User',
    is_original_owner BOOLEAN NOT NULL DEFAULT FALSE,
    can_cancel_invoices BOOLEAN NOT NULL DEFAULT FALSE,
    must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_removed BOOLEAN NOT NULL DEFAULT FALSE,
    removed_at TIMESTAMPTZ,
    removed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS username TEXT;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS role_type TEXT NOT NULL DEFAULT 'LIMITED_ACCESS';
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS role_label TEXT NOT NULL DEFAULT 'Limited Access User';
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS is_original_owner BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS is_removed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS removed_at TIMESTAMPTZ;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS removed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.user_profiles DROP CONSTRAINT IF EXISTS user_profiles_role_type_check;
ALTER TABLE public.user_profiles ADD CONSTRAINT user_profiles_role_type_check CHECK (role_type IN ('OWNER', 'CUSTOM_ROLE', 'VIEW_ONLY', 'LIMITED_ACCESS')) NOT VALID;
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_profiles_username_ci ON public.user_profiles(LOWER(username)) WHERE username IS NOT NULL;

DROP TRIGGER IF EXISTS trg_user_profiles_updated_at ON public.user_profiles;
CREATE TRIGGER trg_user_profiles_updated_at
    BEFORE UPDATE ON public.user_profiles
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.user_module_permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
    module_key TEXT NOT NULL CHECK (module_key IN (
        'dashboard', 'stock', 'categories', 'products', 'factory-dispatch',
        'customers', 'billing', 'invoices', 'salespeople', 'salesperson-dispatch',
        'salesperson-invoices', 'salesperson-returns', 'customer-returns',
        'reports', 'settings', 'user-management'
    )),
    can_view BOOLEAN NOT NULL DEFAULT FALSE,
    can_create BOOLEAN NOT NULL DEFAULT FALSE,
    can_edit BOOLEAN NOT NULL DEFAULT FALSE,
    can_delete BOOLEAN NOT NULL DEFAULT FALSE,
    can_export BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    UNIQUE (user_id, module_key)
);

CREATE INDEX IF NOT EXISTS idx_user_module_perms_user ON public.user_module_permissions(user_id);

DROP TRIGGER IF EXISTS trg_user_module_perms_updated_at ON public.user_module_permissions;
CREATE TRIGGER trg_user_module_perms_updated_at
    BEFORE UPDATE ON public.user_module_permissions
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.custom_role_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_name TEXT UNIQUE NOT NULL,
    role_type TEXT NOT NULL DEFAULT 'CUSTOM_ROLE' CHECK (role_type IN ('CUSTOM_ROLE', 'VIEW_ONLY', 'LIMITED_ACCESS')),
    description TEXT NOT NULL DEFAULT '',
    permissions JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_custom_role_templates_updated_at ON public.custom_role_templates;
CREATE TRIGGER trg_custom_role_templates_updated_at
    BEFORE UPDATE ON public.custom_role_templates
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_has_owner BOOLEAN;
    v_role TEXT := 'staff';
    v_role_type TEXT := 'LIMITED_ACCESS';
    v_role_label TEXT := 'Limited Access User';
    v_is_orig_owner BOOLEAN := FALSE;
    v_can_cancel BOOLEAN := FALSE;
    v_name TEXT;
    v_username TEXT;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM public.user_profiles WHERE is_original_owner = TRUE OR role_type = 'OWNER'
    ) INTO v_has_owner;

    IF NOT v_has_owner THEN
        v_role := 'admin';
        v_role_type := 'OWNER';
        v_role_label := 'OWNER / SUPER ADMIN';
        v_is_orig_owner := TRUE;
        v_can_cancel := TRUE;
    END IF;

    v_name := COALESCE(
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'username'), ''),
        SPLIT_PART(NEW.email, '@', 1)
    );
    v_username := LOWER(REGEXP_REPLACE(COALESCE(
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'username'), ''),
        SPLIT_PART(COALESCE(NEW.email, NEW.id::TEXT), '@', 1)
    ), '[^a-zA-Z0-9._-]', '', 'g'));
    IF v_username = '' OR EXISTS (SELECT 1 FROM public.user_profiles WHERE LOWER(username) = v_username) THEN
        v_username := 'user_' || LEFT(REPLACE(NEW.id::TEXT, '-', ''), 8);
    END IF;

    INSERT INTO public.user_profiles (
        id, email, username, full_name, role, role_type, role_label,
        is_original_owner, can_cancel_invoices, is_active, is_removed
    )
    VALUES (
        NEW.id, NEW.email, v_username, v_name, v_role, v_role_type, v_role_label,
        v_is_orig_owner, v_can_cancel, TRUE, FALSE
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

CREATE TABLE IF NOT EXISTS public.company_settings (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    company_name TEXT NOT NULL DEFAULT 'ATASO BOOK INDUSTRIES',
    address TEXT NOT NULL DEFAULT 'No. 5, Dehianga, Muruthalawa, Kandy, Sri Lanka.',
    phone_numbers TEXT NOT NULL DEFAULT '0777 860 495 | 0777 278 126 | 0773 666 939',
    logo_data_url TEXT,
    default_first_discount_pct NUMERIC(5,2) NOT NULL DEFAULT 25.00 CHECK (default_first_discount_pct >= 0 AND default_first_discount_pct <= 100),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID REFERENCES auth.users(id)
);

INSERT INTO public.company_settings (id, company_name, address, phone_numbers, default_first_discount_pct)
VALUES (
    1,
    'ATASO BOOK INDUSTRIES',
    'No. 5, Dehianga, Muruthalawa, Kandy, Sri Lanka.',
    '0777 860 495 | 0777 278 126 | 0773 666 939',
    25.00
)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. PRODUCT CATEGORIES & PRODUCTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT UNIQUE NOT NULL,
    description TEXT DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 100,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_categories_updated_at ON public.categories;
CREATE TRIGGER trg_categories_updated_at
    BEFORE UPDATE ON public.categories
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    category_id UUID NOT NULL REFERENCES public.categories(id) ON DELETE RESTRICT,
    retail_price NUMERIC(12,2) CHECK (retail_price IS NULL OR retail_price >= 0),
    needs_price_entry BOOLEAN NOT NULL DEFAULT FALSE,
    current_stock INTEGER NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
    opening_stock INTEGER NOT NULL DEFAULT 0 CHECK (opening_stock >= 0),
    opening_stock_entered BOOLEAN NOT NULL DEFAULT FALSE,
    minimum_stock INTEGER NOT NULL DEFAULT 1500 CHECK (minimum_stock >= 0),
    units_per_box INTEGER CHECK (units_per_box IS NULL OR units_per_box > 0),
    salesperson_cost NUMERIC(12,2) CHECK (salesperson_cost IS NULL OR salesperson_cost >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    source_note TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.products ADD COLUMN IF NOT EXISTS units_per_box INTEGER CHECK (units_per_box IS NULL OR units_per_box > 0);
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS salesperson_cost NUMERIC(12,2) CHECK (salesperson_cost IS NULL OR salesperson_cost >= 0);

CREATE INDEX IF NOT EXISTS idx_products_category_id ON public.products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_name ON public.products(name);
CREATE INDEX IF NOT EXISTS idx_products_active ON public.products(is_active);
CREATE INDEX IF NOT EXISTS idx_products_stock ON public.products(current_stock);

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
    BEFORE UPDATE ON public.products
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.product_duplicate_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_name TEXT NOT NULL,
    retail_price NUMERIC(12,2),
    matched_product_id UUID REFERENCES public.products(id) ON DELETE CASCADE,
    first_occurrence TEXT NOT NULL,
    duplicate_occurrence TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'merged', 'kept_separate')),
    reviewed_by UUID REFERENCES auth.users(id),
    reviewed_at TIMESTAMPTZ,
    notes TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. OPENING STOCK, STOCK ADJUSTMENTS & STOCK MOVEMENTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.opening_stocks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL UNIQUE REFERENCES public.products(id) ON DELETE CASCADE,
    opening_quantity INTEGER NOT NULL CHECK (opening_quantity >= 0),
    minimum_stock INTEGER NOT NULL DEFAULT 1500 CHECK (minimum_stock >= 0),
    entry_source TEXT NOT NULL DEFAULT 'MANUAL' CHECK (entry_source IN ('MANUAL', 'EXCEL_IMPORT', 'SEED')),
    entered_by UUID REFERENCES auth.users(id),
    entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_opening_stocks_updated_at ON public.opening_stocks;
CREATE TRIGGER trg_opening_stocks_updated_at
    BEFORE UPDATE ON public.opening_stocks
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.stock_adjustments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('OPENING_STOCK', 'INCREASE', 'DECREASE', 'CORRECTION')),
    quantity_change INTEGER NOT NULL,
    stock_before INTEGER NOT NULL CHECK (stock_before >= 0),
    stock_after INTEGER NOT NULL CHECK (stock_after >= 0),
    reason TEXT DEFAULT '',
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_adjustments_product ON public.stock_adjustments(product_id);

CREATE TABLE IF NOT EXISTS public.stock_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    movement_type TEXT NOT NULL CHECK (
        movement_type IN (
            'OPENING_STOCK',
            'FACTORY_DISPATCH',
            'CUSTOMER_INVOICE',
            'SALESPERSON_INVOICE',
            'INVOICE_REVERSAL',
            'SALESPERSON_DISPATCH',
            'STOCK_ADJUSTMENT',
            'SALESPERSON_RETURN',
            'CUSTOMER_RETURN',
            'RETURN_CANCELLATION'
        )
    ),
    quantity_change INTEGER NOT NULL,
    stock_before INTEGER NOT NULL CHECK (stock_before >= 0),
    stock_after INTEGER NOT NULL CHECK (stock_after >= 0),
    reference_type TEXT NOT NULL,
    reference_id UUID,
    reference_no TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Upgrade existing stock_movements constraint idempotently to support Returns
DO $$
DECLARE
    v_con TEXT;
BEGIN
    SELECT conname INTO v_con
    FROM pg_constraint
    WHERE conrelid = 'public.stock_movements'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%movement_type%'
    LIMIT 1;

    IF v_con IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.stock_movements DROP CONSTRAINT %I', v_con);
    END IF;

    ALTER TABLE public.stock_movements
        ADD CONSTRAINT stock_movements_movement_type_check CHECK (
            movement_type IN (
                'OPENING_STOCK',
                'FACTORY_DISPATCH',
                'CUSTOMER_INVOICE',
                'SALESPERSON_INVOICE',
                'INVOICE_REVERSAL',
                'SALESPERSON_DISPATCH',
                'STOCK_ADJUSTMENT',
                'SALESPERSON_RETURN',
                'CUSTOMER_RETURN',
                'RETURN_CANCELLATION'
            )
        );
END $$;

CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON public.stock_movements(product_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_date ON public.stock_movements(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_type ON public.stock_movements(movement_type);

-- Prevent duplicate stock movements for the same transaction / approval batch and product
DROP INDEX IF EXISTS public.uq_stock_movements_tx_product;
CREATE UNIQUE INDEX uq_stock_movements_tx_product
    ON public.stock_movements(reference_type, reference_id, product_id)
    WHERE reference_type IN (
        'FACTORY_DISPATCH',
        'CUSTOMER_INVOICE',
        'INVOICE_CANCELLATION',
        'SALESPERSON_DISPATCH',
        'SALESPERSON_RETURN',
        'CUSTOMER_RETURN',
        'RETURN_CANCELLATION'
    );

-- ----------------------------------------------------------------------------
-- 5. CUSTOMERS & SALESPEOPLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    contact_person TEXT DEFAULT '',
    telephone TEXT DEFAULT '',
    address TEXT DEFAULT '',
    additional_discount_pct NUMERIC(5,2) NOT NULL DEFAULT 0.00 CHECK (additional_discount_pct >= 0 AND additional_discount_pct <= 100),
    assigned_salesperson_id UUID REFERENCES public.salespeople(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS assigned_salesperson_id UUID REFERENCES public.salespeople(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_customers_name ON public.customers(name);
CREATE INDEX IF NOT EXISTS idx_customers_salesperson ON public.customers(assigned_salesperson_id);

DROP TRIGGER IF EXISTS trg_customers_updated_at ON public.customers;
CREATE TRIGGER trg_customers_updated_at
    BEFORE UPDATE ON public.customers
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.salespeople (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salesperson_code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    contact_number TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_salespeople_updated_at ON public.salespeople;
CREATE TRIGGER trg_salespeople_updated_at
    BEFORE UPDATE ON public.salespeople
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.salesperson_product_stock (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salesperson_id UUID NOT NULL REFERENCES public.salespeople(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    available_quantity INTEGER NOT NULL DEFAULT 0 CHECK (available_quantity >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (salesperson_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_sp_product_stock_sp ON public.salesperson_product_stock(salesperson_id);
CREATE INDEX IF NOT EXISTS idx_sp_product_stock_prod ON public.salesperson_product_stock(product_id);

DROP TRIGGER IF EXISTS trg_sp_product_stock_updated_at ON public.salesperson_product_stock;
CREATE TRIGGER trg_sp_product_stock_updated_at
    BEFORE UPDATE ON public.salesperson_product_stock
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. FACTORY DISPATCHES, CUSTOMER INVOICES, CANCELLATIONS & REVERSALS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.factory_dispatches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dispatch_no TEXT UNIQUE NOT NULL,
    idempotency_key UUID UNIQUE,
    dispatch_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    destination TEXT DEFAULT '',
    vehicle_no TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    total_quantity INTEGER NOT NULL DEFAULT 0 CHECK (total_quantity > 0),
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.factory_dispatches ADD COLUMN IF NOT EXISTS idempotency_key UUID UNIQUE;

CREATE INDEX IF NOT EXISTS idx_factory_dispatches_date ON public.factory_dispatches(dispatch_date DESC);

CREATE TABLE IF NOT EXISTS public.factory_dispatch_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dispatch_id UUID NOT NULL REFERENCES public.factory_dispatches(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    product_code_snapshot TEXT NOT NULL,
    product_name_snapshot TEXT NOT NULL,
    category_name_snapshot TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    stock_before INTEGER NOT NULL,
    stock_after INTEGER NOT NULL,
    line_no INTEGER NOT NULL DEFAULT 0
);

ALTER TABLE public.factory_dispatch_items ADD COLUMN IF NOT EXISTS line_no INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_factory_dispatch_items_dispatch ON public.factory_dispatch_items(dispatch_id);

CREATE TABLE IF NOT EXISTS public.customer_invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_no TEXT UNIQUE NOT NULL,
    idempotency_key UUID UNIQUE,
    customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
    customer_code_snapshot TEXT NOT NULL,
    customer_name_snapshot TEXT NOT NULL,
    customer_contact_snapshot TEXT DEFAULT '',
    customer_telephone_snapshot TEXT DEFAULT '',
    customer_address_snapshot TEXT DEFAULT '',
    salesperson_id UUID REFERENCES public.salespeople(id) ON DELETE SET NULL,
    salesperson_code_snapshot TEXT DEFAULT '',
    salesperson_name_snapshot TEXT DEFAULT '',
    invoice_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    invoice_time TIME NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Colombo')::TIME),
    original_retail_total NUMERIC(14,2) NOT NULL CHECK (original_retail_total >= 0),
    first_discount_pct NUMERIC(5,2) NOT NULL DEFAULT 25.00,
    first_discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (first_discount_amount >= 0),
    amount_after_first_discount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount_after_first_discount >= 0),
    additional_discount_pct NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (additional_discount_pct >= 0 AND additional_discount_pct <= 100),
    additional_discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (additional_discount_amount >= 0),
    final_payable_amount NUMERIC(14,2) NOT NULL CHECK (final_payable_amount >= 0),
    total_full_boxes INTEGER NOT NULL DEFAULT 0,
    total_loose_pieces INTEGER NOT NULL DEFAULT 0,
    total_quantity INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'FINALIZED' CHECK (status IN ('FINALIZED', 'CANCELLED')),
    notes TEXT DEFAULT '',
    cancelled_at TIMESTAMPTZ,
    cancelled_by UUID REFERENCES auth.users(id),
    cancellation_reason TEXT,
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Safe additive columns if table existed earlier
ALTER TABLE public.customer_invoices ADD COLUMN IF NOT EXISTS idempotency_key UUID UNIQUE;
ALTER TABLE public.customer_invoices ADD COLUMN IF NOT EXISTS invoice_time TIME NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Colombo')::TIME);
ALTER TABLE public.customer_invoices ADD COLUMN IF NOT EXISTS total_full_boxes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.customer_invoices ADD COLUMN IF NOT EXISTS total_loose_pieces INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.customer_invoices ADD COLUMN IF NOT EXISTS total_quantity INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.customer_invoices ADD COLUMN IF NOT EXISTS salesperson_id UUID REFERENCES public.salespeople(id) ON DELETE SET NULL;
ALTER TABLE public.customer_invoices ADD COLUMN IF NOT EXISTS salesperson_code_snapshot TEXT DEFAULT '';
ALTER TABLE public.customer_invoices ADD COLUMN IF NOT EXISTS salesperson_name_snapshot TEXT DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_customer_invoices_date ON public.customer_invoices(invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_customer_invoices_customer ON public.customer_invoices(customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_invoices_salesperson ON public.customer_invoices(salesperson_id);
CREATE INDEX IF NOT EXISTS idx_customer_invoices_status ON public.customer_invoices(status);

CREATE TABLE IF NOT EXISTS public.invoice_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL REFERENCES public.customer_invoices(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    product_code_snapshot TEXT NOT NULL,
    product_name_snapshot TEXT NOT NULL,
    category_name_snapshot TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    units_per_box_snapshot INTEGER,
    full_boxes INTEGER NOT NULL DEFAULT 0,
    loose_pieces INTEGER NOT NULL DEFAULT 0,
    retail_price NUMERIC(12,2) NOT NULL CHECK (retail_price >= 0),
    line_total NUMERIC(14,2) NOT NULL CHECK (line_total >= 0),
    line_no INTEGER NOT NULL DEFAULT 0
);

ALTER TABLE public.invoice_items ADD COLUMN IF NOT EXISTS units_per_box_snapshot INTEGER;
ALTER TABLE public.invoice_items ADD COLUMN IF NOT EXISTS full_boxes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.invoice_items ADD COLUMN IF NOT EXISTS loose_pieces INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.invoice_items ADD COLUMN IF NOT EXISTS from_salesperson_stock INTEGER NOT NULL DEFAULT 0 CHECK (from_salesperson_stock >= 0);
ALTER TABLE public.invoice_items ADD COLUMN IF NOT EXISTS from_warehouse_stock INTEGER NOT NULL DEFAULT 0 CHECK (from_warehouse_stock >= 0);
ALTER TABLE public.invoice_items ADD COLUMN IF NOT EXISTS line_no INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON public.invoice_items(invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoice_items_product ON public.invoice_items(product_id);

CREATE TABLE IF NOT EXISTS public.invoice_cancellations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL UNIQUE REFERENCES public.customer_invoices(id) ON DELETE CASCADE,
    invoice_no TEXT NOT NULL,
    cancellation_reason TEXT NOT NULL,
    cancelled_by UUID REFERENCES auth.users(id),
    cancelled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.stock_reversals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cancellation_id UUID NOT NULL REFERENCES public.invoice_cancellations(id) ON DELETE CASCADE,
    invoice_id UUID NOT NULL REFERENCES public.customer_invoices(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    product_code_snapshot TEXT NOT NULL,
    product_name_snapshot TEXT NOT NULL,
    quantity_restored INTEGER NOT NULL CHECK (quantity_restored > 0),
    stock_before INTEGER NOT NULL,
    stock_after INTEGER NOT NULL,
    reversed_by UUID REFERENCES auth.users(id),
    reversed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (invoice_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_stock_reversals_invoice ON public.stock_reversals(invoice_id);

-- ----------------------------------------------------------------------------
-- 7. SALESPERSON DISPATCHES & ITEMS (QUANTITY-ONLY, NO PRICING)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.salesperson_dispatches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dispatch_no TEXT UNIQUE NOT NULL,
    idempotency_key UUID UNIQUE,
    salesperson_id UUID REFERENCES public.salespeople(id) ON DELETE SET NULL,
    salesperson_code_snapshot TEXT NOT NULL,
    salesperson_name_snapshot TEXT NOT NULL,
    salesperson_contact_snapshot TEXT DEFAULT '',
    dispatch_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    dispatch_time TIME NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Colombo')::TIME),
    total_quantity INTEGER NOT NULL DEFAULT 0 CHECK (total_quantity > 0),
    total_full_boxes INTEGER NOT NULL DEFAULT 0,
    total_loose_pieces INTEGER NOT NULL DEFAULT 0,
    total_dispatch_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_dispatch_amount >= 0),
    notes TEXT DEFAULT '',
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.salesperson_dispatches ADD COLUMN IF NOT EXISTS idempotency_key UUID UNIQUE;
ALTER TABLE public.salesperson_dispatches ADD COLUMN IF NOT EXISTS dispatch_time TIME NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Colombo')::TIME);
ALTER TABLE public.salesperson_dispatches ADD COLUMN IF NOT EXISTS total_full_boxes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.salesperson_dispatches ADD COLUMN IF NOT EXISTS total_loose_pieces INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.salesperson_dispatches ADD COLUMN IF NOT EXISTS total_dispatch_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_dispatch_amount >= 0);
ALTER TABLE public.salesperson_dispatches ADD COLUMN IF NOT EXISTS dispatch_source TEXT NOT NULL DEFAULT 'MANUAL' CHECK (dispatch_source IN ('MANUAL', 'CUSTOMER_INVOICE'));
ALTER TABLE public.salesperson_dispatches ADD COLUMN IF NOT EXISTS source_invoice_id UUID REFERENCES public.customer_invoices(id) ON DELETE CASCADE;
ALTER TABLE public.salesperson_dispatches ADD COLUMN IF NOT EXISTS source_invoice_no TEXT DEFAULT '';
ALTER TABLE public.salesperson_dispatches ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL;
ALTER TABLE public.salesperson_dispatches ADD COLUMN IF NOT EXISTS customer_code_snapshot TEXT DEFAULT '';
ALTER TABLE public.salesperson_dispatches ADD COLUMN IF NOT EXISTS customer_name_snapshot TEXT DEFAULT '';
ALTER TABLE public.salesperson_dispatches ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CANCELLED'));

CREATE INDEX IF NOT EXISTS idx_salesperson_dispatches_date ON public.salesperson_dispatches(dispatch_date DESC);
CREATE INDEX IF NOT EXISTS idx_salesperson_dispatches_sp ON public.salesperson_dispatches(salesperson_id);
CREATE INDEX IF NOT EXISTS idx_salesperson_dispatches_source_inv ON public.salesperson_dispatches(source_invoice_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_salesperson_dispatches_source_invoice ON public.salesperson_dispatches(source_invoice_id) WHERE source_invoice_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.dispatch_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dispatch_id UUID NOT NULL REFERENCES public.salesperson_dispatches(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    product_code_snapshot TEXT NOT NULL,
    product_name_snapshot TEXT NOT NULL,
    category_name_snapshot TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    units_per_box_snapshot INTEGER,
    full_boxes INTEGER NOT NULL DEFAULT 0,
    loose_pieces INTEGER NOT NULL DEFAULT 0,
    retail_price_snapshot NUMERIC(12,2),
    dispatch_cost_snapshot NUMERIC(12,2),
    line_total NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (line_total >= 0),
    stock_before INTEGER NOT NULL,
    stock_after INTEGER NOT NULL,
    line_no INTEGER NOT NULL DEFAULT 0
);

ALTER TABLE public.dispatch_items ADD COLUMN IF NOT EXISTS units_per_box_snapshot INTEGER;
ALTER TABLE public.dispatch_items ADD COLUMN IF NOT EXISTS full_boxes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.dispatch_items ADD COLUMN IF NOT EXISTS loose_pieces INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.dispatch_items ADD COLUMN IF NOT EXISTS retail_price_snapshot NUMERIC(12,2);
ALTER TABLE public.dispatch_items ADD COLUMN IF NOT EXISTS dispatch_cost_snapshot NUMERIC(12,2);
ALTER TABLE public.dispatch_items ADD COLUMN IF NOT EXISTS line_total NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (line_total >= 0);
ALTER TABLE public.dispatch_items ADD COLUMN IF NOT EXISTS line_no INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_dispatch_items_dispatch ON public.dispatch_items(dispatch_id);
CREATE INDEX IF NOT EXISTS idx_dispatch_items_product ON public.dispatch_items(product_id);

-- Reference Number Sequences
CREATE SEQUENCE IF NOT EXISTS public.seq_factory_dispatch START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_customer_invoice START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_salesperson_dispatch START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_salesperson_return START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_customer_return START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_return_settlement START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_product_code START 230;
CREATE SEQUENCE IF NOT EXISTS public.seq_customer_code START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_salesperson_code START 1;

-- ----------------------------------------------------------------------------
-- 7B. RETURNS MANAGEMENT TABLES (SALESPERSON RETURNS, CUSTOMER RETURNS & SETTLEMENTS)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.returns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    return_no TEXT UNIQUE NOT NULL,
    idempotency_key UUID UNIQUE,
    return_type TEXT NOT NULL CHECK (return_type IN ('SALESPERSON', 'CUSTOMER')),
    salesperson_id UUID REFERENCES public.salespeople(id) ON DELETE SET NULL,
    salesperson_dispatch_id UUID REFERENCES public.salesperson_dispatches(id) ON DELETE RESTRICT,
    dispatch_no_snapshot TEXT DEFAULT '',
    salesperson_code_snapshot TEXT DEFAULT '',
    salesperson_name_snapshot TEXT DEFAULT '',
    salesperson_contact_snapshot TEXT DEFAULT '',
    customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
    customer_invoice_id UUID REFERENCES public.customer_invoices(id) ON DELETE RESTRICT,
    invoice_no_snapshot TEXT DEFAULT '',
    customer_code_snapshot TEXT DEFAULT '',
    customer_name_snapshot TEXT DEFAULT '',
    customer_contact_snapshot TEXT DEFAULT '',
    customer_telephone_snapshot TEXT DEFAULT '',
    customer_address_snapshot TEXT DEFAULT '',
    return_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    return_time TIME NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Colombo')::TIME),
    status TEXT NOT NULL DEFAULT 'PENDING_INSPECTION' CHECK (
        status IN ('DRAFT', 'PENDING_INSPECTION', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'CANCELLED')
    ),
    reason TEXT NOT NULL DEFAULT '',
    notes TEXT DEFAULT '',
    total_returned_qty INTEGER NOT NULL DEFAULT 0 CHECK (total_returned_qty >= 0),
    total_good_qty INTEGER NOT NULL DEFAULT 0 CHECK (total_good_qty >= 0),
    total_damaged_qty INTEGER NOT NULL DEFAULT 0 CHECK (total_damaged_qty >= 0),
    total_defective_qty INTEGER NOT NULL DEFAULT 0 CHECK (total_defective_qty >= 0),
    total_pending_qty INTEGER NOT NULL DEFAULT 0 CHECK (total_pending_qty >= 0),
    total_rejected_qty INTEGER NOT NULL DEFAULT 0 CHECK (total_rejected_qty >= 0),
    approved_stock_added_qty INTEGER NOT NULL DEFAULT 0 CHECK (approved_stock_added_qty >= 0),
    reversed_stock_qty INTEGER NOT NULL DEFAULT 0 CHECK (reversed_stock_qty >= 0),
    eligible_return_value NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (eligible_return_value >= 0),
    created_by UUID REFERENCES auth.users(id),
    created_by_name TEXT NOT NULL DEFAULT 'Owner',
    approved_by UUID REFERENCES auth.users(id),
    approved_by_name TEXT DEFAULT '',
    approved_at TIMESTAMPTZ,
    cancelled_by UUID REFERENCES auth.users(id),
    cancelled_by_name TEXT DEFAULT '',
    cancelled_at TIMESTAMPTZ,
    cancellation_reason TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_returns_source CHECK (
        (return_type = 'SALESPERSON' AND salesperson_id IS NOT NULL)
        OR
        (return_type = 'CUSTOMER' AND customer_invoice_id IS NOT NULL)
    )
);

ALTER TABLE public.returns DROP CONSTRAINT IF EXISTS chk_returns_source;
ALTER TABLE public.returns ADD CONSTRAINT chk_returns_source CHECK (
    (return_type = 'SALESPERSON' AND salesperson_id IS NOT NULL)
    OR
    (return_type = 'CUSTOMER' AND customer_invoice_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_returns_type ON public.returns(return_type);
CREATE INDEX IF NOT EXISTS idx_returns_date ON public.returns(return_date DESC);
CREATE INDEX IF NOT EXISTS idx_returns_status ON public.returns(status);
CREATE INDEX IF NOT EXISTS idx_returns_sp_dispatch ON public.returns(salesperson_dispatch_id);
CREATE INDEX IF NOT EXISTS idx_returns_cust_invoice ON public.returns(customer_invoice_id);
CREATE INDEX IF NOT EXISTS idx_returns_sp ON public.returns(salesperson_id);
CREATE INDEX IF NOT EXISTS idx_returns_cust ON public.returns(customer_id);

DROP TRIGGER IF EXISTS trg_returns_updated_at ON public.returns;
CREATE TRIGGER trg_returns_updated_at
    BEFORE UPDATE ON public.returns
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.return_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    return_id UUID NOT NULL REFERENCES public.returns(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    product_code_snapshot TEXT NOT NULL,
    product_name_snapshot TEXT NOT NULL,
    category_name_snapshot TEXT NOT NULL DEFAULT '',
    original_qty INTEGER NOT NULL CHECK (original_qty >= 0),
    unit_retail_price NUMERIC(12,2) NOT NULL DEFAULT 0,
    unit_net_price NUMERIC(14,4) NOT NULL DEFAULT 0,
    returned_qty INTEGER NOT NULL CHECK (returned_qty > 0),
    good_qty INTEGER NOT NULL DEFAULT 0 CHECK (good_qty >= 0),
    approved_good_qty INTEGER NOT NULL DEFAULT 0 CHECK (approved_good_qty >= 0),
    damaged_qty INTEGER NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
    defective_qty INTEGER NOT NULL DEFAULT 0 CHECK (defective_qty >= 0),
    pending_qty INTEGER NOT NULL DEFAULT 0 CHECK (pending_qty >= 0),
    rejected_qty INTEGER NOT NULL DEFAULT 0 CHECK (rejected_qty >= 0),
    eligible_line_value NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (eligible_line_value >= 0),
    inspection_notes TEXT DEFAULT '',
    line_no INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT chk_return_item_qty_sum CHECK (
        good_qty + damaged_qty + defective_qty + pending_qty + rejected_qty = returned_qty
    ),
    CONSTRAINT chk_return_item_approved_good CHECK (approved_good_qty <= good_qty)
);

ALTER TABLE public.return_items ADD COLUMN IF NOT EXISTS line_no INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.return_items DROP CONSTRAINT IF EXISTS return_items_original_qty_check;
ALTER TABLE public.return_items ADD CONSTRAINT return_items_original_qty_check CHECK (original_qty >= 0);

CREATE INDEX IF NOT EXISTS idx_return_items_return ON public.return_items(return_id);
CREATE INDEX IF NOT EXISTS idx_return_items_product ON public.return_items(product_id);

CREATE TABLE IF NOT EXISTS public.return_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    return_id UUID NOT NULL REFERENCES public.returns(id) ON DELETE CASCADE,
    idempotency_key UUID UNIQUE,
    action_type TEXT NOT NULL CHECK (
        action_type IN ('CREATED_DRAFT', 'SUBMITTED_PENDING', 'APPROVED', 'PARTIALLY_APPROVED', 'PENDING_RESOLVED', 'REJECTED', 'CANCELLED')
    ),
    good_qty_added INTEGER NOT NULL DEFAULT 0,
    damaged_qty INTEGER NOT NULL DEFAULT 0,
    defective_qty INTEGER NOT NULL DEFAULT 0,
    pending_qty_remaining INTEGER NOT NULL DEFAULT 0,
    rejected_qty INTEGER NOT NULL DEFAULT 0,
    acted_by UUID REFERENCES auth.users(id),
    acted_by_name TEXT NOT NULL DEFAULT 'Owner',
    acted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    notes TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_return_approvals_return ON public.return_approvals(return_id);

CREATE TABLE IF NOT EXISTS public.customer_return_settlements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    settlement_no TEXT UNIQUE NOT NULL,
    idempotency_key UUID UNIQUE,
    return_id UUID NOT NULL REFERENCES public.returns(id) ON DELETE CASCADE,
    invoice_id UUID NOT NULL REFERENCES public.customer_invoices(id) ON DELETE RESTRICT,
    invoice_no_snapshot TEXT NOT NULL,
    customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
    customer_name_snapshot TEXT NOT NULL,
    settlement_type TEXT NOT NULL CHECK (settlement_type IN ('REFUND', 'CREDIT_NOTE', 'EXCHANGE', 'NO_REFUND')),
    amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
    exchange_reference TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    issued_by UUID REFERENCES auth.users(id),
    issued_by_name TEXT NOT NULL DEFAULT 'Owner',
    issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_return_settlements_return ON public.customer_return_settlements(return_id);
CREATE INDEX IF NOT EXISTS idx_return_settlements_invoice ON public.customer_return_settlements(invoice_id);
CREATE INDEX IF NOT EXISTS idx_return_settlements_customer ON public.customer_return_settlements(customer_id);

-- ----------------------------------------------------------------------------
-- 8. LOW-STOCK & INVENTORY REPORTING VIEWS (SECURITY INVOKER)
-- ----------------------------------------------------------------------------
DROP VIEW IF EXISTS public.v_current_inventory;
CREATE OR REPLACE VIEW public.v_current_inventory
WITH (security_invoker = true) AS
SELECT
    p.id,
    p.product_code,
    p.name AS product_name,
    c.name AS category_name,
    p.retail_price,
    p.salesperson_cost,
    p.needs_price_entry,
    p.opening_stock,
    p.current_stock,
    p.minimum_stock,
    p.units_per_box,
    CASE
        WHEN NOT p.opening_stock_entered AND p.current_stock <= 0 THEN 'NEEDS_OPENING_STOCK'
        WHEN p.current_stock <= 0 THEN 'OUT_OF_STOCK'
        WHEN p.current_stock <= p.minimum_stock THEN 'LOW_STOCK'
        WHEN p.minimum_stock > 0 AND p.current_stock <= CEIL(p.minimum_stock * 1.25) THEN 'APPROACHING_MIN'
        ELSE 'IN_STOCK'
    END AS stock_status,
    p.is_active,
    p.created_at,
    p.updated_at
FROM public.products p
JOIN public.categories c ON c.id = p.category_id;

DROP VIEW IF EXISTS public.v_low_stock_products;
CREATE OR REPLACE VIEW public.v_low_stock_products
WITH (security_invoker = true) AS
SELECT
    p.id,
    p.product_code,
    p.name AS product_name,
    c.name AS category_name,
    p.retail_price,
    p.current_stock,
    p.minimum_stock,
    p.units_per_box,
    GREATEST(0, p.minimum_stock - p.current_stock) AS shortfall
FROM public.products p
JOIN public.categories c ON c.id = p.category_id
WHERE p.is_active = TRUE
  AND p.current_stock > 0
  AND p.current_stock <= p.minimum_stock
ORDER BY p.current_stock ASC;

CREATE OR REPLACE VIEW public.v_out_of_stock_products
WITH (security_invoker = true) AS
SELECT
    p.id,
    p.product_code,
    p.name AS product_name,
    c.name AS category_name,
    p.retail_price,
    p.current_stock,
    p.minimum_stock
FROM public.products p
JOIN public.categories c ON c.id = p.category_id
WHERE p.is_active = TRUE
  AND p.opening_stock_entered = TRUE
  AND p.current_stock <= 0
ORDER BY c.sort_order, p.name;

CREATE OR REPLACE VIEW public.v_category_wise_inventory
WITH (security_invoker = true) AS
SELECT
    c.id AS category_id,
    c.name AS category_name,
    COUNT(p.id) FILTER (WHERE p.is_active) AS active_products,
    COALESCE(SUM(p.current_stock) FILTER (WHERE p.is_active), 0) AS total_available_units,
    COUNT(p.id) FILTER (WHERE p.is_active AND p.current_stock > 0 AND p.current_stock <= p.minimum_stock) AS low_stock_count,
    COUNT(p.id) FILTER (WHERE p.is_active AND p.opening_stock_entered AND p.current_stock <= 0) AS out_of_stock_count
FROM public.categories c
LEFT JOIN public.products p ON p.category_id = c.id
GROUP BY c.id, c.name, c.sort_order
ORDER BY c.sort_order, c.name;

-- ----------------------------------------------------------------------------
-- 9. ROW LEVEL SECURITY (RLS) RBAC HELPERS, OWNER PROTECTION & POLICIES
-- ----------------------------------------------------------------------------
-- Enforces Supabase Auth + Role-Based Module Permissions across all ERP tables.
-- View-Only users cannot insert, update, or delete records even via direct API calls.
CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT auth.uid() IS NOT NULL AND EXISTS (
        SELECT 1
        FROM public.user_profiles up
        WHERE up.id = auth.uid()
          AND up.is_active = TRUE
          AND up.is_removed = FALSE
    );
$$;

CREATE OR REPLACE FUNCTION public.is_owner_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT auth.uid() IS NOT NULL AND EXISTS (
        SELECT 1
        FROM public.user_profiles up
        WHERE up.id = auth.uid()
          AND up.is_active = TRUE
          AND up.is_removed = FALSE
          AND (up.role_type = 'OWNER' OR up.role = 'admin')
    );
$$;

CREATE OR REPLACE FUNCTION public.is_admin_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT public.is_owner_user();
$$;

CREATE OR REPLACE FUNCTION public.has_module_perm(p_module TEXT, p_action TEXT DEFAULT 'view')
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_prof public.user_profiles%ROWTYPE;
    v_perm public.user_module_permissions%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RETURN FALSE;
    END IF;

    SELECT * INTO v_prof
    FROM public.user_profiles
    WHERE id = v_uid AND is_active = TRUE AND is_removed = FALSE;
    IF NOT FOUND THEN
        RETURN FALSE;
    END IF;

    -- Original Owner / Super Admin always retains full access to every module
    IF v_prof.role_type = 'OWNER' OR v_prof.role = 'admin' THEN
        RETURN TRUE;
    END IF;

    -- User Management is strictly restricted to Owner / Super Admin
    IF p_module = 'user-management' THEN
        RETURN FALSE;
    END IF;

    SELECT * INTO v_perm
    FROM public.user_module_permissions
    WHERE user_id = v_uid AND module_key = p_module;
    IF NOT FOUND THEN
        RETURN FALSE;
    END IF;

    IF p_action = 'view' THEN
        RETURN v_perm.can_view;
    ELSIF p_action = 'create' THEN
        RETURN v_perm.can_view AND v_perm.can_create;
    ELSIF p_action = 'edit' THEN
        RETURN v_perm.can_view AND v_perm.can_edit;
    ELSIF p_action = 'delete' THEN
        RETURN v_perm.can_view AND v_perm.can_delete;
    ELSIF p_action = 'export' THEN
        RETURN v_perm.can_view AND v_perm.can_export;
    END IF;

    RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION public.can_cancel_invoice()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT public.is_owner_user()
        OR public.has_module_perm('invoices', 'delete')
        OR public.has_module_perm('invoices', 'edit');
$$;

-- Trigger protection: never allow self-promotion, creating a second Owner,
-- or deleting/demoting/deactivating the original Owner account.
CREATE OR REPLACE FUNCTION public.protect_owner_and_roles()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller UUID := auth.uid();
    v_caller_is_owner BOOLEAN := public.is_owner_user();
BEGIN
    -- Trusted SQL Editor / service_role backend operations (auth.uid() IS NULL) can bootstrap/administer
    IF TG_OP = 'DELETE' THEN
        IF OLD.is_original_owner = TRUE OR OLD.role_type = 'OWNER' THEN
            RAISE EXCEPTION 'Protected Account: The original Owner / Super Admin account cannot be deleted.';
        END IF;
        IF v_caller IS NOT NULL AND NOT v_caller_is_owner THEN
            RAISE EXCEPTION 'Unauthorized: Only Owner / Super Admin can remove user accounts.';
        END IF;
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF OLD.is_original_owner = TRUE THEN
            IF NEW.role <> 'admin' OR NEW.role_type <> 'OWNER' OR NEW.is_original_owner <> TRUE
               OR NEW.is_active <> TRUE OR NEW.is_removed <> FALSE THEN
                RAISE EXCEPTION 'Protected Account: Original Owner / Super Admin cannot be demoted, deactivated, or removed.';
            END IF;
        END IF;

        IF v_caller IS NOT NULL AND NOT v_caller_is_owner THEN
            -- Ordinary users cannot change anyone's role, active flag, owner flag, or username
            IF NEW.role IS DISTINCT FROM OLD.role
               OR NEW.role_type IS DISTINCT FROM OLD.role_type
               OR NEW.role_label IS DISTINCT FROM OLD.role_label
               OR NEW.is_original_owner IS DISTINCT FROM OLD.is_original_owner
               OR NEW.is_active IS DISTINCT FROM OLD.is_active
               OR NEW.is_removed IS DISTINCT FROM OLD.is_removed
               OR NEW.can_cancel_invoices IS DISTINCT FROM OLD.can_cancel_invoices THEN
                RAISE EXCEPTION 'Unauthorized: Only the Owner / Super Admin can modify roles, status, or permissions.';
            END IF;
        END IF;

        IF NEW.role_type = 'OWNER' AND NOT OLD.is_original_owner AND EXISTS (
            SELECT 1 FROM public.user_profiles WHERE (is_original_owner = TRUE OR role_type = 'OWNER') AND id <> NEW.id
        ) THEN
            RAISE EXCEPTION 'Only one Owner / Super Admin account is allowed in this ERP.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_owner_profile ON public.user_profiles;
CREATE TRIGGER trg_protect_owner_profile
    BEFORE UPDATE OR DELETE ON public.user_profiles
    FOR EACH ROW EXECUTE FUNCTION public.protect_owner_and_roles();

CREATE OR REPLACE FUNCTION public.protect_owner_permissions_table()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_target_uid UUID := COALESCE(NEW.user_id, OLD.user_id);
BEGIN
    IF EXISTS (SELECT 1 FROM public.user_profiles WHERE id = v_target_uid AND is_original_owner = TRUE) THEN
        RAISE EXCEPTION 'Protected Account: Owner / Super Admin always holds full permissions.';
    END IF;
    IF auth.uid() IS NOT NULL AND NOT public.is_owner_user() THEN
        RAISE EXCEPTION 'Unauthorized: Only Owner / Super Admin can manage module permissions.';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_owner_permissions ON public.user_module_permissions;
CREATE TRIGGER trg_protect_owner_permissions
    BEFORE INSERT OR UPDATE OR DELETE ON public.user_module_permissions
    FOR EACH ROW EXECUTE FUNCTION public.protect_owner_permissions_table();

-- Safe self-provisioning RPC if an auth.users account existed before trigger creation
CREATE OR REPLACE FUNCTION public.rpc_ensure_user_profile()
RETURNS public.user_profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_email TEXT;
    v_meta JSONB;
    v_profile public.user_profiles%ROWTYPE;
    v_has_owner BOOLEAN;
    v_uname TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT * INTO v_profile FROM public.user_profiles WHERE id = v_uid;
    IF FOUND THEN
        RETURN v_profile;
    END IF;

    SELECT email, raw_user_meta_data INTO v_email, v_meta FROM auth.users WHERE id = v_uid;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Auth user record not found.';
    END IF;

    SELECT EXISTS (SELECT 1 FROM public.user_profiles WHERE is_original_owner = TRUE OR role_type = 'OWNER') INTO v_has_owner;
    v_uname := LOWER(REGEXP_REPLACE(COALESCE(
        NULLIF(TRIM(v_meta ->> 'username'), ''),
        SPLIT_PART(COALESCE(v_email, v_uid::TEXT), '@', 1)
    ), '[^a-zA-Z0-9._-]', '', 'g'));
    IF v_uname = '' OR EXISTS (SELECT 1 FROM public.user_profiles WHERE LOWER(username) = v_uname) THEN
        v_uname := 'user_' || LEFT(REPLACE(v_uid::TEXT, '-', ''), 8);
    END IF;

    INSERT INTO public.user_profiles (
        id, email, username, full_name, role, role_type, role_label,
        is_original_owner, can_cancel_invoices, is_active, is_removed
    )
    VALUES (
        v_uid,
        COALESCE(v_email, v_uid::TEXT || '@users.ataso.local'),
        v_uname,
        COALESCE(NULLIF(TRIM(v_meta ->> 'full_name'), ''), v_uname, 'Owner'),
        CASE WHEN NOT v_has_owner THEN 'admin' ELSE 'staff' END,
        CASE WHEN NOT v_has_owner THEN 'OWNER' ELSE 'LIMITED_ACCESS' END,
        CASE WHEN NOT v_has_owner THEN 'OWNER / SUPER ADMIN' ELSE 'Limited Access User' END,
        NOT v_has_owner,
        NOT v_has_owner,
        TRUE,
        FALSE
    )
    ON CONFLICT (id) DO NOTHING;

    SELECT * INTO v_profile FROM public.user_profiles WHERE id = v_uid;
    RETURN v_profile;
END;
$$;

-- Ensure any existing admin profile is upgraded cleanly to Original Owner if no owner yet
UPDATE public.user_profiles
SET role_type = 'OWNER',
    role_label = 'OWNER / SUPER ADMIN',
    is_original_owner = TRUE,
    username = COALESCE(NULLIF(TRIM(username), ''), LOWER(REGEXP_REPLACE(SPLIT_PART(email, '@', 1), '[^a-zA-Z0-9._-]', '', 'g')))
WHERE id = (
    SELECT id FROM public.user_profiles
    WHERE role = 'admin'
    ORDER BY created_at ASC
    LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM public.user_profiles WHERE is_original_owner = TRUE);

-- Backfill any pre-existing auth.users missing from user_profiles
INSERT INTO public.user_profiles (
    id, email, username, full_name, role, role_type, role_label,
    is_original_owner, can_cancel_invoices, is_active, is_removed
)
SELECT
    u.id,
    COALESCE(u.email, u.id::TEXT || '@users.ataso.local'),
    LOWER(REGEXP_REPLACE(COALESCE(NULLIF(TRIM(u.raw_user_meta_data ->> 'username'), ''), SPLIT_PART(COALESCE(u.email, u.id::TEXT), '@', 1)), '[^a-zA-Z0-9._-]', '', 'g')),
    COALESCE(NULLIF(TRIM(u.raw_user_meta_data ->> 'full_name'), ''), SPLIT_PART(COALESCE(u.email, 'Owner'), '@', 1)),
    CASE
        WHEN ROW_NUMBER() OVER (ORDER BY u.created_at ASC) = 1
             AND NOT EXISTS (SELECT 1 FROM public.user_profiles WHERE is_original_owner = TRUE OR role_type = 'OWNER')
        THEN 'admin'
        ELSE 'staff'
    END,
    CASE
        WHEN ROW_NUMBER() OVER (ORDER BY u.created_at ASC) = 1
             AND NOT EXISTS (SELECT 1 FROM public.user_profiles WHERE is_original_owner = TRUE OR role_type = 'OWNER')
        THEN 'OWNER'
        ELSE 'LIMITED_ACCESS'
    END,
    CASE
        WHEN ROW_NUMBER() OVER (ORDER BY u.created_at ASC) = 1
             AND NOT EXISTS (SELECT 1 FROM public.user_profiles WHERE is_original_owner = TRUE OR role_type = 'OWNER')
        THEN 'OWNER / SUPER ADMIN'
        ELSE 'Limited Access User'
    END,
    (ROW_NUMBER() OVER (ORDER BY u.created_at ASC) = 1
     AND NOT EXISTS (SELECT 1 FROM public.user_profiles WHERE is_original_owner = TRUE OR role_type = 'OWNER')),
    (ROW_NUMBER() OVER (ORDER BY u.created_at ASC) = 1
     AND NOT EXISTS (SELECT 1 FROM public.user_profiles WHERE is_original_owner = TRUE OR role_type = 'OWNER')),
    TRUE,
    FALSE
FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = u.id)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_module_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_role_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_duplicate_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opening_stocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salespeople ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salesperson_product_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.factory_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.factory_dispatch_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_cancellations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_reversals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salesperson_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispatch_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.return_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.return_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_return_settlements ENABLE ROW LEVEL SECURITY;

-- user_profiles (only own active profile or Owner; no anon access)
DROP POLICY IF EXISTS "Users read own profile or admin reads all" ON public.user_profiles;
CREATE POLICY "Users read own profile or admin reads all"
    ON public.user_profiles FOR SELECT TO authenticated
    USING ((id = auth.uid() AND is_active = TRUE AND is_removed = FALSE) OR public.is_owner_user());
DROP POLICY IF EXISTS "Admin manages user profiles" ON public.user_profiles;
CREATE POLICY "Admin manages user profiles"
    ON public.user_profiles FOR UPDATE TO authenticated
    USING (public.is_owner_user()) WITH CHECK (public.is_owner_user());

-- user_module_permissions (users read own permissions; only Owner manages via RPC/table)
DROP POLICY IF EXISTS "Users read own permissions or owner reads all" ON public.user_module_permissions;
CREATE POLICY "Users read own permissions or owner reads all"
    ON public.user_module_permissions FOR SELECT TO authenticated
    USING ((user_id = auth.uid() AND public.is_active_user()) OR public.is_owner_user());
DROP POLICY IF EXISTS "Owner manages module permissions" ON public.user_module_permissions;
CREATE POLICY "Owner manages module permissions"
    ON public.user_module_permissions FOR ALL TO authenticated
    USING (public.is_owner_user()) WITH CHECK (public.is_owner_user());

-- custom_role_templates (Owner only)
DROP POLICY IF EXISTS "Owner reads custom roles" ON public.custom_role_templates;
CREATE POLICY "Owner reads custom roles"
    ON public.custom_role_templates FOR SELECT TO authenticated
    USING (public.is_owner_user());
DROP POLICY IF EXISTS "Owner manages custom roles" ON public.custom_role_templates;
CREATE POLICY "Owner manages custom roles"
    ON public.custom_role_templates FOR ALL TO authenticated
    USING (public.is_owner_user()) WITH CHECK (public.is_owner_user());

-- company_settings (active authenticated users can read branding for invoices; Settings edit requires permission)
DROP POLICY IF EXISTS "Active users read company settings" ON public.company_settings;
CREATE POLICY "Active users read company settings"
    ON public.company_settings FOR SELECT TO authenticated
    USING (public.is_active_user());
DROP POLICY IF EXISTS "Admin updates company settings" ON public.company_settings;
CREATE POLICY "Admin updates company settings"
    ON public.company_settings FOR UPDATE TO authenticated
    USING (public.has_module_perm('settings', 'edit')) WITH CHECK (public.has_module_perm('settings', 'edit'));

-- categories
DROP POLICY IF EXISTS "Active users read categories" ON public.categories;
CREATE POLICY "Active users read categories"
    ON public.categories FOR SELECT TO authenticated
    USING (
        public.has_module_perm('categories', 'view')
        OR public.has_module_perm('products', 'view')
        OR public.has_module_perm('stock', 'view')
        OR public.has_module_perm('factory-dispatch', 'view')
        OR public.has_module_perm('billing', 'view')
        OR public.has_module_perm('salesperson-dispatch', 'view')
        OR public.has_module_perm('reports', 'view')
        OR public.has_module_perm('dashboard', 'view')
    );
DROP POLICY IF EXISTS "Active users insert categories" ON public.categories;
CREATE POLICY "Active users insert categories"
    ON public.categories FOR INSERT TO authenticated
    WITH CHECK (public.has_module_perm('categories', 'create'));
DROP POLICY IF EXISTS "Active users update categories" ON public.categories;
CREATE POLICY "Active users update categories"
    ON public.categories FOR UPDATE TO authenticated
    USING (public.has_module_perm('categories', 'edit')) WITH CHECK (public.has_module_perm('categories', 'edit'));
DROP POLICY IF EXISTS "Active users delete categories" ON public.categories;
CREATE POLICY "Active users delete categories"
    ON public.categories FOR DELETE TO authenticated
    USING (public.has_module_perm('categories', 'delete'));

-- products
DROP POLICY IF EXISTS "Active users read products" ON public.products;
CREATE POLICY "Active users read products"
    ON public.products FOR SELECT TO authenticated
    USING (
        public.has_module_perm('products', 'view')
        OR public.has_module_perm('stock', 'view')
        OR public.has_module_perm('factory-dispatch', 'view')
        OR public.has_module_perm('billing', 'view')
        OR public.has_module_perm('salesperson-dispatch', 'view')
        OR public.has_module_perm('salesperson-returns', 'view')
        OR public.has_module_perm('customer-returns', 'view')
        OR public.has_module_perm('reports', 'view')
        OR public.has_module_perm('dashboard', 'view')
    );
DROP POLICY IF EXISTS "Active users insert products" ON public.products;
CREATE POLICY "Active users insert products"
    ON public.products FOR INSERT TO authenticated
    WITH CHECK (public.has_module_perm('products', 'create'));
DROP POLICY IF EXISTS "Active users update products" ON public.products;
CREATE POLICY "Active users update products"
    ON public.products FOR UPDATE TO authenticated
    USING (public.has_module_perm('products', 'edit')) WITH CHECK (public.has_module_perm('products', 'edit'));
DROP POLICY IF EXISTS "Active users delete products" ON public.products;
CREATE POLICY "Active users delete products"
    ON public.products FOR DELETE TO authenticated
    USING (public.has_module_perm('products', 'delete'));

-- product_duplicate_reviews
DROP POLICY IF EXISTS "Active users read duplicate reviews" ON public.product_duplicate_reviews;
CREATE POLICY "Active users read duplicate reviews"
    ON public.product_duplicate_reviews FOR SELECT TO authenticated
    USING (public.has_module_perm('products', 'view'));
DROP POLICY IF EXISTS "Active users update duplicate reviews" ON public.product_duplicate_reviews;
CREATE POLICY "Active users update duplicate reviews"
    ON public.product_duplicate_reviews FOR UPDATE TO authenticated
    USING (public.has_module_perm('products', 'edit')) WITH CHECK (public.has_module_perm('products', 'edit'));

-- customers
DROP POLICY IF EXISTS "Active users read customers" ON public.customers;
CREATE POLICY "Active users read customers"
    ON public.customers FOR SELECT TO authenticated
    USING (
        public.has_module_perm('customers', 'view')
        OR public.has_module_perm('billing', 'view')
        OR public.has_module_perm('invoices', 'view')
        OR public.has_module_perm('salesperson-invoices', 'view')
        OR public.has_module_perm('customer-returns', 'view')
        OR public.has_module_perm('reports', 'view')
    );
DROP POLICY IF EXISTS "Active users insert customers" ON public.customers;
CREATE POLICY "Active users insert customers"
    ON public.customers FOR INSERT TO authenticated
    WITH CHECK (public.has_module_perm('customers', 'create'));
DROP POLICY IF EXISTS "Active users update customers" ON public.customers;
CREATE POLICY "Active users update customers"
    ON public.customers FOR UPDATE TO authenticated
    USING (public.has_module_perm('customers', 'edit')) WITH CHECK (public.has_module_perm('customers', 'edit'));
DROP POLICY IF EXISTS "Active users delete customers" ON public.customers;
CREATE POLICY "Active users delete customers"
    ON public.customers FOR DELETE TO authenticated
    USING (public.has_module_perm('customers', 'delete'));

-- salespeople
DROP POLICY IF EXISTS "Active users read salespeople" ON public.salespeople;
CREATE POLICY "Active users read salespeople"
    ON public.salespeople FOR SELECT TO authenticated
    USING (
        public.has_module_perm('salespeople', 'view')
        OR public.has_module_perm('customers', 'view')
        OR public.has_module_perm('billing', 'view')
        OR public.has_module_perm('salesperson-dispatch', 'view')
        OR public.has_module_perm('salesperson-invoices', 'view')
        OR public.has_module_perm('salesperson-returns', 'view')
        OR public.has_module_perm('reports', 'view')
    );
DROP POLICY IF EXISTS "Active users insert salespeople" ON public.salespeople;
CREATE POLICY "Active users insert salespeople"
    ON public.salespeople FOR INSERT TO authenticated
    WITH CHECK (public.has_module_perm('salespeople', 'create'));
DROP POLICY IF EXISTS "Active users update salespeople" ON public.salespeople;
CREATE POLICY "Active users update salespeople"
    ON public.salespeople FOR UPDATE TO authenticated
    USING (public.has_module_perm('salespeople', 'edit')) WITH CHECK (public.has_module_perm('salespeople', 'edit'));
DROP POLICY IF EXISTS "Active users delete salespeople" ON public.salespeople;
CREATE POLICY "Active users delete salespeople"
    ON public.salespeople FOR DELETE TO authenticated
    USING (public.has_module_perm('salespeople', 'delete'));

-- Audit & Transactional Tables (SELECT enforced per module; writes go strictly through permission-checked RPCs)
DROP POLICY IF EXISTS "Active users read opening stocks" ON public.opening_stocks;
CREATE POLICY "Active users read opening stocks"
    ON public.opening_stocks FOR SELECT TO authenticated
    USING (public.has_module_perm('stock', 'view') OR public.has_module_perm('reports', 'view'));

DROP POLICY IF EXISTS "Active users read stock adjustments" ON public.stock_adjustments;
CREATE POLICY "Active users read stock adjustments"
    ON public.stock_adjustments FOR SELECT TO authenticated
    USING (public.has_module_perm('stock', 'view') OR public.has_module_perm('reports', 'view'));

DROP POLICY IF EXISTS "Active users read stock movements" ON public.stock_movements;
CREATE POLICY "Active users read stock movements"
    ON public.stock_movements FOR SELECT TO authenticated
    USING (public.has_module_perm('stock', 'view') OR public.has_module_perm('dashboard', 'view') OR public.has_module_perm('reports', 'view'));

DROP POLICY IF EXISTS "Active users read factory dispatches" ON public.factory_dispatches;
CREATE POLICY "Active users read factory dispatches"
    ON public.factory_dispatches FOR SELECT TO authenticated
    USING (public.has_module_perm('factory-dispatch', 'view') OR public.has_module_perm('dashboard', 'view') OR public.has_module_perm('reports', 'view'));

DROP POLICY IF EXISTS "Active users read factory dispatch items" ON public.factory_dispatch_items;
CREATE POLICY "Active users read factory dispatch items"
    ON public.factory_dispatch_items FOR SELECT TO authenticated
    USING (public.has_module_perm('factory-dispatch', 'view') OR public.has_module_perm('reports', 'view'));

DROP POLICY IF EXISTS "Active users read customer invoices" ON public.customer_invoices;
CREATE POLICY "Active users read customer invoices"
    ON public.customer_invoices FOR SELECT TO authenticated
    USING (
        public.has_module_perm('invoices', 'view')
        OR public.has_module_perm('billing', 'view')
        OR public.has_module_perm('customers', 'view')
        OR public.has_module_perm('salespeople', 'view')
        OR public.has_module_perm('salesperson-invoices', 'view')
        OR public.has_module_perm('customer-returns', 'view')
        OR public.has_module_perm('dashboard', 'view')
        OR public.has_module_perm('reports', 'view')
    );

DROP POLICY IF EXISTS "Active users read invoice items" ON public.invoice_items;
CREATE POLICY "Active users read invoice items"
    ON public.invoice_items FOR SELECT TO authenticated
    USING (
        public.has_module_perm('invoices', 'view')
        OR public.has_module_perm('billing', 'view')
        OR public.has_module_perm('salespeople', 'view')
        OR public.has_module_perm('salesperson-invoices', 'view')
        OR public.has_module_perm('customer-returns', 'view')
        OR public.has_module_perm('reports', 'view')
    );

DROP POLICY IF EXISTS "Active users read invoice cancellations" ON public.invoice_cancellations;
CREATE POLICY "Active users read invoice cancellations"
    ON public.invoice_cancellations FOR SELECT TO authenticated
    USING (public.has_module_perm('invoices', 'view') OR public.has_module_perm('reports', 'view'));

DROP POLICY IF EXISTS "Active users read stock reversals" ON public.stock_reversals;
CREATE POLICY "Active users read stock reversals"
    ON public.stock_reversals FOR SELECT TO authenticated
    USING (public.has_module_perm('invoices', 'view') OR public.has_module_perm('stock', 'view') OR public.has_module_perm('reports', 'view'));

DROP POLICY IF EXISTS "Active users read salesperson dispatches" ON public.salesperson_dispatches;
CREATE POLICY "Active users read salesperson dispatches"
    ON public.salesperson_dispatches FOR SELECT TO authenticated
    USING (
        public.has_module_perm('salesperson-dispatch', 'view')
        OR public.has_module_perm('salesperson-invoices', 'view')
        OR public.has_module_perm('salespeople', 'view')
        OR public.has_module_perm('salesperson-returns', 'view')
        OR public.has_module_perm('dashboard', 'view')
        OR public.has_module_perm('reports', 'view')
    );

DROP POLICY IF EXISTS "Active users read salesperson product stock" ON public.salesperson_product_stock;
CREATE POLICY "Active users read salesperson product stock"
    ON public.salesperson_product_stock FOR SELECT TO authenticated
    USING (
        public.has_module_perm('billing', 'view')
        OR public.has_module_perm('salesperson-dispatch', 'view')
        OR public.has_module_perm('salespeople', 'view')
        OR public.has_module_perm('reports', 'view')
    );

DROP POLICY IF EXISTS "Active users read dispatch items" ON public.dispatch_items;
CREATE POLICY "Active users read dispatch items"
    ON public.dispatch_items FOR SELECT TO authenticated
    USING (
        public.has_module_perm('salesperson-dispatch', 'view')
        OR public.has_module_perm('salesperson-invoices', 'view')
        OR public.has_module_perm('salespeople', 'view')
        OR public.has_module_perm('salesperson-returns', 'view')
        OR public.has_module_perm('reports', 'view')
    );

-- returns management tables
DROP POLICY IF EXISTS "Active users read returns" ON public.returns;
CREATE POLICY "Active users read returns"
    ON public.returns FOR SELECT TO authenticated
    USING (
        (return_type = 'SALESPERSON' AND public.has_module_perm('salesperson-returns', 'view'))
        OR (return_type = 'CUSTOMER' AND public.has_module_perm('customer-returns', 'view'))
        OR public.has_module_perm('dashboard', 'view')
        OR public.has_module_perm('reports', 'view')
        OR public.has_module_perm('salespeople', 'view')
        OR public.has_module_perm('customers', 'view')
    );

DROP POLICY IF EXISTS "Active users read return items" ON public.return_items;
CREATE POLICY "Active users read return items"
    ON public.return_items FOR SELECT TO authenticated
    USING (
        public.has_module_perm('salesperson-returns', 'view')
        OR public.has_module_perm('customer-returns', 'view')
        OR public.has_module_perm('reports', 'view')
    );

DROP POLICY IF EXISTS "Active users read return approvals" ON public.return_approvals;
CREATE POLICY "Active users read return approvals"
    ON public.return_approvals FOR SELECT TO authenticated
    USING (
        public.has_module_perm('salesperson-returns', 'view')
        OR public.has_module_perm('customer-returns', 'view')
        OR public.has_module_perm('reports', 'view')
    );

DROP POLICY IF EXISTS "Active users read customer return settlements" ON public.customer_return_settlements;
CREATE POLICY "Active users read customer return settlements"
    ON public.customer_return_settlements FOR SELECT TO authenticated
    USING (public.has_module_perm('customer-returns', 'view') OR public.has_module_perm('reports', 'view'));

REVOKE USAGE ON SCHEMA public FROM anon;
GRANT USAGE ON SCHEMA public TO anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- ----------------------------------------------------------------------------
-- 10. ATOMIC STOCK & BILLING RPC FUNCTIONS (FOR UPDATE ROW LOCKING)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.next_tx_code(p_table REGCLASS, p_column TEXT, p_prefix TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_today TEXT := TO_CHAR(NOW() AT TIME ZONE 'Asia/Colombo', 'YYYYMMDD');
    v_max_num INTEGER := 0;
    v_sql TEXT;
BEGIN
    -- Serialize concurrent generators for the same prefix within the current transaction;
    -- if the transaction rolls back on validation/stock error, no ID number is wasted.
    PERFORM pg_advisory_xact_lock(hashtext('tx_code:' || p_prefix));

    v_sql := format(
        'SELECT COALESCE(MAX((REGEXP_MATCH(%I, %L))[1]::INTEGER), 0) FROM %s',
        p_column,
        '^' || p_prefix || '-\d{8}-(\d+)$',
        p_table
    );
    EXECUTE v_sql INTO v_max_num;

    RETURN p_prefix || '-' || v_today || '-' || LPAD((v_max_num + 1)::TEXT, 4, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_next_code(p_kind TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_next INTEGER;
BEGIN
    IF NOT public.is_active_user() THEN
        RAISE EXCEPTION 'Unauthorized: active user account required.';
    END IF;

    -- Compute next code from existing saved rows without consuming sequence numbers when modals are cancelled
    IF p_kind = 'PRODUCT' THEN
        SELECT COALESCE(MAX((REGEXP_MATCH(product_code, '^ABI-(\d+)$'))[1]::INTEGER), 0) + 1
        INTO v_next
        FROM public.products;
        RETURN 'ABI-' || LPAD(v_next::TEXT, 3, '0');
    ELSIF p_kind = 'CUSTOMER' THEN
        SELECT COALESCE(MAX((REGEXP_MATCH(customer_code, '^CUS-(\d+)$'))[1]::INTEGER), 0) + 1
        INTO v_next
        FROM public.customers;
        RETURN 'CUS-' || LPAD(v_next::TEXT, 3, '0');
    ELSIF p_kind = 'SALESPERSON' THEN
        SELECT COALESCE(MAX((REGEXP_MATCH(salesperson_code, '^SP-(\d+)$'))[1]::INTEGER), 0) + 1
        INTO v_next
        FROM public.salespeople;
        RETURN 'SP-' || LPAD(v_next::TEXT, 3, '0');
    ELSE
        RAISE EXCEPTION 'Unknown code type: %', p_kind;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_set_opening_stock(
    p_product_id UUID,
    p_quantity INTEGER,
    p_minimum_stock INTEGER DEFAULT NULL,
    p_allow_overwrite BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_product public.products%ROWTYPE;
    v_diff INTEGER;
    v_min INTEGER;
BEGIN
    IF NOT (public.has_module_perm('stock', 'create') OR public.has_module_perm('stock', 'edit')) THEN
        RAISE EXCEPTION 'Permission denied: Stock Inventory Create/Edit permission required.';
    END IF;
    IF p_quantity IS NULL OR p_quantity < 0 THEN
        RAISE EXCEPTION 'Opening stock quantity must be zero or greater.';
    END IF;

    SELECT * INTO v_product FROM public.products WHERE id = p_product_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product not found.'; END IF;

    IF v_product.opening_stock_entered AND NOT p_allow_overwrite THEN
        RAISE EXCEPTION 'Opening stock already entered for "%" (%). Use Stock Adjustment or Admin override.', v_product.name, v_product.product_code;
    END IF;
    IF p_allow_overwrite AND NOT public.is_admin_user() THEN
        RAISE EXCEPTION 'Only an administrator can overwrite previously entered opening stock.';
    END IF;

    v_diff := p_quantity - v_product.current_stock;
    v_min := COALESCE(p_minimum_stock, v_product.minimum_stock);

    UPDATE public.products
    SET opening_stock = p_quantity,
        current_stock = p_quantity,
        opening_stock_entered = TRUE,
        minimum_stock = v_min
    WHERE id = p_product_id;

    INSERT INTO public.opening_stocks (product_id, opening_quantity, minimum_stock, entry_source, entered_by)
    VALUES (p_product_id, p_quantity, v_min, 'MANUAL', auth.uid())
    ON CONFLICT (product_id) DO UPDATE
    SET opening_quantity = EXCLUDED.opening_quantity,
        minimum_stock = EXCLUDED.minimum_stock,
        entry_source = 'MANUAL',
        entered_by = auth.uid();

    INSERT INTO public.stock_adjustments (
        product_id, adjustment_type, quantity_change, stock_before, stock_after, reason, created_by
    ) VALUES (
        p_product_id, 'OPENING_STOCK', v_diff, v_product.current_stock, p_quantity,
        CASE WHEN p_allow_overwrite THEN 'Opening stock overwrite' ELSE 'Initial opening stock entry' END, auth.uid()
    );

    INSERT INTO public.stock_movements (
        product_id, movement_type, quantity_change, stock_before, stock_after,
        reference_type, reference_id, reference_no, notes, created_by
    ) VALUES (
        p_product_id, 'OPENING_STOCK', v_diff, v_product.current_stock, p_quantity,
        'OPENING_STOCK', p_product_id, v_product.product_code, 'Opening stock recorded', auth.uid()
    );

    RETURN jsonb_build_object('product_id', p_product_id, 'current_stock', p_quantity);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_bulk_opening_stock(p_items JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_item JSONB;
    v_product public.products%ROWTYPE;
    v_qty INTEGER;
    v_min_stock INTEGER;
    v_updated INTEGER := 0;
BEGIN
    IF NOT public.has_module_perm('stock', 'create') THEN
        RAISE EXCEPTION 'Permission denied: Stock Inventory Create permission required for bulk import.';
    END IF;
    IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'No items supplied for opening stock import.';
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        v_qty := (v_item ->> 'opening_stock')::INTEGER;
        v_min_stock := NULLIF(v_item ->> 'minimum_stock', '')::INTEGER;

        IF v_qty IS NULL OR v_qty < 0 THEN
            RAISE EXCEPTION 'Invalid opening stock quantity for product %.', COALESCE(v_item ->> 'product_code', v_item ->> 'product_id');
        END IF;

        IF NULLIF(v_item ->> 'product_id', '') IS NOT NULL THEN
            SELECT * INTO v_product FROM public.products WHERE id = (v_item ->> 'product_id')::UUID FOR UPDATE;
        ELSE
            SELECT * INTO v_product FROM public.products WHERE product_code = (v_item ->> 'product_code') FOR UPDATE;
        END IF;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Product not found for import row: %', COALESCE(v_item ->> 'product_code', v_item ->> 'product_name');
        END IF;
        IF v_product.opening_stock_entered THEN
            RAISE EXCEPTION 'Duplicate opening stock blocked for "%" (%).', v_product.name, v_product.product_code;
        END IF;

        UPDATE public.products
        SET opening_stock = v_qty,
            current_stock = v_qty,
            opening_stock_entered = TRUE,
            minimum_stock = COALESCE(v_min_stock, minimum_stock)
        WHERE id = v_product.id;

        INSERT INTO public.opening_stocks (product_id, opening_quantity, minimum_stock, entry_source, entered_by)
        VALUES (v_product.id, v_qty, COALESCE(v_min_stock, v_product.minimum_stock), 'EXCEL_IMPORT', auth.uid())
        ON CONFLICT (product_id) DO NOTHING;

        INSERT INTO public.stock_adjustments (
            product_id, adjustment_type, quantity_change, stock_before, stock_after, reason, created_by
        ) VALUES (
            v_product.id, 'OPENING_STOCK', v_qty - v_product.current_stock, v_product.current_stock, v_qty, 'Excel opening stock import', auth.uid()
        );

        INSERT INTO public.stock_movements (
            product_id, movement_type, quantity_change, stock_before, stock_after,
            reference_type, reference_id, reference_no, notes, created_by
        ) VALUES (
            v_product.id, 'OPENING_STOCK', v_qty - v_product.current_stock, v_product.current_stock, v_qty,
            'EXCEL_IMPORT', v_product.id, v_product.product_code, 'Excel opening stock import', auth.uid()
        );

        v_updated := v_updated + 1;
    END LOOP;

    RETURN jsonb_build_object('imported_count', v_updated);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_adjust_stock(
    p_product_id UUID,
    p_adjustment_type TEXT,
    p_quantity_change INTEGER,
    p_reason TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_product public.products%ROWTYPE;
    v_new_stock INTEGER;
BEGIN
    IF NOT public.has_module_perm('stock', 'edit') THEN
        RAISE EXCEPTION 'Permission denied: Stock Inventory Edit permission required.';
    END IF;
    IF p_adjustment_type NOT IN ('INCREASE', 'DECREASE', 'CORRECTION') THEN
        RAISE EXCEPTION 'Invalid adjustment type.';
    END IF;
    IF p_quantity_change IS NULL OR p_quantity_change = 0 THEN
        RAISE EXCEPTION 'Quantity change cannot be zero.';
    END IF;

    SELECT * INTO v_product FROM public.products WHERE id = p_product_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product not found.'; END IF;

    v_new_stock := v_product.current_stock + p_quantity_change;
    IF v_new_stock < 0 THEN
        RAISE EXCEPTION 'Insufficient stock for "%". Available: %, Requested adjustment: %.', v_product.name, v_product.current_stock, p_quantity_change;
    END IF;

    UPDATE public.products SET current_stock = v_new_stock WHERE id = p_product_id;

    INSERT INTO public.stock_adjustments (
        product_id, adjustment_type, quantity_change, stock_before, stock_after, reason, created_by
    ) VALUES (
        p_product_id, p_adjustment_type, p_quantity_change, v_product.current_stock, v_new_stock,
        COALESCE(NULLIF(TRIM(p_reason), ''), 'Manual stock adjustment'), auth.uid()
    );

    INSERT INTO public.stock_movements (
        product_id, movement_type, quantity_change, stock_before, stock_after,
        reference_type, reference_id, reference_no, notes, created_by
    ) VALUES (
        p_product_id, 'STOCK_ADJUSTMENT', p_quantity_change, v_product.current_stock, v_new_stock,
        'STOCK_ADJUSTMENT', p_product_id, v_product.product_code,
        COALESCE(NULLIF(TRIM(p_reason), ''), 'Manual stock adjustment'), auth.uid()
    );

    RETURN jsonb_build_object('product_id', p_product_id, 'stock_after', v_new_stock);
END;
$$;

-- Factory Dispatch = STOCK IN (Goods leaving factory and entering Warehouse Stock)
DROP FUNCTION IF EXISTS public.rpc_create_factory_dispatch(JSONB, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.rpc_create_factory_dispatch(
    p_items JSONB,
    p_destination TEXT DEFAULT '',
    p_vehicle_no TEXT DEFAULT '',
    p_notes TEXT DEFAULT '',
    p_idempotency_key UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_existing_fd public.factory_dispatches%ROWTYPE;
    v_dispatch_id UUID;
    v_dispatch_no TEXT;
    v_total_qty INTEGER := 0;
    v_item RECORD;
    v_product public.products%ROWTYPE;
    v_cat_name TEXT;
    v_new_stock INTEGER;
BEGIN
    IF NOT public.has_module_perm('factory-dispatch', 'create') THEN
        RAISE EXCEPTION 'Permission denied: Factory Dispatch Create permission required.';
    END IF;
    IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Add at least one product to the factory dispatch.';
    END IF;

    IF p_idempotency_key IS NOT NULL THEN
        SELECT * INTO v_existing_fd FROM public.factory_dispatches WHERE idempotency_key = p_idempotency_key;
        IF FOUND THEN
            RETURN jsonb_build_object(
                'dispatch_id', v_existing_fd.id,
                'dispatch_no', v_existing_fd.dispatch_no,
                'total_quantity', v_existing_fd.total_quantity,
                'deduplicated', TRUE
            );
        END IF;
    END IF;

    v_dispatch_no := public.next_tx_code('public.factory_dispatches', 'dispatch_no', 'FD');

    INSERT INTO public.factory_dispatches (
        dispatch_no, idempotency_key, dispatch_date, destination, vehicle_no, notes, total_quantity, created_by
    ) VALUES (
        v_dispatch_no, p_idempotency_key, NOW(), COALESCE(TRIM(p_destination), ''), COALESCE(TRIM(p_vehicle_no), ''), COALESCE(TRIM(p_notes), ''), 1, auth.uid()
    )
    RETURNING id INTO v_dispatch_id;

    FOR v_item IN
        SELECT (elem ->> 'product_id')::UUID AS product_id,
               SUM((elem ->> 'quantity')::INTEGER) AS quantity,
               MIN(COALESCE(NULLIF(elem ->> 'line_no', '')::INTEGER, ord::INTEGER))::INTEGER AS line_no
        FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
        GROUP BY (elem ->> 'product_id')::UUID
        ORDER BY MIN(COALESCE(NULLIF(elem ->> 'line_no', '')::INTEGER, ord::INTEGER)), (elem ->> 'product_id')::UUID
    LOOP
        IF v_item.quantity IS NULL OR v_item.quantity <= 0 THEN
            RAISE EXCEPTION 'Dispatch quantity must be greater than zero.';
        END IF;

        SELECT * INTO v_product FROM public.products WHERE id = v_item.product_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Product not found.'; END IF;
        IF NOT v_product.is_active THEN
            RAISE EXCEPTION 'Product "%" (%) is inactive.', v_product.name, v_product.product_code;
        END IF;

        SELECT name INTO v_cat_name FROM public.categories WHERE id = v_product.category_id;
        -- STOCK IN: Increase warehouse stock by factory dispatch quantity
        v_new_stock := v_product.current_stock + v_item.quantity;

        UPDATE public.products SET current_stock = v_new_stock WHERE id = v_product.id;

        INSERT INTO public.factory_dispatch_items (
            dispatch_id, product_id, product_code_snapshot, product_name_snapshot,
            category_name_snapshot, quantity, stock_before, stock_after, line_no
        ) VALUES (
            v_dispatch_id, v_product.id, v_product.product_code, v_product.name,
            COALESCE(v_cat_name, ''), v_item.quantity, v_product.current_stock, v_new_stock, v_item.line_no
        );

        INSERT INTO public.stock_movements (
            product_id, movement_type, quantity_change, stock_before, stock_after,
            reference_type, reference_id, reference_no, notes, created_by
        ) VALUES (
            v_product.id, 'FACTORY_DISPATCH', v_item.quantity, v_product.current_stock, v_new_stock,
            'FACTORY_DISPATCH', v_dispatch_id, v_dispatch_no,
            'Factory Dispatch IN: ' || COALESCE(NULLIF(TRIM(p_destination), ''), 'Warehouse'), auth.uid()
        );

        v_total_qty := v_total_qty + v_item.quantity;
    END LOOP;

    UPDATE public.factory_dispatches SET total_quantity = v_total_qty WHERE id = v_dispatch_id;

    RETURN jsonb_build_object('dispatch_id', v_dispatch_id, 'dispatch_no', v_dispatch_no, 'total_quantity', v_total_qty);
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_create_factory_dispatch(JSONB, TEXT, TEXT, TEXT, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_delete_factory_dispatch(p_dispatch_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_item RECORD;
    v_prod public.products%ROWTYPE;
BEGIN
    IF NOT public.has_module_perm('factory-dispatch', 'delete') THEN
        RAISE EXCEPTION 'Permission denied: Factory Dispatch Delete permission required.';
    END IF;

    -- Reversing a Factory Dispatch (STOCK IN) subtracts those units back out,
    -- while ensuring warehouse stock never becomes negative.
    FOR v_item IN
        SELECT product_id, quantity FROM public.factory_dispatch_items
        WHERE dispatch_id = p_dispatch_id AND product_id IS NOT NULL
        ORDER BY product_id
    LOOP
        SELECT * INTO v_prod FROM public.products WHERE id = v_item.product_id FOR UPDATE;
        IF FOUND THEN
            IF v_prod.current_stock < v_item.quantity THEN
                RAISE EXCEPTION 'Cannot delete Factory Dispatch: current warehouse stock for "%" (%) is %, which is less than the received dispatch quantity (%).',
                    v_prod.name, v_prod.product_code, v_prod.current_stock, v_item.quantity;
            END IF;
            UPDATE public.products SET current_stock = current_stock - v_item.quantity WHERE id = v_prod.id;
        END IF;
    END LOOP;

    DELETE FROM public.stock_movements WHERE reference_type = 'FACTORY_DISPATCH' AND reference_id = p_dispatch_id;
    DELETE FROM public.factory_dispatches WHERE id = p_dispatch_id;
END;
$$;

DROP FUNCTION IF EXISTS public.rpc_create_customer_invoice(UUID, JSONB, TEXT, UUID);
CREATE OR REPLACE FUNCTION public.rpc_create_customer_invoice(
    p_customer_id UUID,
    p_items JSONB,
    p_notes TEXT DEFAULT '',
    p_idempotency_key UUID DEFAULT NULL,
    p_first_discount_pct NUMERIC DEFAULT NULL,
    p_additional_discount_pct NUMERIC DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_existing_inv public.customer_invoices%ROWTYPE;
    v_existing_sd RECORD;
    v_customer public.customers%ROWTYPE;
    v_assigned_sp public.salespeople%ROWTYPE;
    v_has_assigned_sp BOOLEAN := FALSE;
    v_invoice_id UUID;
    v_invoice_no TEXT;
    v_linked_dispatch_id UUID;
    v_linked_dispatch_no TEXT;
    v_first_disc_pct NUMERIC(5,2) := 25.00;
    v_add_disc_pct NUMERIC(5,2) := 0.00;
    v_original_total NUMERIC(14,2) := 0;
    v_after_first NUMERIC(14,2) := 0;
    v_first_disc_amt NUMERIC(14,2) := 0;
    v_add_disc_amt NUMERIC(14,2) := 0;
    v_final_payable NUMERIC(14,2) := 0;
    v_item RECORD;
    v_product public.products%ROWTYPE;
    v_cat_name TEXT;
    v_line_total NUMERIC(14,2);
    v_sp_line_total NUMERIC(14,2);
    v_sp_total_amount NUMERIC(14,2) := 0;
    v_new_stock INTEGER;
    v_item_qty INTEGER;
    v_item_boxes INTEGER;
    v_item_loose INTEGER;
    v_sp_held INTEGER := 0;
    v_use_sp INTEGER := 0;
    v_use_wh INTEGER := 0;
    v_wh_boxes INTEGER := 0;
    v_wh_loose INTEGER := 0;
    v_sp_tot_boxes INTEGER := 0;
    v_sp_tot_loose INTEGER := 0;
    v_sp_tot_qty INTEGER := 0;
    v_tot_from_sp INTEGER := 0;
    v_tot_from_wh INTEGER := 0;
    v_tot_boxes INTEGER := 0;
    v_tot_loose INTEGER := 0;
    v_tot_qty INTEGER := 0;
    v_sp_notes TEXT;
BEGIN
    IF NOT public.has_module_perm('billing', 'create') THEN RAISE EXCEPTION 'Permission denied: Customer Billing Create permission required.'; END IF;
    IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN RAISE EXCEPTION 'Add at least one product to the invoice.'; END IF;

    IF p_idempotency_key IS NOT NULL THEN
        SELECT * INTO v_existing_inv FROM public.customer_invoices WHERE idempotency_key = p_idempotency_key;
        IF FOUND THEN
            SELECT id, dispatch_no INTO v_existing_sd FROM public.salesperson_dispatches WHERE source_invoice_id = v_existing_inv.id LIMIT 1;
            RETURN jsonb_build_object(
                'invoice_id', v_existing_inv.id,
                'invoice_no', v_existing_inv.invoice_no,
                'final_payable_amount', v_existing_inv.final_payable_amount,
                'salesperson_id', v_existing_inv.salesperson_id,
                'salesperson_code', v_existing_inv.salesperson_code_snapshot,
                'salesperson_name', v_existing_inv.salesperson_name_snapshot,
                'linked_dispatch_id', v_existing_sd.id,
                'linked_dispatch_no', v_existing_sd.dispatch_no,
                'deduplicated', TRUE
            );
        END IF;
    END IF;

    SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Customer not found.'; END IF;
    IF NOT v_customer.is_active THEN RAISE EXCEPTION 'Customer "%" is inactive.', v_customer.name; END IF;

    IF v_customer.assigned_salesperson_id IS NOT NULL THEN
        SELECT * INTO v_assigned_sp FROM public.salespeople WHERE id = v_customer.assigned_salesperson_id;
        IF FOUND THEN
            v_has_assigned_sp := TRUE;
        END IF;
    END IF;

    SELECT COALESCE(default_first_discount_pct, 25.00) INTO v_first_disc_pct FROM public.company_settings WHERE id = 1;
    IF p_first_discount_pct IS NOT NULL THEN
        IF p_first_discount_pct < 0 OR p_first_discount_pct > 100 THEN RAISE EXCEPTION 'First discount percentage must be between 0 and 100.'; END IF;
        v_first_disc_pct := ROUND(p_first_discount_pct, 2);
    END IF;

    v_add_disc_pct := COALESCE(v_customer.additional_discount_pct, 0.00);
    IF p_additional_discount_pct IS NOT NULL THEN
        IF p_additional_discount_pct < 0 OR p_additional_discount_pct > 100 THEN RAISE EXCEPTION 'Additional discount percentage must be between 0 and 100.'; END IF;
        v_add_disc_pct := ROUND(p_additional_discount_pct, 2);
    END IF;

    v_invoice_no := public.next_tx_code('public.customer_invoices', 'invoice_no', 'INV');

    INSERT INTO public.customer_invoices (
        invoice_no, idempotency_key, customer_id, customer_code_snapshot, customer_name_snapshot,
        customer_contact_snapshot, customer_telephone_snapshot, customer_address_snapshot,
        salesperson_id, salesperson_code_snapshot, salesperson_name_snapshot,
        invoice_date, invoice_time, original_retail_total, first_discount_pct, first_discount_amount,
        amount_after_first_discount, additional_discount_pct, additional_discount_amount,
        final_payable_amount, status, notes, created_by
    ) VALUES (
        v_invoice_no, p_idempotency_key, v_customer.id, v_customer.customer_code, v_customer.name,
        COALESCE(v_customer.contact_person, ''), COALESCE(v_customer.telephone, ''), COALESCE(v_customer.address, ''),
        CASE WHEN v_has_assigned_sp THEN v_assigned_sp.id ELSE NULL END,
        CASE WHEN v_has_assigned_sp THEN v_assigned_sp.salesperson_code ELSE '' END,
        CASE WHEN v_has_assigned_sp THEN v_assigned_sp.name ELSE '' END,
        NOW(), (NOW() AT TIME ZONE 'Asia/Colombo')::TIME, 0, v_first_disc_pct, 0, 0, v_add_disc_pct, 0, 0,
        'FINALIZED', COALESCE(TRIM(p_notes), ''), auth.uid()
    ) RETURNING id INTO v_invoice_id;

    -- Always create ONE linked Salesperson Dispatch Invoice when the customer has an assigned salesperson
    -- (copying all products, boxes, loose pieces, and total pieces, while warehouse stock deducts ONLY ONCE below).
    IF v_has_assigned_sp THEN
        v_linked_dispatch_no := public.next_tx_code('public.salesperson_dispatches', 'dispatch_no', 'SD');
        v_sp_notes := CASE
            WHEN COALESCE(TRIM(p_notes), '') <> '' THEN 'Auto from Invoice ' || v_invoice_no || ' (' || v_customer.name || ') | ' || TRIM(p_notes)
            ELSE 'Auto from Invoice ' || v_invoice_no || ' (' || v_customer.name || ')'
        END;

        INSERT INTO public.salesperson_dispatches (
            dispatch_no, idempotency_key, salesperson_id, salesperson_code_snapshot,
            salesperson_name_snapshot, salesperson_contact_snapshot,
            customer_id, customer_code_snapshot, customer_name_snapshot,
            dispatch_date, dispatch_time, total_quantity, total_full_boxes, total_loose_pieces,
            total_dispatch_amount, dispatch_source, source_invoice_id, source_invoice_no, status,
            notes, created_by
        ) VALUES (
            v_linked_dispatch_no, NULL, v_assigned_sp.id, v_assigned_sp.salesperson_code,
            v_assigned_sp.name, COALESCE(v_assigned_sp.contact_number, ''),
            v_customer.id, v_customer.customer_code, v_customer.name,
            NOW(), (NOW() AT TIME ZONE 'Asia/Colombo')::TIME, 1, 0, 0,
            0, 'CUSTOMER_INVOICE', v_invoice_id, v_invoice_no, 'ACTIVE',
            v_sp_notes, auth.uid()
        ) RETURNING id INTO v_linked_dispatch_id;
    END IF;

    FOR v_item IN
        SELECT (elem ->> 'product_id')::UUID AS product_id,
               SUM(COALESCE((elem ->> 'quantity')::INTEGER, 0))::INTEGER AS req_quantity,
               SUM(COALESCE((elem ->> 'full_boxes')::INTEGER, 0))::INTEGER AS req_boxes,
               SUM(COALESCE((elem ->> 'loose_pieces')::INTEGER, 0))::INTEGER AS req_loose,
               BOOL_OR(elem ? 'full_boxes' OR elem ? 'loose_pieces') AS has_box_fields,
               MIN(COALESCE(NULLIF(elem ->> 'line_no', '')::INTEGER, ord::INTEGER))::INTEGER AS line_no
        FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
        GROUP BY (elem ->> 'product_id')::UUID
        ORDER BY MIN(COALESCE(NULLIF(elem ->> 'line_no', '')::INTEGER, ord::INTEGER)), (elem ->> 'product_id')::UUID
    LOOP
        SELECT * INTO v_product FROM public.products WHERE id = v_item.product_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Product not found.'; END IF;
        IF NOT v_product.is_active THEN RAISE EXCEPTION 'Product "%" (%) is inactive.', v_product.name, v_product.product_code; END IF;
        IF v_product.needs_price_entry OR v_product.retail_price IS NULL THEN RAISE EXCEPTION 'Product "%" (%) has a missing retail price (-).', v_product.name, v_product.product_code; END IF;

        IF v_item.req_boxes < 0 OR v_item.req_loose < 0 THEN
            RAISE EXCEPTION 'Box and loose piece quantities cannot be negative.';
        END IF;
        IF v_item.req_boxes > 0 AND (v_product.units_per_box IS NULL OR v_product.units_per_box <= 0) THEN
            RAISE EXCEPTION 'Product "%" (%) has no Units per Box configured. Enter Units per Box before using boxes.', v_product.name, v_product.product_code;
        END IF;

        IF v_item.req_quantity > 0 THEN
            v_item_qty := v_item.req_quantity;
            IF v_item.has_box_fields AND v_product.units_per_box IS NOT NULL AND v_product.units_per_box > 0 THEN
                IF (v_item.req_boxes * v_product.units_per_box + v_item.req_loose) <> v_item_qty THEN
                    RAISE EXCEPTION 'Inconsistent box/loose quantities for "%" (%).', v_product.name, v_product.product_code;
                END IF;
            END IF;
        ELSE
            v_item_qty := v_item.req_boxes * COALESCE(v_product.units_per_box, 0) + v_item.req_loose;
        END IF;

        IF v_item_qty IS NULL OR v_item_qty <= 0 THEN RAISE EXCEPTION 'Invoice item quantity must be greater than zero.'; END IF;

        -- Stock Control: if Customer is assigned to a Salesperson who already holds stock
        -- from a prior Salesperson Dispatch, consume their Salesperson Stock first so
        -- Warehouse Stock is never deducted twice. Only any remaining shortfall draws
        -- from Warehouse Stock (and generates a linked company->salesperson dispatch).
        v_sp_held := 0;
        IF v_has_assigned_sp THEN
            SELECT COALESCE(available_quantity, 0) INTO v_sp_held
            FROM public.salesperson_product_stock
            WHERE salesperson_id = v_assigned_sp.id AND product_id = v_product.id
            FOR UPDATE;
            v_sp_held := COALESCE(v_sp_held, 0);
        END IF;

        v_use_sp := LEAST(v_sp_held, v_item_qty);
        v_use_wh := v_item_qty - v_use_sp;

        IF v_use_wh > 0 AND v_product.current_stock < v_use_wh THEN
            RAISE EXCEPTION 'Insufficient stock for "%" (%). Salesperson Held: %, Warehouse Available: %, Requested: %.',
                v_product.name, v_product.product_code, v_sp_held, v_product.current_stock, v_item_qty;
        END IF;

        IF v_product.units_per_box IS NOT NULL AND v_product.units_per_box > 0 THEN
            v_item_boxes := v_item_qty / v_product.units_per_box;
            v_item_loose := MOD(v_item_qty, v_product.units_per_box);
            v_wh_boxes := v_use_wh / v_product.units_per_box;
            v_wh_loose := MOD(v_use_wh, v_product.units_per_box);
        ELSE
            v_item_boxes := 0;
            v_item_loose := v_item_qty;
            v_wh_boxes := 0;
            v_wh_loose := v_use_wh;
        END IF;

        SELECT name INTO v_cat_name FROM public.categories WHERE id = v_product.category_id;
        v_line_total := ROUND(v_product.retail_price * v_item_qty, 2);

        IF v_use_sp > 0 THEN
            UPDATE public.salesperson_product_stock
            SET available_quantity = available_quantity - v_use_sp
            WHERE salesperson_id = v_assigned_sp.id AND product_id = v_product.id;

            INSERT INTO public.stock_movements (
                product_id, movement_type, quantity_change, stock_before, stock_after,
                reference_type, reference_id, reference_no, notes, created_by
            ) VALUES (
                v_product.id, 'SALESPERSON_INVOICE', 0, v_product.current_stock, v_product.current_stock,
                'SALESPERSON_INVOICE', v_invoice_id, v_invoice_no,
                'Sold ' || v_use_sp || ' pcs from ' || v_assigned_sp.name || ' held stock (' || v_customer.name || ')',
                auth.uid()
            );
        END IF;

        v_new_stock := v_product.current_stock - v_use_wh;
        IF v_use_wh > 0 THEN
            UPDATE public.products SET current_stock = v_new_stock WHERE id = v_product.id;

            INSERT INTO public.stock_movements (
                product_id, movement_type, quantity_change, stock_before, stock_after,
                reference_type, reference_id, reference_no, notes, created_by
            ) VALUES (
                v_product.id, 'CUSTOMER_INVOICE', -v_use_wh, v_product.current_stock, v_new_stock,
                'CUSTOMER_INVOICE', v_invoice_id, v_invoice_no,
                'Invoice for ' || v_customer.name || CASE WHEN v_has_assigned_sp THEN ' (' || v_assigned_sp.name || ')' ELSE '' END,
                auth.uid()
            );
        END IF;

        IF v_linked_dispatch_id IS NOT NULL THEN
            -- Copy full product, boxes, loose pieces, and total pieces to the linked Salesperson Dispatch Invoice
            -- WITHOUT deducting warehouse stock a second time. Dispatch cost applies to warehouse-issued portion (v_use_wh).
            v_sp_line_total := ROUND(COALESCE(v_product.salesperson_cost, 0) * v_use_wh, 2);
            INSERT INTO public.dispatch_items (
                dispatch_id, product_id, product_code_snapshot, product_name_snapshot, category_name_snapshot,
                quantity, units_per_box_snapshot, full_boxes, loose_pieces,
                retail_price_snapshot, dispatch_cost_snapshot, line_total,
                stock_before, stock_after, line_no
            ) VALUES (
                v_linked_dispatch_id, v_product.id, v_product.product_code, v_product.name, COALESCE(v_cat_name, ''),
                v_item_qty, v_product.units_per_box, v_item_boxes, v_item_loose,
                v_product.retail_price, v_product.salesperson_cost, v_sp_line_total,
                v_product.current_stock, v_new_stock, v_item.line_no
            );
            v_sp_total_amount := v_sp_total_amount + v_sp_line_total;
            v_sp_tot_boxes := v_sp_tot_boxes + v_item_boxes;
            v_sp_tot_loose := v_sp_tot_loose + v_item_loose;
            v_sp_tot_qty := v_sp_tot_qty + v_item_qty;
        END IF;

        INSERT INTO public.invoice_items (
            invoice_id, product_id, product_code_snapshot, product_name_snapshot, category_name_snapshot,
            quantity, units_per_box_snapshot, full_boxes, loose_pieces,
            from_salesperson_stock, from_warehouse_stock,
            retail_price, line_total, line_no
        ) VALUES (
            v_invoice_id, v_product.id, v_product.product_code, v_product.name, COALESCE(v_cat_name, ''),
            v_item_qty, v_product.units_per_box, v_item_boxes, v_item_loose,
            v_use_sp, v_use_wh,
            v_product.retail_price, v_line_total, v_item.line_no
        );

        v_original_total := v_original_total + v_line_total;
        v_tot_boxes := v_tot_boxes + v_item_boxes;
        v_tot_loose := v_tot_loose + v_item_loose;
        v_tot_qty := v_tot_qty + v_item_qty;
        v_tot_from_sp := v_tot_from_sp + v_use_sp;
        v_tot_from_wh := v_tot_from_wh + v_use_wh;
    END LOOP;

    -- Sequential Discount Formula:
    --   1) Amount After First Discount = Original Total * (1 - First Discount / 100)
    --   2) Final Payable = Amount After First Discount * (1 - Additional Discount / 100)
    v_after_first := ROUND(v_original_total * (1.0 - (v_first_disc_pct / 100.0)), 2);
    v_first_disc_amt := ROUND(v_original_total - v_after_first, 2);
    v_add_disc_amt := ROUND(v_after_first * (v_add_disc_pct / 100.0), 2);
    v_final_payable := ROUND(v_after_first - v_add_disc_amt, 2);

    UPDATE public.customer_invoices
    SET original_retail_total = v_original_total,
        first_discount_amount = v_first_disc_amt,
        amount_after_first_discount = v_after_first,
        additional_discount_amount = v_add_disc_amt,
        final_payable_amount = v_final_payable,
        total_full_boxes = v_tot_boxes,
        total_loose_pieces = v_tot_loose,
        total_quantity = v_tot_qty
    WHERE id = v_invoice_id;

    IF v_linked_dispatch_id IS NOT NULL THEN
        UPDATE public.salesperson_dispatches
        SET total_quantity = v_sp_tot_qty,
            total_full_boxes = v_sp_tot_boxes,
            total_loose_pieces = v_sp_tot_loose,
            total_dispatch_amount = v_sp_total_amount
        WHERE id = v_linked_dispatch_id;
    END IF;

    RETURN jsonb_build_object(
        'invoice_id', v_invoice_id,
        'invoice_no', v_invoice_no,
        'final_payable_amount', v_final_payable,
        'total_full_boxes', v_tot_boxes,
        'total_loose_pieces', v_tot_loose,
        'total_quantity', v_tot_qty,
        'salesperson_id', CASE WHEN v_has_assigned_sp THEN v_assigned_sp.id ELSE NULL END,
        'salesperson_code', CASE WHEN v_has_assigned_sp THEN v_assigned_sp.salesperson_code ELSE '' END,
        'salesperson_name', CASE WHEN v_has_assigned_sp THEN v_assigned_sp.name ELSE '' END,
        'total_from_salesperson_stock', v_tot_from_sp,
        'total_from_warehouse_stock', v_tot_from_wh,
        'linked_dispatch_id', v_linked_dispatch_id,
        'linked_dispatch_no', v_linked_dispatch_no,
        'linked_dispatch_amount', v_sp_total_amount,
        'linked_salesperson_name', CASE WHEN v_has_assigned_sp THEN v_assigned_sp.name ELSE '' END
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_create_customer_invoice(UUID, JSONB, TEXT, UUID, NUMERIC, NUMERIC) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_cancel_customer_invoice(
    p_invoice_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_invoice public.customer_invoices%ROWTYPE;
    v_cancel_id UUID;
    v_item RECORD;
    v_product public.products%ROWTYPE;
    v_new_stock INTEGER;
    v_restore_sp INTEGER := 0;
    v_restore_wh INTEGER := 0;
    v_clean_reason TEXT;
BEGIN
    IF NOT public.can_cancel_invoice() THEN
        RAISE EXCEPTION 'Unauthorized: you do not have permission to cancel finalized invoices.';
    END IF;

    v_clean_reason := TRIM(COALESCE(p_reason, ''));
    IF v_clean_reason = '' THEN
        RAISE EXCEPTION 'A cancellation reason is required.';
    END IF;

    SELECT * INTO v_invoice FROM public.customer_invoices WHERE id = p_invoice_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found.'; END IF;
    IF v_invoice.status = 'CANCELLED' THEN
        RAISE EXCEPTION 'Invoice % is already cancelled. Stock cannot be reversed twice.', v_invoice.invoice_no;
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.returns
        WHERE customer_invoice_id = p_invoice_id
          AND status NOT IN ('REJECTED', 'CANCELLED')
    ) THEN
        RAISE EXCEPTION 'Cannot cancel invoice %: active customer return(s) exist against this invoice. Cancel those returns first.', v_invoice.invoice_no;
    END IF;

    INSERT INTO public.invoice_cancellations (
        invoice_id, invoice_no, cancellation_reason, cancelled_by
    ) VALUES (
        v_invoice.id, v_invoice.invoice_no, v_clean_reason, auth.uid()
    )
    RETURNING id INTO v_cancel_id;

    FOR v_item IN
        SELECT product_id, product_code_snapshot, product_name_snapshot, quantity,
               from_salesperson_stock, from_warehouse_stock
        FROM public.invoice_items
        WHERE invoice_id = p_invoice_id AND product_id IS NOT NULL
        ORDER BY product_id
    LOOP
        v_restore_sp := COALESCE(v_item.from_salesperson_stock, 0);
        v_restore_wh := CASE
            WHEN COALESCE(v_item.from_salesperson_stock, 0) = 0 AND COALESCE(v_item.from_warehouse_stock, 0) = 0
                THEN v_item.quantity
            ELSE COALESCE(v_item.from_warehouse_stock, 0)
        END;

        IF v_restore_sp > 0 AND v_invoice.salesperson_id IS NOT NULL THEN
            INSERT INTO public.salesperson_product_stock (salesperson_id, product_id, available_quantity)
            VALUES (v_invoice.salesperson_id, v_item.product_id, v_restore_sp)
            ON CONFLICT (salesperson_id, product_id) DO UPDATE
                SET available_quantity = public.salesperson_product_stock.available_quantity + EXCLUDED.available_quantity;
        END IF;

        SELECT * INTO v_product FROM public.products WHERE id = v_item.product_id FOR UPDATE;
        IF FOUND THEN
            v_new_stock := v_product.current_stock + v_restore_wh;
            IF v_restore_wh > 0 THEN
                UPDATE public.products SET current_stock = v_new_stock WHERE id = v_product.id;

                INSERT INTO public.stock_reversals (
                    cancellation_id, invoice_id, product_id, product_code_snapshot,
                    product_name_snapshot, quantity_restored, stock_before, stock_after, reversed_by
                ) VALUES (
                    v_cancel_id, v_invoice.id, v_product.id, v_item.product_code_snapshot,
                    v_item.product_name_snapshot, v_restore_wh, v_product.current_stock, v_new_stock, auth.uid()
                );
            END IF;

            INSERT INTO public.stock_movements (
                product_id, movement_type, quantity_change, stock_before, stock_after,
                reference_type, reference_id, reference_no, notes, created_by
            ) VALUES (
                v_product.id, 'INVOICE_REVERSAL', v_restore_wh, v_product.current_stock, v_new_stock,
                'INVOICE_CANCELLATION', v_invoice.id, v_invoice.invoice_no,
                'Invoice cancelled: ' || v_clean_reason || CASE WHEN v_restore_sp > 0 THEN ' (Restored ' || v_restore_sp || ' pcs to salesperson stock)' ELSE '' END,
                auth.uid()
            );
        END IF;
    END LOOP;

    UPDATE public.customer_invoices
    SET status = 'CANCELLED',
        cancelled_at = NOW(),
        cancelled_by = auth.uid(),
        cancellation_reason = v_clean_reason
    WHERE id = p_invoice_id;

    UPDATE public.salesperson_dispatches
    SET status = 'CANCELLED',
        notes = CASE
            WHEN COALESCE(notes, '') = '' THEN 'Cancelled with Invoice ' || v_invoice.invoice_no || ': ' || v_clean_reason
            ELSE notes || ' | CANCELLED: ' || v_clean_reason
        END
    WHERE source_invoice_id = p_invoice_id AND status = 'ACTIVE';

    RETURN jsonb_build_object('invoice_id', v_invoice.id, 'invoice_no', v_invoice.invoice_no, 'status', 'CANCELLED');
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_delete_customer_invoice(p_invoice_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_invoice public.customer_invoices%ROWTYPE;
    v_item RECORD;
    v_prod public.products%ROWTYPE;
BEGIN
    IF NOT public.has_module_perm('invoices', 'delete') THEN
        RAISE EXCEPTION 'Unauthorized: Invoice History Delete permission required.';
    END IF;

    SELECT * INTO v_invoice FROM public.customer_invoices WHERE id = p_invoice_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found.'; END IF;
    IF EXISTS (SELECT 1 FROM public.returns WHERE customer_invoice_id = p_invoice_id) THEN
        RAISE EXCEPTION 'Cannot delete invoice % because return record(s) are linked to it.', v_invoice.invoice_no;
    END IF;

    IF v_invoice.status = 'FINALIZED' THEN
        FOR v_item IN
            SELECT product_id, quantity, from_salesperson_stock, from_warehouse_stock
            FROM public.invoice_items
            WHERE invoice_id = p_invoice_id AND product_id IS NOT NULL
            ORDER BY product_id
        LOOP
            IF COALESCE(v_item.from_salesperson_stock, 0) > 0 AND v_invoice.salesperson_id IS NOT NULL THEN
                INSERT INTO public.salesperson_product_stock (salesperson_id, product_id, available_quantity)
                VALUES (v_invoice.salesperson_id, v_item.product_id, v_item.from_salesperson_stock)
                ON CONFLICT (salesperson_id, product_id) DO UPDATE
                    SET available_quantity = public.salesperson_product_stock.available_quantity + EXCLUDED.available_quantity;
            END IF;

            SELECT * INTO v_prod FROM public.products WHERE id = v_item.product_id FOR UPDATE;
            IF FOUND THEN
                UPDATE public.products
                SET current_stock = current_stock + CASE
                    WHEN COALESCE(v_item.from_salesperson_stock, 0) = 0 AND COALESCE(v_item.from_warehouse_stock, 0) = 0
                        THEN v_item.quantity
                    ELSE COALESCE(v_item.from_warehouse_stock, 0)
                END
                WHERE id = v_prod.id;
            END IF;
        END LOOP;
    END IF;

    DELETE FROM public.stock_movements
    WHERE reference_id = p_invoice_id AND reference_type IN ('CUSTOMER_INVOICE', 'SALESPERSON_INVOICE', 'INVOICE_CANCELLATION');

    DELETE FROM public.salesperson_dispatches WHERE source_invoice_id = p_invoice_id;
    DELETE FROM public.customer_invoices WHERE id = p_invoice_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_update_customer_invoice(
    p_invoice_id UUID,
    p_customer_id UUID,
    p_items JSONB,
    p_notes TEXT DEFAULT '',
    p_first_discount_pct NUMERIC DEFAULT NULL,
    p_additional_discount_pct NUMERIC DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_old_inv public.customer_invoices%ROWTYPE;
    v_old_item RECORD;
    v_prod public.products%ROWTYPE;
    v_linked_disp public.salesperson_dispatches%ROWTYPE;
    v_linked_dispatch_id UUID := NULL;
    v_linked_dispatch_no TEXT := NULL;
    v_customer public.customers%ROWTYPE;
    v_assigned_sp public.salespeople%ROWTYPE;
    v_has_assigned_sp BOOLEAN := FALSE;
    v_first_disc_pct NUMERIC(5,2) := 25.00;
    v_add_disc_pct NUMERIC(5,2) := 0.00;
    v_original_total NUMERIC(14,2) := 0;
    v_after_first NUMERIC(14,2) := 0;
    v_first_disc_amt NUMERIC(14,2) := 0;
    v_add_disc_amt NUMERIC(14,2) := 0;
    v_final_payable NUMERIC(14,2) := 0;
    v_item RECORD;
    v_product public.products%ROWTYPE;
    v_cat_name TEXT;
    v_line_total NUMERIC(14,2);
    v_sp_line_total NUMERIC(14,2);
    v_sp_total_amount NUMERIC(14,2) := 0;
    v_new_stock INTEGER;
    v_item_qty INTEGER;
    v_item_boxes INTEGER;
    v_item_loose INTEGER;
    v_sp_held INTEGER := 0;
    v_use_sp INTEGER := 0;
    v_use_wh INTEGER := 0;
    v_sp_tot_boxes INTEGER := 0;
    v_sp_tot_loose INTEGER := 0;
    v_sp_tot_qty INTEGER := 0;
    v_tot_from_sp INTEGER := 0;
    v_tot_from_wh INTEGER := 0;
    v_tot_boxes INTEGER := 0;
    v_tot_loose INTEGER := 0;
    v_tot_qty INTEGER := 0;
    v_sp_notes TEXT;
BEGIN
    IF NOT (public.has_module_perm('billing', 'edit') OR public.has_module_perm('invoices', 'edit')) THEN
        RAISE EXCEPTION 'Permission denied: Customer Billing / Invoice Edit permission required.';
    END IF;
    IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Add at least one product to the invoice.';
    END IF;

    SELECT * INTO v_old_inv FROM public.customer_invoices WHERE id = p_invoice_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Customer invoice not found.';
    END IF;
    IF v_old_inv.status <> 'FINALIZED' THEN
        RAISE EXCEPTION 'Only FINALIZED invoices can be edited (Invoice % is %).', v_old_inv.invoice_no, v_old_inv.status;
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.returns
        WHERE customer_invoice_id = p_invoice_id AND status <> 'CANCELLED'
    ) THEN
        RAISE EXCEPTION 'Cannot edit Invoice % because active return record(s) are linked to it.', v_old_inv.invoice_no;
    END IF;

    -- Lock any linked salesperson dispatch row first
    SELECT * INTO v_linked_disp FROM public.salesperson_dispatches WHERE source_invoice_id = p_invoice_id FOR UPDATE;
    IF FOUND THEN
        v_linked_dispatch_id := v_linked_disp.id;
        v_linked_dispatch_no := v_linked_disp.dispatch_no;
    END IF;

    -- Restore exact previous stock deductions from the original invoice lines
    FOR v_old_item IN
        SELECT product_id, quantity, from_salesperson_stock, from_warehouse_stock
        FROM public.invoice_items
        WHERE invoice_id = p_invoice_id AND product_id IS NOT NULL
        ORDER BY product_id
    LOOP
        IF COALESCE(v_old_item.from_salesperson_stock, 0) > 0 AND v_old_inv.salesperson_id IS NOT NULL THEN
            INSERT INTO public.salesperson_product_stock (salesperson_id, product_id, available_quantity)
            VALUES (v_old_inv.salesperson_id, v_old_item.product_id, v_old_item.from_salesperson_stock)
            ON CONFLICT (salesperson_id, product_id) DO UPDATE
                SET available_quantity = public.salesperson_product_stock.available_quantity + EXCLUDED.available_quantity;
        END IF;

        SELECT * INTO v_prod FROM public.products WHERE id = v_old_item.product_id FOR UPDATE;
        IF FOUND THEN
            UPDATE public.products
            SET current_stock = current_stock + CASE
                WHEN COALESCE(v_old_item.from_salesperson_stock, 0) = 0 AND COALESCE(v_old_item.from_warehouse_stock, 0) = 0
                    THEN v_old_item.quantity
                ELSE COALESCE(v_old_item.from_warehouse_stock, 0)
            END
            WHERE id = v_prod.id;
        END IF;
    END LOOP;

    DELETE FROM public.stock_movements
    WHERE reference_id = p_invoice_id AND reference_type IN ('CUSTOMER_INVOICE', 'SALESPERSON_INVOICE');
    DELETE FROM public.invoice_items WHERE invoice_id = p_invoice_id;
    IF v_linked_dispatch_id IS NOT NULL THEN
        DELETE FROM public.dispatch_items WHERE dispatch_id = v_linked_dispatch_id;
    END IF;

    -- Validate updated customer & discount percentages
    SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Customer not found.'; END IF;
    IF NOT v_customer.is_active THEN RAISE EXCEPTION 'Customer "%" is inactive.', v_customer.name; END IF;

    IF v_customer.assigned_salesperson_id IS NOT NULL THEN
        SELECT * INTO v_assigned_sp FROM public.salespeople WHERE id = v_customer.assigned_salesperson_id;
        IF FOUND THEN
            v_has_assigned_sp := TRUE;
        END IF;
    END IF;

    SELECT COALESCE(default_first_discount_pct, 25.00) INTO v_first_disc_pct FROM public.company_settings WHERE id = 1;
    IF p_first_discount_pct IS NOT NULL THEN
        IF p_first_discount_pct < 0 OR p_first_discount_pct > 100 THEN RAISE EXCEPTION 'First discount percentage must be between 0 and 100.'; END IF;
        v_first_disc_pct := ROUND(p_first_discount_pct, 2);
    END IF;

    v_add_disc_pct := COALESCE(v_customer.additional_discount_pct, 0.00);
    IF p_additional_discount_pct IS NOT NULL THEN
        IF p_additional_discount_pct < 0 OR p_additional_discount_pct > 100 THEN RAISE EXCEPTION 'Additional discount percentage must be between 0 and 100.'; END IF;
        v_add_disc_pct := ROUND(p_additional_discount_pct, 2);
    END IF;

    v_sp_notes := CASE
        WHEN COALESCE(TRIM(p_notes), '') <> '' THEN 'Auto from Invoice ' || v_old_inv.invoice_no || ' (' || v_customer.name || ') | ' || TRIM(p_notes)
        ELSE 'Auto from Invoice ' || v_old_inv.invoice_no || ' (' || v_customer.name || ')'
    END;

    IF v_has_assigned_sp THEN
        IF v_linked_dispatch_id IS NOT NULL THEN
            UPDATE public.salesperson_dispatches
            SET salesperson_id = v_assigned_sp.id,
                salesperson_code_snapshot = v_assigned_sp.salesperson_code,
                salesperson_name_snapshot = v_assigned_sp.name,
                salesperson_contact_snapshot = COALESCE(v_assigned_sp.contact_number, ''),
                customer_id = v_customer.id,
                customer_code_snapshot = v_customer.customer_code,
                customer_name_snapshot = v_customer.name,
                notes = v_sp_notes
            WHERE id = v_linked_dispatch_id;
        ELSE
            v_linked_dispatch_no := public.next_tx_code('public.salesperson_dispatches', 'dispatch_no', 'SD');
            INSERT INTO public.salesperson_dispatches (
                dispatch_no, idempotency_key, salesperson_id, salesperson_code_snapshot,
                salesperson_name_snapshot, salesperson_contact_snapshot,
                customer_id, customer_code_snapshot, customer_name_snapshot,
                dispatch_date, dispatch_time, total_quantity, total_full_boxes, total_loose_pieces,
                total_dispatch_amount, dispatch_source, source_invoice_id, source_invoice_no, status,
                notes, created_by
            ) VALUES (
                v_linked_dispatch_no, NULL, v_assigned_sp.id, v_assigned_sp.salesperson_code,
                v_assigned_sp.name, COALESCE(v_assigned_sp.contact_number, ''),
                v_customer.id, v_customer.customer_code, v_customer.name,
                v_old_inv.invoice_date, v_old_inv.invoice_time, 1, 0, 0,
                0, 'CUSTOMER_INVOICE', p_invoice_id, v_old_inv.invoice_no, 'ACTIVE',
                v_sp_notes, auth.uid()
            ) RETURNING id INTO v_linked_dispatch_id;
        END IF;
    ELSIF v_linked_dispatch_id IS NOT NULL THEN
        DELETE FROM public.salesperson_dispatches WHERE id = v_linked_dispatch_id;
        v_linked_dispatch_id := NULL;
        v_linked_dispatch_no := NULL;
    END IF;

    -- Re-process updated invoice lines in line_no order
    FOR v_item IN
        SELECT (elem ->> 'product_id')::UUID AS product_id,
               SUM(COALESCE((elem ->> 'quantity')::INTEGER, 0))::INTEGER AS req_quantity,
               SUM(COALESCE((elem ->> 'full_boxes')::INTEGER, 0))::INTEGER AS req_boxes,
               SUM(COALESCE((elem ->> 'loose_pieces')::INTEGER, 0))::INTEGER AS req_loose,
               BOOL_OR(elem ? 'full_boxes' OR elem ? 'loose_pieces') AS has_box_fields,
               MIN(COALESCE(NULLIF(elem ->> 'line_no', '')::INTEGER, ord::INTEGER))::INTEGER AS line_no
        FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
        GROUP BY (elem ->> 'product_id')::UUID
        ORDER BY MIN(COALESCE(NULLIF(elem ->> 'line_no', '')::INTEGER, ord::INTEGER)), (elem ->> 'product_id')::UUID
    LOOP
        SELECT * INTO v_product FROM public.products WHERE id = v_item.product_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Product not found.'; END IF;
        IF NOT v_product.is_active THEN RAISE EXCEPTION 'Product "%" (%) is inactive.', v_product.name, v_product.product_code; END IF;
        IF v_product.needs_price_entry OR v_product.retail_price IS NULL THEN RAISE EXCEPTION 'Product "%" (%) has a missing retail price (-).', v_product.name, v_product.product_code; END IF;

        IF v_item.req_boxes < 0 OR v_item.req_loose < 0 THEN
            RAISE EXCEPTION 'Box and loose piece quantities cannot be negative.';
        END IF;
        IF v_item.req_boxes > 0 AND (v_product.units_per_box IS NULL OR v_product.units_per_box <= 0) THEN
            RAISE EXCEPTION 'Product "%" (%) has no Units per Box configured. Enter Units per Box before using boxes.', v_product.name, v_product.product_code;
        END IF;

        IF v_item.req_quantity > 0 THEN
            v_item_qty := v_item.req_quantity;
            IF v_item.has_box_fields AND v_product.units_per_box IS NOT NULL AND v_product.units_per_box > 0 THEN
                IF (v_item.req_boxes * v_product.units_per_box + v_item.req_loose) <> v_item_qty THEN
                    RAISE EXCEPTION 'Inconsistent box/loose quantities for "%" (%).', v_product.name, v_product.product_code;
                END IF;
            END IF;
        ELSE
            v_item_qty := v_item.req_boxes * COALESCE(v_product.units_per_box, 0) + v_item.req_loose;
        END IF;

        IF v_item_qty IS NULL OR v_item_qty <= 0 THEN RAISE EXCEPTION 'Invoice item quantity must be greater than zero.'; END IF;

        v_sp_held := 0;
        IF v_has_assigned_sp THEN
            SELECT COALESCE(available_quantity, 0) INTO v_sp_held
            FROM public.salesperson_product_stock
            WHERE salesperson_id = v_assigned_sp.id AND product_id = v_product.id
            FOR UPDATE;
            v_sp_held := COALESCE(v_sp_held, 0);
        END IF;

        v_use_sp := LEAST(v_sp_held, v_item_qty);
        v_use_wh := v_item_qty - v_use_sp;

        IF v_use_wh > 0 AND v_product.current_stock < v_use_wh THEN
            RAISE EXCEPTION 'Insufficient stock for "%" (%). Salesperson Held: %, Warehouse Available: %, Requested: %.',
                v_product.name, v_product.product_code, v_sp_held, v_product.current_stock, v_item_qty;
        END IF;

        IF v_product.units_per_box IS NOT NULL AND v_product.units_per_box > 0 THEN
            v_item_boxes := v_item_qty / v_product.units_per_box;
            v_item_loose := MOD(v_item_qty, v_product.units_per_box);
        ELSE
            v_item_boxes := 0;
            v_item_loose := v_item_qty;
        END IF;

        SELECT name INTO v_cat_name FROM public.categories WHERE id = v_product.category_id;
        v_line_total := ROUND(v_product.retail_price * v_item_qty, 2);

        IF v_use_sp > 0 THEN
            UPDATE public.salesperson_product_stock
            SET available_quantity = available_quantity - v_use_sp
            WHERE salesperson_id = v_assigned_sp.id AND product_id = v_product.id;

            INSERT INTO public.stock_movements (
                product_id, movement_type, quantity_change, stock_before, stock_after,
                reference_type, reference_id, reference_no, notes, created_by
            ) VALUES (
                v_product.id, 'SALESPERSON_INVOICE', 0, v_product.current_stock, v_product.current_stock,
                'SALESPERSON_INVOICE', p_invoice_id, v_old_inv.invoice_no,
                'Edited Invoice: Sold ' || v_use_sp || ' pcs from ' || v_assigned_sp.name || ' held stock (' || v_customer.name || ')',
                auth.uid()
            );
        END IF;

        v_new_stock := v_product.current_stock - v_use_wh;
        IF v_use_wh > 0 THEN
            UPDATE public.products SET current_stock = v_new_stock WHERE id = v_product.id;

            INSERT INTO public.stock_movements (
                product_id, movement_type, quantity_change, stock_before, stock_after,
                reference_type, reference_id, reference_no, notes, created_by
            ) VALUES (
                v_product.id, 'CUSTOMER_INVOICE', -v_use_wh, v_product.current_stock, v_new_stock,
                'CUSTOMER_INVOICE', p_invoice_id, v_old_inv.invoice_no,
                'Edited Invoice for ' || v_customer.name || CASE WHEN v_has_assigned_sp THEN ' (' || v_assigned_sp.name || ')' ELSE '' END,
                auth.uid()
            );
        END IF;

        IF v_linked_dispatch_id IS NOT NULL THEN
            v_sp_line_total := ROUND(COALESCE(v_product.salesperson_cost, 0) * v_use_wh, 2);
            INSERT INTO public.dispatch_items (
                dispatch_id, product_id, product_code_snapshot, product_name_snapshot, category_name_snapshot,
                quantity, units_per_box_snapshot, full_boxes, loose_pieces,
                retail_price_snapshot, dispatch_cost_snapshot, line_total,
                stock_before, stock_after, line_no
            ) VALUES (
                v_linked_dispatch_id, v_product.id, v_product.product_code, v_product.name, COALESCE(v_cat_name, ''),
                v_item_qty, v_product.units_per_box, v_item_boxes, v_item_loose,
                v_product.retail_price, v_product.salesperson_cost, v_sp_line_total,
                v_product.current_stock, v_new_stock, v_item.line_no
            );
            v_sp_total_amount := v_sp_total_amount + v_sp_line_total;
            v_sp_tot_boxes := v_sp_tot_boxes + v_item_boxes;
            v_sp_tot_loose := v_sp_tot_loose + v_item_loose;
            v_sp_tot_qty := v_sp_tot_qty + v_item_qty;
        END IF;

        INSERT INTO public.invoice_items (
            invoice_id, product_id, product_code_snapshot, product_name_snapshot, category_name_snapshot,
            quantity, units_per_box_snapshot, full_boxes, loose_pieces,
            from_salesperson_stock, from_warehouse_stock,
            retail_price, line_total, line_no
        ) VALUES (
            p_invoice_id, v_product.id, v_product.product_code, v_product.name, COALESCE(v_cat_name, ''),
            v_item_qty, v_product.units_per_box, v_item_boxes, v_item_loose,
            v_use_sp, v_use_wh,
            v_product.retail_price, v_line_total, v_item.line_no
        );

        v_original_total := v_original_total + v_line_total;
        v_tot_boxes := v_tot_boxes + v_item_boxes;
        v_tot_loose := v_tot_loose + v_item_loose;
        v_tot_qty := v_tot_qty + v_item_qty;
        v_tot_from_sp := v_tot_from_sp + v_use_sp;
        v_tot_from_wh := v_tot_from_wh + v_use_wh;
    END LOOP;

    v_after_first := ROUND(v_original_total * (1.0 - (v_first_disc_pct / 100.0)), 2);
    v_first_disc_amt := ROUND(v_original_total - v_after_first, 2);
    v_add_disc_amt := ROUND(v_after_first * (v_add_disc_pct / 100.0), 2);
    v_final_payable := ROUND(v_after_first - v_add_disc_amt, 2);

    UPDATE public.customer_invoices
    SET customer_id = v_customer.id,
        customer_code_snapshot = v_customer.customer_code,
        customer_name_snapshot = v_customer.name,
        customer_contact_snapshot = COALESCE(v_customer.contact_person, ''),
        customer_telephone_snapshot = COALESCE(v_customer.telephone, ''),
        customer_address_snapshot = COALESCE(v_customer.address, ''),
        salesperson_id = CASE WHEN v_has_assigned_sp THEN v_assigned_sp.id ELSE NULL END,
        salesperson_code_snapshot = CASE WHEN v_has_assigned_sp THEN v_assigned_sp.salesperson_code ELSE '' END,
        salesperson_name_snapshot = CASE WHEN v_has_assigned_sp THEN v_assigned_sp.name ELSE '' END,
        first_discount_pct = v_first_disc_pct,
        first_discount_amount = v_first_disc_amt,
        amount_after_first_discount = v_after_first,
        additional_discount_pct = v_add_disc_pct,
        additional_discount_amount = v_add_disc_amt,
        original_retail_total = v_original_total,
        final_payable_amount = v_final_payable,
        total_full_boxes = v_tot_boxes,
        total_loose_pieces = v_tot_loose,
        total_quantity = v_tot_qty,
        notes = COALESCE(TRIM(p_notes), '')
    WHERE id = p_invoice_id;

    IF v_linked_dispatch_id IS NOT NULL THEN
        UPDATE public.salesperson_dispatches
        SET total_quantity = v_sp_tot_qty,
            total_full_boxes = v_sp_tot_boxes,
            total_loose_pieces = v_sp_tot_loose,
            total_dispatch_amount = v_sp_total_amount
        WHERE id = v_linked_dispatch_id;
    END IF;

    RETURN jsonb_build_object(
        'invoice_id', p_invoice_id,
        'invoice_no', v_old_inv.invoice_no,
        'final_payable_amount', v_final_payable,
        'total_full_boxes', v_tot_boxes,
        'total_loose_pieces', v_tot_loose,
        'total_quantity', v_tot_qty,
        'salesperson_id', CASE WHEN v_has_assigned_sp THEN v_assigned_sp.id ELSE NULL END,
        'salesperson_code', CASE WHEN v_has_assigned_sp THEN v_assigned_sp.salesperson_code ELSE '' END,
        'salesperson_name', CASE WHEN v_has_assigned_sp THEN v_assigned_sp.name ELSE '' END,
        'total_from_salesperson_stock', v_tot_from_sp,
        'total_from_warehouse_stock', v_tot_from_wh,
        'linked_dispatch_id', v_linked_dispatch_id,
        'linked_dispatch_no', v_linked_dispatch_no,
        'linked_dispatch_amount', v_sp_total_amount
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_update_customer_invoice(UUID, UUID, JSONB, TEXT, NUMERIC, NUMERIC) TO authenticated;

-- Salesperson Dispatch = STOCK OUT (Goods leaving Warehouse to Salesperson, NO pricing)
DROP FUNCTION IF EXISTS public.rpc_create_salesperson_dispatch(UUID, JSONB, TEXT);
CREATE OR REPLACE FUNCTION public.rpc_create_salesperson_dispatch(
    p_salesperson_id UUID,
    p_items JSONB,
    p_notes TEXT DEFAULT '',
    p_idempotency_key UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_existing_sd public.salesperson_dispatches%ROWTYPE;
    v_sp public.salespeople%ROWTYPE;
    v_dispatch_id UUID;
    v_dispatch_no TEXT;
    v_total_qty INTEGER := 0;
    v_total_boxes INTEGER := 0;
    v_total_loose INTEGER := 0;
    v_total_amount NUMERIC(14,2) := 0;
    v_line_total NUMERIC(14,2) := 0;
    v_item RECORD;
    v_product public.products%ROWTYPE;
    v_cat_name TEXT;
    v_new_stock INTEGER;
    v_item_qty INTEGER;
    v_item_boxes INTEGER;
    v_item_loose INTEGER;
BEGIN
    IF NOT public.has_module_perm('salesperson-dispatch', 'create') THEN
        RAISE EXCEPTION 'Permission denied: Salesperson Dispatch Create permission required.';
    END IF;
    IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Add at least one product to the salesperson dispatch.';
    END IF;

    IF p_idempotency_key IS NOT NULL THEN
        SELECT * INTO v_existing_sd FROM public.salesperson_dispatches WHERE idempotency_key = p_idempotency_key;
        IF FOUND THEN
            RETURN jsonb_build_object(
                'dispatch_id', v_existing_sd.id,
                'dispatch_no', v_existing_sd.dispatch_no,
                'total_quantity', v_existing_sd.total_quantity,
                'total_full_boxes', v_existing_sd.total_full_boxes,
                'total_loose_pieces', v_existing_sd.total_loose_pieces,
                'total_dispatch_amount', v_existing_sd.total_dispatch_amount,
                'deduplicated', TRUE
            );
        END IF;
    END IF;

    SELECT * INTO v_sp FROM public.salespeople WHERE id = p_salesperson_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Salesperson not found.'; END IF;
    IF v_sp.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Salesperson "%" is inactive.', v_sp.name;
    END IF;

    v_dispatch_no := public.next_tx_code('public.salesperson_dispatches', 'dispatch_no', 'SD');

    INSERT INTO public.salesperson_dispatches (
        dispatch_no, idempotency_key, salesperson_id, salesperson_code_snapshot,
        salesperson_name_snapshot, salesperson_contact_snapshot,
        dispatch_date, dispatch_time, total_quantity, total_full_boxes, total_loose_pieces, total_dispatch_amount, notes, created_by
    ) VALUES (
        v_dispatch_no, p_idempotency_key, v_sp.id, v_sp.salesperson_code,
        v_sp.name, COALESCE(v_sp.contact_number, ''),
        NOW(), (NOW() AT TIME ZONE 'Asia/Colombo')::TIME, 1, 0, 0, 0, COALESCE(TRIM(p_notes), ''), auth.uid()
    )
    RETURNING id INTO v_dispatch_id;

    FOR v_item IN
        SELECT (elem ->> 'product_id')::UUID AS product_id,
               SUM(COALESCE((elem ->> 'quantity')::INTEGER, 0))::INTEGER AS req_quantity,
               SUM(COALESCE((elem ->> 'full_boxes')::INTEGER, 0))::INTEGER AS req_boxes,
               SUM(COALESCE((elem ->> 'loose_pieces')::INTEGER, 0))::INTEGER AS req_loose,
               BOOL_OR(elem ? 'full_boxes' OR elem ? 'loose_pieces') AS has_box_fields,
               MIN(COALESCE(NULLIF(elem ->> 'line_no', '')::INTEGER, ord::INTEGER))::INTEGER AS line_no
        FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
        GROUP BY (elem ->> 'product_id')::UUID
        ORDER BY MIN(COALESCE(NULLIF(elem ->> 'line_no', '')::INTEGER, ord::INTEGER)), (elem ->> 'product_id')::UUID
    LOOP
        SELECT * INTO v_product FROM public.products WHERE id = v_item.product_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Product not found.'; END IF;
        IF NOT v_product.is_active THEN
            RAISE EXCEPTION 'Product "%" (%) is inactive.', v_product.name, v_product.product_code;
        END IF;

        IF v_item.req_boxes < 0 OR v_item.req_loose < 0 THEN
            RAISE EXCEPTION 'Box and loose piece quantities cannot be negative.';
        END IF;
        IF v_item.req_boxes > 0 AND (v_product.units_per_box IS NULL OR v_product.units_per_box <= 0) THEN
            RAISE EXCEPTION 'Product "%" (%) has no Units per Box configured. Enter Units per Box before using boxes.', v_product.name, v_product.product_code;
        END IF;

        IF v_item.req_quantity > 0 THEN
            v_item_qty := v_item.req_quantity;
            IF v_item.has_box_fields AND v_product.units_per_box IS NOT NULL AND v_product.units_per_box > 0 THEN
                IF (v_item.req_boxes * v_product.units_per_box + v_item.req_loose) <> v_item_qty THEN
                    RAISE EXCEPTION 'Inconsistent box/loose quantities for "%" (%).', v_product.name, v_product.product_code;
                END IF;
            END IF;
        ELSE
            v_item_qty := v_item.req_boxes * COALESCE(v_product.units_per_box, 0) + v_item.req_loose;
        END IF;

        IF v_item_qty IS NULL OR v_item_qty <= 0 THEN
            RAISE EXCEPTION 'Dispatch quantity must be greater than zero.';
        END IF;
        IF v_product.current_stock < v_item_qty THEN
            RAISE EXCEPTION 'Insufficient stock for "%" (%). Available: %, Requested: %.',
                v_product.name, v_product.product_code, v_product.current_stock, v_item_qty;
        END IF;

        IF v_product.units_per_box IS NOT NULL AND v_product.units_per_box > 0 THEN
            v_item_boxes := v_item_qty / v_product.units_per_box;
            v_item_loose := MOD(v_item_qty, v_product.units_per_box);
        ELSE
            v_item_boxes := 0;
            v_item_loose := v_item_qty;
        END IF;

        SELECT name INTO v_cat_name FROM public.categories WHERE id = v_product.category_id;
        v_new_stock := v_product.current_stock - v_item_qty;
        v_line_total := CASE
            WHEN v_product.salesperson_cost IS NOT NULL THEN ROUND(v_product.salesperson_cost * v_item_qty, 2)
            ELSE 0
        END;

        UPDATE public.products SET current_stock = v_new_stock WHERE id = v_product.id;

        INSERT INTO public.salesperson_product_stock (salesperson_id, product_id, available_quantity)
        VALUES (v_sp.id, v_product.id, v_item_qty)
        ON CONFLICT (salesperson_id, product_id) DO UPDATE
            SET available_quantity = public.salesperson_product_stock.available_quantity + EXCLUDED.available_quantity;

        INSERT INTO public.dispatch_items (
            dispatch_id, product_id, product_code_snapshot, product_name_snapshot,
            category_name_snapshot, quantity, units_per_box_snapshot, full_boxes, loose_pieces,
            retail_price_snapshot, dispatch_cost_snapshot, line_total, stock_before, stock_after, line_no
        ) VALUES (
            v_dispatch_id, v_product.id, v_product.product_code, v_product.name,
            COALESCE(v_cat_name, ''), v_item_qty, v_product.units_per_box, v_item_boxes, v_item_loose,
            v_product.retail_price, v_product.salesperson_cost, v_line_total, v_product.current_stock, v_new_stock, v_item.line_no
        );

        INSERT INTO public.stock_movements (
            product_id, movement_type, quantity_change, stock_before, stock_after,
            reference_type, reference_id, reference_no, notes, created_by
        ) VALUES (
            v_product.id, 'SALESPERSON_DISPATCH', -v_item_qty, v_product.current_stock, v_new_stock,
            'SALESPERSON_DISPATCH', v_dispatch_id, v_dispatch_no, 'Issued to ' || v_sp.name, auth.uid()
        );

        v_total_qty := v_total_qty + v_item_qty;
        v_total_boxes := v_total_boxes + v_item_boxes;
        v_total_loose := v_total_loose + v_item_loose;
        v_total_amount := v_total_amount + v_line_total;
    END LOOP;

    UPDATE public.salesperson_dispatches
    SET total_quantity = v_total_qty,
        total_full_boxes = v_total_boxes,
        total_loose_pieces = v_total_loose,
        total_dispatch_amount = v_total_amount
    WHERE id = v_dispatch_id;

    RETURN jsonb_build_object(
        'dispatch_id', v_dispatch_id,
        'dispatch_no', v_dispatch_no,
        'total_quantity', v_total_qty,
        'total_full_boxes', v_total_boxes,
        'total_loose_pieces', v_total_loose,
        'total_dispatch_amount', v_total_amount
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_create_salesperson_dispatch(UUID, JSONB, TEXT, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_delete_salesperson_dispatch(p_dispatch_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_disp public.salesperson_dispatches%ROWTYPE;
    v_item RECORD;
    v_prod public.products%ROWTYPE;
BEGIN
    IF NOT public.has_module_perm('salesperson-dispatch', 'delete') THEN
        RAISE EXCEPTION 'Permission denied: Salesperson Dispatch Delete permission required.';
    END IF;

    SELECT * INTO v_disp FROM public.salesperson_dispatches WHERE id = p_dispatch_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Salesperson dispatch not found.';
    END IF;
    IF v_disp.dispatch_source = 'CUSTOMER_INVOICE' OR v_disp.source_invoice_id IS NOT NULL THEN
        RAISE EXCEPTION 'Dispatch % was auto-created from Customer Invoice %. Cancel or delete that Customer Invoice instead.',
            v_disp.dispatch_no, COALESCE(NULLIF(v_disp.source_invoice_no, ''), '(linked)');
    END IF;
    IF EXISTS (SELECT 1 FROM public.returns WHERE salesperson_dispatch_id = p_dispatch_id) THEN
        RAISE EXCEPTION 'Cannot delete salesperson dispatch because return record(s) are linked to it.';
    END IF;

    IF v_disp.status = 'ACTIVE' THEN
        FOR v_item IN
            SELECT product_id, quantity, product_name_snapshot FROM public.dispatch_items
            WHERE dispatch_id = p_dispatch_id AND product_id IS NOT NULL
            ORDER BY product_id
        LOOP
            DECLARE
                v_sp_avail INTEGER := 0;
            BEGIN
                SELECT COALESCE(available_quantity, 0) INTO v_sp_avail
                FROM public.salesperson_product_stock
                WHERE salesperson_id = v_disp.salesperson_id AND product_id = v_item.product_id
                FOR UPDATE;

                IF COALESCE(v_sp_avail, 0) < v_item.quantity THEN
                    RAISE EXCEPTION 'Cannot delete Salesperson Dispatch %: only % pcs of "%" remain in salesperson stock (some units were already billed to customers or returned).',
                        v_disp.dispatch_no, COALESCE(v_sp_avail, 0), v_item.product_name_snapshot;
                END IF;

                UPDATE public.salesperson_product_stock
                SET available_quantity = available_quantity - v_item.quantity
                WHERE salesperson_id = v_disp.salesperson_id AND product_id = v_item.product_id;
            END;

            SELECT * INTO v_prod FROM public.products WHERE id = v_item.product_id FOR UPDATE;
            IF FOUND THEN
                UPDATE public.products SET current_stock = current_stock + v_item.quantity WHERE id = v_prod.id;
            END IF;
        END LOOP;
    END IF;

    DELETE FROM public.stock_movements WHERE reference_type = 'SALESPERSON_DISPATCH' AND reference_id = p_dispatch_id;
    DELETE FROM public.salesperson_dispatches WHERE id = p_dispatch_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_update_salesperson_dispatch(
    p_dispatch_id UUID,
    p_salesperson_id UUID,
    p_items JSONB,
    p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_disp public.salesperson_dispatches%ROWTYPE;
    v_sp public.salespeople%ROWTYPE;
    v_same_sp BOOLEAN := FALSE;
    v_delta_rec RECORD;
    v_old_item RECORD;
    v_item RECORD;
    v_product public.products%ROWTYPE;
    v_cat_name TEXT;
    v_sp_avail INTEGER := 0;
    v_delta INTEGER := 0;
    v_stock_before INTEGER := 0;
    v_stock_after INTEGER := 0;
    v_item_qty INTEGER;
    v_item_boxes INTEGER;
    v_item_loose INTEGER;
    v_line_total NUMERIC(14,2) := 0;
    v_total_qty INTEGER := 0;
    v_total_boxes INTEGER := 0;
    v_total_loose INTEGER := 0;
    v_total_amount NUMERIC(14,2) := 0;
BEGIN
    IF NOT public.has_module_perm('salesperson-dispatch', 'edit') THEN
        RAISE EXCEPTION 'Permission denied: Salesperson Dispatch Edit permission required.';
    END IF;
    IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Add at least one product to the salesperson dispatch.';
    END IF;

    SELECT * INTO v_disp FROM public.salesperson_dispatches WHERE id = p_dispatch_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Salesperson dispatch not found.'; END IF;
    IF v_disp.dispatch_source = 'CUSTOMER_INVOICE' OR v_disp.source_invoice_id IS NOT NULL THEN
        RAISE EXCEPTION 'Dispatch % was auto-created from Customer Invoice %. Edit that Customer Invoice instead.',
            v_disp.dispatch_no, COALESCE(NULLIF(v_disp.source_invoice_no, ''), '(linked)');
    END IF;
    IF v_disp.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Only ACTIVE salesperson dispatches can be edited.';
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.returns
        WHERE salesperson_dispatch_id = p_dispatch_id AND status <> 'CANCELLED'
    ) THEN
        RAISE EXCEPTION 'Cannot edit Salesperson Dispatch % because active return record(s) are linked to it.', v_disp.dispatch_no;
    END IF;

    SELECT * INTO v_sp FROM public.salespeople WHERE id = p_salesperson_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Salesperson not found.'; END IF;
    IF v_sp.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Salesperson "%" is inactive.', v_sp.name;
    END IF;

    v_same_sp := (v_disp.salesperson_id = v_sp.id);

    IF NOT v_same_sp THEN
        -- Different salesperson selected: return old salesperson's full stock first, then deduct new items
        FOR v_old_item IN
            SELECT product_id, SUM(quantity)::INTEGER AS quantity, MAX(product_name_snapshot) AS product_name_snapshot
            FROM public.dispatch_items
            WHERE dispatch_id = p_dispatch_id AND product_id IS NOT NULL
            GROUP BY product_id
            ORDER BY product_id
        LOOP
            SELECT COALESCE(available_quantity, 0) INTO v_sp_avail
            FROM public.salesperson_product_stock
            WHERE salesperson_id = v_disp.salesperson_id AND product_id = v_old_item.product_id
            FOR UPDATE;

            IF COALESCE(v_sp_avail, 0) < v_old_item.quantity THEN
                RAISE EXCEPTION 'Cannot reassign Dispatch %: only % pcs of "%" remain in previous salesperson stock.',
                    v_disp.dispatch_no, COALESCE(v_sp_avail, 0), v_old_item.product_name_snapshot;
            END IF;

            UPDATE public.salesperson_product_stock
            SET available_quantity = available_quantity - v_old_item.quantity
            WHERE salesperson_id = v_disp.salesperson_id AND product_id = v_old_item.product_id;

            SELECT * INTO v_product FROM public.products WHERE id = v_old_item.product_id FOR UPDATE;
            IF FOUND THEN
                UPDATE public.products SET current_stock = current_stock + v_old_item.quantity WHERE id = v_product.id;
            END IF;
        END LOOP;
    END IF;

    -- Validate all new line items cleanly first and compute net stock delta if same salesperson
    IF v_same_sp THEN
        FOR v_delta_rec IN
            WITH old_agg AS (
                SELECT product_id, SUM(quantity)::INTEGER AS old_qty, MAX(product_name_snapshot) AS old_name
                FROM public.dispatch_items
                WHERE dispatch_id = p_dispatch_id AND product_id IS NOT NULL
                GROUP BY product_id
            ),
            new_agg AS (
                SELECT
                    (elem ->> 'product_id')::UUID AS product_id,
                    SUM(
                        CASE
                            WHEN COALESCE((elem ->> 'quantity')::INTEGER, 0) > 0 THEN COALESCE((elem ->> 'quantity')::INTEGER, 0)
                            ELSE COALESCE((elem ->> 'full_boxes')::INTEGER, 0) * COALESCE(p.units_per_box, 0) + COALESCE((elem ->> 'loose_pieces')::INTEGER, 0)
                        END
                    )::INTEGER AS new_qty
                FROM jsonb_array_elements(p_items) AS elem
                LEFT JOIN public.products p ON p.id = (elem ->> 'product_id')::UUID
                GROUP BY (elem ->> 'product_id')::UUID
            )
            SELECT
                COALESCE(o.product_id, n.product_id) AS product_id,
                COALESCE(o.old_qty, 0) AS old_qty,
                COALESCE(n.new_qty, 0) AS new_qty,
                o.old_name
            FROM old_agg o
            FULL OUTER JOIN new_agg n ON n.product_id = o.product_id
            ORDER BY COALESCE(o.product_id, n.product_id)
        LOOP
            v_delta := v_delta_rec.new_qty - v_delta_rec.old_qty;
            IF v_delta < 0 THEN
                SELECT COALESCE(available_quantity, 0) INTO v_sp_avail
                FROM public.salesperson_product_stock
                WHERE salesperson_id = v_sp.id AND product_id = v_delta_rec.product_id
                FOR UPDATE;

                IF COALESCE(v_sp_avail, 0) < ABS(v_delta) THEN
                    RAISE EXCEPTION 'Cannot reduce "%" from % to %: salesperson only has % pcs remaining in stock (already billed or returned).',
                        COALESCE(v_delta_rec.old_name, 'product'), v_delta_rec.old_qty, v_delta_rec.new_qty, COALESCE(v_sp_avail, 0);
                END IF;

                UPDATE public.salesperson_product_stock
                SET available_quantity = available_quantity - ABS(v_delta)
                WHERE salesperson_id = v_sp.id AND product_id = v_delta_rec.product_id;

                SELECT * INTO v_product FROM public.products WHERE id = v_delta_rec.product_id FOR UPDATE;
                IF FOUND THEN
                    UPDATE public.products SET current_stock = current_stock + ABS(v_delta) WHERE id = v_product.id;
                END IF;
            ELSIF v_delta > 0 THEN
                SELECT * INTO v_product FROM public.products WHERE id = v_delta_rec.product_id FOR UPDATE;
                IF NOT FOUND THEN RAISE EXCEPTION 'Product not found.'; END IF;
                IF v_product.current_stock < v_delta THEN
                    RAISE EXCEPTION 'Insufficient warehouse stock for "%" (%). Available: %, Additional Needed: %.',
                        v_product.name, v_product.product_code, v_product.current_stock, v_delta;
                END IF;

                UPDATE public.products SET current_stock = current_stock - v_delta WHERE id = v_product.id;

                INSERT INTO public.salesperson_product_stock (salesperson_id, product_id, available_quantity)
                VALUES (v_sp.id, v_product.id, v_delta)
                ON CONFLICT (salesperson_id, product_id) DO UPDATE
                    SET available_quantity = public.salesperson_product_stock.available_quantity + EXCLUDED.available_quantity;
            END IF;
        END LOOP;
    END IF;

    DELETE FROM public.stock_movements WHERE reference_type = 'SALESPERSON_DISPATCH' AND reference_id = p_dispatch_id;
    DELETE FROM public.dispatch_items WHERE dispatch_id = p_dispatch_id;

    FOR v_item IN
        SELECT (elem ->> 'product_id')::UUID AS product_id,
               SUM(COALESCE((elem ->> 'quantity')::INTEGER, 0))::INTEGER AS req_quantity,
               SUM(COALESCE((elem ->> 'full_boxes')::INTEGER, 0))::INTEGER AS req_boxes,
               SUM(COALESCE((elem ->> 'loose_pieces')::INTEGER, 0))::INTEGER AS req_loose,
               BOOL_OR(elem ? 'full_boxes' OR elem ? 'loose_pieces') AS has_box_fields,
               MIN(COALESCE(NULLIF(elem ->> 'line_no', '')::INTEGER, ord::INTEGER))::INTEGER AS line_no
        FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
        GROUP BY (elem ->> 'product_id')::UUID
        ORDER BY MIN(COALESCE(NULLIF(elem ->> 'line_no', '')::INTEGER, ord::INTEGER)), (elem ->> 'product_id')::UUID
    LOOP
        SELECT * INTO v_product FROM public.products WHERE id = v_item.product_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Product not found.'; END IF;
        IF NOT v_product.is_active THEN
            RAISE EXCEPTION 'Product "%" (%) is inactive.', v_product.name, v_product.product_code;
        END IF;

        IF v_item.req_boxes < 0 OR v_item.req_loose < 0 THEN
            RAISE EXCEPTION 'Box and loose piece quantities cannot be negative.';
        END IF;
        IF v_item.req_boxes > 0 AND (v_product.units_per_box IS NULL OR v_product.units_per_box <= 0) THEN
            RAISE EXCEPTION 'Product "%" (%) has no Units per Box configured. Enter Units per Box before using boxes.', v_product.name, v_product.product_code;
        END IF;

        IF v_item.req_quantity > 0 THEN
            v_item_qty := v_item.req_quantity;
            IF v_item.has_box_fields AND v_product.units_per_box IS NOT NULL AND v_product.units_per_box > 0 THEN
                IF (v_item.req_boxes * v_product.units_per_box + v_item.req_loose) <> v_item_qty THEN
                    RAISE EXCEPTION 'Inconsistent box/loose quantities for "%" (%).', v_product.name, v_product.product_code;
                END IF;
            END IF;
        ELSE
            v_item_qty := v_item.req_boxes * COALESCE(v_product.units_per_box, 0) + v_item.req_loose;
        END IF;

        IF v_item_qty IS NULL OR v_item_qty <= 0 THEN
            RAISE EXCEPTION 'Dispatch quantity must be greater than zero.';
        END IF;

        IF NOT v_same_sp THEN
            IF v_product.current_stock < v_item_qty THEN
                RAISE EXCEPTION 'Insufficient stock for "%" (%). Available: %, Requested: %.',
                    v_product.name, v_product.product_code, v_product.current_stock, v_item_qty;
            END IF;
            v_stock_before := v_product.current_stock;
            v_stock_after := v_product.current_stock - v_item_qty;
            UPDATE public.products SET current_stock = v_stock_after WHERE id = v_product.id;

            INSERT INTO public.salesperson_product_stock (salesperson_id, product_id, available_quantity)
            VALUES (v_sp.id, v_product.id, v_item_qty)
            ON CONFLICT (salesperson_id, product_id) DO UPDATE
                SET available_quantity = public.salesperson_product_stock.available_quantity + EXCLUDED.available_quantity;
        ELSE
            v_stock_after := v_product.current_stock;
            v_stock_before := v_product.current_stock + v_item_qty;
        END IF;

        IF v_product.units_per_box IS NOT NULL AND v_product.units_per_box > 0 THEN
            v_item_boxes := v_item_qty / v_product.units_per_box;
            v_item_loose := MOD(v_item_qty, v_product.units_per_box);
        ELSE
            v_item_boxes := 0;
            v_item_loose := v_item_qty;
        END IF;

        SELECT name INTO v_cat_name FROM public.categories WHERE id = v_product.category_id;
        v_line_total := CASE
            WHEN v_product.salesperson_cost IS NOT NULL THEN ROUND(v_product.salesperson_cost * v_item_qty, 2)
            ELSE 0
        END;

        INSERT INTO public.dispatch_items (
            dispatch_id, product_id, product_code_snapshot, product_name_snapshot,
            category_name_snapshot, quantity, units_per_box_snapshot, full_boxes, loose_pieces,
            retail_price_snapshot, dispatch_cost_snapshot, line_total, stock_before, stock_after, line_no
        ) VALUES (
            p_dispatch_id, v_product.id, v_product.product_code, v_product.name,
            COALESCE(v_cat_name, ''), v_item_qty, v_product.units_per_box, v_item_boxes, v_item_loose,
            v_product.retail_price, v_product.salesperson_cost, v_line_total, v_stock_before, v_stock_after, v_item.line_no
        );

        INSERT INTO public.stock_movements (
            product_id, movement_type, quantity_change, stock_before, stock_after,
            reference_type, reference_id, reference_no, notes, created_by
        ) VALUES (
            v_product.id, 'SALESPERSON_DISPATCH', -v_item_qty, v_stock_before, v_stock_after,
            'SALESPERSON_DISPATCH', p_dispatch_id, v_disp.dispatch_no, 'Edited Dispatch to ' || v_sp.name, auth.uid()
        );

        v_total_qty := v_total_qty + v_item_qty;
        v_total_boxes := v_total_boxes + v_item_boxes;
        v_total_loose := v_total_loose + v_item_loose;
        v_total_amount := v_total_amount + v_line_total;
    END LOOP;

    UPDATE public.salesperson_dispatches
    SET salesperson_id = v_sp.id,
        salesperson_code_snapshot = v_sp.salesperson_code,
        salesperson_name_snapshot = v_sp.name,
        salesperson_contact_snapshot = COALESCE(v_sp.contact_number, ''),
        total_quantity = v_total_qty,
        total_full_boxes = v_total_boxes,
        total_loose_pieces = v_total_loose,
        total_dispatch_amount = v_total_amount,
        notes = COALESCE(TRIM(p_notes), '')
    WHERE id = p_dispatch_id;

    RETURN jsonb_build_object(
        'dispatch_id', p_dispatch_id,
        'dispatch_no', v_disp.dispatch_no,
        'total_quantity', v_total_qty,
        'total_full_boxes', v_total_boxes,
        'total_loose_pieces', v_total_loose,
        'total_dispatch_amount', v_total_amount
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_update_salesperson_dispatch(UUID, UUID, JSONB, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 10B. RETURNS MANAGEMENT ATOMIC RPC FUNCTIONS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_get_dispatch_returnable_items(p_dispatch_id UUID)
RETURNS TABLE (
    product_id UUID,
    product_code TEXT,
    product_name TEXT,
    category_name TEXT,
    original_qty INTEGER,
    accepted_returned_qty INTEGER,
    previously_returned_qty INTEGER,
    remaining_returnable_qty INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        di.product_id,
        di.product_code_snapshot AS product_code,
        di.product_name_snapshot AS product_name,
        di.category_name_snapshot AS category_name,
        di.quantity AS original_qty,
        COALESCE((
            SELECT SUM(ri.approved_good_qty + ri.damaged_qty + ri.defective_qty)::INTEGER
            FROM public.return_items ri
            JOIN public.returns r ON r.id = ri.return_id
            WHERE r.return_type = 'SALESPERSON'
              AND r.salesperson_dispatch_id = p_dispatch_id
              AND r.status IN ('APPROVED', 'PARTIALLY_APPROVED')
              AND ri.product_id = di.product_id
        ), 0) AS accepted_returned_qty,
        COALESCE((
            SELECT SUM(ri.returned_qty - ri.rejected_qty)::INTEGER
            FROM public.return_items ri
            JOIN public.returns r ON r.id = ri.return_id
            WHERE r.return_type = 'SALESPERSON'
              AND r.salesperson_dispatch_id = p_dispatch_id
              AND r.status NOT IN ('REJECTED', 'CANCELLED')
              AND ri.product_id = di.product_id
        ), 0) AS previously_returned_qty,
        GREATEST(0, di.quantity - COALESCE((
            SELECT SUM(ri.returned_qty - ri.rejected_qty)::INTEGER
            FROM public.return_items ri
            JOIN public.returns r ON r.id = ri.return_id
            WHERE r.return_type = 'SALESPERSON'
              AND r.salesperson_dispatch_id = p_dispatch_id
              AND r.status NOT IN ('REJECTED', 'CANCELLED')
              AND ri.product_id = di.product_id
        ), 0))::INTEGER AS remaining_returnable_qty
    FROM public.dispatch_items di
    WHERE di.dispatch_id = p_dispatch_id
    ORDER BY di.product_code_snapshot;
$$;

CREATE OR REPLACE FUNCTION public.rpc_get_invoice_returnable_items(p_invoice_id UUID)
RETURNS TABLE (
    product_id UUID,
    product_code TEXT,
    product_name TEXT,
    category_name TEXT,
    retail_price NUMERIC(12,2),
    unit_net_price NUMERIC(14,4),
    original_qty INTEGER,
    accepted_returned_qty INTEGER,
    previously_returned_qty INTEGER,
    remaining_returnable_qty INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        ii.product_id,
        ii.product_code_snapshot AS product_code,
        ii.product_name_snapshot AS product_name,
        ii.category_name_snapshot AS category_name,
        ii.retail_price,
        ROUND(
            ii.retail_price
            * (1.0 - COALESCE(ci.first_discount_pct, 25.00) / 100.0)
            * (1.0 - COALESCE(ci.additional_discount_pct, 0.00) / 100.0),
            4
        ) AS unit_net_price,
        ii.quantity AS original_qty,
        COALESCE((
            SELECT SUM(ri.approved_good_qty + ri.damaged_qty + ri.defective_qty)::INTEGER
            FROM public.return_items ri
            JOIN public.returns r ON r.id = ri.return_id
            WHERE r.return_type = 'CUSTOMER'
              AND r.customer_invoice_id = p_invoice_id
              AND r.status IN ('APPROVED', 'PARTIALLY_APPROVED')
              AND ri.product_id = ii.product_id
        ), 0) AS accepted_returned_qty,
        COALESCE((
            SELECT SUM(ri.returned_qty - ri.rejected_qty)::INTEGER
            FROM public.return_items ri
            JOIN public.returns r ON r.id = ri.return_id
            WHERE r.return_type = 'CUSTOMER'
              AND r.customer_invoice_id = p_invoice_id
              AND r.status NOT IN ('REJECTED', 'CANCELLED')
              AND ri.product_id = ii.product_id
        ), 0) AS previously_returned_qty,
        GREATEST(0, ii.quantity - COALESCE((
            SELECT SUM(ri.returned_qty - ri.rejected_qty)::INTEGER
            FROM public.return_items ri
            JOIN public.returns r ON r.id = ri.return_id
            WHERE r.return_type = 'CUSTOMER'
              AND r.customer_invoice_id = p_invoice_id
              AND r.status NOT IN ('REJECTED', 'CANCELLED')
              AND ri.product_id = ii.product_id
        ), 0))::INTEGER AS remaining_returnable_qty
    FROM public.invoice_items ii
    JOIN public.customer_invoices ci ON ci.id = ii.invoice_id
    WHERE ii.invoice_id = p_invoice_id
    ORDER BY ii.product_code_snapshot;
$$;

DROP FUNCTION IF EXISTS public.rpc_save_return(TEXT, UUID, TEXT, TEXT, TEXT, JSONB, UUID, TEXT, UUID);

CREATE OR REPLACE FUNCTION public.rpc_save_return(
    p_return_type TEXT,
    p_source_id UUID,
    p_mode TEXT,
    p_reason TEXT,
    p_notes TEXT DEFAULT '',
    p_items JSONB DEFAULT '[]'::JSONB,
    p_return_id UUID DEFAULT NULL,
    p_actor_name TEXT DEFAULT 'Owner',
    p_idempotency_key UUID DEFAULT NULL,
    p_salesperson_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_existing public.returns%ROWTYPE;
    v_sp_disp public.salesperson_dispatches%ROWTYPE;
    v_sp public.salespeople%ROWTYPE;
    v_sp_id UUID;
    v_sp_code TEXT;
    v_sp_name TEXT;
    v_sp_contact TEXT;
    v_cust_inv public.customer_invoices%ROWTYPE;
    v_return_id UUID;
    v_return_no TEXT;
    v_approval_id UUID;
    v_clean_reason TEXT;
    v_actor TEXT;
    v_status TEXT;
    v_action_type TEXT;
    v_elem RECORD;
    v_prod public.products%ROWTYPE;
    v_orig_qty INTEGER;
    v_other_returned INTEGER;
    v_remaining INTEGER;
    v_returned INTEGER;
    v_good INTEGER;
    v_approved_good INTEGER;
    v_damaged INTEGER;
    v_defective INTEGER;
    v_pending INTEGER;
    v_rejected INTEGER;
    v_unit_retail NUMERIC(12,2);
    v_unit_net NUMERIC(14,4);
    v_line_val NUMERIC(14,2);
    v_code_snap TEXT;
    v_name_snap TEXT;
    v_cat_snap TEXT;
    v_tot_ret INTEGER := 0;
    v_tot_good INTEGER := 0;
    v_tot_dmg INTEGER := 0;
    v_tot_def INTEGER := 0;
    v_tot_pend INTEGER := 0;
    v_tot_rej INTEGER := 0;
    v_tot_added INTEGER := 0;
    v_tot_val NUMERIC(14,2) := 0;
    v_new_stock INTEGER;
BEGIN
    IF NOT public.is_active_user() THEN
        RAISE EXCEPTION 'Unauthorized: active user account required.';
    END IF;
    IF p_return_type NOT IN ('SALESPERSON', 'CUSTOMER') THEN
        RAISE EXCEPTION 'Invalid return type.';
    END IF;
    IF NOT (
        (p_return_type = 'SALESPERSON' AND public.has_module_perm('salesperson-returns', 'create'))
        OR (p_return_type = 'CUSTOMER' AND public.has_module_perm('customer-returns', 'create'))
    ) THEN
        RAISE EXCEPTION 'Permission denied: Returns Create permission required.';
    END IF;
    IF p_mode = 'APPROVE_NOW' AND NOT (
        (p_return_type = 'SALESPERSON' AND public.has_module_perm('salesperson-returns', 'edit'))
        OR (p_return_type = 'CUSTOMER' AND public.has_module_perm('customer-returns', 'edit'))
    ) THEN
        RAISE EXCEPTION 'Permission denied: Returns Edit/Approve permission required.';
    END IF;
    IF p_mode NOT IN ('DRAFT', 'PENDING_INSPECTION', 'APPROVE_NOW') THEN
        RAISE EXCEPTION 'Invalid save mode.';
    END IF;

    v_clean_reason := TRIM(COALESCE(p_reason, ''));
    IF v_clean_reason = '' AND p_mode <> 'DRAFT' THEN
        RAISE EXCEPTION 'A return reason is required.';
    END IF;
    IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Enter return quantities for at least one product.';
    END IF;

    v_actor := COALESCE(NULLIF(TRIM(p_actor_name), ''), 'Owner');

    IF p_idempotency_key IS NOT NULL THEN
        SELECT * INTO v_existing FROM public.returns WHERE idempotency_key = p_idempotency_key;
        IF FOUND THEN
            RETURN jsonb_build_object(
                'return_id', v_existing.id,
                'return_no', v_existing.return_no,
                'status', v_existing.status,
                'approved_stock_added_qty', v_existing.approved_stock_added_qty,
                'deduplicated', TRUE
            );
        END IF;
    END IF;

    -- Lock source record (optional dispatch for Salesperson Direct/Item-wise Returns; invoice mandatory for Customer Returns)
    IF p_return_type = 'SALESPERSON' THEN
        IF p_source_id IS NOT NULL THEN
            SELECT * INTO v_sp_disp FROM public.salesperson_dispatches WHERE id = p_source_id FOR UPDATE;
            IF NOT FOUND THEN RAISE EXCEPTION 'Original salesperson dispatch not found.'; END IF;
            IF v_sp_disp.dispatch_source = 'CUSTOMER_INVOICE' OR v_sp_disp.source_invoice_id IS NOT NULL THEN
                RAISE EXCEPTION 'Dispatch % is auto-linked to Customer Invoice %. Create a Customer Return against that invoice instead.',
                    v_sp_disp.dispatch_no, COALESCE(NULLIF(v_sp_disp.source_invoice_no, ''), '(linked)');
            END IF;
            IF v_sp_disp.status <> 'ACTIVE' THEN
                RAISE EXCEPTION 'Cannot create a return against a cancelled dispatch (%).', v_sp_disp.dispatch_no;
            END IF;
            v_sp_id := v_sp_disp.salesperson_id;
            v_sp_code := v_sp_disp.salesperson_code_snapshot;
            v_sp_name := v_sp_disp.salesperson_name_snapshot;
            v_sp_contact := COALESCE(v_sp_disp.salesperson_contact_snapshot, '');
        ELSE
            IF p_salesperson_id IS NULL THEN
                RAISE EXCEPTION 'Select a salesperson for direct item-wise return.';
            END IF;
            SELECT * INTO v_sp FROM public.salespeople WHERE id = p_salesperson_id;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Selected salesperson not found.';
            END IF;
            v_sp_id := v_sp.id;
            v_sp_code := v_sp.salesperson_code;
            v_sp_name := v_sp.name;
            v_sp_contact := COALESCE(v_sp.contact_number, '');
        END IF;
    ELSE
        SELECT * INTO v_cust_inv FROM public.customer_invoices WHERE id = p_source_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Original customer invoice not found.'; END IF;
        IF v_cust_inv.status <> 'FINALIZED' THEN
            RAISE EXCEPTION 'Cannot create a customer return against a cancelled invoice (%).', v_cust_inv.invoice_no;
        END IF;
    END IF;

    IF p_return_id IS NOT NULL THEN
        SELECT * INTO v_existing FROM public.returns WHERE id = p_return_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Draft return record not found.'; END IF;
        IF v_existing.status <> 'DRAFT' THEN
            RAISE EXCEPTION 'Only Draft returns can be overwritten here (current status: %).', v_existing.status;
        END IF;
        v_return_id := v_existing.id;
        v_return_no := v_existing.return_no;
        DELETE FROM public.return_items WHERE return_id = v_return_id;
    ELSE
        IF p_return_type = 'SALESPERSON' THEN
            v_return_no := public.next_tx_code('public.returns', 'return_no', 'SR');
            INSERT INTO public.returns (
                return_no, idempotency_key, return_type,
                salesperson_id, salesperson_dispatch_id, dispatch_no_snapshot,
                salesperson_code_snapshot, salesperson_name_snapshot, salesperson_contact_snapshot,
                return_date, return_time, status, reason, notes, created_by, created_by_name
            ) VALUES (
                v_return_no, p_idempotency_key, 'SALESPERSON',
                v_sp_id,
                CASE WHEN p_source_id IS NOT NULL THEN v_sp_disp.id ELSE NULL END,
                CASE WHEN p_source_id IS NOT NULL THEN v_sp_disp.dispatch_no ELSE 'DIRECT RETURN' END,
                v_sp_code, v_sp_name, v_sp_contact,
                NOW(), (NOW() AT TIME ZONE 'Asia/Colombo')::TIME, 'DRAFT', v_clean_reason, COALESCE(TRIM(p_notes), ''), auth.uid(), v_actor
            ) RETURNING id INTO v_return_id;
        ELSE
            v_return_no := public.next_tx_code('public.returns', 'return_no', 'CR');
            INSERT INTO public.returns (
                return_no, idempotency_key, return_type,
                customer_id, customer_invoice_id, invoice_no_snapshot,
                customer_code_snapshot, customer_name_snapshot, customer_contact_snapshot,
                customer_telephone_snapshot, customer_address_snapshot,
                return_date, return_time, status, reason, notes, created_by, created_by_name
            ) VALUES (
                v_return_no, p_idempotency_key, 'CUSTOMER',
                v_cust_inv.customer_id, v_cust_inv.id, v_cust_inv.invoice_no,
                v_cust_inv.customer_code_snapshot, v_cust_inv.customer_name_snapshot, v_cust_inv.customer_contact_snapshot,
                v_cust_inv.customer_telephone_snapshot, v_cust_inv.customer_address_snapshot,
                NOW(), (NOW() AT TIME ZONE 'Asia/Colombo')::TIME, 'DRAFT', v_clean_reason, COALESCE(TRIM(p_notes), ''), auth.uid(), v_actor
            ) RETURNING id INTO v_return_id;
        END IF;
    END IF;

    IF p_mode = 'APPROVE_NOW' THEN
        INSERT INTO public.return_approvals (
            return_id, action_type, acted_by, acted_by_name, notes
        ) VALUES (
            v_return_id, 'APPROVED', auth.uid(), v_actor, 'Received & inspected on entry'
        ) RETURNING id INTO v_approval_id;
    END IF;

    FOR v_elem IN
        SELECT
            (elem ->> 'product_id')::UUID AS product_id,
            SUM(GREATEST(0, COALESCE((elem ->> 'good_qty')::INTEGER, 0)))::INTEGER AS good_qty,
            SUM(GREATEST(0, COALESCE((elem ->> 'damaged_qty')::INTEGER, 0)))::INTEGER AS damaged_qty,
            SUM(GREATEST(0, COALESCE((elem ->> 'defective_qty')::INTEGER, 0)))::INTEGER AS defective_qty,
            SUM(GREATEST(0, COALESCE((elem ->> 'pending_qty')::INTEGER, 0)))::INTEGER AS pending_qty,
            SUM(GREATEST(0, COALESCE((elem ->> 'rejected_qty')::INTEGER, 0)))::INTEGER AS rejected_qty,
            COALESCE(NULLIF(STRING_AGG(NULLIF(TRIM(elem ->> 'inspection_notes'), ''), '; '), ''), '') AS inspection_notes,
            MIN(COALESCE(NULLIF(elem ->> 'line_no', '')::INTEGER, ord::INTEGER))::INTEGER AS line_no
        FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
        GROUP BY (elem ->> 'product_id')::UUID
        ORDER BY MIN(COALESCE(NULLIF(elem ->> 'line_no', '')::INTEGER, ord::INTEGER)), (elem ->> 'product_id')::UUID
    LOOP
        v_good := v_elem.good_qty;
        v_damaged := v_elem.damaged_qty;
        v_defective := v_elem.defective_qty;
        v_pending := v_elem.pending_qty;
        v_rejected := v_elem.rejected_qty;
        v_returned := v_good + v_damaged + v_defective + v_pending + v_rejected;

        IF v_returned <= 0 THEN
            CONTINUE;
        END IF;

        IF p_return_type = 'SALESPERSON' THEN
            v_unit_retail := 0;
            v_unit_net := 0;
            IF p_source_id IS NOT NULL THEN
                SELECT di.quantity, di.product_code_snapshot, di.product_name_snapshot, di.category_name_snapshot
                INTO v_orig_qty, v_code_snap, v_name_snap, v_cat_snap
                FROM public.dispatch_items di
                WHERE di.dispatch_id = p_source_id AND di.product_id = v_elem.product_id
                LIMIT 1;
                IF NOT FOUND THEN
                    RAISE EXCEPTION 'Product is not part of the selected salesperson dispatch.';
                END IF;

                SELECT COALESCE(SUM(ri.returned_qty - ri.rejected_qty), 0)::INTEGER INTO v_other_returned
                FROM public.return_items ri
                JOIN public.returns r ON r.id = ri.return_id
                WHERE r.return_type = 'SALESPERSON'
                  AND r.salesperson_dispatch_id = p_source_id
                  AND r.id <> v_return_id
                  AND r.status NOT IN ('REJECTED', 'CANCELLED')
                  AND ri.product_id = v_elem.product_id;
            ELSE
                SELECT p.product_code, p.name, COALESCE(c.name, '')
                INTO v_code_snap, v_name_snap, v_cat_snap
                FROM public.products p
                LEFT JOIN public.categories c ON c.id = p.category_id
                WHERE p.id = v_elem.product_id
                LIMIT 1;
                IF NOT FOUND THEN
                    RAISE EXCEPTION 'Selected product no longer exists.';
                END IF;
                v_orig_qty := 0;
                v_other_returned := 0;
            END IF;
        ELSE
            SELECT ii.quantity, ii.product_code_snapshot, ii.product_name_snapshot, ii.category_name_snapshot, ii.retail_price,
                   ROUND(
                       ii.retail_price
                       * (1.0 - COALESCE(v_cust_inv.first_discount_pct, 25.00) / 100.0)
                       * (1.0 - COALESCE(v_cust_inv.additional_discount_pct, 0.00) / 100.0),
                       4
                   )
            INTO v_orig_qty, v_code_snap, v_name_snap, v_cat_snap, v_unit_retail, v_unit_net
            FROM public.invoice_items ii
            WHERE ii.invoice_id = p_source_id AND ii.product_id = v_elem.product_id
            LIMIT 1;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Product is not part of the selected customer invoice.';
            END IF;

            SELECT COALESCE(SUM(ri.returned_qty - ri.rejected_qty), 0)::INTEGER INTO v_other_returned
            FROM public.return_items ri
            JOIN public.returns r ON r.id = ri.return_id
            WHERE r.return_type = 'CUSTOMER'
              AND r.customer_invoice_id = p_source_id
              AND r.id <> v_return_id
              AND r.status NOT IN ('REJECTED', 'CANCELLED')
              AND ri.product_id = v_elem.product_id;
        END IF;

        IF p_return_type = 'SALESPERSON' AND p_source_id IS NULL THEN
            v_remaining := v_returned;
        ELSE
            v_remaining := GREATEST(0, v_orig_qty - v_other_returned);
            IF (v_returned - v_rejected) > v_remaining THEN
                RAISE EXCEPTION 'Return quantity for "%" exceeds remaining returnable quantity (Remaining: %, Requested: %).',
                    v_name_snap, v_remaining, (v_returned - v_rejected);
            END IF;
        END IF;

        IF p_mode = 'DRAFT' OR p_mode = 'PENDING_INSPECTION' THEN
            -- No stock updates allowed before physical inspection & approval
            v_approved_good := 0;
            v_line_val := 0;
        ELSE
            v_approved_good := v_good;
            IF v_approved_good > 0 THEN
                SELECT * INTO v_prod FROM public.products WHERE id = v_elem.product_id FOR UPDATE;
                IF NOT FOUND THEN RAISE EXCEPTION 'Product "%" no longer exists.', v_name_snap; END IF;
                v_new_stock := v_prod.current_stock + v_approved_good;
                UPDATE public.products SET current_stock = v_new_stock WHERE id = v_prod.id;

                INSERT INTO public.stock_movements (
                    product_id, movement_type, quantity_change, stock_before, stock_after,
                    reference_type, reference_id, reference_no, notes, created_by
                ) VALUES (
                    v_prod.id,
                    CASE WHEN p_return_type = 'SALESPERSON' THEN 'SALESPERSON_RETURN' ELSE 'CUSTOMER_RETURN' END,
                    v_approved_good,
                    v_prod.current_stock,
                    v_new_stock,
                    CASE WHEN p_return_type = 'SALESPERSON' THEN 'SALESPERSON_RETURN' ELSE 'CUSTOMER_RETURN' END,
                    v_approval_id,
                    v_return_no,
                    CASE WHEN p_return_type = 'SALESPERSON'
                        THEN 'Salesperson Return Good/Resalable IN (' || COALESCE(v_sp_name, 'Salesperson') || ')'
                        ELSE 'Customer Return Good/Resalable IN (' || v_cust_inv.customer_name_snapshot || ')'
                    END,
                    auth.uid()
                );
            END IF;
            v_line_val := CASE WHEN p_return_type = 'CUSTOMER'
                THEN ROUND(v_unit_net * (v_approved_good + v_damaged + v_defective), 2)
                ELSE 0
            END;
            IF p_return_type = 'SALESPERSON' AND (v_approved_good + v_damaged + v_defective) > 0 AND v_sp_id IS NOT NULL THEN
                UPDATE public.salesperson_product_stock
                SET available_quantity = GREATEST(0, available_quantity - (v_approved_good + v_damaged + v_defective))
                WHERE salesperson_id = v_sp_id AND product_id = v_elem.product_id;
            END IF;
        END IF;

        INSERT INTO public.return_items (
            return_id, product_id, product_code_snapshot, product_name_snapshot, category_name_snapshot,
            original_qty, unit_retail_price, unit_net_price, returned_qty,
            good_qty, approved_good_qty, damaged_qty, defective_qty, pending_qty, rejected_qty,
            eligible_line_value, inspection_notes, line_no
        ) VALUES (
            v_return_id, v_elem.product_id, v_code_snap, v_name_snap, v_cat_snap,
            v_orig_qty, v_unit_retail, v_unit_net, v_returned,
            v_good, v_approved_good, v_damaged, v_defective, v_pending, v_rejected,
            v_line_val, v_elem.inspection_notes, v_elem.line_no
        );

        v_tot_ret := v_tot_ret + v_returned;
        v_tot_good := v_tot_good + v_good;
        v_tot_dmg := v_tot_dmg + v_damaged;
        v_tot_def := v_tot_def + v_defective;
        v_tot_pend := v_tot_pend + v_pending;
        v_tot_rej := v_tot_rej + v_rejected;
        v_tot_added := v_tot_added + v_approved_good;
        v_tot_val := v_tot_val + v_line_val;
    END LOOP;

    IF v_tot_ret = 0 THEN
        RAISE EXCEPTION 'Total return quantity must be greater than zero.';
    END IF;

    IF p_mode = 'DRAFT' THEN
        v_status := 'DRAFT';
        v_action_type := 'CREATED_DRAFT';
    ELSIF p_mode = 'PENDING_INSPECTION' THEN
        v_status := 'PENDING_INSPECTION';
        v_action_type := 'SUBMITTED_PENDING';
    ELSE
        IF v_tot_pend > 0 AND (v_tot_good + v_tot_dmg + v_tot_def + v_tot_rej) = 0 THEN
            v_status := 'PENDING_INSPECTION';
            v_action_type := 'SUBMITTED_PENDING';
        ELSIF v_tot_pend > 0 OR (v_tot_rej > 0 AND (v_tot_good + v_tot_dmg + v_tot_def) > 0) THEN
            v_status := 'PARTIALLY_APPROVED';
            v_action_type := 'PARTIALLY_APPROVED';
        ELSIF (v_tot_good + v_tot_dmg + v_tot_def) = 0 AND v_tot_rej > 0 THEN
            v_status := 'REJECTED';
            v_action_type := 'REJECTED';
        ELSE
            v_status := 'APPROVED';
            v_action_type := 'APPROVED';
        END IF;
    END IF;

    UPDATE public.returns
    SET status = v_status,
        reason = v_clean_reason,
        notes = COALESCE(TRIM(p_notes), ''),
        total_returned_qty = v_tot_ret,
        total_good_qty = v_tot_good,
        total_damaged_qty = v_tot_dmg,
        total_defective_qty = v_tot_def,
        total_pending_qty = v_tot_pend,
        total_rejected_qty = v_tot_rej,
        approved_stock_added_qty = v_tot_added,
        eligible_return_value = v_tot_val,
        approved_by = CASE WHEN v_status IN ('APPROVED', 'PARTIALLY_APPROVED', 'REJECTED') THEN auth.uid() ELSE approved_by END,
        approved_by_name = CASE WHEN v_status IN ('APPROVED', 'PARTIALLY_APPROVED', 'REJECTED') THEN v_actor ELSE approved_by_name END,
        approved_at = CASE WHEN v_status IN ('APPROVED', 'PARTIALLY_APPROVED', 'REJECTED') THEN NOW() ELSE approved_at END
    WHERE id = v_return_id;

    IF p_mode = 'APPROVE_NOW' THEN
        UPDATE public.return_approvals
        SET action_type = v_action_type,
            good_qty_added = v_tot_added,
            damaged_qty = v_tot_dmg,
            defective_qty = v_tot_def,
            pending_qty_remaining = v_tot_pend,
            rejected_qty = v_tot_rej
        WHERE id = v_approval_id;
    ELSE
        INSERT INTO public.return_approvals (
            return_id, action_type, good_qty_added, damaged_qty, defective_qty,
            pending_qty_remaining, rejected_qty, acted_by, acted_by_name, notes
        ) VALUES (
            v_return_id, v_action_type, 0, v_tot_dmg, v_tot_def,
            v_tot_pend, v_tot_rej, auth.uid(), v_actor,
            CASE WHEN p_mode = 'DRAFT' THEN 'Saved as Draft' ELSE 'Submitted for Warehouse Inspection' END
        );
    END IF;

    RETURN jsonb_build_object(
        'return_id', v_return_id,
        'return_no', v_return_no,
        'status', v_status,
        'approved_stock_added_qty', v_tot_added
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_get_dispatch_returnable_items(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_get_invoice_returnable_items(UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.rpc_save_return(TEXT, UUID, TEXT, TEXT, TEXT, JSONB, UUID, TEXT, UUID, UUID) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_save_return(TEXT, UUID, TEXT, TEXT, TEXT, JSONB, UUID, TEXT, UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_inspect_return(
    p_return_id UUID,
    p_items JSONB DEFAULT '[]'::JSONB,
    p_decision TEXT DEFAULT 'INSPECT',
    p_notes TEXT DEFAULT '',
    p_actor_name TEXT DEFAULT 'Owner',
    p_idempotency_key UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ret public.returns%ROWTYPE;
    v_existing_app public.return_approvals%ROWTYPE;
    v_approval_id UUID;
    v_actor TEXT;
    v_ri public.return_items%ROWTYPE;
    v_elem RECORD;
    v_prod public.products%ROWTYPE;
    v_open_qty INTEGER;
    v_good_add INTEGER;
    v_dmg_add INTEGER;
    v_def_add INTEGER;
    v_pend_rem INTEGER;
    v_rej_add INTEGER;
    v_new_good INTEGER;
    v_new_approved_good INTEGER;
    v_new_dmg INTEGER;
    v_new_def INTEGER;
    v_new_pend INTEGER;
    v_new_rej INTEGER;
    v_new_line_val NUMERIC(14,2);
    v_new_stock INTEGER;
    v_batch_good_added INTEGER := 0;
    v_tot_good INTEGER := 0;
    v_tot_dmg INTEGER := 0;
    v_tot_def INTEGER := 0;
    v_tot_pend INTEGER := 0;
    v_tot_rej INTEGER := 0;
    v_tot_added INTEGER := 0;
    v_tot_val NUMERIC(14,2) := 0;
    v_new_status TEXT;
    v_action_type TEXT;
BEGIN
    IF NOT public.is_active_user() THEN
        RAISE EXCEPTION 'Unauthorized: active user account required.';
    END IF;
    IF p_decision NOT IN ('INSPECT', 'REJECT_ALL') THEN
        RAISE EXCEPTION 'Invalid inspection decision.';
    END IF;

    v_actor := COALESCE(NULLIF(TRIM(p_actor_name), ''), 'Owner');

    IF p_idempotency_key IS NOT NULL THEN
        SELECT * INTO v_existing_app FROM public.return_approvals WHERE idempotency_key = p_idempotency_key;
        IF FOUND THEN
            SELECT * INTO v_ret FROM public.returns WHERE id = v_existing_app.return_id;
            RETURN jsonb_build_object(
                'return_id', v_ret.id,
                'return_no', v_ret.return_no,
                'status', v_ret.status,
                'good_qty_added', v_existing_app.good_qty_added,
                'deduplicated', TRUE
            );
        END IF;
    END IF;

    SELECT * INTO v_ret FROM public.returns WHERE id = p_return_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Return record not found.'; END IF;
    IF NOT (
        (v_ret.return_type = 'SALESPERSON' AND public.has_module_perm('salesperson-returns', 'edit'))
        OR (v_ret.return_type = 'CUSTOMER' AND public.has_module_perm('customer-returns', 'edit'))
    ) THEN
        RAISE EXCEPTION 'Permission denied: Returns Inspection/Edit permission required.';
    END IF;
    IF v_ret.status IN ('APPROVED', 'REJECTED', 'CANCELLED') THEN
        RAISE EXCEPTION 'Return % is already finalized (%). Duplicate inspection or approval is blocked.', v_ret.return_no, v_ret.status;
    END IF;

    INSERT INTO public.return_approvals (
        return_id, idempotency_key, action_type, acted_by, acted_by_name, notes
    ) VALUES (
        v_ret.id, p_idempotency_key, 'APPROVED', auth.uid(), v_actor, COALESCE(NULLIF(TRIM(p_notes), ''), 'Warehouse inspection')
    ) RETURNING id INTO v_approval_id;

    FOR v_ri IN
        SELECT * FROM public.return_items
        WHERE return_id = v_ret.id
        ORDER BY product_id NULLS LAST, id
    LOOP
        IF v_ret.status IN ('DRAFT', 'PENDING_INSPECTION') THEN
            v_open_qty := v_ri.returned_qty;
        ELSE
            v_open_qty := v_ri.pending_qty;
        END IF;

        IF v_open_qty = 0 THEN
            v_tot_good := v_tot_good + v_ri.good_qty;
            v_tot_dmg := v_tot_dmg + v_ri.damaged_qty;
            v_tot_def := v_tot_def + v_ri.defective_qty;
            v_tot_pend := v_tot_pend + v_ri.pending_qty;
            v_tot_rej := v_tot_rej + v_ri.rejected_qty;
            v_tot_added := v_tot_added + v_ri.approved_good_qty;
            v_tot_val := v_tot_val + v_ri.eligible_line_value;
            CONTINUE;
        END IF;

        IF p_decision = 'REJECT_ALL' THEN
            v_good_add := 0;
            v_dmg_add := 0;
            v_def_add := 0;
            v_pend_rem := 0;
            v_rej_add := v_open_qty;
        ELSE
            SELECT
                GREATEST(0, COALESCE((elem ->> 'good_qty')::INTEGER, 0)) AS good_qty,
                GREATEST(0, COALESCE((elem ->> 'damaged_qty')::INTEGER, 0)) AS damaged_qty,
                GREATEST(0, COALESCE((elem ->> 'defective_qty')::INTEGER, 0)) AS defective_qty,
                GREATEST(0, COALESCE((elem ->> 'pending_qty')::INTEGER, 0)) AS pending_qty,
                GREATEST(0, COALESCE((elem ->> 'rejected_qty')::INTEGER, 0)) AS rejected_qty
            INTO v_elem
            FROM jsonb_array_elements(COALESCE(p_items, '[]'::JSONB)) AS elem
            WHERE (elem ->> 'return_item_id')::UUID = v_ri.id
            LIMIT 1;

            IF NOT FOUND THEN
                v_good_add := 0;
                v_dmg_add := 0;
                v_def_add := 0;
                v_pend_rem := v_open_qty;
                v_rej_add := 0;
            ELSE
                v_good_add := v_elem.good_qty;
                v_dmg_add := v_elem.damaged_qty;
                v_def_add := v_elem.defective_qty;
                v_pend_rem := v_elem.pending_qty;
                v_rej_add := v_elem.rejected_qty;
            END IF;
        END IF;

        IF (v_good_add + v_dmg_add + v_def_add + v_pend_rem + v_rej_add) <> v_open_qty THEN
            RAISE EXCEPTION 'Inspected breakdown for "%" must equal open quantity (%).', v_ri.product_name_snapshot, v_open_qty;
        END IF;

        IF v_ret.status IN ('DRAFT', 'PENDING_INSPECTION') THEN
            v_new_good := v_good_add;
            v_new_approved_good := v_good_add;
            v_new_dmg := v_dmg_add;
            v_new_def := v_def_add;
            v_new_pend := v_pend_rem;
            v_new_rej := v_rej_add;
        ELSE
            v_new_good := v_ri.good_qty + v_good_add;
            v_new_approved_good := v_ri.approved_good_qty + v_good_add;
            v_new_dmg := v_ri.damaged_qty + v_dmg_add;
            v_new_def := v_ri.defective_qty + v_def_add;
            v_new_pend := v_pend_rem;
            v_new_rej := v_ri.rejected_qty + v_rej_add;
        END IF;

        IF v_good_add > 0 AND v_ri.product_id IS NOT NULL THEN
            SELECT * INTO v_prod FROM public.products WHERE id = v_ri.product_id FOR UPDATE;
            IF NOT FOUND THEN RAISE EXCEPTION 'Product "%" not found.', v_ri.product_name_snapshot; END IF;
            v_new_stock := v_prod.current_stock + v_good_add;
            UPDATE public.products SET current_stock = v_new_stock WHERE id = v_prod.id;

            INSERT INTO public.stock_movements (
                product_id, movement_type, quantity_change, stock_before, stock_after,
                reference_type, reference_id, reference_no, notes, created_by
            ) VALUES (
                v_prod.id,
                CASE WHEN v_ret.return_type = 'SALESPERSON' THEN 'SALESPERSON_RETURN' ELSE 'CUSTOMER_RETURN' END,
                v_good_add,
                v_prod.current_stock,
                v_new_stock,
                CASE WHEN v_ret.return_type = 'SALESPERSON' THEN 'SALESPERSON_RETURN' ELSE 'CUSTOMER_RETURN' END,
                v_approval_id,
                v_ret.return_no,
                CASE WHEN v_ret.return_type = 'SALESPERSON'
                    THEN 'Salesperson Return Inspected & Accepted (+Good): ' || v_ret.salesperson_name_snapshot
                    ELSE 'Customer Return Inspected & Accepted (+Good): ' || v_ret.customer_name_snapshot
                END,
                auth.uid()
            );
            v_batch_good_added := v_batch_good_added + v_good_add;
        END IF;

        v_new_line_val := CASE WHEN v_ret.return_type = 'CUSTOMER'
            THEN ROUND(v_ri.unit_net_price * (v_new_approved_good + v_new_dmg + v_new_def), 2)
            ELSE 0
        END;
        IF v_ret.return_type = 'SALESPERSON' AND (v_good_add + v_dmg_add + v_def_add) > 0 AND v_ri.product_id IS NOT NULL AND v_ret.salesperson_id IS NOT NULL THEN
            UPDATE public.salesperson_product_stock
            SET available_quantity = GREATEST(0, available_quantity - (v_good_add + v_dmg_add + v_def_add))
            WHERE salesperson_id = v_ret.salesperson_id AND product_id = v_ri.product_id;
        END IF;

        UPDATE public.return_items
        SET good_qty = v_new_good,
            approved_good_qty = v_new_approved_good,
            damaged_qty = v_new_dmg,
            defective_qty = v_new_def,
            pending_qty = v_new_pend,
            rejected_qty = v_new_rej,
            eligible_line_value = v_new_line_val
        WHERE id = v_ri.id;

        v_tot_good := v_tot_good + v_new_good;
        v_tot_dmg := v_tot_dmg + v_new_dmg;
        v_tot_def := v_tot_def + v_new_def;
        v_tot_pend := v_tot_pend + v_new_pend;
        v_tot_rej := v_tot_rej + v_new_rej;
        v_tot_added := v_tot_added + v_new_approved_good;
        v_tot_val := v_tot_val + v_new_line_val;
    END LOOP;

    IF v_tot_pend > 0 AND (v_tot_good + v_tot_dmg + v_tot_def + v_tot_rej) = 0 THEN
        v_new_status := 'PENDING_INSPECTION';
        v_action_type := 'SUBMITTED_PENDING';
    ELSIF v_tot_pend > 0 OR (v_tot_rej > 0 AND (v_tot_good + v_tot_dmg + v_tot_def) > 0) THEN
        v_new_status := 'PARTIALLY_APPROVED';
        v_action_type := 'PARTIALLY_APPROVED';
    ELSIF (v_tot_good + v_tot_dmg + v_tot_def) = 0 AND v_tot_rej > 0 THEN
        v_new_status := 'REJECTED';
        v_action_type := 'REJECTED';
    ELSE
        v_new_status := 'APPROVED';
        v_action_type := CASE WHEN v_ret.status = 'PARTIALLY_APPROVED' THEN 'PENDING_RESOLVED' ELSE 'APPROVED' END;
    END IF;

    UPDATE public.returns
    SET status = v_new_status,
        total_good_qty = v_tot_good,
        total_damaged_qty = v_tot_dmg,
        total_defective_qty = v_tot_def,
        total_pending_qty = v_tot_pend,
        total_rejected_qty = v_tot_rej,
        approved_stock_added_qty = v_tot_added,
        eligible_return_value = v_tot_val,
        approved_by = auth.uid(),
        approved_by_name = v_actor,
        approved_at = NOW()
    WHERE id = v_ret.id;

    UPDATE public.return_approvals
    SET action_type = v_action_type,
        good_qty_added = v_batch_good_added,
        damaged_qty = v_tot_dmg,
        defective_qty = v_tot_def,
        pending_qty_remaining = v_tot_pend,
        rejected_qty = v_tot_rej
    WHERE id = v_approval_id;

    RETURN jsonb_build_object(
        'return_id', v_ret.id,
        'return_no', v_ret.return_no,
        'status', v_new_status,
        'good_qty_added', v_batch_good_added,
        'approved_stock_added_qty', v_tot_added
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_cancel_return(
    p_return_id UUID,
    p_reason TEXT,
    p_actor_name TEXT DEFAULT 'Owner'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ret public.returns%ROWTYPE;
    v_clean_reason TEXT;
    v_actor TEXT;
    v_ri RECORD;
    v_prod public.products%ROWTYPE;
    v_new_stock INTEGER;
    v_reversed_total INTEGER := 0;
BEGIN
    IF NOT public.can_cancel_invoice() THEN
        RAISE EXCEPTION 'Unauthorized: only authorized users can cancel returns.';
    END IF;
    v_clean_reason := TRIM(COALESCE(p_reason, ''));
    IF v_clean_reason = '' THEN
        RAISE EXCEPTION 'A cancellation reason is required.';
    END IF;
    v_actor := COALESCE(NULLIF(TRIM(p_actor_name), ''), 'Owner');

    SELECT * INTO v_ret FROM public.returns WHERE id = p_return_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Return record not found.'; END IF;
    IF NOT (
        (v_ret.return_type = 'SALESPERSON' AND public.has_module_perm('salesperson-returns', 'delete'))
        OR (v_ret.return_type = 'CUSTOMER' AND public.has_module_perm('customer-returns', 'delete'))
    ) THEN
        RAISE EXCEPTION 'Permission denied: Returns Delete/Cancel permission required.';
    END IF;
    IF v_ret.status = 'CANCELLED' THEN
        RAISE EXCEPTION 'Return % is already cancelled. Stock cannot be reversed twice.', v_ret.return_no;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.customer_return_settlements
        WHERE return_id = p_return_id AND settlement_type IN ('REFUND', 'CREDIT_NOTE') AND amount > 0
    ) THEN
        RAISE EXCEPTION 'Cannot cancel return %: customer refund or credit note settlement already recorded.', v_ret.return_no;
    END IF;

    FOR v_ri IN
        SELECT product_id, product_code_snapshot, product_name_snapshot, SUM(approved_good_qty)::INTEGER AS qty_to_reverse
        FROM public.return_items
        WHERE return_id = p_return_id AND approved_good_qty > 0 AND product_id IS NOT NULL
        GROUP BY product_id, product_code_snapshot, product_name_snapshot
        ORDER BY product_id
    LOOP
        SELECT * INTO v_prod FROM public.products WHERE id = v_ri.product_id FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Product "%" no longer exists.', v_ri.product_name_snapshot;
        END IF;
        IF v_prod.current_stock < v_ri.qty_to_reverse THEN
            RAISE EXCEPTION 'Cannot cancel return %: available stock for "%" (%) is %, which is less than the % good units added by this return (already issued/sold in another transaction).',
                v_ret.return_no, v_prod.name, v_prod.product_code, v_prod.current_stock, v_ri.qty_to_reverse;
        END IF;

        v_new_stock := v_prod.current_stock - v_ri.qty_to_reverse;
        UPDATE public.products SET current_stock = v_new_stock WHERE id = v_prod.id;

        INSERT INTO public.stock_movements (
            product_id, movement_type, quantity_change, stock_before, stock_after,
            reference_type, reference_id, reference_no, notes, created_by
        ) VALUES (
            v_prod.id, 'RETURN_CANCELLATION', -v_ri.qty_to_reverse, v_prod.current_stock, v_new_stock,
            'RETURN_CANCELLATION', v_ret.id, v_ret.return_no,
            'Return cancelled: ' || v_clean_reason, auth.uid()
        );

        v_reversed_total := v_reversed_total + v_ri.qty_to_reverse;
    END LOOP;

    IF v_ret.return_type = 'SALESPERSON' AND v_ret.salesperson_id IS NOT NULL THEN
        FOR v_ri IN
            SELECT product_id, SUM(approved_good_qty + damaged_qty + defective_qty)::INTEGER AS sp_qty
            FROM public.return_items
            WHERE return_id = p_return_id AND product_id IS NOT NULL
              AND (approved_good_qty + damaged_qty + defective_qty) > 0
            GROUP BY product_id
        LOOP
            INSERT INTO public.salesperson_product_stock (salesperson_id, product_id, available_quantity)
            VALUES (v_ret.salesperson_id, v_ri.product_id, v_ri.sp_qty)
            ON CONFLICT (salesperson_id, product_id) DO UPDATE
                SET available_quantity = public.salesperson_product_stock.available_quantity + EXCLUDED.available_quantity;
        END LOOP;
    END IF;

    UPDATE public.returns
    SET status = 'CANCELLED',
        reversed_stock_qty = v_reversed_total,
        cancelled_by = auth.uid(),
        cancelled_by_name = v_actor,
        cancelled_at = NOW(),
        cancellation_reason = v_clean_reason
    WHERE id = p_return_id;

    INSERT INTO public.return_approvals (
        return_id, action_type, good_qty_added, acted_by, acted_by_name, notes
    ) VALUES (
        v_ret.id, 'CANCELLED', -v_reversed_total, auth.uid(), v_actor, 'Cancelled: ' || v_clean_reason
    );

    RETURN jsonb_build_object(
        'return_id', v_ret.id,
        'return_no', v_ret.return_no,
        'status', 'CANCELLED',
        'reversed_stock_qty', v_reversed_total
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_record_customer_return_settlement(
    p_return_id UUID,
    p_settlement_type TEXT,
    p_amount NUMERIC DEFAULT 0,
    p_exchange_reference TEXT DEFAULT '',
    p_notes TEXT DEFAULT '',
    p_actor_name TEXT DEFAULT 'Owner',
    p_idempotency_key UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_existing public.customer_return_settlements%ROWTYPE;
    v_ret public.returns%ROWTYPE;
    v_settled_so_far NUMERIC(14,2) := 0;
    v_remaining_eligible NUMERIC(14,2) := 0;
    v_clean_amt NUMERIC(14,2);
    v_prefix TEXT;
    v_settlement_no TEXT;
    v_settlement_id UUID;
    v_actor TEXT;
BEGIN
    IF NOT public.has_module_perm('customer-returns', 'edit') THEN
        RAISE EXCEPTION 'Permission denied: Customer Returns Edit permission required for settlements.';
    END IF;
    IF p_settlement_type NOT IN ('REFUND', 'CREDIT_NOTE', 'EXCHANGE', 'NO_REFUND') THEN
        RAISE EXCEPTION 'Invalid settlement type.';
    END IF;
    v_actor := COALESCE(NULLIF(TRIM(p_actor_name), ''), 'Owner');

    IF p_idempotency_key IS NOT NULL THEN
        SELECT * INTO v_existing FROM public.customer_return_settlements WHERE idempotency_key = p_idempotency_key;
        IF FOUND THEN
            RETURN jsonb_build_object(
                'settlement_id', v_existing.id,
                'settlement_no', v_existing.settlement_no,
                'deduplicated', TRUE
            );
        END IF;
    END IF;

    SELECT * INTO v_ret FROM public.returns WHERE id = p_return_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Return record not found.'; END IF;
    IF v_ret.return_type <> 'CUSTOMER' THEN
        RAISE EXCEPTION 'Refunds / Credit Notes apply only to Customer Returns.';
    END IF;
    IF v_ret.status NOT IN ('APPROVED', 'PARTIALLY_APPROVED') THEN
        RAISE EXCEPTION 'Return % must be Approved or Partially Approved before issuing a refund or credit note.', v_ret.return_no;
    END IF;

    v_clean_amt := ROUND(COALESCE(p_amount, 0), 2);
    IF p_settlement_type IN ('REFUND', 'CREDIT_NOTE') AND v_clean_amt <= 0 THEN
        RAISE EXCEPTION 'Refund / Credit Note amount must be greater than zero.';
    END IF;
    IF v_clean_amt < 0 THEN
        RAISE EXCEPTION 'Amount cannot be negative.';
    END IF;

    SELECT COALESCE(SUM(amount), 0) INTO v_settled_so_far
    FROM public.customer_return_settlements
    WHERE return_id = p_return_id;

    v_remaining_eligible := GREATEST(0, ROUND(v_ret.eligible_return_value - v_settled_so_far, 2));
    IF p_settlement_type IN ('REFUND', 'CREDIT_NOTE') AND v_clean_amt > v_remaining_eligible THEN
        RAISE EXCEPTION 'Amount (%) exceeds remaining eligible returned value (%).', v_clean_amt, v_remaining_eligible;
    END IF;

    v_prefix := CASE p_settlement_type
        WHEN 'CREDIT_NOTE' THEN 'CN'
        WHEN 'REFUND' THEN 'RF'
        WHEN 'EXCHANGE' THEN 'EX'
        ELSE 'NR'
    END;
    v_settlement_no := public.next_tx_code('public.customer_return_settlements', 'settlement_no', v_prefix);

    INSERT INTO public.customer_return_settlements (
        settlement_no, idempotency_key, return_id, invoice_id, invoice_no_snapshot,
        customer_id, customer_name_snapshot, settlement_type, amount,
        exchange_reference, notes, issued_by, issued_by_name
    ) VALUES (
        v_settlement_no, p_idempotency_key, v_ret.id, v_ret.customer_invoice_id, v_ret.invoice_no_snapshot,
        v_ret.customer_id, v_ret.customer_name_snapshot, p_settlement_type,
        CASE WHEN p_settlement_type IN ('REFUND', 'CREDIT_NOTE') THEN v_clean_amt ELSE 0 END,
        COALESCE(TRIM(p_exchange_reference), ''), COALESCE(TRIM(p_notes), ''), auth.uid(), v_actor
    ) RETURNING id INTO v_settlement_id;

    RETURN jsonb_build_object(
        'settlement_id', v_settlement_id,
        'settlement_no', v_settlement_no,
        'amount', CASE WHEN p_settlement_type IN ('REFUND', 'CREDIT_NOTE') THEN v_clean_amt ELSE 0 END
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_inspect_return(UUID, JSONB, TEXT, TEXT, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_cancel_return(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_record_customer_return_settlement(UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 11. ENABLE SUPABASE REALTIME FOR LIVE CROSS-DEVICE SYNCHRONIZATION
-- ----------------------------------------------------------------------------
ALTER TABLE public.products REPLICA IDENTITY FULL;
ALTER TABLE public.categories REPLICA IDENTITY FULL;
ALTER TABLE public.customers REPLICA IDENTITY FULL;
ALTER TABLE public.salespeople REPLICA IDENTITY FULL;
ALTER TABLE public.customer_invoices REPLICA IDENTITY FULL;
ALTER TABLE public.invoice_cancellations REPLICA IDENTITY FULL;
ALTER TABLE public.stock_reversals REPLICA IDENTITY FULL;
ALTER TABLE public.factory_dispatches REPLICA IDENTITY FULL;
ALTER TABLE public.salesperson_dispatches REPLICA IDENTITY FULL;
ALTER TABLE public.salesperson_product_stock REPLICA IDENTITY FULL;
ALTER TABLE public.stock_movements REPLICA IDENTITY FULL;
ALTER TABLE public.company_settings REPLICA IDENTITY FULL;
ALTER TABLE public.returns REPLICA IDENTITY FULL;
ALTER TABLE public.return_items REPLICA IDENTITY FULL;
ALTER TABLE public.return_approvals REPLICA IDENTITY FULL;
ALTER TABLE public.customer_return_settlements REPLICA IDENTITY FULL;

DO $$
DECLARE
    t TEXT;
    realtime_tables TEXT[] := ARRAY[
        'company_settings',
        'categories',
        'products',
        'product_duplicate_reviews',
        'opening_stocks',
        'stock_adjustments',
        'stock_movements',
        'customers',
        'salespeople',
        'factory_dispatches',
        'factory_dispatch_items',
        'customer_invoices',
        'invoice_items',
        'invoice_cancellations',
        'stock_reversals',
        'salesperson_dispatches',
        'dispatch_items',
        'salesperson_product_stock',
        'returns',
        'return_items',
        'return_approvals',
        'customer_return_settlements',
        'user_profiles'
    ];
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        FOREACH t IN ARRAY realtime_tables
        LOOP
            IF NOT EXISTS (
                SELECT 1 FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime'
                  AND schemaname = 'public'
                  AND tablename = t
            ) THEN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
            END IF;
        END LOOP;
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 12. SEED CATEGORIES + MASTER PRODUCTS + CURRENT STOCKS (NON-DESTRUCTIVE)
-- ----------------------------------------------------------------------------
INSERT INTO public.categories (name, description, sort_order) VALUES
    ('EX', 'Exercise Books (EX series)', 1),
    ('CR', 'Composition / CR Books (CR series)', 2),
    ('PR', 'Practical / Primary Ruling Books (PR series)', 3),
    ('DR', 'Drawing Books (DR series)', 4),
    ('BD', 'Book Binding / BD Books (BD series)', 5),
    ('B5', 'B5 Size Books (B5 series)', 6),
    ('Graph Books', 'Graph Books', 7),
    ('Science Books', 'Science Books', 8),
    ('Other Products', 'Other Stationery & Products', 9),
    ('Paper & Sheets', 'Paper, Boards, Covers & Laminates', 10),
    ('Files & Stationery', 'Files, Folders & Display Files', 11),
    ('Daybooks & Ledgers', 'Daybooks & Ledger Books', 12)
ON CONFLICT (name) DO NOTHING;

DO $$
DECLARE
    v_cat_id UUID;
    v_prod_id UUID;
    v_code_to_use TEXT;
    v_rec RECORD;
BEGIN
    -- Keep product code sequence safely above any existing ABI-xxx code before seeding
    PERFORM setval('public.seq_product_code', GREATEST(230, COALESCE((SELECT MAX(substring(product_code FROM '\d+')::INTEGER) + 1 FROM public.products WHERE product_code ~ '^ABI-\d+$'), 230)), false);

    FOR v_rec IN
        SELECT * FROM (VALUES
            ('ABI-001', 'EX 40P =', 'EX', 65.00::NUMERIC(12,2), FALSE, 4760, 4760, TRUE, 1500, 'Stock of (Sat) - Page 1'),
            ('ABI-002', 'EX 40P #', 'EX', 65.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1'),
            ('ABI-003', 'EX 80P =', 'EX', 85.00::NUMERIC(12,2), FALSE, 3968, 3968, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 85 tier)'),
            ('ABI-004', 'EX 80P #', 'EX', 85.00::NUMERIC(12,2), FALSE, 1924, 1924, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 85 tier)'),
            ('ABI-005', 'EX 120P =', 'EX', 145.00::NUMERIC(12,2), FALSE, 4444, 4444, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 145 tier)'),
            ('ABI-006', 'EX 120P #', 'EX', 145.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 145 tier)'),
            ('ABI-007', 'EX 160P =', 'EX', 195.00::NUMERIC(12,2), FALSE, 4207, 4207, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 195 tier)'),
            ('ABI-008', 'EX 160P = ST', 'EX', 195.00::NUMERIC(12,2), FALSE, 400, 400, TRUE, 1500, 'Stock of (Sat) - Page 1'),
            ('ABI-009', 'EX 160P #', 'EX', 195.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 195 tier)'),
            ('ABI-010', 'EX 200P =', 'EX', 220.00::NUMERIC(12,2), FALSE, 5721, 5721, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 220 tier)'),
            ('ABI-011', 'EX 200P #', 'EX', 220.00::NUMERIC(12,2), FALSE, 3149, 3149, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 220 tier)'),
            ('ABI-012', 'EX 400P =', 'EX', 440.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 440 tier)'),
            ('ABI-013', 'EX 400P #', 'EX', 440.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 440 tier)'),
            ('ABI-014', 'CR 40P =', 'CR', 135.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 135 tier)'),
            ('ABI-015', 'CR 40P #', 'CR', 135.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 135 tier)'),
            ('ABI-016', 'CR 80P =', 'CR', 180.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 180 tier)'),
            ('ABI-017', 'CR 80P #', 'CR', 180.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 180 tier)'),
            ('ABI-018', 'CR 120P =', 'CR', 270.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 270 tier)'),
            ('ABI-019', 'CR 120P #', 'CR', 270.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 270 tier)'),
            ('ABI-020', 'CR 160P =', 'CR', 370.00::NUMERIC(12,2), FALSE, 1091, 1091, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 370 tier)'),
            ('ABI-021', 'CR 160P #', 'CR', 370.00::NUMERIC(12,2), FALSE, 405, 405, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 370 tier)'),
            ('ABI-022', 'CR 200P =', 'CR', 470.00::NUMERIC(12,2), FALSE, 945, 945, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 470 tier)'),
            ('ABI-023', 'CR 200P #', 'CR', 470.00::NUMERIC(12,2), FALSE, 280, 280, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 470 tier)'),
            ('ABI-024', 'CR 400P =', 'CR', 890.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 890 tier)'),
            ('ABI-025', 'CR 400P #', 'CR', 890.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 890 tier)'),
            ('ABI-026', 'B5 80P =', 'B5', 145.00::NUMERIC(12,2), FALSE, 450, 450, TRUE, 1500, 'Stock of (Sat) - Page 1'),
            ('ABI-027', 'B5 80P #', 'B5', 145.00::NUMERIC(12,2), FALSE, 250, 250, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-028', 'B5 120P =', 'B5', 220.00::NUMERIC(12,2), FALSE, 306, 306, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-029', 'B5 120P #', 'B5', 220.00::NUMERIC(12,2), FALSE, 800, 800, TRUE, 1500, 'Stock of (Sat) - Page 2 (Rs. 220 retail)'),
            ('ABI-030', 'B5 160P =', 'B5', 295.00::NUMERIC(12,2), FALSE, 482, 482, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-031', 'B5 160P #', 'B5', 295.00::NUMERIC(12,2), FALSE, 30, 30, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-032', 'B5 200P =', 'B5', 340.00::NUMERIC(12,2), FALSE, 240, 240, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-033', 'PR 80P O', 'PR', 95.00::NUMERIC(12,2), FALSE, 3400, 3400, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-034', 'PR 80P N/J', 'PR', 95.00::NUMERIC(12,2), FALSE, 680, 680, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-035', 'PR 80P M', 'PR', 95.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-036', 'PR 120P 1"□', 'PR', 165.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-037', 'PR 120P ½"□', 'PR', 165.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-038', 'PR 120P ≡', 'PR', 165.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-039', 'PR 120P O', 'PR', 165.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-040', 'PR 120P N/J', 'PR', 165.00::NUMERIC(12,2), FALSE, 405, 405, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-041', 'PR 120P M', 'PR', 165.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-042', 'PR 160P 1"□', 'PR', 220.00::NUMERIC(12,2), FALSE, 20, 20, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-043', 'PR 160P ½"□', 'PR', 220.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-044', 'PR 160P ≡', 'PR', 220.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-045', 'PR 160P O', 'PR', 220.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-046', 'PR 160P N/J', 'PR', 220.00::NUMERIC(12,2), FALSE, 12, 12, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-047', 'PR 160P M', 'PR', 220.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-048', 'PR 200P 1"□', 'PR', 240.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-049', 'PR 200P ½"□', 'PR', 240.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-050', 'PR 200P ≡', 'PR', 240.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-051', 'PR 200P O', 'PR', 240.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-052', 'PR 200P N/J', 'PR', 240.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-053', 'PR 200P M', 'PR', 240.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-054', 'BD 40P', 'BD', 130.00::NUMERIC(12,2), FALSE, 1950, 1950, TRUE, 1500, 'Stock of (Sat) - Page 1'),
            ('ABI-055', 'BD 80P', 'BD', 340.00::NUMERIC(12,2), FALSE, 1150, 1150, TRUE, 1500, 'Stock of (Sat) - Page 1'),
            ('ABI-056', 'B5 120P 1"□', 'B5', 245.00::NUMERIC(12,2), FALSE, 200, 200, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-057', 'B5 80P O', 'B5', 165.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-058', 'B5 120P O', 'B5', 245.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-059', 'CR 80P O', 'CR', 190.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1'),
            ('ABI-060', 'B5 200P #', 'B5', 340.00::NUMERIC(12,2), FALSE, 30, 30, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-061', 'B5 120P ½"□', 'B5', 245.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-062', 'B5 120P ≡', 'B5', 245.00::NUMERIC(12,2), FALSE, 35, 35, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-063', 'DR 40P', 'DR', 140.00::NUMERIC(12,2), FALSE, 345, 345, TRUE, 1500, 'Stock of (Sat) - Page 1'),
            ('ABI-064', 'DR 80P', 'DR', 240.00::NUMERIC(12,2), FALSE, 1860, 1860, TRUE, 1500, 'Stock of (Sat) - Page 1'),
            ('ABI-065', 'DR 120P', 'DR', 340.00::NUMERIC(12,2), FALSE, 135, 135, TRUE, 1500, 'Stock of (Sat) - Page 1'),
            ('ABI-066', 'PR 80P 1"□', 'PR', 95.00::NUMERIC(12,2), FALSE, 288, 288, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-067', 'PR 80P ½"□', 'PR', 95.00::NUMERIC(12,2), FALSE, 810, 810, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-068', 'PR 80P ≡', 'PR', 95.00::NUMERIC(12,2), FALSE, 1715, 1715, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-069', 'EX 80P =', 'EX', 95.00::NUMERIC(12,2), FALSE, 365, 365, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 95 tier)'),
            ('ABI-070', 'EX 80P #', 'EX', 95.00::NUMERIC(12,2), FALSE, 1178, 1178, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 95 tier)'),
            ('ABI-071', 'EX 120P =', 'EX', 165.00::NUMERIC(12,2), FALSE, 4815, 4815, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 165 tier)'),
            ('ABI-072', 'EX 120P #', 'EX', 165.00::NUMERIC(12,2), FALSE, 720, 720, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 165 tier)'),
            ('ABI-073', 'EX 160P =', 'EX', 220.00::NUMERIC(12,2), FALSE, 722, 722, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 220 tier)'),
            ('ABI-074', 'EX 160P #', 'EX', 220.00::NUMERIC(12,2), FALSE, 360, 360, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 220 tier)'),
            ('ABI-075', 'EX 200P =', 'EX', 240.00::NUMERIC(12,2), FALSE, 1032, 1032, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 240 tier)'),
            ('ABI-076', 'EX 200P #', 'EX', 240.00::NUMERIC(12,2), FALSE, 1292, 1292, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 240 tier)'),
            ('ABI-077', 'EX 400P =', 'EX', 480.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 480 tier)'),
            ('ABI-078', 'EX 400P #', 'EX', 480.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 480 tier)'),
            ('ABI-079', 'CR 40P =', 'CR', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Missing price - manual entry required)'),
            ('ABI-080', 'CR 40P #', 'CR', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Missing price - manual entry required)'),
            ('ABI-081', 'CR 80P =', 'CR', 190.00::NUMERIC(12,2), FALSE, 3044, 3044, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 190 tier)'),
            ('ABI-082', 'CR 80P #', 'CR', 190.00::NUMERIC(12,2), FALSE, 800, 800, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 190 tier)'),
            ('ABI-083', 'CR 120P =', 'CR', 290.00::NUMERIC(12,2), FALSE, 4992, 4992, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 290 tier)'),
            ('ABI-084', 'CR 120P #', 'CR', 290.00::NUMERIC(12,2), FALSE, 1080, 1080, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 290 tier)'),
            ('ABI-085', 'CR 160P =', 'CR', 390.00::NUMERIC(12,2), FALSE, 389, 389, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 390 tier)'),
            ('ABI-086', 'CR 160P #', 'CR', 390.00::NUMERIC(12,2), FALSE, 540, 540, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 390 tier)'),
            ('ABI-087', 'CR 200P =', 'CR', 490.00::NUMERIC(12,2), FALSE, 1492, 1492, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 490 tier)'),
            ('ABI-088', 'CR 200P #', 'CR', 490.00::NUMERIC(12,2), FALSE, 70, 70, TRUE, 1500, 'Stock of (Sat) - Page 1 (Rs. 490 tier)'),
            ('ABI-089', 'CR 400P =', 'CR', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Missing price - manual entry required)'),
            ('ABI-090', 'CR 400P #', 'CR', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1 (Missing price - manual entry required)'),
            ('ABI-091', 'CR 120P O', 'CR', 290.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1'),
            ('ABI-092', 'Graph Book 80P', 'Graph Books', 270.00::NUMERIC(12,2), FALSE, 2968, 2968, TRUE, 1500, 'Stock of (Sat) - Page 1'),
            ('ABI-093', 'Science Book 80P', 'Science Books', 270.00::NUMERIC(12,2), FALSE, 840, 840, TRUE, 1500, 'Stock of (Sat) - Page 1'),
            ('ABI-094', 'Science Book 120P', 'Science Books', 390.00::NUMERIC(12,2), FALSE, 137, 137, TRUE, 1500, 'Stock of (Sat) - Page 1'),
            ('ABI-095', 'PR 120P J', 'PR', 165.00::NUMERIC(12,2), FALSE, 200, 200, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-096', 'CR 120P ½"□', 'CR', 290.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 1'),
            ('ABI-097', 'PR 80P J', 'PR', 95.00::NUMERIC(12,2), FALSE, 1700, 1700, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-098', 'PR 160P J', 'PR', 220.00::NUMERIC(12,2), FALSE, 180, 180, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-099', 'SCRAP BOOK 40P', 'Other Products', 140.00::NUMERIC(12,2), FALSE, 985, 985, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-100', 'SL MAP BOOK', 'Other Products', 170.00::NUMERIC(12,2), FALSE, 100, 100, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-101', 'WL MAP BOOK', 'Other Products', 170.00::NUMERIC(12,2), FALSE, 50, 50, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-102', 'FN 80P =', 'Other Products', 110.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-103', 'FN 80P O', 'Other Products', 110.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-104', 'FN 160P =', 'Other Products', 220.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-105', 'FN 160P O', 'Other Products', 220.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-106', 'BILL BOOK S', 'Other Products', 150.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-107', 'BILL BOOK M', 'Other Products', 260.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-108', 'BILL BOOK L', 'Other Products', 280.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-109', 'BILL BOOK XL', 'Other Products', 490.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-110', 'BILL BOOK (C) S', 'Other Products', 230.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-111', 'BILL BOOK (C) L', 'Other Products', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2 (Missing price - manual entry required)'),
            ('ABI-112', 'PASSBOOK S', 'Other Products', 35.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            ('ABI-113', 'PASSBOOK M', 'Other Products', 70.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'Stock of (Sat) - Page 2'),
            -- Additional items from COST.pdf (Pages 1-5)
            ('ABI-114', 'PR 80P 1" Rule', 'PR', 105.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 1: 80Pages 1" Rule'),
            ('ABI-115', 'PR 80P 1/2" Rule', 'PR', 95.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 1: 80 1/2" Rule'),
            ('ABI-116', 'PR 80P 4 Rule', 'PR', 120.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 1: 80 4 Rule'),
            ('ABI-117', 'PR 160P K Jaffna Rule', 'PR', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: 160P K Jaffna Rule (Retail missing)'),
            ('ABI-118', 'PR 200P J', 'PR', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: 200P J (Retail missing)'),
            ('ABI-119', 'B5 80P =', 'B5', 165.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 80P = ORG (Rs. 165 tier)'),
            ('ABI-120', 'B5 80P #', 'B5', 165.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 80P # ORG (Rs. 165 tier)'),
            ('ABI-121', 'B5 120P =', 'B5', 245.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 120P = ORG (Rs. 245 tier)'),
            ('ABI-122', 'B5 120P #', 'B5', 245.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 120P # ORG (Rs. 245 tier)'),
            ('ABI-123', 'B5 160P =', 'B5', 320.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 160P = ORG (Rs. 320 tier)'),
            ('ABI-124', 'B5 160P #', 'B5', 320.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 160P # ORG (Rs. 320 tier)'),
            ('ABI-125', 'B5 200P =', 'B5', 370.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 200P = ORG (Rs. 370 tier)'),
            ('ABI-126', 'B5 200P #', 'B5', 370.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 200P # ORG (Rs. 370 tier)'),
            ('ABI-127', 'B5 80P 1"□', 'B5', 165.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 Practical 80P 1"□'),
            ('ABI-128', 'B5 80P ½"□', 'B5', 165.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 Practical 80P ½"□'),
            ('ABI-129', 'B5 80P J', 'B5', 165.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 Practical 80P J'),
            ('ABI-130', 'B5 80P ≡', 'B5', 145.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 Practical 80P ≡'),
            ('ABI-131', 'B5 120P J', 'B5', 245.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 Practical 120P J'),
            ('ABI-132', 'B5 160P 1"□', 'B5', 320.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 Practical 160P 1"□'),
            ('ABI-133', 'B5 160P ½"□', 'B5', 320.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 Practical 160P ½"□'),
            ('ABI-134', 'B5 160P J', 'B5', 320.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 Practical 160P J'),
            ('ABI-135', 'B5 160P ≡', 'B5', 320.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 2: B5 Practical 160P ≡'),
            ('ABI-136', 'B5 160P O', 'B5', 320.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 3: B5 160P Plain O'),
            ('ABI-137', 'CR 400P = ART BIND', 'CR', 1250.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 3: 400 Pages C.R 10 = ART BIND'),
            ('ABI-138', 'CR 160P O', 'CR', 390.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 3: 160 Pages C.R Plain'),
            ('ABI-139', 'CR 120P 1/2 #', 'CR', 295.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 3: 120 Pages C.R 1/2 #'),
            ('ABI-140', 'DR 40P', 'DR', 130.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 3: 40 Pages Drawing 70GSM (Rs. 130 tier)'),
            ('ABI-141', 'DR 80P', 'DR', 220.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 3: 80 Pages Drawing 70GSM (Rs. 220 tier)'),
            ('ABI-142', 'DR 120P', 'DR', 320.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 3: 120 Pages Drawing 70GSM (Rs. 320 tier)'),
            ('ABI-143', 'DR 160P', 'DR', 430.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 3: 160 Pages Drawing 70GSM'),
            ('ABI-144', 'BD 40P', 'BD', 190.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 3: 40 Black Pages Drawing (Rs. 190 / Cost 110)'),
            ('ABI-145', 'BD 40P (95)', 'BD', 190.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 3: 40 Black Pages Drawing (Rs. 190 / Cost 95)'),
            ('ABI-146', 'BD 120P', 'BD', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 3: 120 Black Pages Drawing (Retail missing)'),
            ('ABI-147', 'Scrap Book 20 Pages', 'Other Products', 140.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 3: Scrap Book 20 Pages'),
            ('ABI-148', 'Field Note Book (S) =', 'Other Products', 100.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Field Note Book (S) = (Rs. 100 tier)'),
            ('ABI-149', 'Field Note Book (S) O', 'Other Products', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Field Note Book (S) O (Retail missing)'),
            ('ABI-150', 'Field Note Book (S) O Araliya', 'Other Products', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Field Note Book (S) O - Araliya'),
            ('ABI-151', 'Field Note Book (L) =', 'Other Products', 240.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Field Note Book (L) = (Rs. 240 tier)'),
            ('ABI-152', 'Field Note Book (L) O', 'Other Products', 240.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Field Note Book (L) O (Rs. 240 tier)'),
            ('ABI-153', 'Passbook(L)', 'Other Products', 130.00::NUMERIC(12,2), FALSE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Passbook(L)'),
            ('ABI-154', 'Ledger 1 80Pgs', 'Daybooks & Ledgers', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Ledger 1 80Pgs (Retail missing)'),
            ('ABI-155', 'Daybook (2) No.1', 'Daybooks & Ledgers', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Daybook (2) No.1 (Retail missing)'),
            ('ABI-156', 'Daybook (3) No.1', 'Daybooks & Ledgers', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Daybook (3) No.1 (Retail missing)'),
            ('ABI-157', 'Daybook (4) No.1', 'Daybooks & Ledgers', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Daybook (4) No.1 (Retail missing)'),
            ('ABI-158', 'Daybook (5) No.1', 'Daybooks & Ledgers', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Daybook (5) No.1 (Retail missing)'),
            ('ABI-159', 'Daybook (1) EX', 'Daybooks & Ledgers', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Daybook (1) EX (Cost 120)'),
            ('ABI-160', 'Daybook (1) EX (130)', 'Daybooks & Ledgers', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Daybook (1) EX (Cost 130)'),
            ('ABI-161', 'Daybook (2) EX', 'Daybooks & Ledgers', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Daybook (2) EX (Retail missing)'),
            ('ABI-162', 'Daybook (3) EX', 'Daybooks & Ledgers', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Daybook (3) EX (Retail missing)'),
            ('ABI-163', 'Daybook (4) EX', 'Daybooks & Ledgers', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Daybook (4) EX (Retail missing)'),
            ('ABI-164', 'Daybook (5) EX', 'Daybooks & Ledgers', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Daybook (5) EX (Retail missing)'),
            ('ABI-165', 'File Cover', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs/1Pack=100'),
            ('ABI-166', 'File Folder No 1', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs/1Pack=100'),
            ('ABI-167', 'Double Clip File', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs'),
            ('ABI-168', 'File Holder', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: File Holder'),
            ('ABI-169', 'Clip Spring File', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs'),
            ('ABI-170', 'Rope For File', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1Pack=1000'),
            ('ABI-171', 'File Fastener', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: File Fastener'),
            ('ABI-172', 'Display File 10Pocket', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs'),
            ('ABI-173', 'Pocket File 20', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs'),
            ('ABI-174', 'Display File 30Pocket', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs'),
            ('ABI-175', '30 Pocket File', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs'),
            ('ABI-176', 'Display File 40Pocket', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs'),
            ('ABI-177', 'Management File', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Pcs'),
            ('ABI-178', 'Office File FC A4', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Pcs/1Pack=36'),
            ('ABI-179', 'Box File', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Pcs'),
            ('ABI-180', 'Compass File', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Pcs'),
            ('ABI-181', 'Srilanka Map', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1 Packet=100 sheets'),
            ('ABI-182', 'River Map', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1 Packet=100 sheets'),
            ('ABI-183', 'World Map', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1 Packet=100 sheets'),
            ('ABI-184', 'Graph Sheets', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1 Packet=100 sheets'),
            ('ABI-185', 'Half Sheet', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Half Sheet'),
            ('ABI-186', 'Exam Paper', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1 Packet=100 sheets'),
            ('ABI-187', 'Bill Cut Paper', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Kilo Grams'),
            ('ABI-188', 'A4 Paper 70GSM-TB', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1Pack=500Pcs'),
            ('ABI-189', 'A4 White 80GSM JK MAX', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1Pack=500Pcs'),
            ('ABI-190', 'A4 80GSM TB', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1Pack=500Pcs'),
            ('ABI-191', 'A4 Colour', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: A4 Colour'),
            ('ABI-192', 'A3 70 GSM', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1Pack=250Pcs'),
            ('ABI-193', 'Box Board', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs'),
            ('ABI-194', 'A4 Colour Board', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs/1Pack=50Pcs'),
            ('ABI-195', 'A4 Shine Board', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1Pack=100Pcs'),
            ('ABI-196', 'A4 Binding Board', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs/1Pack=50Pcs'),
            ('ABI-197', 'Binding Back Cover', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1Pack=50Pcs'),
            ('ABI-198', 'PVC Binding Cover 250mic', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1Pack=100'),
            ('ABI-199', 'A4 Transparent Sheet 150mic', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1Pack=100Pcs'),
            ('ABI-200', '200mic Transparent Sheet', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs'),
            ('ABI-201', 'Paper Binding Cover', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs/1Pack=100Pcs'),
            ('ABI-202', 'TP Binding Cover-250mic', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs/1Pack=100Pcs'),
            ('ABI-203', 'PVCBack Binding Cover', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs/1Pack=50Pcs'),
            ('ABI-204', 'Foolscape', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs/1PACK=251'),
            ('ABI-205', 'Foolscape #', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs/1PACK=250'),
            ('ABI-206', 'A4 Black Drawing Sheet', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1PACK=100'),
            ('ABI-207', 'Black Drawing Sheet', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Black Drawing Sheet'),
            ('ABI-208', 'White drawing Sheet', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: 1Pack=100sheets/no'),
            ('ABI-209', 'Oil Paper', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs/1PACK=120 (Cost 7.50)'),
            ('ABI-210', 'Oil Paper (8.00)', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 4: Pcs/1PACK=120 (Cost 8.00)'),
            ('ABI-211', 'Polythene PP Roll', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Polythene PP Roll (Cost 90)'),
            ('ABI-212', 'Polythene PP Roll (110)', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Pcs (Cost 110)'),
            ('ABI-213', 'Laminate Colour Roll', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Pcs'),
            ('ABI-214', 'Glitter Sheet', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Pcs/1Pack=50Pcs (Cost 32)'),
            ('ABI-215', 'Glitter Sheet (32.50)', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Pcs (Cost 32.50)'),
            ('ABI-216', 'Luminous Sheet', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: 1Pack=100Pcs'),
            ('ABI-217', 'Foam Sheet', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Pcs'),
            ('ABI-218', 'Book Cover Colour Sheet', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: Pcs/1Pack=100Pcs'),
            ('ABI-219', 'ID Laminating Pouch', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: 1Pack=100Pcs'),
            ('ABI-220', 'A5 Laminate', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: 1Pack=100Pcs'),
            ('ABI-221', 'A3 Laminating Pouch (2900)', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: 1Pack=100Pcs (Cost 2900)'),
            ('ABI-222', 'A4 Laminating Pouch', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: 1Pack=100'),
            ('ABI-223', 'A4 Laminate Pouch', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: A4 Laminate Pouch'),
            ('ABI-224', 'Legal Laminate', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: 1Pack=100Pcs'),
            ('ABI-225', 'A3 Laminating Pouch (4200)', 'Paper & Sheets', NULL::NUMERIC(12,2), TRUE, 0, 0, TRUE, 1500, 'COST.pdf Page 5: 1Pack=100Pcs (Cost 4200)'),
            -- Additional items from STOCK 14-12-2026.pdf
            ('ABI-226', 'EX 80P # D', 'EX', 85.00::NUMERIC(12,2), FALSE, 2720, 2720, TRUE, 1500, 'STOCK 14-12-2026.pdf Page 1'),
            ('ABI-227', 'DR 80P L', 'DR', 240.00::NUMERIC(12,2), FALSE, 254, 254, TRUE, 1500, 'STOCK 14-12-2026.pdf Page 1'),
            ('ABI-228', 'FILECOVER NO.01', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 56, 56, TRUE, 1500, 'STOCK 14-12-2026.pdf Page 2'),
            ('ABI-229', 'FILECOVER NO.02', 'Files & Stationery', NULL::NUMERIC(12,2), TRUE, 95, 95, TRUE, 1500, 'STOCK 14-12-2026.pdf Page 2')
        ) AS t(code, pname, cat_name, price, needs_price, cur_stock, open_stock, open_entered, min_stock, note)
    LOOP
        SELECT id INTO v_cat_id
        FROM public.categories
        WHERE LOWER(TRIM(name)) = LOWER(TRIM(v_rec.cat_name))
        LIMIT 1;

        IF v_cat_id IS NULL THEN
            RAISE EXCEPTION 'Category % missing before product seed.', v_rec.cat_name;
        END IF;

        -- Only insert if this exact (product_name, retail_price, needs_price_entry) SKU does not already exist
        SELECT id INTO v_prod_id
        FROM public.products p
        WHERE LOWER(TRIM(p.name)) = LOWER(TRIM(v_rec.pname))
          AND p.needs_price_entry = v_rec.needs_price
          AND (
              (p.retail_price IS NULL AND v_rec.price IS NULL)
              OR (p.retail_price IS NOT NULL AND v_rec.price IS NOT NULL AND p.retail_price = v_rec.price)
          )
        LIMIT 1;

        -- Also respect existing SKU if that ABI-xxx code already exists (e.g. edited in ERP)
        IF v_prod_id IS NULL THEN
            SELECT id INTO v_prod_id
            FROM public.products
            WHERE product_code = v_rec.code
            LIMIT 1;
        END IF;

        IF v_prod_id IS NULL THEN
            v_code_to_use := v_rec.code;
            WHILE EXISTS (SELECT 1 FROM public.products WHERE product_code = v_code_to_use) LOOP
                v_code_to_use := 'ABI-' || LPAD(NEXTVAL('public.seq_product_code')::TEXT, 3, '0');
            END LOOP;

            INSERT INTO public.products (
                product_code, name, category_id, retail_price, needs_price_entry,
                current_stock, opening_stock, opening_stock_entered, minimum_stock, source_note
            ) VALUES (
                v_code_to_use, v_rec.pname, v_cat_id, v_rec.price, v_rec.needs_price,
                v_rec.cur_stock, v_rec.open_stock, v_rec.open_entered, v_rec.min_stock, v_rec.note
            )
            RETURNING id INTO v_prod_id;

            IF v_rec.open_stock > 0 THEN
                INSERT INTO public.opening_stocks (product_id, opening_quantity, minimum_stock, entry_source)
                VALUES (v_prod_id, v_rec.open_stock, v_rec.min_stock, 'SEED')
                ON CONFLICT (product_id) DO NOTHING;

                INSERT INTO public.stock_movements (
                    product_id, movement_type, quantity_change, stock_before, stock_after,
                    reference_type, reference_id, reference_no, notes
                ) VALUES (
                    v_prod_id, 'OPENING_STOCK', v_rec.open_stock, 0, v_rec.open_stock,
                    'OPENING_STOCK', v_prod_id, v_code_to_use, 'Initial factory stock sheet entry'
                );
            END IF;
        END IF;
    END LOOP;

    -- Queue pending duplicate reviews idempotently without creating duplicate review rows
    INSERT INTO public.product_duplicate_reviews (
        product_name, retail_price, matched_product_id, first_occurrence, duplicate_occurrence, status, notes
    )
    SELECT p.name, p.retail_price, p.id, d.first_occ, d.dup_occ, 'pending',
           'Exact duplicate name and retail price found in ITEM LIST 2.pdf. Confirm merge or create separate item.'
    FROM (VALUES
        ('PR 120P ½"□', 165.00::NUMERIC(12,2), 'Page 1 Right Row 5', 'Page 1 Right Row 25'),
        ('PR 120P ≡', 165.00::NUMERIC(12,2), 'Page 1 Right Row 6', 'Page 1 Right Row 26'),
        ('PR 120P O', 165.00::NUMERIC(12,2), 'Page 1 Right Row 7', 'Page 1 Right Row 27'),
        ('PR 120P N/J', 165.00::NUMERIC(12,2), 'Page 1 Right Row 8', 'Page 1 Right Row 28'),
        ('PR 120P M', 165.00::NUMERIC(12,2), 'Page 1 Right Row 9', 'Page 1 Right Row 29'),
        ('B5 120P 1"□', 245.00::NUMERIC(12,2), 'Page 1 Right Row 24', 'Page 2 Left Row 2'),
        ('PR 120P J', 165.00::NUMERIC(12,2), 'Page 2 Right Row 5', 'Page 2 Right Row 8')
    ) AS d(pname, price, first_occ, dup_occ)
    JOIN public.products p
      ON LOWER(TRIM(p.name)) = LOWER(TRIM(d.pname))
     AND p.retail_price = d.price
    WHERE NOT EXISTS (
        SELECT 1
        FROM public.product_duplicate_reviews r
        WHERE r.matched_product_id = p.id
          AND r.duplicate_occurrence = d.dup_occ
    );

    -- Populate confirmed Units per Box only where currently NULL
    UPDATE public.products
    SET units_per_box = CASE
        WHEN name ~* '^EX\s+40P\b' THEN 280
        WHEN name ~* '^EX\s+80P\b' THEN 170
        WHEN name ~* '^EX\s+120P\b' THEN 120
        WHEN name ~* '^EX\s+160P\s*=\s*ST\b' THEN 50
        WHEN name ~* '^EX\s+160P\b' THEN 90
        WHEN name ~* '^EX\s+200P\b' THEN 76
        WHEN name ~* '^EX\s+400P\b' THEN 40
        WHEN name ~* '^CR\s+40P\b' THEN 135
        WHEN name ~* '^CR\s+80P\b' THEN 80
        WHEN name ~* '^CR\s+120P\b' THEN 60
        WHEN name ~* '^CR\s+160P\b' THEN 45
        WHEN name ~* '^CR\s+200P\b' THEN 35
        WHEN name ~* '^CR\s+400P\b' THEN 20
        WHEN name ~* '^DR\s+40P\b' THEN 115
        WHEN name ~* '^DR\s+80P\b' THEN 70
        WHEN name ~* '^DR\s+120P\b' THEN 45
        WHEN name ~* '^BD\s+40P\b' THEN 100
        WHEN name ~* '^BD\s+80P\b' THEN 50
        WHEN name ~* '^Graph\s+Book\s+80P\b' THEN 80
        WHEN name ~* '^Science\s+Book\s+80P\b' THEN 80
        WHEN name ~* '^Science\s+Book\s+120P\b' THEN 50
        WHEN name ~* '^B5\s+(80|120)P\b' THEN 50
        WHEN name ~* '^B5\s+(160|200)P\b' THEN 30
        WHEN name ~* '^PR\s+80P\b' THEN 170
        WHEN name ~* '^PR\s+120P\b' THEN 120
        WHEN name ~* '^PR\s+160P\b' THEN 90
        WHEN name ~* '^PR\s+200P\b' THEN 76
        WHEN name ~* '^(SL|WL)\s+MAP\s+BOOK\b' THEN 100
        WHEN name ~* '^FN\s+(80|160)P\b' THEN 50
        ELSE units_per_box
    END
    WHERE units_per_box IS NULL;

    -- Populate confirmed Salesperson Dispatch Cost (per piece) from COST.pdf where currently NULL
    UPDATE public.products AS p
    SET salesperson_cost = v.sp_cost
    FROM (VALUES
        -- EX PRODUCTS (23)
        ('ABI-001', 25.25::NUMERIC(12,2)),
        ('ABI-002', 25.25::NUMERIC(12,2)),
        ('ABI-003', 42.00::NUMERIC(12,2)),
        ('ABI-004', 42.00::NUMERIC(12,2)),
        ('ABI-005', 62.50::NUMERIC(12,2)),
        ('ABI-006', 62.50::NUMERIC(12,2)),
        ('ABI-007', 85.00::NUMERIC(12,2)),
        ('ABI-008', 85.00::NUMERIC(12,2)),
        ('ABI-009', 85.00::NUMERIC(12,2)),
        ('ABI-010', 95.50::NUMERIC(12,2)),
        ('ABI-011', 95.50::NUMERIC(12,2)),
        ('ABI-012', 204.50::NUMERIC(12,2)),
        ('ABI-013', 204.50::NUMERIC(12,2)),
        ('ABI-069', 42.00::NUMERIC(12,2)),
        ('ABI-070', 42.00::NUMERIC(12,2)),
        ('ABI-071', 62.50::NUMERIC(12,2)),
        ('ABI-072', 62.50::NUMERIC(12,2)),
        ('ABI-073', 85.00::NUMERIC(12,2)),
        ('ABI-074', 85.00::NUMERIC(12,2)),
        ('ABI-075', 101.75::NUMERIC(12,2)),
        ('ABI-076', 101.75::NUMERIC(12,2)),
        ('ABI-077', 204.50::NUMERIC(12,2)),
        ('ABI-078', 204.50::NUMERIC(12,2)),
        -- CR PRODUCTS (19 unambiguous from COST.pdf)
        ('ABI-014', 57.50::NUMERIC(12,2)),
        ('ABI-016', 80.00::NUMERIC(12,2)),
        ('ABI-017', 80.00::NUMERIC(12,2)),
        ('ABI-018', 125.00::NUMERIC(12,2)),
        ('ABI-019', 125.00::NUMERIC(12,2)),
        ('ABI-020', 170.00::NUMERIC(12,2)),
        ('ABI-021', 170.00::NUMERIC(12,2)),
        ('ABI-022', 192.00::NUMERIC(12,2)),
        ('ABI-023', 192.00::NUMERIC(12,2)),
        ('ABI-024', 405.00::NUMERIC(12,2)),
        ('ABI-025', 405.00::NUMERIC(12,2)),
        ('ABI-081', 80.00::NUMERIC(12,2)),
        ('ABI-083', 125.00::NUMERIC(12,2)),
        ('ABI-084', 125.00::NUMERIC(12,2)),
        ('ABI-085', 170.00::NUMERIC(12,2)),
        ('ABI-086', 170.00::NUMERIC(12,2)),
        ('ABI-087', 204.50::NUMERIC(12,2)),
        ('ABI-090', 405.00::NUMERIC(12,2)),
        ('ABI-091', 125.00::NUMERIC(12,2)),
        -- B5 PRODUCTS (13)
        ('ABI-026', 70.00::NUMERIC(12,2)),
        ('ABI-027', 70.00::NUMERIC(12,2)),
        ('ABI-028', 106.50::NUMERIC(12,2)),
        ('ABI-029', 106.50::NUMERIC(12,2)),
        ('ABI-030', 133.00::NUMERIC(12,2)),
        ('ABI-031', 133.00::NUMERIC(12,2)),
        ('ABI-032', 162.50::NUMERIC(12,2)),
        ('ABI-056', 111.00::NUMERIC(12,2)),
        ('ABI-057', 73.00::NUMERIC(12,2)),
        ('ABI-058', 111.00::NUMERIC(12,2)),
        ('ABI-060', 162.50::NUMERIC(12,2)),
        ('ABI-061', 111.00::NUMERIC(12,2)),
        ('ABI-062', 111.00::NUMERIC(12,2)),
        -- PR PRODUCTS (27)
        ('ABI-033', 42.00::NUMERIC(12,2)),
        ('ABI-034', 42.00::NUMERIC(12,2)),
        ('ABI-035', 42.00::NUMERIC(12,2)),
        ('ABI-036', 62.50::NUMERIC(12,2)),
        ('ABI-037', 62.50::NUMERIC(12,2)),
        ('ABI-038', 62.50::NUMERIC(12,2)),
        ('ABI-039', 62.50::NUMERIC(12,2)),
        ('ABI-040', 62.50::NUMERIC(12,2)),
        ('ABI-041', 62.50::NUMERIC(12,2)),
        ('ABI-042', 85.00::NUMERIC(12,2)),
        ('ABI-043', 85.00::NUMERIC(12,2)),
        ('ABI-044', 85.00::NUMERIC(12,2)),
        ('ABI-045', 85.00::NUMERIC(12,2)),
        ('ABI-046', 85.00::NUMERIC(12,2)),
        ('ABI-047', 85.00::NUMERIC(12,2)),
        ('ABI-048', 101.75::NUMERIC(12,2)),
        ('ABI-049', 101.75::NUMERIC(12,2)),
        ('ABI-050', 101.75::NUMERIC(12,2)),
        ('ABI-051', 101.75::NUMERIC(12,2)),
        ('ABI-052', 101.75::NUMERIC(12,2)),
        ('ABI-053', 101.75::NUMERIC(12,2)),
        ('ABI-066', 42.00::NUMERIC(12,2)),
        ('ABI-067', 42.00::NUMERIC(12,2)),
        ('ABI-068', 42.00::NUMERIC(12,2)),
        ('ABI-095', 62.50::NUMERIC(12,2)),
        ('ABI-097', 42.00::NUMERIC(12,2)),
        ('ABI-098', 85.00::NUMERIC(12,2)),
        -- DR PRODUCTS (3)
        ('ABI-063', 56.50::NUMERIC(12,2)),
        ('ABI-064', 108.00::NUMERIC(12,2)),
        ('ABI-065', 147.00::NUMERIC(12,2)),
        -- BD PRODUCTS (1; ABI-054 flagged due to conflicting COST.pdf rows)
        ('ABI-055', 175.00::NUMERIC(12,2)),
        -- GRAPH & SCIENCE BOOKS (3)
        ('ABI-092', 117.00::NUMERIC(12,2)),
        ('ABI-093', 117.00::NUMERIC(12,2)),
        ('ABI-094', 151.00::NUMERIC(12,2)),
        -- OTHER PRODUCTS (8)
        ('ABI-099', 80.00::NUMERIC(12,2)),
        ('ABI-100', 72.50::NUMERIC(12,2)),
        ('ABI-101', 72.50::NUMERIC(12,2)),
        ('ABI-102', 40.00::NUMERIC(12,2)),
        ('ABI-104', 80.00::NUMERIC(12,2)),
        ('ABI-105', 102.00::NUMERIC(12,2)),
        ('ABI-112', 14.50::NUMERIC(12,2)),
        ('ABI-113', 24.50::NUMERIC(12,2)),
        -- Additional COST.pdf SKUs (ABI-114..ABI-225)
        ('ABI-114', 42.00::NUMERIC(12,2)),
        ('ABI-115', 42.00::NUMERIC(12,2)),
        ('ABI-116', 42.00::NUMERIC(12,2)),
        ('ABI-117', 85.00::NUMERIC(12,2)),
        ('ABI-118', 101.75::NUMERIC(12,2)),
        ('ABI-119', 73.00::NUMERIC(12,2)),
        ('ABI-120', 73.00::NUMERIC(12,2)),
        ('ABI-121', 111.00::NUMERIC(12,2)),
        ('ABI-122', 111.00::NUMERIC(12,2)),
        ('ABI-123', 139.00::NUMERIC(12,2)),
        ('ABI-124', 139.00::NUMERIC(12,2)),
        ('ABI-125', 170.00::NUMERIC(12,2)),
        ('ABI-126', 170.00::NUMERIC(12,2)),
        ('ABI-127', 73.00::NUMERIC(12,2)),
        ('ABI-128', 73.00::NUMERIC(12,2)),
        ('ABI-129', 73.00::NUMERIC(12,2)),
        ('ABI-130', 73.00::NUMERIC(12,2)),
        ('ABI-131', 111.00::NUMERIC(12,2)),
        ('ABI-132', 175.00::NUMERIC(12,2)),
        ('ABI-133', 175.00::NUMERIC(12,2)),
        ('ABI-134', 175.00::NUMERIC(12,2)),
        ('ABI-135', 175.00::NUMERIC(12,2)),
        ('ABI-136', 175.00::NUMERIC(12,2)),
        ('ABI-137', 480.00::NUMERIC(12,2)),
        ('ABI-138', 170.00::NUMERIC(12,2)),
        ('ABI-139', 150.00::NUMERIC(12,2)),
        ('ABI-140', 56.50::NUMERIC(12,2)),
        ('ABI-141', 108.00::NUMERIC(12,2)),
        ('ABI-142', 147.00::NUMERIC(12,2)),
        ('ABI-143', 188.00::NUMERIC(12,2)),
        ('ABI-144', 110.00::NUMERIC(12,2)),
        ('ABI-145', 95.00::NUMERIC(12,2)),
        ('ABI-146', 215.00::NUMERIC(12,2)),
        ('ABI-147', 50.00::NUMERIC(12,2)),
        ('ABI-148', 40.00::NUMERIC(12,2)),
        ('ABI-149', 60.00::NUMERIC(12,2)),
        ('ABI-150', 20.00::NUMERIC(12,2)),
        ('ABI-151', 80.00::NUMERIC(12,2)),
        ('ABI-152', 102.00::NUMERIC(12,2)),
        ('ABI-153', 44.00::NUMERIC(12,2)),
        ('ABI-154', 150.00::NUMERIC(12,2)),
        ('ABI-155', 290.00::NUMERIC(12,2)),
        ('ABI-156', 390.00::NUMERIC(12,2)),
        ('ABI-157', 450.00::NUMERIC(12,2)),
        ('ABI-158', 550.00::NUMERIC(12,2)),
        ('ABI-159', 120.00::NUMERIC(12,2)),
        ('ABI-160', 130.00::NUMERIC(12,2)),
        ('ABI-161', 220.00::NUMERIC(12,2)),
        ('ABI-162', 320.00::NUMERIC(12,2)),
        ('ABI-163', 420.00::NUMERIC(12,2)),
        ('ABI-164', 520.00::NUMERIC(12,2)),
        ('ABI-165', 10.50::NUMERIC(12,2)),
        ('ABI-166', 15.00::NUMERIC(12,2)),
        ('ABI-167', 300.00::NUMERIC(12,2)),
        ('ABI-168', 350.00::NUMERIC(12,2)),
        ('ABI-169', 220.00::NUMERIC(12,2)),
        ('ABI-170', 3000.00::NUMERIC(12,2)),
        ('ABI-171', 160.00::NUMERIC(12,2)),
        ('ABI-172', 225.00::NUMERIC(12,2)),
        ('ABI-173', 290.00::NUMERIC(12,2)),
        ('ABI-174', 350.00::NUMERIC(12,2)),
        ('ABI-175', 320.00::NUMERIC(12,2)),
        ('ABI-176', 450.00::NUMERIC(12,2)),
        ('ABI-177', 75.00::NUMERIC(12,2)),
        ('ABI-178', 70.00::NUMERIC(12,2)),
        ('ABI-179', 330.00::NUMERIC(12,2)),
        ('ABI-180', 200.00::NUMERIC(12,2)),
        ('ABI-181', 160.00::NUMERIC(12,2)),
        ('ABI-182', 160.00::NUMERIC(12,2)),
        ('ABI-183', 160.00::NUMERIC(12,2)),
        ('ABI-184', 160.00::NUMERIC(12,2)),
        ('ABI-185', 80.00::NUMERIC(12,2)),
        ('ABI-186', 160.00::NUMERIC(12,2)),
        ('ABI-187', 200.00::NUMERIC(12,2)),
        ('ABI-188', 900.00::NUMERIC(12,2)),
        ('ABI-189', 1025.00::NUMERIC(12,2)),
        ('ABI-190', 1000.00::NUMERIC(12,2)),
        ('ABI-191', 4.50::NUMERIC(12,2)),
        ('ABI-192', 3.00::NUMERIC(12,2)),
        ('ABI-193', 45.00::NUMERIC(12,2)),
        ('ABI-194', 12.00::NUMERIC(12,2)),
        ('ABI-195', 2000.00::NUMERIC(12,2)),
        ('ABI-196', 34.00::NUMERIC(12,2)),
        ('ABI-197', 1500.00::NUMERIC(12,2)),
        ('ABI-198', 2000.00::NUMERIC(12,2)),
        ('ABI-199', 1400.00::NUMERIC(12,2)),
        ('ABI-200', 2000.00::NUMERIC(12,2)),
        ('ABI-201', 12.00::NUMERIC(12,2)),
        ('ABI-202', 20.00::NUMERIC(12,2)),
        ('ABI-203', 15.00::NUMERIC(12,2)),
        ('ABI-204', 2.95::NUMERIC(12,2)),
        ('ABI-205', 3.50::NUMERIC(12,2)),
        ('ABI-206', 400.00::NUMERIC(12,2)),
        ('ABI-207', 21.00::NUMERIC(12,2)),
        ('ABI-208', 14.00::NUMERIC(12,2)),
        ('ABI-209', 7.50::NUMERIC(12,2)),
        ('ABI-210', 8.00::NUMERIC(12,2)),
        ('ABI-211', 90.00::NUMERIC(12,2)),
        ('ABI-212', 110.00::NUMERIC(12,2)),
        ('ABI-213', 140.00::NUMERIC(12,2)),
        ('ABI-214', 32.00::NUMERIC(12,2)),
        ('ABI-215', 32.50::NUMERIC(12,2)),
        ('ABI-216', 1500.00::NUMERIC(12,2)),
        ('ABI-217', 20.00::NUMERIC(12,2)),
        ('ABI-218', 70.00::NUMERIC(12,2)),
        ('ABI-219', 660.00::NUMERIC(12,2)),
        ('ABI-220', 900.00::NUMERIC(12,2)),
        ('ABI-221', 2900.00::NUMERIC(12,2)),
        ('ABI-222', 1400.00::NUMERIC(12,2)),
        ('ABI-223', 1400.00::NUMERIC(12,2)),
        ('ABI-224', 2000.00::NUMERIC(12,2)),
        ('ABI-225', 4200.00::NUMERIC(12,2))
    ) AS v(pcode, sp_cost)
    WHERE p.product_code = v.pcode
      AND p.salesperson_cost IS NULL;

    PERFORM setval('public.seq_product_code', GREATEST(230, COALESCE((SELECT MAX(substring(product_code FROM '\d+')::INTEGER) + 1 FROM public.products WHERE product_code ~ '^ABI-\d+$'), 230)), false);

    -- Backfill salesperson_product_stock once if empty from active manual dispatches minus returns/salesperson-stock invoices
    IF NOT EXISTS (SELECT 1 FROM public.salesperson_product_stock) THEN
        INSERT INTO public.salesperson_product_stock (salesperson_id, product_id, available_quantity)
        SELECT
            d.salesperson_id,
            d.product_id,
            GREATEST(0, d.issued_qty - COALESCE(ret.ret_qty, 0) - COALESCE(inv.sold_qty, 0))::INTEGER AS avail_qty
        FROM (
            SELECT sd.salesperson_id, di.product_id, SUM(di.quantity)::INTEGER AS issued_qty
            FROM public.dispatch_items di
            JOIN public.salesperson_dispatches sd ON sd.id = di.dispatch_id
            WHERE sd.salesperson_id IS NOT NULL
              AND di.product_id IS NOT NULL
              AND sd.status = 'ACTIVE'
              AND sd.dispatch_source = 'MANUAL'
            GROUP BY sd.salesperson_id, di.product_id
        ) d
        LEFT JOIN (
            SELECT r.salesperson_id, ri.product_id, SUM(ri.approved_good_qty + ri.damaged_qty + ri.defective_qty)::INTEGER AS ret_qty
            FROM public.return_items ri
            JOIN public.returns r ON r.id = ri.return_id
            WHERE r.return_type = 'SALESPERSON' AND r.salesperson_id IS NOT NULL AND ri.product_id IS NOT NULL
              AND r.status IN ('APPROVED', 'PARTIALLY_APPROVED')
            GROUP BY r.salesperson_id, ri.product_id
        ) ret ON ret.salesperson_id = d.salesperson_id AND ret.product_id = d.product_id
        LEFT JOIN (
            SELECT ci.salesperson_id, ii.product_id, SUM(ii.from_salesperson_stock)::INTEGER AS sold_qty
            FROM public.invoice_items ii
            JOIN public.customer_invoices ci ON ci.id = ii.invoice_id
            WHERE ci.salesperson_id IS NOT NULL AND ii.product_id IS NOT NULL
              AND ci.status = 'FINALIZED'
            GROUP BY ci.salesperson_id, ii.product_id
        ) inv ON inv.salesperson_id = d.salesperson_id AND inv.product_id = d.product_id
        WHERE GREATEST(0, d.issued_qty - COALESCE(ret.ret_qty, 0) - COALESCE(inv.sold_qty, 0)) > 0
        ON CONFLICT (salesperson_id, product_id) DO NOTHING;
    END IF;
END $$;

-- ============================================================================
-- 14. USER MANAGEMENT, CUSTOM ROLES & SECURITY / LOGIN ACTIVITY MONITOR
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.known_erp_devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_fingerprint TEXT UNIQUE NOT NULL,
    user_account_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    last_actor_name TEXT NOT NULL DEFAULT 'Authorized User',
    device_type TEXT NOT NULL DEFAULT 'Unknown Device',
    device_model TEXT NOT NULL DEFAULT '',
    os_display TEXT NOT NULL DEFAULT 'Unknown OS',
    browser_display TEXT NOT NULL DEFAULT 'Unknown Browser',
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    access_count INTEGER NOT NULL DEFAULT 1 CHECK (access_count >= 1),
    is_trusted BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_known_erp_devices_last_seen ON public.known_erp_devices(last_seen_at DESC);

CREATE TABLE IF NOT EXISTS public.erp_device_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_code TEXT UNIQUE NOT NULL,
    device_fingerprint TEXT NOT NULL,
    user_account_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    username_snapshot TEXT NOT NULL DEFAULT '',
    user_name TEXT NOT NULL DEFAULT 'Authorized User',
    role_snapshot TEXT NOT NULL DEFAULT '',
    device_type TEXT NOT NULL DEFAULT 'Unknown Device',
    device_model TEXT NOT NULL DEFAULT '',
    os_display TEXT NOT NULL DEFAULT 'Unknown OS',
    browser_display TEXT NOT NULL DEFAULT 'Unknown Browser',
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'EXPIRED', 'ENDED', 'REVOKED')),
    is_new_device BOOLEAN NOT NULL DEFAULT FALSE,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    revoked_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    revoked_by_name TEXT DEFAULT '',
    revoke_reason TEXT DEFAULT ''
);

ALTER TABLE public.erp_device_sessions ADD COLUMN IF NOT EXISTS username_snapshot TEXT NOT NULL DEFAULT '';
ALTER TABLE public.erp_device_sessions ADD COLUMN IF NOT EXISTS role_snapshot TEXT NOT NULL DEFAULT '';
ALTER TABLE public.erp_device_sessions ADD COLUMN IF NOT EXISTS revoked_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_erp_device_sessions_status ON public.erp_device_sessions(status, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_erp_device_sessions_started ON public.erp_device_sessions(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_erp_device_sessions_user ON public.erp_device_sessions(user_account_id);
CREATE INDEX IF NOT EXISTS idx_erp_device_sessions_fp ON public.erp_device_sessions(device_fingerprint);

CREATE TABLE IF NOT EXISTS public.security_login_activity (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_code TEXT UNIQUE NOT NULL,
    event_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    event_date DATE NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Colombo')::DATE),
    event_time TIME NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Colombo')::TIME),
    user_account_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    username_snapshot TEXT NOT NULL DEFAULT '',
    user_name TEXT NOT NULL DEFAULT '',
    target_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    target_username_snapshot TEXT DEFAULT '',
    session_id UUID REFERENCES public.erp_device_sessions(id) ON DELETE SET NULL,
    session_code_snapshot TEXT DEFAULT '',
    device_fingerprint TEXT NOT NULL DEFAULT '',
    device_type TEXT NOT NULL DEFAULT 'Unknown Device',
    device_model TEXT NOT NULL DEFAULT '',
    os_display TEXT NOT NULL DEFAULT 'Unknown OS',
    browser_display TEXT NOT NULL DEFAULT 'Unknown Browser',
    event_type TEXT NOT NULL CHECK (event_type IN (
        'LOGIN_SUCCESS',
        'LOGIN_FAILED',
        'LOGOUT',
        'SESSION_EXPIRED',
        'SESSION_REVOKED',
        'NEW_DEVICE_ALERT',
        'PASSWORD_CHANGED',
        'USER_CREATED',
        'USER_UPDATED',
        'PERMISSIONS_CHANGED',
        'USER_DEACTIVATED',
        'USER_REACTIVATED',
        'USER_REMOVED'
    )),
    login_status TEXT NOT NULL CHECK (login_status IN (
        'ACTIVE',
        'SUCCESS',
        'FAILED',
        'NEW_DEVICE',
        'LOGGED_OUT',
        'EXPIRED',
        'REVOKED',
        'ADMIN_ACTION'
    )),
    is_new_device BOOLEAN NOT NULL DEFAULT FALSE,
    details TEXT NOT NULL DEFAULT ''
);

ALTER TABLE public.security_login_activity ADD COLUMN IF NOT EXISTS username_snapshot TEXT NOT NULL DEFAULT '';
ALTER TABLE public.security_login_activity ADD COLUMN IF NOT EXISTS target_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.security_login_activity ADD COLUMN IF NOT EXISTS target_username_snapshot TEXT DEFAULT '';
ALTER TABLE public.security_login_activity DROP CONSTRAINT IF EXISTS security_login_activity_event_type_check;
ALTER TABLE public.security_login_activity ADD CONSTRAINT security_login_activity_event_type_check CHECK (event_type IN (
    'LOGIN_SUCCESS',
    'LOGIN_FAILED',
    'LOGOUT',
    'SESSION_EXPIRED',
    'SESSION_REVOKED',
    'NEW_DEVICE_ALERT',
    'PASSWORD_CHANGED',
    'USER_CREATED',
    'USER_UPDATED',
    'PERMISSIONS_CHANGED',
    'USER_DEACTIVATED',
    'USER_REACTIVATED',
    'USER_REMOVED'
)) NOT VALID;
ALTER TABLE public.security_login_activity DROP CONSTRAINT IF EXISTS security_login_activity_login_status_check;
ALTER TABLE public.security_login_activity ADD CONSTRAINT security_login_activity_login_status_check CHECK (login_status IN (
    'ACTIVE',
    'SUCCESS',
    'FAILED',
    'NEW_DEVICE',
    'LOGGED_OUT',
    'EXPIRED',
    'REVOKED',
    'ADMIN_ACTION'
)) NOT VALID;

CREATE INDEX IF NOT EXISTS idx_sec_activity_event_at ON public.security_login_activity(event_at DESC);
CREATE INDEX IF NOT EXISTS idx_sec_activity_event_date ON public.security_login_activity(event_date DESC);
CREATE INDEX IF NOT EXISTS idx_sec_activity_event_type ON public.security_login_activity(event_type);
CREATE INDEX IF NOT EXISTS idx_sec_activity_user ON public.security_login_activity(user_account_id);
CREATE INDEX IF NOT EXISTS idx_sec_activity_session ON public.security_login_activity(session_id);

-- Strict Row Level Security on Security & Audit tables (Owner SELECT only; append-only via RPCs)
ALTER TABLE public.known_erp_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_device_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_login_activity ENABLE ROW LEVEL SECURITY;

REVOKE INSERT, UPDATE, DELETE ON public.known_erp_devices FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.erp_device_sessions FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.security_login_activity FROM anon, authenticated;

GRANT SELECT ON public.known_erp_devices TO authenticated;
GRANT SELECT ON public.erp_device_sessions TO authenticated;
GRANT SELECT ON public.security_login_activity TO authenticated;

DROP POLICY IF EXISTS "Owner reads known ERP devices" ON public.known_erp_devices;
CREATE POLICY "Owner reads known ERP devices"
    ON public.known_erp_devices FOR SELECT TO authenticated
    USING (public.is_owner_user());

DROP POLICY IF EXISTS "Users read own sessions or owner reads all" ON public.erp_device_sessions;
CREATE POLICY "Users read own sessions or owner reads all"
    ON public.erp_device_sessions FOR SELECT TO authenticated
    USING (user_account_id = auth.uid() OR public.is_owner_user());

DROP POLICY IF EXISTS "Owner reads security login activity" ON public.security_login_activity;
CREATE POLICY "Owner reads security login activity"
    ON public.security_login_activity FOR SELECT TO authenticated
    USING (public.is_owner_user());

-- Seed starter Custom Role Templates (Owner can edit/add/delete anytime)
INSERT INTO public.custom_role_templates (role_name, role_type, description, permissions)
VALUES
    (
        'Management View Only',
        'VIEW_ONLY',
        'Executive read-only visibility across Dashboard, Stock, Billing, Invoices, Factory Dispatch & Reports',
        '{
            "dashboard": {"view": true},
            "stock": {"view": true},
            "billing": {"view": true},
            "invoices": {"view": true},
            "factory-dispatch": {"view": true},
            "reports": {"view": true, "export": true}
        }'::JSONB
    ),
    (
        'Employee — Dispatch Access',
        'CUSTOM_ROLE',
        'Warehouse dispatch operations & stock visibility without invoice/settings modification',
        '{
            "dashboard": {"view": true},
            "stock": {"view": true},
            "products": {"view": true},
            "factory-dispatch": {"view": true, "create": true},
            "salespeople": {"view": true},
            "salesperson-dispatch": {"view": true, "create": true},
            "salesperson-returns": {"view": true, "create": true}
        }'::JSONB
    ),
    (
        'Accountant — Billing & Reports',
        'CUSTOM_ROLE',
        'Customer billing, invoice history, returns inspection and financial/stock reports',
        '{
            "dashboard": {"view": true},
            "stock": {"view": true},
            "customers": {"view": true, "create": true, "edit": true},
            "billing": {"view": true, "create": true},
            "invoices": {"view": true, "edit": true, "export": true},
            "customer-returns": {"view": true, "create": true, "edit": true},
            "reports": {"view": true, "export": true}
        }'::JSONB
    ),
    (
        'Stock Controller — Inventory Access',
        'CUSTOM_ROLE',
        'Categories, products, opening stock, stock adjustments & factory dispatch',
        '{
            "dashboard": {"view": true},
            "stock": {"view": true, "create": true, "edit": true, "export": true},
            "categories": {"view": true, "create": true, "edit": true},
            "products": {"view": true, "create": true, "edit": true},
            "factory-dispatch": {"view": true, "create": true},
            "reports": {"view": true, "export": true}
        }'::JSONB
    )
ON CONFLICT (role_name) DO NOTHING;

-- Pre-login safe helpers (do NOT return lists of users or passwords)
CREATE OR REPLACE FUNCTION public.rpc_bootstrap_status()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT jsonb_build_object(
        'has_owner', EXISTS (
            SELECT 1 FROM public.user_profiles WHERE is_original_owner = TRUE OR role_type = 'OWNER'
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.rpc_resolve_login_email(p_identifier TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_clean TEXT := LOWER(TRIM(COALESCE(p_identifier, '')));
    v_prof public.user_profiles%ROWTYPE;
BEGIN
    IF v_clean = '' THEN
        RETURN jsonb_build_object('email', NULL, 'blocked', FALSE);
    END IF;

    SELECT * INTO v_prof
    FROM public.user_profiles
    WHERE LOWER(username) = v_clean OR LOWER(email) = v_clean
    LIMIT 1;

    IF NOT FOUND THEN
        -- Deterministic fallback for internal username pattern without leaking user existence
        IF POSITION('@' IN v_clean) > 0 THEN
            RETURN jsonb_build_object('email', v_clean, 'blocked', FALSE);
        END IF;
        RETURN jsonb_build_object('email', v_clean || '@users.ataso.local', 'blocked', FALSE);
    END IF;

    IF v_prof.is_removed OR NOT v_prof.is_active THEN
        RETURN jsonb_build_object(
            'email', NULL,
            'blocked', TRUE,
            'reason', CASE WHEN v_prof.is_removed THEN 'Account has been removed by Administrator.' ELSE 'Account has been deactivated by Administrator.' END
        );
    END IF;

    RETURN jsonb_build_object('email', v_prof.email, 'blocked', FALSE);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_log_failed_login_attempt(
    p_identifier TEXT,
    p_device_fingerprint TEXT DEFAULT '',
    p_device_type TEXT DEFAULT 'Unknown Device',
    p_device_model TEXT DEFAULT '',
    p_os_display TEXT DEFAULT 'Unknown OS',
    p_browser_display TEXT DEFAULT 'Unknown Browser',
    p_error_reason TEXT DEFAULT 'Invalid credentials'
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_clean_id TEXT := LOWER(LEFT(TRIM(COALESCE(p_identifier, 'unknown')), 120));
    v_prof public.user_profiles%ROWTYPE;
    v_evt_code TEXT;
    v_now TIMESTAMPTZ := NOW();
BEGIN
    SELECT * INTO v_prof
    FROM public.user_profiles
    WHERE LOWER(username) = v_clean_id OR LOWER(email) = v_clean_id
    LIMIT 1;

    v_evt_code := public.next_tx_code('public.security_login_activity', 'event_code', 'SEC');
    INSERT INTO public.security_login_activity (
        event_code, event_at, event_date, event_time,
        user_account_id, username_snapshot, user_name,
        device_fingerprint, device_type, device_model, os_display, browser_display,
        event_type, login_status, is_new_device, details
    ) VALUES (
        v_evt_code, v_now, (v_now AT TIME ZONE 'Asia/Colombo')::DATE, (v_now AT TIME ZONE 'Asia/Colombo')::TIME,
        v_prof.id, COALESCE(v_prof.username, v_clean_id), COALESCE(v_prof.full_name, v_clean_id),
        LEFT(TRIM(COALESCE(p_device_fingerprint, '')), 128),
        COALESCE(NULLIF(LEFT(TRIM(p_device_type), 80), ''), 'Unknown Device'),
        COALESCE(LEFT(TRIM(p_device_model), 120), ''),
        COALESCE(NULLIF(LEFT(TRIM(p_os_display), 100), ''), 'Unknown OS'),
        COALESCE(NULLIF(LEFT(TRIM(p_browser_display), 100), ''), 'Unknown Browser'),
        'LOGIN_FAILED', 'FAILED', FALSE,
        'Failed login attempt for "' || v_clean_id || '": ' || LEFT(COALESCE(NULLIF(TRIM(p_error_reason), ''), 'Invalid credentials'), 200)
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_get_my_access_context()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_prof public.user_profiles%ROWTYPE;
    v_perms JSONB := '[]'::JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    v_prof := public.rpc_ensure_user_profile();
    IF v_prof.is_removed OR NOT v_prof.is_active THEN
        RETURN jsonb_build_object(
            'profile', to_jsonb(v_prof),
            'permissions', '[]'::JSONB,
            'blocked', TRUE,
            'reason', CASE WHEN v_prof.is_removed THEN 'Account has been removed.' ELSE 'Account has been deactivated.' END
        );
    END IF;

    SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]'::JSONB)
    INTO v_perms
    FROM public.user_module_permissions p
    WHERE p.user_id = v_uid;

    RETURN jsonb_build_object(
        'profile', to_jsonb(v_prof),
        'permissions', v_perms,
        'blocked', FALSE
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_clear_must_change_password()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_prof public.user_profiles%ROWTYPE;
    v_evt_code TEXT;
    v_now TIMESTAMPTZ := NOW();
BEGIN
    IF NOT public.is_active_user() THEN
        RAISE EXCEPTION 'Unauthorized.';
    END IF;

    SELECT * INTO v_prof FROM public.user_profiles WHERE id = v_uid;
    UPDATE public.user_profiles SET must_change_password = FALSE WHERE id = v_uid;

    v_evt_code := public.next_tx_code('public.security_login_activity', 'event_code', 'SEC');
    INSERT INTO public.security_login_activity (
        event_code, event_at, event_date, event_time,
        user_account_id, username_snapshot, user_name,
        event_type, login_status, details
    ) VALUES (
        v_evt_code, v_now, (v_now AT TIME ZONE 'Asia/Colombo')::DATE, (v_now AT TIME ZONE 'Asia/Colombo')::TIME,
        v_prof.id, COALESCE(v_prof.username, ''), v_prof.full_name,
        'PASSWORD_CHANGED', 'SUCCESS', 'User updated PIN/password'
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_expire_stale_erp_sessions()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_sess RECORD;
    v_expired_count INTEGER := 0;
    v_evt_code TEXT;
BEGIN
    IF NOT public.is_active_user() THEN
        RETURN 0;
    END IF;

    FOR v_sess IN
        SELECT *
        FROM public.erp_device_sessions
        WHERE status = 'ACTIVE'
          AND last_seen_at < NOW() - INTERVAL '3 minutes'
        ORDER BY last_seen_at ASC
        FOR UPDATE SKIP LOCKED
    LOOP
        UPDATE public.erp_device_sessions
        SET status = 'EXPIRED',
            ended_at = NOW()
        WHERE id = v_sess.id;

        v_evt_code := public.next_tx_code('public.security_login_activity', 'event_code', 'SEC');
        INSERT INTO public.security_login_activity (
            event_code, event_at, event_date, event_time,
            user_account_id, username_snapshot, user_name, session_id, session_code_snapshot,
            device_fingerprint, device_type, device_model, os_display, browser_display,
            event_type, login_status, is_new_device, details
        ) VALUES (
            v_evt_code, NOW(), (NOW() AT TIME ZONE 'Asia/Colombo')::DATE, (NOW() AT TIME ZONE 'Asia/Colombo')::TIME,
            v_sess.user_account_id, v_sess.username_snapshot, v_sess.user_name, v_sess.id, v_sess.session_code,
            v_sess.device_fingerprint, v_sess.device_type, v_sess.device_model, v_sess.os_display, v_sess.browser_display,
            'SESSION_EXPIRED', 'EXPIRED', FALSE,
            'Session expired after inactivity timeout (last active: ' || TO_CHAR(v_sess.last_seen_at AT TIME ZONE 'Asia/Colombo', 'YYYY-MM-DD HH24:MI:SS') || ')'
        );

        v_expired_count := v_expired_count + 1;
    END LOOP;

    RETURN v_expired_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_record_auth_login(
    p_device_fingerprint TEXT,
    p_device_type TEXT DEFAULT 'Unknown Device',
    p_device_model TEXT DEFAULT '',
    p_os_display TEXT DEFAULT 'Unknown OS',
    p_browser_display TEXT DEFAULT 'Unknown Browser',
    p_existing_session_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_prof public.user_profiles%ROWTYPE;
    v_fp TEXT := LEFT(TRIM(COALESCE(p_device_fingerprint, '')), 128);
    v_dev_type TEXT := COALESCE(NULLIF(LEFT(TRIM(p_device_type), 80), ''), 'Unknown Device');
    v_dev_model TEXT := COALESCE(LEFT(TRIM(p_device_model), 120), '');
    v_os TEXT := COALESCE(NULLIF(LEFT(TRIM(p_os_display), 100), ''), 'Unknown OS');
    v_browser TEXT := COALESCE(NULLIF(LEFT(TRIM(p_browser_display), 100), ''), 'Unknown Browser');
    v_known public.known_erp_devices%ROWTYPE;
    v_is_new_device BOOLEAN := FALSE;
    v_existing public.erp_device_sessions%ROWTYPE;
    v_sess_id UUID;
    v_sess_code TEXT;
    v_evt_code TEXT;
    v_alert_code TEXT;
    v_now TIMESTAMPTZ := NOW();
    v_date DATE := (v_now AT TIME ZONE 'Asia/Colombo')::DATE;
    v_time TIME := (v_now AT TIME ZONE 'Asia/Colombo')::TIME;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;
    v_prof := public.rpc_ensure_user_profile();
    IF v_prof.is_removed OR NOT v_prof.is_active THEN
        RAISE EXCEPTION 'Account is inactive or removed.';
    END IF;
    IF v_fp = '' THEN
        RAISE EXCEPTION 'Invalid device fingerprint.';
    END IF;

    PERFORM public.rpc_expire_stale_erp_sessions();

    IF p_existing_session_id IS NOT NULL THEN
        SELECT * INTO v_existing FROM public.erp_device_sessions WHERE id = p_existing_session_id FOR UPDATE;
        IF FOUND AND v_existing.user_account_id = v_uid THEN
            IF v_existing.status = 'REVOKED' THEN
                RETURN jsonb_build_object(
                    'session_id', v_existing.id,
                    'session_code', v_existing.session_code,
                    'status', 'REVOKED',
                    'revoke_reason', COALESCE(v_existing.revoke_reason, 'Revoked by Owner'),
                    'is_new_device', FALSE
                );
            ELSIF v_existing.status = 'ACTIVE' AND v_existing.device_fingerprint = v_fp THEN
                UPDATE public.erp_device_sessions
                SET last_seen_at = v_now,
                    device_type = v_dev_type,
                    device_model = v_dev_model,
                    os_display = v_os,
                    browser_display = v_browser
                WHERE id = v_existing.id;

                RETURN jsonb_build_object(
                    'session_id', v_existing.id,
                    'session_code', v_existing.session_code,
                    'status', 'ACTIVE',
                    'is_new_device', FALSE,
                    'reused', TRUE,
                    'started_at', v_existing.started_at
                );
            END IF;
        END IF;
    END IF;

    SELECT * INTO v_known FROM public.known_erp_devices WHERE device_fingerprint = v_fp FOR UPDATE;
    IF NOT FOUND THEN
        v_is_new_device := TRUE;
        INSERT INTO public.known_erp_devices (
            device_fingerprint, user_account_id, last_actor_name,
            device_type, device_model, os_display, browser_display,
            first_seen_at, last_seen_at, access_count, is_trusted
        ) VALUES (
            v_fp, v_uid, v_prof.full_name,
            v_dev_type, v_dev_model, v_os, v_browser,
            v_now, v_now, 1, TRUE
        );
    ELSE
        UPDATE public.known_erp_devices
        SET last_seen_at = v_now,
            last_actor_name = v_prof.full_name,
            user_account_id = v_uid,
            device_type = v_dev_type,
            device_model = v_dev_model,
            os_display = v_os,
            browser_display = v_browser,
            access_count = access_count + 1
        WHERE id = v_known.id;
    END IF;

    v_sess_code := public.next_tx_code('public.erp_device_sessions', 'session_code', 'SES');
    INSERT INTO public.erp_device_sessions (
        session_code, device_fingerprint, user_account_id, username_snapshot, user_name, role_snapshot,
        device_type, device_model, os_display, browser_display,
        status, is_new_device, started_at, last_seen_at
    ) VALUES (
        v_sess_code, v_fp, v_uid, COALESCE(v_prof.username, ''), v_prof.full_name, v_prof.role_label,
        v_dev_type, v_dev_model, v_os, v_browser,
        'ACTIVE', v_is_new_device, v_now, v_now
    ) RETURNING id INTO v_sess_id;

    v_evt_code := public.next_tx_code('public.security_login_activity', 'event_code', 'SEC');
    INSERT INTO public.security_login_activity (
        event_code, event_at, event_date, event_time,
        user_account_id, username_snapshot, user_name, session_id, session_code_snapshot,
        device_fingerprint, device_type, device_model, os_display, browser_display,
        event_type, login_status, is_new_device, details
    ) VALUES (
        v_evt_code, v_now, v_date, v_time,
        v_uid, COALESCE(v_prof.username, ''), v_prof.full_name, v_sess_id, v_sess_code,
        v_fp, v_dev_type, v_dev_model, v_os, v_browser,
        'LOGIN_SUCCESS', 'SUCCESS', v_is_new_device,
        'Logged in as ' || v_prof.role_label
    );

    IF v_is_new_device THEN
        v_alert_code := public.next_tx_code('public.security_login_activity', 'event_code', 'SEC');
        INSERT INTO public.security_login_activity (
            event_code, event_at, event_date, event_time,
            user_account_id, username_snapshot, user_name, session_id, session_code_snapshot,
            device_fingerprint, device_type, device_model, os_display, browser_display,
            event_type, login_status, is_new_device, details
        ) VALUES (
            v_alert_code, v_now, v_date, v_time,
            v_uid, COALESCE(v_prof.username, ''), v_prof.full_name, v_sess_id, v_sess_code,
            v_fp, v_dev_type, v_dev_model, v_os, v_browser,
            'NEW_DEVICE_ALERT', 'NEW_DEVICE', TRUE,
            'New unseen device signed in: ' || v_dev_type || CASE WHEN v_dev_model <> '' THEN ' (' || v_dev_model || ')' ELSE '' END || ' / ' || v_os || ' / ' || v_browser
        );
    END IF;

    RETURN jsonb_build_object(
        'session_id', v_sess_id,
        'session_code', v_sess_code,
        'status', 'ACTIVE',
        'is_new_device', v_is_new_device,
        'reused', FALSE,
        'started_at', v_now
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_heartbeat_erp_session(p_session_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_sess public.erp_device_sessions%ROWTYPE;
BEGIN
    IF NOT public.is_active_user() THEN
        RETURN jsonb_build_object('status', 'INACTIVE_USER');
    END IF;

    PERFORM public.rpc_expire_stale_erp_sessions();

    IF p_session_id IS NULL THEN
        RETURN jsonb_build_object('status', 'NONE');
    END IF;

    SELECT * INTO v_sess FROM public.erp_device_sessions WHERE id = p_session_id AND user_account_id = v_uid FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'NOT_FOUND');
    END IF;

    IF v_sess.status = 'REVOKED' THEN
        RETURN jsonb_build_object('status', 'REVOKED', 'revoke_reason', COALESCE(v_sess.revoke_reason, 'Revoked by Owner'));
    ELSIF v_sess.status <> 'ACTIVE' THEN
        RETURN jsonb_build_object('status', v_sess.status);
    END IF;

    UPDATE public.erp_device_sessions SET last_seen_at = NOW() WHERE id = v_sess.id;
    UPDATE public.known_erp_devices SET last_seen_at = NOW() WHERE device_fingerprint = v_sess.device_fingerprint;

    RETURN jsonb_build_object('status', 'ACTIVE', 'session_id', v_sess.id, 'session_code', v_sess.session_code);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_record_auth_logout(p_session_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_prof public.user_profiles%ROWTYPE;
    v_sess public.erp_device_sessions%ROWTYPE;
    v_evt_code TEXT;
    v_now TIMESTAMPTZ := NOW();
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('status', 'NO_USER');
    END IF;

    SELECT * INTO v_prof FROM public.user_profiles WHERE id = v_uid;
    IF p_session_id IS NOT NULL THEN
        SELECT * INTO v_sess FROM public.erp_device_sessions WHERE id = p_session_id AND user_account_id = v_uid FOR UPDATE;
        IF FOUND AND v_sess.status = 'ACTIVE' THEN
            UPDATE public.erp_device_sessions SET status = 'ENDED', ended_at = v_now WHERE id = v_sess.id;
        END IF;
    END IF;

    v_evt_code := public.next_tx_code('public.security_login_activity', 'event_code', 'SEC');
    INSERT INTO public.security_login_activity (
        event_code, event_at, event_date, event_time,
        user_account_id, username_snapshot, user_name, session_id, session_code_snapshot,
        device_fingerprint, device_type, device_model, os_display, browser_display,
        event_type, login_status, details
    ) VALUES (
        v_evt_code, v_now, (v_now AT TIME ZONE 'Asia/Colombo')::DATE, (v_now AT TIME ZONE 'Asia/Colombo')::TIME,
        v_uid, COALESCE(v_prof.username, ''), COALESCE(v_prof.full_name, ''),
        v_sess.id, COALESCE(v_sess.session_code, ''),
        COALESCE(v_sess.device_fingerprint, ''),
        COALESCE(v_sess.device_type, 'Unknown Device'),
        COALESCE(v_sess.device_model, ''),
        COALESCE(v_sess.os_display, 'Unknown OS'),
        COALESCE(v_sess.browser_display, 'Unknown Browser'),
        'LOGOUT', 'LOGGED_OUT', 'User logged out normally'
    );

    RETURN jsonb_build_object('status', 'LOGGED_OUT');
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_revoke_erp_session(
    p_session_id UUID,
    p_reason TEXT DEFAULT 'Revoked by Owner / Super Admin'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_owner public.user_profiles%ROWTYPE;
    v_sess public.erp_device_sessions%ROWTYPE;
    v_evt_code TEXT;
    v_clean_reason TEXT;
    v_now TIMESTAMPTZ := NOW();
BEGIN
    IF NOT public.is_owner_user() THEN
        RAISE EXCEPTION 'Unauthorized: Only Owner / Super Admin can revoke user sessions.';
    END IF;

    SELECT * INTO v_owner FROM public.user_profiles WHERE id = v_uid;
    v_clean_reason := COALESCE(NULLIF(TRIM(p_reason), ''), 'Revoked by Owner / Super Admin');

    SELECT * INTO v_sess FROM public.erp_device_sessions WHERE id = p_session_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Session not found.';
    END IF;
    IF v_sess.status = 'REVOKED' THEN
        RETURN jsonb_build_object('session_id', v_sess.id, 'status', 'REVOKED');
    END IF;

    UPDATE public.erp_device_sessions
    SET status = 'REVOKED',
        ended_at = COALESCE(ended_at, v_now),
        revoked_at = v_now,
        revoked_by = v_uid,
        revoked_by_name = v_owner.full_name,
        revoke_reason = v_clean_reason
    WHERE id = v_sess.id;

    v_evt_code := public.next_tx_code('public.security_login_activity', 'event_code', 'SEC');
    INSERT INTO public.security_login_activity (
        event_code, event_at, event_date, event_time,
        user_account_id, username_snapshot, user_name, target_user_id, target_username_snapshot,
        session_id, session_code_snapshot,
        device_fingerprint, device_type, device_model, os_display, browser_display,
        event_type, login_status, details
    ) VALUES (
        v_evt_code, v_now, (v_now AT TIME ZONE 'Asia/Colombo')::DATE, (v_now AT TIME ZONE 'Asia/Colombo')::TIME,
        v_uid, COALESCE(v_owner.username, ''), v_owner.full_name, v_sess.user_account_id, v_sess.username_snapshot,
        v_sess.id, v_sess.session_code,
        v_sess.device_fingerprint, v_sess.device_type, v_sess.device_model, v_sess.os_display, v_sess.browser_display,
        'SESSION_REVOKED', 'REVOKED',
        'Session revoked by Owner: ' || v_clean_reason
    );

    RETURN jsonb_build_object('session_id', v_sess.id, 'session_code', v_sess.session_code, 'status', 'REVOKED');
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_save_user_permissions(
    p_target_user_id UUID,
    p_full_name TEXT,
    p_username TEXT,
    p_role_type TEXT,
    p_role_label TEXT,
    p_permissions JSONB,
    p_must_change_password BOOLEAN DEFAULT NULL,
    p_is_new_user_audit BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_owner public.user_profiles%ROWTYPE;
    v_target public.user_profiles%ROWTYPE;
    v_clean_uname TEXT;
    v_clean_name TEXT;
    v_clean_role_type TEXT;
    v_clean_label TEXT;
    v_mod TEXT;
    v_perm JSONB;
    v_evt_code TEXT;
    v_now TIMESTAMPTZ := NOW();
    v_all_mods TEXT[] := ARRAY[
        'dashboard', 'stock', 'categories', 'products', 'factory-dispatch',
        'customers', 'billing', 'invoices', 'salespeople', 'salesperson-dispatch',
        'salesperson-invoices', 'salesperson-returns', 'customer-returns',
        'reports', 'settings'
    ];
BEGIN
    IF NOT public.is_owner_user() THEN
        RAISE EXCEPTION 'Unauthorized: Only Owner / Super Admin can manage users and permissions.';
    END IF;
    SELECT * INTO v_owner FROM public.user_profiles WHERE id = v_uid;

    SELECT * INTO v_target FROM public.user_profiles WHERE id = p_target_user_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'User profile not found.';
    END IF;
    IF v_target.is_original_owner OR v_target.role_type = 'OWNER' THEN
        RAISE EXCEPTION 'Protected Account: Original Owner / Super Admin permissions cannot be restricted or altered.';
    END IF;

    v_clean_name := COALESCE(NULLIF(TRIM(p_full_name), ''), v_target.full_name);
    v_clean_uname := LOWER(REGEXP_REPLACE(COALESCE(NULLIF(TRIM(p_username), ''), v_target.username), '[^a-zA-Z0-9._-]', '', 'g'));
    IF v_clean_uname = '' THEN
        RAISE EXCEPTION 'Username is required (letters, numbers, dot, dash, underscore).';
    END IF;
    IF EXISTS (SELECT 1 FROM public.user_profiles WHERE LOWER(username) = v_clean_uname AND id <> p_target_user_id) THEN
        RAISE EXCEPTION 'Username "%" is already assigned to another user.', v_clean_uname;
    END IF;

    IF p_role_type NOT IN ('CUSTOM_ROLE', 'VIEW_ONLY', 'LIMITED_ACCESS') THEN
        RAISE EXCEPTION 'Only OWNER / SUPER ADMIN can hold the Owner role. Assign CUSTOM_ROLE, VIEW_ONLY, or LIMITED_ACCESS.';
    END IF;
    v_clean_role_type := p_role_type;
    v_clean_label := COALESCE(NULLIF(TRIM(p_role_label), ''), v_clean_role_type);

    UPDATE public.user_profiles
    SET full_name = v_clean_name,
        username = v_clean_uname,
        role = 'staff',
        role_type = v_clean_role_type,
        role_label = v_clean_label,
        can_cancel_invoices = COALESCE(((p_permissions -> 'invoices' ->> 'delete')::BOOLEAN), FALSE)
            OR COALESCE(((p_permissions -> 'invoices' ->> 'edit')::BOOLEAN), FALSE),
        must_change_password = COALESCE(p_must_change_password, must_change_password)
    WHERE id = p_target_user_id;

    FOREACH v_mod IN ARRAY v_all_mods
    LOOP
        v_perm := COALESCE(p_permissions -> v_mod, '{}'::JSONB);
        INSERT INTO public.user_module_permissions (
            user_id, module_key, can_view, can_create, can_edit, can_delete, can_export, updated_by
        ) VALUES (
            p_target_user_id,
            v_mod,
            COALESCE((v_perm ->> 'view')::BOOLEAN, FALSE),
            CASE WHEN v_clean_role_type = 'VIEW_ONLY' THEN FALSE ELSE COALESCE((v_perm ->> 'create')::BOOLEAN, FALSE) END,
            CASE WHEN v_clean_role_type = 'VIEW_ONLY' THEN FALSE ELSE COALESCE((v_perm ->> 'edit')::BOOLEAN, FALSE) END,
            CASE WHEN v_clean_role_type = 'VIEW_ONLY' THEN FALSE ELSE COALESCE((v_perm ->> 'delete')::BOOLEAN, FALSE) END,
            COALESCE((v_perm ->> 'export')::BOOLEAN, FALSE),
            v_uid
        )
        ON CONFLICT (user_id, module_key) DO UPDATE SET
            can_view = EXCLUDED.can_view,
            can_create = EXCLUDED.can_create,
            can_edit = EXCLUDED.can_edit,
            can_delete = EXCLUDED.can_delete,
            can_export = EXCLUDED.can_export,
            updated_by = v_uid;
    END LOOP;

    v_evt_code := public.next_tx_code('public.security_login_activity', 'event_code', 'SEC');
    INSERT INTO public.security_login_activity (
        event_code, event_at, event_date, event_time,
        user_account_id, username_snapshot, user_name,
        target_user_id, target_username_snapshot,
        event_type, login_status, details
    ) VALUES (
        v_evt_code, v_now, (v_now AT TIME ZONE 'Asia/Colombo')::DATE, (v_now AT TIME ZONE 'Asia/Colombo')::TIME,
        v_uid, COALESCE(v_owner.username, ''), v_owner.full_name,
        p_target_user_id, v_clean_uname,
        CASE WHEN p_is_new_user_audit THEN 'USER_CREATED' ELSE 'PERMISSIONS_CHANGED' END,
        'ADMIN_ACTION',
        CASE WHEN p_is_new_user_audit
             THEN 'Created user "' || v_clean_name || '" (@' || v_clean_uname || ') with role ' || v_clean_label
             ELSE 'Updated role/permissions for "' || v_clean_name || '" (@' || v_clean_uname || ') -> ' || v_clean_label
        END
    );

    RETURN jsonb_build_object('user_id', p_target_user_id, 'username', v_clean_uname, 'role_label', v_clean_label);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_set_user_active(
    p_target_user_id UUID,
    p_is_active BOOLEAN,
    p_reason TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_owner public.user_profiles%ROWTYPE;
    v_target public.user_profiles%ROWTYPE;
    v_evt_code TEXT;
    v_now TIMESTAMPTZ := NOW();
BEGIN
    IF NOT public.is_owner_user() THEN
        RAISE EXCEPTION 'Unauthorized: Only Owner / Super Admin can activate or deactivate users.';
    END IF;
    SELECT * INTO v_owner FROM public.user_profiles WHERE id = v_uid;
    SELECT * INTO v_target FROM public.user_profiles WHERE id = p_target_user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'User not found.'; END IF;
    IF v_target.is_original_owner OR v_target.role_type = 'OWNER' THEN
        RAISE EXCEPTION 'Protected Account: Original Owner / Super Admin cannot be deactivated.';
    END IF;
    IF v_target.is_removed AND p_is_active THEN
        RAISE EXCEPTION 'This account has been permanently removed from active ERP access.';
    END IF;

    UPDATE public.user_profiles SET is_active = p_is_active WHERE id = p_target_user_id;

    IF NOT p_is_active THEN
        UPDATE public.erp_device_sessions
        SET status = 'REVOKED',
            ended_at = COALESCE(ended_at, v_now),
            revoked_at = v_now,
            revoked_by = v_uid,
            revoked_by_name = v_owner.full_name,
            revoke_reason = 'Account deactivated by Owner'
        WHERE user_account_id = p_target_user_id AND status = 'ACTIVE';
    END IF;

    v_evt_code := public.next_tx_code('public.security_login_activity', 'event_code', 'SEC');
    INSERT INTO public.security_login_activity (
        event_code, event_at, event_date, event_time,
        user_account_id, username_snapshot, user_name,
        target_user_id, target_username_snapshot,
        event_type, login_status, details
    ) VALUES (
        v_evt_code, v_now, (v_now AT TIME ZONE 'Asia/Colombo')::DATE, (v_now AT TIME ZONE 'Asia/Colombo')::TIME,
        v_uid, COALESCE(v_owner.username, ''), v_owner.full_name,
        v_target.id, COALESCE(v_target.username, ''),
        CASE WHEN p_is_active THEN 'USER_REACTIVATED' ELSE 'USER_DEACTIVATED' END,
        'ADMIN_ACTION',
        CASE WHEN p_is_active THEN 'Reactivated ' ELSE 'Deactivated ' END || v_target.full_name || ' (@' || COALESCE(v_target.username, '') || ')'
            || CASE WHEN COALESCE(TRIM(p_reason), '') <> '' THEN ': ' || TRIM(p_reason) ELSE '' END
    );

    RETURN jsonb_build_object('user_id', p_target_user_id, 'is_active', p_is_active);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_remove_user(
    p_target_user_id UUID,
    p_reason TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_owner public.user_profiles%ROWTYPE;
    v_target public.user_profiles%ROWTYPE;
    v_evt_code TEXT;
    v_now TIMESTAMPTZ := NOW();
BEGIN
    IF NOT public.is_owner_user() THEN
        RAISE EXCEPTION 'Unauthorized: Only Owner / Super Admin can remove user accounts.';
    END IF;
    SELECT * INTO v_owner FROM public.user_profiles WHERE id = v_uid;
    SELECT * INTO v_target FROM public.user_profiles WHERE id = p_target_user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'User not found.'; END IF;
    IF v_target.is_original_owner OR v_target.role_type = 'OWNER' THEN
        RAISE EXCEPTION 'Protected Account: Original Owner / Super Admin cannot be removed.';
    END IF;

    -- Safe removal: disables login & clears active sessions/permissions while preserving
    -- historical invoice, dispatch, return, and security audit references.
    UPDATE public.user_profiles
    SET is_active = FALSE,
        is_removed = TRUE,
        removed_at = v_now,
        removed_by = v_uid
    WHERE id = p_target_user_id;

    DELETE FROM public.user_module_permissions WHERE user_id = p_target_user_id;

    UPDATE public.erp_device_sessions
    SET status = 'REVOKED',
        ended_at = COALESCE(ended_at, v_now),
        revoked_at = v_now,
        revoked_by = v_uid,
        revoked_by_name = v_owner.full_name,
        revoke_reason = 'Account removed by Owner'
    WHERE user_account_id = p_target_user_id AND status = 'ACTIVE';

    v_evt_code := public.next_tx_code('public.security_login_activity', 'event_code', 'SEC');
    INSERT INTO public.security_login_activity (
        event_code, event_at, event_date, event_time,
        user_account_id, username_snapshot, user_name,
        target_user_id, target_username_snapshot,
        event_type, login_status, details
    ) VALUES (
        v_evt_code, v_now, (v_now AT TIME ZONE 'Asia/Colombo')::DATE, (v_now AT TIME ZONE 'Asia/Colombo')::TIME,
        v_uid, COALESCE(v_owner.username, ''), v_owner.full_name,
        v_target.id, COALESCE(v_target.username, ''),
        'USER_REMOVED', 'ADMIN_ACTION',
        'Safely removed ERP access for ' || v_target.full_name || ' (@' || COALESCE(v_target.username, '') || '; historical records preserved)'
            || CASE WHEN COALESCE(TRIM(p_reason), '') <> '' THEN ': ' || TRIM(p_reason) ELSE '' END
    );

    RETURN jsonb_build_object('user_id', p_target_user_id, 'is_removed', TRUE);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_save_custom_role(
    p_id UUID DEFAULT NULL,
    p_role_name TEXT DEFAULT '',
    p_role_type TEXT DEFAULT 'CUSTOM_ROLE',
    p_description TEXT DEFAULT '',
    p_permissions JSONB DEFAULT '{}'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_clean_name TEXT := TRIM(COALESCE(p_role_name, ''));
    v_row public.custom_role_templates%ROWTYPE;
BEGIN
    IF NOT public.is_owner_user() THEN
        RAISE EXCEPTION 'Unauthorized: Only Owner / Super Admin can manage role templates.';
    END IF;
    IF v_clean_name = '' THEN
        RAISE EXCEPTION 'Role name is required.';
    END IF;
    IF p_role_type NOT IN ('CUSTOM_ROLE', 'VIEW_ONLY', 'LIMITED_ACCESS') THEN
        RAISE EXCEPTION 'Invalid custom role type.';
    END IF;

    IF p_id IS NOT NULL THEN
        UPDATE public.custom_role_templates
        SET role_name = v_clean_name,
            role_type = p_role_type,
            description = COALESCE(TRIM(p_description), ''),
            permissions = COALESCE(p_permissions, '{}'::JSONB)
        WHERE id = p_id
        RETURNING * INTO v_row;
    ELSE
        INSERT INTO public.custom_role_templates (role_name, role_type, description, permissions, created_by)
        VALUES (v_clean_name, p_role_type, COALESCE(TRIM(p_description), ''), COALESCE(p_permissions, '{}'::JSONB), auth.uid())
        RETURNING * INTO v_row;
    END IF;

    RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_delete_custom_role(p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.is_owner_user() THEN
        RAISE EXCEPTION 'Unauthorized: Only Owner / Super Admin can delete role templates.';
    END IF;
    DELETE FROM public.custom_role_templates WHERE id = p_id;
END;
$$;

-- Strict Function Grants: ONLY login-screen helpers open to anon; all ERP & Admin RPCs require authenticated
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_bootstrap_status() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_resolve_login_email(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_log_failed_login_attempt(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- Enable Realtime on User Management & Security tables
ALTER TABLE public.user_profiles REPLICA IDENTITY FULL;
ALTER TABLE public.user_module_permissions REPLICA IDENTITY FULL;
ALTER TABLE public.custom_role_templates REPLICA IDENTITY FULL;
ALTER TABLE public.known_erp_devices REPLICA IDENTITY FULL;
ALTER TABLE public.erp_device_sessions REPLICA IDENTITY FULL;
ALTER TABLE public.security_login_activity REPLICA IDENTITY FULL;

DO $$
DECLARE
    t TEXT;
    sec_tables TEXT[] := ARRAY[
        'user_profiles',
        'user_module_permissions',
        'custom_role_templates',
        'known_erp_devices',
        'erp_device_sessions',
        'security_login_activity'
    ];
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        FOREACH t IN ARRAY sec_tables
        LOOP
            IF NOT EXISTS (
                SELECT 1 FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime'
                  AND schemaname = 'public'
                  AND tablename = t
            ) THEN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
            END IF;
        END LOOP;
    END IF;
END $$;

-- ============================================================================
-- 15. MAIN ERP NOTIFICATION SYSTEM & PERMANENT ACTIVITY LOG
--     Main ATASO ERP operational, inventory, billing, dispatch, returns & security modules ONLY
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.erp_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    notification_code TEXT UNIQUE NOT NULL,
    category TEXT NOT NULL CHECK (category IN (
        'DASHBOARD',
        'FACTORY_DISPATCH',
        'WAREHOUSE_STOCK',
        'LOW_STOCK',
        'STOCK_ADJUSTMENT',
        'SALESPERSON_DISPATCH',
        'CUSTOMER_BILLING',
        'CUSTOMER_RETURN',
        'SALESPERSON_RETURN',
        'INVOICE_CANCELLATION',
        'STOCK_REVERSAL',
        'USER_LOGIN_LOGOUT',
        'USER_MANAGEMENT',
        'SECURITY_ALERT',
        'SYSTEM_ERROR'
    )),
    module_key TEXT NOT NULL CHECK (module_key IN (
        'dashboard',
        'stock',
        'categories',
        'products',
        'factory-dispatch',
        'customers',
        'billing',
        'invoices',
        'salespeople',
        'salesperson-dispatch',
        'salesperson-invoices',
        'salesperson-returns',
        'customer-returns',
        'reports',
        'settings',
        'user-management'
    )),
    severity TEXT NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO', 'SUCCESS', 'WARNING', 'CRITICAL')),
    target_scope TEXT NOT NULL DEFAULT 'ALL_PERMITTED' CHECK (target_scope IN ('OWNER_ONLY', 'ALL_PERMITTED')),
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    reference_type TEXT NOT NULL DEFAULT '',
    reference_id UUID,
    reference_code TEXT NOT NULL DEFAULT '',
    actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL DEFAULT 'System',
    metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
    push_dispatched BOOLEAN NOT NULL DEFAULT FALSE,
    push_dispatched_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_erp_notifications_created_at ON public.erp_notifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_erp_notifications_category ON public.erp_notifications(category);
CREATE INDEX IF NOT EXISTS idx_erp_notifications_module ON public.erp_notifications(module_key);
CREATE INDEX IF NOT EXISTS idx_erp_notifications_scope ON public.erp_notifications(target_scope);
CREATE INDEX IF NOT EXISTS idx_erp_notifications_ref ON public.erp_notifications(reference_type, reference_id);

CREATE TABLE IF NOT EXISTS public.erp_notification_reads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    notification_id UUID NOT NULL REFERENCES public.erp_notifications(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (notification_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_erp_notification_reads_user ON public.erp_notification_reads(user_id, notification_id);

CREATE TABLE IF NOT EXISTS public.erp_push_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    endpoint TEXT UNIQUE NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    device_label TEXT NOT NULL DEFAULT 'Unknown Device',
    user_agent TEXT NOT NULL DEFAULT '',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_error TEXT NOT NULL DEFAULT '',
    last_used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_erp_push_subscriptions_user_active ON public.erp_push_subscriptions(user_id, is_active);

DROP TRIGGER IF EXISTS trg_erp_push_subscriptions_updated_at ON public.erp_push_subscriptions;
CREATE TRIGGER trg_erp_push_subscriptions_updated_at
    BEFORE UPDATE ON public.erp_push_subscriptions
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.erp_notification_state (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    last_low_stock_check_at TIMESTAMPTZ,
    last_low_stock_hash TEXT NOT NULL DEFAULT '',
    last_low_stock_count INTEGER NOT NULL DEFAULT 0,
    last_out_of_stock_count INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.erp_notification_state (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- RLS Policies for Notification System
ALTER TABLE public.erp_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_notification_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_notification_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_erp_notifications_select ON public.erp_notifications;
CREATE POLICY p_erp_notifications_select
    ON public.erp_notifications
    FOR SELECT
    TO authenticated
    USING (
        public.is_active_user()
        AND public.is_owner_user()
    );

-- Note: No INSERT / UPDATE / DELETE client policies on erp_notifications so the Permanent Activity Log is immutable from client code.

DROP POLICY IF EXISTS p_erp_notification_reads_select ON public.erp_notification_reads;
CREATE POLICY p_erp_notification_reads_select
    ON public.erp_notification_reads
    FOR SELECT
    TO authenticated
    USING (public.is_active_user() AND public.is_owner_user() AND user_id = auth.uid());

DROP POLICY IF EXISTS p_erp_notification_reads_insert ON public.erp_notification_reads;
CREATE POLICY p_erp_notification_reads_insert
    ON public.erp_notification_reads
    FOR INSERT
    TO authenticated
    WITH CHECK (public.is_active_user() AND public.is_owner_user() AND user_id = auth.uid());

DROP POLICY IF EXISTS p_erp_notification_reads_delete ON public.erp_notification_reads;
CREATE POLICY p_erp_notification_reads_delete
    ON public.erp_notification_reads
    FOR DELETE
    TO authenticated
    USING (public.is_active_user() AND public.is_owner_user() AND user_id = auth.uid());

DROP POLICY IF EXISTS p_erp_push_subscriptions_select ON public.erp_push_subscriptions;
CREATE POLICY p_erp_push_subscriptions_select
    ON public.erp_push_subscriptions
    FOR SELECT
    TO authenticated
    USING (public.is_active_user() AND public.is_owner_user());

DROP POLICY IF EXISTS p_erp_push_subscriptions_insert ON public.erp_push_subscriptions;
CREATE POLICY p_erp_push_subscriptions_insert
    ON public.erp_push_subscriptions
    FOR INSERT
    TO authenticated
    WITH CHECK (public.is_active_user() AND public.is_owner_user() AND user_id = auth.uid());

DROP POLICY IF EXISTS p_erp_push_subscriptions_update ON public.erp_push_subscriptions;
CREATE POLICY p_erp_push_subscriptions_update
    ON public.erp_push_subscriptions
    FOR UPDATE
    TO authenticated
    USING (public.is_active_user() AND public.is_owner_user() AND user_id = auth.uid())
    WITH CHECK (public.is_active_user() AND public.is_owner_user() AND user_id = auth.uid());

DROP POLICY IF EXISTS p_erp_push_subscriptions_delete ON public.erp_push_subscriptions;
CREATE POLICY p_erp_push_subscriptions_delete
    ON public.erp_push_subscriptions
    FOR DELETE
    TO authenticated
    USING (public.is_active_user() AND public.is_owner_user());

DROP POLICY IF EXISTS p_erp_notification_state_select ON public.erp_notification_state;
CREATE POLICY p_erp_notification_state_select
    ON public.erp_notification_state
    FOR SELECT
    TO authenticated
    USING (public.is_active_user() AND public.is_owner_user());

-- Internal Notification Writer (used by triggers & server RPCs)
CREATE OR REPLACE FUNCTION public.internal_create_erp_notification(
    p_category TEXT,
    p_module_key TEXT,
    p_severity TEXT,
    p_target_scope TEXT,
    p_title TEXT,
    p_message TEXT,
    p_reference_type TEXT DEFAULT '',
    p_reference_id UUID DEFAULT NULL,
    p_reference_code TEXT DEFAULT '',
    p_actor_user_id UUID DEFAULT NULL,
    p_actor_name TEXT DEFAULT NULL,
    p_metadata JSONB DEFAULT '{}'::JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := COALESCE(p_actor_user_id, auth.uid());
    v_actor_name TEXT := NULLIF(BTRIM(COALESCE(p_actor_name, '')), '');
    v_code TEXT;
    v_new_id UUID;
BEGIN
    IF v_actor_name IS NULL AND v_uid IS NOT NULL THEN
        SELECT COALESCE(NULLIF(BTRIM(full_name), ''), username, email, 'Authorized User')
        INTO v_actor_name
        FROM public.user_profiles
        WHERE id = v_uid
        LIMIT 1;
    END IF;
    v_actor_name := COALESCE(v_actor_name, 'System');

    v_code := public.next_tx_code('public.erp_notifications'::REGCLASS, 'notification_code', 'NTF');

    INSERT INTO public.erp_notifications (
        notification_code,
        category,
        module_key,
        severity,
        target_scope,
        title,
        message,
        reference_type,
        reference_id,
        reference_code,
        actor_user_id,
        actor_name,
        metadata
    ) VALUES (
        v_code,
        p_category,
        p_module_key,
        COALESCE(NULLIF(p_severity, ''), 'INFO'),
        'OWNER_ONLY',
        LEFT(COALESCE(NULLIF(BTRIM(p_title), ''), 'ERP Event'), 240),
        LEFT(COALESCE(NULLIF(BTRIM(p_message), ''), 'Activity logged in ATASO ERP.'), 1200),
        COALESCE(p_reference_type, ''),
        p_reference_id,
        COALESCE(p_reference_code, ''),
        v_uid,
        v_actor_name,
        COALESCE(p_metadata, '{}'::JSONB)
    )
    RETURNING id INTO v_new_id;

    RETURN v_new_id;
EXCEPTION
    WHEN OTHERS THEN
        RAISE WARNING 'internal_create_erp_notification suppressed error: %', SQLERRM;
        RETURN NULL;
END;
$$;

-- Trigger: Factory Dispatches (Deferred so final total_quantity is read at COMMIT)
CREATE OR REPLACE FUNCTION public.trg_fn_notify_factory_dispatch()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_row RECORD;
BEGIN
    SELECT * INTO v_row FROM public.factory_dispatches WHERE id = NEW.id;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    PERFORM public.internal_create_erp_notification(
        'FACTORY_DISPATCH',
        'factory-dispatch',
        'SUCCESS',
        'ALL_PERMITTED',
        format('Factory Dispatch Stock IN: %s', v_row.dispatch_no),
        format('Added +%s pcs to warehouse inventory (%s).',
            v_row.total_quantity,
            COALESCE(NULLIF(BTRIM(v_row.destination), ''), 'Main Warehouse')
        ),
        'FACTORY_DISPATCH',
        v_row.id,
        v_row.dispatch_no,
        v_row.created_by,
        NULL,
        jsonb_build_object(
            'dispatch_no', v_row.dispatch_no,
            'total_quantity', v_row.total_quantity,
            'vehicle_no', COALESCE(v_row.vehicle_no, '')
        )
    );
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_factory_dispatch_ins ON public.factory_dispatches;
CREATE CONSTRAINT TRIGGER trg_notify_factory_dispatch_ins
    AFTER INSERT ON public.factory_dispatches
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION public.trg_fn_notify_factory_dispatch();

-- Trigger: Customer Invoices Created (Deferred so finalized totals/salesperson are read at COMMIT)
CREATE OR REPLACE FUNCTION public.trg_fn_notify_customer_invoice_ins()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_row RECORD;
    v_sp_note TEXT := '';
BEGIN
    SELECT * INTO v_row FROM public.customer_invoices WHERE id = NEW.id;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF COALESCE(NULLIF(BTRIM(v_row.salesperson_name_snapshot), ''), '') <> '' THEN
        v_sp_note := format(' | Salesperson: %s', v_row.salesperson_name_snapshot);
    END IF;

    PERFORM public.internal_create_erp_notification(
        'CUSTOMER_BILLING',
        'billing',
        'SUCCESS',
        'ALL_PERMITTED',
        format('Customer Invoice Created: %s', v_row.invoice_no),
        format('Customer: %s | %s pcs (%s boxes + %s loose) | Net Rs. %s%s',
            v_row.customer_name_snapshot,
            v_row.total_quantity,
            v_row.total_full_boxes,
            v_row.total_loose_pieces,
            TO_CHAR(COALESCE(v_row.final_payable_amount, 0), 'FM999,999,990.00'),
            v_sp_note
        ),
        'CUSTOMER_INVOICE',
        v_row.id,
        v_row.invoice_no,
        v_row.created_by,
        NULL,
        jsonb_build_object(
            'invoice_no', v_row.invoice_no,
            'customer_name', v_row.customer_name_snapshot,
            'salesperson_name', COALESCE(v_row.salesperson_name_snapshot, ''),
            'total_quantity', v_row.total_quantity,
            'final_payable_amount', v_row.final_payable_amount
        )
    );
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_customer_invoice_ins ON public.customer_invoices;
CREATE CONSTRAINT TRIGGER trg_notify_customer_invoice_ins
    AFTER INSERT ON public.customer_invoices
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION public.trg_fn_notify_customer_invoice_ins();

-- Trigger: Customer Invoice Cancellation & Edits
CREATE OR REPLACE FUNCTION public.trg_fn_notify_customer_invoice_upd()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'CANCELLED' THEN
        PERFORM public.internal_create_erp_notification(
            'INVOICE_CANCELLATION',
            'invoices',
            'WARNING',
            'ALL_PERMITTED',
            format('Invoice Cancelled: %s', NEW.invoice_no),
            format('Customer: %s | Amount Rs. %s | Reason: %s',
                NEW.customer_name_snapshot,
                TO_CHAR(COALESCE(NEW.final_payable_amount, 0), 'FM999,999,990.00'),
                COALESCE(NULLIF(BTRIM(NEW.cancellation_reason), ''), 'Not specified')
            ),
            'CUSTOMER_INVOICE',
            NEW.id,
            NEW.invoice_no,
            NEW.cancelled_by,
            NULL,
            jsonb_build_object(
                'invoice_no', NEW.invoice_no,
                'customer_name', NEW.customer_name_snapshot,
                'cancellation_reason', COALESCE(NEW.cancellation_reason, '')
            )
        );
    ELSIF (NOW() - NEW.created_at) > INTERVAL '2 seconds'
      AND (
          OLD.total_quantity IS DISTINCT FROM NEW.total_quantity
          OR OLD.final_payable_amount IS DISTINCT FROM NEW.final_payable_amount
          OR OLD.customer_name_snapshot IS DISTINCT FROM NEW.customer_name_snapshot
      ) THEN
        PERFORM public.internal_create_erp_notification(
            'CUSTOMER_BILLING',
            'invoices',
            'INFO',
            'ALL_PERMITTED',
            format('Customer Invoice Edited: %s', NEW.invoice_no),
            format('Updated %s | %s pcs | Net Rs. %s',
                NEW.customer_name_snapshot,
                NEW.total_quantity,
                TO_CHAR(COALESCE(NEW.final_payable_amount, 0), 'FM999,999,990.00')
            ),
            'CUSTOMER_INVOICE',
            NEW.id,
            NEW.invoice_no,
            auth.uid(),
            NULL,
            jsonb_build_object(
                'invoice_no', NEW.invoice_no,
                'total_quantity', NEW.total_quantity,
                'final_payable_amount', NEW.final_payable_amount
            )
        );
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_customer_invoice_upd ON public.customer_invoices;
CREATE TRIGGER trg_notify_customer_invoice_upd
    AFTER UPDATE ON public.customer_invoices
    FOR EACH ROW EXECUTE FUNCTION public.trg_fn_notify_customer_invoice_upd();

-- Trigger: Salesperson Dispatches Created (Deferred)
CREATE OR REPLACE FUNCTION public.trg_fn_notify_salesperson_dispatch_ins()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_row RECORD;
    v_src_label TEXT;
BEGIN
    SELECT * INTO v_row FROM public.salesperson_dispatches WHERE id = NEW.id;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF COALESCE(v_row.dispatch_source, 'MANUAL') = 'CUSTOMER_INVOICE' THEN
        v_src_label := format('Auto-linked from Customer Invoice %s (%s)',
            COALESCE(NULLIF(v_row.source_invoice_no, ''), '-'),
            COALESCE(NULLIF(v_row.customer_name_snapshot, ''), 'Customer')
        );
    ELSE
        v_src_label := 'Direct warehouse dispatch to salesperson';
    END IF;

    PERFORM public.internal_create_erp_notification(
        'SALESPERSON_DISPATCH',
        'salesperson-dispatch',
        'INFO',
        'ALL_PERMITTED',
        format('Salesperson Dispatch: %s', v_row.dispatch_no),
        format('Salesperson: %s | %s pcs (%s boxes + %s loose) | Cost Rs. %s | %s',
            v_row.salesperson_name_snapshot,
            v_row.total_quantity,
            v_row.total_full_boxes,
            v_row.total_loose_pieces,
            TO_CHAR(COALESCE(v_row.total_dispatch_amount, 0), 'FM999,999,990.00'),
            v_src_label
        ),
        'SALESPERSON_DISPATCH',
        v_row.id,
        v_row.dispatch_no,
        v_row.created_by,
        NULL,
        jsonb_build_object(
            'dispatch_no', v_row.dispatch_no,
            'salesperson_name', v_row.salesperson_name_snapshot,
            'dispatch_source', COALESCE(v_row.dispatch_source, 'MANUAL'),
            'source_invoice_no', COALESCE(v_row.source_invoice_no, ''),
            'total_quantity', v_row.total_quantity
        )
    );
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_salesperson_dispatch_ins ON public.salesperson_dispatches;
CREATE CONSTRAINT TRIGGER trg_notify_salesperson_dispatch_ins
    AFTER INSERT ON public.salesperson_dispatches
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION public.trg_fn_notify_salesperson_dispatch_ins();

-- Trigger: Salesperson Dispatch Edits & Cancellations
CREATE OR REPLACE FUNCTION public.trg_fn_notify_salesperson_dispatch_upd()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'CANCELLED' THEN
        PERFORM public.internal_create_erp_notification(
            'INVOICE_CANCELLATION',
            'salesperson-invoices',
            'WARNING',
            'ALL_PERMITTED',
            format('Salesperson Dispatch Cancelled: %s', NEW.dispatch_no),
            format('Salesperson: %s | %s pcs%s',
                NEW.salesperson_name_snapshot,
                NEW.total_quantity,
                CASE WHEN COALESCE(NEW.source_invoice_no, '') <> '' THEN ' (Invoice ' || NEW.source_invoice_no || ')' ELSE '' END
            ),
            'SALESPERSON_DISPATCH',
            NEW.id,
            NEW.dispatch_no,
            auth.uid(),
            NULL,
            jsonb_build_object(
                'dispatch_no', NEW.dispatch_no,
                'salesperson_name', NEW.salesperson_name_snapshot,
                'source_invoice_no', COALESCE(NEW.source_invoice_no, '')
            )
        );
    ELSIF (NOW() - NEW.created_at) > INTERVAL '2 seconds'
      AND (
          OLD.total_quantity IS DISTINCT FROM NEW.total_quantity
          OR OLD.total_dispatch_amount IS DISTINCT FROM NEW.total_dispatch_amount
      ) THEN
        PERFORM public.internal_create_erp_notification(
            'SALESPERSON_DISPATCH',
            'salesperson-invoices',
            'INFO',
            'ALL_PERMITTED',
            format('Salesperson Dispatch Edited: %s', NEW.dispatch_no),
            format('Salesperson: %s | Updated Qty: %s pcs | Cost Rs. %s',
                NEW.salesperson_name_snapshot,
                NEW.total_quantity,
                TO_CHAR(COALESCE(NEW.total_dispatch_amount, 0), 'FM999,999,990.00')
            ),
            'SALESPERSON_DISPATCH',
            NEW.id,
            NEW.dispatch_no,
            auth.uid(),
            NULL,
            jsonb_build_object(
                'dispatch_no', NEW.dispatch_no,
                'total_quantity', NEW.total_quantity
            )
        );
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_salesperson_dispatch_upd ON public.salesperson_dispatches;
CREATE TRIGGER trg_notify_salesperson_dispatch_upd
    AFTER UPDATE ON public.salesperson_dispatches
    FOR EACH ROW EXECUTE FUNCTION public.trg_fn_notify_salesperson_dispatch_upd();

-- Trigger: Returns Created (Deferred)
CREATE OR REPLACE FUNCTION public.trg_fn_notify_return_ins()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_row RECORD;
    v_cat TEXT;
    v_mod TEXT;
    v_party TEXT;
    v_sev TEXT;
BEGIN
    SELECT * INTO v_row FROM public.returns WHERE id = NEW.id;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF v_row.return_type = 'SALESPERSON' THEN
        v_cat := 'SALESPERSON_RETURN';
        v_mod := 'salesperson-returns';
        v_party := format('Salesperson: %s (Ref %s)', v_row.salesperson_name_snapshot, v_row.dispatch_no_snapshot);
    ELSE
        v_cat := 'CUSTOMER_RETURN';
        v_mod := 'customer-returns';
        v_party := format('Customer: %s (Invoice %s)', v_row.customer_name_snapshot, v_row.invoice_no_snapshot);
    END IF;

    v_sev := CASE WHEN v_row.status IN ('APPROVED', 'PARTIALLY_APPROVED') THEN 'SUCCESS' ELSE 'INFO' END;

    PERFORM public.internal_create_erp_notification(
        v_cat,
        v_mod,
        v_sev,
        'ALL_PERMITTED',
        format('%s Return Recorded: %s (%s)',
            INITCAP(LOWER(v_row.return_type)),
            v_row.return_no,
            REPLACE(v_row.status, '_', ' ')
        ),
        format('%s | Returned: %s pcs | Good: %s | Damaged: %s | Defective: %s | Pending: %s',
            v_party,
            v_row.total_returned_qty,
            v_row.total_good_qty,
            v_row.total_damaged_qty,
            v_row.total_defective_qty,
            v_row.total_pending_qty
        ),
        v_cat,
        v_row.id,
        v_row.return_no,
        v_row.created_by,
        NULLIF(v_row.created_by_name, ''),
        jsonb_build_object(
            'return_no', v_row.return_no,
            'return_type', v_row.return_type,
            'status', v_row.status,
            'total_returned_qty', v_row.total_returned_qty,
            'total_good_qty', v_row.total_good_qty
        )
    );
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_return_ins ON public.returns;
CREATE CONSTRAINT TRIGGER trg_notify_return_ins
    AFTER INSERT ON public.returns
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION public.trg_fn_notify_return_ins();

-- Trigger: Return Approval / Inspection Resolution / Rejection / Cancellation
CREATE OR REPLACE FUNCTION public.trg_fn_notify_return_approval_ins()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ret RECORD;
    v_cat TEXT;
    v_mod TEXT;
    v_sev TEXT;
BEGIN
    IF NEW.action_type IN ('CREATED_DRAFT', 'SUBMITTED_PENDING') THEN
        RETURN NULL;
    END IF;

    SELECT * INTO v_ret FROM public.returns WHERE id = NEW.return_id;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF v_ret.return_type = 'SALESPERSON' THEN
        v_cat := 'SALESPERSON_RETURN';
        v_mod := 'salesperson-returns';
    ELSE
        v_cat := 'CUSTOMER_RETURN';
        v_mod := 'customer-returns';
    END IF;

    v_sev := CASE
        WHEN NEW.action_type IN ('CANCELLED', 'REJECTED') THEN 'WARNING'
        WHEN NEW.action_type IN ('APPROVED', 'PENDING_RESOLVED') THEN 'SUCCESS'
        ELSE 'INFO'
    END;

    PERFORM public.internal_create_erp_notification(
        v_cat,
        v_mod,
        v_sev,
        'ALL_PERMITTED',
        format('%s Return %s: %s',
            INITCAP(LOWER(v_ret.return_type)),
            REPLACE(NEW.action_type, '_', ' '),
            v_ret.return_no
        ),
        format('Good Stock Added: +%s pcs | Damaged: %s | Defective: %s | Pending Left: %s%s',
            NEW.good_qty_added,
            NEW.damaged_qty,
            NEW.defective_qty,
            NEW.pending_qty_remaining,
            CASE WHEN COALESCE(NULLIF(BTRIM(NEW.notes), ''), '') <> '' THEN ' | Note: ' || LEFT(NEW.notes, 180) ELSE '' END
        ),
        v_cat,
        v_ret.id,
        v_ret.return_no,
        NEW.acted_by,
        NULLIF(NEW.acted_by_name, ''),
        jsonb_build_object(
            'return_no', v_ret.return_no,
            'action_type', NEW.action_type,
            'good_qty_added', NEW.good_qty_added
        )
    );
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_return_approval_ins ON public.return_approvals;
CREATE TRIGGER trg_notify_return_approval_ins
    AFTER INSERT ON public.return_approvals
    FOR EACH ROW EXECUTE FUNCTION public.trg_fn_notify_return_approval_ins();

-- Trigger: Stock Adjustments
CREATE OR REPLACE FUNCTION public.trg_fn_notify_stock_adjustment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_prod RECORD;
    v_sev TEXT := 'INFO';
BEGIN
    SELECT product_code, name INTO v_prod FROM public.products WHERE id = NEW.product_id;

    IF NEW.quantity_change < 0 THEN
        v_sev := 'WARNING';
    ELSIF NEW.quantity_change > 0 THEN
        v_sev := 'SUCCESS';
    END IF;

    PERFORM public.internal_create_erp_notification(
        'STOCK_ADJUSTMENT',
        'stock',
        v_sev,
        'ALL_PERMITTED',
        format('Stock Adjustment (%s): %s',
            REPLACE(NEW.adjustment_type, '_', ' '),
            COALESCE(v_prod.name, 'Product')
        ),
        format('%s | Change: %s%s pcs | Before: %s -> After: %s%s',
            COALESCE(v_prod.product_code, '-'),
            CASE WHEN NEW.quantity_change >= 0 THEN '+' ELSE '' END,
            NEW.quantity_change,
            NEW.stock_before,
            NEW.stock_after,
            CASE WHEN COALESCE(NULLIF(BTRIM(NEW.reason), ''), '') <> '' THEN ' | Reason: ' || NEW.reason ELSE '' END
        ),
        'STOCK_ADJUSTMENT',
        NEW.id,
        COALESCE(v_prod.product_code, ''),
        NEW.created_by,
        NULL,
        jsonb_build_object(
            'product_id', NEW.product_id,
            'product_name', COALESCE(v_prod.name, ''),
            'adjustment_type', NEW.adjustment_type,
            'quantity_change', NEW.quantity_change,
            'stock_after', NEW.stock_after
        )
    );
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_stock_adjustment_ins ON public.stock_adjustments;
CREATE TRIGGER trg_notify_stock_adjustment_ins
    AFTER INSERT ON public.stock_adjustments
    FOR EACH ROW EXECUTE FUNCTION public.trg_fn_notify_stock_adjustment();

-- Trigger: Stock Reversals (Deferred summary notification per cancellation)
CREATE OR REPLACE FUNCTION public.trg_fn_notify_stock_reversal()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_total_restored INTEGER := 0;
    v_line_count INTEGER := 0;
    v_inv_no TEXT := '';
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.erp_notifications
        WHERE category = 'STOCK_REVERSAL'
          AND reference_id = NEW.cancellation_id
    ) THEN
        RETURN NULL;
    END IF;

    SELECT
        COALESCE(SUM(sr.quantity_restored), 0),
        COUNT(*)
    INTO v_total_restored, v_line_count
    FROM public.stock_reversals sr
    WHERE sr.cancellation_id = NEW.cancellation_id;

    SELECT invoice_no INTO v_inv_no
    FROM public.customer_invoices
    WHERE id = NEW.invoice_id;

    PERFORM public.internal_create_erp_notification(
        'STOCK_REVERSAL',
        'invoices',
        'WARNING',
        'ALL_PERMITTED',
        format('Stock Reversal Completed: %s', COALESCE(NULLIF(v_inv_no, ''), 'Invoice')),
        format('Restored +%s pcs across %s product line(s) back into warehouse inventory.',
            v_total_restored,
            v_line_count
        ),
        'STOCK_REVERSAL',
        NEW.cancellation_id,
        COALESCE(v_inv_no, ''),
        NEW.reversed_by,
        NULL,
        jsonb_build_object(
            'invoice_id', NEW.invoice_id,
            'invoice_no', COALESCE(v_inv_no, ''),
            'total_restored', v_total_restored,
            'line_count', v_line_count
        )
    );
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_stock_reversal_ins ON public.stock_reversals;
CREATE CONSTRAINT TRIGGER trg_notify_stock_reversal_ins
    AFTER INSERT ON public.stock_reversals
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION public.trg_fn_notify_stock_reversal();

-- Trigger: Warehouse Product Creation & Threshold Crossing Low-Stock Alerts
CREATE OR REPLACE FUNCTION public.trg_fn_notify_product_stock_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.is_active THEN
            PERFORM public.internal_create_erp_notification(
                'WAREHOUSE_STOCK',
                'products',
                'INFO',
                'ALL_PERMITTED',
                format('New Product Registered: %s', NEW.name),
                format('Code: %s | Initial Stock: %s pcs | Min Level: %s pcs | Retail Rs. %s',
                    NEW.product_code,
                    NEW.current_stock,
                    NEW.minimum_stock,
                    COALESCE(TO_CHAR(NEW.retail_price, 'FM999,999,990.00'), 'Not Set')
                ),
                'PRODUCT',
                NEW.id,
                NEW.product_code,
                auth.uid(),
                NULL,
                jsonb_build_object('product_id', NEW.id, 'product_code', NEW.product_code)
            );
        END IF;
        RETURN NULL;
    END IF;

    -- On UPDATE: notify when crossing below minimum_stock or hitting 0 stock
    IF TG_OP = 'UPDATE' AND NEW.is_active THEN
        IF OLD.current_stock > 0 AND NEW.current_stock = 0 THEN
            PERFORM public.internal_create_erp_notification(
                'LOW_STOCK',
                'stock',
                'CRITICAL',
                'ALL_PERMITTED',
                format('Out of Stock: %s', NEW.name),
                format('Warehouse stock for %s (%s) has reached 0 pcs (Minimum level: %s pcs).',
                    NEW.name,
                    NEW.product_code,
                    NEW.minimum_stock
                ),
                'PRODUCT',
                NEW.id,
                NEW.product_code,
                auth.uid(),
                NULL,
                jsonb_build_object(
                    'product_id', NEW.id,
                    'product_code', NEW.product_code,
                    'current_stock', NEW.current_stock,
                    'minimum_stock', NEW.minimum_stock
                )
            );
        ELSIF OLD.current_stock > OLD.minimum_stock AND NEW.current_stock <= NEW.minimum_stock AND NEW.current_stock > 0 THEN
            PERFORM public.internal_create_erp_notification(
                'LOW_STOCK',
                'stock',
                'WARNING',
                'ALL_PERMITTED',
                format('Low Stock Alert: %s', NEW.name),
                format('Warehouse stock dropped to %s pcs (Minimum threshold: %s pcs).',
                    NEW.current_stock,
                    NEW.minimum_stock
                ),
                'PRODUCT',
                NEW.id,
                NEW.product_code,
                auth.uid(),
                NULL,
                jsonb_build_object(
                    'product_id', NEW.id,
                    'product_code', NEW.product_code,
                    'current_stock', NEW.current_stock,
                    'minimum_stock', NEW.minimum_stock
                )
            );
        END IF;
    END IF;

    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_product_stock_event ON public.products;
CREATE TRIGGER trg_notify_product_stock_event
    AFTER INSERT OR UPDATE OF current_stock, minimum_stock ON public.products
    FOR EACH ROW EXECUTE FUNCTION public.trg_fn_notify_product_stock_event();

-- Trigger: Security & User Management Activity -> Owner Monitoring Notifications
CREATE OR REPLACE FUNCTION public.trg_fn_notify_security_activity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_cat TEXT := 'SECURITY_ALERT';
    v_sev TEXT := 'INFO';
    v_title TEXT;
    v_actor_disp TEXT := COALESCE(NULLIF(BTRIM(NEW.user_name), ''), NULLIF(BTRIM(NEW.username_snapshot), ''), 'User');
BEGIN
    IF NEW.event_type IN ('LOGIN_SUCCESS', 'LOGOUT', 'LOGIN_FAILED', 'SESSION_EXPIRED') THEN
        v_cat := 'USER_LOGIN_LOGOUT';
        v_sev := CASE
            WHEN NEW.event_type = 'LOGIN_FAILED' THEN 'WARNING'
            WHEN NEW.event_type = 'LOGIN_SUCCESS' THEN 'SUCCESS'
            ELSE 'INFO'
        END;
    ELSIF NEW.event_type IN ('USER_CREATED', 'USER_UPDATED', 'PERMISSIONS_CHANGED', 'USER_DEACTIVATED', 'USER_REACTIVATED', 'USER_REMOVED') THEN
        v_cat := 'USER_MANAGEMENT';
        v_sev := CASE
            WHEN NEW.event_type IN ('USER_DEACTIVATED', 'USER_REMOVED') THEN 'WARNING'
            ELSE 'INFO'
        END;
    ELSE
        v_cat := 'SECURITY_ALERT';
        v_sev := CASE
            WHEN NEW.event_type IN ('NEW_DEVICE_ALERT', 'SESSION_REVOKED') THEN 'CRITICAL'
            ELSE 'WARNING'
        END;
    END IF;

    v_title := CASE NEW.event_type
        WHEN 'LOGIN_SUCCESS' THEN format('User Logged In: %s', v_actor_disp)
        WHEN 'LOGOUT' THEN format('User Logged Out: %s', v_actor_disp)
        WHEN 'LOGIN_FAILED' THEN format('Failed Login Attempt: %s', COALESCE(NULLIF(BTRIM(NEW.username_snapshot), ''), 'Unknown Account'))
        WHEN 'SESSION_EXPIRED' THEN format('Session Expired: %s', v_actor_disp)
        WHEN 'NEW_DEVICE_ALERT' THEN format('New Device Access Alert: %s', v_actor_disp)
        WHEN 'SESSION_REVOKED' THEN format('Session Revoked: %s', COALESCE(NULLIF(BTRIM(NEW.target_username_snapshot), ''), v_actor_disp))
        WHEN 'PASSWORD_CHANGED' THEN format('Password Updated: %s', v_actor_disp)
        WHEN 'USER_CREATED' THEN format('New ERP User Created: %s', COALESCE(NULLIF(BTRIM(NEW.target_username_snapshot), ''), v_actor_disp))
        WHEN 'USER_UPDATED' THEN format('User Profile Updated: %s', COALESCE(NULLIF(BTRIM(NEW.target_username_snapshot), ''), v_actor_disp))
        WHEN 'PERMISSIONS_CHANGED' THEN format('Permissions Updated: %s', COALESCE(NULLIF(BTRIM(NEW.target_username_snapshot), ''), v_actor_disp))
        WHEN 'USER_DEACTIVATED' THEN format('User Deactivated: %s', COALESCE(NULLIF(BTRIM(NEW.target_username_snapshot), ''), v_actor_disp))
        WHEN 'USER_REACTIVATED' THEN format('User Reactivated: %s', COALESCE(NULLIF(BTRIM(NEW.target_username_snapshot), ''), v_actor_disp))
        WHEN 'USER_REMOVED' THEN format('User Removed: %s', COALESCE(NULLIF(BTRIM(NEW.target_username_snapshot), ''), v_actor_disp))
        ELSE format('Security Event (%s): %s', REPLACE(NEW.event_type, '_', ' '), v_actor_disp)
    END;

    PERFORM public.internal_create_erp_notification(
        v_cat,
        'user-management',
        v_sev,
        'OWNER_ONLY',
        v_title,
        format('%s | Device: %s (%s / %s)',
            COALESCE(NULLIF(BTRIM(NEW.details), ''), NEW.event_type),
            COALESCE(NEW.device_type, 'Unknown Device'),
            COALESCE(NEW.os_display, 'Unknown OS'),
            COALESCE(NEW.browser_display, 'Unknown Browser')
        ),
        'SECURITY_EVENT',
        NEW.id,
        NEW.event_code,
        NEW.user_account_id,
        v_actor_disp,
        jsonb_build_object(
            'event_type', NEW.event_type,
            'login_status', NEW.login_status,
            'device_type', NEW.device_type,
            'is_new_device', NEW.is_new_device
        )
    );
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_security_activity_ins ON public.security_login_activity;
CREATE TRIGGER trg_notify_security_activity_ins
    AFTER INSERT ON public.security_login_activity
    FOR EACH ROW EXECUTE FUNCTION public.trg_fn_notify_security_activity();

-- RPC: Automatic 2-Hour Low-Stock Check (also callable manually by Owner)
CREATE OR REPLACE FUNCTION public.rpc_run_low_stock_alert_check(p_force BOOLEAN DEFAULT FALSE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_state RECORD;
    v_low_count INTEGER := 0;
    v_out_count INTEGER := 0;
    v_sample TEXT := '';
    v_hash TEXT := '';
    v_notif_id UUID;
BEGIN
    IF auth.uid() IS NOT NULL AND NOT public.is_owner_user() THEN
        RAISE EXCEPTION 'Unauthorized: Only Owner / Super Admin can run manual low-stock alert scans.';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('erp_2hr_low_stock_alert_check'));

    INSERT INTO public.erp_notification_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
    SELECT * INTO v_state FROM public.erp_notification_state WHERE id = 1 FOR UPDATE;

    IF NOT COALESCE(p_force, FALSE)
       AND v_state.last_low_stock_check_at IS NOT NULL
       AND (NOW() - v_state.last_low_stock_check_at) < INTERVAL '115 minutes' THEN
        RETURN jsonb_build_object(
            'ok', TRUE,
            'skipped', TRUE,
            'reason', 'Checked within the 2-hour schedule window',
            'last_checked_at', v_state.last_low_stock_check_at,
            'low_stock_count', v_state.last_low_stock_count,
            'out_of_stock_count', v_state.last_out_of_stock_count
        );
    END IF;

    SELECT
        COUNT(*) FILTER (WHERE p.current_stock <= p.minimum_stock),
        COUNT(*) FILTER (WHERE p.current_stock = 0)
    INTO v_low_count, v_out_count
    FROM public.products p
    WHERE p.is_active = TRUE;

    SELECT COALESCE(STRING_AGG(sub.line, ', '), '')
    INTO v_sample
    FROM (
        SELECT format('%s (%s pcs)', p.name, p.current_stock) AS line
        FROM public.products p
        WHERE p.is_active = TRUE AND p.current_stock <= p.minimum_stock
        ORDER BY p.current_stock ASC, p.name ASC
        LIMIT 6
    ) sub;

    v_hash := COALESCE(v_low_count, 0)::TEXT || ':' || COALESCE(v_out_count, 0)::TEXT || ':' || COALESCE(v_sample, '');

    UPDATE public.erp_notification_state
    SET last_low_stock_check_at = NOW(),
        last_low_stock_count = COALESCE(v_low_count, 0),
        last_out_of_stock_count = COALESCE(v_out_count, 0),
        last_low_stock_hash = v_hash,
        updated_at = NOW()
    WHERE id = 1;

    IF COALESCE(v_low_count, 0) > 0 THEN
        v_notif_id := public.internal_create_erp_notification(
            'LOW_STOCK',
            'stock',
            CASE WHEN v_out_count > 0 THEN 'CRITICAL' ELSE 'WARNING' END,
            'ALL_PERMITTED',
            format('2-Hour Low-Stock Digest: %s Low (%s Out of Stock)', v_low_count, v_out_count),
            format('%s active product(s) are at or below minimum stock (%s at 0 pcs). Priority items: %s',
                v_low_count,
                v_out_count,
                v_sample
            ),
            'LOW_STOCK_DIGEST',
            NULL,
            TO_CHAR(NOW() AT TIME ZONE 'Asia/Colombo', 'YYYYMMDD-HH24MI'),
            auth.uid(),
            CASE WHEN auth.uid() IS NULL THEN 'Automated 2-Hour Monitor' ELSE NULL END,
            jsonb_build_object(
                'low_stock_count', v_low_count,
                'out_of_stock_count', v_out_count,
                'forced', COALESCE(p_force, FALSE)
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'ok', TRUE,
        'skipped', FALSE,
        'low_stock_count', COALESCE(v_low_count, 0),
        'out_of_stock_count', COALESCE(v_out_count, 0),
        'notification_id', v_notif_id,
        'checked_at', NOW()
    );
END;
$$;

-- RPC: Mark single or all visible notifications read for current user
CREATE OR REPLACE FUNCTION public.rpc_mark_notification_read(
    p_notification_id UUID DEFAULT NULL,
    p_mark_all BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_inserted INTEGER := 0;
BEGIN
    IF v_uid IS NULL OR NOT public.is_owner_user() THEN
        RAISE EXCEPTION 'Unauthorized: Only Owner / Super Admin can mark notifications read.';
    END IF;

    IF COALESCE(p_mark_all, FALSE) THEN
        INSERT INTO public.erp_notification_reads (notification_id, user_id)
        SELECT n.id, v_uid
        FROM public.erp_notifications n
        WHERE NOT EXISTS (
            SELECT 1 FROM public.erp_notification_reads r
            WHERE r.notification_id = n.id AND r.user_id = v_uid
        )
        ON CONFLICT (notification_id, user_id) DO NOTHING;
        GET DIAGNOSTICS v_inserted = ROW_COUNT;
    ELSIF p_notification_id IS NOT NULL THEN
        INSERT INTO public.erp_notification_reads (notification_id, user_id)
        SELECT n.id, v_uid
        FROM public.erp_notifications n
        WHERE n.id = p_notification_id
        ON CONFLICT (notification_id, user_id) DO NOTHING;
        GET DIAGNOSTICS v_inserted = ROW_COUNT;
    END IF;

    RETURN jsonb_build_object('ok', TRUE, 'marked_count', v_inserted);
END;
$$;

-- RPC: Save / Reactivate Push Notification Subscription for current user device
CREATE OR REPLACE FUNCTION public.rpc_upsert_push_subscription(
    p_endpoint TEXT,
    p_p256dh TEXT,
    p_auth TEXT,
    p_device_label TEXT DEFAULT 'Unknown Device',
    p_user_agent TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_sub_id UUID;
BEGIN
    IF v_uid IS NULL OR NOT public.is_owner_user() THEN
        RAISE EXCEPTION 'Unauthorized: Only Owner / Super Admin can enable device push notifications.';
    END IF;

    IF NULLIF(BTRIM(COALESCE(p_endpoint, '')), '') IS NULL
       OR NULLIF(BTRIM(COALESCE(p_p256dh, '')), '') IS NULL
       OR NULLIF(BTRIM(COALESCE(p_auth, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Invalid Web Push subscription keys.';
    END IF;

    INSERT INTO public.erp_push_subscriptions (
        user_id,
        endpoint,
        p256dh,
        auth,
        device_label,
        user_agent,
        is_active,
        last_error,
        last_used_at
    ) VALUES (
        v_uid,
        BTRIM(p_endpoint),
        BTRIM(p_p256dh),
        BTRIM(p_auth),
        LEFT(COALESCE(NULLIF(BTRIM(p_device_label), ''), 'Unknown Device'), 120),
        LEFT(COALESCE(p_user_agent, ''), 300),
        TRUE,
        '',
        NOW()
    )
    ON CONFLICT (endpoint) DO UPDATE SET
        user_id = EXCLUDED.user_id,
        p256dh = EXCLUDED.p256dh,
        auth = EXCLUDED.auth,
        device_label = EXCLUDED.device_label,
        user_agent = EXCLUDED.user_agent,
        is_active = TRUE,
        last_error = '',
        last_used_at = NOW(),
        updated_at = NOW()
    RETURNING id INTO v_sub_id;

    RETURN jsonb_build_object('ok', TRUE, 'id', v_sub_id);
END;
$$;

-- RPC: Deactivate Push Notification Subscription on current device
CREATE OR REPLACE FUNCTION public.rpc_deactivate_push_subscription(p_endpoint TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL OR NOT public.is_owner_user() THEN
        RAISE EXCEPTION 'Unauthorized: Only Owner / Super Admin can manage push subscriptions.';
    END IF;

    UPDATE public.erp_push_subscriptions
    SET is_active = FALSE, updated_at = NOW()
    WHERE endpoint = BTRIM(COALESCE(p_endpoint, ''));

    RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- RPC: Throttled System Error / Operational Event Logger (visible to Owner)
CREATE OR REPLACE FUNCTION public.rpc_log_client_system_error(
    p_title TEXT,
    p_message TEXT,
    p_module_key TEXT DEFAULT 'dashboard',
    p_details JSONB DEFAULT '{}'::JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_safe_module TEXT := CASE
        WHEN p_module_key IN (
            'dashboard','stock','categories','products','factory-dispatch','customers',
            'billing','invoices','salespeople','salesperson-dispatch','salesperson-invoices',
            'salesperson-returns','customer-returns','reports','settings','user-management'
        ) THEN p_module_key
        ELSE 'dashboard'
    END;
    v_clean_title TEXT := LEFT(COALESCE(NULLIF(BTRIM(p_title), ''), 'Application Error'), 200);
BEGIN
    IF v_uid IS NULL OR NOT public.is_active_user() THEN
        RETURN NULL;
    END IF;

    -- Deduplicate identical error bursts within 60 seconds
    IF EXISTS (
        SELECT 1 FROM public.erp_notifications
        WHERE category = 'SYSTEM_ERROR'
          AND actor_user_id = v_uid
          AND title = v_clean_title
          AND created_at > NOW() - INTERVAL '60 seconds'
    ) THEN
        RETURN NULL;
    END IF;

    RETURN public.internal_create_erp_notification(
        'SYSTEM_ERROR',
        v_safe_module,
        'CRITICAL',
        'OWNER_ONLY',
        v_clean_title,
        COALESCE(NULLIF(BTRIM(p_message), ''), 'An unexpected ERP runtime error occurred.'),
        'SYSTEM_ERROR',
        NULL,
        '',
        v_uid,
        NULL,
        COALESCE(p_details, '{}'::JSONB)
    );
END;
$$;

-- Re-lock RPC execution grants cleanly after adding Notification RPCs
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_bootstrap_status() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_resolve_login_email(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_log_failed_login_attempt(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- Enable Realtime on Notification tables
ALTER TABLE public.erp_notifications REPLICA IDENTITY FULL;
ALTER TABLE public.erp_notification_reads REPLICA IDENTITY FULL;
ALTER TABLE public.erp_push_subscriptions REPLICA IDENTITY FULL;
ALTER TABLE public.erp_notification_state REPLICA IDENTITY FULL;

DO $$
DECLARE
    t TEXT;
    notif_tables TEXT[] := ARRAY[
        'erp_notifications',
        'erp_notification_reads',
        'erp_push_subscriptions',
        'erp_notification_state'
    ];
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        FOREACH t IN ARRAY notif_tables
        LOOP
            IF NOT EXISTS (
                SELECT 1 FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime'
                  AND schemaname = 'public'
                  AND tablename = t
            ) THEN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
            END IF;
        END LOOP;
    END IF;
END $$;

-- Optional pg_cron 2-hour schedule (only registered if pg_cron extension is available)
DO $$
DECLARE
    v_job_id BIGINT;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        BEGIN
            SELECT jobid INTO v_job_id FROM cron.job WHERE jobname = 'ataso_low_stock_2hr_check' LIMIT 1;
            IF v_job_id IS NOT NULL THEN
                PERFORM cron.unschedule(v_job_id);
            END IF;
            PERFORM cron.schedule(
                'ataso_low_stock_2hr_check',
                '0 */2 * * *',
                'SELECT public.rpc_run_low_stock_alert_check(FALSE);'
            );
        EXCEPTION
            WHEN OTHERS THEN
                RAISE NOTICE 'pg_cron schedule skipped (%). Client & Edge Function scheduler remains active.', SQLERRM;
        END;
    END IF;
END $$;
