# Luxe Jewelry — Accountless Social Commerce Platform 💍

A production-ready, mobile-first social commerce platform built for high-end boutique jewelry retail. It seamlessly connects **Facebook Messenger**, **Mobile Webviews (No Login / Zero Registration)**, **Telegram Owner Real-time Alerts & Controls**, and **Bakong KHQR Payments** into a unified e-commerce experience.

---

## 🌟 Key Architecture & Highlights

1. **Accountless / Zero Registration (Frictionless Buying):**
   - Customers never need to create an account, register passwords, or download an app.
   - Customers are authenticated through a cryptographically signed HMAC-SHA256 link (`?psid=...&sig=...`) delivered directly inside Facebook Messenger.
   - Prevents impersonation and spoofing with timing-safe constant-time signature validation.

2. **Automated Messenger Integration & Bot Lifecycle:**
   - **Ice Breakers & Quick Replies:** Instant prompt chips above the chat (*"✨ Open Jewelry Store"*, *"💍 How do I place an order?"*, *"📍 Store Location"*).
   - **Get Started Button & Persistent Menu:** In-chat 3-bar hamburger navigation directly opening the catalog.
   - **Smart Auto-Reply & Cooldown:** Automated greetings with configurable in-memory cooldown (`SHOP_LINK_COOLDOWN_MS`) to prevent spamming while guaranteeing instant responses to explicit store requests.
   - **Rich Media Carousels:** Order receipts with photos, order IDs, quantities, and direct links are delivered to the customer's Messenger thread within Meta's 24-hour customer care window.
   - **Automated Shipping Alerts:** Push notifications automatically dispatched to Messenger when an order transitions to `SHIPPED`.

3. **Telegram Real-time Owner Alerts & Action Center:**
   - Instant rich Markdown notifications for every new order submission.
   - Interactive Inline Keyboards allowing the store owner to **Confirm (✅)** or **Cancel (❌)** orders directly from Telegram with a single tap.
   - Interactive `/menu` command with summary metrics, pending order counts, quick status lookups, and inventory alerts.

4. **Owner Admin Web Dashboard:**
   - Mobile-first, responsive inventory and order management panel.
   - HMAC-SHA256 authenticated session (`X-Admin-Token`).
   - Full order lifecycle state machine: `PENDING` ➔ `CONFIRMED` ➔ `SHIPPED` ➔ `CANCELLED` / `RETURNED`.
   - Automatic atomic stock management (inventory decrements upon `CONFIRMED`, automatically returns upon `CANCELLED` or `RETURNED`).
   - Product catalog management with automated image optimization (Sharp: WebP conversion, auto-resizing, compression).
   - Real-time gross sales, revenue, profit margins, and export to CSV.

5. **Local Payments Ready (Cambodia KHQR):**
   - Integrated Bakong KHQR generator with fixed USD-to-KHR exchange rates (`4,100 KHR`).
   - Dynamic deep-link generator for Cambodian mobile banking apps with QR display and fallback.

---

## 🏗️ Technology Stack

| Layer | Technology |
|---|---|
| **Runtime** | Node.js (v20+ / v22 LTS recommended) |
| **Backend Framework** | Express.js (Modular Route/Controller/Service/Repository pattern) |
| **Database** | SQLite3 (`better-sqlite3` in WAL mode for ultra-fast ACID transactions) |
| **Security & Auth** | Node.js Native `crypto` (HMAC-SHA256, `timingSafeEqual`), In-Memory Sliding-Window Rate Limiters |
| **Messaging & Bots** | Meta Graph API v20.0 (`node-fetch`), Telegram Bot API (`node-telegram-bot-api` Long-Polling) |
| **Image Processing** | `sharp` (WebP optimization, max width 800px, quality 80%) |
| **Process Manager** | PM2 |
| **Reverse Proxy / SSL** | Cloudflare Tunnel (`cloudflared`) |

---

## 📂 Project Directory Structure

