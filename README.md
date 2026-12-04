# OWL DEE WAY Backend

REST API and real-time services for the OWL DEE WAY local-commerce marketplace. The backend supports user checkout, admin-managed products and orders, order lifecycle management, and push notifications.

## Features

- Express REST API backed by MongoDB and Mongoose.
- JWT authentication with user and admin roles.
- Customer Google sign-in and passwordless email OTP authentication; separate admin email/password authentication with email reset.
- Product and shop browsing, cart checkout, coupons, reviews, and support requests.
- Order management with status validation, activity history, shipping details, and inventory restoration.
- User and admin dashboards, product moderation, hero-image management, and commission settings.
- Socket.IO events, in-app notifications, legacy VAPID Web Push, and Firebase Cloud Messaging for admin devices.
- Cloudinary uploads for product and homepage hero images.

## Technology

- Node.js and Express
- MongoDB and Mongoose
- JWT, Nodemailer, and Joi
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
| `SESSION_EXPIRES_IN`, `REMEMBERED_SESSION_EXPIRES_IN` | Session token lifetimes. |
| `ADMIN_PASSWORD_RESET_TTL_MINUTES` | Admin reset-link lifetime in minutes (5-60, defaults to 15). |
| `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD` | Temporary values used only by the trusted `admin:configure` command. Remove them after setup. |
| `CLIENT_ORIGINS` | Comma-separated exact frontend origins allowed by CORS and auth requests. |
| `GOOGLE_CLIENT_ID` | Google OAuth client ID used to validate sign-in credentials. |
| `ADMIN_EMAIL` | Email address used for admin order alerts. |
| `SUPPORT_EMAIL` | Optional destination mailbox for customer support requests; defaults to `ADMIN_EMAIL`, then `hello@owldeeway.com`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | SMTP configuration for email OTP delivery, admin password reset, and outgoing support mail. Required for email sign-in and reset delivery. |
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
├── scripts/               # Trusted admin bootstrap and one-time migrations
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

Errors return `success: false` with a message and, where available, validation details. Authenticated requests use a secure, HTTP-only session cookie:

```http
Cookie: odw_session=<JWT>
```

Admin and seller routes apply role authorization. Request validation uses Joi where configured. The health endpoint is `GET /api/health`.

### Authentication — `/api/auth`

