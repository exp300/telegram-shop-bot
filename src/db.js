// Tiny JSON-file storage. Good enough for a demo; swap for Postgres in production.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const FILE = process.env.DB_FILE || "data/db.json";

const empty = { users: {}, carts: {}, orders: [], bookings: [], seq: 1000 };

function load() {
  if (!existsSync(FILE)) return structuredClone(empty);
  try {
    return { ...structuredClone(empty), ...JSON.parse(readFileSync(FILE, "utf8")) };
  } catch {
    return structuredClone(empty);
  }
}

const state = load();

function save() {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(state, null, 2));
}

export const db = {
  upsertUser(from) {
    state.users[from.id] = {
      id: from.id,
      name: [from.first_name, from.last_name].filter(Boolean).join(" "),
      username: from.username || null,
      seenAt: Date.now(),
    };
    save();
  },
  users: () => Object.values(state.users),

  cart(userId) {
    return state.carts[userId] || {};
  },
  addToCart(userId, itemId, delta = 1) {
    const cart = (state.carts[userId] ||= {});
    cart[itemId] = Math.max(0, (cart[itemId] || 0) + delta);
    if (!cart[itemId]) delete cart[itemId];
    save();
    return cart;
  },
  clearCart(userId) {
    delete state.carts[userId];
    save();
  },

  createOrder(order) {
    const o = { id: ++state.seq, status: "new", createdAt: Date.now(), ...order };
    state.orders.push(o);
    save();
    return o;
  },
  order: (id) => state.orders.find((o) => o.id === Number(id)),
  ordersOf: (userId) => state.orders.filter((o) => o.userId === userId),
  allOrders: () => [...state.orders].reverse(),
  setOrder(id, patch) {
    const o = db.order(id);
    if (o) Object.assign(o, patch);
    save();
    return o;
  },

  createBooking(b) {
    const x = { id: ++state.seq, status: "confirmed", createdAt: Date.now(), ...b };
    state.bookings.push(x);
    save();
    return x;
  },
  bookingsOf: (userId) => state.bookings.filter((b) => b.userId === userId),
  isSlotTaken: (date, time) =>
    state.bookings.filter((b) => b.date === date && b.time === time && b.status !== "cancelled").length >= 3,
};