```
jewelry-shop/
├── .env                              # Environment secrets (git-ignored)
├── .env.example                      # Template environment variables
├── ecosystem.config.js               # PM2 process configuration
├── package.json                      # Project dependencies & scripts
├── setup-messenger-profile.js        # Graph API script for Ice Breakers & Persistent Menu
│
├── public/                           # Frontend Assets & Webviews
│   ├── css/
│   │   └── style.css                 # Custom styles & micro-animations
│   ├── js/
│   │   ├── admin.js                  # Admin dashboard logic & charts
│   │   └── webview.js                # Customer catalog, cart, KHQR & checkout
│   ├── uploads/                      # Processed WebP product images
│   ├── admin.html                    # Admin management panel
│   └── index.html                    # Mobile-first customer store webview
│
├── src/
│   ├── server.js                     # Server entrypoint & graceful shutdown handlers
│   ├── app.js                        # Express app setup, middleware, security headers
│   │
│   ├── config/
│   │   ├── index.js                  # Environment variable validator & exporter
│   │   └── constants.js              # Business constants (cooldowns, rates, statuses)
│   │
│   ├── controllers/
│   │   ├── admin.controller.js       # Admin auth, product upsert, order status transitions
│   │   ├── order.controller.js       # Customer order submissions & receipt queries
│   │   ├── product.controller.js     # Public catalog query endpoints
│   │   └── webhook.controller.js     # Meta Messenger webhook verification & event handler
│   │
│   ├── middlewares/
│   │   ├── adminAuth.js              # Validates X-Admin-Token via HMAC
│   │   ├── rateLimiter.js            # Sliding-window rate limiters for orders & catalog
│   │   └── webhookVerify.js          # Meta X-Hub-Signature-256 HMAC verification
│   │
│   ├── repositories/
│   │   ├── db.js                     # SQLite connection manager & WAL enabler
│   │   ├── order.repository.js       # ACID order queries & transaction wrappers
│   │   └── product.repository.js     # Product queries, stock modifiers & analytics
│   │
│   ├── routes/
│   │   ├── admin.routes.js           # /api/admin/*
│   │   ├── order.routes.js           # /api/orders/*
│   │   ├── product.routes.js         # /api/products/*
│   │   └── webhook.routes.js         # /webhook (GET & POST)
│   │
│   ├── services/
│   │   ├── auth.service.js           # Admin token generator & password checker
│   │   ├── identity.service.js       # Customer PSID cryptographic signer & validator
│   │   ├── image.service.js          # Sharp image pipeline (WebP / auto-orient)
│   │   ├── inventory.service.js      # Stock decrement/restore logic
│   │   ├── messenger.service.js      # Meta Graph API sender (carousels, receipts, text)
│   │   ├── order.service.js          # Order coordinator (DB + Messenger + Telegram)
│   │   └── telegram.service.js       # Telegram bot polling, alerts & inline button handlers
│   │
│   ├── templates/
│   │   ├── messengerCards.js         # Generic carousel builders & quick reply pills
│   │   └── locales/
│   │       ├── en.js                 # English message templates
│   │       └── km.js                 # Khmer (ភាសាខ្មែរ) message templates
│   │
│   └── utils/
│       ├── crypto.js                 # HMAC & timing-safe equality utilities
│       ├── formatters.js             # Currency (USD/KHR) & date formatters
│       └── logger.js                 # Structured console logger
│
└── migrations/                       # Database DDL & initial seed scripts
    ├── 001_init.sql                  # Products, orders, order_items table definitions
    ├── migrate.js                    # SQLite schema migration runner
    └── seed.js                       # Idempotent demo jewelry inventory seeder
```

---

## ⚙️ Environment Variables Reference

Create a `.env` file in the root directory (based on `.env.example`):

```env
PORT=3000
NODE_ENV=production
BASE_URL=https://your-domain.com

# --- Meta App & Messenger ---
APP_SECRET=your_meta_app_secret_here
APP_SESSION_TOKEN=your_meta_page_access_token_here
VERIFY_TOKEN=your_webhook_verify_token_here

# --- Admin Security ---
ADMIN_PASSWORD=your_secure_admin_password_here

# --- Telegram Notifications & Owner Control ---
TELEGRAM_BOT_TOKEN=your_telegram_bot_token_here
TELEGRAM_OWNER_CHAT_ID=your_telegram_user_id_here
TELEGRAM_OWNER_CHAT_ID_2=optional_second_owner_id_here
```

---

## 🚀 Quick Start (Local Development)

```bash
# 1. Install dependencies
npm install

# 2. Run migrations and seed sample jewelry products
npm run migrate
npm run seed

# 3. Start development server with live reload
npm run dev
```

Visit:
- **Customer Store:** `http://localhost:3000`
- **Admin Dashboard:** `http://localhost:3000/admin.html`

---

## 📖 Deployment Guide
For complete step-by-step instructions on deploying to Proxmox LXC, configuring PM2, setting up Cloudflare Tunnels, and configuring Meta Messenger Profile and Webhooks, see [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md).

---

## 🗄️ Backend Database & Data Handling

### 1. Database Engine & Connection (`src/db/index.js`)
The backend uses **SQLite3** via `better-sqlite3`, stored at `shop.db` in the project root and initialized with the following PRAGMAs for concurrency, integrity, and performance:

