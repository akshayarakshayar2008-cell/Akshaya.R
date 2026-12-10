# SafeSteps GPS Student Safety Website

SafeSteps is a Node.js/Express starter application for student registration, consent-based foreground GPS sharing, an interactive OpenStreetMap view, linked parent accounts, school-admin student management, and in-app SOS alerts.

## Important safety and deployment notes

- GPS is shared only after the student actively checks the consent box and presses **Start live location**. The student can stop sharing at any time; stopping also removes the latest stored location.
- Browser geolocation requires HTTPS on a deployed site (localhost is allowed for development).
- `watchPosition()` works only while the page/browser/device allows it to run. This web app does **not** promise background tracking after the browser is closed, the phone is locked, permissions are revoked, or the OS suspends the browser. Reliable background tracking requires a properly permissioned native mobile app and a separate security/privacy review.
- SOS creates an alert in the SafeSteps dashboard only. It does not call emergency services, send SMS, or automatically contact a guardian. Do not rely on this prototype as an emergency response system.
- Parent registration is linked by Student ID plus the parent contact number supplied at student registration. This is a basic matching check, not proof of identity. Before real-world use, replace it with school-issued guardian invitations/OTP verification and obtain documented guardian consent.
- The JSON file database is suitable only for a small demonstration. For production with real student data, migrate to managed PostgreSQL, add backups, encryption/key management, audit logs, retention/deletion policies, stronger session controls, monitoring, and independent security testing. Do not store real children's data in a public demo.
- Configure an admin account through environment variables. There are no public admin registrations and no hard-coded demo credentials.

## Requirements

- Node.js 20 or later (LTS recommended)
- npm
- Modern browser (Chrome, Edge, Firefox or Safari)

## Run locally on Windows

1. Extract the project ZIP to a folder, for example `C:\Projects\SafeSteps-GPS-Student-Safety-Website`.
2. Install Node.js 20+ from https://nodejs.org/.
3. Open the extracted folder in Visual Studio Code.
4. Open **Terminal → New Terminal**.
5. Install packages:

   ```bash
   npm install
   ```

6. Set the first admin credentials in PowerShell (use your own strong password):

   ```powershell
   $env:ADMIN_NAME="School Administrator"
   $env:ADMIN_USERNAME="schooladmin"
   $env:ADMIN_PASSWORD="Use-A-Long-Unique-Password-Here"
   npm start
   ```

   On macOS/Linux, use:

   ```bash
   ADMIN_NAME="School Administrator" ADMIN_USERNAME="schooladmin" ADMIN_PASSWORD="Use-A-Long-Unique-Password-Here" npm start
   ```

7. Open http://localhost:3000.
8. Log in as the admin using the username and password set in step 6. Admin is created the first time the server starts with these variables. If the database already exists with users, create/manage admin credentials before deploying; do not delete a live database casually.
9. Register a student. Enter a unique Student ID, class/section, student phone and parent contact, and check the registration consent box.
10. Register the parent/guardian using the same Student ID and the exact parent contact number entered for that student.
11. Log in as the student, check the location-sharing consent box and press **Start live location**. Allow browser location permission.
12. Log in as the linked parent or admin in another browser/private window to see the shared marker. The dashboards refresh about every five seconds.

To stop the server, press `Ctrl+C` in the terminal.

## Local database

The server creates `data.json` in the project directory. It contains password hashes, account records, sessions, latest shared locations and SOS alerts. Keep it private and out of Git. Back it up securely. For production, set `DATA_FILE` to a mounted persistent disk path or migrate to a proper database.

## Deploy to Render (stable public URL)

1. Create a private GitHub repository and upload this project. Do **not** upload `.env`, `data.json`, or real student data.
2. Create a Render account at https://render.com/ and choose **New → Web Service**. Connect the repository.
3. Set **Runtime** to Node, **Build Command** to `npm install`, and **Start Command** to `npm start`.
4. Use a paid service plan that supports a persistent disk if you keep the JSON database. Attach a persistent disk mounted at `/var/data` and set the environment variable `DATA_FILE=/var/data/data.json`.
5. Add environment variables in Render: `ADMIN_NAME`, `ADMIN_USERNAME`, and a strong unique `ADMIN_PASSWORD`. Set `NODE_ENV=production` if desired. Do not put secrets in source files.
6. Deploy. Render assigns a stable service URL such as `https://your-service-name.onrender.com`. Add a custom domain in the Render dashboard if desired and configure its DNS as instructed by Render.
7. Test `/api/health`, student registration, parent linking, GPS consent, map updates, stopping sharing, admin editing and SOS. Confirm the service uses HTTPS.
8. Configure backups and monitoring. A persistent disk protects the JSON file from ordinary redeploys, but it is not a substitute for database backups or a production database.

Render's plans, pricing, disk availability and sleep behavior can change; check current Render documentation before choosing a plan: https://render.com/docs/web-services and https://render.com/docs/disks.

## API overview

- `POST /api/register` — student or parent registration
- `POST /api/login`, `GET /api/me`, `POST /api/logout` — authentication
- `POST /api/location/consent` — student enables sharing after consent
- `POST /api/location` — update current GPS point
- `POST /api/location/stop` — stop sharing and remove latest point
- `GET /api/dashboard` — role-scoped locations and alerts
- `GET /api/admin/students`, `PATCH /api/admin/students/:id`, `DELETE /api/admin/students/:id` — admin student management
- `POST /api/sos` — create in-app SOS alert
- `POST /api/alerts/:id/resolve` — parent/admin resolves alert

## Before real school use

Complete a privacy impact assessment and applicable legal review (including child-data and parental-consent requirements in your jurisdiction). Implement verified guardian identity, school authorization, database encryption and backups, secure cookie/session strategy, CSRF protections if moving to cookies, audit logs, data retention controls, incident response, rate-limit tuning, and independent penetration testing. The current app is an upgradeable starter, not a certified safety product.
