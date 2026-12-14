-- ============================================================================
-- جوستو — سكيما Supabase كاملة
-- الصق الملف ده كله في Supabase → SQL Editor → New query → Run.
-- آمن لو اتشغل أكتر من مرة (كل حاجة if not exists / on conflict do nothing).
-- فيه: الأنواع، الجداول، القيود، الـ triggers، الفهارس، RLS، التخزين، الدوال، البيانات التجريبية.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------- 1) الأنواع ----------
do $$ begin
  create type admin_role as enum ('owner','manager','cashier');
exception when duplicate_object then null; end $$;
do $$ begin
  create type order_status as enum ('pending_payment','placed','accepted','preparing','out_for_delivery','delivered','rejected','canceled');
exception when duplicate_object then null; end $$;
do $$ begin
  create type payment_method as enum ('vodafone_cash','instapay','cash_on_delivery');
exception when duplicate_object then null; end $$;
do $$ begin
  create type payment_status as enum ('unpaid','awaiting_review','paid','refused','refunded');
exception when duplicate_object then null; end $$;
do $$ begin
  create type order_type as enum ('delivery','pickup');
exception when duplicate_object then null; end $$;
do $$ begin
  create type product_state as enum ('active','hidden','sold_out');
exception when duplicate_object then null; end $$;
do $$ begin
  create type invoice_status as enum ('issued','void');
exception when duplicate_object then null; end $$;
do $$ begin
  create type option_kind as enum ('single','multi');
exception when duplicate_object then null; end $$;

-- ---------- 2) الجداول ----------
create table if not exists admin_users (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete cascade,
  name text not null,
  email text not null unique,
  phone text,
  role admin_role not null default 'cashier',
  is_active boolean not null default true,
  last_login_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists admin_sessions (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null references admin_users(id) on delete cascade,
  token_hash text not null unique,
  ip text,
  user_agent text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint categories_name_len check (char_length(name) between 2 and 40)
);

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references categories(id),
  name text not null,
  slug text not null unique,
  description text not null default '',
  base_price numeric(10,2) not null,
  image_path text,
  state product_state not null default 'active',
  is_featured boolean not null default false,
  badge text,
  calories int,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_price_nonneg check (base_price >= 0),
  constraint products_badge_valid check (badge is null or badge = '' or badge in ('جديد','الأكثر طلبًا','حار')),
  constraint products_calories_pos check (calories is null or calories > 0)
);

create table if not exists product_sizes (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  name text not null,
  price_delta numeric(10,2) not null default 0,
  is_default boolean not null default false,
  sort_order int not null default 0
);

create table if not exists option_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind option_kind not null,
  min_select int not null default 0,
  max_select int not null default 1,
  is_required boolean not null default false,
  sort_order int not null default 0,
  constraint option_groups_select_range check (min_select >= 0 and max_select >= min_select and max_select <= 10)
);

create table if not exists option_items (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references option_groups(id) on delete cascade,
  name text not null,
  price_delta numeric(10,2) not null default 0,
  is_active boolean not null default true,
  sort_order int not null default 0
);

create table if not exists product_option_groups (
  product_id uuid not null references products(id) on delete cascade,
  group_id uuid not null references option_groups(id) on delete cascade,
  sort_order int not null default 0,
  primary key (product_id, group_id)
);

create table if not exists delivery_zones (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  fee numeric(10,2) not null default 0,
  min_order numeric(10,2) not null default 0,
  eta_minutes int not null default 30,
  is_active boolean not null default true,
  sort_order int not null default 0,
  constraint delivery_zones_fee_nonneg check (fee >= 0),
  constraint delivery_zones_min_nonneg check (min_order >= 0)
);

create table if not exists customers (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique,
  name text not null,
  email text,
  admin_note text,
  created_at timestamptz not null default now(),
  constraint customers_phone_eg check (phone ~ '^01[0-9]{9}$')
);

create table if not exists addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id),
  zone_id uuid not null references delivery_zones(id),
  label text,
  street text not null,
  building text,
  floor text,
  apartment text,
  landmark text not null,
  notes text,
  created_at timestamptz not null default now(),
  constraint addresses_street_len check (char_length(street) between 5 and 200),
  constraint addresses_landmark_required check (btrim(landmark) <> '')
);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  customer_id uuid not null references customers(id),
  address_id uuid references addresses(id),
  type order_type not null,
  zone_id uuid references delivery_zones(id),
  status order_status not null default 'placed',
  subtotal numeric(10,2) not null,
  delivery_fee numeric(10,2) not null default 0,
  discount numeric(10,2) not null default 0,
  total numeric(10,2) not null,
  payment_method payment_method not null,
  payment_status payment_status not null default 'unpaid',
  customer_note text,
  admin_note text,
  rejection_reason text,
  pay_to text,
  idempotency_key text unique,
  scheduled_for timestamptz,
  placed_at timestamptz,
  accepted_at timestamptz,
  delivered_at timestamptz,
  canceled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint orders_code_format check (code ~ '^G-[0-9]{6}-[A-Z2-9]{4}$'),
  constraint orders_total_formula check (total = subtotal + delivery_fee - discount),
  constraint orders_money_nonneg check (subtotal >= 0 and delivery_fee >= 0 and discount >= 0 and total >= 0),
  constraint orders_delivery_needs_address check (type <> 'delivery' or (address_id is not null and zone_id is not null))
);

