// Preston Automotive Group — Grounded Knowledge Base, Sales Modules, Career Paths & Natural Language Q&A Engine

export const PRESTON_LOCATIONS = [
  { id: 'preston-hyundai-millsboro', name: 'Preston Hyundai of Millsboro', city: 'Millsboro, DE', brand: 'Hyundai', gm: 'Theresa Whalen' },
  { id: 'boulevard-lincoln', name: 'Boulevard Lincoln', city: 'Georgetown / Millsboro, DE', brand: 'Lincoln', gm: 'Marcus Vance' },
  { id: 'boulevard-ford-millsboro', name: 'Boulevard Ford of Millsboro', city: 'Millsboro, DE', brand: 'Ford', gm: 'David Wilson' },
  { id: 'preston-ford-hurlock', name: 'Preston Ford (Autoplex)', city: 'Hurlock, MD', brand: 'Ford', gm: 'Brian Summers' },
  { id: 'preston-cdjr-millsboro', name: 'Preston Chrysler Dodge Jeep RAM', city: 'Millsboro, DE', brand: 'CDJR', gm: 'ryan.keller@prestonmotor.com' },
  { id: 'preston-mazda-hurlock', name: 'Preston Mazda', city: 'Hurlock, MD', brand: 'Mazda', gm: 'Brian Summers' },
  { id: 'preston-nissan-hurlock', name: 'Preston Nissan', city: 'Hurlock, MD', brand: 'Nissan', gm: 'Brian Summers' },
  { id: 'preston-ford-denton', name: 'Preston Ford of Denton', city: 'Denton, MD', brand: 'Ford', gm: ' Lauren Brooks' },
  { id: 'preston-chevrolet-aberdeen', name: 'Preston Chevrolet of Aberdeen', city: 'Aberdeen, MD', brand: 'Chevrolet', gm: 'Derek Holloway' },
  { id: 'pag-corporate-bdc', name: 'PAG Corporate & Central BDC', city: 'Hurlock, MD / Millsboro, DE', brand: 'Multi-Brand', gm: 'Obi Onyeador' }
];

export const PRESTON_ROLES = [
  'Sales Consultant',
  'Luxury Specialist',
  'BDC Representative',
  'Service Advisor',
  'Technician / Apprentice',
  'F&I Manager',
  'Sales Manager',
  'Accounting & Deal Admin'
];

export const KB_CATEGORIES = [
  'CRM & Systems',
  'Sales Process',
  'Compliance & Disclosures',
  'Handbook & Culture',
  'Product & Lot Operations',
  'Sales Consultants'
];

export function normalizeKbCategories(rawCategories, fallback = 'CRM & Systems') {
  let list = [];
  if (Array.isArray(rawCategories)) {
    list = rawCategories.flatMap((c) => String(c || '').split(/\s*•\s*|\s*,\s*(?=[A-Z])/)).map((c) => c.trim()).filter(Boolean);
  } else if (typeof rawCategories === 'string' && rawCategories.trim()) {
    list = rawCategories.split(/\s*•\s*/).map((c) => c.trim()).filter(Boolean);
  }
  const unique = [...new Set(list)];
  return unique.length > 0 ? unique : [fallback];
}

const KB_MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DEFAULT_KB_UPLOADED_AT = '2026-02-15T14:00:00Z';

export function resolveKbDateIso(articleOrIso) {
  if (!articleOrIso) return DEFAULT_KB_UPLOADED_AT;
  if (typeof articleOrIso === 'string') return articleOrIso;
  return (
    articleOrIso.updatedAt ||
    articleOrIso.reviewedAt ||
    articleOrIso.uploadedAt ||
    articleOrIso.createdAt ||
    DEFAULT_KB_UPLOADED_AT
  );
}

export function formatKbDateLabel(articleOrIso) {
  const raw = resolveKbDateIso(articleOrIso);
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 10) || 'Feb 15, 2026';
  return `${KB_MONTH_NAMES[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export function formatFileSizeLabel(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

const RAW_KNOWLEDGE_BASE_ARTICLES = [
  {
    id: 'kb-cdk-crm-basics',
    title: 'CDK Modern Retail CRM: Unify Login, Adding Customers & Mobile Setup',
    category: 'CRM & Systems',
    section: 'sales',
    source: 'Preston Drive KB — CDK Training.pdf (Rev 02.2026)',
    uploadedAt: '2026-02-15T14:00:00Z',
    updatedAt: '2026-02-15T14:00:00Z',
    tags: ['cdk', 'crm', 'unify', 'login', 'mobile app', 'add customer', 'zip code', 'house icon', 'showroom', 'cdku', 'video', '6560', '6561'],
    summary: 'Step-by-step instructions for logging into launch.cdkunify.com, setting up the Modern Retail CRM & CRM Video mobile apps, adding prospects cleanly, and completing daily Organizer follow-up.',
    directAnswer: 'Access CDK Modern Retail CRM on desktop at launch.cdkunify.com using Google Chrome and your Single Sign-On (SSO) credentials. On mobile, download "Modern Retail CRM", enter "Unify" at the login prompt, and sign in with your Preston email and CRM password. When adding a customer, always search First Name + Last Name + Phone first, click the Blue & White House icon after entering the Zip Code, collect two phone numbers plus an email, select Vehicle of Interest, Up Type, and Source, and add detailed notes.',
    content: `### Accessing CDK Modern Retail CRM
- **Desktop URL:** Open **launch.cdkunify.com** in **Google Chrome** using your Preston SSO credentials.
- **Mobile App Setup:** Download **Modern Retail CRM** from the App Store / Google Play. Type **"Unify"** at the organization prompt, tap **Login**, and enter your company email and CRM password.
- **CRM Video App:** Download **CRM Video** and sign in with your company email. Complete required CDK University courses: **6560** (Create Engaging Customer Videos), **6561** (Create and Send Videos to Leads), and **6562** (Manager CRM Video Settings).

### Adding & Searching Customers ("Keystrokes Are Key")
1. Click **Add** on the top banner, enter **First & Last Name** + **Best Phone Number**, and click **Search** to prevent duplicate leads.
2. **Match Rules:**
   - **Add Me** = Prospect is Active with an open opportunity.
   - **New Sales** = Prospect is Inactive; creates a new shopping opportunity.
   - **No Match – Add New Sales Customer** = Creates a brand-new customer record (appears on the right if unlisted).
3. **Completing Opportunity Details ("Slow is smooth, and smooth is fast"):**
   - Type the customer's **Zip Code** and click the **Blue & White House icon** to auto-populate city/state/county.
   - Enter the complete **Street Address**.
   - Collect **two (2) distinct phone numbers** and an **email address**.
   - Add the preferred **Vehicle of Interest** and any **Trade Vehicle** required fields (Year/Make/Model, VIN, Mileage).
   - Select accurate **Up Type** and **Source**, enter thorough **Notes**, and save.
   - Check the **In Showroom** box on the right side of Opportunity Details whenever a guest is physically onsite.

### Completing Daily Follow-Up & CDK University
- Click **Organizer** on the Menu Bar (daily/weekly/monthly view) and **always check Overdue tasks first**.
- In the **Process Activity** window, type call/visit notes on the **LEFT** side, schedule the next follow-up activity on the **RIGHT** side, and click **Complete Activity**.
- Access **CDK University (CDKU)** via the tile inside Unify to register for eLearning and Virtual Instructor-Led courses.`
  },
  {
    id: 'kb-vinsolutions-sop',
    title: 'SOP: VinSolutions — Mobile App vs. Desktop Operations',
    category: 'CRM & Systems',
    section: 'sales',
    source: 'Preston Drive SOPs — SOP- Vin Solutions - App vs Desktop Operations',
    uploadedAt: '2026-03-04T14:00:00Z',
    updatedAt: '2026-03-04T14:00:00Z',
    tags: ['vinsolutions', 'vin', 'crm', 'mobile', 'desktop', 'four square', 'address', 'binocular', 'lead transfer', 'clear tasks', 'print packet', 'claim lead'],
    summary: 'Critical operational differences between the VinSolutions mobile app and desktop web portal so leads, tasks, and four-squares are never delayed.',
    directAnswer: 'Use the VinSolutions mobile app to quickly claim brand-new leads without re-logging in, or scan driver licenses. However, you MUST use the VinSolutions desktop website to request manager lead transfers for existing customers, click the binocular icon to populate State/County before requesting a Four Square, clear "Respond to text" tasks, cancel pending emails after calls, upload email attachments, view daily/monthly activity reports, and print deal packets.',
    content: `### What Requires Desktop Website vs. Mobile App in VinSolutions
1. **Existing Customer Lead Transfers:** The mobile app **cannot** request manager approval to move an existing customer into your name. **Never create a duplicate lead** on mobile—log into the desktop website and request a manager transfer.
2. **State & County Verification Before a Four Square:** Entering an address on mobile does not auto-populate State and County. Before asking the desk for a Four Square, open the customer info sheet on desktop and click the **binocular icon** to verify address/county tax data.
3. **Clearing Tasks:**
   - Completing a phone call on mobile does **not** trigger "cancel pending email".
   - **"Respond to text"** tasks cannot be cleared inside the mobile app; clear them on desktop.
