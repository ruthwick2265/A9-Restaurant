# A9 Restaurant

Ordering site for A9 Restaurant, Ayodhya X Roads, Hyderabad.

- The home screen opens with six signature dishes as **animated 3D models** on a turntable
  (three.js, loaded from a CDN). They are modelled in code, not photographs.
- The full **menu** (78 dishes, taken off the restaurant's own boards) with search,
  section filters and a vegetarian-only toggle.
- A **cart** with quantity steppers, kept in the browser between visits.
- **Checkout** asks for a name and a phone number.
- When the order is placed, the server **writes one text file per order** into `orders\`.

## Run it

Node 18 or newer. Nothing to install.

```
cd C:\automation\a9-restaurant
node server.js
```

Or double-click `start.cmd`. Then open <http://localhost:5173>.

To use another port: `set PORT=8080 && node server.js`

## What gets written

Every placed order becomes one file in `C:\automation\a9-restaurant\orders\`, named
`A9-<date>-<serial>_<Customer-Name>.txt`, for example `A9-20261226-0001_Ravi-Kumar.txt`:

```
====================================================
            A9 RESTAURANT  -  ORDER SLIP
             Ayodhya X Roads, Hyderabad
====================================================

Order ID   : A9-20261226-0001
Placed at  : Fri, 26 Dec 2026, 02:41 pm IST

CUSTOMER
  Name     : Ravi Kumar
  Phone    : 98480 12345

ORDER
  2 x  Chicken 65 ........................... Rs 300
  1 x  Butter Naan ............................ Rs 30
----------------------------------------------------
  Items      : 3
  TOTAL      : Rs 330
====================================================
```

Serial numbers restart at 0001 each day. Lines are CRLF, so Notepad shows them correctly.

## Endpoints

| Method | Path | What it does |
|---|---|---|
| `GET` | `/` | the site |
| `POST` | `/api/order` | `{name, phone, items:[{name, price, qty}]}` - validates, writes the file, returns the slip |
| `GET` | `/api/orders` | the 25 most recent slips on disk, for checking |

The server recalculates the total itself from the lines it is sent, so the browser cannot
set its own price.

## Changing the menu

The menu lives in one array near the top of the page script in `public/index.html`,
marked `var RAW = [`. Each row is `["section", vegFlag, "Dish name", price]` -
`vegFlag` is `1` for vegetarian, `0` for non-veg. Sections are listed in `var CATS`
just above it.

The six 3D dishes are in `var FEATURED`; each `name` must match a dish name in `RAW`
exactly, so that "Add to cart" picks up the right price.

## Still to fill in

The footer has placeholders for the **phone number, full street address and opening
hours** - they were not in the photographs, so nothing was invented. Search
`add your number here` in `public/index.html`.
