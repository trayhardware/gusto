/* ==========================================================================
   إعدادات جوستو
   املأ القيمتين دول من مشروع Supabase بتاعك، وبعدها خلي DEMO_MODE = false.
   لو سيبتهم فاضيين، الموقع بيشتغل بالمنيو التجريبي تحت (وضع العرض).
   ========================================================================== */
window.GUSTO_CONFIG = {
  SUPABASE_URL: "",          // مثال: https://abcdefgh.supabase.co
  SUPABASE_ANON_KEY: "",     // المفتاح اللي اسمه anon public
  DEMO_MODE: true
};

/* ---------- بيانات وضع العرض (بتشتغل بس لو DEMO_MODE = true) ---------- */
window.GUSTO_DEMO = {
  settings: {
    store_name: "جوستو",
    phone: "01000000000",
    whatsapp: "01000000000",
    city: "بورسعيد",
    vodafone_cash: "01000000000",
    instapay: "gusto@instapay",
    cod_enabled: 1,
    free_delivery_over: 0,
    pickup_eta: 15,
    open_hour: "12:00",
    close_hour: "02:00",
    is_closed: 0,
    footer_credit_text: "",
    footer_credit_url: ""
  },
  zones: [
    { id: "z1", name: "الشرق", fee: 10, min_order: 50, eta_minutes: 30, is_active: 1 },
    { id: "z2", name: "المناخ", fee: 15, min_order: 60, eta_minutes: 35, is_active: 1 },
    { id: "z3", name: "الزهور", fee: 20, min_order: 75, eta_minutes: 40, is_active: 1 },
    { id: "z4", name: "بورفؤاد", fee: 25, min_order: 100, eta_minutes: 55, is_active: 1 }
  ],
  categories: [
    { id: "c1", name: "صواريخ", slug: "sawarikh", sort_order: 1 },
    { id: "c2", name: "توستات", slug: "toasts", sort_order: 2 },
    { id: "c3", name: "ساندويتشات", slug: "sandwiches", sort_order: 3 },
    { id: "c4", name: "إضافات", slug: "extras", sort_order: 4 },
    { id: "c5", name: "مشروبات", slug: "drinks", sort_order: 5 }
  ],
  products: [
    { id: "p1", category_id: "c1", name: "صاروخ بطاطس جبنة", description: "بطاطس مقلية سخنة، جبنة موزاريلا سايحة، وصوص جوستو", base_price: 45, image: "img/fries-cheese.svg", state: "active", is_featured: 1, badge: "الأكثر طلبًا", sizes: [], groups: ["g_sauce", "g_extras"] },
    { id: "p2", category_id: "c1", name: "صاروخ بطاطس شيدر", description: "شيدر وصوص باربكيو وبصل مقرمش", base_price: 50, image: "img/fries-cheddar.svg", state: "active", is_featured: 1, badge: "", sizes: [{ name: "عادي", delta: 0, is_default: 1 }, { name: "دوبل", delta: 15, is_default: 0 }], groups: ["g_sauce"] },
    { id: "p3", category_id: "c1", name: "صاروخ بطاطس حار", description: "صوص شطة وجبنة وحلقات فلفل", base_price: 48, image: "img/fries-spicy.svg", state: "active", is_featured: 0, badge: "حار", sizes: [], groups: ["g_extras"] },
    { id: "p4", category_id: "c1", name: "صاروخ بطاطس سادة", description: "بطاطس وملح وصوص على الجنب", base_price: 35, image: "img/fries-plain.svg", state: "active", is_featured: 0, badge: "", sizes: [], groups: ["g_sauce"] },
    { id: "p5", category_id: "c2", name: "توست شاورما", description: "شاورما فراخ، طحينة، مخلل، وجبنة على الصاج", base_price: 55, image: "img/toast-shawarma.svg", state: "active", is_featured: 1, badge: "الأكثر طلبًا", sizes: [], groups: ["g_extras"] },
    { id: "p6", category_id: "c2", name: "توست بسطرمة", description: "بسطرمة وجبنة رومي وطماطم", base_price: 60, image: "img/toast-basterma.svg", state: "active", is_featured: 0, badge: "", sizes: [], groups: ["g_extras"] },
    { id: "p7", category_id: "c2", name: "توست جبنة نوتيلا", description: "نوتيلا وجبنة كريمي وبندق", base_price: 40, image: "img/toast-nutella.svg", state: "active", is_featured: 1, badge: "جديد", sizes: [], groups: [] },
    { id: "p8", category_id: "c3", name: "ساندويتش كفتة", description: "كفتة مشوية، طحينة، وسلطة في عيش بلدي", base_price: 65, image: "img/sand-kebab.svg", state: "active", is_featured: 0, badge: "", sizes: [], groups: ["g_sauce"] },
    { id: "p9", category_id: "c3", name: "ساندويتش فراخ مشوية", description: "صدور فراخ متبلة، مايونيز ثوم، وخس", base_price: 58, image: "img/sand-chicken.svg", state: "sold_out", is_featured: 0, badge: "", sizes: [], groups: ["g_sauce"] },
    { id: "p10", category_id: "c4", name: "بطاطس ودجز", description: "ودجز بالتوابل، تكفي اتنين", base_price: 30, image: "img/wedges.svg", state: "active", is_featured: 0, badge: "", sizes: [], groups: ["g_sauce"] },
    { id: "p11", category_id: "c5", name: "بيبسي كانز", description: "330 مل، ساقعة", base_price: 15, image: "img/cola.svg", state: "active", is_featured: 0, badge: "", sizes: [], groups: [] },
    { id: "p12", category_id: "c5", name: "ليمون بالنعناع", description: "طازة، من غير سكر زيادة", base_price: 25, image: "img/lemon.svg", state: "active", is_featured: 0, badge: "", sizes: [], groups: [] }
  ],
  option_groups: [
    { id: "g_sauce", name: "الصوص", kind: "single", min_select: 1, max_select: 1, is_required: 1, items: [
      { id: "o1", name: "صوص جوستو", delta: 0 },
      { id: "o2", name: "باربكيو", delta: 0 },
      { id: "o3", name: "شطة", delta: 0 },
      { id: "o4", name: "طحينة", delta: 0 }
    ] },
    { id: "g_extras", name: "إضافات", kind: "multi", min_select: 0, max_select: 3, is_required: 0, items: [
      { id: "o5", name: "جبنة زيادة", delta: 8 },
      { id: "o6", name: "بيكون", delta: 12 },
      { id: "o7", name: "بصل مقرمش", delta: 5 },
      { id: "o8", name: "بطاطس جوه", delta: 10 }
    ] }
  ],
  demo_orders: [
    { id: "d4", code: "G-261214-0009", customer_name: "أحمد فتحي", phone: "01555123456", type: "delivery", zone_name: "الزهور", address: "شارع الثورة، عمارة 8، الدور 2، قدام مخبز الشام", status: "placed", payment_method: "cash_on_delivery", payment_status: "unpaid", subtotal: 103, delivery_fee: 20, total: 123, items: [{ name: "صاروخ بطاطس موتزاريلا", qty: 1, unit_price: 55, line_total: 55 }, { name: "توست جبنة رومي", qty: 1, unit_price: 40, line_total: 40 }, { name: "مياه معدنية", qty: 1, unit_price: 8, line_total: 8 }], created_at: "2026-12-14T21:34:00+02:00", note: "" },
    { id: "d1", code: "G-261214-0007", customer_name: "محمد سيد", phone: "01012345678", type: "delivery", zone_name: "المناخ", address: "شارع 23 يوليو، عمارة 12، الدور 3، جنب صيدلية النور", status: "placed", payment_method: "vodafone_cash", payment_status: "awaiting_review", subtotal: 100, delivery_fee: 15, total: 115, items: [{ name: "صاروخ بطاطس جبنة", qty: 1, unit_price: 45, line_total: 45 }, { name: "توست شاورما", qty: 1, unit_price: 55, line_total: 55 }], created_at: "2026-12-14T21:10:00+02:00", note: "بدون مخلل" },
    { id: "d2", code: "G-261214-0008", customer_name: "سارة أحمد", phone: "01198765432", type: "pickup", zone_name: "", address: "", status: "preparing", payment_method: "cash_on_delivery", payment_status: "unpaid", subtotal: 70, delivery_fee: 0, total: 70, items: [{ name: "توست جبنة نوتيلا", qty: 1, unit_price: 40, line_total: 40 }, { name: "بطاطس ودجز", qty: 1, unit_price: 30, line_total: 30 }], created_at: "2026-12-14T21:20:00+02:00", note: "" },
    { id: "d3", code: "G-261214-0006", customer_name: "كريم منصور", phone: "01234567890", type: "delivery", zone_name: "الشرق", address: "شارع الجمهورية، عمارة 4، الدور 1، قدام مسجد النور", status: "delivered", payment_method: "instapay", payment_status: "paid", subtotal: 95, delivery_fee: 10, total: 105, items: [{ name: "صاروخ بطاطس شيدر", qty: 1, unit_price: 50, line_total: 50 }, { name: "ساندويتش كفتة", qty: 1, unit_price: 65, line_total: 65 }], created_at: "2026-12-14T20:40:00+02:00", note: "" }
  ]
};