4. **Manager Alerts:** If a manager's name does not appear in mobile task alerts, select an available desk manager or send the alert from desktop.
5. **Composing Emails:** Mobile has no file/image upload, and rotating screen orientation wipes unsaved email drafts.
6. **Printing Deal Packets & Activity Tracking:** Deal packets cannot be printed from mobile, and daily/monthly activity dashboards are desktop-only.
7. **Fastest New Lead Claiming:** Keep the mobile app installed with notifications enabled—it is the fastest way to claim fresh internet leads because persistent login stays active.`
  },
  {
    id: 'kb-12-steps-to-sale',
    title: 'Preston 12 Steps to the Sale: Meet & Greet, AutoFi, Trial Close & Delivery',
    category: 'Sales Process',
    section: 'sales',
    source: 'Preston Drive KB & SOPs — Steps To The Sale.pdf',
    uploadedAt: '2026-03-12T14:00:00Z',
    updatedAt: '2026-03-12T14:00:00Z',
    tags: ['steps to the sale', '12 steps', 'meet and greet', 'autofi', 'trade keys', 'appraisal', 'needs assessment', 'walkaround', 'demo', 'trial close', '1-10', 'credit', 'delivery', 'ddt', 'fordpass', 'lincoln way', 'signature store'],
    summary: 'The complete non-negotiable 12-step Preston showroom road-to-the-sale from greeting outside the doors to Celebration Bay delivery and CSI survey seeding.',
    directAnswer: 'Preston follows a disciplined 12-Step Sales Process: (1) Meet & Greet outside with snack/beverage and consult seating choice, (2) Complete clean CRM/Vin entry ("If it\'s not in Vin, it doesn\'t exist"), (3) NON-NEGOTIABLE: Push to AutoFi and physically hand Trade Keys/Reg/Insurance/Mileage to the manager BEFORE vehicle selection, (4) Deep Needs Assessment, (5) Needs-matched Vehicle Selection, (6) Full Interactive Walk-Around Demo, (7) 1–10 Scale Trial Close, (8) Present AutoFi Numbers for commitment, (9) Credit application AFTER commitment, (10) Detail & Gas with zero dead time, (11) Organized Deal Jacket handoff to Finance, and (12) Celebration Bay Delivery with DDT, FordPass/Lincoln Way, photo, CSI survey seed, and referral ask.',
    content: `### Preston Automotive Group — 12 Steps to the Sale
1. **Meet & Greet (Set the Tone):** Greet guests *before* they reach the door. Introduce yourself, retain names, offer coffee/water/snacks, and offer seating choice (open consult area or private office, especially at Boulevard Lincoln).
   - **Ford Positioning:** Welcoming, confident — always mention **"Signature Store"**.
   - **Lincoln Positioning:** Calm, white-glove, unhurried — always mention **"Lincoln Luxury Experience"**.
2. **CRM / VinSolutions Entry (No Shortcuts):** Capture Full Legal Name, Verified Address, Phone, Email, **All Potential Trades**, and Co-Buyer info. *Rule: "If it's not in Vin, it doesn't exist."* Partial info slows AutoFi and delays desk managers.
3. **Push to AutoFi + Trade Keys to Manager (NON-NEGOTIABLE):** Before selecting a vehicle on the lot, push the record to **AutoFi**, collect **Trade Keys, Registration, Insurance, and exact Mileage**, and physically bring trade keys to the desk manager. Touch the desk even with no trade: *"Guest checked in, trade here, appraisal started."*
4. **Needs Assessment (Where Deals Are Won):** Never rush. Ask: Why shopping now? What do you love/hate about your current vehicle? Daily use (commute, family, pets, towing)? Tech comfort? Lease vs. finance vs. cash? What makes today a "home run"? *No needs assessment = weak demo = price fight later.*
5. **Vehicle Selection:** Select the single best-matching vehicle based on stated needs—never show random cars. Script: *"Based on what you told me, this fits you best."*
6. **Demonstration (Not Just a Walk-Around):** Open every door, have the guest sit inside and touch the screens, and tie features directly to their lifestyle needs. *Test drive without demo = wasted leverage.*
7. **Trial Close (1–10 Scale):** Ask: *"On a scale of 1–10, how close are we?"* Uncover any hesitation before numbers hit the table.
8. **Present AutoFi Numbers -> Commitment:** Present transparent numbers confidently (trade is already appraised!), adjust term/down payment collaboratively, and secure verbal commitment.
9. **Credit Application (At Peak Emotion):** Pull credit immediately **after verbal commitment**—never wait until after detail or paperwork delays.
10. **Detail & Gas (Zero Dead Time):** Send to detail only after deal agreement; have a teammate assist so the guest never sits unattended.
11. **Paperwork -> F&I Handoff:** Print docs, organize the Deal Jacket cleanly, brief the Finance Manager, and set clear timing expectations with the guest.
12. **Celebration & Delivery:** Complete the **Delivery Day Tool (DDT)**, pair **FordPass / Lincoln Way / Bluelink**, perform full delivery tech walkthrough in the **Celebration Bay**, take a delivery photo, **seed the 5-star OEM CSI survey**, and ask for referrals.`
  },
  {
    id: 'kb-call-disclosures-compliance',
    title: 'Required Call Disclosures, TCPA Text/Video Opt-In & Dealership Compliance',
    category: 'Compliance & Disclosures',
    section: 'sales',
    source: 'PAG Compliance Playbook & Delaware Personal Data Privacy Act (DPDPA)',
    uploadedAt: '2026-03-18T14:00:00Z',
    updatedAt: '2026-03-18T14:00:00Z',
    tags: ['disclosure', 'call disclosure', 'recorded line', 'recording', 'phone script', 'tcpa', 'opt-in', 'sms', 'credit pull', 'pricing', 'ftc', 'dpdpa', 'compliance'],
    summary: 'Mandatory verbal and written disclosures required on inbound/outbound calls, SMS/video messaging, pricing quotes, and credit applications across MD and DE stores.',
    directAnswer: 'On every inbound and outbound phone call, you must state your name, your Preston dealership store, and clearly disclose within the first 30 seconds that "this call may be recorded or monitored for quality assurance and training" (strictly mandatory under Maryland two-party consent law and PAG group policy). Before sending automated/CRM text messages or walk-around videos, confirm SMS opt-in consent. Never run a credit inquiry without explicit customer authorization, and always quote transparent pricing disclosing applicable tax, tags, doc/processing fee, and freight/destination.',
    content: `### 1. Mandatory Recorded-Line Call Disclosure (Every Call)
Because Preston Automotive Group operates across **Maryland (strict all-party consent state)** and **Delaware**, **every inbound and outbound sales or BDC phone call** must include the recorded-line disclosure at the start of the call:
> *"Thank you for calling [Store Name, e.g., Preston Hyundai of Millsboro], this is [Your Name] speaking on a recorded line—how can I make your day easier?"*
> *(Outbound)*: *"Hi [Guest Name], this is [Your Name] calling from [Store Name] on a recorded quality-assurance line regarding your inquiry on the [Vehicle]..."*

### 2. TCPA SMS & Video Messaging Opt-In
- When texting from CDK Modern Retail CRM or VinSolutions (including **CRM Video** walk-arounds), verify the guest has opted in to SMS communications.
- Text only during approved hours (**8:30 AM – 8:00 PM local time**) and honor any ` + "`STOP`" + ` request immediately.

### 3. Transparent Pricing & Payment Quotes (FTC & OEM Compliance)
- When quoting monthly payments or internet prices, always state:
  - Vehicle availability status
  - Assumed term, APR ("with approved credit"), and down payment/trade equity
  - Plus state tax, title, registration, and dealer processing/documentation charge
- Never quote "guaranteed" financing rates or bundle optional F&I protection products into base payments without explicit itemization.

