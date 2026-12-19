# ATASO BOOK INDUSTRIES — Stock Inventory Management & Billing ERP

A lightweight, fast, responsive web application for **ATASO BOOK INDUSTRIES** (No. 5, Dehianga, Muruthalawa, Kandy, Sri Lanka) built using **HTML5, CSS3, Vanilla JavaScript**, and **Supabase** (PostgreSQL + Authentication + Row Level Security + Realtime).

---

## Project Structure

```text
ATASO-BOOK-INDUSTRIES/
├── index.html          # Main responsive application shell (12 modules + Realtime badge)
├── style.css           # Corporate navy/white theme + mobile/tablet/print CSS
├── script.js           # Supabase Auth, Realtime subscriptions, ERP logic, PDF & Excel exports
├── supabase-config.js  # Supabase Project URL & Publishable Key (no secret/service_role keys)
├── database.sql        # Supabase schema, RLS policies, Realtime publication & seeded stock
├── .gitignore          # Protects .env and secret credentials from Git commits
└── README.md           # Setup, deployment & cross-device sync instructions
```

---

## Key Features

- **Centralized Supabase PostgreSQL + Realtime Sync**: Real-time synchronization (`postgres_changes`) across **PC, iPhone, and tablet**, with automatic WebSocket reconnection, online/offline recovery, and iOS/mobile `visibilitychange` data refresh.
- **Direct Single-Owner Mode (No Sign-In Page)**: Opens straight into the ERP Dashboard without a Sign-In or Create Account screen for fast personal use across PC, iPhone, and tablet. *(Keep your hosted URL private or behind private host access control.)*
- **Pre-Seeded Catalog & Current Factory Stock**:
  - 9 Categories (`EX`, `CR`, `PR`, `DR`, `BD`, `B5`, `Graph Books`, `Science Books`, `Other Products`)
  - 97 unique product-price items (`ABI-001`–`ABI-097`) from `ITEM LIST 2.pdf` (`ABI-029` `B5 120P #` updated to Rs. 245.00), aligned by category, page size, and ruling (`PR 80P`s grouped together, etc.)
  - 52 current stock quantities (`62,971` total units) with `minimum_stock = 500` on every item
  - 4 missing-price (`-`) items flagged for manual price entry + 7 duplicate review records queued under **Products → Review Duplicates**
- **Warehouse Stock Movement Formula**:
  `Warehouse Stock = Opening Stock + Factory Dispatch (IN) - Salesperson Dispatch (OUT) - Customer Billing (OUT) + Cancelled Invoice Reversals`
- **Transaction-Safe Stock Operations**: Factory dispatches (Goods IN to Warehouse), salesperson dispatches (Goods OUT), customer invoices (Goods OUT), invoice cancellations (reversal IN), and deletions run inside PostgreSQL `FOR UPDATE` row-locking RPC transactions with idempotency protection.
- **Customer Billing & Sequential Discounts**:
  1. `Amount After First Discount = Original Retail Total × 0.75` (25% first discount)
  2. `Final Payable = Amount After First Discount × (1 - Additional Discount / 100)`
- **9 Reports & Exports**: PDF & Excel (`.xlsx`) exports for all 9 reports + A4 PDF invoices and dispatch notes.

---

## 1. Apply Database Schema in Supabase

1. Open your Supabase project (`https://itawlewzjqxfilgvmlqa.supabase.co`).
2. Go to **SQL Editor** → **New Query**.
3. Copy and paste the full contents of `database.sql` and click **Run**.
   - Creates missing tables safely (`CREATE TABLE IF NOT EXISTS`) without overwriting existing business records.
   - Enables Row Level Security (RLS) on all tables.
   - Enables **Supabase Realtime** (`supabase_realtime` publication + `REPLICA IDENTITY FULL`) on all ERP tables.
   - Seeds the 9 categories, all 97 products (`minimum_stock = 500`), and 52 initial stock quantities idempotently (skipping already-existing products without overwriting business records).
4. **Private Use Notice**: Because the Sign-In page is removed for direct single-owner use, keep the project private on your devices or behind host-level access protection rather than sharing the URL publicly.

---

## 2. Run & Test Cross-Device Sync (PC + iPhone + Tablet)

1. Serve the project over HTTP/HTTPS (e.g. VS Code Live Server, `npx serve .`, or deploy to Netlify / Cloudflare Pages).
2. Open the URL on your **PC** and **iPhone/tablet**.
3. Open the app on each device (`Live Sync` badge turns green once `database.sql` has been run in Supabase).
4. Create an invoice or dispatch on your **PC** — the **iPhone** automatically updates stock quantities and invoice history in real time via Supabase Realtime.
