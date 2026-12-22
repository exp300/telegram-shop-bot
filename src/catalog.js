// Menu shown in the bot. Prices are in Telegram Stars (XTR) so payments work
// without a payment provider; a real client would use Stripe/LiqPay/Mercado Pago.
// Each item has a photo in img/ (CC-licensed, see img/credits.json).
export const categories = [
  { id: "coffee", title: "☕ Coffee" },
  { id: "cold", title: "🧊 Cold drinks" },
  { id: "tea", title: "🍵 Tea & more" },
  { id: "bakery", title: "🥐 Bakery" },
  { id: "brunch", title: "🥑 Brunch" },
  { id: "sweet", title: "🍰 Sweets" },
];

export const items = [
  { id: "esp", cat: "coffee", title: "Espresso", desc: "Double shot, Bali Kintamani beans", price: 15, img: "espresso" },
  { id: "cap", cat: "coffee", title: "Cappuccino", desc: "Velvety foam, cocoa on top. Oat, almond or regular milk", price: 25, img: "cappuccino" },
  { id: "flt", cat: "coffee", title: "Flat White", desc: "Silky microfoam, double ristretto", price: 25, img: "flatwhite" },
  { id: "moc", cat: "coffee", title: "Caffè Mocha", desc: "Espresso, dark chocolate, steamed milk", price: 28, img: "mocha" },
  { id: "ice", cat: "cold", title: "Cream Cold Brew", desc: "18h steeped, vanilla sweet cream, lots of ice", price: 30, img: "coldbrew" },
  { id: "mat", cat: "tea", title: "Matcha Latte", desc: "Ceremonial grade matcha, hot or iced", price: 30, img: "matcha" },
  { id: "chai", cat: "tea", title: "Masala Chai", desc: "House spice blend brewed with milk", price: 22, img: "chai" },
  { id: "hc", cat: "tea", title: "Hot Chocolate", desc: "Belgian chocolate and marshmallows", price: 26, img: "hotchoc" },
  { id: "cro", cat: "bakery", title: "Butter Croissant", desc: "Baked every morning at 6am", price: 20, img: "croissant" },
  { id: "ban", cat: "bakery", title: "Banana Bread", desc: "Gluten free, palm sugar, walnuts", price: 18, img: "bananabread" },
  { id: "ck", cat: "bakery", title: "Choc Chip Cookie", desc: "Crispy edges, gooey middle", price: 14, img: "cookie" },
  { id: "avo", cat: "brunch", title: "Avocado Toast", desc: "Sourdough, chili flakes, sesame, lime", price: 45, img: "avotoast" },
  { id: "sb", cat: "brunch", title: "Smoothie Bowl", desc: "Cacao, banana, spinach, granola", price: 42, img: "smoothiebowl" },
  { id: "chs", cat: "sweet", title: "NY Cheesecake", desc: "Classic baked, berry compote", price: 30, img: "cheesecake" },
];

export const itemById = (id) => items.find((i) => i.id === id);

export function cartLines(cart) {
  return Object.entries(cart)
    .map(([id, qty]) => ({ item: itemById(id), qty }))
    .filter((l) => l.item);
}

export const cartTotal = (cart) => cartLines(cart).reduce((s, l) => s + l.item.price * l.qty, 0);
