# OWL DEE WAY Backend

REST API and real-time services for the OWL DEE WAY local-commerce marketplace. The backend supports user checkout, admin-managed products and orders, order lifecycle management, and push notifications.

## Features

- Express REST API backed by MongoDB and Mongoose.
- JWT authentication with user and admin roles.
- OTP and password-based login.
- Product and shop browsing, cart checkout, coupons, reviews, and support requests.
- Order management with status validation, activity history, shipping details, and inventory restoration.
- User and admin dashboards, product moderation, hero-image management, and commission settings.
- Socket.IO events, in-app notifications, legacy VAPID Web Push, and Firebase Cloud Messaging for admin devices.
- Cloudinary uploads for product and homepage hero images.

## Technology

- Node.js and Express
- MongoDB and Mongoose
- JWT, bcryptjs, and Joi
- Socket.IO
- Firebase Admin SDK and Firebase Web Messaging
- Web Push, Nodemailer, and Cloudinary

## Requirements

- Node.js compatible with the versions required by the dependencies.
- MongoDB running locally or a reachable MongoDB deployment.
- The frontend origin configured in `CLIENT_ORIGIN`.

## Getting started

From the repository root, create the backend environment file only if it does not already exist, then install and start the backend:

```powershell
if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
npm install --prefix backend
npm --prefix backend run dev
```

Edit the environment values before starting the API. Start MongoDB first; the default URI is `mongodb://127.0.0.1:27017/owl_dee_way`.

Alternatively, run commands from the backend directory:

```powershell
npm install
npm run dev
```

The API listens on Render's `PORT` value or port `5000` by default. The root route returns a short service status; the health endpoint is:

```text
GET http://localhost:5000/api/health
```

For production, set `NODE_ENV=production`, use a strong unique `JWT_SECRET`, set the real frontend origin, and use managed MongoDB credentials and HTTPS.

## Environment configuration

Use `backend/.env.example` as the variable reference. Never commit `.env` files or service-account credentials.

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port; defaults to `5000`. |
| `NODE_ENV` | Runtime environment (`development` or `production`). |
| `MONGO_URI` | MongoDB connection string. |
| `JWT_SECRET` | Secret used to sign and verify login tokens; replace the development value in production. |
| `JWT_EXPIRES_IN` | JWT lifetime; defaults to `7d`. |
| `CLIENT_ORIGIN` | Allowed frontend origin for CORS and Socket.IO; defaults to `http://localhost:5173`. |
| `OTP_STATIC` | Development OTP value. Use a proper OTP provider in production. |
| `ADMIN_EMAIL` | Email address used for admin order alerts. |
| `SUPPORT_EMAIL` | Optional destination mailbox for customer support requests; defaults to `ADMIN_EMAIL`, then `hello@owldeeway.com`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | SMTP configuration for outgoing email. These must be configured for customer support requests to be emailed. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Cloudinary credentials for admin image uploads. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Optional legacy Web Push configuration. Keep the private key on the server. |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Firebase Admin service-account configuration for FCM. The private key may use escaped `\n` line breaks. |
| `GOOGLE_APPLICATION_CREDENTIALS` | Alternative Firebase Admin authentication using Application Default Credentials and a secure service-account file path. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Reserved payment-provider configuration. Checkout currently accepts COD only; do not enable online payments without server-side verification. |

Firebase Web app settings and the Web Push VAPID **public** key belong in the frontend environment, not this backend `.env`. Never expose `FIREBASE_PRIVATE_KEY` or a service-account JSON file to the frontend.

## Project structure

```text
backend/
├── app.js                 # Express app, middleware, and API route mounting
├── server.js              # MongoDB, HTTP, Socket.IO, and FCM worker startup
├── config/                # Environment and database configuration
├── controllers/           # Request handlers
├── middleware/            # Authentication, role checks, validation, and uploads
├── models/                # Mongoose schemas
├── routes/                # REST route definitions
├── seed/                  # Development/demo data
├── services/              # Order lifecycle, notifications, email, uploads
├── utils/                 # Shared helpers and response utilities
└── validators/            # Joi request schemas
```

## API conventions

API routes use the `/api` prefix. Successful responses use this envelope:

```json
{
  "success": true,
  "message": "Success",
  "data": {}
}
```

Errors return `success: false` with a message and, where available, validation details. Authenticated requests use:

```http
Authorization: Bearer <JWT>
```

Admin and seller routes apply role authorization. Request validation uses Joi where configured. The health endpoint is `GET /api/health`.

### Authentication — `/api/auth`