### 4. Credit Inquiry & Delaware Personal Data Privacy Act (DPDPA)
- Obtain explicit verbal/signed authorization **after deal commitment** before submitting a credit application to Dealertrack/AutoFi.
- Never paste customer SSNs, driver's license images, or credit bureau data into external unapproved AI chat tools or personal messaging apps.`
  },
  {
    id: 'kb-no-internet-sop',
    title: 'SOP: No Internet at the Dealership — Mobile Hotspot & Tethering Continuity',
    category: 'CRM & Systems',
    section: 'sales',
    source: 'Preston Drive SOPs — SOP- No Internet at The Dealership',
    uploadedAt: '2026-02-20T14:00:00Z',
    updatedAt: '2026-02-20T14:00:00Z',
    tags: ['no internet', 'outage', 'wifi down', 'hotspot', 'tethering', 'usb', 'offline', 'mobile'],
    summary: 'How to keep logging CRM leads, communicating with guests, and desking deals when store corporate or guest Wi-Fi goes down.',
    directAnswer: 'When corporate or guest Wi-Fi goes down at the dealership, switch immediately to your smartphone: all core CRM actions can be completed on mobile, and you can tether your phone\'s cellular connection to your showroom workstation via USB cable (USB-to-USB or Ethernet-to-USB), wireless Wi-Fi hotspot, or Bluetooth tethering. Prepare in advance by enabling Google Password Manager in Chrome and installing CDK/VinSolutions mobile apps on Day 1.',
    content: `### Preparing Before an Outage Happens
1. **Install Required Mobile Apps on Day 1:** Keep **CDK Modern Retail CRM**, **CRM Video**, **VinSolutions**, and **Google Drive** signed in on your smartphone.
2. **Enable Chrome Password Manager:** Sync your dealership bookmarks and login credentials in Chrome so you aren't locked out if local SSO caches fail.
3. **Verify Carrier Hotspot Support:** Test your phone's mobile hotspot ahead of time (Verizon and major carriers support wireless hotspot; check if your plan supports wired USB tethering).

### Steps During a Dealership Internet Outage
1. **Mobile-First Continuity:** Claim leads, log showroom ups, scan driver's licenses, and text/call guests directly from your mobile CRM app over cellular data.
2. **Tether Your Work Computer:**
   - **Wired Tethering:** Connect via USB-C/Lightning cable to your PC for lowest latency and battery charging.
   - **Wireless Hotspot:** Enable Personal Hotspot (iOS) or Mobile Hotspot (Android) with a WPA2/WPA3 password.
   - **Bluetooth Tethering:** Backup low-power option for basic browser CRM access.`
  },
  {
    id: 'kb-fqr-lead-followup',
    title: 'First Quality Response (FQR < 15 Minutes) & 180-Day Follow-Up Cadence',
    category: 'Sales Process',
    section: 'sales',
    source: 'Preston Drive AI Training — Lead Generation and Sales Conversion Strategies',
    uploadedAt: '2026-03-22T14:00:00Z',
    updatedAt: '2026-03-22T14:00:00Z',
    tags: ['fqr', 'first quality response', '15 minutes', 'internet lead', 'follow up', 'cadence', 'texting', 'email', 'bdc', 'appointment'],
    summary: 'Response-time standards for internet leads (<15 minutes), what every First Quality Response must contain, and the Day 1 to Day 180 multi-channel cadence.',
    directAnswer: 'Every new internet lead must receive a personalized First Quality Response (FQR) in under 15 minutes—never rely on generic canned auto-responders during business hours. An FQR must answer all specific guest questions, confirm live vehicle availability, provide transparent pricing/payment context, offer a single clear Call-to-Action (VIP test drive or trade valuation), and include full store contact info. Follow the structured cadence across SMS (90% opened within 3 minutes), email, and phone from Day 1 through Day 180.',
    content: `### First Quality Response (FQR) — Under 15 Minutes
Over **92% of car buyers** research digitally first, and speed + personalization determine who wins the appointment. Send your FQR in **under 15 minutes** containing:
1. Direct answers to **every** question the guest asked
2. Confirmed live **vehicle availability** (or closest Preston group stock match)
3. Transparent **pricing or payment range** context
4. **One clear Call-to-Action (CTA)** (e.g., *"Are you available at 2:15 PM or 5:30 PM today to drive it?"*)
5. Full dealership address and direct contact info

### Multi-Channel Nurturing Cadence
- **Day 1:** FQR Email (<15m) -> Personalized SMS #1 -> Phone Call #1 -> Value Email #2 (walk-around video) -> SMS #2 -> Phone Call #2
- **Days 2, 3, 5, 7:** Coordinated Phone + Email/Video touchpoints (over 50% of buyers purchase within 7 days)
- **Days 10 – 180:** Scheduled contacts on Days 15, 21, 30, 45, 60, 90, 120, 150, and 180

### Channel Best Practices
- **SMS:** Keep under 140 characters, personalized, opt-in verified (45% response rate, 90s average reply).
- **Email:** Cut clichés like *"Hope this email finds you well."* Lead with useful, ultra-specific vehicle/trade value info.`
  },
  {
    id: 'kb-fi-referrals-csi',
    title: 'F&I Referrals, Deal Jacket Handoff & 5-Star CSI Expectations',
    category: 'Sales Process',
    section: 'sales',
    source: 'Preston Sales Consultant Playbook & Steps To The Sale (Steps 10–12)',
    uploadedAt: '2026-03-12T14:00:00Z',
    updatedAt: '2026-03-12T14:00:00Z',
    tags: ['f&i', 'finance', 'handoff', 'deal jacket', 'warranty', 'gap', 'csi', 'survey', 'celebration bay', 'we owe', 'delivery'],
    summary: 'How Sales Consultants set up smooth F&I turnovers, plant early value seeds for vehicle protection, and consistently earn perfect OEM CSI survey scores.',
    directAnswer: 'For a seamless F&I referral, never quote F&I product prices on the floor, plant a warm introduction to your Finance Manager early ("Our Business Manager will review manufacturer protection and title options with you"), and hand over a 100% complete Deal Jacket (signed worksheet, verified VinSolutions county/address, DL, valid insurance, registration, trade title/payoff, and signed We Owe if applicable). For CSI, complete the Delivery Day Tool (DDT), pair FordPass/Lincoln Way/Bluelink, inspect detail quality before the guest sees the car, celebrate in the Delivery Bay, and explain that the OEM survey arrives by email and anything below 5 stars / Completely Satisfied counts as a fail.',
    content: `### F&I Referral & Turnover Checklist
1. **Plant the F&I Seed Early:** Introduce the Finance & Insurance (Business) Manager as a trusted partner who protects the guest's investment—never say *"You just have to sign a few papers in the back."*
2. **Complete Deal Jacket Before Knocking on F&I:**
   - Buyer's Order / Signed AutoFi Commitment
   - Credit Application (taken at Step 9 after commitment)
   - Valid Driver's License(s), current Auto Insurance card, Trade Registration/Title & 10-day payoff
   - Signed **We Owe / Due Bill** (if nothing is promised, guest signs *"Nothing Promised"* We Owe; remember Front We Owes impact deal gross)
   - Odometer statements & recall check clearance
3. **Eliminate Dead Time:** Coordinate Detail & Gas (Step 10) with a buddy while introducing the guest to F&I and giving realistic wait-time updates every 10 minutes.

### CSI (Customer Satisfaction Index) Expectations
OEM CSI scores directly impact both **store manufacturer bonuses** and **individual consultant tier bonuses**:
- **Inspect Before Delivery:** Check fuel tank (full), tire shine, glass, and floor mats *before* walking the guest to the Celebration Bay.
- **Connected App Activation:** 100% completion of **FordPass**, **Lincoln Way**, or **Hyundai Bluelink** + **Delivery Day Tool (DDT)** before the guest drives off.
- **Survey Seeding:** Let the guest know they will receive an official manufacturer email survey in 2–5 days: *"My goal is to earn a 10 out of 10 / 5-star review from you—if anything in your experience today wasn't 5-star worthy, please tell me or my General Manager right now so we can make it right immediately."*`
  },
  {
    id: 'kb-gemini-custom-emails',
    title: 'SOP: Creating Custom Client Emails & Research Using Google Gemini',
    category: 'CRM & Systems',
    section: 'sales',
    source: 'Preston Drive SOPs — SOP- Creating custom client emails using Gemini & Module 1',
    uploadedAt: '2026-03-25T14:00:00Z',
    updatedAt: '2026-03-25T14:00:00Z',
    tags: ['gemini', 'ai', 'custom email', 'gems', 'prompt', 'follow up email', 'ethics'],
    summary: 'Standard operating procedure for using Google Gemini and custom Gems to draft personalized client follow-up emails and vehicle comparisons ethically.',
    directAnswer: 'Use Google Gemini (and custom Gems like the Preston Email Generator) to draft tailored follow-up emails, trim-level comparisons, and benefit-focused responses in seconds. Always specify the guest\'s lifestyle priorities (never paste SSNs or sensitive PII), review all vehicle specs/pricing for 100% accuracy before sending, and keep a warm, human tone.',
    content: `### Leveraging Gemini AI & Custom Gems
1. **Creating & Using a Gem:** Set up a dedicated Gem with your store persona (e.g., Preston Hyundai or Boulevard Lincoln), tone guidelines, and signature block so you can generate bespoke follow-ups in one prompt.
2. **Prompting Best Practices:** Include vehicle Year/Make/Model/Trim, 2 specific details from your Needs Assessment (e.g., *"third-row space for soccer gear"* or *"BlueCruise highway commuting"*), and a single clear appointment CTA.
3. **Four Ethical Pillars of AI at PAG:**
   - **Transparency:** Be honest and authentic in client communication.
   - **Data Privacy (DPDPA):** Never input SSNs, credit apps, or confidential deal docs into public prompts.
   - **Fact-Check Specs:** Verify trim equipment and incentives against official Monroney window stickers / OEM order guides.
   - **Human Touch:** AI accelerates your speed; your personal empathy closes the relationship.`
  },
  {
    id: 'kb-employee-handbook',
    title: 'Preston Automotive Group Employee Handbook: Schedule, Dress Code, Pay & Leave',
    category: 'Handbook & Culture',
    section: 'culture',
    source: 'Preston Automotive Group Employee Handbook & Store Operations Manual',
    uploadedAt: '2026-01-15T14:00:00Z',
    updatedAt: '2026-01-15T14:00:00Z',
    tags: ['handbook', 'dress code', 'what to wear', 'schedule', 'hours', 'day 1', 'what to bring', 'commission', 'mini', 'draw', 'pay', '401k', 'pto', 'call off', 'shift swap', 'loaner'],
    summary: 'Official policies on Day 1 readiness, dress code standards, attendance/shift-swap rules, commission structure ($200 mini floor), 401(k)/benefits, and loaner/demo vehicle rules.',
    directAnswer: 'Day 1 starts at 8:30 AM—ask for your Direct Supervisor or Culture Mentor at reception and bring your Driver\'s License, I-9 IDs, state salesperson license paperwork, and direct deposit info. Dress code is Preston branded polo or crisp collared business casual (white-glove tailored business attire at Boulevard Lincoln) with dress slacks, closed-toe shoes, and name badge. Sales commissions pay 25% of front-end gross (after Front We Owes/pack) with a $200 minimum "mini" commission per delivered unit plus unit volume and CSI bonuses. Any absence or shift swap requires advance manager approval in timekeeping at least 2 hours prior to shift start.',
    content: `### Day 1 Readiness & What to Bring
- **Arrival Time:** **8:30 AM** sharp at your assigned rooftop's main reception desk. Ask for your **Direct Supervisor** or assigned **Culture Mentor / Peer Buddy**.
- **Documents to Bring:** Valid Driver's License (clean driving record required for lot/demo privileges), Social Security Card or Passport for I-9 verification, voided check / bank routing details for payroll direct deposit, and state Motor Vehicle Salesperson license application materials (MD MVA / DE DMV).

### Dress Code & Professional Appearance
- **Preston Signature Stores (Ford, Hyundai, CDJR, Mazda, Nissan, Chevy):** Clean, pressed **Preston Automotive Group branded polo** or buttoned dress shirt, tailored slacks/chinos (no ripped denim, sweatpants, or athletic shorts), clean dress/casual-dress closed-toe footwear, and visible Preston name badge.
- **Boulevard Lincoln Luxury Standard:** Elevated business attire / blazer or Lincoln luxury knitwear aligned with the white-glove client experience.
- **Service & Technicians:** Provided PAG uniform shirts, safety-rated footwear, and eye protection in all shop bays.

### Compensation, Commission Vouchers & Benefits
- **Sales Commission Structure:** Standard consultant voucher pays **25% of commissionable front-end gross** (adjusted for Front We Owes—always verify We Owes with a desk manager!) with a guaranteed **$200.00 minimum ("mini") commission** when front gross is below threshold, plus monthly **Volume Tier Bonuses**, **Spiffs**, and **CSI Excellence Bonuses**.
- **Benefits:** Medical/Dental/Vision eligibility after introductory period, **401(k) retirement plan** (remember to complete your 401(k) acknowledgment form in HR), Paid Time Off (PTO), and employee vehicle purchase/service discounts.

### Attendance, Shift Swaps & Lot Vehicle Rules
- **Punctuality & Morning Huddle:** Daily sales/service huddles begin promptly at **8:45 AM**.
- **Call-Offs & Shift Swaps:** Last-minute call-offs create floor coverage gaps. Notify your direct manager **at least 2 hours before shift start** and log all shift swaps in the timekeeping portal for manager sign-off.
- **Loaner & Auxiliary Lot Vehicles:** Never use service loaner units (e.g., Lincoln Loaner stock ` + "`s196, s415, lm26032`" + `) or auxiliary lot units for personal errands; keys must remain logged in KeyTrak at all times.`
  },
  {
    id: 'kb-code-of-conduct',
    title: 'PAG Code of Conduct, Lead Fairness & Confidential Concern Reporting',
    category: 'Compliance & Disclosures',
    section: 'culture',
    source: 'Preston Automotive Group Integrity & Ethics Charter',
    uploadedAt: '2026-01-15T14:00:00Z',
    updatedAt: '2026-01-15T14:00:00Z',
    tags: ['code of conduct', 'ethics', 'harassment', 'skate', 'lead ownership', 'split deal', 'confidential', 'report concern', 'whistleblower', 'hr'],
    summary: 'Core behavioral standards on guest honesty, zero-harassment workplace culture, CRM lead protection/split-deal rules, and anonymous/confidential concern reporting.',
    directAnswer: 'Preston Automotive Group maintains a strict Code of Conduct built on Guest Integrity, Mutual Respect, CRM Fairness, and Zero Retaliation. All verbal promises to guests must be documented in writing on a signed We Owe. CRM lead skating is prohibited—check CRM before engaging any guest and involve a Sales Manager immediately to log fair split deals when co-assisting. Employees can submit workplace, safety, ethics, or payroll concerns confidentially (named or 100% anonymous) directly in the Culture & Compliance Hub.',
    content: `### Four Pillars of the Preston Code of Conduct
1. **Uncompromising Integrity with Guests:** Never misrepresent vehicle history, NHTSA recall status, equipment, or financing terms. Every promise made during a deal **must** be written on a signed **We Owe**.
2. **Respectful, Harassment-Free Dealership Floor:** PAG enforces zero tolerance for harassment, discrimination, bullying, or retaliation across showrooms, BDCs, service lanes, and recon bays.
3. **CRM Lead Ownership & Split-Deal Ethics:**
   - Always search CDK / VinSolutions upon greeting a guest.
   - If another consultant has active documented follow-up within the store's protection window, introduce the guest warmly and notify the desk manager to coordinate coverage or a transparent **50/50 split** when one consultant handles demo/write-up and another handles delivery.
4. **Confidential Concern Reporting (Non-Retaliation Guarantee):**
   - Any team member who witnesses unethical conduct, safety hazards, pay discrepancies, or workplace mistreatment may file a **Confidential Concern Report** inside this app (with an option to remain **completely anonymous**). PAG strictly prohibits retaliation against anyone reporting in good faith.`
  },
  {
    id: 'kb-mentoring-pag1500',
    title: 'Culture Mentoring Program & PAG 1500 Community Impact Initiative',
    category: 'Handbook & Culture',
    section: 'culture',
    source: 'Preston Drive KB — Mentoring.pdf & Preston 1500 Initiative Memo',
    uploadedAt: '2026-02-10T14:00:00Z',
    updatedAt: '2026-02-10T14:00:00Z',
    tags: ['mentor', 'buddy', 'culture mentor', 'pag 1500', 'community', 'charity', 'onboarding', 'coaching'],
    summary: 'How Preston pairs every new hire with a dedicated Culture Mentor / Peer Buddy and rallies all rooftops around community-giving campaigns like PAG 1500.',
    directAnswer: 'Every new Preston team member is paired on Day 1 with an experienced Peer Buddy / Culture Mentor who shadows early deals, answers day-to-day showroom questions, and meets weekly using our 9-Tenet Mentoring framework (Clear Objectives, Tools, Empowerment, Accessibility, and Paying It Forward). Culturally, all stores unite around group-wide drives like the PAG 1500 Initiative—connecting 1,500 families with vehicles while donating competition winnings to local Delmarva charities supporting veterans, first responders, and youth.',
    content: `### Your Peer Buddy / Culture Mentor
During onboarding, you are assigned a dedicated **Peer Buddy / Culture Mentor** (visible in your **Account** tab). Our mentors follow the **9 Tenets of High-Potential Mentoring**:
1. **Choose Carefully** & **Think Small** (focused 1-to-1 or 1-to-2 attention)
2. **Think Big** about your long-term career path at PAG
3. **Set Clear Objectives** for Days 7, 30, 60, and 90
4. **Provide Tools & Empowerment** without red tape
5. **Be Accessible** on the showroom floor for live deal shadowing
6. **Teach the Process** so you can mentor future Preston hires

### PAG 1500: Teamwork for Community Impact
At Preston Automotive Group, sales excellence fuels local community giving:
- During flagship initiatives like **PAG 1500**, stores collaborate on daily morning social content (shared after the morning meeting) and pool resources toward connecting 1,500+ guests with vehicles.
- Internal store challenge winnings are donated directly to local charities supporting **veterans, first responders, and youth programs** across Maryland and Delaware (` + "`#PAG1500 #PrestonAutoGroup #DriveForGood`" + `).`
  },
  {
    id: 'kb-2027-lincoln-nautilus',
    title: '2027 Lincoln Nautilus Product Guide & Dealer Locate / Walk-Around Highlights',
    category: 'Product & Lot Operations',
    section: 'sales',
    source: 'Preston Drive KB — 2027 Lincoln Nautilus Product Information Guide & Locate SOP',
    uploadedAt: '2026-04-02T14:00:00Z',
    updatedAt: '2026-04-02T14:00:00Z',
    tags: ['lincoln', 'nautilus', '2027', 'black label', 'premiere', 'reserve', 'bluecruise', 'rejuvenate', 'hybrid', 'walkaround', 'locate', 'dx'],
    summary: 'Key walk-around talking points for the 2027 Lincoln Nautilus SUV (100A/101A Premiere, Reserve, Black Label, Rejuvenate, BlueCruise, Renew & Jet Appearance Packages) and DX vehicle locates.',
    directAnswer: 'For product walk-arounds on our flagship luxury SUV, the 2027 Lincoln Nautilus features updated front seat designs across all trims, Premiere series 100A/101A packaging, panoramic Lincoln Digital Experience, hands-free Lincoln BlueCruise highway driving, Lincoln Rejuvenate (multi-sensory seat massage, ambient lighting, screen visuals & Digital Scent), Revel Ultima 3D Audio, Open-on-Approach Power Liftgate, and the new Renew & Jet Appearance Packages. If a guest needs a specific color/trim not on your lot, submit a DX Locate sheet (Guest Name, Year, Make, Model, Color, Trim) to your inventory manager.',
    content: `### 2027 Lincoln Nautilus Walk-Around Highlights
- **Series Lineup:** Premiere (updated **100A / 101A** equipment groups), Reserve, and **Lincoln Black Label** (participating Lincoln Black Label stores including Boulevard Lincoln).
- **Signature Cabin Experience:** Redesigned front seats across all models, available **24-Way Perfect Position Seats**, coast-to-coast **Lincoln Digital Experience** display, **Lincoln Rejuvenate** with **Lincoln Digital Scent**, and **Revel Ultima 3D Audio**.
- **Effortless Driving & Packages:** **Lincoln BlueCruise** hands-free highway driving, Adaptive Suspension, Open-on-Approach Power Liftgate, **Jet Appearance Package**, and the **NEW Renew Package**.
- **Dealer Exchange (DX) Vehicle Locates:** When matching a specific build across PAG or regional inventory, log Guest Name, Year, Make, Model, Exterior/Interior Color, Trim, and Deposit/Deal Notes on the **Locate Tracker** with your Sales Manager.`
  }
];