| PRAGMA | Value | Purpose |
|---|---|---|
| `journal_mode` | `WAL` | Write-Ahead Logging so readers never block writers and writers never block readers |
| `busy_timeout` | `5000` | Waits up to 5 seconds on a write lock before throwing |
| `foreign_keys` | `ON` | Enforces foreign key constraints and `ON DELETE CASCADE` at the DB level |
| `synchronous` | `NORMAL` | Faster disk writes while remaining crash-safe under WAL mode |

Schema changes are managed sequentially via `src/db/migrate.js` across `src/db/migrations/001_*.sql` – `012_*.sql`.

---

### 2. Entity-Relationship Diagram

```mermaid
erDiagram
    categories ||--o{ products : "categorizes (by name)"
    products ||--o{ product_variants : "has variants (CASCADE)"
    products ||--o{ order_items : "referenced by"
    orders ||--o{ order_items : "contains (CASCADE)"
    pos_sales ||--o{ pos_sale_items : "contains (CASCADE)"
    facebook_profiles ||--o{ orders : "tracks psid & 24h window"

    categories {
        INTEGER id PK
        TEXT name UK
    }

    products {
        TEXT id PK
        TEXT name
        TEXT category
        REAL import_price
        REAL sell_price
        INTEGER stock
        TEXT photo_url
        TEXT variants
        INTEGER has_variants
        INTEGER is_active
        DATETIME created_at
        DATETIME updated_at
    }

    product_variants {
        TEXT id PK
        TEXT product_id FK
        TEXT color_name
        REAL import_price
        REAL sell_price
        INTEGER stock
        TEXT photo_url
        INTEGER is_active
        DATETIME created_at
        DATETIME updated_at
    }

    orders {
        TEXT id PK
        TEXT psid
        TEXT status
        REAL total_amount
        TEXT customer_name
        TEXT phone
        TEXT address
        TEXT note
        TEXT payment_method
        TEXT facebook_name
        DATETIME shipped_at
        DATETIME created_at
        DATETIME updated_at
    }

    order_items {
        INTEGER id PK
        TEXT order_id FK
        TEXT product_id FK
        TEXT variant_id
        INTEGER quantity
        REAL unit_price
        REAL import_price
    }

    pos_sales {
        TEXT id PK
        REAL total_amount
        REAL total_cost
        INTEGER item_count
        TEXT payment_method
        TEXT note
        TEXT status
        DATETIME created_at
        DATETIME updated_at
    }

    pos_sale_items {
        INTEGER id PK
        TEXT sale_id FK
        TEXT product_id
        TEXT variant_id
        TEXT product_name
        TEXT variant_name
        INTEGER quantity
        REAL unit_price
        REAL import_price
    }

    facebook_profiles {
        TEXT psid PK
        TEXT name
        TEXT status
        DATETIME first_interaction_at
        DATETIME last_interaction_at
        DATETIME updated_at
    }
```

---

### 3. Tables & Relationships

| Table | Primary Key | Foreign Keys / Relationships | Purpose & Key Columns |
|---|---|---|---|
| **`categories`** | `id` (`INTEGER`) | Logical link to `products.category` | Dynamic store categories (`name` `UNIQUE`). |
| **`products`** | `id` (`TEXT` SKU) | Parent of `product_variants` and `order_items` | Core catalog item (`import_price`, `sell_price`, `stock`, `has_variants`, `is_active` soft-delete flag). Auto-updates `updated_at` via `trg_products_updated_at`. |
| **`product_variants`** | `id` (`TEXT` SKU) | `product_id` → `products(id)` (`ON DELETE CASCADE`) | Color/style SKUs (`color_name`, variant-level `import_price`, `sell_price`, `stock`, `photo_url`, `is_active`). |
| **`orders`** | `id` (`TEXT`, e.g. `ORD-xxxxxx`) | Parent of `order_items`; `psid` links to `facebook_profiles(psid)` | Customer orders. `status` constrained to `PENDING`, `CONFIRMED`, `SHIPPED`, `CANCELLED`, `RETURNED`, `COMPLETED`. Tracks `payment_method` (`COD`, `KHQR`, `VET`), `facebook_name`, and `shipped_at`. Auto-updates `updated_at` via `trg_orders_updated_at`. |
| **`order_items`** | `id` (`INTEGER`) | `order_id` → `orders(id)` (`ON DELETE CASCADE`); `product_id` → `products(id)` | Line items with optional `variant_id`, `quantity`, and frozen price/cost snapshots (`unit_price`, `import_price`) at order time. |
| **`pos_sales`** | `id` (`TEXT`, e.g. `QS-...`) | Parent of `pos_sale_items` | In-person Quick Sell POS transactions (`total_amount`, `total_cost`, `item_count`, `payment_method`, `status` `COMPLETED` or `RESTOCKED`). |
| **`pos_sale_items`** | `id` (`INTEGER`) | `sale_id` → `pos_sales(id)` (`ON DELETE CASCADE`) | POS line-item snapshot (`product_id`, `variant_id`, `product_name`, `variant_name`, `quantity`, `unit_price`, `import_price`). |
| **`facebook_profiles`** | `psid` (`TEXT`) | Logical 1-to-many with `orders.psid` | Persistent cache for Meta PSID profile names (`name`, `status`) and interaction timestamps (`first_interaction_at`, `last_interaction_at`) for Meta's 24h messaging window. |

