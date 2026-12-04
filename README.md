# Preston Automotive Group — Onboarding, AI Role-Play Coaching & Workforce Platform

A full-stack **Responsive Web Application** + **Material Design 3 Flutter Application (Android APK, Chromebook & Web)** + **Zero-Dependency Node.js (`>=22.5`) SQLite Backend** built for **Preston Automotive Group (PAG)**.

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
- **First Super Admin**: **Obi Onyeador** (`sending2obi@gmail.com`, Employee `#8886`).
- **Pre-Register New Employees**: Enter Name, Email, Employee Number, Assigned Mentor, Rooftop, Role, and Supervisor so new hires can claim their account on the login screen.
- **Invite Other Admins by Email**: Dispatches an Admin Invite Email with a unique activation code/link so invited leaders create their own Admin credentials.
- **Employee Search & Coaching Inspector**: View every user's **Name**, **Email**, **Assigned Mentor**, **Employee Number**, complete **Knowledge Base Search History**, and **AI Role-Play Coaching Session Feedback**.

### 5. Manager Workflow Automation & Post-Day 90 Retention
- **Automated Check-In Prompts**: Schedules and tracks mandatory **Week 1 1-on-1s** and milestone reviews at **Days 30, 60, 90, 180, and 365**.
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

## Quick Start

### 1. Start the Full-Stack Server & Responsive Web App

```bash
cd backend
npm start
```

Open `http://localhost:8080` (and `http://localhost:8080/flutter/` for the Flutter Web build).

### 2. Pre-Seeded Test Accounts

| Persona | Mode | Email | Password / Claim Info |
| :--- | :--- | :--- | :--- |
| **First Admin (Obi Onyeador)** | Sign In | `sending2obi@gmail.com` | `Preston8886!` *(Emp #8886)* |
| **New Employee (Unclaimed)** | **I am a New Employee** | `alex.rivera@prestonmotor.com` | Employee Number: `9201` |
| **New Luxury Hire (Unclaimed)** | **I am a New Employee** | `morgan.blake@prestonmotor.com` | Employee Number: `9202` |
| **Store Manager (Theresa Whalen)** | Sign In | `twhalen@prestonmotor.com` | `Manager4102!` |
| **Active Sales Consultant** | Sign In | `kayla.bennett@prestonmotor.com` | `Preston9088!` |

*(Until live Twilio SMS credentials are entered in Admin -> Gateways, 6-digit SMS 2FA codes appear immediately in the Instant Outbox banner and Admin Outbox log for zero-friction testing.)*

### 3. Build Flutter Web & Android APK (with Automatic Google Drive Sync)

Every Android APK build (`assembleRelease` / `assembleDebug` or `./scripts/build-and-upload-apk.sh`) automatically copies the built APK to `releases/preston-onboarding.apk` and uploads it to Google Drive (`Preston Onboarding/preston-onboarding.apk` in-place + timestamped archive in `Preston Onboarding/APK Releases/`):

```bash
# Build & auto-upload Android APK to Google Drive
./scripts/build-and-upload-apk.sh

# Or build both Flutter Web + Android APK + sync to Google Drive
./scripts/build-releases.sh
```