create table if not exists order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  product_id uuid references products(id) on delete restrict,
  product_name text not null,
  size_name text,
  unit_price numeric(10,2) not null,
  qty int not null,
  line_total numeric(10,2) not null,
  note text,
  constraint order_items_qty_pos check (qty > 0),
  constraint order_items_line_total check (line_total = unit_price * qty)
);

create table if not exists order_item_options (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references order_items(id) on delete cascade,
  option_item_id uuid references option_items(id) on delete set null,
  option_name text not null,
  price_delta numeric(10,2) not null default 0
);

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id),
  method payment_method not null,
  status payment_status not null,
  amount numeric(10,2) not null,
  sender_number text,
  reference text,
  proof_path text,
  reviewed_by uuid references admin_users(id),
  reviewed_at timestamptz,
  note text,
  created_at timestamptz not null default now(),
  constraint payments_amount_sign check (amount > 0 or (status = 'refunded' and amount < 0)),
  constraint payments_reference_required check (method = 'cash_on_delivery' or status = 'refunded' or (reference is not null and btrim(reference) <> ''))
);

create table if not exists invoices (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id),
  number text not null unique,
  status invoice_status not null default 'issued',
  subtotal numeric(10,2) not null,
  delivery_fee numeric(10,2) not null default 0,
  discount numeric(10,2) not null default 0,
  total numeric(10,2) not null,
  issued_by uuid not null references admin_users(id),
  issued_at timestamptz not null default now(),
  printed_count int not null default 0,
  void_reason text,
  constraint invoices_number_format check (number ~ '^INV-[0-9]{8}-[0-9]{4,}$'),
  constraint invoices_total_formula check (total = subtotal + delivery_fee - discount),
  constraint invoices_void_reason check (status <> 'void' or (void_reason is not null and btrim(void_reason) <> ''))
);

create table if not exists invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices(id),
  description text not null,
  qty int not null,
  unit_price numeric(10,2) not null,
  line_total numeric(10,2) not null,
  constraint invoice_items_qty_pos check (qty > 0)
);

create table if not exists settings (
  key text primary key,
  value text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references admin_users(id)
);

create table if not exists media (
  id uuid primary key default gen_random_uuid(),
  path text not null,
  mime text not null,
  width int not null,
  height int not null,
  byte_size int not null,
  uploaded_by uuid references admin_users(id),
  created_at timestamptz not null default now(),
  constraint media_webp_only check (mime = 'image/webp'),
  constraint media_max_width check (width <= 1200),
  constraint media_max_size check (byte_size <= 409600)
);

create table if not exists audit_log (
  id bigserial primary key,
  admin_user_id uuid references admin_users(id),
  action text not null,
  entity text not null,
  entity_id text not null,
  before jsonb,
  after jsonb,
  ip text,
  created_at timestamptz not null default now()
);

create table if not exists order_events (
  id bigserial primary key,
  order_id uuid not null references orders(id),
  from_status order_status,
  to_status order_status not null,
  by_admin_id uuid references admin_users(id),
  note text,
  created_at timestamptz not null default now()
);

-- ---------- 3) الفهارس ----------
create index if not exists orders_status_placed_idx on orders (status, placed_at desc);
create index if not exists orders_customer_idx on orders (customer_id);
create index if not exists order_items_order_idx on order_items (order_id);
create index if not exists payments_order_idx on payments (order_id);
create index if not exists invoices_order_idx on invoices (order_id);
create index if not exists products_cat_sort_idx on products (category_id, sort_order);
create index if not exists order_events_order_idx on order_events (order_id);
create index if not exists audit_log_created_idx on audit_log (created_at desc);
create unique index if not exists invoices_one_issued_per_order on invoices (order_id) where status = 'issued';
create unique index if not exists product_sizes_one_default on product_sizes (product_id) where is_default;

-- ---------- 4) الـ triggers ----------
create or replace function gusto_touch_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists products_touch on products;
create trigger products_touch before update on products for each row execute function gusto_touch_updated_at();
drop trigger if exists orders_touch on orders;
create trigger orders_touch before update on orders for each row execute function gusto_touch_updated_at();
drop trigger if exists settings_touch on settings;
create trigger settings_touch before update on settings for each row execute function gusto_touch_updated_at();

create or replace function gusto_forbid_mutation() returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = 'restrict_violation';
end $$;

drop trigger if exists audit_log_append_only on audit_log;
create trigger audit_log_append_only before update or delete on audit_log for each row execute function gusto_forbid_mutation();
drop trigger if exists order_events_append_only on order_events;
create trigger order_events_append_only before update or delete on order_events for each row execute function gusto_forbid_mutation();
drop trigger if exists invoice_items_append_only on invoice_items;
create trigger invoice_items_append_only before update or delete on invoice_items for each row execute function gusto_forbid_mutation();

