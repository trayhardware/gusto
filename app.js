/* ==========================================================================
   جوستو — منطق موقع الزبون
   بيشتغل بوضعين: DEMO_MODE (منيو تجريبي من config.js) أو Supabase حقيقي.
   ========================================================================== */
(function () {
  "use strict";

  var CFG = window.GUSTO_CONFIG || {};
  var DEMO = window.GUSTO_DEMO || {};
  var DEMO_MODE = !!CFG.DEMO_MODE || !CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY;
  var sb = null;
  if (!DEMO_MODE && window.supabase) {
    sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
  }

  var CART_KEY = "gusto:cart:v1";
  var DEMO_ORDERS_KEY = "gusto:demo-orders";
  var PHONE_RE = /^01[0-9]{9}$/;

  var state = {
    data: { settings: {}, zones: [], categories: [], products: [], groups: {} },
    cart: [],
    sheet: null,
    lastOrder: null,
    currentTrackCode: ""
  };

  /* ---------------- أدوات ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function money(n) { return (Number(n) || 0).toFixed(2) + " ج.م"; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function toast(msg) {
    var t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove("show"); }, 2200);
  }
  function nowCairo() {
    var s = new Date().toLocaleString("en-GB", { timeZone: "Africa/Cairo", hour12: false });
    var m = s.match(/(\d{2})\/(\d{2})\/(\d{4}),?\s+(\d{2}):(\d{2})/);
    if (!m) return new Date();
    return new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]);
  }
  function toMin(hhmm) {
    var p = String(hhmm || "0:0").split(":");
    return (+p[0] || 0) * 60 + (+p[1] || 0);
  }
  function storeStatus() {
    var st = state.data.settings || {};
    if (DEMO_MODE) {
      var z = (state.data.zones || [])[0];
      return { open: true, label: "المطعم شغال — وضع تجريبي، والطلبات مش بتوصل لحد" + (z ? " · التوصيل حوالي " + z.eta_minutes + " دقيقة" : "") };
    }
    if (String(st.is_closed) === "1") return { open: false, label: "المطعم مقفول مؤقتًا، بنرجع قريب" };
    var now = nowCairo();
    var mins = now.getHours() * 60 + now.getMinutes();
    var open = toMin(st.open_hour || "12:00");
    var close = toMin(st.close_hour || "02:00");
    var isOpen = close > open ? (mins >= open && mins < close) : (mins >= open || mins < close);
    if (isOpen) {
      var eta = (state.data.zones || []).reduce(function (a, z) { return a && a.eta_minutes < z.eta_minutes ? a : z; }, null);
      return { open: true, label: "التوصيل في حدود " + ((eta && eta.eta_minutes) || 35) + " دقيقة" };
    }
    return { open: false, label: "المطعم مقفول دلوقتي، بنفتح الساعة " + (st.open_hour || "12:00") };
  }

  /* ---------------- تحميل البيانات ---------------- */
  function loadData() {
    if (DEMO_MODE) {
      var groups = {};
      (DEMO.option_groups || []).forEach(function (g) { groups[g.id] = g; });
      state.data = {
        settings: Object.assign({}, DEMO.settings),
        zones: (DEMO.zones || []).filter(function (z) { return z.is_active !== 0 && z.is_active !== false; }),
        categories: (DEMO.categories || []).slice().sort(function (a, b) { return a.sort_order - b.sort_order; }),
        products: (DEMO.products || []).slice(),
        groups: groups
      };
      return Promise.resolve(state.data);
    }
    return Promise.all([
      sb.from("settings").select("*"),
      sb.from("delivery_zones").select("*").eq("is_active", true).order("sort_order"),
      sb.from("categories").select("*").eq("is_active", true).order("sort_order"),
      sb.from("products").select("*").neq("state", "hidden").order("sort_order"),
      sb.from("option_groups").select("*").order("sort_order"),
      sb.from("option_items").select("*").eq("is_active", true).order("sort_order"),
      sb.from("product_sizes").select("*").order("sort_order"),
      sb.from("product_option_groups").select("*").order("sort_order")
    ]).then(function (res) {
      var settings = {};
      ((res[0].data) || []).forEach(function (r) { settings[r.key] = r.value; });

      var itemsByGroup = {};
      ((res[5].data) || []).forEach(function (it) {
        (itemsByGroup[it.group_id] = itemsByGroup[it.group_id] || []).push({
          id: it.id, name: it.name, delta: Number(it.price_delta) || 0
        });
      });
      var groups = {};
      ((res[4].data) || []).forEach(function (g) {
        groups[g.id] = {
          id: g.id, name: g.name, kind: g.kind,
          min_select: g.min_select, max_select: g.max_select,
          is_required: !!g.is_required, items: itemsByGroup[g.id] || []
        };
      });

      var sizesByProduct = {};
      ((res[6].data) || []).forEach(function (s) {
        (sizesByProduct[s.product_id] = sizesByProduct[s.product_id] || []).push({
          name: s.name, delta: Number(s.price_delta) || 0, is_default: !!s.is_default
        });
      });
      var groupsByProduct = {};
      ((res[7].data) || []).forEach(function (pg) {
        (groupsByProduct[pg.product_id] = groupsByProduct[pg.product_id] || []).push(pg.group_id);
      });

      state.data = {
        settings: settings,
        zones: res[1].data || [],
        categories: res[2].data || [],
        products: (res[3].data || []).map(function (p) {
          return {
            id: p.id, category_id: p.category_id, name: p.name, description: p.description,
            base_price: Number(p.base_price), image: p.image_path, state: p.state,
            is_featured: !!p.is_featured, badge: p.badge || "",
            sizes: sizesByProduct[p.id] || [], groups: groupsByProduct[p.id] || []
          };
        }),
        groups: groups
      };
      return state.data;
    });
  }

  function settingsValue(key, fallback) {
    var v = state.data.settings ? state.data.settings[key] : "";
    return v === undefined || v === null || v === "" ? fallback : v;
  }

  /* ---------------- السلة ---------------- */
  function loadCart() {
    try { state.cart = JSON.parse(localStorage.getItem(CART_KEY) || "[]") || []; }
    catch (e) { state.cart = []; }
    if (!Array.isArray(state.cart)) state.cart = [];
  }
  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(state.cart)); } catch (e) {}
  }
  function productById(id) {
    return (state.data.products || []).filter(function (p) { return String(p.id) === String(id); })[0] || null;
  }
  function lineTotal(line) { return Number(line.unit_price) * Number(line.qty); }
  function cartSubtotal() { return state.cart.reduce(function (a, l) { return a + lineTotal(l); }, 0); }
  function cartCount() { return state.cart.reduce(function (a, l) { return a + Number(l.qty); }, 0); }
  function addLine(line) {
    var same = state.cart.filter(function (l) { return l.key === line.key; })[0];
    if (same) {
      same.qty = Math.min(20, Number(same.qty) + Number(line.qty));
      if (same.qty >= 20) toast("أقصى حاجة 20 للصنف الواحد");
    } else {
      if (state.cart.length >= 30) { toast("السلة وصلت حدها"); return; }
      state.cart.push(line);
    }
    saveCart();
    paintCartBadges();
  }

  function paintCartBadges() {
    var n = cartCount();
    var c = $("#cart-count");
    if (c) { c.textContent = n; c.classList.remove("bump"); void c.offsetWidth; c.classList.add("bump"); }
    var bb = $("#bb-cart");
    if (bb) {
      bb.disabled = n === 0;
      $("#bb-cart-label").textContent = n === 0 ? "السلة فاضية" : "السلة (" + money(cartSubtotal()) + ")";
    }
  }

  /* ---------------- رسم المنيو ---------------- */
  function spotCard(p, i) {
    var sold = p.state === "sold_out";
    var img = p.image ? '<img src="' + esc(p.image) + '" alt="' + esc(p.name) + '" loading="lazy">' : "";
    return '<article class="spot' + (i % 2 ? " flip" : "") + (sold ? " sold-out" : "") + '">' +
      '<div class="spot-media">' + img + (sold ? '<div class="sold-strip">خلص</div>' : "") + "</div>" +
      '<div class="spot-body">' +
        '<span class="tag">' + esc(p.badge || "من المطبخ") + "</span>" +
        "<h3>" + esc(p.name) + "</h3>" +
        "<p>" + esc(p.description || "") + "</p>" +
        '<div class="spot-foot"><span class="price">' + money(p.base_price) + "</span>" +
          '<button class="spot-add" type="button" data-add="' + esc(p.id) + '"' + (sold ? " disabled" : "") +
          ' aria-label="ضيف ' + esc(p.name) + '">+</button></div>' +
      "</div></article>";
  }

  function dishRow(p) {
    var sold = p.state === "sold_out";
    var thumb = p.image ? '<img src="' + esc(p.image) + '" alt="" loading="lazy">' : "";
    return '<div class="dish' + (sold ? " sold" : "") + '">' +
      '<div class="thumb">' + thumb + "</div>" +
      "<div>" +
        '<div class="nm"><h4>' + esc(p.name) + "</h4>" +
          (p.badge ? '<span class="flag">' + esc(p.badge) + "</span>" : "") +
          (sold ? '<span class="flag">خلص</span>' : "") +
          '<span class="dotline"></span></div>' +
        '<div class="desc">' + esc(p.description || "") + "</div>" +
      "</div>" +
      '<div style="display:flex;align-items:center;gap:10px">' +
        '<span class="price">' + money(p.base_price) + "</span>" +
        '<button class="add" type="button" data-add="' + esc(p.id) + '"' + (sold ? " disabled" : "") +
        ' aria-label="ضيف ' + esc(p.name) + '">+</button>' +
      "</div></div>";
  }

  function renderMenu() {
    var cats = state.data.categories || [];
    var prods = state.data.products || [];
    $("#cat-chips").innerHTML = cats.map(function (c, i) {
      return '<a class="chip' + (i === 0 ? " active" : "") + '" href="#cat-' + esc(c.id) + '">' + esc(c.name) + "</a>";
    }).join("");

    $("#menu-sections").innerHTML = cats.map(function (c, ci) {
      var list = prods.filter(function (p) { return String(p.category_id) === String(c.id); });
      if (!list.length) return "";
      return '<div class="cat-block" id="cat-' + esc(c.id) + '">' +
        '<div class="cat-head"><span class="idx">' + (ci + 1) + "</span>" +
        "<h3>" + esc(c.name) + '</h3><span class="rule"></span>' +
        '<span style="font-size:12px;color:var(--muted)">' + list.length + " صنف</span></div>" +
        list.map(dishRow).join("") +
      "</div>";
    }).join("");

    $("#menu-count").textContent = prods.length + " صنف في " + cats.length + " أقسام";

    var picked = [], seenCat = {};
    prods.forEach(function (p) {
      if (!p.is_featured || seenCat[p.category_id]) return;
      seenCat[p.category_id] = true;
      picked.push(p);
    });
    var featured = picked.slice(0, 2);
    $("#featured-row").innerHTML = featured.map(spotCard).join("");
    if (!featured.length) $("#featured-section").classList.add("hidden");

    $$("[data-add]").forEach(function (btn) {
      btn.addEventListener("click", function () { onAddClick(btn.getAttribute("data-add")); });
    });
  }

  function renderDelivery() {
    var zones = state.data.zones || [];
    $("#delivery-list").innerHTML = zones.map(function (z) {
      return '<div class="delivery-row">' +
        '<div><div class="zone">' + esc(z.name) + '</div><div class="meta">أقل طلب ' + money(z.min_order) + "</div></div>" +
        '<div style="text-align:end"><div class="price" style="color:var(--ink)">' + money(z.fee) + '</div><div class="meta">حوالي ' + esc(z.eta_minutes) + " دقيقة</div></div>" +
      "</div>";
    }).join("");

    var mins = zones.map(function (z) { return Number(z.min_order) || 0; });
    var etas = zones.map(function (z) { return Number(z.eta_minutes) || 0; });
    $("#big-stats").innerHTML =
      '<div class="big-stat"><div class="v">' + zones.length + '</div><div class="k">مناطق بنوصلها</div></div>' +
      '<div class="big-stat"><div class="v">' + (mins.length ? Math.min.apply(null, mins) : 0) + '</div><div class="k">أقل طلب بالجنيه</div></div>' +
      '<div class="big-stat"><div class="v">' + (etas.length ? Math.min.apply(null, etas) : 0) + '</div><div class="k">أسرع توصيل (دقيقة)</div></div>';

    var st = state.data.settings || {};
    $("#delivery-hours").textContent = "بنفتح من " + (st.open_hour || "12:00") + " لـ " + (st.close_hour || "02:00");
    $("#delivery-note").textContent = "بنوصل جوه " + settingsValue("city", "بورسعيد") +
      " بس. كل حاجة بتتحضّر بعد الطلب، والوقت المتوقع من لحظة ما نأكد.";
  }

  function renderStatus() {
    var s = storeStatus();
    var bar = $("#status-bar");
    bar.classList.toggle("closed", !s.open);
    $("#status-text").textContent = s.label;
  }

  function renderFooter() {
    var url = settingsValue("footer_credit_url", "");
    var text = settingsValue("footer_credit_text", "");
    var wrap = $("#footer-credit-wrap");
    if (url && text) {
      var a = $("#footer-credit");
      a.href = url; a.textContent = text;
      wrap.classList.remove("hidden");
    } else {
      wrap.classList.add("hidden");
    }
  }

  /* ---------------- شيت الصنف ---------------- */
  function openSheet(product) {
    var groups = (product.groups || []).map(function (gid) { return state.data.groups[gid]; }).filter(Boolean);
    var hasChoices = groups.length > 0 || (product.sizes || []).length > 0;
    if (!hasChoices) { quickAdd(product); return; }

    var defSize = (product.sizes || []).filter(function (s) { return s.is_default; })[0] || (product.sizes || [])[0] || null;
    state.sheet = { product: product, size: defSize, selected: {}, qty: 1 };
    groups.forEach(function (g) {
      state.sheet.selected[g.id] = {};
      if (g.kind === "single" && g.is_required) state.sheet.selected[g.id][g.items[0].id] = true;
    });

    $("#sheet-title").textContent = product.name;
    $("#sheet-desc").textContent = product.description || "";
    $("#sheet-note").value = "";
    $("#sheet-qty-val").textContent = "1";
    renderSheetOptions();
    $("#sheet-back").classList.add("open");
    $("#sheet").classList.add("open");
  }

  function closeSheet() {
    $("#sheet-back").classList.remove("open");
    $("#sheet").classList.remove("open");
    state.sheet = null;
  }

  function sheetUnitPrice() {
    var s = state.sheet;
    if (!s) return 0;
    var total = Number(s.product.base_price) || 0;
    if (s.size) total += Number(s.size.delta) || 0;
    Object.keys(s.selected).forEach(function (gid) {
      var g = state.data.groups[gid];
      if (!g) return;
      Object.keys(s.selected[gid]).forEach(function (oid) {
        var it = (g.items || []).filter(function (i) { return String(i.id) === String(oid); })[0];
        if (it) total += Number(it.delta) || 0;
      });
    });
    return total;
  }

  function renderSheetOptions() {
    var s = state.sheet;
    var host = $("#sheet-options");
    var html = "";
    if ((s.product.sizes || []).length) {
      html += '<div class="opt-group"><h4>الحجم</h4>' + s.product.sizes.map(function (sz) {
        var sel = s.size && s.size.name === sz.name;
        return '<label class="opt-row' + (sel ? " sel" : "") + '">' +
          '<span style="display:flex;align-items:center;gap:8px"><input type="radio" name="size" value="' + esc(sz.name) + '"' + (sel ? " checked" : "") + ">" + esc(sz.name) + "</span>" +
          '<span class="delta">' + (Number(sz.delta) ? "+" + money(sz.delta) : "") + "</span></label>";
      }).join("") + "</div>";
    }
    (s.product.groups || []).forEach(function (gid) {
      var g = state.data.groups[gid];
      if (!g) return;
      var hint = g.kind === "single" ? (g.is_required ? "اختار واحد" : "اختياري") : "لحد " + g.max_select + " اختيارات";
      html += '<div class="opt-group" data-group="' + esc(g.id) + '"><h4>' + esc(g.name) +
        ' <span class="hint">' + hint + "</span></h4>" +
        (g.items || []).map(function (it) {
          var sel = !!s.selected[g.id][it.id];
          return '<label class="opt-row' + (sel ? " sel" : "") + '">' +
            '<span style="display:flex;align-items:center;gap:8px"><input type="' + (g.kind === "single" ? "radio" : "checkbox") +
            '" name="grp-' + esc(g.id) + '" value="' + esc(it.id) + '"' + (sel ? " checked" : "") + ">" + esc(it.name) + "</span>" +
            '<span class="delta">' + (Number(it.delta) ? "+" + money(it.delta) : "") + "</span></label>";
        }).join("") + "</div>";
    });
    host.innerHTML = html;

    $$("#sheet-options input").forEach(function (inp) {
      inp.addEventListener("change", function () {
        var name = inp.getAttribute("name");
        if (name === "size") {
          state.sheet.size = (s.product.sizes || []).filter(function (x) { return x.name === inp.value; })[0] || null;
        } else {
          var gid = name.replace("grp-", "");
          var g = state.data.groups[gid];
          if (!g) return;
          if (g.kind === "single") {
            state.sheet.selected[gid] = {};
            state.sheet.selected[gid][inp.value] = true;
          } else {
            var chosen = Object.keys(state.sheet.selected[gid]);
            if (inp.checked) {
              if (chosen.length >= g.max_select) {
                inp.checked = false;
                toast("أقصى " + g.max_select + " إضافات");
                return;
              }
              state.sheet.selected[gid][inp.value] = true;
            } else {
              delete state.sheet.selected[gid][inp.value];
            }
          }
        }
        paintSheetPrices();
        renderSheetOptions();
      });
    });
    paintSheetPrices();
  }

  function paintSheetPrices() {
    if (!state.sheet) return;
    var unit = sheetUnitPrice();
    var total = unit * state.sheet.qty;
    $("#sheet-price").textContent = money(total);
    $("#sheet-add").textContent = "أضف للسلة — " + money(total);
  }

  function quickAdd(product) {
    addLine({
      key: String(product.id) + "||",
      product_id: product.id,
      name: product.name,
      image: product.image || "",
      size: "",
      options: [],
      note: "",
      unit_price: Number(product.base_price) || 0,
      qty: 1
    });
    toast("اتضاف للسلة");
  }

  function addFromSheet() {
    var s = state.sheet;
    if (!s) return;
    var groups = (s.product.groups || []).map(function (gid) { return state.data.groups[gid]; }).filter(Boolean);
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      if (g.is_required && !Object.keys(s.selected[g.id]).length) { toast("اختار " + g.name); return; }
    }
    var opts = [];
    groups.forEach(function (g) {
      Object.keys(s.selected[g.id]).forEach(function (oid) {
        var it = (g.items || []).filter(function (x) { return String(x.id) === String(oid); })[0];
        if (it) opts.push({ id: it.id, group: g.name, name: it.name, delta: Number(it.delta) || 0 });
      });
    });
    var key = String(s.product.id) + "|" + (s.size ? s.size.name : "") + "|" +
      opts.map(function (o) { return o.name; }).sort().join(",");
    addLine({
      key: key,
      product_id: s.product.id,
      name: s.product.name,
      image: s.product.image || "",
      size: s.size ? s.size.name : "",
      options: opts,
      note: ($("#sheet-note").value || "").trim(),
      unit_price: sheetUnitPrice(),
      qty: s.qty
    });
    closeSheet();
    toast("اتضاف للسلة");
  }

  function onAddClick(pid) {
    var p = productById(pid);
    if (!p) return;
    if (!storeStatus().open) { toast("المطعم مقفول دلوقتي"); return; }
    openSheet(p);
  }

  /* ---------------- السلة: الشاشة ---------------- */
  function renderCart() {
    var host = $("#cart-body");
    if (!state.cart.length) {
      host.innerHTML = '<div class="empty-state"><div class="big">السلة فاضية</div><p>اختار حاجة من المنيو وارجع.</p>' +
        '<p style="margin-top:14px"><a class="btn small" href="#menu">روح للمنيو</a></p></div>';
      $("#cart-notice").classList.add("hidden");
      return;
    }
    var rows = state.cart.map(function (l, i) {
      var img = l.image ? '<img src="' + esc(l.image) + '" alt="">' : '<div class="ph-sm">' + esc(l.name.charAt(0)) + "</div>";
      var opts = [];
      if (l.size) opts.push(l.size);
      (l.options || []).forEach(function (o) { opts.push(o.name); });
      if (l.note) opts.push("ملاحظة: " + l.note);
      return '<div class="cart-line">' + img +
        '<div><div class="nm">' + esc(l.name) + "</div>" +
        (opts.length ? '<div class="opts">' + esc(opts.join("، ")) + "</div>" : "") +
        '<div class="qty sm" style="margin-top:6px"><button type="button" data-q="' + i + '" data-d="-1">−</button>' +
        "<span>" + l.qty + '</span><button type="button" data-q="' + i + '" data-d="1">+</button></div></div>' +
        '<div class="line-right"><span class="price">' + money(lineTotal(l)) + "</span>" +
        '<button class="remove" type="button" data-rm="' + i + '">شيل</button></div></div>';
    }).join("");

    host.innerHTML = rows +
      '<div class="totals"><div class="row"><span>الإجمالي الفرعي</span><span class="num">' + money(cartSubtotal()) + "</span></div>" +
      '<div class="row"><span>مصاري التوصيل</span><span class="num">تتحسب في الشيك أوت</span></div>' +
      '<div class="row grand"><span>الإجمالي</span><span class="price">' + money(cartSubtotal()) + "</span></div></div>" +
      '<div style="margin:16px 0 30px"><a class="btn full" href="#/checkout">كمّل الطلب</a></div>';

    $$("[data-q]").forEach(function (b) {
      b.addEventListener("click", function () {
        var i = +b.getAttribute("data-q"), d = +b.getAttribute("data-d");
        var l = state.cart[i];
        if (!l) return;
        l.qty = Math.min(20, Math.max(0, Number(l.qty) + d));
        if (l.qty === 0) state.cart.splice(i, 1);
        saveCart(); renderCart(); paintCartBadges();
      });
    });
    $$("[data-rm]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.cart.splice(+b.getAttribute("data-rm"), 1);
        saveCart(); renderCart(); paintCartBadges();
      });
    });
  }

  /* ---------------- الشيك أوت ---------------- */
  function fillZones() {
    var sel = $("#f-zone");
    sel.innerHTML = '<option value="">اختار منطقتك</option>' + (state.data.zones || []).map(function (z) {
      return '<option value="' + esc(z.id) + '">' + esc(z.name) + " - " + money(z.fee) + " (أقل طلب " + money(z.min_order) + ")</option>";
    }).join("");
  }

  function zoneById(id) {
    return (state.data.zones || []).filter(function (z) { return String(z.id) === String(id); })[0] || null;
  }

  function checkoutTotals() {
    var subtotal = cartSubtotal();
    var isDelivery = ($('input[name="otype"]:checked') || {}).value !== "pickup";
    var zone = isDelivery ? zoneById($("#f-zone").value) : null;
    var fee = isDelivery && zone ? Number(zone.fee) : 0;
    return { subtotal: subtotal, fee: fee, total: subtotal + fee, zone: zone, isDelivery: isDelivery };
  }

  function renderCheckoutTotals() {
    var t = checkoutTotals();
    var free = Number(settingsValue("free_delivery_over", 0));
    if (free > 0 && t.subtotal >= free) t.fee = 0;
    $("#checkout-totals").innerHTML =
      '<div class="row"><span>الإجمالي الفرعي</span><span class="num">' + money(t.subtotal) + "</span></div>" +
      '<div class="row"><span>مصاري التوصيل</span><span class="num">' + (t.isDelivery ? money(t.fee) : "استلام من الفرع") + "</span></div>" +
      '<div class="row grand"><span>الإجمالي</span><span class="price">' + money(t.subtotal + t.fee) + "</span></div>";

    var notice = $("#checkout-notice");
    var txt = $("#checkout-notice-text");
    var btn = $("#place-order");
    var st = storeStatus();
    if (!st.open) { notice.classList.remove("hidden"); txt.textContent = st.label; btn.disabled = true; return; }
    if (t.isDelivery && !t.zone) { notice.classList.add("hidden"); btn.disabled = false; return; }
    if (t.zone && t.subtotal < Number(t.zone.min_order)) {
      notice.classList.remove("hidden");
      txt.textContent = "أقل طلب للمنطقة دي " + money(t.zone.min_order) + "، ناقصك " + money(Number(t.zone.min_order) - t.subtotal);
      btn.disabled = true; return;
    }
    notice.classList.add("hidden");
    btn.disabled = false;
  }

  function validateCheckout() {
    var ok = true;
    function mark(sel, bad) {
      var f = $(sel).closest("label.field");
      if (f) f.classList.toggle("invalid", bad);
      if (bad) ok = false;
    }
    mark("#f-name", ($("#f-name").value || "").trim().length < 2);
    mark("#f-phone", !PHONE_RE.test($("#f-phone").value || ""));
    var isDelivery = ($('input[name="otype"]:checked') || {}).value !== "pickup";
    if (isDelivery) {
      mark("#f-zone", !$("#f-zone").value);
      mark("#f-street", ($("#f-street").value || "").trim().length < 5);
      mark("#f-landmark", ($("#f-landmark").value || "").trim().length < 3);
    }
    return ok;
  }

  function orderCode() {
    var d = nowCairo();
    var yy = String(d.getFullYear()).slice(2);
    var mm = String(d.getMonth() + 1).padStart(2, "0");
    var dd = String(d.getDate()).padStart(2, "0");
    var rnd = String(Math.floor(1000 + Math.random() * 9000));
    return "G-" + yy + mm + dd + "-" + rnd;
  }

  function collectOrder() {
    var t = checkoutTotals();
    var free = Number(settingsValue("free_delivery_over", 0));
    if (free > 0 && t.subtotal >= free) t.fee = 0;
    var method = ($('input[name="pmethod"]:checked') || {}).value || "cash_on_delivery";
    var address = t.isDelivery ? {
      street: ($("#f-street").value || "").trim(),
      building: ($("#f-building").value || "").trim(),
      floor: ($("#f-floor").value || "").trim(),
      apartment: "",
      landmark: ($("#f-landmark").value || "").trim()
    } : null;
    return {
      customer_name: ($("#f-name").value || "").trim(),
      phone: ($("#f-phone").value || "").trim(),
      type: t.isDelivery ? "delivery" : "pickup",
      zone_id: t.zone ? t.zone.id : null,
      zone_name: t.zone ? t.zone.name : "",
      address: address,
      note: ($("#f-notes").value || "").trim(),
      payment_method: method,
      subtotal: t.subtotal,
      delivery_fee: t.fee,
      total: t.subtotal + t.fee,
      idempotency_key: "web-" + ($("#f-phone").value || "").trim() + "-" + Math.round(t.subtotal * 100) + "-" +
        state.cart.map(function (l) { return l.key + "x" + l.qty; }).join("|"),
      items: state.cart.map(function (l) {
        return {
          product_id: l.product_id,
          product_name: l.name,
          size_name: l.size || null,
          option_ids: (l.options || []).map(function (o) { return o.id; }).filter(Boolean),
          option_names: (l.options || []).map(function (o) { return o.name; }),
          qty: l.qty,
          unit_price: l.unit_price,
          line_total: lineTotal(l),
          note: l.note || null
        };
      })
    };
  }

  function demoOrderFrom(payload) {
    return {
      id: "o" + Date.now(),
      code: orderCode(),
      customer_name: payload.customer_name,
      phone: payload.phone,
      type: payload.type,
      zone_name: payload.zone_name,
      address: payload.address
        ? [payload.address.street, "عمارة " + (payload.address.building || "-"), "دور " + (payload.address.floor || "-"), "علامة: " + payload.address.landmark].join("، ")
        : "",
      note: payload.note,
      status: payload.payment_method === "cash_on_delivery" ? "placed" : "pending_payment",
      payment_method: payload.payment_method,
      payment_status: "unpaid",
      subtotal: payload.subtotal,
      delivery_fee: payload.delivery_fee,
      total: payload.total,
      items: payload.items.map(function (it) {
        return { name: it.product_name, qty: it.qty, unit_price: it.unit_price, line_total: it.line_total, options: it.option_names, note: it.note || "" };
      }),
      created_at: new Date().toISOString()
    };
  }

  function saveDemoOrder(order) {
    var list = [];
    try { list = JSON.parse(localStorage.getItem(DEMO_ORDERS_KEY) || "[]") || []; } catch (e) { list = []; }
    list.unshift(order);
    try { localStorage.setItem(DEMO_ORDERS_KEY, JSON.stringify(list.slice(0, 50))); } catch (e) {}
  }

  function placeOrder(ev) {
    ev.preventDefault();
    if (!validateCheckout()) { toast("بص على الحقول اللي عليها علامة حمرا"); return; }
    var btn = $("#place-order");
    btn.disabled = true;
    btn.textContent = "بنسجّل طلبك…";
    var order = collectOrder();

    function done(saved) {
      var finalOrder = saved || demoOrderFrom(order);
      state.lastOrder = finalOrder;
      try { localStorage.setItem("gusto:last-order", JSON.stringify(finalOrder)); } catch (e) {}
      state.cart = []; saveCart(); paintCartBadges();
      btn.disabled = false; btn.textContent = "أكّد الطلب";
      location.hash = finalOrder.payment_method === "cash_on_delivery" ? "#/track/" + finalOrder.code : "#/pay/" + finalOrder.code;
    }
    function fail(msg) {
      btn.disabled = false; btn.textContent = "أكّد الطلب";
      toast(msg || "الطلب مابعتش، جرّب تاني");
    }

    if (DEMO_MODE) {
      var demo = demoOrderFrom(order);
      saveDemoOrder(demo);
      setTimeout(function () { done(demo); }, 400);
      return;
    }
    sb.rpc("place_order", { payload: order }).then(function (res) {
      if (res.error) { fail(res.error.message || "الطلب مابعتش، جرّب تاني"); return; }
      var r = res.data || {};
      var saved = demoOrderFrom(order);
      saved.code = r.code || saved.code;
      saved.id = r.code || saved.id;
      saved.total = Number(r.total) || saved.total;
      saved.status = r.status || saved.status;
      done(saved);
    });
  }

  /* ---------------- الدفع ---------------- */
  function currentOrder(code) {
    if (state.lastOrder && state.lastOrder.code === code) return Promise.resolve(state.lastOrder);
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem("gusto:last-order") || "null"); } catch (e) {}
    if (cached && cached.code === code) { state.lastOrder = cached; return Promise.resolve(cached); }
    if (DEMO_MODE) {
      var list = [];
      try { list = JSON.parse(localStorage.getItem(DEMO_ORDERS_KEY) || "[]") || []; } catch (e) {}
      var all = list.concat(DEMO.demo_orders || []);
      return Promise.resolve(all.filter(function (o) { return o.code === code; })[0] || null);
    }
    return sb.rpc("track_order", { p_code: code }).then(function (res) {
      var r = res.data;
      if (!r) return null;
      return {
        id: r.code, code: r.code, status: r.status, type: r.type,
        subtotal: Number(r.subtotal), delivery_fee: Number(r.delivery_fee), total: Number(r.total),
        payment_method: r.payment_method, payment_status: r.payment_status,
        note: r.note, created_at: r.created_at,
        items: (r.items || []).map(function (it) {
          return {
            name: it.name, qty: it.qty, unit_price: Number(it.unit_price),
            line_total: Number(it.line_total), options: it.options || []
          };
        })
      };
    });
  }

  function renderPay(code) {
    currentOrder(code).then(function (order) {
      if (!order) { toast("الطلب مش موجود"); location.hash = "#/"; return; }
      state.lastOrder = order;
      $("#pay-code").textContent = order.code;
      $("#pay-amount").textContent = money(order.total);
      var isVodafone = order.payment_method === "vodafone_cash";
      var target = isVodafone ? settingsValue("vodafone_cash", "") : settingsValue("instapay", "");
      var copyBtn = $("#copy-pay");
      $("#pay-method-label").textContent = isVodafone ? "رقم فودافون كاش" : "عنوان إنستا باي";

      if (DEMO_MODE) {
        $("#pay-target").textContent = "رقم التحويل هيتحدد بعد ربط حساب المطعم";
        $("#pay-target").classList.add("note");
        copyBtn.disabled = true;
        copyBtn.textContent = "مش متاح";
        $("#pay-help").textContent = "دي نسخة تجريبية، فمفيش تحويل حقيقي. لما المطعم يربط حسابه، الرقم بيظهر هنا والتحويل بيتأكد من لوحة الأدمن.";
        $("#pay-support").textContent = "أي بيانات تحويل بتتكتب هنا مش بتتبعت لأي حد في وضع العرض.";
        return;
      }

      $("#pay-target").textContent = target || "لسه ماتحددش";
      copyBtn.disabled = !target;
      copyBtn.textContent = target ? "انسخ" : "مش متاح";
      $("#pay-help").textContent = isVodafone
        ? "حوّل المبلغ على الرقم ده من محفظتك، وبعدها اكتب بيانات التحويل تحت."
        : "حوّل المبلغ على عنوان إنستا باي ده، وبعدها اكتب بيانات التحويل تحت.";
      $("#pay-support").textContent = "لو حوّلت غلط أو المبلغ مختلف، كلّمنا على " + settingsValue("phone", "المطعم");
    });
  }

  function submitPay(ev) {
    ev.preventDefault();
    var sender = ($("#p-sender").value || "").trim();
    var ref = ($("#p-ref").value || "").trim();
    var senderOk = PHONE_RE.test(sender);
    var refOk = ref.length >= 6;
    $("#p-sender").closest("label.field").classList.toggle("invalid", !senderOk);
    $("#p-ref").closest("label.field").classList.toggle("invalid", !refOk);
    if (!senderOk || !refOk) { toast("بص على بيانات التحويل"); return; }

    var order = state.lastOrder;
    if (!order) { toast("الطلب مش موجود"); return; }
    var btn = $("#pay-submit");
    btn.disabled = true; btn.textContent = "بنسجل التحويل…";

    function done() {
      order.status = "placed";
      order.payment_status = "awaiting_review";
      order.sender_number = sender;
      order.reference = ref;
      state.lastOrder = order;
      try { localStorage.setItem("gusto:last-order", JSON.stringify(order)); } catch (e) {}
      location.hash = "#/track/" + order.code;
    }
    if (DEMO_MODE) { setTimeout(done, 350); return; }
    function send(proofPath) {
      sb.rpc("submit_payment", { p_code: order.code, p_sender: sender, p_reference: ref, p_proof: proofPath || null })
        .then(function (res) {
          if (res.error) {
            btn.disabled = false; btn.textContent = "أرسلت التحويل";
            toast(res.error.message || "التحويل ماتسجلش، جرّب تاني");
            return;
          }
          done();
        });
    }

    var file = $("#p-proof").files && $("#p-proof").files[0];
    if (!file) { send(null); return; }
    var path = "proofs/" + order.code + "-" + Date.now() + ".jpg";
    sb.storage.from("proofs").upload(path, file, { upsert: true }).then(function (res) {
      send(res.error ? null : path);
    });
  }

  /* ---------------- متابعة الطلب ---------------- */
  var STATUS_LABEL = {
    pending_payment: "مستني الدفع",
    placed: "اتستلم",
    accepted: "اتقبل",
    preparing: "بيتحضّر",
    out_for_delivery: "مع الدليفري",
    delivered: "اتسلّم",
    rejected: "اترفض",
    canceled: "اتلغى"
  };
  var STEPS = [
    { key: "placed", label: "الطلب وصل" },
    { key: "accepted", label: "اتقبل" },
    { key: "preparing", label: "بيتحضّر" },
    { key: "out_for_delivery", label: "مع الدليفري" },
    { key: "delivered", label: "اتسلّم" }
  ];

  function renderTrack(code) {
    var host = $("#track-body");
    if (!code) {
      host.innerHTML = '<div class="a-card" style="background:var(--white);border:2px solid var(--ink);border-radius:var(--radius);padding:14px;box-shadow:var(--shadow-sm)">' +
        '<label class="field"><span>كود الطلب</span><input type="text" id="track-code-input" placeholder="G-261214-0007"></label>' +
        '<button class="btn full" id="track-go" type="button">شوف الطلب</button></div>' +
        '<p style="font-size:13px;color:var(--muted);margin-top:12px">الكود بيوصلك في آخر شاشة بعد ما تطلب.</p>';
      $("#track-go").addEventListener("click", function () {
        var v = ($("#track-code-input").value || "").trim().toUpperCase();
        if (v) location.hash = "#/track/" + v;
      });
      return;
    }
    host.innerHTML = '<p style="padding:20px 0;color:var(--muted)">بنجيب الطلب…</p>';
    currentOrder(code).then(function (order) {
      if (!order) {
        host.innerHTML = '<div class="empty-state"><div class="big">الطلب مش موجود</div><p>بص على الكود وجرّب تاني.</p></div>';
        return;
      }
      var idx = STEPS.map(function (s) { return s.key; }).indexOf(order.status);
      if (order.status === "delivered") idx = STEPS.length - 1;
      var tl = STEPS.map(function (s, i) {
        var cls = i < idx ? "done" : (i === idx ? "now" : "");
        var label = (order.type === "pickup" && s.key === "out_for_delivery") ? "جاهز للاستلام" : s.label;
        return '<div class="tl-step ' + cls + '"><div class="tl-dot">' + (i < idx ? "✓" : i + 1) + "</div>" +
          '<div><div class="tl-label">' + label + "</div></div></div>";
      }).join("");

      var items = (order.items || []).map(function (it) {
        return '<div class="a-items"><div class="it"><span>' + esc(it.name) + " ×" + it.qty +
          (it.options && it.options.length ? "<small>" + esc(it.options.join("، ")) + "</small>" : "") +
          '</span><span class="num">' + money(it.line_total != null ? it.line_total : (Number(it.unit_price) || 0) * Number(it.qty)) + "</span></div></div>";
      }).join("");

      var payLabel = order.payment_method === "vodafone_cash" ? "فودافون كاش"
        : order.payment_method === "instapay" ? "إنستا باي" : "كاش عند الاستلام";
      var payState = order.payment_status === "paid" ? "مدفوع"
        : order.payment_status === "awaiting_review" ? "مستني تأكيد التحويل" : "غير مدفوع";

      host.innerHTML =
        '<div class="pay-box">' +
          '<p style="font-size:13px;color:var(--muted)">كود الطلب</p>' +
          '<p class="track-code num">' + esc(order.code) + "</p>" +
          '<p style="margin-top:6px;font-weight:700;color:' + (order.status === "rejected" || order.status === "canceled" ? "var(--danger)" : "var(--olive)") + '">' +
            esc(STATUS_LABEL[order.status] || order.status) + "</p>" +
          '<div class="timeline">' + tl + "</div>" +
          items +
          '<div class="totals" style="margin-top:12px"><div class="row"><span>التوصيل</span><span class="num">' + money(order.delivery_fee) + "</span></div>" +
          '<div class="row grand"><span>الإجمالي</span><span class="price">' + money(order.total) + "</span></div></div>" +
          '<p style="font-size:13px;color:var(--muted);margin-top:10px">الدفع: ' + payLabel + " - " + payState + "</p>" +
          (order.note ? '<p style="font-size:13px;color:var(--muted)">ملاحظتك: ' + esc(order.note) + "</p>" : "") +
        "</div>" +
        '<div style="margin:16px 0 30px"><a class="btn full" href="#menu">اطلب تاني</a></div>';
    });
  }

  /* ---------------- الراوتر ---------------- */
  function showView(id) {
    $$(".view").forEach(function (v) { v.classList.toggle("active", v.id === id); });
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
  }

  function route() {
    var h = location.hash || "#/";
    var payMatch = h.match(/^#\/pay\/(.+)$/);
    var trackMatch = h.match(/^#\/track\/?(.*)$/);
    if (h === "#/cart") { renderCart(); showView("view-cart"); return; }
    if (h === "#/checkout") {
      if (!state.cart.length) { location.hash = "#/cart"; return; }
      fillZones(); renderCheckoutTotals(); showView("view-checkout"); return;
    }
    if (payMatch) { showView("view-pay"); renderPay(decodeURIComponent(payMatch[1])); return; }
    if (trackMatch) { showView("view-track"); renderTrack(decodeURIComponent(trackMatch[1] || "")); return; }
    showView("view-home");
    if (h && h !== "#/" && h.indexOf("#/") !== 0) {
      var el = document.getElementById(h.replace("#", ""));
      if (el) setTimeout(function () { el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 60);
    }
  }

  /* ---------------- زرار تثبيت التطبيق ---------------- */
  var deferredPrompt = null;
  function isStandalone() {
    return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  }
  function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent || ""); }

  function setupInstall() {
    var btn = $("#install-app");
    if (!btn) return;
    if (isStandalone()) { btn.hidden = true; return; }

    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      deferredPrompt = e;
      btn.hidden = false;
    });

    if (isIOS()) btn.hidden = false;

    btn.addEventListener("click", function () {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        deferredPrompt.userChoice.then(function () { deferredPrompt = null; btn.hidden = true; });
        return;
      }
      showIOSSheet();
    });
  }

  function showIOSSheet() {
    var back = document.createElement("div");
    back.className = "sheet-backdrop open";
    back.style.zIndex = "90";
    var box = document.createElement("div");
    box.className = "sheet open";
    box.style.zIndex = "91";
    box.innerHTML = '<div class="sheet-head"><h3>ثبّت جوستو على شاشتك</h3>' +
      '<button class="sheet-close" type="button" aria-label="إغلاق">×</button></div>' +
      '<p style="font-size:14px;margin-bottom:12px">خطوتين بس من Safari:</p>' +
      '<ol style="font-size:15px;line-height:2;padding-inline-start:22px;margin:0 0 14px">' +
      "<li>دوس على زرار المشاركة (المربع اللي فوقه سهم) تحت في المتصفح.</li>" +
      "<li>اختار <b>إضافة إلى الشاشة الرئيسية</b>، وبعدها <b>إضافة</b>.</li></ol>" +
      '<button class="btn full" type="button" id="ios-ok">تمام</button>';
    document.body.appendChild(back);
    document.body.appendChild(box);
    function close() { back.remove(); box.remove(); }
    back.addEventListener("click", close);
    box.querySelector(".sheet-close").addEventListener("click", close);
    box.querySelector("#ios-ok").addEventListener("click", close);
  }

  /* ---------------- ربط الأحداث ---------------- */
  function wire() {
    $("#header-cart").addEventListener("click", function () { location.hash = "#/cart"; });
    $("#bb-cart").addEventListener("click", function () { location.hash = "#/cart"; });
    $("#sheet-close").addEventListener("click", closeSheet);
    $("#sheet-back").addEventListener("click", closeSheet);
    $("#sheet-add").addEventListener("click", addFromSheet);
    $$("#sheet-qty button").forEach(function (b) {
      b.addEventListener("click", function () {
        if (!state.sheet) return;
        state.sheet.qty = Math.min(20, Math.max(1, state.sheet.qty + Number(b.getAttribute("data-d"))));
        $("#sheet-qty-val").textContent = state.sheet.qty;
        paintSheetPrices();
      });
    });
    $$('input[name="otype"]').forEach(function (r) {
      r.addEventListener("change", function () {
        $$("#type-options .pay-opt").forEach(function (l) {
          l.classList.toggle("sel", l.querySelector("input").checked);
        });
        var isDelivery = ($('input[name="otype"]:checked') || {}).value !== "pickup";
        $("#delivery-fields").classList.toggle("hidden", !isDelivery);
        renderCheckoutTotals();
      });
    });
    $$('input[name="pmethod"]').forEach(function (r) {
      r.addEventListener("change", function () {
        $$("#pay-options .pay-opt").forEach(function (l) {
          l.classList.toggle("sel", l.querySelector("input").checked);
        });
      });
    });
    $("#f-zone").addEventListener("change", renderCheckoutTotals);
    $("#checkout-form").addEventListener("submit", placeOrder);
    $("#pay-form").addEventListener("submit", submitPay);
    var proofInput = $("#p-proof");
    if (proofInput) {
      proofInput.addEventListener("change", function () {
        var f = proofInput.files && proofInput.files[0];
        var hint = $("#p-proof-hint");
        if (hint) hint.textContent = f ? "الصورة: " + f.name : "مفيش صورة مختارة";
      });
    }
    $("#copy-pay").addEventListener("click", function () {
      var txt = $("#pay-target").textContent;
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { toast("اتنسخ"); }, function () { toast(txt); });
      else toast(txt);
    });
    $("#cart-refresh").addEventListener("click", function () {
      state.cart = state.cart.filter(function (l) {
        var p = productById(l.product_id);
        return p && p.state !== "hidden" && p.state !== "sold_out";
      });
      saveCart(); renderCart(); paintCartBadges();
      $("#cart-notice").classList.add("hidden");
    });
    window.addEventListener("hashchange", route);
  }

  /* ---------------- التشغيل ---------------- */
  function boot() {
    loadCart();
    loadData().then(function () {
      renderStatus();
      renderMenu();
      renderDelivery();
      renderFooter();
      fillZones();
      paintCartBadges();
      wire();
      setupInstall();
      route();
      if (DEMO_MODE) {
        var dbar = $("#demo-bar");
        if (dbar) dbar.classList.remove("hidden");
      }
      var codEnabled = String(settingsValue("cod_enabled", "1")) !== "0";
      if (!codEnabled) {
        var cod = $("#cod-opt");
        if (cod) {
          cod.classList.add("hidden");
          if ((($('input[name="pmethod"]:checked') || {}).value) === "cash_on_delivery") {
            var first = $('input[name="pmethod"]');
            if (first) { first.checked = true; first.dispatchEvent(new Event("change")); }
          }
        }
      }
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("sw.js").catch(function () {});
      }
    }).catch(function (err) {
      console.error(err);
      toast("المنيو مجاش، جرّب تحدّث الصفحة");
    });
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