| Method | Route | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/otp` | Public | Request a login OTP. |
| `POST` | `/otp/verify` | Public | Verify an OTP and create a session. |
| `POST` | `/login` | Public | Password login. |
| `GET` | `/me` | Authenticated | Get the current profile. |
| `PATCH` | `/me` | Authenticated | Update the current profile. |
| `POST` | `/addresses` | Authenticated | Add a delivery address. |
| `POST` | `/referral/apply` | Authenticated | Apply a referral code. |

### Products and shops — `/api/products`

`GET /`, `GET /home`, `GET /recent`, `GET /shops`, `GET /shops/:id`, and `GET /:id` serve product discovery, the homepage feed, recently viewed items, and shop details. Product listing filters are handled by the product controller.

### Customer orders — `/api/orders`

| Method | Route | Purpose |
| --- | --- | --- |
| `POST` | `/` | Create an authenticated customer order. Checkout currently supports cash on delivery. |
| `GET` | `/mine` | List the signed-in customer's orders. |
| `POST` | `/:id/reorder` | Prepare an order for reorder. |
| `GET` | `/:id/timeline` | Read the authorized order activity timeline. |
| `POST` | `/:id/return` | Request a return for an eligible delivered order. |
| `GET` | `/:id` | Read an order if the caller is its user or an admin. |
| `PATCH` | `/:id/status` | Cancel an owned order, or let an admin apply a status change. |

Creating an order reserves stock and records an initial `OrderActivity`. Valid OMS transitions are enforced by the backend; history is append-only. Stock is restored for applicable cancellation, rejection, and return transitions.

Only user and admin accounts can sign in. Existing seller and delivery accounts are converted to user accounts the next time they authenticate. Admins manage order progress, including shipped, out-for-delivery, failed, and delivered statuses. Tracking is status/timeline based; live GPS tracking is not provided.

### Admin — `/api/admin`

All routes in this group require an authenticated admin.

**Orders and OMS**

```text
GET   /orders/stats
GET   /orders
GET   /orders/export
GET   /orders/:id
POST  /orders/:id/accept
POST  /orders/:id/reject
PATCH /orders/:id/status
PATCH /orders/:id/shipping
PATCH /orders/:id/return
PATCH /orders/:id/refund
```

The list and export endpoints support status/payment filters, date ranges, search, sorting, and pagination.

**Administration**

```text
GET/POST/PUT /hero[/*]
GET/POST/PUT/PATCH/DELETE /products[/*]
PATCH        /reviews/:id
POST         /commission
GET          /users
GET          /dashboard
```

Product and hero image uploads use the Cloudinary configuration.

**FCM and legacy Web Push**

```text
GET    /fcm/status
POST   /fcm/devices
DELETE /fcm/devices
GET    /push/public-key
POST   /push/subscriptions
DELETE /push/subscriptions
```

FCM device endpoints are admin-only. Device identifiers are not returned by the status endpoint. The `AdminDevice` model supports multiple devices and unique FIDs; its `fcmToken` field stores the Firebase Installation ID used by the current Web SDK registration flow.

### Reviews and other API routes

- `/api/reviews` — public review listing; users can submit or update a verified, delivered-order review per product with a 1–5 star rating, text, and up to five optional photos. Photos use the existing Cloudinary configuration. Authenticated users can load their reviews for an order; admins can reply.
- `/api/notifications` — authenticated user's notifications and read state.
- `/api/requests` — user custom requests.
- `/api/support` — authenticated support ticket creation and listing.
- `/api/wishlist`, `/api/coupons`, `/api/referral` — authenticated customer features.

See `routes/miscRoutes.js` for the full miscellaneous route list.

## Order lifecycle

Orders begin in `NEW_ORDER`; an admin must accept them before processing. The OMS service validates each transition and records an `OrderActivity` entry:

```text
NEW_ORDER → PENDING → CONFIRMED → PROCESSING → PACKED → SHIPPED
→ OUT_FOR_DELIVERY → DELIVERED
```

Additional statuses include `REJECTED`, `CANCELLED`, `DELIVERY_FAILED`, `RETURN_REQUESTED`, `RETURN_APPROVED`, `RETURNED`, `REFUND_INITIATED`, and `REFUNDED`. COD payment is marked paid when delivery completes. Online payment should remain disabled until a provider's payment is verified by the backend.

## Notifications

- Socket.IO and stored in-app notifications serve real-time dashboard updates.
- FCM sends admin order, cancellation, return, and refund events to registered admin devices.
- FCM delivery jobs are stored in MongoDB, deduplicated, retried with backoff, and cleaned up when an FID is invalid. Push failures do not fail a successfully created order.
- The existing VAPID Web Push integration remains as a fallback for subscriptions not registered with FCM.
- Email alerts use the optional SMTP configuration.

### Firebase Cloud Messaging setup and Android testing

1. In Firebase Console, enable Firebase Cloud Messaging and create a Web app. In the project's Cloud Messaging settings, generate or copy its Web Push certificate public key.
2. Set the Firebase Web app values and `VITE_FIREBASE_VAPID_KEY` in `frontend/.env`. Use the same Firebase project for the frontend configuration and backend service account.
3. Configure `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` in `backend/.env`, or configure Application Default Credentials using `GOOGLE_APPLICATION_CREDENTIALS`. Keep service-account credentials on the server only.
4. Restart the frontend and backend after editing environment files. Use `localhost` for local browser testing; production Android Chrome requires the deployed HTTPS origin.
5. On the Android phone, open that HTTPS site in Chrome, sign in as an admin, and visit **Admin → Notifications**. Grant notification permission and verify the page reports Firebase configuration ready, permission allowed, and this device registered.
6. Place a new customer order. Check that the notification arrives in foreground, background, and after closing Chrome normally. Tap it to open the corresponding admin order. Android battery restrictions or force-stopping Chrome can delay delivery.

If delivery fails, inspect the backend console for `FCM notification delivery failed` and its Firebase error code. Do not share private keys or service-account files when seeking help.

## Development scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Run the API with Node's watch mode. |
| `npm start` | Start the API without watch mode. |
| `npm run seed` | Insert development/demo data. |

From the repository root, prefix these commands with `npm --prefix backend`.

No backend test script is currently defined in `package.json`.

## Production checklist

- Use strong, unique secrets and set `NODE_ENV=production`.
- Restrict `CLIENT_ORIGIN` to the deployed frontend origin and require HTTPS.
- Use a secured MongoDB deployment and backups.
- Store Firebase service-account credentials in a secret manager or platform credentials store.
- Keep VAPID private keys, Firebase private keys, SMTP passwords, and payment secrets out of source control and frontend builds.
- Configure Cloudinary and SMTP only when those features are enabled.
- Keep online checkout disabled until server-side payment verification is implemented.