create or replace function gusto_invoice_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'invoices are never deleted' using errcode = 'restrict_violation';
  end if;
  if new.number <> old.number or new.order_id <> old.order_id or new.subtotal <> old.subtotal
     or new.delivery_fee <> old.delivery_fee or new.discount <> old.discount or new.total <> old.total
     or new.issued_by <> old.issued_by or new.issued_at <> old.issued_at then
    raise exception 'issued invoice is locked' using errcode = 'restrict_violation';
  end if;
  if new.printed_count < old.printed_count then
    raise exception 'printed_count cannot decrease' using errcode = 'restrict_violation';
  end if;
  if old.status = 'void' and (new.status <> 'void' or new.void_reason is distinct from old.void_reason) then
    raise exception 'void invoice is locked' using errcode = 'restrict_violation';
  end if;
  if new.status = 'void' and (new.void_reason is null or btrim(new.void_reason) = '') then
    raise exception 'void reason is required' using errcode = 'check_violation';
  end if;
  return new;
end $$;

drop trigger if exists invoices_guard on invoices;
create trigger invoices_guard before update or delete on invoices for each row execute function gusto_invoice_guard();

-- ربط مستخدم Supabase Auth بجدول الأدمن: أول مستخدم بيبقى owner، والباقي cashier
create or replace function gusto_handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role admin_role;
begin
  if exists (select 1 from admin_users) then
    v_role := 'cashier';
  else
    v_role := 'owner';
  end if;
  insert into admin_users (auth_user_id, name, email, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)), new.email, v_role)
  on conflict (email) do update set auth_user_id = excluded.auth_user_id;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function gusto_handle_new_user();

create or replace function is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from admin_users a where a.auth_user_id = auth.uid() and a.is_active);
$$;

create or replace function current_admin_id() returns uuid language sql stable security definer set search_path = public as $$
  select a.id from admin_users a where a.auth_user_id = auth.uid() and a.is_active limit 1;
$$;

-- ---------- 5) RLS ----------
alter table admin_users enable row level security;
alter table admin_sessions enable row level security;
alter table categories enable row level security;
alter table products enable row level security;
alter table product_sizes enable row level security;
alter table option_groups enable row level security;
alter table option_items enable row level security;
alter table product_option_groups enable row level security;
alter table delivery_zones enable row level security;
alter table customers enable row level security;
alter table addresses enable row level security;
alter table orders enable row level security;
alter table order_items enable row level security;
alter table order_item_options enable row level security;
alter table payments enable row level security;
alter table invoices enable row level security;
alter table invoice_items enable row level security;
alter table settings enable row level security;
alter table media enable row level security;
alter table audit_log enable row level security;
alter table order_events enable row level security;

-- قراءة عامة للبيانات اللي بتظهر في الموقع
do $$
declare t text;
begin
  foreach t in array array['categories','products','product_sizes','option_groups','option_items','product_option_groups','delivery_zones','settings']
  loop
    execute format('drop policy if exists %I on %I', t || '_public_read', t);
    execute format('create policy %I on %I for select using (true)', t || '_public_read', t);
    execute format('drop policy if exists %I on %I', t || '_admin_write', t);
    execute format('create policy %I on %I for all to authenticated using (is_admin()) with check (is_admin())', t || '_admin_write', t);
  end loop;
end $$;

-- الأدمن: قراءة وكتابة على الطلبات والمدفوعات والفواتير
do $$
declare t text;
begin
  foreach t in array array['orders','order_items','order_item_options','payments','invoices','invoice_items','customers','addresses','order_events','audit_log','admin_users','media']
  loop
    execute format('drop policy if exists %I on %I', t || '_admin_all', t);
    execute format('create policy %I on %I for all to authenticated using (is_admin()) with check (is_admin())', t || '_admin_all', t);
  end loop;
end $$;

-- ملاحظة: الزبون المجهول مالوش أي صلاحية مباشرة على orders/payments.
-- كل حاجة بتتم عن طريق الدوال تحت (security definer)، فمفيش بيانات زبون تاني بتتقرا.

-- ---------- 6) التخزين ----------
insert into storage.buckets (id, name, public) values ('products', 'products', true)
  on conflict (id) do update set public = true;
insert into storage.buckets (id, name, public) values ('proofs', 'proofs', false)
  on conflict (id) do update set public = false;

drop policy if exists products_public_read on storage.objects;
create policy products_public_read on storage.objects for select using (bucket_id = 'products');
drop policy if exists products_admin_write on storage.objects;
create policy products_admin_write on storage.objects for all to authenticated
  using (bucket_id = 'products' and is_admin()) with check (bucket_id = 'products' and is_admin());

drop policy if exists proofs_anon_upload on storage.objects;
create policy proofs_anon_upload on storage.objects for insert to anon with check (bucket_id = 'proofs');
drop policy if exists proofs_admin_read on storage.objects;
create policy proofs_admin_read on storage.objects for select to authenticated
  using (bucket_id = 'proofs' and is_admin());

-- ---------- 7) الإعدادات الافتراضية ----------
insert into settings (key, value) values
  ('restaurant_name','جوستو'),
  ('phone',''),
  ('whatsapp',''),
  ('city',''),
  ('address',''),
  ('logo_path',''),
  ('hours', '{"0":[{"from":"12:00","to":"16:00"},{"from":"18:00","to":"02:00"}],"1":[{"from":"12:00","to":"16:00"},{"from":"18:00","to":"02:00"}],"2":[{"from":"12:00","to":"16:00"},{"from":"18:00","to":"02:00"}],"3":[{"from":"12:00","to":"16:00"},{"from":"18:00","to":"02:00"}],"4":[{"from":"12:00","to":"16:00"},{"from":"18:00","to":"02:00"}],"5":[{"from":"12:00","to":"16:00"},{"from":"18:00","to":"02:00"}],"6":[{"from":"12:00","to":"16:00"},{"from":"18:00","to":"02:00"}]}'),
  ('temporarily_closed','0'),
  ('closed_message',''),
  ('min_order_global','0'),
  ('delivery_eta_minutes','35'),
  ('free_delivery_over','0'),
  ('pickup_eta_minutes','20'),
  ('vodafone_cash_number',''),
  ('instapay_handle',''),
  ('cod_enabled','1'),
  ('wallet_owner_name',''),
  ('receipt_footer',''),
  ('receipt_width_mm','80'),
  ('receipt_copies','1'),
  ('footer_credit_url',''),
  ('footer_credit_text',''),
  ('alert_sound_enabled','1'),
  ('alert_duration_seconds','20')
