# Bali Brew: Telegram ordering bot (demo)

Order-ahead bot for a coffee shop. Customers browse the menu, fill a cart, pay inside Telegram and book a table. The owner manages orders from the same chat.

**Try it:** [@Exp300test_bot](https://t.me/Exp300test_bot)

![Screenshot](docs/screenshot.jpg)

## Features
- Menu with 6 categories and 14 items, quantity +/- buttons, live cart total
- Photo card for every item: swipe through a category with ◀️ ▶️ and add to cart from the photo
- Optional Mini App button (set `MINIAPP_URL`) that opens the full web storefront
- Checkout with pickup time and **Telegram Stars** payments (plus a free demo checkout for testing)
- Table booking: day, time slot (with capacity limits), number of guests
- Order history for customers
- Admin panel: stats (customers, orders, revenue), order status updates that notify the customer instantly, broadcast to all customers
- New-order and new-booking alerts to the owner

## Photos
CC-licensed photos from Wikimedia Commons, authors and licenses in `img/credits.json`.

## Stack
Node.js, grammY, JSON storage (swap for PostgreSQL in production). Payments can be switched to Stripe, LiqPay, Mercado Pago or any other provider.

## Run
```bash
cp .env.example .env   # set BOT_TOKEN and ADMIN_IDS
npm install
npm start
```

The web storefront for the same café: [telegram-mini-app-cafe](https://github.com/exp300/telegram-mini-app-cafe)
