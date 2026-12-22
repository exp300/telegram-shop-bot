import { Bot, InlineKeyboard, InputFile, InputMediaBuilder, GrammyError, HttpError } from "grammy";
import { fileURLToPath } from "node:url";
import { db } from "./db.js";
import { categories, items, itemById, cartLines, cartTotal } from "./catalog.js";

const token = process.env.BOT_TOKEN;
if (!token) throw new Error("BOT_TOKEN is missing (see .env.example)");

// Real admins get new-order alerts and can broadcast. Everyone else can open
// a read-only-ish "demo admin" view so potential clients can see the panel.
const ADMIN_IDS = (process.env.ADMIN_IDS || "").split(",").map((s) => Number(s.trim())).filter(Boolean);
const isAdmin = (id) => ADMIN_IDS.includes(id);

const SHOP = process.env.SHOP_NAME || "Bali Brew";
const STATUS = { new: "🆕 New", preparing: "👨‍🍳 Preparing", ready: "✅ Ready for pickup", done: "📦 Picked up", cancelled: "❌ Cancelled" };

const bot = new Bot(token);

// ---------- helpers ----------
const fmtStars = (n) => `${n} ⭐`;
const day = (d) => d.toISOString().slice(0, 10);
const prettyDay = (iso) =>
  new Date(iso + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

// Photos are uploaded once, then reused by Telegram file_id.
const IMG_DIR = fileURLToPath(new URL("../img/", import.meta.url));
const MINIAPP_URL = process.env.MINIAPP_URL || "";
const fileIds = new Map();
const photo = (name) => fileIds.get(name) || new InputFile(IMG_DIR + name + ".jpg");
const remember = (name, msg) => {
  const sizes = msg?.photo;
  if (sizes?.length) fileIds.set(name, sizes[sizes.length - 1].file_id);
};

async function show(ctx, text, keyboard) {
  const opts = { parse_mode: "HTML", reply_markup: keyboard };
  // A photo card can't become a text message: replace it.
  if (ctx.callbackQuery?.message?.photo) {
    await ctx.deleteMessage().catch(() => {});
    await ctx.reply(text, opts);
    return;
  }
  if (ctx.callbackQuery?.message) {
    try {
      await ctx.editMessageText(text, opts);
      return;
    } catch (e) {
      if (!String(e.description || "").includes("message is not modified")) {
        await ctx.reply(text, opts);
      }
      return;
    }
  }
  await ctx.reply(text, opts);
}

function mainMenu(userId) {
  const count = Object.values(db.cart(userId)).reduce((a, b) => a + b, 0);
  return new InlineKeyboard()
    .text("📋 Menu", "menu").text(`🛒 Cart${count ? ` (${count})` : ""}`, "cart").row()
    .text("📅 Book a table", "book").text("🧾 My orders", "orders").row()
    .text("⚙️ Admin panel (demo)", "admin")
    .row(...(MINIAPP_URL ? [InlineKeyboard.webApp("✨ Open the app", MINIAPP_URL)] : []));
}

// ---------- middleware ----------
bot.use(async (ctx, next) => {
  if (ctx.from) db.upsertUser(ctx.from);
  await next();
});

// ---------- start ----------
async function home(ctx) {
  const name = ctx.from.first_name || "there";
  await show(
    ctx,
    `Hi ${name}! 👋 Welcome to <b>${SHOP}</b>.\n\n` +
      `Order ahead and skip the line, or book a table for later.\n\n` +
      `<i>This is a demo bot: menu, cart, payments with Telegram Stars, table booking and an admin panel.</i>`,
    mainMenu(ctx.from.id),
  );
}
bot.command("start", home);
bot.callbackQuery("home", async (ctx) => {
  await ctx.answerCallbackQuery();
  await home(ctx);
});

// ---------- menu & cart ----------
bot.callbackQuery("menu", async (ctx) => {
  await ctx.answerCallbackQuery();
  const kb = new InlineKeyboard();
  categories.forEach((c) => kb.text(c.title, `cat:${c.id}`).row());
  kb.text("⬅️ Back", "home");
  await show(ctx, "<b>Menu</b>\nPick a category:", kb);
});

function categoryView(userId, catId) {
  const cart = db.cart(userId);
  const cat = categories.find((c) => c.id === catId);
  const list = items.filter((i) => i.cat === catId);
  const text =
    `<b>${cat.title}</b>\n\n` +
    list.map((i) => `<b>${i.title}</b> · ${fmtStars(i.price)}\n<i>${i.desc}</i>${cart[i.id] ? `\nIn cart: ${cart[i.id]}` : ""}`).join("\n\n");
  const kb = new InlineKeyboard();
  list.forEach((i) =>
    kb.text(`📷 ${i.title}${cart[i.id] ? ` · ×${cart[i.id]}` : ""}`, `item:${i.id}`).row()
      .text("➖", `dec:${catId}:${i.id}`).text("➕ Add", `inc:${catId}:${i.id}`).row(),
  );
  kb.text("⬅️ Categories", "menu").text(`🛒 Cart (${fmtStars(cartTotal(cart))})`, "cart");
  return { text, kb };
}

bot.callbackQuery(/^cat:(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery();
  const { text, kb } = categoryView(ctx.from.id, ctx.match[1]);
  await show(ctx, text, kb);
});

bot.callbackQuery(/^(inc|dec):(.+):(.+)$/, async (ctx) => {
  const [, op, catId, itemId] = ctx.match;
  db.addToCart(ctx.from.id, itemId, op === "inc" ? 1 : -1);
  await ctx.answerCallbackQuery(op === "inc" ? `Added ${itemById(itemId).title}` : "Removed");
  const { text, kb } = categoryView(ctx.from.id, catId);
  await show(ctx, text, kb);
});

// ---------- photo cards ----------
function itemCard(userId, item) {
  const qty = db.cart(userId)[item.id] || 0;
  const same = items.filter((i) => i.cat === item.cat);
  const idx = same.indexOf(item);
  const prev = same[(idx - 1 + same.length) % same.length];
  const next = same[(idx + 1) % same.length];
  const caption =
    `<b>${item.title}</b> · ${fmtStars(item.price)}\n<i>${item.desc}</i>\n\n` +
    (qty ? `In cart: <b>${qty}</b>` : `Tap ➕ to add it to your order`);
  const kb = new InlineKeyboard()
    .text("—", `pdec:${item.id}`).text(qty ? `×${qty}` : "·", `item:${item.id}`).text("+", `pinc:${item.id}`).row();
  if (same.length > 1) kb.text("◀️", `item:${prev.id}`).text(`${idx + 1} / ${same.length}`, `item:${item.id}`).text("▶️", `item:${next.id}`).row();
  kb.text("⬅️ Back", `cat:${item.cat}`).text(`🛒 Cart (${fmtStars(cartTotal(db.cart(userId)))})`, "cart");
  return { caption, kb };
}

async function showItem(ctx, item) {
  const { caption, kb } = itemCard(ctx.from.id, item);
  const msg = ctx.callbackQuery?.message;
  if (msg?.photo) {
    try {
      const res = await ctx.editMessageMedia(
        InputMediaBuilder.photo(photo(item.img), { caption, parse_mode: "HTML" }),
        { reply_markup: kb },
      );
      remember(item.img, res);
    } catch (e) {
      if (!String(e.description || "").includes("not modified")) throw e;
    }
    return;
  }
  if (msg) await ctx.deleteMessage().catch(() => {});
  const sent = await ctx.replyWithPhoto(photo(item.img), { caption, parse_mode: "HTML", reply_markup: kb });
  remember(item.img, sent);
}

bot.callbackQuery(/^item:(.+)$/, async (ctx) => {
  const item = itemById(ctx.match[1]);
  await ctx.answerCallbackQuery();
  if (item) await showItem(ctx, item);
});

bot.callbackQuery(/^p(inc|dec):(.+)$/, async (ctx) => {
  const item = itemById(ctx.match[2]);
  if (!item) return ctx.answerCallbackQuery();
  db.addToCart(ctx.from.id, item.id, ctx.match[1] === "inc" ? 1 : -1);
  await ctx.answerCallbackQuery(ctx.match[1] === "inc" ? `Added ${item.title}` : "Removed");
  await showItem(ctx, item);
});

function cartView(userId) {
  const cart = db.cart(userId);
  const lines = cartLines(cart);
  if (!lines.length) {
    return { text: "🛒 Your cart is empty.", kb: new InlineKeyboard().text("📋 Open menu", "menu").row().text("⬅️ Back", "home") };
  }
  const text =
    "<b>Your cart</b>\n\n" +
    lines.map((l) => `${l.item.title} × ${l.qty} = ${fmtStars(l.item.price * l.qty)}`).join("\n") +
    `\n\n<b>Total: ${fmtStars(cartTotal(cart))}</b>`;
  const kb = new InlineKeyboard()
    .text("✅ Checkout", "checkout").row()
    .text("🗑 Clear cart", "clear").text("📋 Add more", "menu").row()
    .text("⬅️ Back", "home");
  return { text, kb };
}

bot.callbackQuery("cart", async (ctx) => {
  await ctx.answerCallbackQuery();
  const { text, kb } = cartView(ctx.from.id);
  await show(ctx, text, kb);
});

bot.callbackQuery("clear", async (ctx) => {
  db.clearCart(ctx.from.id);
  await ctx.answerCallbackQuery("Cart cleared");
  const { text, kb } = cartView(ctx.from.id);
  await show(ctx, text, kb);
});

// ---------- checkout ----------
bot.callbackQuery("checkout", async (ctx) => {
  await ctx.answerCallbackQuery();
  if (!cartLines(db.cart(ctx.from.id)).length) return;
  const kb = new InlineKeyboard()
    .text("As soon as possible", "pickup:asap").row()
    .text("In 15 min", "pickup:15").text("In 30 min", "pickup:30").row()
    .text("⬅️ Back to cart", "cart");
  await show(ctx, "<b>When will you pick it up?</b>", kb);
});

bot.callbackQuery(/^pickup:(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery();
  const pickup = ctx.match[1];
  const total = cartTotal(db.cart(ctx.from.id));
  const kb = new InlineKeyboard()
    .text(`⭐ Pay ${fmtStars(total)} with Telegram Stars`, `pay:stars:${pickup}`).row()
    .text("🧪 Demo checkout (no charge)", `pay:demo:${pickup}`).row()
    .text("⬅️ Back", "checkout");
  await show(
    ctx,
    `<b>Payment</b>\nTotal: <b>${fmtStars(total)}</b>\n\n` +
      `Telegram Stars is real in-app payment. For testing the flow, use the free demo checkout.\n` +
      `<i>For a real business we connect Stripe, LiqPay, Mercado Pago or any local provider.</i>`,
    kb,
  );
});

const pickupLabel = (p) => (p === "asap" ? "as soon as possible" : `in ${p} min`);

async function placeOrder(ctx, userId, pickup, paidWith) {
  const cart = db.cart(userId);
  const lines = cartLines(cart);
  if (!lines.length) return null;
  const order = db.createOrder({
    userId,
    items: lines.map((l) => ({ id: l.item.id, title: l.item.title, qty: l.qty, price: l.item.price })),
    total: cartTotal(cart),
    pickup,
    paidWith,
  });
  db.clearCart(userId);
  for (const adminId of ADMIN_IDS) {
    await bot.api
      .sendMessage(adminId, `🔔 <b>New order #${order.id}</b>\n${orderText(order, true)}`, {
        parse_mode: "HTML",
        reply_markup: adminOrderKb(order),
      })
      .catch(() => {});
  }
  return order;
}

function orderText(o, withCustomer = false) {
  const u = db.users().find((x) => x.id === o.userId);
  return (
    o.items.map((i) => `• ${i.title} × ${i.qty}`).join("\n") +
    `\nTotal: ${fmtStars(o.total)} (${o.paidWith === "stars" ? "paid with Stars" : "demo payment"})` +
    `\nPickup: ${pickupLabel(o.pickup)}\nStatus: ${STATUS[o.status]}` +
    (withCustomer && u ? `\nCustomer: ${u.name}${u.username ? ` (@${u.username})` : ""}` : "")
  );
}

bot.callbackQuery(/^pay:demo:(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery();
  const order = await placeOrder(ctx, ctx.from.id, ctx.match[1], "demo");
  if (!order) return;
  await show(
    ctx,
    `✅ <b>Order #${order.id} placed!</b>\n\n${orderText(order)}\n\nWe'll message you when it's ready. Tip: open the admin panel to change its status and see the notification arrive.`,
    new InlineKeyboard().text("⚙️ Admin panel (demo)", "admin").row().text("🏠 Home", "home"),
  );
});

bot.callbackQuery(/^pay:stars:(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery();
  const cart = db.cart(ctx.from.id);
  const total = cartTotal(cart);
  if (!total) return;
  await ctx.replyWithInvoice(
    `${SHOP} order`,
    cartLines(cart).map((l) => `${l.item.title} ×${l.qty}`).join(", ").slice(0, 255),
    JSON.stringify({ pickup: ctx.match[1] }),
    "XTR",
    [{ label: "Order", amount: total }],
  );
});

bot.on("pre_checkout_query", async (ctx) => {
  const ok = cartTotal(db.cart(ctx.from.id)) === ctx.preCheckoutQuery.total_amount;
  await ctx.answerPreCheckoutQuery(ok, ok ? undefined : { error_message: "Your cart changed, please check out again." });
});

bot.on("message:successful_payment", async (ctx) => {
  const { pickup } = JSON.parse(ctx.message.successful_payment.invoice_payload || "{}");
  const order = await placeOrder(ctx, ctx.from.id, pickup || "asap", "stars");
  if (order) {
    await ctx.reply(`✅ <b>Payment received. Order #${order.id} placed!</b>\n\n${orderText(order)}`, {
      parse_mode: "HTML",
      reply_markup: mainMenu(ctx.from.id),
    });
  }
});

// ---------- my orders ----------
bot.callbackQuery("orders", async (ctx) => {
  await ctx.answerCallbackQuery();
  const orders = db.ordersOf(ctx.from.id).slice(-5).reverse();
  const bookings = db.bookingsOf(ctx.from.id).slice(-3).reverse();
  let text = "<b>My orders</b>\n\n";
  text += orders.length ? orders.map((o) => `<b>#${o.id}</b>\n${orderText(o)}`).join("\n\n") : "No orders yet.";
  if (bookings.length) {
    text += "\n\n<b>My bookings</b>\n" + bookings.map((b) => `📅 ${prettyDay(b.date)} at ${b.time}, ${b.guests} guest(s)`).join("\n");
  }
  await show(ctx, text, new InlineKeyboard().text("⬅️ Back", "home"));
});

// ---------- booking ----------
const SLOTS = ["09:00", "10:30", "12:00", "13:30", "15:00", "16:30", "18:00"];

bot.callbackQuery("book", async (ctx) => {
  await ctx.answerCallbackQuery();
  const kb = new InlineKeyboard();
  const today = new Date();
  for (let i = 0; i < 6; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    kb.text(i === 0 ? "Today" : i === 1 ? "Tomorrow" : prettyDay(day(d)), `bday:${day(d)}`);
    if (i % 2 === 1) kb.row();
  }
  kb.row().text("⬅️ Back", "home");
  await show(ctx, "<b>Book a table</b>\nChoose a day:", kb);
});

bot.callbackQuery(/^bday:(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery();
  const date = ctx.match[1];
  const kb = new InlineKeyboard();
  SLOTS.forEach((t, i) => {
    const taken = db.isSlotTaken(date, t);
    kb.text(taken ? `✖️ ${t}` : t, taken ? "taken" : `btime:${date}:${t}`);
    if (i % 3 === 2) kb.row();
  });
  kb.row().text("⬅️ Other day", "book");
  await show(ctx, `<b>${prettyDay(date)}</b>\nPick a time:`, kb);
});

bot.callbackQuery("taken", (ctx) => ctx.answerCallbackQuery("This slot is fully booked, please pick another one."));

bot.callbackQuery(/^btime:(.+?):(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery();
  const [, date, time] = ctx.match;
  const kb = new InlineKeyboard();
  [1, 2, 3, 4, 5, 6].forEach((n) => kb.text(String(n), `bguests:${date}:${time}:${n}`));
  kb.row().text("⬅️ Back", `bday:${date}`);
  await show(ctx, `<b>${prettyDay(date)} at ${time}</b>\nHow many guests?`, kb);
});

bot.callbackQuery(/^bguests:(.+?):(.+?):(\d)$/, async (ctx) => {
  const [, date, time, guests] = ctx.match;
  if (db.isSlotTaken(date, time)) return ctx.answerCallbackQuery("Sorry, this slot was just taken.");
  await ctx.answerCallbackQuery();
  const b = db.createBooking({ userId: ctx.from.id, date, time, guests: Number(guests) });
  for (const adminId of ADMIN_IDS) {
    await bot.api.sendMessage(adminId, `📅 New booking: ${prettyDay(date)} at ${time}, ${guests} guest(s), ${ctx.from.first_name}`).catch(() => {});
  }
  await show(
    ctx,
    `✅ <b>Table booked!</b>\n\n📅 ${prettyDay(date)} at ${time}\n👥 ${guests} guest(s)\n\nBooking #${b.id}. See you soon!`,
    new InlineKeyboard().text("🏠 Home", "home"),
  );
});

// ---------- admin panel ----------
function adminOrderKb(o) {
  return new InlineKeyboard()
    .text("👨‍🍳 Preparing", `ast:${o.id}:preparing`).text("✅ Ready", `ast:${o.id}:ready`).row()
    .text("📦 Picked up", `ast:${o.id}:done`).text("❌ Cancel", `ast:${o.id}:cancelled`);
}

bot.callbackQuery("admin", async (ctx) => {
  await ctx.answerCallbackQuery();
  const uid = ctx.from.id;
  // Demo visitors only see and manage their own orders; real admins see everything.
  const orders = (isAdmin(uid) ? db.allOrders() : db.ordersOf(uid).reverse()).slice(0, 8);
  const all = db.allOrders();
  const revenue = all.filter((o) => o.status !== "cancelled").reduce((s, o) => s + o.total, 0);
  let text =
    `<b>⚙️ Admin panel</b>${isAdmin(uid) ? "" : " <i>(demo: you see your own orders)</i>"}\n\n` +
    `👥 Customers: ${db.users().length}\n🧾 Orders: ${all.length}\n💰 Revenue: ${fmtStars(revenue)}\n\n`;
  const kb = new InlineKeyboard();
  if (!orders.length) text += "No orders yet. Place one from the menu to try it.";
  orders.forEach((o) => kb.text(`#${o.id} · ${fmtStars(o.total)} · ${STATUS[o.status]}`, `aord:${o.id}`).row());
  if (isAdmin(uid)) kb.text("📣 Broadcast to customers", "broadcast").row();
  kb.text("⬅️ Back", "home");
  await show(ctx, text, kb);
});

const canManage = (uid, o) => o && (isAdmin(uid) || o.userId === uid);

bot.callbackQuery(/^aord:(\d+)$/, async (ctx) => {
  await ctx.answerCallbackQuery();
  const o = db.order(ctx.match[1]);
  if (!canManage(ctx.from.id, o)) return;
  await show(ctx, `<b>Order #${o.id}</b>\n${orderText(o, true)}\n\nChange status, and the customer gets a notification:`, adminOrderKb(o).row().text("⬅️ Orders", "admin"));
});

bot.callbackQuery(/^ast:(\d+):(\w+)$/, async (ctx) => {
  const [, id, status] = ctx.match;
  const o = db.order(id);
  if (!canManage(ctx.from.id, o) || !STATUS[status]) return ctx.answerCallbackQuery();
  db.setOrder(id, { status });
  await ctx.answerCallbackQuery(`Status: ${STATUS[status]}`);
  const msg = {
    preparing: `👨‍🍳 Your order #${o.id} is being prepared.`,
    ready: `✅ Your order #${o.id} is ready! Come pick it up at the counter.`,
    done: `🙏 Thanks for visiting ${SHOP}! Enjoy your order #${o.id}.`,
    cancelled: `❌ Order #${o.id} was cancelled. If you paid with Stars, the refund is on its way.`,
  }[status];
  await bot.api.sendMessage(o.userId, msg).catch(() => {});
  await show(ctx, `<b>Order #${o.id}</b>\n${orderText(o, true)}`, adminOrderKb(o).row().text("⬅️ Orders", "admin"));
});

// Broadcast: only real admins. Next text message from the admin is sent to everyone.
const awaitingBroadcast = new Set();
bot.callbackQuery("broadcast", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  awaitingBroadcast.add(ctx.from.id);
  await ctx.answerCallbackQuery();
  await ctx.reply("Send the message you want to broadcast (or /cancel).");
});
bot.command("cancel", async (ctx) => {
  awaitingBroadcast.delete(ctx.from.id);
  await ctx.reply("Cancelled.", { reply_markup: mainMenu(ctx.from.id) });
});
bot.on("message:text", async (ctx, next) => {
  if (!awaitingBroadcast.has(ctx.from.id)) return next();
  awaitingBroadcast.delete(ctx.from.id);
  let sent = 0;
  for (const u of db.users()) {
    try {
      await bot.api.sendMessage(u.id, ctx.message.text);
      sent++;
    } catch {}
  }
  await ctx.reply(`📣 Sent to ${sent} customer(s).`);
});

// Anything else: nudge back to the menu.
bot.on("message", (ctx) => ctx.reply("Use the buttons below 👇", { reply_markup: mainMenu(ctx.from.id) }));

bot.catch((err) => {
  const e = err.error;
  if (e instanceof GrammyError) console.error("Telegram error:", e.description);
  else if (e instanceof HttpError) console.error("Network error:", e);
  else console.error("Error:", e);
});

await bot.api.setMyCommands([{ command: "start", description: "Open the menu" }]);
// Blue "Order" button next to the message field opens the Mini App.
if (MINIAPP_URL) {
  await bot.api
    .setChatMenuButton({ menu_button: { type: "web_app", text: "Order", web_app: { url: MINIAPP_URL } } })
    .catch((e) => console.error("menu button:", e.description || e));
}
await bot.api.setMyDescription(
  `${SHOP} demo bot: order coffee ahead, pay in Telegram, book a table. Built as a portfolio demo.`,
).catch(() => {});
console.log("Bot is running");
bot.start();