**Database Indexes:**
- `products`: `idx_products_category`, `idx_products_has_variants`
- `product_variants`: `idx_product_variants_product`
- `orders`: `idx_orders_psid`, `idx_orders_status`, `idx_orders_created_at` (`DESC`), `idx_orders_shipped_at`
- `order_items`: `idx_order_items_order`
- `pos_sales`: `idx_pos_sales_created_at` (`DESC`), `idx_pos_sales_status`, `pos_sale_items`: `idx_pos_sale_items_sale_id`
- `facebook_profiles`: `idx_fb_profiles_psid`, `idx_fb_profiles_last_interaction`

---

### 4. Data Handling & Lifecycle Flows

1. **Order Validation & Price/Cost Snapshotting (`src/services/order.service.js`):**
   - `validateAndPrepareCart` verifies the customer's HMAC-SHA256 `psid` + `sig` (`identity.service.js`), consolidates duplicate cart items by `productId + variantId`, checks soft stock availability, and computes `totalAmount` strictly from DB prices (never trusting client-submitted prices).
   - Both `unit_price` and `import_price` are copied onto `order_items` when an order is created so historical revenue and gross-profit analytics remain accurate even if catalog prices change later.

2. **Atomic Inventory & Order State Machine (`src/repositories/order.repository.js`):**
   - **`PENDING` → `CONFIRMED` (`confirmOrder`):** Runs inside a `db.transaction(...)`. Decrements `product_variants.stock` (and recalculates parent `products.stock = SUM(active variants)`) or `products.stock` directly. If any item lacks sufficient stock, the entire transaction rolls back.
   - **`CONFIRMED` → `CANCELLED` (`cancelOrder`) & `SHIPPED` → `RETURNED` (`returnOrder`):** Atomically restores stock inside `db.transaction(...)`.
   - **`PENDING` → `CANCELLED`:** Marks cancelled with no stock change (stock is never decremented while `PENDING`).
   - **`SHIPPED` → `COMPLETED`:** Records `shipped_at` on dispatch and supports automated 7-day delivery completion (`autoDeliverShippedOrders`).

3. **Pay-First Bakong KHQR & Quota Protection (`src/services/bakong.service.js`, `src/controllers/payments.controller.js`):**
   - Selecting **KHQR** calls `POST /api/payments/khqr-session` (`prepareKhqrSession`), which validates the cart and generates a dynamic USD-locked QR (`md5`) **without** writing an order to SQLite or sending Messenger/Telegram alerts.
   - `checkPaymentByMd5(md5)` uses an in-memory `md5CheckCache` (12s TTL for unpaid checks via `BAKONG_CHECK_CACHE_MS`, permanent for paid) and supports `BAKONG_MOCK_PAID=true` for zero-quota local testing.
   - Once Bakong confirms payment, `POST /api/orders` is called with `payment_verified_md5`, which creates and immediately confirms the order (`confirmOrder`). If a customer explicitly taps **"I've Paid — Notify Shop"** before Bakong detects payment, a `PENDING` order is created for manual owner verification.

4. **Quick Sell POS Transactions (`src/repositories/pos.repository.js`):**
   - `createSale` executes inside a single `db.transaction(...)` to verify stock, decrement `product_variants` / `products` stock, and insert the `pos_sales` + `pos_sale_items` cost/revenue snapshot.

5. **Profile Caching, Media & Security:**
   - **Messenger Profile Cache:** `facebook_profiles` caches resolved customer names to avoid redundant Meta Graph API lookups and records `last_interaction_at` to enforce Meta's 24-hour messaging window.
   - **Image Pipeline (`src/services/image.service.js`):** Uploaded product photos are resized (max 800px) and converted to WebP (`public/uploads/`) via `sharp`.
   - **Auth & Rate Limiting:** Admin routes require HMAC-SHA256 `X-Admin-Token` (`adminAuth.js`); public order/payment endpoints are protected by sliding-window rate limiters (`rateLimiter.js`).