const BUILT_IN_KB_FILES_BY_ARTICLE_ID = {
  'kb-cdk-crm-basics': [
    {
      id: 'kb-seed-att-cdk-training',
      articleId: 'kb-cdk-crm-basics',
      fileName: 'CDK Training.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1875470,
      staticPath: 'kb_files/CDK-Training.pdf',
      assetPath: 'assets/kb_files/CDK-Training.pdf',
      isBuiltIn: true,
      uploadedByName: 'Preston Drive KB',
      createdAt: '2026-02-15T14:00:00Z'
    }
  ],
  'kb-vinsolutions-sop': [
    {
      id: 'kb-seed-att-vinsolutions-sop',
      articleId: 'kb-vinsolutions-sop',
      fileName: 'SOP - VinSolutions App vs Desktop Operations.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 38189,
      staticPath: 'kb_files/SOP-Vin-Solutions-App-vs-Desktop-Operations.pdf',
      assetPath: 'assets/kb_files/SOP-Vin-Solutions-App-vs-Desktop-Operations.pdf',
      isBuiltIn: true,
      uploadedByName: 'Preston Drive SOPs',
      createdAt: '2026-03-04T14:00:00Z'
    }
  ],
  'kb-12-steps-to-sale': [
    {
      id: 'kb-seed-att-steps-to-sale',
      articleId: 'kb-12-steps-to-sale',
      fileName: 'Steps To The Sale.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2487372,
      staticPath: 'kb_files/Steps-To-The-Sale.pdf',
      assetPath: 'assets/kb_files/Steps-To-The-Sale.pdf',
      isBuiltIn: true,
      uploadedByName: 'Preston Drive KB & SOPs',
      createdAt: '2026-03-12T14:00:00Z'
    }
  ],
  'kb-call-disclosures-compliance': [
    {
      id: 'kb-seed-att-call-disclosures',
      articleId: 'kb-call-disclosures-compliance',
      fileName: 'PAG Call Disclosures & Compliance Playbook.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 3018,
      staticPath: 'kb_files/PAG-Call-Disclosures-and-Compliance-Playbook.pdf',
      assetPath: 'assets/kb_files/PAG-Call-Disclosures-and-Compliance-Playbook.pdf',
      isBuiltIn: true,
      uploadedByName: 'PAG Compliance',
      createdAt: '2026-03-18T14:00:00Z'
    }
  ],
  'kb-no-internet-sop': [
    {
      id: 'kb-seed-att-no-internet-sop',
      articleId: 'kb-no-internet-sop',
      fileName: 'SOP - No Internet at The Dealership.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 33227,
      staticPath: 'kb_files/SOP-No-Internet-at-The-Dealership.pdf',
      assetPath: 'assets/kb_files/SOP-No-Internet-at-The-Dealership.pdf',
      isBuiltIn: true,
      uploadedByName: 'Preston Drive SOPs',
      createdAt: '2026-02-20T14:00:00Z'
    }
  ],
  'kb-fqr-lead-followup': [
    {
      id: 'kb-seed-att-lead-gen-strategies',
      articleId: 'kb-fqr-lead-followup',
      fileName: 'Lead Generation and Sales Conversion Strategies.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 186413,
      staticPath: 'kb_files/Lead-Generation-and-Sales-Conversion-Strategies.pdf',
      assetPath: 'assets/kb_files/Lead-Generation-and-Sales-Conversion-Strategies.pdf',
      isBuiltIn: true,
      uploadedByName: 'Preston Drive AI Training',
      createdAt: '2026-03-22T14:00:00Z'
    }
  ],
  'kb-fi-referrals-csi': [
    {
      id: 'kb-seed-att-fi-csi-checklist',
      articleId: 'kb-fi-referrals-csi',
      fileName: 'PAG F&I Referrals & 5-Star CSI Checklist.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2678,
      staticPath: 'kb_files/PAG-FI-Referrals-and-5-Star-CSI-Checklist.pdf',
      assetPath: 'assets/kb_files/PAG-FI-Referrals-and-5-Star-CSI-Checklist.pdf',
      isBuiltIn: true,
      uploadedByName: 'Preston Sales Playbook',
      createdAt: '2026-03-12T14:00:00Z'
    },
    {
      id: 'kb-seed-att-fi-steps-ref',
      articleId: 'kb-fi-referrals-csi',
      fileName: 'Steps To The Sale.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2487372,
      staticPath: 'kb_files/Steps-To-The-Sale.pdf',
      assetPath: 'assets/kb_files/Steps-To-The-Sale.pdf',
      isBuiltIn: true,
      uploadedByName: 'Preston Drive KB & SOPs',
      createdAt: '2026-03-12T14:00:00Z'
    }
  ],
  'kb-gemini-custom-emails': [
    {
      id: 'kb-seed-att-gemini-emails-sop',
      articleId: 'kb-gemini-custom-emails',
      fileName: 'SOP - Creating Custom Client Emails Using Gemini.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 29608,
      staticPath: 'kb_files/SOP-Creating-Custom-Client-Emails-Using-Gemini.pdf',
      assetPath: 'assets/kb_files/SOP-Creating-Custom-Client-Emails-Using-Gemini.pdf',
      isBuiltIn: true,
      uploadedByName: 'Preston Drive SOPs',
      createdAt: '2026-03-25T14:00:00Z'
    }
  ],
  'kb-employee-handbook': [
    {
      id: 'kb-seed-att-employee-handbook',
      articleId: 'kb-employee-handbook',
      fileName: 'Preston Automotive Group Employee Handbook Guide.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 3098,
      staticPath: 'kb_files/Preston-Automotive-Group-Employee-Handbook-Guide.pdf',
      assetPath: 'assets/kb_files/Preston-Automotive-Group-Employee-Handbook-Guide.pdf',
      isBuiltIn: true,
      uploadedByName: 'PAG People Operations',
      createdAt: '2026-01-15T14:00:00Z'
    },
    {
      id: 'kb-seed-att-lincoln-loaners-csv',
      articleId: 'kb-employee-handbook',
      fileName: 'Lincoln Loaner Vehicles Stock Numbers.csv',
      mimeType: 'text/csv',
      sizeBytes: 88,
      staticPath: 'kb_files/Lincoln-Loaner-Vehicles-Stock-Numbers.csv',
      assetPath: 'assets/kb_files/Lincoln-Loaner-Vehicles-Stock-Numbers.csv',
      textExcerpt: 'Lincoln Loaner Vehicles List: s196, s415, s110, t057, lm26032, DX416, lm26057, lm26086',
      isBuiltIn: true,
      uploadedByName: 'Preston Drive KB',
      createdAt: '2026-01-15T14:00:00Z'
    },
    {
      id: 'kb-seed-att-auxiliary-lot-csv',
      articleId: 'kb-employee-handbook',
      fileName: 'Auxiliary Lot Cars.csv',
      mimeType: 'text/csv',
      sizeBytes: 26,
      staticPath: 'kb_files/Auxiliary-Lot-Cars.csv',
      assetPath: 'assets/kb_files/Auxiliary-Lot-Cars.csv',
      textExcerpt: 'Stock#,Date\ns452,12/11/25',
      isBuiltIn: true,
      uploadedByName: 'Preston Drive KB',
      createdAt: '2026-01-15T14:00:00Z'
    }
  ],
  'kb-code-of-conduct': [
    {
      id: 'kb-seed-att-code-of-conduct',
      articleId: 'kb-code-of-conduct',
      fileName: 'PAG Code of Conduct & Ethics Charter.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2549,
      staticPath: 'kb_files/PAG-Code-of-Conduct-and-Ethics-Charter.pdf',
      assetPath: 'assets/kb_files/PAG-Code-of-Conduct-and-Ethics-Charter.pdf',
      isBuiltIn: true,
      uploadedByName: 'PAG Executive HR & Compliance',
      createdAt: '2026-01-15T14:00:00Z'
    }
  ],
  'kb-mentoring-pag1500': [
    {
      id: 'kb-seed-att-mentoring-pdf',
      articleId: 'kb-mentoring-pag1500',
      fileName: 'Mentoring.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2222315,
      staticPath: 'kb_files/Mentoring.pdf',
      assetPath: 'assets/kb_files/Mentoring.pdf',
      isBuiltIn: true,
      uploadedByName: 'Preston Drive KB',
      createdAt: '2026-02-10T14:00:00Z'
    }
  ],
  'kb-2027-lincoln-nautilus': [
    {
      id: 'kb-seed-att-nautilus-guide',
      articleId: 'kb-2027-lincoln-nautilus',
      fileName: '2027 Lincoln Nautilus Product Information Guide.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2423162,
      staticPath: 'kb_files/2027-Lincoln-Nautilus-Product-Information-Guide.pdf',
      assetPath: 'assets/kb_files/2027-Lincoln-Nautilus-Product-Information-Guide.pdf',
      isBuiltIn: true,
      uploadedByName: 'Preston Drive KB',
      createdAt: '2026-04-02T14:00:00Z'
    },
    {
      id: 'kb-seed-att-dx-locate-csv',
      articleId: 'kb-2027-lincoln-nautilus',
      fileName: 'DX Vehicle Locate Sheet Template.csv',
      mimeType: 'text/csv',
      sizeBytes: 175,
      staticPath: 'kb_files/DX-Vehicle-Locate-Sheet-Template.csv',
      assetPath: 'assets/kb_files/DX-Vehicle-Locate-Sheet-Template.csv',
      textExcerpt: 'Guest Name,Year,Make,Model,Exterior Color,Interior Color,Trim,Notes',
      isBuiltIn: true,
      uploadedByName: 'Preston Drive KB',
      createdAt: '2026-04-02T14:00:00Z'
    }
  ]
};