on conflict (key) do nothing;

-- ---------- 8) المنيو التجريبي ----------
insert into categories (name, slug, sort_order) values
  ('صواريخ','rockets',1), ('توستات','toast',2), ('ساندويتشات','sandwiches',3),
  ('إضافات','extras',4), ('مشروبات','drinks',5), ('عروض','offers',6)
on conflict (slug) do nothing;

insert into delivery_zones (name, fee, min_order, eta_minutes, sort_order)
select * from (values
  ('المنطقة الأولى',10::numeric,50::numeric,30,1),
  ('المنطقة التانية',15::numeric,60::numeric,35,2),
  ('المنطقة التالتة',20::numeric,75::numeric,45,3),
  ('المنطقة الرابعة',25::numeric,100::numeric,55,4)
) as v(name, fee, min_order, eta_minutes, sort_order)
where not exists (select 1 from delivery_zones);

do $$
declare v_sauce uuid; v_extras uuid;
begin
  select id into v_sauce from option_groups where name = 'نوع الصوص' limit 1;
  if v_sauce is null then
    insert into option_groups (name, kind, min_select, max_select, is_required, sort_order)
      values ('نوع الصوص','single',1,1,true,0) returning id into v_sauce;
    insert into option_items (group_id, name, price_delta, sort_order) values
      (v_sauce,'باربكيو',0,0), (v_sauce,'ثوم',0,1), (v_sauce,'رانش',0,2), (v_sauce,'حار',0,3);
  end if;

  select id into v_extras from option_groups where name = 'إضافات' limit 1;
  if v_extras is null then
    insert into option_groups (name, kind, min_select, max_select, is_required, sort_order)
      values ('إضافات','multi',0,5,false,1) returning id into v_extras;
    insert into option_items (group_id, name, price_delta, sort_order) values
      (v_extras,'جبنة زيادة',10,0), (v_extras,'هالبينو',5,1), (v_extras,'صوص زيادة',5,2);
  end if;
end $$;

do $$
declare
  v_cat uuid; v_p uuid; v_sauce uuid; v_extras uuid;