| Method | Route | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/send-otp` | Public | Send a six-digit email sign-in code; response does not reveal whether the email has an account. |
| `POST` | `/verify-otp` | Public | Verify the code; existing users receive a session, new users continue to mobile entry. |
| `POST` | `/register-customer` | Registration proof cookie | Create and sign in a new email customer after mobile entry. |
| `POST` | `/google` | Public | Validate Google identity, then sign in or create a customer account. |
| `POST` | `/admin/login` | Public, rate-limited | Authenticate an existing database admin with email and password. |
| `POST` | `/admin/forgot-password` | Public, rate-limited | Send a time-limited admin reset link without revealing account existence. |
| `POST` | `/admin/reset-password` | Reset token, rate-limited | Set a strong admin password and revoke existing sessions. |
| `POST` | `/logout` | Session cookie | Revoke the current session. |
| `GET` | `/me` | Authenticated | Get the current profile. |
| `PATCH` | `/me` | Authenticated | Update the current profile. |
| `POST` | `/addresses` | Authenticated | Add a delivery address. |
| `POST` | `/referral/apply` | Authenticated | Apply a referral code. |

Email codes are HMAC-hashed before storage, expire after five minutes, and are protected by resend cooldowns, attempt limits, and rate limits. Email is checked against customer records only after a code is verified. Existing customers sign in without being asked for their mobile number. Google sign-in does not require a mobile number.

Admin accounts cannot be created or promoted through customer registration or Google sign-in. Configure the initial admin credential through the trusted backend process (locally or in the Render shell):

```powershell
# Set ADMIN_BOOTSTRAP_EMAIL and ADMIN_BOOTSTRAP_PASSWORD in the backend environment temporarily.
npm run admin:configure
# Remove ADMIN_BOOTSTRAP_PASSWORD from the environment after it completes.
```

The command refuses to promote a customer account, stores only a bcrypt password hash, and revokes existing sessions. Admins sign in at `/admin/login`; password-reset email delivery requires SMTP. Customer OTP and Google sign-in remain unchanged.

After deploying the notification schema update, run `npm run migrate:notification-indexes` once against the intended MongoDB database to backfill existing notification recipients/roles and create the new notification indexes. Review the target `MONGO_URI` and take a backup before running it.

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
GET          /support
PATCH        /support/:id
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

FCM device endpoints are admin-only. Device identifiers are not returned by the status endpoint. The `AdminDevice` model supports multiple devices and unique FIDs; its `fcmToken` field stores the Firebase Installation ID used by the current Web SDK registration flow. Push-device settings are at `/admin/push-settings`; `/admin/notifications` is the in-app notification history.

### Reviews and other API routes

- `/api/reviews` — public review listing; users can submit or update a verified, delivered-order review per product with a 1–5 star rating, text, and up to five optional photos. Photos use the existing Cloudinary configuration. Authenticated users can load their reviews for an order; admins can reply.
- `/api/notifications` — authenticated user's notification history.
- `/api/notifications/unread-count` — authenticated user's unread count.
- `/api/notifications/:id/read`, `/api/notifications/read-all`, and `DELETE /api/notifications/:id` — owner-scoped notification management.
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

- Notifications are stored in MongoDB before being emitted to the authenticated recipient's socket room. The existing cookie-authenticated socket assigns admins to the `admins` room and each account to its private `user:<id>` room; clients refresh stored history after reconnecting.
- Admin notifications cover new customer registration, orders, cancellations, support requests, low stock, and existing return/refund events. Customers receive order confirmation and order lifecycle status notifications. Checkout currently supports COD only, so successful online-payment notifications are not applicable.
- Admin and customer notification bells show unread counts, recent history, read/delete actions, and relevant internal navigation. Admins also have a full notification history and support-request views.
- FCM sends admin order, cancellation, return, and refund events to registered admin devices.
- FCM delivery jobs are stored in MongoDB, deduplicated, retried with backoff, and cleaned up when an FID is invalid. Push failures do not fail a successfully created order.
- The existing VAPID Web Push integration remains as a fallback for subscriptions not registered with FCM.
- Email alerts use the optional SMTP configuration.

### Firebase Cloud Messaging setup and Android testing

1. In Firebase Console, enable Firebase Cloud Messaging and create a Web app. In the project's Cloud Messaging settings, generate or copy its Web Push certificate public key.
2. Set the Firebase Web app values and `VITE_FIREBASE_VAPID_KEY` in `frontend/.env`. Use the same Firebase project for the frontend configuration and backend service account.
3. Configure `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` in `backend/.env`, or configure Application Default Credentials using `GOOGLE_APPLICATION_CREDENTIALS`. Keep service-account credentials on the server only.
4. Restart the frontend and backend after editing environment files. Use `localhost` for local browser testing; production Android Chrome requires the deployed HTTPS origin.
5. On the Android phone, open that HTTPS site in Chrome, sign in as an admin, and visit **Admin → Push settings**. Grant notification permission and verify the page reports Firebase configuration ready, permission allowed, and this device registered.
6. Place a new customer order. Check that the notification arrives in foreground, background, and after closing Chrome normally. Tap it to open the corresponding admin order. Android battery restrictions or force-stopping Chrome can delay delivery.

If delivery fails, inspect the backend console for `FCM notification delivery failed` and its Firebase error code. Do not share private keys or service-account files when seeking help.

### Vercel and Render deployment

- Deploy the frontend to Vercel with `VITE_API_URL=https://<render-service>/api` and `VITE_SOCKET_URL=https://<render-service>`.
- Run `backend/server.js` as a persistent Render Web Service so its HTTP server and Socket.IO instance remain available; do not deploy Socket.IO as a Vercel serverless function.
- On Render, set `NODE_ENV=production`, `MONGO_URI`, `JWT_SECRET`, `CLIENT_ORIGINS` (the exact Vercel origin), `FRONTEND_URL`, SMTP settings, `AUTH_COOKIE_SAME_SITE=none`, and `AUTH_COOKIE_SECURE=true`.
- Configure the first admin through the protected `admin:configure` command, then remove the temporary bootstrap password. Run the notification index migration once after backing up the target MongoDB database.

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
- Restrict `CLIENT_ORIGINS` to exact deployed frontend origins and require HTTPS.
- Configure matching Google OAuth client IDs in `GOOGLE_CLIENT_ID` and `VITE_GOOGLE_CLIENT_ID`.
- Configure SMTP delivery and secure cross-site cookies (`AUTH_COOKIE_SAME_SITE=none`, `AUTH_COOKIE_SECURE=true`) for separate Vercel and Render origins.
- Use a secured MongoDB deployment and backups.
- Store Firebase service-account credentials in a secret manager or platform credentials store.
- Keep VAPID private keys, Firebase private keys, SMTP passwords, and payment secrets out of source control and frontend builds.
- Configure Cloudinary and SMTP only when those features are enabled.
- Keep online checkout disabled until server-side payment verification is implemented.
