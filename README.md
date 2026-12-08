# Preston Automotive Group — Onboarding, AI Role-Play Coaching & Workforce Platform

A full-stack **GitHub-Hosted Responsive Web Application** + **Material Design 3 Flutter Application (Android APK, Chromebook & Web)** + **Zero-Dependency Node.js (`>=22.5`) SQLite Backend** built for **Preston Automotive Group (PAG)**.

- **Live GitHub-Hosted Web App:** [**https://sending2obi-888.github.io/preston-onboarding/**](https://sending2obi-888.github.io/preston-onboarding/)
  - Automatically deployed on every push to `main` via [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml).
  - Runs in **Dual-Mode Architecture**: operates 100% client-side on GitHub Pages with Web Crypto SHA-256 password hashing, First-Time Admin Setup (zero secrets stored in Git), cross-device URL claim tokens (`&claim=`), full grounded NLP Knowledge Base Q&A, AI Role-Play simulations, Manager Automation, Predictive Workforce Analytics (with CSV Import/Export), and Workspace JSON Backup/Restore—while seamlessly connecting to a live Node.js SQLite server whenever hosted alongside `backend/server.mjs` or configured with a remote API URL.

---

## Core Capabilities

### 1. Natural-Language Knowledge Base Q&A (`Ask Preston`)
- Parses employee questions in plain English to surface accurate, cited answers grounded in Preston Automotive Group SOPs and Knowledge Base sources:
  - **CDK Modern Retail CRM (`launch.cdkunify.com` & Mobile `"Unify"` + CRM Video `6560–6562`)**
  - **SOP: VinSolutions — Mobile App vs. Desktop Operations** (desktop-only lead transfers, binocular State/County check before Four Squares, clearing Respond-to-Text tasks)
  - **Preston 12 Steps to the Sale** (Meet & Greet -> Step 3 Non-Negotiable Push to AutoFi + Trade Keys to Manager -> Needs Assessment -> 1–10 Trial Close -> Celebration Bay Delivery)
  - **Required Call Disclosures, TCPA SMS/Video Opt-In & Delaware Personal Data Privacy Act (DPDPA)**
  - **SOP: No Internet at the Dealership** (mobile CRM continuity & USB/Wi-Fi tethering)
  - **First Quality Response (`FQR < 15 Minutes`) & 180-Day Cadence**
  - **2027 Lincoln Nautilus Product Guide**, **PAG 1500 Initiative**, **Employee Handbook**, and **Code of Conduct**
- Automatically logs every user's search queries so Administrators can inspect what team members are searching for.
- Optional one-key upgrade to live **Google Gemini (`gemini-2.5-flash`)** RAG synthesis in Admin Settings or via `GEMINI_API_KEY`.

### 2. Application Onboarding, Phone 2FA & Readiness Automation
- **Login Screen with `"I am a New Employee"` & `"Admin Invite"` Modes**:
  - New employees select **I am a New Employee**, enter their Admin-registered **Email Address** and **Employee Number**, create a new password, and verify their **Mobile Phone via SMS 2FA**.
- **6-Question Onboarding Setup Wizard**:
  1. What location are you at?
  2. What was your start date?
  3. Have you sold cars before?
  4. If so, then where? *(explicitly tracks whether they previously sold at Preston Automotive Group)*
  5. What is your role?
  6. Who is your supervisor?
- **Account Section**: Displays the employee's **Dealer Location**, **Employee Number**, **Assigned Mentor / Peer Buddy**, **System Access Readiness** (`CRM`, `DMS`, `Dialer`, `Call Recording`), and **Visible Career Path**.
- **Automated Provisioning & Human Connection**:
  - Queues system logins (`CDK Unify`, `VinSolutions`, `Dealertrack / AutoFi`, `Dialer`, `Call Recording`).
  - Emails a personalized **Day 1 Welcome Packet** (schedule, dress code, what to bring, who to ask for).
  - Assigns a **Peer Buddy / Culture Mentor** and prompts the direct manager to send a personal welcome email.
- **Dedicated Favorites Page**: Bookmark any Q&A answer, SOP, Handbook policy, or Sales Consultant module for instant retrieval.

### 3. App Contents & AI Role-Play Simulations
- **Culture & Compliance Hub**: Company announcements, searchable Employee Handbook, Code of Conduct, and **Confidential / Anonymous Concern Reporting** (`PAG-ETH-xxxxx` non-retaliation tickets).
- **Sales Consultants Hub**: Interactive certification modules covering **CRM Training**, **Product Walk-Arounds**, **Deal-Process Shadowing**, **F&I Referrals**, **CSI Expectations**, and **Required Call Disclosures**.
- **AI Role-Play Coach**: Multi-turn prospect simulations where hires practice recorded-line call disclosures, 1–10 Trial Closes, KBB trade-in friction, and internet FQR calls—generating **Opener, Disclosure, and Objection scores** plus **pinpointed coaching notes** for managers and admins.

### 4. Back-End Admin Portal
- **Environment-Bootstrapped Super Admin**: Configured via `.env` (`INITIAL_ADMIN_NAME`, `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_EMPLOYEE_NUMBER`, `INITIAL_ADMIN_PHONE`, `INITIAL_ADMIN_PASSWORD`)—or auto-generates a one-time random password on initial boot when `INITIAL_ADMIN_PASSWORD` is left blank.
- **Pre-Register New Employees & Delete Employees**: Enter Name, Email, Employee Number, Assigned Mentor (dropdown of existing employees in the system), Rooftop, Role, and Supervisor—automatically emailing the new employee a direct Web App activation link and their Employee Number.
- **Invite Other Admins by Email**: Dispatches an Admin Invite Email with a unique activation code/link so invited leaders create their own Admin credentials.
- **Employee Search & Coaching Inspector**: View every user's **Name**, **Email**, **Assigned Mentor**, **Employee Number**, complete **Knowledge Base Search History**, and **AI Role-Play Coaching Session Feedback**.

### 5. Manager Workflow Automation & Post-Day 90 Retention
- **Knowledge Base Approval Queue**: Surfaces non-admin Ask KB contributions right at the top of the **Manager** page (above Weekly Coaching Digests) for one-click Admin approval & immediate publication.
- **Automated Check-In Prompts**: Schedules and tracks mandatory **Week 1 1-on-1s** and milestone reviews at **Days 30, 60, 90, 180, and 365** strictly for active employees in the User Directory.
- **Weekly Coaching Digests**: Surfaces overdue modules, missed call disclosures, weak openers, and attendance drift without hunting across spreadsheets.
- **Structured Stay Interviews (Days 60–90)**: Guided questions uncovering scheduling friction, pay plan questions, or role confusion while fixable.
- **Visible Career Paths & Ongoing Milestones**: Documented progression tiers, OEM/ASE certification tracking, and **6-Month & 1-Year Anniversary** team recognition broadcasts.

### 6. Predictive Workforce Analytics
- Unifies HR, timekeeping, training, and DMS/Dealertrack telemetry (with **CSV Import & Export**):
  - **Checkpoint Completion**: Escalates missing 30- or 60-day check-ins directly to the store's **General Manager**.
  - **Ramp Velocity**: Compares time-to-first-sale and time-to-first-billed-hour against store & role cohort averages.
  - **Absence & Training Drift**: Spots clusters of last-minute call-offs and shift swaps paired with sudden drops in training velocity.
  - **Manager-Level Rollups**: Tracks retention and pre-Day-90 exits by **direct manager** rather than just by rooftop.

---

## Quick Start & Secrets Configuration (`.env`)

### 1. Configure Local `.env` (Never Committed to Git)

Copy `.env.example` to `.env` at the repository root and populate your private values:

```bash
cp .env.example .env
chmod 600 .env
```

Key environment variables (loaded automatically by `backend/env.mjs`):
- `INITIAL_ADMIN_NAME`, `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_EMPLOYEE_NUMBER`, `INITIAL_ADMIN_PHONE`, `INITIAL_ADMIN_PASSWORD`: Initial Super Admin seeded on first database creation (if `INITIAL_ADMIN_PASSWORD` is omitted, a random one-time password is generated and printed once to the server console).
- `SEED_DEMO_COHORT`, `DEMO_MANAGER_PASSWORD`, `DEMO_EMPLOYEE_PASSWORD`: Optional demo cohort seeding (`SEED_DEMO_COHORT=false` disables demo users in production).
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`: Optional live SMS delivery for 2FA & Password Recovery.
- `RESEND_API_KEY`, `EMAIL_WEBHOOK_URL`, `EMAIL_FROM`, `PUBLIC_WEB_APP_URL`: Optional live email delivery for New-Employee Registration links, Welcome Packets, KB Approval alerts, and Admin Invites.
- `GEMINI_API_KEY`: Optional live Google Gemini (`gemini-2.5-flash`) synthesis upgrade.

*(Until live Twilio/Email credentials are configured, 6-digit SMS 2FA/recovery codes and outbound emails are logged to the in-app Outbox for local verification.)*

### 2. Start the Full-Stack Server & Responsive Web App

```bash
cd backend
npm start
```

### 3. Build Flutter Web & Android APK (with Automatic Private Google Drive Sync)

Compiled `.apk` binaries (`releases/*.apk`) and `.env` files are gitignored so no compiled environment defines or large binaries are ever committed to Git. When `.env` is present locally, `./scripts/build-and-upload-apk.sh` injects only the standalone bootstrap defines via a temporary `0600` `--dart-define-from-file` JSON and automatically uploads the built `.apk` to your Google Drive (`Preston Onboarding/preston-onboarding.apk` + `Preston Onboarding/APK Releases/`):

```bash
# Build & auto-upload Android APK to Google Drive
./scripts/build-and-upload-apk.sh

# Or build both Flutter Web + Android APK + sync to Google Drive
./scripts/build-releases.sh
```