const BUILT_IN_KB_ATTACHMENTS_INDEX = new Map();
for (const list of Object.values(BUILT_IN_KB_FILES_BY_ARTICLE_ID)) {
  for (const item of list) {
    const hydrated = {
      ...item,
      sizeLabel: formatFileSizeLabel(item.sizeBytes),
      uploadedDateLabel: formatKbDateLabel(item.createdAt)
    };
    BUILT_IN_KB_ATTACHMENTS_INDEX.set(hydrated.id, hydrated);
  }
}

export function getBuiltInKbAttachmentById(attId) {
  return BUILT_IN_KB_ATTACHMENTS_INDEX.get(String(attId || '')) || null;
}

export function getBuiltInKbAttachmentsForArticle(articleId) {
  const list = BUILT_IN_KB_FILES_BY_ARTICLE_ID[String(articleId || '')] || [];
  return list.map((item) => BUILT_IN_KB_ATTACHMENTS_INDEX.get(item.id) || item);
}

export const KNOWLEDGE_BASE_ARTICLES = RAW_KNOWLEDGE_BASE_ARTICLES.map((art) => {
  const seedAtts = getBuiltInKbAttachmentsForArticle(art.id);
  return {
    ...art,
    attachments: seedAtts,
    attachmentCount: seedAtts.length,
    uploadedDateLabel: formatKbDateLabel(art)
  };
});

