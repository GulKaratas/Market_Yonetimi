-- Marketim — Aile İçi Ortak Bulut Veritabanı Şeması (Supabase / PostgreSQL)
-- Kurulum: Supabase Dashboard -> SQL Editor -> New Query -> yapıştır ve "Run" tıkla.

create table if not exists public.products (
  id text primary key,
  name text not null,
  barcode text not null default '',
  brand text not null default '',
  category text not null default '',
  category_id text,
  unit text not null default 'Adet',
  purchase_price double precision not null default 0,
  sale_price double precision not null default 0,
  stock_quantity double precision not null default 0,
  image_url text,
  created_at text not null default '',
  updated_at text not null default ''
);

create index if not exists idx_products_barcode on public.products (barcode);

create table if not exists public.price_history (
  id text primary key,
  product_id text not null,
  purchase_price double precision not null default 0,
  sale_price double precision not null default 0,
  changed_at text not null default '',
  note text
);

create index if not exists idx_price_history_product_id on public.price_history (product_id);

create table if not exists public.competitor_prices (
  id text primary key,
  product_id text not null,
  barcode text not null default '',
  market_name text not null default '',
  market_id text not null default '',
  source text not null default 'manual',
  price double precision not null default 0,
  previous_price double precision,
  discount boolean not null default false,
  promotion_text text,
  currency text not null default 'TRY',
  updated_at text not null default ''
);

create index if not exists idx_competitor_prices_product_id on public.competitor_prices (product_id);

create table if not exists public.store_settings (
  id text primary key default 'default',
  market_name text not null default 'SEHER GIDA',
  updated_at text not null default ''
);

insert into public.store_settings (id, market_name, updated_at)
values ('default', 'SEHER GIDA', now()::text)
on conflict (id) do nothing;

create table if not exists public.sales (
  id text primary key,
  total_amount double precision not null default 0,
  total_cost double precision not null default 0,
  total_profit double precision not null default 0,
  item_count double precision not null default 0,
  created_at text not null default ''
);

create table if not exists public.sale_items (
  id text primary key,
  sale_id text not null,
  product_id text not null,
  product_name text not null default '',
  barcode text not null default '',
  quantity double precision not null default 0,
  unit_price double precision not null default 0,
  unit_cost double precision not null default 0,
  line_total double precision not null default 0
);

create index if not exists idx_sale_items_sale_id on public.sale_items (sale_id);

-- RLS: Aile içi ortak kullanım (yalnızca uygulamanın anon anahtarıyla erişilir).
alter table public.products enable row level security;
alter table public.price_history enable row level security;
alter table public.competitor_prices enable row level security;
alter table public.store_settings enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;

drop policy if exists "family_all_products" on public.products;
create policy "family_all_products" on public.products for all to anon, authenticated using (true) with check (true);

drop policy if exists "family_all_price_history" on public.price_history;
create policy "family_all_price_history" on public.price_history for all to anon, authenticated using (true) with check (true);

drop policy if exists "family_all_competitor_prices" on public.competitor_prices;
create policy "family_all_competitor_prices" on public.competitor_prices for all to anon, authenticated using (true) with check (true);

drop policy if exists "family_all_store_settings" on public.store_settings;
create policy "family_all_store_settings" on public.store_settings for all to anon, authenticated using (true) with check (true);

drop policy if exists "family_all_sales" on public.sales;
create policy "family_all_sales" on public.sales for all to anon, authenticated using (true) with check (true);

drop policy if exists "family_all_sale_items" on public.sale_items;
create policy "family_all_sale_items" on public.sale_items for all to anon, authenticated using (true) with check (true);

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table
  public.products,
  public.price_history,
  public.competitor_prices,
  public.store_settings,
  public.sales,
  public.sale_items
to anon, authenticated;