begin
  select id into v_sauce from option_groups where name = 'نوع الصوص' limit 1;
  select id into v_extras from option_groups where name = 'إضافات' limit 1;

  if not exists (select 1 from products where slug = 'rocket-cheese') then
    select id into v_cat from categories where slug = 'rockets';
    insert into products (category_id, name, slug, description, base_price, badge, is_featured, sort_order)
      values (v_cat,'صاروخ بطاطس جبنة','rocket-cheese','بطاطس مقرمشة بحشوة جبنة سايحة',45,'الأكثر طلبًا',true,1)
      returning id into v_p;
    insert into product_sizes (product_id, name, price_delta, is_default, sort_order) values
      (v_p,'عادي',0,true,0), (v_p,'كبير',15,false,1);
    insert into product_option_groups (product_id, group_id, sort_order) values (v_p, v_sauce, 0), (v_p, v_extras, 1);
  end if;

  if not exists (select 1 from products where slug = 'rocket-mozzarella') then
    select id into v_cat from categories where slug = 'rockets';
    insert into products (category_id, name, slug, description, base_price, is_featured, sort_order)
      values (v_cat,'صاروخ بطاطس موتزاريلا','rocket-mozzarella','موتزاريلا بتتمطّ مع كل قضمة',55,true,2)
      returning id into v_p;
    insert into product_sizes (product_id, name, price_delta, is_default, sort_order) values
      (v_p,'عادي',0,true,0), (v_p,'كبير',15,false,1);
    insert into product_option_groups (product_id, group_id, sort_order) values (v_p, v_sauce, 0), (v_p, v_extras, 1);
  end if;

  if not exists (select 1 from products where slug = 'rocket-sausage') then
    select id into v_cat from categories where slug = 'rockets';
    insert into products (category_id, name, slug, description, base_price, sort_order)
      values (v_cat,'صاروخ بطاطس سوسيس','rocket-sausage','بطاطس بحشوة سوسيس متبّل',50,3)
      returning id into v_p;
    insert into product_option_groups (product_id, group_id, sort_order) values (v_p, v_sauce, 0), (v_p, v_extras, 1);
  end if;

  if not exists (select 1 from products where slug = 'rocket-spicy') then
    select id into v_cat from categories where slug = 'rockets';
    insert into products (category_id, name, slug, description, base_price, badge, sort_order)
      values (v_cat,'صاروخ بطاطس حار','rocket-spicy','جبنة وفلفل حار، على مسؤوليتك',48,'حار',4)
      returning id into v_p;
    insert into product_option_groups (product_id, group_id, sort_order) values (v_p, v_sauce, 0), (v_p, v_extras, 1);
  end if;

  if not exists (select 1 from products where slug = 'toast-shawarma') then
    select id into v_cat from categories where slug = 'toast';
    insert into products (category_id, name, slug, description, base_price, is_featured, sort_order)
      values (v_cat,'توست شاورما','toast-shawarma','شاورما فراخ وثوم وبطاطس جوه التوست',55,true,5)
      returning id into v_p;
    insert into product_option_groups (product_id, group_id, sort_order) values (v_p, v_extras, 0);
  end if;

  if not exists (select 1 from products where slug = 'toast-roumi') then
    select id into v_cat from categories where slug = 'toast';
    insert into products (category_id, name, slug, description, base_price, sort_order)
      values (v_cat,'توست جبنة رومي','toast-roumi','جبنة رومي على تحميص دهبي',40,6)
      returning id into v_p;
    insert into product_option_groups (product_id, group_id, sort_order) values (v_p, v_extras, 0);
  end if;

  if not exists (select 1 from products where slug = 'toast-chicken') then
    select id into v_cat from categories where slug = 'toast';
    insert into products (category_id, name, slug, description, base_price, sort_order)
      values (v_cat,'توست فراخ','toast-chicken','صدور فراخ مشوية وصوص',50,7)
      returning id into v_p;
    insert into product_option_groups (product_id, group_id, sort_order) values (v_p, v_extras, 0);
  end if;

  if not exists (select 1 from products where slug = 'sandwich-kofta') then
    select id into v_cat from categories where slug = 'sandwiches';
    insert into products (category_id, name, slug, description, base_price, sort_order)
      values (v_cat,'ساندويتش كفتة','sandwich-kofta','كفتة مشوية وطحينة وسلطة',60,8);
  end if;

  if not exists (select 1 from products where slug = 'plain-fries') then
    select id into v_cat from categories where slug = 'extras';
    insert into products (category_id, name, slug, description, base_price, sort_order)
      values (v_cat,'بطاطس سادة','plain-fries','بطاطس مقلية ملح وخلاص',25,9);
  end if;

  if not exists (select 1 from products where slug = 'pepsi') then
    select id into v_cat from categories where slug = 'drinks';
    insert into products (category_id, name, slug, description, base_price, sort_order)
      values (v_cat,'بيبسي','pepsi','علبة باردة',15,10);
  end if;

  if not exists (select 1 from products where slug = 'water') then
    select id into v_cat from categories where slug = 'drinks';
    insert into products (category_id, name, slug, description, base_price, sort_order)
      values (v_cat,'مياه معدنية','water','زجاجة صغيرة',8,11);
  end if;

  if not exists (select 1 from products where slug = 'rocket-meal') then
    select id into v_cat from categories where slug = 'offers';
    insert into products (category_id, name, slug, description, base_price, badge, sort_order)
      values (v_cat,'وجبة صاروخ + مشروب','rocket-meal','صاروخ جبنة وبيبسي بسعر أحسن',58,'جديد',12);
  end if;
end $$;

-- ---------- 9) الدوال اللي الموقع بينادي عليها ----------