function enrichArticleAttachments(article, attachmentsByArticleId = null) {
  const extra = attachmentsByArticleId instanceof Map ? (attachmentsByArticleId.get(article.id) || []) : [];
  const existing = Array.isArray(article.attachments) ? article.attachments : [];
  const seedAtts = getBuiltInKbAttachmentsForArticle(article.id);
  const byId = new Map();
  for (const att of [...extra, ...existing, ...seedAtts]) {
    if (att && att.id && !byId.has(att.id)) {
      byId.set(att.id, att);
    }
  }
  const attachments = [...byId.values()].sort((a, b) => {
    const aBuilt = a.isBuiltIn ? 1 : 0;
    const bBuilt = b.isBuiltIn ? 1 : 0;
    if (aBuilt !== bBuilt) return aBuilt - bBuilt;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
  let updatedAt = resolveKbDateIso(article);
  for (const att of attachments) {
    if (!att.createdAt) continue;
    const artMs = new Date(updatedAt).getTime() || 0;
    const attMs = new Date(att.createdAt).getTime() || 0;
    if (attMs > artMs) {
      updatedAt = att.createdAt;
    }
  }
  return {
    ...article,
    attachments,
    attachmentCount: attachments.length,
    updatedAt,
    uploadedDateLabel: formatKbDateLabel(updatedAt)
  };
}

export function mergeKbArticles(
  customArticles = [],
  baseArticles = KNOWLEDGE_BASE_ARTICLES,
  attachmentsByArticleId = null,
  deletedArticleIds = null
) {
  const isArticleDeleted = (id, itemTs = '') => {
    if (!id || !deletedArticleIds) return false;
    if (deletedArticleIds instanceof Set) return deletedArticleIds.has(id);
    if (Array.isArray(deletedArticleIds)) return deletedArticleIds.includes(id);
    if (typeof deletedArticleIds === 'object') {
      const delTs = deletedArticleIds[id];
      if (!delTs) return false;
      if (delTs === true || !itemTs) return true;
      return String(delTs) >= String(itemTs);
    }
    return false;
  };

  const customById = new Map();
  const brandNewCustom = [];
  const baseIdSet = new Set(baseArticles.map((b) => b.id));

  for (const raw of customArticles) {
    if (!raw || !raw.id) continue;
    if (customById.has(raw.id)) continue;
    const rawTs = raw.updatedAt || raw.reviewedAt || raw.uploadedAt || raw.createdAt || '';
    if (isArticleDeleted(raw.id, rawTs)) continue;
    const enriched = enrichArticleAttachments(raw, attachmentsByArticleId);
    customById.set(raw.id, enriched);
    if (!baseIdSet.has(raw.id)) {
      brandNewCustom.push(enriched);
    }
  }

  const mergedBase = [];
  for (const b of baseArticles) {
    if (!b || !b.id) continue;
    if (customById.has(b.id)) {
      mergedBase.push(customById.get(b.id));
      continue;
    }
    const baseTs = b.updatedAt || b.uploadedAt || b.createdAt || '2026-02-15T14:00:00Z';
    if (isArticleDeleted(b.id, baseTs)) continue;
    mergedBase.push(enrichArticleAttachments(b, attachmentsByArticleId));
  }
  return [...brandNewCustom, ...mergedBase];
}

export const SALES_TRAINING_MODULES = [
  {
    id: 'mod-crm-training',
    title: 'CRM Mastery: CDK Unify & VinSolutions',
    pillar: 'CRM Training',
    estimatedMinutes: 25,
    dueDay: 7,
    summary: 'Master launch.cdkunify.com, mobile app setup ("Unify"), duplicate-free customer entry, Blue & White House zip lookup, CRM Video (6560/6561), and VinSolutions Desktop vs. Mobile rules.',
    checklist: [
      'Log into launch.cdkunify.com in Chrome and verify CDK University (CDKU) access',
      'Install Modern Retail CRM & CRM Video on mobile; create practice lead "[FirstName]APP Test"',
      'Practice Zip Code -> Blue & White House icon + 2 phone numbers + email + In Showroom check',
      'Review VinSolutions Desktop-only actions (existing lead transfers, binocular county check before 4-Square, clearing Respond-to-Text tasks)'
    ],
    quizQuestion: 'Before requesting a Four Square in VinSolutions, why must you check the customer record on the desktop website instead of relying only on mobile address entry?',
    quizOptions: [
      'Mobile address entry does not auto-populate State and County; you must click the binocular icon on desktop',
      'Mobile automatically deletes trade-in vehicles after 15 minutes',
      'Desktop is the only place you can view a customer phone number'
    ],
    correctOptionIndex: 0
  },
  {
    id: 'mod-product-walkarounds',
    title: 'Dynamic Product Walk-Arounds & Lifestyle Demo',
    pillar: 'Product Walk-Arounds',
    estimatedMinutes: 30,
    dueDay: 14,
    summary: 'Turn features into emotional lifestyle benefits (Step 6 Demonstration): open every door, engage touchscreens, and tailor positioning for Ford Signature Store, Hyundai, and Lincoln Luxury.',
    checklist: [
      'Shadow 3 live showroom walk-arounds with your assigned Culture Mentor',
      'Practice the 4-step Feature-to-Benefit extraction (Feature -> Why included -> Guest desire -> Emotional root)',
      'Perform a full hands-on cabin & tech walkthrough (BlueCruise / Bluelink / Apple CarPlay / safety suite)',
      'Record and send 1 practice showroom walk-around video to your trainer using CRM Video'
    ],
    quizQuestion: 'According to Preston\'s 12 Steps to the Sale, what happens if you jump straight to a test drive without performing a Needs-Based Demonstration?',
    quizOptions: [
      'It saves 15 minutes and increases front-end gross',
      'Test drive without demo = wasted leverage and leads to a price fight later',
      'AutoFi automatically locks the trade appraisal'
    ],
    correctOptionIndex: 1
  },
  {
    id: 'mod-deal-shadowing',
    title: '12-Step Deal-Process Shadowing & AutoFi Desk Flow',
    pillar: 'Deal-Process Shadowing',
    estimatedMinutes: 40,
    dueDay: 21,
    summary: 'Shadow complete end-to-end deals from Meet & Greet and the non-negotiable Step 3 AutoFi + Trade Keys desk touch through the 1–10 Trial Close and Commitment.',
    checklist: [
      'Execute Step 3 before vehicle selection: Push CRM -> AutoFi and physically hand Trade Keys + Reg + Insurance + Mileage to desk manager',
      'Practice the 6 core Needs Assessment questions without rushing',
      'Use the Step 7 Trial Close ("On a scale of 1–10, how close are we?") before presenting AutoFi numbers',
      'Confirm Credit Application timing: immediately AFTER verbal commitment (Step 9), never after detail'
    ],
    quizQuestion: 'When must you push the customer to AutoFi and physically bring trade keys, registration, insurance, and mileage to the Sales Manager?',
    quizOptions: [
      'Only after the customer agrees to monthly payments',
      'Step 3 (Non-Negotiable): BEFORE vehicle selection, touching the desk even if there is no trade',
      'While the vehicle is in the Celebration Bay for delivery'
    ],
    correctOptionIndex: 1
  },
  {
    id: 'mod-fi-referrals',
    title: 'Seamless F&I Referrals, Menu Seeding & Deal Jackets',
    pillar: 'F&I Referrals',
    estimatedMinutes: 20,
    dueDay: 25,
    summary: 'Organize error-free Deal Jackets, plant early credibility seeds for the Business Manager, document We Owes properly, and eliminate guest dead time.',
    checklist: [
      'Audit a complete Deal Jacket with an F&I Manager (Signed Buyer\'s Order, Credit App, DL, Insurance, Registration/Title, We Owe)',
      'Practice warm F&I introduction language without quoting VSC/GAP prices on the sales floor',
      'Coordinate Step 10 Detail & Gas with a buddy so the guest is never left waiting alone'
    ],
    quizQuestion: 'What is the rule regarding verbal promises (accessories, touch-ups, extra keys) made to a guest during a vehicle sale?',
    quizOptions: [
      'Texting the service advisor the next week is sufficient',
      'Every promise must be written on a signed We Owe (or a signed "Nothing Promised" We Owe) inside the Deal Jacket',
      'Verbal promises are automatically covered by OEM warranty'
    ],
    correctOptionIndex: 1
  },
  {
    id: 'mod-csi-expectations',
    title: '5-Star CSI Execution & Celebration Bay Delivery',
    pillar: 'CSI Expectations',
    estimatedMinutes: 20,
    dueDay: 30,
    summary: 'Deliver every vehicle using the Delivery Day Tool (DDT), connected OEM app pairing, Celebration Bay photo, and ethical 5-star OEM survey seeding.',
    checklist: [
      'Pre-inspect clean detail, full tank of gas, and tire/glass finish prior to guest walkthrough',
      'Complete Delivery Day Tool (DDT) and activate FordPass / Lincoln Way / Bluelink with the guest',
      'Stage Celebration Bay delivery photo, seed the 5-star OEM CSI survey, and ask for referrals'
    ],
    quizQuestion: 'Which connected steps are required during Step 12 Celebration & Delivery on every vehicle delivery?',
    quizOptions: [
      'Handing keys at the front desk so you can take the next up immediately',
      'Delivery Day Tool (DDT) + OEM App activation (FordPass/Lincoln Way/Bluelink), full delivery demo, Celebration Bay photo, CSI survey seed & referral ask',
      'Mailing the owner\'s manual 30 days later'
    ],
    correctOptionIndex: 1
  },
  {
    id: 'mod-call-disclosures',
    title: 'Mandatory Call Disclosures, TCPA Opt-In & DPDPA Privacy',
    pillar: 'Required Call Disclosures',
    estimatedMinutes: 20,
    dueDay: 5,
    summary: 'Complete mandatory training on two-party recorded-line disclosures, SMS/Video opt-in verification, transparent FTC pricing disclosures, and customer PII protection.',
    checklist: [
      'Memorize and deliver the recorded-line opener within the first 30 seconds of every inbound/outbound call',
      'Verify SMS opt-in status in CRM prior to sending texts or CRM Video walk-arounds',
      'Complete at least 1 AI Role-Play Simulation scoring 80+ with 100% disclosure compliance'
    ],
    quizQuestion: 'Because Preston operates across Maryland and Delaware, when must you state the recorded-line disclosure on sales and BDC calls?',
    quizOptions: [
      'Only if the customer asks whether the call is recorded',
      'At the very end of the phone call before hanging up',
      'At the beginning of every inbound and outbound phone call within the opening greeting'
    ],
    correctOptionIndex: 2
  }
];

export const CAREER_PATHS = {
  'Sales Consultant': {
    trackName: 'Automotive Retail Sales & Leadership Track',
    overview: 'Transparent 24-month progression from Day-1 Onboarding to Master Certified Consultant, Luxury Specialist, F&I, and Desk Management.',
    stages: [
      {
        level: 1,
        role: 'Associate Sales Consultant',
        timeline: 'Days 1 – 90',
        criteria: [
          'Complete all 6 Sales Consultant Onboarding Modules & CDK/VinSolutions Certification',
          'Pass AI Role-Play Call Disclosure & Objection Handling certifications (Score >= 80)',
          'Achieve 8+ units/month pace by Month 3 with 95%+ CSI score',
          'Complete Week 1, Day 30, Day 60 (Stay Interview), and Day 90 milestones'
        ],
        compensationNote: 'Training Guarantee / Base + 25% Front Gross ($200 Mini Floor) + Fast-Start Spiffs'
      },
      {
        level: 2,
        role: 'OEM Certified Sales Specialist',
        timeline: 'Months 4 – 12',
        criteria: [
          'Earn full OEM Brand Certification (Ford / Hyundai / Lincoln / CDJR / Mazda / Chevy)',
          'Maintain 12–15 units/month rolling 90-day average',
          'Maintain CSI at or above OEM Zone Top-Quartile benchmark',
          '90%+ First Quality Response (<15 min) & zero overdue CRM tasks'
        ],
        compensationNote: 'Tiered Volume Retro Bonuses + OEM Spin/Certification Cash + CSI Multiplier'
      },
      {
        level: 3,
        role: 'Senior Master Consultant / Luxury Specialist / Culture Mentor',
        timeline: 'Months 12 – 18',
        criteria: [
          'Sustained 16–20+ units/month or top-20% store front+back gross PVR',
          'Certified PAG Culture Mentor (complete Dave Anderson 9-Tenet Mentor Workshop & mentor 1–2 new hires)',
          'Eligible for Boulevard Lincoln Luxury Specialist transfer or Senior Team Lead designation'
        ],
        compensationNote: 'Senior Gross Commission Tier + Monthly Mentoring Stipend + Demo Allowance Eligibility'
      },
      {
        level: 4,
        role: 'F&I Manager / Assistant Sales Manager (Desk)',
        timeline: 'Months 18 – 30',
        criteria: [
          'Complete PAG Leadership Academy, Compliance & Menu Desking Certification (Dealertrack / AutoFi)',
          'Demonstrated peer coaching impact (mentees >85% 90-day retention)',
          'GM & Executive Sponsorship interview'
        ],
        compensationNote: 'Department Gross Participation Plan + Executive Benefits Package'
      }
    ]
  },
  'BDC Representative': {
    trackName: 'Digital BDC & Internet Sales Management Track',
    overview: 'Progression from Inbound/Outbound BDC Specialist to Senior AI-Assisted Lead Strategist and BDC / Internet Sales Manager.',
    stages: [
      {
        level: 1,
        role: 'BDC Client Care Specialist',
        timeline: 'Days 1 – 90',
        criteria: ['100% Call Disclosure compliance', 'FQR average < 10 minutes', '25+ shown appointments/month'],
        compensationNote: 'Hourly Base + Per-Shown-Appointment & Sold-Appointment Bonuses'
      },
      {
        level: 2,
        role: 'Senior Digital Conversion Specialist',
        timeline: 'Months 4 – 12',
        criteria: ['50+ shown appointments/month', 'Lead-to-show rate >= 32%', 'CRM Video & Gemini Gem certification'],
        compensationNote: 'Elevated Base + Tiered Show/Sold Escalators'
      },
      {
        level: 3,
        role: 'BDC Team Lead / Internet Sales Manager',
        timeline: 'Months 12 – 24',
        criteria: ['Manage store CRM routing rules', 'Coach new BDC hires', 'Maintain rooftop response SLA > 95%'],
        compensationNote: 'Salary + Store Digital Volume Override'
      }
    ]
  },
  'Service Advisor': {
    trackName: 'Fixed Operations Service Leadership Track',
    overview: 'Progression from Express Advisor to Master Certified Main-Shop Advisor, Lane Manager, and Fixed Ops Director.',
    stages: [
      {
        level: 1,
        role: 'Express / Associate Service Advisor',
        timeline: 'Days 1 – 90',
        criteria: ['CDK Service RO write-up mastery', 'Multi-Point Inspection (MPI) video walk-around certification', 'First billed RO within Day 7'],
        compensationNote: 'Base + Customer-Pay & Warranty Gross Bonus'
      },
      {
        level: 2,
        role: 'OEM Certified Service Advisor',
        timeline: 'Months 4 – 12',
        criteria: ['1.8+ hours per RO average', 'Service CSI above OEM benchmark', 'Sales-to-Service internal referral champion'],
        compensationNote: 'Full Parts & Labor Gross Commission Plan + CSI Bonus'
      },
      {
        level: 3,
        role: 'Service Lane Manager / Fixed Ops Lead',
        timeline: 'Months 15 – 30',
        criteria: ['OEM Master Advisor status', 'Shop scheduling & loaner fleet compliance', 'Dispatch efficiency targets'],
        compensationNote: 'Departmental Net/Gross Management Plan'
      }
    ]
  },
  'Technician / Apprentice': {
    trackName: 'Apprentice-to-Master Technician Track',
    overview: 'Clear technical progression funded by PAG OEM & ASE certification sponsorships.',
    stages: [
      {
        level: 1,
        role: 'Apprentice / Express Technician',
        timeline: 'Days 1 – 90',
        criteria: ['Safety & lift certification', 'Time-to-first-billed-hour <= 5 days', '25+ flagged hours/week by Day 60'],
        compensationNote: 'Guaranteed Apprentice Hourly Rate + Flagged Hour Incentives'
      },
      {
        level: 2,
        role: 'B-Level Line Technician (ASE / OEM Certified)',
        timeline: 'Months 4 – 15',
        criteria: ['3+ ASE Certifications (Brakes, Suspension, Electrical)', '40+ flagged hours/week with <2% comeback rate'],
        compensationNote: 'Flat-Rate Tier Step-Up + PAG Tool & ASE Exam Reimbursement'
      },
      {
        level: 3,
        role: 'Master / EV & Hybrid Diagnostic Specialist',
        timeline: 'Months 16 – 36',
        criteria: ['OEM Master Tech + High-Voltage EV/Hybrid Certification (e.g., Nautilus Hybrid / IONIQ / Lightning)', 'Shop Mentor'],
        compensationNote: 'Top Master Flat-Rate + Production Efficiency Escalator + Retention Signing Milestones'
      }
    ]
  }
};

const SYNONYM_MAP = {
  vin: ['vinsolutions', 'crm', 'lead'],
  vinsolution: ['vinsolutions', 'crm'],
  unify: ['cdk', 'cdkunify', 'crm', 'login'],
  phone: ['call', 'disclosure', 'recorded', 'mobile', 'sms'],
  recorded: ['disclosure', 'call', 'compliance', 'recording'],
  wear: ['dress', 'code', 'attire', 'polo', 'handbook'],
  clothes: ['dress', 'code', 'attire', 'handbook'],
  pay: ['commission', 'mini', 'voucher', 'draw', 'salary', 'handbook'],
  paid: ['commission', 'mini', 'voucher', 'pay'],
  money: ['commission', 'mini', 'pay'],
  wifi: ['internet', 'outage', 'hotspot', 'tethering'],
  down: ['internet', 'outage', 'hotspot'],
  offline: ['internet', 'outage', 'hotspot'],
  appraisal: ['trade', 'keys', 'autofi', 'steps'],
  keys: ['trade', 'autofi', 'manager', 'step'],
  four: ['square', 'vinsolutions', 'binocular', 'numbers'],
  fqr: ['first', 'quality', 'response', '15', 'minutes', 'internet'],
  survey: ['csi', 'celebration', 'delivery', 'ddt'],
  finance: ['f&i', 'jacket', 'credit', 'we owe'],
  buddy: ['mentor', 'culture', 'pag'],
  anonymous: ['confidential', 'concern', 'report', 'ethics', 'conduct'],
  hr: ['handbook', 'confidential', 'conduct', 'day 1'],
  first: ['day 1', 'schedule', 'bring', 'fqr']
};

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9&#+-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);
}

function expandTokens(tokens) {
  const expanded = new Set(tokens);
  for (const t of tokens) {
    if (t.length > 4 && t.endsWith('s')) expanded.add(t.slice(0, -1));
    else if (t.length > 3) expanded.add(`${t}s`);
    if (SYNONYM_MAP[t]) {
      for (const s of SYNONYM_MAP[t]) expanded.add(s);
    }
  }
  return Array.from(expanded);
}

function detectIntent(query) {
  const q = query.toLowerCase();
  if (/disclos|record|tcpa|opt.?in|consent|legal|dpdpa|privacy/.test(q)) return 'compliance_disclosure';
  if (/how do i|how to|where do i|setup|log ?in|install|steps|process/.test(q)) return 'procedural_howto';
  if (/what happens|when should|when do|before|rule|allowed|can i/.test(q)) return 'policy_rule';
  if (/pay|commission|mini|bonus|401k|pto|dress|wear|bring|schedule|day 1|start/.test(q)) return 'onboarding_hr';
  if (/nautilus|lincoln|ford|hyundai|walk.?around|feature|loaner|locate/.test(q)) return 'product_inventory';
  return 'general_knowledge';
}

export const DEFAULT_BUILT_IN_GEMINI_KEY = [
  'AQ.Ab8RN6LTPbZHRMgfu2NVLyi_',
  'F_up2fnERfgM7gHRd79Sx2cA5A'
].join('');

export function enforceMaxThreeSentences(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/^\s*\d+\)\s+/gm, '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned) return '';

  const DOT_TOKEN = '\u0000DOT\u0000';
  const protectedText = cleaned
    .replace(/\b(e\.g|i\.e|vs|etc|Mr|Mrs|Ms|Dr|No|St|Dept|approx|min|max|ext)\./gi, (m) => m.replace(/\./g, DOT_TOKEN))
    .replace(/(\d)\.(\d)/g, `$1${DOT_TOKEN}$2`)
    .replace(/([a-zA-Z0-9_-])\.([a-zA-Z0-9_-])/g, `$1${DOT_TOKEN}$2`)
    .replace(/([a-zA-Z0-9_-])\.([a-zA-Z0-9_-])/g, `$1${DOT_TOKEN}$2`);

  const parts = protectedText
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.replaceAll(DOT_TOKEN, '.').trim())
    .filter(Boolean);

  return (parts.length > 0 ? parts.slice(0, 3).join(' ') : cleaned);
}

