/* ==========================================================================
   جوستو — لوحة الأدمن
   بوضعين: DEMO_MODE (بيانات على المتصفح) أو Supabase (لوجين حقيقي).
   ========================================================================== */
(function () {
  "use strict";

  var CFG = window.GUSTO_CONFIG || {};
  var DEMO = window.GUSTO_DEMO || {};
  var DEMO_MODE = !!CFG.DEMO_MODE || !CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY;
  var sb = null;
  if (!DEMO_MODE && window.supabase) sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);

  var LS = { orders: "gusto:demo-orders", products: "gusto:demo-products", settings: "gusto:demo-settings", zones: "gusto:demo-zones", cats: "gusto:demo-cats" };

  var state = {
    orders: [], products: [], categories: [], zones: [], settings: {}, invoiceNumbers: {},
    filter: "new", openOrderId: null, invoiceOrderId: "", pollTimer: null, lastNewCount: 0
  };

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove("show"); }, 2200);
  }
  function lsGet(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key) || "null"); return v == null ? fallback : v; }
    catch (e) { return fallback; }
  }
  function lsSet(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }

  function beep() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      var ctx = new Ctx();
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = 880;
      g.gain.value = 0.12;
      o.connect(g); g.connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + 0.18);
      setTimeout(function () { try { ctx.close(); } catch (e) {} }, 500);
    } catch (e) {}
  }

  /* ---------------- البيانات ---------------- */
  function seedDemo() {
    if (!lsGet(LS.products, null)) lsSet(LS.products, DEMO.products || []);
    if (!lsGet(LS.settings, null)) lsSet(LS.settings, DEMO.settings || {});
    if (!lsGet(LS.zones, null)) lsSet(LS.zones, DEMO.zones || []);
    if (!lsGet(LS.cats, null)) lsSet(LS.cats, DEMO.categories || []);
    if (!lsGet(LS.orders, null)) lsSet(LS.orders, DEMO.demo_orders || []);
  }

  function loadAll() {
    if (DEMO_MODE) {
      seedDemo();
      state.products = lsGet(LS.products, []);
      state.settings = lsGet(LS.settings, {});
      state.zones = lsGet(LS.zones, []);
      state.categories = lsGet(LS.cats, []);
      state.orders = lsGet(LS.orders, []);
      return Promise.resolve();
    }
    return Promise.all([
      sb.from("orders").select("*, order_items(*, order_item_options(*)), addresses(*), customers(*), delivery_zones(*), payments(*)").order("created_at", { ascending: false }).limit(200),
      sb.from("products").select("*, product_sizes(*), product_option_groups(*)").order("sort_order"),
      sb.from("categories").select("*").order("sort_order"),
      sb.from("delivery_zones").select("*").order("sort_order"),
      sb.from("settings").select("*")
    ]).then(function (res) {
      state.orders = (res[0].data || []).map(function (o) {
        var ad = o.addresses;
        var addr = ad
          ? [ad.street, ad.building ? "عمارة " + ad.building : "", ad.floor ? "دور " + ad.floor : "", ad.landmark ? "علامة: " + ad.landmark : ""]
              .filter(Boolean).join("، ")
          : "";
        return {
          id: o.id, code: o.code, customer_name: (o.customers && o.customers.name) || "زبون",
          phone: (o.customers && o.customers.phone) || "",
          type: o.type, zone_name: (o.delivery_zones && o.delivery_zones.name) || "",
          address: addr, note: o.customer_note, admin_note: o.admin_note,
          status: o.status, payment_method: o.payment_method, payment_status: o.payment_status,
          subtotal: Number(o.subtotal), delivery_fee: Number(o.delivery_fee),
          discount: Number(o.discount), total: Number(o.total),
          reference: o.payments && o.payments[0] ? o.payments[0].reference : "",
          sender_number: o.payments && o.payments[0] ? o.payments[0].sender_number : "",
          rejection_reason: o.rejection_reason,
          created_at: o.created_at,
          items: (o.order_items || []).map(function (it) {
            return {
              name: it.product_name, qty: it.qty, unit_price: Number(it.unit_price),
              line_total: Number(it.line_total), size: it.size_name,
              options: (it.order_item_options || []).map(function (x) { return x.option_name; }),
              note: it.note || ""
            };
          })
        };
      });
      state.products = (res[1].data || []).map(function (p) {
        return Object.assign({}, p, {
          image: p.image_path,
          base_price: Number(p.base_price),
          sizes: (p.product_sizes || []).map(function (s) { return { name: s.name, delta: Number(s.price_delta), is_default: !!s.is_default }; }),
          groups: (p.product_option_groups || []).map(function (g) { return g.group_id; })
        });
      });
      state.categories = res[2].data || [];
      state.zones = res[3].data || [];
      var s = {};
      (res[4].data || []).forEach(function (r) { s[r.key] = r.value; });
      state.settings = s;
    });
  }

  /* ---------------- اللوجين ---------------- */
  function showApp() {
    $("#login-view").classList.add("hidden");
    $("#app-view").classList.remove("hidden");
    if (DEMO_MODE) {
      $("#who").textContent = "وضع العرض (من غير لوجين)";
      $("#demo-banner").classList.remove("hidden");
    }
    loadAll().then(function () {
      renderOrders(); renderProducts(); fillProductCats(); fillSettings(); renderZones(); fillInvoiceSelect();
      startPolling();
    });
  }

  function doLogin(ev) {
    ev.preventDefault();
    var email = ($("#l-email").value || "").trim();
    var pass = $("#l-pass").value || "";
    $("#l-err").textContent = "";
    if (!email || !pass) { $("#l-err").textContent = "اكتب الإيميل والباسورد"; return; }
    if (DEMO_MODE) {
      if (email.toLowerCase() === "demo@gusto.local" || true) { showApp(); }
      return;
    }
    var btn = $("#l-submit"); btn.disabled = true;
    sb.auth.signInWithPassword({ email: email, password: pass }).then(function (res) {
      btn.disabled = false;
      if (res.error) { $("#l-err").textContent = "الإيميل أو الباسورد غلط"; return; }
      $("#who").textContent = email;
      showApp();
    });
  }

  function logout() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    if (DEMO_MODE) { location.reload(); return; }
    sb.auth.signOut().then(function () { location.reload(); });
  }

  /* ---------------- الطلبات ---------------- */
  var STATUS_AR = { pending_payment: "مستني الدفع", placed: "جديد", accepted: "اتقبل", preparing: "بيتحضّر", out_for_delivery: "مع الدليفري", delivered: "اتسلّم", rejected: "مرفوض", canceled: "ملغي" };
  var PAY_AR = { unpaid: "غير مدفوع", awaiting_review: "مستني تأكيد التحويل", paid: "مدفوع", refused: "مرفوض", refunded: "اترد" };
  var METHOD_AR = { vodafone_cash: "فودافون كاش", instapay: "إنستا باي", cash_on_delivery: "كاش عند الاستلام" };

  var FILTERS = {
    new: function (o) { return o.status === "placed" && o.payment_status !== "awaiting_review"; },
    review: function (o) { return o.payment_status === "awaiting_review" || o.status === "pending_payment"; },
    active: function (o) { return ["accepted", "preparing", "out_for_delivery"].indexOf(o.status) >= 0; },
    done: function (o) { return o.status === "delivered"; },
    canceled: function (o) { return o.status === "rejected" || o.status === "canceled"; }
  };

  function statusBadge(o) {
    if (o.payment_status === "awaiting_review") return '<span class="st review">مستني تأكيد التحويل</span>';
    if (o.payment_status === "paid") return '<span class="st paid">مدفوع</span>';
    if (o.status === "rejected" || o.status === "canceled") return '<span class="st rejected">' + (o.status === "rejected" ? "مرفوض" : "ملغي") + "</span>";
    if (o.payment_method === "cash_on_delivery") return '<span class="st unpaid">كاش عند الاستلام</span>';
    return '<span class="st unpaid">غير مدفوع</span>';
  }

  function timeAgo(iso) {
    var d = new Date(iso); var diff = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000));
    if (diff < 1) return "دلوقتي";
    if (diff < 60) return "من " + diff + " دقيقة";
    var h = Math.floor(diff / 60);
    if (h < 24) return "من " + h + " ساعة";
    return "من " + Math.floor(h / 24) + " يوم";
  }

  function renderOrders() {
    var list = state.orders.filter(FILTERS[state.filter] || FILTERS.new);
    $("#orders-pill").textContent = state.orders.filter(FILTERS.new).length;
    $("#orders-empty").style.display = list.length ? "none" : "block";
    $("#orders-list").innerHTML = list.map(function (o) {
      var count = (o.items || []).reduce(function (a, i) { return a + Number(i.qty || 0); }, 0);
      return '<button class="a-order" type="button" data-order="' + esc(o.id) + '">' +
        '<div class="row1"><span class="code">' + esc(o.code) + "</span>" + statusBadge(o) + "</div>" +
        '<div class="row1"><span class="meta">' + esc(o.customer_name) + " · " + (o.type === "delivery" ? esc(o.zone_name || "توصيل") : "استلام") + " · " + count + " صنف</span>" +
        '<span class="amount">' + money(o.total) + "</span></div>" +
        '<div class="row1"><span class="meta">' + timeAgo(o.created_at) + "</span><span class=\"meta\">" +
          (o.payment_method === "vodafone_cash" ? "فودافون كاش" : o.payment_method === "instapay" ? "إنستا باي" : "كاش") + "</span></div>" +
        "</button>";
    }).join("");
    $$("[data-order]").forEach(function (b) {
      b.addEventListener("click", function () { openOrder(b.getAttribute("data-order")); });
    });
    fillInvoiceSelect();
  }

  function openOrder(id) {
    var o = state.orders.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!o) return;
    state.openOrderId = id;
    $("#om-code").textContent = "طلب " + o.code;
    var items = (o.items || []).map(function (it) {
      return '<div class="it"><span>' + esc(it.name) + " ×" + it.qty +
        (it.options && it.options.length ? "<small>" + esc(it.options.join("، ")) + "</small>" : "") +
        (it.note ? "<small>ملاحظة: " + esc(it.note) + "</small>" : "") +
        '</span><span>' + money(it.line_total) + "</span></div>";
    }).join("");

    var actions = [];
    if (o.payment_status === "awaiting_review") {
      actions.push('<button class="a-btn ok" data-act="confirm-pay" type="button">تم استلام التحويل</button>');
      actions.push('<button class="a-btn bad" data-act="refuse-pay" type="button">رفض التحويل</button>');
    }
    if (o.status === "placed") actions.push('<button class="a-btn primary" data-act="accept" type="button">قبول الطلب</button>');
    if (o.status === "accepted") actions.push('<button class="a-btn primary" data-act="preparing" type="button">ابدأ التحضير</button>');
    if (o.status === "preparing") {
      actions.push('<button class="a-btn primary" data-act="' + (o.type === "delivery" ? "out" : "ready") + '" type="button">' +
        (o.type === "delivery" ? "خرج مع الدليفري" : "جاهز للاستلام") + "</button>");
    }
    if (o.status === "out_for_delivery" || o.status === "ready") actions.push('<button class="a-btn ok" data-act="delivered" type="button">اتسلّم</button>');
    if (["delivered", "rejected", "canceled"].indexOf(o.status) < 0) actions.push('<button class="a-btn bad" data-act="reject" type="button">رفض / إلغاء</button>');
    actions.push('<button class="a-btn" data-act="invoice" type="button">فاتورة</button>');

    $("#om-body").innerHTML =
      '<div class="a-card" style="margin:0 0 10px">' +
        '<dl class="a-kv">' +
          "<dt>الحالة</dt><dd>" + esc(STATUS_AR[o.status] || o.status) + "</dd>" +
          "<dt>الدفع</dt><dd>" + esc(METHOD_AR[o.payment_method] || o.payment_method) + " · " + esc(PAY_AR[o.payment_status] || o.payment_status) + "</dd>" +
          "<dt>الزبون</dt><dd>" + esc(o.customer_name) + "</dd>" +
          "<dt>الموبايل</dt><dd><a style=\"color:#E8A020\" href=\"tel:" + esc(o.phone) + "\">" + esc(o.phone) + "</a></dd>" +
          (o.address ? "<dt>العنوان</dt><dd>" + esc(o.address) + "</dd>" : "") +
          (o.zone_name ? "<dt>المنطقة</dt><dd>" + esc(o.zone_name) + "</dd>" : "") +
          (o.reference ? "<dt>رقم التحويل</dt><dd>" + esc(o.reference) + "</dd>" : "") +
          (o.sender_number ? "<dt>حوّل من</dt><dd>" + esc(o.sender_number) + "</dd>" : "") +
          (o.note ? "<dt>ملاحظة الزبون</dt><dd>" + esc(o.note) + "</dd>" : "") +
        "</dl>" +
      "</div>" +
      '<div class="a-card" style="margin:0 0 10px"><div class="a-items">' + items + "</div>" +
        '<div class="a-total" style="margin-top:10px"><span>الإجمالي</span><span>' + money(o.total) + " ج.م</span></div>" +
        '<div class="a-hint">توصيل ' + money(o.delivery_fee) + " · أصناف " + money(o.subtotal) + "</div>" +
      "</div>" +
      '<div class="a-row">' + actions.join("") + "</div>";

    $$("#om-body [data-act]").forEach(function (b) {
      b.addEventListener("click", function () { actOnOrder(b.getAttribute("data-act")); });
    });
    $("#order-modal").classList.remove("hidden");
  }

  function updateOrder(id, patch) {
    if (DEMO_MODE) {
      var list = lsGet(LS.orders, []);
      list = list.map(function (o) { return String(o.id) === String(id) ? Object.assign({}, o, patch) : o; });
      lsSet(LS.orders, list);
      state.orders = list;
      renderOrders();
      return Promise.resolve(true);
    }
    var request;
    if (patch.payment_status === "paid") {
      request = sb.rpc("confirm_payment", { p_order_id: id, p_amount: null, p_note: patch.note || null });
    } else if (patch.payment_status === "refused") {
      request = sb.rpc("refuse_payment", { p_order_id: id, p_note: patch.note || null });
    } else if (patch.status) {
      request = sb.rpc("set_order_status", {
        p_order_id: id, p_status: patch.status,
        p_note: patch.rejection_reason || patch.note || null
      });
    } else {
      request = Promise.resolve({ error: null });
    }
    return request.then(function (res) {
      if (res && res.error) { toast("مش عرفنا نحفظ: " + res.error.message); return false; }
      return loadAll().then(function () { renderOrders(); return true; });
    });
  }

  function actOnOrder(act) {
    var o = state.orders.filter(function (x) { return String(x.id) === String(state.openOrderId); })[0];
    if (!o) return;
    if (act === "invoice") {
      state.invoiceOrderId = o.id;
      $$(".a-tab").forEach(function (t) { t.classList.toggle("active", t.getAttribute("data-panel") === "invoice"); });
      $$(".a-panel").forEach(function (p) { p.classList.toggle("active", p.id === "panel-invoice"); });
      fillInvoiceSelect();
      $("#invoice-order").value = o.id;
      if (DEMO_MODE) {
        renderInvoice(o.id);
      } else {
        sb.rpc("issue_invoice", { p_order_id: o.id }).then(function (res) {
          if (res.error) { toast("الفاتورة: " + res.error.message); renderInvoice(o.id); return; }
          state.invoiceNumbers[o.id] = res.data.number;
          renderInvoice(o.id);
        });
      }
      $("#order-modal").classList.add("hidden");
      return;
    }
    if (act === "confirm-pay") {
      if (o.payment_method !== "cash_on_delivery" && o.status === "pending_payment") {
        updateOrder(o.id, { payment_status: "paid", status: "placed" }).then(function () { toast("الدفع اتأكد"); openOrder(o.id); });
      } else {
        updateOrder(o.id, { payment_status: "paid" }).then(function () { toast("الدفع اتأكد"); openOrder(o.id); });
      }
      return;
    }
    if (act === "refuse-pay") {
      updateOrder(o.id, { payment_status: "refused", status: "pending_payment" }).then(function () { toast("التحويل اترفض"); openOrder(o.id); });
      return;
    }
    if (act === "accept") {
      if (o.payment_method !== "cash_on_delivery" && o.payment_status !== "paid") {
        toast("الدفع لسه ماتأكدش، أكّد التحويل الأول");
        return;
      }
      updateOrder(o.id, { status: "accepted" }).then(function () { toast("اتقبل"); openOrder(o.id); });
      return;
    }
    if (act === "preparing") { updateOrder(o.id, { status: "preparing" }).then(function () { toast("بدأ التحضير"); openOrder(o.id); }); return; }
    if (act === "out") { updateOrder(o.id, { status: "out_for_delivery" }).then(function () { toast("خرج مع الدليفري"); openOrder(o.id); }); return; }
    if (act === "ready") { updateOrder(o.id, { status: "out_for_delivery" }).then(function () { toast("جاهز للاستلام"); openOrder(o.id); }); return; }
    if (act === "delivered") { updateOrder(o.id, { status: "delivered" }).then(function () { toast("اتسلّم"); openOrder(o.id); }); return; }
    if (act === "reject") {
      var reason = prompt("سبب الرفض؟ (مثال: صنف خلص، بره المنطقة)");
      if (!reason) return;
      updateOrder(o.id, { status: "rejected", payment_status: o.payment_status === "paid" ? "refunded" : o.payment_status, rejection_reason: reason })
        .then(function () { toast("اترفض"); $("#order-modal").classList.add("hidden"); });
    }
  }

  /* ---------------- المنتجات ---------------- */
  function fillProductCats() {
    $("#p-cat").innerHTML = state.categories.map(function (c) {
      return '<option value="' + esc(c.id) + '">' + esc(c.name) + "</option>";
    }).join("");
  }

  function renderProducts() {
    $("#products-body").innerHTML = state.products.map(function (p) {
      var cat = state.categories.filter(function (c) { return String(c.id) === String(p.category_id); })[0];
      var img = p.image ? '<img src="' + esc(p.image) + '" alt="">' : '<span class="a-hint">بدون</span>';
      var stateLabel = p.state === "active" ? "ظاهر" : p.state === "sold_out" ? "خلص" : "مخفي";
      return "<tr>" +
        "<td>" + img + "</td>" +
        '<td class="tname">' + esc(p.name) + "</td>" +
        "<td>" + esc(cat ? cat.name : "-") + "</td>" +
        '<td class="num">' + money(p.base_price) + "</td>" +
        "<td>" + stateLabel + "</td>" +
        '<td><div class="a-row"><button class="a-btn sm" data-edit="' + esc(p.id) + '" type="button">تعديل</button>' +
        '<button class="a-btn sm" data-hide="' + esc(p.id) + '" type="button">' + (p.state === "hidden" ? "إظهار" : "إخفاء") + "</button></div></td>" +
        "</tr>";
    }).join("");

    $$("[data-edit]").forEach(function (b) {
      b.addEventListener("click", function () { editProduct(b.getAttribute("data-edit")); });
    });
    $$("[data-hide]").forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-hide");
        var p = state.products.filter(function (x) { return String(x.id) === String(id); })[0];
        if (!p) return;
        var next = p.state === "hidden" ? "active" : "hidden";
        saveProductRecord(id, { state: next }).then(function () { toast(next === "hidden" ? "اتخفي" : "ظهر"); });
      });
    });
  }

  function editProduct(id) {
    var p = state.products.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!p) return;
    $("#p-id").value = p.id;
    $("#p-name").value = p.name;
    $("#p-cat").value = p.category_id;
    $("#p-price").value = p.base_price;
    $("#p-desc").value = p.description || "";
    $("#p-state").value = p.state;
    $("#p-badge").value = p.badge || "";
    $("#p-featured").value = p.is_featured ? "1" : "0";
    $("#p-save").textContent = "حفظ التعديل";
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function resetProductForm() {
    $("#p-id").value = "";
    $("#p-name").value = "";
    $("#p-price").value = "";
    $("#p-desc").value = "";
    $("#p-state").value = "active";
    $("#p-badge").value = "";
    $("#p-featured").value = "0";
    $("#p-image").value = "";
    $("#p-save").textContent = "حفظ الصنف";
  }

  function saveProductRecord(id, patch) {
    if (DEMO_MODE) {
      var list = lsGet(LS.products, []);
      list = list.map(function (p) { return String(p.id) === String(id) ? Object.assign({}, p, patch) : p; });
      lsSet(LS.products, list);
      state.products = list;
      renderProducts();
      return Promise.resolve(true);
    }
    var row = Object.assign({}, patch);
    if ("image" in row) { row.image_path = row.image; delete row.image; }
    delete row.sizes;
    delete row.groups;
    if ("badge" in row && !row.badge) row.badge = null;
    return sb.from("products").update(row).eq("id", id).then(function (res) {
      if (res.error) { toast("مش عرفنا نحفظ: " + res.error.message); return false; }
      state.products = state.products.map(function (p) { return String(p.id) === String(id) ? Object.assign({}, p, patch) : p; });
      renderProducts();
      return true;
    });
  }

  function readImage(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  }

  function saveProduct(ev) {
    ev.preventDefault();
    var name = ($("#p-name").value || "").trim();
    var price = Number($("#p-price").value);
    if (name.length < 2) { toast("اكتب اسم الصنف"); return; }
    if (!(price > 0)) { toast("السعر لازم يكون أكبر من صفر"); return; }

    var id = $("#p-id").value;
    var patch = {
      name: name,
      category_id: $("#p-cat").value,
      base_price: price,
      description: ($("#p-desc").value || "").trim(),
      state: $("#p-state").value,
      badge: $("#p-badge").value,
      is_featured: $("#p-featured").value === "1"
    };
    var file = $("#p-image").files && $("#p-image").files[0];

    function afterImage(imageValue) {
      if (imageValue) patch.image = imageValue;
      if (id) {
        saveProductRecord(id, patch).then(function (ok) { if (ok) { toast("اتحفظ"); resetProductForm(); } });
        return;
      }
      var rec = Object.assign({
        id: "p" + Date.now(),
        sizes: [], groups: [], sort_order: state.products.length + 1,
        image: "img/fries-plain.svg"
      }, patch);
      if (DEMO_MODE) {
        var list = lsGet(LS.products, []);
        list.push(rec);
        lsSet(LS.products, list);
        state.products = list;
        renderProducts();
        toast("اتضاف الصنف");
        resetProductForm();
        return;
      }
      var row = Object.assign({}, rec);
      delete row.image;
      delete row.sizes;
      delete row.groups;
      delete row.id;
      row.image_path = patch.image || null;
      row.badge = patch.badge || null;
      row.slug = "p-" + Date.now();
      sb.from("products").insert([row]).then(function (res) {
        if (res.error) { toast("مش عرفنا نضيف: " + res.error.message); return; }
        toast("اتضاف الصنف");
        resetProductForm();
        loadAll().then(function () { renderProducts(); fillProductCats(); });
      });
    }

    if (!file) { afterImage(null); return; }
    if (file.size > 8 * 1024 * 1024) { toast("الصورة أكبر من 8 ميجا"); return; }
    if (DEMO_MODE) {
      readImage(file).then(afterImage).catch(function () { toast("مش عرفنا نقرا الصورة"); });
      return;
    }
    var path = "products/" + Date.now() + "-" + Math.random().toString(36).slice(2) + ".webp";
    sb.storage.from("products").upload(path, file, { upsert: true, contentType: file.type }).then(function (res) {
      if (res.error) { toast("رفع الصورة فشل: " + res.error.message); return; }
      var pub = sb.storage.from("products").getPublicUrl(path).data.publicUrl;
      afterImage(pub);
    });
  }

  /* ---------------- الإعدادات ---------------- */
  var SETTING_FIELDS = {
    store_name: "#s-name", phone: "#s-phone", city: "#s-city", vodafone_cash: "#s-vodafone",
    instapay: "#s-instapay", cod_enabled: "#s-cod", open_hour: "#s-open", close_hour: "#s-close",
    free_delivery_over: "#s-free", is_closed: "#s-closed",
    footer_credit_text: "#s-footer-text", footer_credit_url: "#s-footer-url"
  };

  function fillSettings() {
    Object.keys(SETTING_FIELDS).forEach(function (key) {
      var el = $(SETTING_FIELDS[key]);
      if (!el) return;
      var v = state.settings[key];
      el.value = v === undefined || v === null ? "" : v;
    });
  }

  function saveSettings(ev) {
    ev.preventDefault();
    var payload = {};
    Object.keys(SETTING_FIELDS).forEach(function (key) {
      payload[key] = String($(SETTING_FIELDS[key]).value || "");
    });
    if (payload.footer_credit_url && !/^https?:\/\//.test(payload.footer_credit_url)) {
      toast("لينك الفوتر لازم يبدأ بـ https://");
      return;
    }
    if (payload.instapay && payload.instapay.indexOf("@") < 0) { toast("عنوان إنستا باي لازم فيه @"); return; }

    if (DEMO_MODE) {
      lsSet(LS.settings, Object.assign({}, state.settings, payload));
      state.settings = Object.assign({}, state.settings, payload);
      toast("الإعدادات اتحفظت");
      return;
    }
    var rows = Object.keys(payload).map(function (k) { return { key: k, value: payload[k] }; });
    sb.from("settings").upsert(rows).then(function (res) {
      if (res.error) { toast("مش عرفنا نحفظ: " + res.error.message); return; }
      state.settings = Object.assign({}, state.settings, payload);
      toast("الإعدادات اتحفظت");
    });
  }

  /* ---------------- مناطق التوصيل ---------------- */
  function renderZones() {
    $("#zones-editor").innerHTML = state.zones.map(function (z, i) {
      return '<div class="a-grid2" data-zone="' + i + '" style="margin-bottom:8px">' +
        '<label class="a-field"><span>المنطقة</span><input type="text" data-zf="name" value="' + esc(z.name) + '"></label>' +
        '<label class="a-field"><span>مصاريف التوصيل</span><input type="number" data-zf="fee" min="0" step="5" value="' + esc(z.fee) + '"></label>' +
        '<label class="a-field"><span>أقل طلب</span><input type="number" data-zf="min_order" min="0" step="5" value="' + esc(z.min_order) + '"></label>' +
        '<label class="a-field"><span>الوقت المتوقع (دقيقة)</span><input type="number" data-zf="eta_minutes" min="5" step="5" value="' + esc(z.eta_minutes) + '"></label>' +
      "</div>";
    }).join("") || '<p class="a-hint">مفيش مناطق. اضغط "إضافة منطقة".</p>';
  }

  function collectZones() {
    var out = [];
    $$("[data-zone]").forEach(function (row, i) {
      function val(f) { return row.querySelector('[data-zf="' + f + '"]').value; }
      if (!val("name").trim()) return;
      out.push({
        id: (state.zones[i] && state.zones[i].id) || "z" + (i + 1),
        name: val("name").trim(),
        fee: Number(val("fee")) || 0,
        min_order: Number(val("min_order")) || 0,
        eta_minutes: Number(val("eta_minutes")) || 30,
        is_active: 1,
        sort_order: i + 1
      });
    });
    return out;
  }

  function saveZones() {
    var zones = collectZones();
    if (DEMO_MODE) {
      lsSet(LS.zones, zones); state.zones = zones; renderZones(); toast("المناطق اتحفظت"); return;
    }
    var isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    var updates = zones.filter(function (z) { return isUuid.test(String(z.id)); });
    var inserts = zones.filter(function (z) { return !isUuid.test(String(z.id)); })
      .map(function (z, i) { return { name: z.name, fee: z.fee, min_order: z.min_order, eta_minutes: z.eta_minutes, is_active: 1, sort_order: z.sort_order + i }; });

    var chain = Promise.resolve({ error: null });
    if (updates.length) chain = sb.from("delivery_zones").upsert(updates);
    chain.then(function (res) {
      if (res && res.error) { toast("مش عرفنا نحفظ: " + res.error.message); return; }
      if (!inserts.length) { toast("المناطق اتحفظت"); return loadAll().then(renderZones); }
      return sb.from("delivery_zones").insert(inserts).then(function (r2) {
        if (r2.error) { toast("مش عرفنا نحفظ: " + r2.error.message); return; }
        toast("المناطق اتحفظت");
        return loadAll().then(renderZones);
      });
    });
  }

  /* ---------------- الفاتورة ---------------- */
  function fillInvoiceSelect() {
    var sel = $("#invoice-order");
    if (!sel) return;
    sel.innerHTML = state.orders.map(function (o) {
      return '<option value="' + esc(o.id) + '">' + esc(o.code) + " · " + esc(o.customer_name) + " · " + money(o.total) + "</option>";
    }).join("");
    if (state.invoiceOrderId) sel.value = state.invoiceOrderId;
  }

  function renderInvoice(id) {
    var o = state.orders.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!o) { $("#invoice-sheet").innerHTML = '<p style="text-align:center;color:#666">اختار طلب</p>'; return; }
    var items = o.items || [];
    var distinct = items.length;
    var d = new Date(o.created_at);
    var dateStr = String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear() +
      " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    var invNo = state.invoiceNumbers[o.id] || "INV-" + d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") +
      "-" + String(o.code).slice(-4);
    var payLabel = o.payment_method === "vodafone_cash" ? "فودافون كاش" : o.payment_method === "instapay" ? "إنستا باي" : "كاش عند الاستلام";
    var payState = o.payment_status === "paid" ? "مدفوع" : o.payment_status === "awaiting_review" ? "مستني تأكيد" : "غير مدفوع";

    $("#invoice-sheet").innerHTML =
      "<h4>" + esc(state.settings.store_name || "جوستو") + "</h4>" +
      '<div class="center">' + esc(state.settings.phone || "") + " · " + esc(state.settings.city || "") + "</div>" +
      '<div class="hr"></div>' +
      '<div class="num">فاتورة رقم: ' + esc(invNo) + "</div>" +
      "<div>التاريخ: " + esc(dateStr) + "</div>" +
      '<div class="hr"></div>' +
      '<div class="num">طلب: ' + esc(o.code) + " · " + (o.type === "delivery" ? "توصيل" : "استلام") + "</div>" +
      "<div>الزبون: " + esc(o.customer_name) + "</div>" +
      '<div class="num">الموبايل: ' + esc(o.phone) + "</div>" +
      (o.address ? "<div>العنوان: " + esc(o.address) + "</div>" : "") +
      '<div class="hr"></div>' +
      '<table><thead><tr><th>الصنف</th><th>كمية</th><th class="tr">سعر</th><th class="tr">إجمالي</th></tr></thead><tbody>' +
      items.map(function (it) {
        return "<tr><td>" + esc(it.name) +
          (it.options && it.options.length ? "<br><small>+ " + esc(it.options.join("، ")) + "</small>" : "") +
          '</td><td class="num">' + it.qty + '</td><td class="num tr">' + money(it.unit_price) +
          '</td><td class="num tr">' + money(it.line_total) + "</td></tr>";
      }).join("") +
      "</tbody></table>" +
      '<div class="hr"></div>' +
      '<table><tbody>' +
      '<tr><td>الإجمالي الفرعي</td><td class="num tr">' + money(o.subtotal) + "</td></tr>" +
      '<tr><td>التوصيل</td><td class="num tr">' + money(o.delivery_fee) + "</td></tr>" +
      '<tr><td class="strong">الإجمالي</td><td class="num tr strong">' + money(o.total) + "</td></tr>" +
      "</tbody></table>" +
      '<div class="hr"></div>' +
      "<div>الدفع: " + payLabel + " - " + payState + "</div>" +
      '<div class="hr"></div>' +
      '<div class="strong num">عدد الأصناف: ' + distinct + "</div>" +
      (o.note ? "<div>ملاحظة: " + esc(o.note) + "</div>" : "") +
      '<div class="hr"></div>' +
      '<div class="center">شكرًا لطلبك من ' + esc(state.settings.store_name || "جوستو") + "</div>";
  }

  /* ---------------- التحديث التلقائي ---------------- */
  function startPolling() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.lastNewCount = state.orders.filter(FILTERS.new).length;
    state.pollTimer = setInterval(function () {
      loadAll().then(function () {
        var nowCount = state.orders.filter(FILTERS.new).length;
        if (nowCount > state.lastNewCount) beep();
        state.lastNewCount = nowCount;
        renderOrders();
      }).catch(function () {});
    }, 15000);
  }

  /* ---------------- ربط الأحداث ---------------- */
  function wire() {
    $("#login-form").addEventListener("submit", doLogin);
    $("#logout-btn").addEventListener("click", logout);
    $("#refresh-btn").addEventListener("click", function () {
      loadAll().then(function () { renderOrders(); renderProducts(); fillSettings(); renderZones(); toast("اتحدث"); });
    });
    $$(".a-tab[data-panel]").forEach(function (t) {
      t.addEventListener("click", function () {
        $$(".a-tab[data-panel]").forEach(function (x) { x.classList.remove("active"); });
        t.classList.add("active");
        var p = t.getAttribute("data-panel");
        $$(".a-panel").forEach(function (panel) { panel.classList.toggle("active", panel.id === "panel-" + p); });
      });
    });
    $$("#order-filters .a-tab").forEach(function (t) {
      t.addEventListener("click", function () {
        $$("#order-filters .a-tab").forEach(function (x) { x.classList.remove("active"); });
        t.classList.add("active");
        state.filter = t.getAttribute("data-filter");
        renderOrders();
      });
    });
    $("#om-close").addEventListener("click", function () { $("#order-modal").classList.add("hidden"); });
    $("#order-modal").addEventListener("click", function (e) {
      if (e.target === $("#order-modal")) $("#order-modal").classList.add("hidden");
    });
    var imgInput = $("#p-image");
    if (imgInput) {
      imgInput.addEventListener("change", function () {
        var f = imgInput.files && imgInput.files[0];
        var hint = $("#p-image-hint");
        if (hint) hint.textContent = f ? "الصورة: " + f.name : "مفيش صورة مختارة";
      });
    }
    $("#product-form").addEventListener("submit", saveProduct);
    $("#p-reset").addEventListener("click", resetProductForm);
    $("#settings-form").addEventListener("submit", saveSettings);
    $("#zone-add").addEventListener("click", function () {
      state.zones = collectZones().concat([{ id: "", name: "", fee: 0, min_order: 0, eta_minutes: 30, is_active: 1 }]);
      renderZones();
    });
    $("#zone-save").addEventListener("click", saveZones);
    $("#invoice-order").addEventListener("change", function () { renderInvoice($("#invoice-order").value); });
    $("#invoice-print").addEventListener("click", function () { window.print(); });
  }

  function boot() {
    wire();
    if (DEMO_MODE) {
      $("#login-hint").textContent = "وضع العرض شغال: اضغط دخول بأي إيميل وباسورد، أو سيبهم فاضيين.";
      $("#l-email").value = "demo@gusto.local";
      $("#l-pass").value = "demo1234";
      if (location.search.indexOf("enter") >= 0) showApp();
      return;
    }
    sb.auth.getSession().then(function (res) {
      var s = res.data && res.data.session;
      if (s && s.user) { $("#who").textContent = s.user.email; showApp(); }
    });
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