-- إنشاء طلب من الزبون: كل الحسابات على السيرفر، والسعر بيتقرا من قاعدة البيانات بس.
create or replace function place_order(payload jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_name text := btrim(coalesce(payload->>'customer_name',''));
  v_phone text := btrim(coalesce(payload->>'phone',''));
  v_type order_type := coalesce((payload->>'type')::order_type, 'delivery'::order_type);
  v_method payment_method := coalesce((payload->>'payment_method')::payment_method, 'cash_on_delivery'::payment_method);
  v_zone delivery_zones;
  v_customer uuid;
  v_address uuid;
  v_code text;
  v_order uuid;
  v_existing orders;
  v_subtotal numeric(10,2) := 0;
  v_fee numeric(10,2) := 0;
  v_discount numeric(10,2) := 0;
  v_total numeric(10,2);
  v_free numeric(10,2) := 0;
  v_item jsonb;
  v_prod products;
  v_size product_sizes;
  v_opt option_items;
  v_opt_id uuid;
  v_unit numeric(10,2);
  v_qty int;
  v_line numeric(10,2);
  v_item_id uuid;
  v_size_name text;
  v_note text;
  v_status order_status;
  v_pay_status payment_status;
  v_hours jsonb;
  v_dow int;
  v_now time;
  v_open boolean := false;
  v_win jsonb;
  v_key text := nullif(payload->>'idempotency_key','');
  v_code_try int := 0;
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  if v_phone !~ '^01[0-9]{9}$' then raise exception 'رقم الموبايل مش صح، لازم 11 رقم يبدأ بـ01'; end if;
  if char_length(v_name) < 2 then raise exception 'اكتب اسمك'; end if;
  if jsonb_array_length(coalesce(payload->'items','[]'::jsonb)) = 0 then raise exception 'السلة فاضية'; end if;

  if v_key is not null then
    select * into v_existing from orders where idempotency_key = v_key;
    if found then
      return json_build_object('code', v_existing.code, 'total', v_existing.total, 'status', v_existing.status, 'repeated', true);
    end if;
  end if;

  if coalesce((select value from settings where key = 'temporarily_closed'),'0') = '1' then
    raise exception 'المطعم مقفول مؤقتًا، بنرجع قريب';
  end if;

  v_hours := coalesce((select value from settings where key = 'hours')::jsonb, '{}'::jsonb);
  v_dow := extract(dow from (now() at time zone 'Africa/Cairo'))::int;
  v_now := (now() at time zone 'Africa/Cairo')::time;
  for v_win in select * from jsonb_array_elements(coalesce(v_hours->>v_dow::text, '[]')::jsonb) loop
    if (v_win->>'to')::time > (v_win->>'from')::time then
      if v_now >= (v_win->>'from')::time and v_now < (v_win->>'to')::time then v_open := true; end if;
    else
      if v_now >= (v_win->>'from')::time or v_now < (v_win->>'to')::time then v_open := true; end if;
    end if;
  end loop;
  if not v_open then raise exception 'المطعم مقفول دلوقتي، هنفتح قريب'; end if;

  insert into customers (phone, name)
  values (v_phone, v_name)
  on conflict (phone) do update set name = excluded.name
  returning id into v_customer;

  if v_type = 'delivery' then
    select * into v_zone from delivery_zones where id = nullif(payload->>'zone_id','')::uuid and is_active;
    if not found then raise exception 'اختار منطقة توصيل صح'; end if;
    insert into addresses (customer_id, zone_id, street, building, floor, apartment, landmark, notes)
    values (v_customer, v_zone.id,
            btrim(coalesce(payload->'address'->>'street','')),
            nullif(payload->'address'->>'building',''),
            nullif(payload->'address'->>'floor',''),
            nullif(payload->'address'->>'apartment',''),
            btrim(coalesce(payload->'address'->>'landmark','')),
            nullif(payload->'address'->>'notes',''))
    returning id into v_address;
    if char_length(coalesce(payload->'address'->>'street','')) < 5 then raise exception 'اكتب اسم الشارع'; end if;
    if char_length(btrim(coalesce(payload->'address'->>'landmark',''))) < 3 then raise exception 'اكتب أقرب علامة'; end if;
    v_fee := v_zone.fee;
  end if;

  -- فحص الأصناف وحساب الإجمالي من الأسعار المخزنة
  for v_item in select * from jsonb_array_elements(payload->'items') loop
    select * into v_prod from products where id = nullif(v_item->>'product_id','')::uuid;
    if not found then raise exception 'صنف مش موجود'; end if;
    if v_prod.state <> 'active' then raise exception 'الصنف % خلص', v_prod.name; end if;
    v_qty := coalesce((v_item->>'qty')::int, 1);
    if v_qty < 1 or v_qty > 20 then raise exception 'الكمية لازم بين 1 و20'; end if;
    v_unit := v_prod.base_price;
    v_size_name := nullif(v_item->>'size_name','');
    if v_size_name is not null then
      select * into v_size from product_sizes where product_id = v_prod.id and name = v_size_name;
      if found then v_unit := v_unit + v_size.price_delta; end if;
    end if;
    for v_opt_id in select value::uuid from jsonb_array_elements_text(coalesce(v_item->'options','[]'::jsonb)) loop
      select * into v_opt from option_items where id = v_opt_id;
      if found then v_unit := v_unit + v_opt.price_delta; end if;
    end loop;
    v_line := v_unit * v_qty;
    v_subtotal := v_subtotal + v_line;
  end loop;

  if v_type = 'delivery' then
    if v_subtotal < v_zone.min_order then
      raise exception 'أقل طلب للمنطقة دي % جنيه', v_zone.min_order;
    end if;
    v_free := coalesce((select value from settings where key = 'free_delivery_over')::numeric, 0);
    if v_free > 0 and v_subtotal >= v_free then v_fee := 0; end if;
  else
    v_fee := 0;
  end if;

  v_total := v_subtotal + v_fee - v_discount;
  if v_method = 'cash_on_delivery' then
    v_status := 'placed'; v_pay_status := 'unpaid';
  else
    v_status := 'pending_payment'; v_pay_status := 'unpaid';
  end if;

  -- كود الطلب: G-YYMMDD-XXXX بتاريخ القاهرة
  loop
    v_code_try := v_code_try + 1;
    v_code := 'G-' || to_char(now() at time zone 'Africa/Cairo', 'YYMMDD') || '-' ||
      (select string_agg(substr(v_alphabet, 1 + floor(random()*32)::int, 1), '') from generate_series(1,4));
    exit when not exists (select 1 from orders where code = v_code);
    if v_code_try > 12 then raise exception 'مش عرفنا نولد كود الطلب، جرب تاني'; end if;
  end loop;

  insert into orders (code, customer_id, address_id, type, zone_id, status, subtotal, delivery_fee, discount, total,
                      payment_method, payment_status, customer_note, pay_to, idempotency_key, placed_at)
  values (v_code, v_customer, v_address, v_type, case when v_type = 'delivery' then v_zone.id else null end,
          v_status, v_subtotal, v_fee, v_discount, v_total, v_method, v_pay_status,
          nullif(payload->>'note',''),
          case when v_method = 'vodafone_cash' then (select value from settings where key = 'vodafone_cash_number')
               when v_method = 'instapay' then (select value from settings where key = 'instapay_handle')
               else null end,
          v_key, now())
  returning id into v_order;

  for v_item in select * from jsonb_array_elements(payload->'items') loop
    select * into v_prod from products where id = nullif(v_item->>'product_id','')::uuid;
    v_qty := coalesce((v_item->>'qty')::int, 1);
    v_unit := v_prod.base_price;
    v_size_name := nullif(v_item->>'size_name','');
    if v_size_name is not null then
      select * into v_size from product_sizes where product_id = v_prod.id and name = v_size_name;
      if found then v_unit := v_unit + v_size.price_delta; end if;
    end if;
    for v_opt_id in select value::uuid from jsonb_array_elements_text(coalesce(v_item->'options','[]'::jsonb)) loop
      select * into v_opt from option_items where id = v_opt_id;
      if found then v_unit := v_unit + v_opt.price_delta; end if;
    end loop;
    v_line := v_unit * v_qty;
    insert into order_items (order_id, product_id, product_name, size_name, unit_price, qty, line_total, note)
    values (v_order, v_prod.id, v_prod.name, v_size_name, v_unit, v_qty, v_line, nullif(v_item->>'note',''))
    returning id into v_item_id;

    for v_opt_id in select value::uuid from jsonb_array_elements_text(coalesce(v_item->'options','[]'::jsonb)) loop
      select * into v_opt from option_items where id = v_opt_id;
      if found then
        insert into order_item_options (order_item_id, option_item_id, option_name, price_delta)
        values (v_item_id, v_opt.id, v_opt.name, v_opt.price_delta);
      end if;
    end loop;
  end loop;

  insert into order_events (order_id, from_status, to_status, note)
  values (v_order, null, v_status, 'طلب جديد من الموقع');

  return json_build_object('code', v_code, 'total', v_total, 'status', v_status,
                           'payment_method', v_method, 'pay_to', (select pay_to from orders where id = v_order));
end $$;

-- الزبون بيقول إنه حوّل: بيتسجل كـ awaiting_review والأدمن هو اللي يأكد
create or replace function submit_payment(p_code text, p_sender text, p_reference text, p_proof text default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_order orders;
begin
  select * into v_order from orders where code = p_code;
  if not found then raise exception 'الطلب مش موجود'; end if;
  if v_order.payment_method = 'cash_on_delivery' then raise exception 'الطلب ده كاش عند الاستلام'; end if;
  if v_order.payment_status = 'paid' then return json_build_object('ok', true, 'already', true); end if;
  if btrim(coalesce(p_sender,'')) !~ '^01[0-9]{9}$' then raise exception 'رقم المحفظة مش صح'; end if;
  if char_length(btrim(coalesce(p_reference,''))) < 6 then raise exception 'رقم عملية التحويل قصير'; end if;

  update orders set payment_status = 'awaiting_review',
                    status = case when status = 'pending_payment' then 'placed'::order_status else status end
  where id = v_order.id;

  insert into payments (order_id, method, status, amount, sender_number, reference, proof_path)
  values (v_order.id, v_order.payment_method, 'awaiting_review', v_order.total, btrim(p_sender), btrim(p_reference), p_proof);

  insert into order_events (order_id, from_status, to_status, note)
  values (v_order.id, v_order.status, 'placed', 'الزبون بعت بيانات التحويل');

  return json_build_object('ok', true);
end $$;

-- متابعة الطلب بالكود: بيانات محدودة، من غير أي بيانات زبون تاني
create or replace function track_order(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v_order orders; v_items json;
begin
  select * into v_order from orders where code = upper(btrim(p_code));
  if not found then return null; end if;

  select json_agg(json_build_object(
           'name', oi.product_name,
           'size', oi.size_name,
           'qty', oi.qty,
           'unit_price', oi.unit_price,
           'line_total', oi.line_total,
           'options', coalesce((select json_agg(oio.option_name) from order_item_options oio where oio.order_item_id = oi.id), '[]'::json)
         ) order by oi.id)
  into v_items from order_items oi where oi.order_id = v_order.id;

  return json_build_object(
    'code', v_order.code,
    'status', v_order.status,
    'type', v_order.type,
    'subtotal', v_order.subtotal,
    'delivery_fee', v_order.delivery_fee,
    'discount', v_order.discount,
    'total', v_order.total,
    'payment_method', v_order.payment_method,
    'payment_status', v_order.payment_status,
    'note', v_order.customer_note,
    'created_at', v_order.created_at,
    'phone_masked', left((select phone from customers where id = v_order.customer_id), 2) || 'xxxxx' ||
                    right((select phone from customers where id = v_order.customer_id), 3),
    'items', coalesce(v_items, '[]'::json)
  );
end $$;

-- تغيير حالة الطلب من الأدمن
create or replace function set_order_status(p_order_id uuid, p_status order_status, p_note text default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_order orders;
begin
  if not is_admin() then raise exception 'مش مسموح' using errcode = '42501'; end if;
  select * into v_order from orders where id = p_order_id;
  if not found then raise exception 'الطلب مش موجود'; end if;
  if v_order.payment_method <> 'cash_on_delivery' and p_status in ('accepted','preparing','out_for_delivery','delivered')
     and v_order.payment_status <> 'paid' then
    raise exception 'الدفع لسه ماتأكدش' using errcode = 'P0001';
  end if;

  update orders set status = p_status,
    accepted_at = case when p_status = 'accepted' then now() else accepted_at end,
    delivered_at = case when p_status = 'delivered' then now() else delivered_at end,
    canceled_at = case when p_status in ('rejected','canceled') then now() else canceled_at end,
    rejection_reason = case when p_status = 'rejected' then coalesce(p_note, rejection_reason) else rejection_reason end,
    payment_status = case when p_status = 'rejected' and payment_status = 'paid' then 'refunded'::payment_status else payment_status end
  where id = p_order_id;

  insert into order_events (order_id, from_status, to_status, by_admin_id, note)
  values (p_order_id, v_order.status, p_status, current_admin_id(), p_note);

  return json_build_object('ok', true, 'status', p_status);
end $$;

-- تأكيد التحويل
create or replace function confirm_payment(p_order_id uuid, p_amount numeric default null, p_note text default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_order orders; v_pay payments;
begin
  if not is_admin() then raise exception 'مش مسموح' using errcode = '42501'; end if;
  select * into v_order from orders where id = p_order_id;
  if not found then raise exception 'الطلب مش موجود'; end if;

  select * into v_pay from payments where order_id = p_order_id order by created_at desc limit 1;
  if found then
    update payments set status = 'paid', reviewed_by = current_admin_id(), reviewed_at = now(),
      amount = coalesce(p_amount, amount), note = coalesce(p_note, note)
    where id = v_pay.id;
  else
    insert into payments (order_id, method, status, amount, reviewed_by, reviewed_at, note)
    values (p_order_id, v_order.payment_method, 'paid', coalesce(p_amount, v_order.total), current_admin_id(), now(), p_note);
  end if;

  update orders set payment_status = 'paid',
    status = case when status = 'pending_payment' then 'placed'::order_status else status end
  where id = p_order_id;

  return json_build_object('ok', true);
end $$;

-- رفض التحويل
create or replace function refuse_payment(p_order_id uuid, p_note text default null)
returns json language plpgsql security definer set search_path = public as $$
declare v_pay payments;
begin
  if not is_admin() then raise exception 'مش مسموح' using errcode = '42501'; end if;
  select * into v_pay from payments where order_id = p_order_id order by created_at desc limit 1;
  if found then
    update payments set status = 'refused', reviewed_by = current_admin_id(), reviewed_at = now(), note = p_note
    where id = v_pay.id;
  end if;
  update orders set payment_status = 'refused', status = 'pending_payment' where id = p_order_id;
  return json_build_object('ok', true);
end $$;

-- إصدار فاتورة: رقم متسلسل لكل يوم، وفاتورة issued واحدة لكل طلب
create or replace function issue_invoice(p_order_id uuid) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_order orders;
  v_prefix text;
  v_last text;
  v_seq int;
  v_number text;
  v_invoice uuid;
  v_item record;
  v_desc text;
begin
  if not is_admin() then raise exception 'مش مسموح' using errcode = '42501'; end if;
  select * into v_order from orders where id = p_order_id;
  if not found then raise exception 'الطلب مش موجود'; end if;

  select id into v_invoice from invoices where order_id = p_order_id and status = 'issued';
  if found then
    return json_build_object('invoice_id', v_invoice,
      'number', (select number from invoices where id = v_invoice), 'repeated', true);
  end if;

  v_prefix := 'INV-' || to_char(now() at time zone 'Africa/Cairo', 'YYYYMMDD') || '-';
  perform pg_advisory_xact_lock(hashtext(v_prefix));
  select number into v_last from invoices where number like v_prefix || '%' order by number desc limit 1;
  v_seq := case when v_last is null then 1 else (split_part(v_last, '-', 3))::int + 1 end;
  v_number := v_prefix || lpad(v_seq::text, 4, '0');

  insert into invoices (order_id, number, status, subtotal, delivery_fee, discount, total, issued_by)
  values (p_order_id, v_number, 'issued', v_order.subtotal, v_order.delivery_fee, v_order.discount, v_order.total, current_admin_id())
  returning id into v_invoice;

  for v_item in select * from order_items where order_id = p_order_id order by id loop
    v_desc := v_item.product_name ||
      coalesce(' ' || v_item.size_name, '') ||
      coalesce(' + ' || (select string_agg(oio.option_name, '، ') from order_item_options oio where oio.order_item_id = v_item.id), '');
    insert into invoice_items (invoice_id, description, qty, unit_price, line_total)
    values (v_invoice, v_desc, v_item.qty, v_item.unit_price, v_item.line_total);
  end loop;

  return json_build_object('invoice_id', v_invoice, 'number', v_number);
end $$;

grant execute on function place_order(jsonb) to anon, authenticated;
grant execute on function submit_payment(text, text, text, text) to anon, authenticated;
grant execute on function track_order(text) to anon, authenticated;
grant execute on function set_order_status(uuid, order_status, text) to authenticated;
grant execute on function confirm_payment(uuid, numeric, text) to authenticated;
grant execute on function refuse_payment(uuid, text) to authenticated;
grant execute on function issue_invoice(uuid) to authenticated;

-- ---------- 10) خطوات بعد التشغيل ----------
-- 1) Authentication → Users → Add user: إيميلك وباسورد. أول مستخدم بيبقى owner تلقائيًا.
-- 2) من لوحة الأدمن: الإعدادات → حط رقم فودافون كاش وعنوان إنستا باي والمدينة والمواعيد.
-- 3) من لوحة الأدمن: المنتجات → ارفع صور الأصناف الحقيقية.