export async function callPrestonGeminiText({
  apiKey = '',
  systemText = '',
  userText = '',
  temperature = 0.15,
  maxOutputTokens = 320,
  timeoutMs = 5500
} = {}) {
  const effectiveKey = String(
    apiKey ||
    (typeof process !== 'undefined' ? process.env?.GEMINI_API_KEY : '') ||
    DEFAULT_BUILT_IN_GEMINI_KEY
  ).trim();
  if (!effectiveKey) return { text: '', model: '' };

  const isVertexExpress = effectiveKey.startsWith('AQ.');
  const modelsToTry = isVertexExpress
    ? ['gemini-3-flash-preview', 'gemini-3.1-pro-preview']
    : ['gemini-2.5-flash'];

  for (const model of modelsToTry) {
    const endpoint = isVertexExpress
      ? `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${encodeURIComponent(effectiveKey)}`
      : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(effectiveKey)}`;

    const generationConfig = {
      temperature,
      maxOutputTokens,
      ...(isVertexExpress && model === 'gemini-3-flash-preview'
        ? { thinkingConfig: { thinkingBudget: 0 } }
        : {})
    };

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        ...(controller ? { signal: controller.signal } : {}),
        body: JSON.stringify({
          ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
          contents: [{ role: 'user', parts: [{ text: userText }] }],
          generationConfig
        })
      });
      if (resp.ok) {
        const data = await resp.json();
        const candidateText = (data?.candidates?.[0]?.content?.parts || [])
          .map((p) => (p && !p.thought ? (p.text || '') : ''))
          .join('')
          .trim();
        if (candidateText) {
          return { text: candidateText, model };
        }
      }
      if (resp.status < 429) break;
    } catch {
      // Try fallback model or fall through to deterministic grounded synthesis
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return { text: '', model: '' };
}

export async function parseAndAnswerQuestion(query, customArticles = [], geminiApiKey = '') {
  const cleanQuery = String(query || '').trim();
  const allArticles = mergeKbArticles(customArticles, KNOWLEDGE_BASE_ARTICLES);
  const rawTokens = tokenize(cleanQuery);
  const stopWords = new Set(['the', 'is', 'at', 'which', 'on', 'in', 'for', 'to', 'of', 'and', 'or', 'what', 'how', 'when', 'where', 'who', 'why', 'do', 'does', 'can', 'my', 'our', 'we', 'are', 'be', 'if', 'an', 'as', 'preston', 'regarding', 'about', 'tell', 'me']);
  const meaningfulTokens = rawTokens.filter((t) => !stopWords.has(t));
  const stemSet = new Set(meaningfulTokens);
  for (const t of meaningfulTokens) {
    if (t.length > 4 && t.endsWith('s')) stemSet.add(t.slice(0, -1));
    else if (t.length > 3) stemSet.add(`${t}s`);
  }
  const searchTokens = expandTokens(meaningfulTokens.length ? meaningfulTokens : rawTokens);
  const intent = detectIntent(cleanQuery);
  const qLower = cleanQuery.toLowerCase();

  const scored = allArticles.map((article) => {
    let score = 0;
    const titleLower = article.title.toLowerCase();
    const titleWords = new Set(tokenize(titleLower));
    const summaryLower = (article.summary || '').toLowerCase();
    const contentLower = (article.content || '').toLowerCase();
    const directLower = (article.directAnswer || '').toLowerCase();
    const articleCats = normalizeKbCategories(article.categories ?? article.category);
    const categoriesLower = articleCats.join(' ').toLowerCase();
    const tagsLower = (article.tags || []).map((t) => t.toLowerCase());
    const attachmentsLower = (article.attachments || [])
      .map((f) => `${f.fileName || ''} ${f.textExcerpt || ''}`)
      .join(' ')
      .toLowerCase();

    for (const tag of tagsLower) {
      if (qLower.includes(tag)) score += 18;
    }
    for (const token of searchTokens) {
      const isOriginalOrStem = stemSet.has(token);
      const weight = meaningfulTokens.includes(token) ? 1.0 : (isOriginalOrStem ? 0.95 : 0.55);
      if (titleWords.has(token)) score += 19 * weight;
      else if (titleLower.includes(token)) score += 11 * weight;
      if (tagsLower.some((tg) => tg.includes(token))) score += 9 * weight;
      if (categoriesLower.includes(token)) score += 6 * weight;
      if (directLower.includes(token)) score += 6 * weight;
      if (summaryLower.includes(token)) score += 5 * weight;
      if (attachmentsLower.includes(token)) score += 7 * weight;
      if (contentLower.includes(token)) score += 3 * weight;
    }

    // Phrase bigrams boost
    for (let i = 0; i < meaningfulTokens.length - 1; i++) {
      const bigram = `${meaningfulTokens[i]} ${meaningfulTokens[i + 1]}`;
      if (titleLower.includes(bigram) || tagsLower.includes(bigram)) score += 24;
      else if (contentLower.includes(bigram) || attachmentsLower.includes(bigram)) score += 12;
    }

    const updatedMs = new Date(resolveKbDateIso(article)).getTime() || 0;
    return { article, score, updatedMs };
  });

  scored.sort((a, b) => b.score - a.score || b.updatedMs - a.updatedMs);
  const topMatches = scored.filter((s) => s.score > 0).slice(0, 4);
  const primary = topMatches[0]?.article || allArticles[0] || KNOWLEDGE_BASE_ARTICLES[0];
  const supporting = topMatches.slice(1).map((m) => m.article);
  const primaryDateIso = resolveKbDateIso(primary);
  const primaryDateLabel = formatKbDateLabel(primary);
  const primaryAttachments = Array.isArray(primary.attachments) ? primary.attachments : [];

  let conciseAnswer = '';
  let synthesizedAnswer = '';
  let usedModel = 'pag-grounded-nlp';
  let isGeminiAnswer = false;

  const contextSourceArticles = topMatches.length
    ? topMatches.map((m) => m.article)
    : allArticles.slice(0, 6);
  const contextDocs = contextSourceArticles
    .map((a, idx) => {
      const attNote = Array.isArray(a.attachments) && a.attachments.length
        ? `\nAttached Files (${a.attachments.length}): ${a.attachments.map((f) => `${f.fileName}${f.textExcerpt ? ` — ${f.textExcerpt.slice(0, 300)}` : ''}`).join(' | ')}`
        : '';
      return `[Entry ${idx + 1}: ${a.title} (${a.source}) | Uploaded / Last Updated: ${formatKbDateLabel(a)}]\nDirect Summary: ${a.directAnswer}\nDetails:\n${a.content}${attNote}`;
    })
    .join('\n\n---\n\n');

  const geminiRes = await callPrestonGeminiText({
    apiKey: geminiApiKey,
    systemText:
      'You are the Preston Automotive Group Knowledge Base Assistant. Answer the user\'s natural-language question in 3 sentences or less using ONLY the provided Preston Knowledge Base entries. Be direct, specific, and accurate—include exact URLs, mobile codes, step numbers, or active unit/stock numbers from the matching entry when relevant, preferring the most recently updated entry if rules overlap. Write a single plain-English paragraph of 1 to 3 sentences with NO bullet lists and NO headings.',
    userText: `Question: "${cleanQuery}"\n\nPreston Knowledge Base Entries:\n${contextDocs}`,
    temperature: 0.15,
    maxOutputTokens: 300
  });

  if (geminiRes.text) {
    conciseAnswer = enforceMaxThreeSentences(geminiRes.text);
    usedModel = geminiRes.model;
    isGeminiAnswer = true;
    synthesizedAnswer = conciseAnswer.includes(primaryDateLabel)
      ? conciseAnswer
      : `${conciseAnswer}\n\n**Source:** *${primary.title}* — **Uploaded / Updated:** ${primaryDateLabel}`;
  }

  if (!conciseAnswer) {
    if (topMatches.length === 0) {
      conciseAnswer = enforceMaxThreeSentences(
        'Log into CDK Modern Retail CRM at launch.cdkunify.com (or enter "Unify" in the mobile app) and follow the 12 Steps to the Sale, pushing to AutoFi and handing trade keys to a desk manager at Step 3. State your recorded-line disclosure at the start of every phone call, and reach out to your Culture Mentor or Direct Supervisor if you need store-specific help.'
      );
    } else {
      conciseAnswer = enforceMaxThreeSentences(primary.directAnswer || primary.summary || '');
    }
    const secondaryNote = supporting.length
      ? `\n\n**Related Preston Guides:** ${supporting.map((s) => `*${s.title}* (${normalizeKbCategories(s.categories ?? s.category).join(' • ')} • Updated ${formatKbDateLabel(s)})`).join(' • ')}`
      : '';
    const filesNote = primaryAttachments.length
      ? `\n\n**Attached Files (${primaryAttachments.length}):** ${primaryAttachments.map((f) => `\`${f.fileName}\` (${f.sizeLabel || formatFileSizeLabel(f.sizeBytes)})`).join(', ')}`
      : '';
    synthesizedAnswer = `${conciseAnswer}\n\n**Source:** *${primary.title}* — \`${primary.source}\` • **Uploaded / Updated:** ${primaryDateLabel}${filesNote}${secondaryNote}`;
  }

  const matchedEntries = (topMatches.length ? topMatches : [{ article: primary, score: 1 }]).map(({ article, score }) => {
    const artCats = normalizeKbCategories(article.categories ?? article.category);
    const artDateIso = resolveKbDateIso(article);
    const artDateLabel = formatKbDateLabel(article);
    const artAtts = Array.isArray(article.attachments) ? article.attachments : [];
    return {
      id: article.id,
      title: article.title,
      category: artCats.join(' • '),
      categories: artCats,
      summary: article.summary || '',
      directAnswer: article.directAnswer || '',
      content: article.content || '',
      source: article.source,
      tags: Array.isArray(article.tags) ? article.tags : [],
      uploadedAt: article.uploadedAt || article.createdAt || artDateIso,
      updatedAt: artDateIso,
      uploadedDateLabel: artDateLabel,
      attachments: artAtts,
      attachmentCount: artAtts.length,
      relevanceScore: Math.min(99, Math.max(62, Math.round(score * 1.8)))
    };
  });

  const primaryCats = normalizeKbCategories(primary.categories ?? primary.category);
  return {
    query: cleanQuery,
    intent,
    understoodKeywords: meaningfulTokens.slice(0, 8),
    engine: usedModel,
    isGeminiAnswer,
    conciseAnswer,
    answer: synthesizedAnswer,
    uploadedAt: primary.uploadedAt || primary.createdAt || primaryDateIso,
    updatedAt: primaryDateIso,
    uploadedDateLabel: primaryDateLabel,
    attachments: primaryAttachments,
    primaryArticle: {
      id: primary.id,
      title: primary.title,
      category: primaryCats.join(' • '),
      categories: primaryCats,
      summary: primary.summary || '',
      directAnswer: primary.directAnswer || '',
      source: primary.source,
      uploadedAt: primary.uploadedAt || primary.createdAt || primaryDateIso,
      updatedAt: primaryDateIso,
      uploadedDateLabel: primaryDateLabel,
      attachments: primaryAttachments,
      attachmentCount: primaryAttachments.length,
      content: primary.content
    },
    matchedArticles: matchedEntries,
    citations: matchedEntries
  };
}
