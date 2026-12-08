import crypto from 'node:crypto';
import { hashPassword } from './db.mjs';

function daysAgoDateStr(daysAgo) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

export function seedInitialData(onboardingDb) {
  const rawDb = onboardingDb.db;

  const adminName = String(process.env.INITIAL_ADMIN_NAME || 'Obi Onyeador').trim();
  const adminEmail = String(process.env.INITIAL_ADMIN_EMAIL || 'oonyeador@prestonmotor.com').trim().toLowerCase();
  const adminEmpNo = String(process.env.INITIAL_ADMIN_EMPLOYEE_NUMBER || '8886').trim();
  const adminPhone = String(process.env.INITIAL_ADMIN_PHONE || '').trim();
  const configuredAdminPw = String(process.env.INITIAL_ADMIN_PASSWORD || '').trim();

  const existingByEmpOrEmail =
    rawDb.prepare('SELECT * FROM users WHERE lower(employee_number) = lower(?) OR lower(email) = lower(?) LIMIT 1').get(adminEmpNo, adminEmail) ||
    rawDb.prepare("SELECT * FROM users WHERE role_type = 'admin' LIMIT 1").get();

  if (existingByEmpOrEmail) {
    let existingMetrics = {};
    try {
      existingMetrics = JSON.parse(existingByEmpOrEmail.metrics_json || '{}');
    } catch {
      existingMetrics = {};
    }
    if (configuredAdminPw && !existingMetrics.manualPasswordOverride) {
      rawDb.prepare(`
        UPDATE users
        SET name = ?, employee_number = ?, password_hash = ?, phone = COALESCE(NULLIF(?, ''), phone),
            role_type = 'admin', status = 'active', onboarding_completed = 1, updated_at = ?
        WHERE id = ?
      `).run(
        adminName,
        adminEmpNo,
        hashPassword(configuredAdminPw),
        adminPhone,
        new Date().toISOString(),
        existingByEmpOrEmail.id
      );
    }
    return;
  }

  const generatedAdminPw = !configuredAdminPw;
  const adminPassword =
    configuredAdminPw ||
    crypto.randomBytes(12).toString('base64url');

  if (generatedAdminPw && process.env.NODE_ENV !== 'test') {
    console.log(
      `[Bootstrap] Initialized admin (${adminEmail}, Emp #${adminEmpNo}) with one-time password: ${adminPassword}`
    );
  }

  const seedDemoCohort = String(process.env.SEED_DEMO_COHORT ?? 'true').toLowerCase() !== 'false';
  const demoManagerPw =
    String(process.env.DEMO_MANAGER_PASSWORD || '').trim() ||
    crypto.randomBytes(12).toString('base64url');
  const demoEmployeePw =
    String(process.env.DEMO_EMPLOYEE_PASSWORD || '').trim() ||
    crypto.randomBytes(12).toString('base64url');

  const now = new Date().toISOString();

  const provisionedFull = (empNo, email) => JSON.stringify({
    crm: { label: 'CDK Modern Retail CRM & VinSolutions', status: 'Provisioned', username: email, loginUrl: 'https://launch.cdkunify.com' },
    dms: { label: 'CDK Drive / Dealertrack / AutoFi', status: 'Provisioned', username: `PAG-${empNo}`, loginUrl: 'https://www.dealertrack.com' },
    dialer: { label: 'PAG Cloud Sales Dialer', status: 'Active', extension: `x${empNo}` },
    callRecording: { label: 'Recorded-Line Quality Assurance', status: 'Active (MD/DE Two-Party Disclosure Enabled)' }
  });

  const insertUser = rawDb.prepare(`
    INSERT INTO users (
      id, name, email, employee_number, password_hash, phone, two_factor_enabled,
      role_type, job_role, location, start_date, sold_cars_before, sold_where, sold_at_preston_before,
      supervisor_name, supervisor_email, assigned_mentor_name, assigned_mentor_email,
      manager_welcome_sent, status, onboarding_completed, system_access_json, metrics_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // 1. Bootstrap Super Admin (configured via .env)
  const adminId = crypto.randomUUID();
  insertUser.run(
    adminId,
    adminName,
    adminEmail,
    adminEmpNo,
    hashPassword(adminPassword),
    adminPhone,
    1,
    'admin',
    'Chief AI Officer & Platform Admin',
    'Preston Hyundai of Millsboro',
    '2024-05-15',
    1,
    'Boulevard Lincoln & Preston Hyundai of Millsboro',
    1,
    'PAG Executive Leadership',
    'leadership@prestonmotor.com',
    'Executive Peer Group',
    'leadership@prestonmotor.com',
    1,
    'active',
    1,
    provisionedFull(adminEmpNo, adminEmail),
    JSON.stringify({ certifications: ['Google AI Professional', 'Data Management Certified', 'Lincoln Luxury Specialist'], monthlyUnits: 18, exited: false }),
    now,
    now
  );

  if (!seedDemoCohort) return;

  // 2. Store Manager: Theresa Whalen
  const theresaId = crypto.randomUUID();
  insertUser.run(
    theresaId,
    'Theresa Whalen',
    'twhalen@prestonmotor.com',
    '4102',
    hashPassword(demoManagerPw),
    '(302) 555-4102',
    1,
    'manager',
    'Sales Manager',
    'Preston Hyundai of Millsboro',
    '2021-03-10',
    1,
    'Preston Automotive Group',
    1,
    'PAG Executive Leadership',
    'leadership@prestonmotor.com',
    adminName,
    adminEmail,
    1,
    'active',
    1,
    provisionedFull('4102', 'twhalen@prestonmotor.com'),
    JSON.stringify({ certifications: ['Hyundai Sales Leadership', 'CDK Unify Manager'], exited: false }),
    now,
    now
  );

  // 3. Two Pre-Registered New Employees (status = 'pending_claim' — ready for "I am a New Employee" Login Flow!)
  onboardingDb.createPreRegisteredEmployee({
    name: 'Alex Rivera',
    email: 'alex.rivera@prestonmotor.com',
    employeeNumber: '9201',
    assignedMentorName: 'Theresa Whalen',
    assignedMentorEmail: 'twhalen@prestonmotor.com',
    location: 'Preston Hyundai of Millsboro',
    jobRole: 'Sales Consultant',
    supervisorName: 'Theresa Whalen',
    supervisorEmail: 'twhalen@prestonmotor.com',
    phone: '(302) 555-9201'
  });

  onboardingDb.createPreRegisteredEmployee({
    name: 'Morgan Blake',
    email: 'morgan.blake@prestonmotor.com',
    employeeNumber: '9202',
    assignedMentorName: 'Theresa Whalen',
    assignedMentorEmail: 'twhalen@prestonmotor.com',
    location: 'Boulevard Lincoln',
    jobRole: 'Luxury Specialist',
    supervisorName: 'Marcus Vance',
    supervisorEmail: 'mvance@prestonmotor.com',
    phone: '(302) 555-9202'
  });

  // 4. Active Cohort Employees Across Lifecycle Milestones
  const activeSeeds = [
    {
      name: 'Kayla Bennett',
      email: 'kayla.bennett@prestonmotor.com',
      empNo: '9088',
      phone: '(302) 555-9088',
      role: 'Sales Consultant',
      location: 'Preston Hyundai of Millsboro',
      daysAgo: 68,
      soldBefore: 0,
      soldWhere: '',
      prestonAlumni: 0,
      supervisor: 'Theresa Whalen',
      supEmail: 'twhalen@prestonmotor.com',
      mentor: 'Theresa Whalen',
      mentorEmail: 'twhalen@prestonmotor.com',
      welcomeSent: 1,
      metrics: {
        timeToFirstSaleDays: 7,
        monthlyUnits: 13,
        callOffsLast30d: 0,
        shiftSwapsLast30d: 1,
        trainingVelocityDelta: 12,
        certifications: ['Hyundai Brand Certified', 'CDK University 6560-6561'],
        exited: false
      },
      completedMods: ['mod-crm-training', 'mod-call-disclosures', 'mod-product-walkarounds', 'mod-deal-shadowing', 'mod-fi-referrals'],
      completeCheckIns: ['week_1', 'day_30']
    },
    {
      name: 'Devin Carter',
      email: 'devin.carter@prestonmotor.com',
      empNo: '9104',
      phone: '(302) 555-9104',
      role: 'Sales Consultant',
      location: 'Boulevard Ford of Millsboro',
      daysAgo: 38,
      soldBefore: 1,
      soldWhere: 'Independent Used Auto (Dover, DE)',
      prestonAlumni: 0,
      supervisor: 'David Wilson',
      supEmail: 'dwilson@prestonmotor.com',
      mentor: 'Kayla Bennett',
      mentorEmail: 'kayla.bennett@prestonmotor.com',
      welcomeSent: 0,
      metrics: {
        timeToFirstSaleDays: 16,
        monthlyUnits: 4.5,
        callOffsLast30d: 2,
        shiftSwapsLast30d: 3,
        trainingVelocityDelta: -35,
        certifications: [],
        exited: false
      },
      completedMods: ['mod-crm-training'],
      completeCheckIns: ['week_1']
    },
    {
      name: 'Liam O\'Connor',
      email: 'liam.oconnor@prestonmotor.com',
      empNo: '9045',
      phone: '(302) 555-9045',
      role: 'Luxury Specialist',
      location: 'Boulevard Lincoln',
      daysAgo: 182,
      soldBefore: 1,
      soldWhere: 'Preston Ford (Autoplex)',
      prestonAlumni: 1,
      supervisor: 'Marcus Vance',
      supEmail: 'mvance@prestonmotor.com',
      mentor: 'Theresa Whalen',
      mentorEmail: 'twhalen@prestonmotor.com',
      welcomeSent: 1,
      metrics: {
        timeToFirstSaleDays: 5,
        monthlyUnits: 16.5,
        callOffsLast30d: 0,
        shiftSwapsLast30d: 0,
        trainingVelocityDelta: 15,
        certifications: ['Lincoln Black Label Ambassador', 'BlueCruise Specialist', 'CDK CRM Video Certified'],
        exited: false
      },
      completedMods: ['mod-crm-training', 'mod-call-disclosures', 'mod-product-walkarounds', 'mod-deal-shadowing', 'mod-fi-referrals', 'mod-csi-expectations'],
      completeCheckIns: ['week_1', 'day_30', 'day_60', 'day_90', 'day_120']
    },
    {
      name: 'Brianna Hayes',
      email: 'brianna.hayes@prestonmotor.com',
      empNo: '8970',
      phone: '(410) 555-8970',
      role: 'Sales Consultant',
      location: 'Preston Ford (Autoplex)',
      daysAgo: 366,
      soldBefore: 0,
      soldWhere: '',
      prestonAlumni: 0,
      supervisor: 'Brian Summers',
      supEmail: 'bsummers@prestonmotor.com',
      mentor: 'Theresa Whalen',
      mentorEmail: 'twhalen@prestonmotor.com',
      welcomeSent: 1,
      metrics: {
        timeToFirstSaleDays: 8,
        monthlyUnits: 18,
        callOffsLast30d: 0,
        shiftSwapsLast30d: 0,
        trainingVelocityDelta: 10,
        certifications: ['Ford Master Certified', 'PAG Certified Culture Mentor', 'AutoFi Desk Pro'],
        exited: false
      },
      completedMods: ['mod-crm-training', 'mod-call-disclosures', 'mod-product-walkarounds', 'mod-deal-shadowing', 'mod-fi-referrals', 'mod-csi-expectations'],
      completeCheckIns: ['week_1', 'day_30', 'day_60', 'day_90', 'day_120', 'day_180']
    },
    {
      name: 'Tyler Reed',
      email: 'tyler.reed@prestonmotor.com',
      empNo: '9130',
      phone: '(302) 555-9130',
      role: 'Technician / Apprentice',
      location: 'Preston Chrysler Dodge Jeep RAM',
      daysAgo: 66,
      soldBefore: 0,
      soldWhere: '',
      prestonAlumni: 0,
      supervisor: 'Ryan Keller',
      supEmail: 'rkeller@prestonmotor.com',
      mentor: 'Brianna Hayes',
      mentorEmail: 'brianna.hayes@prestonmotor.com',
      welcomeSent: 1,
      metrics: {
        timeToFirstSaleDays: null,
        timeToFirstBilledHourDays: 9,
        monthlyUnits: 0,
        callOffsLast30d: 3,
        shiftSwapsLast30d: 4,
        trainingVelocityDelta: -42,
        certifications: ['Shop Lift Safety'],
        exited: false
      },
      completedMods: ['mod-crm-training'],
      completeCheckIns: ['week_1', 'day_30']
    },
    // Historical exited records to power Manager-Level Exit Rollups
    {
      name: 'Noah Alvarez (Exited)',
      email: 'noah.alvarez.alumni@prestonmotor.com',
      empNo: '9012',
      phone: '(302) 555-9012',
      role: 'Sales Consultant',
      location: 'Preston Chrysler Dodge Jeep RAM',
      daysAgo: 140,
      soldBefore: 0,
      soldWhere: '',
      prestonAlumni: 0,
      supervisor: 'Ryan Keller',
      supEmail: 'rkeller@prestonmotor.com',
      mentor: 'Brianna Hayes',
      mentorEmail: 'brianna.hayes@prestonmotor.com',
      welcomeSent: 1,
      metrics: {
        exited: true,
        daysEmployedAtExit: 52,
        exitReason: 'Scheduling friction & missed 30-day check-in'
      },
      completedMods: [],
      completeCheckIns: []
    },
    {
      name: 'Chloe Summers (Exited)',
      email: 'chloe.summers.alumni@prestonmotor.com',
      empNo: '9029',
      phone: '(302) 555-9029',
      role: 'BDC Representative',
      location: 'Preston Chrysler Dodge Jeep RAM',
      daysAgo: 115,
      soldBefore: 0,
      soldWhere: '',
      prestonAlumni: 0,
      supervisor: 'Ryan Keller',
      supEmail: 'rkeller@prestonmotor.com',
      mentor: 'Brianna Hayes',
      mentorEmail: 'brianna.hayes@prestonmotor.com',
      welcomeSent: 1,
      metrics: {
        exited: true,
        daysEmployedAtExit: 74,
        exitReason: 'Role confusion on BDC transfer rules'
      },
      completedMods: [],
      completeCheckIns: []
    }
  ];

  const createdEmpMap = {};

  for (const s of activeSeeds) {
    const uid = crypto.randomUUID();
    const startDate = daysAgoDateStr(s.daysAgo);
    const empHash = s.metrics.exited
      ? ''
      : hashPassword(demoEmployeePw);
    insertUser.run(
      uid,
      s.name,
      s.email,
      s.empNo,
      empHash,
      s.phone,
      1,
      'employee',
      s.role,
      s.location,
      startDate,
      s.soldBefore,
      s.soldWhere,
      s.prestonAlumni,
      s.supervisor,
      s.supEmail,
      s.mentor,
      s.mentorEmail,
      s.welcomeSent,
      'active',
      1,
      provisionedFull(s.empNo, s.email),
      JSON.stringify(s.metrics),
      now,
      now
    );

    createdEmpMap[s.empNo] = onboardingDb.sanitizeUser(onboardingDb.getUserById(uid));

    if (!s.metrics.exited) {
      onboardingDb.ensureMilestoneSchedule(uid, s.name, s.location, s.supervisor, startDate);
      for (const modId of s.completedMods) {
        onboardingDb.updateModuleProgress(uid, {
          moduleId: modId,
          completedSteps: [0, 1, 2],
          completed: true,
          quizScore: 100
        });
      }
      const userCheckIns = onboardingDb.getUserCheckIns(uid);
      for (const ci of userCheckIns) {
        if (s.completeCheckIns.includes(ci.milestoneType)) {
          const stayData = ci.milestoneType === 'day_60' || ci.milestoneType === 'day_90'
            ? {
                schedulingFriction: 'Satisfied with rotating Saturday schedule',
                payClarity: 'Clear on 25% front gross and $200 mini voucher',
                roleClarity: 'Confident in 12-Step AutoFi process',
                retentionRisk: 'Low',
                actionPlan: 'Enrolled in Lincoln Black Label certification'
              }
            : null;
          onboardingDb.completeCheckIn(ci.id, {
            notes: 'Completed structured 1-on-1 review; strong engagement and CRM hygiene.',
            stayInterview: stayData
          });
        }
      }
    }
  }

  // 5. Seed realistic Search History & AI Coaching Sessions for Admin Inspection
  const kayla = createdEmpMap['9088'];
  const devin = createdEmpMap['9104'];
  const liam = createdEmpMap['9045'];

  if (kayla) {
    onboardingDb.logSearch({
      user: kayla,
      query: 'How do I transfer an existing customer into my name in VinSolutions?',
      intent: 'procedural_howto',
      matchedArticleId: 'kb-vinsolutions-sop',
      matchedTitle: 'SOP: VinSolutions — Mobile App vs. Desktop Operations',
      answerPreview: 'You must log into the VinSolutions desktop website and request manager approval—never create a duplicate lead on mobile.'
    });
    onboardingDb.logSearch({
      user: kayla,
      query: 'What is our First Quality Response time limit for internet leads?',
      intent: 'policy_rule',
      matchedArticleId: 'kb-fqr-lead-followup',
      matchedTitle: 'First Quality Response (FQR < 15 Minutes) & 180-Day Follow-Up Cadence',
      answerPreview: 'Every internet lead requires a personalized First Quality Response in under 15 minutes.'
    });
    onboardingDb.saveCoachingSession({
      user: kayla,
      scenario: { id: 'rp-inbound-disclosure-price', title: 'Inbound Phone Up: Best-Price Shopper & Recorded-Line Disclosure' },
      evaluation: {
        overallScore: 91,
        openerScore: 93,
        disclosurePassed: true,
        objectionScore: 88,
        managerCoachingNote: 'Disclosure compliant. Strong Preston Hyundai greeting (93/100), uncovered CR-V trade, and locked in 4:45 PM VIP test drive.',
        strengths: ['Delivered recorded-line disclosure in opening sentence', 'Pivoted from raw price to CR-V trade & showroom appointment'],
        improvements: ['Ask whether anyone else will co-drive before hanging up']
      },
      transcript: [
        { role: 'prospect', text: 'Hi, yeah, I\'m looking at a silver Hyundai Tucson on prestonmotor.com right now. What\'s your lowest out-the-door price?' },
        { role: 'user', text: 'Thank you for calling Preston Hyundai of Millsboro! This is Kayla speaking on a recorded line. I\'d love to get you transparent out-the-door numbers on that silver Tucson SEL—are you planning to trade a vehicle so I include your tax savings, and could you stop by at 2:30 PM or 4:45 PM today?' },
        { role: 'prospect', text: '4:45 PM works great. See you then!' }
      ]
    });
  }

  if (devin) {
    onboardingDb.logSearch({
      user: devin,
      query: 'When do I take trade keys to the sales manager and push to AutoFi?',
      intent: 'policy_rule',
      matchedArticleId: 'kb-12-steps-to-sale',
      matchedTitle: 'Preston 12 Steps to the Sale: Meet & Greet, AutoFi, Trial Close & Delivery',
      answerPreview: 'Step 3 (NON-NEGOTIABLE): Push to AutoFi and bring trade keys, registration, insurance, and mileage BEFORE vehicle selection.'
    });
    onboardingDb.logSearch({
      user: devin,
      query: 'What if the dealership internet goes out while I have a customer?',
      intent: 'procedural_howto',
      matchedArticleId: 'kb-no-internet-sop',
      matchedTitle: 'SOP: No Internet at the Dealership — Mobile Hotspot & Tethering Continuity',
      answerPreview: 'Use mobile CRM over cellular and tether your smartphone to your desk PC via USB or Wi-Fi hotspot.'
    });
    onboardingDb.saveCoachingSession({
      user: devin,
      scenario: { id: 'rp-inbound-disclosure-price', title: 'Inbound Phone Up: Best-Price Shopper & Recorded-Line Disclosure' },
      evaluation: {
        overallScore: 54,
        openerScore: 58,
        disclosurePassed: false,
        objectionScore: 62,
        managerCoachingNote: 'Missed mandatory recorded-line call disclosure. Weak opener (58/100)—omitted store name and offered a $1,000 discount before discovery.',
        strengths: ['Polite tone when confirming vehicle was in stock'],
        improvements: [
          'CRITICAL COMPLIANCE MISS: Must state recorded-line disclosure in opening greeting',
          'State full Boulevard Ford store name at greeting',
          'Never offer floor discounts before Needs Assessment & AutoFi desking'
        ]
      },
      transcript: [
        { role: 'prospect', text: 'What\'s your lowest out-the-door cash price if I buy this week?' },
        { role: 'user', text: 'Hey, yeah it\'s here on the lot, if you come in today I can probably knock $1,000 off for you.' },
        { role: 'prospect', text: 'Hmm, let me think about it and call back.' }
      ]
    });
  }

  if (liam) {
    onboardingDb.logSearch({
      user: liam,
      query: 'What is new on the 2027 Lincoln Nautilus Premiere and Black Label?',
      intent: 'product_inventory',
      matchedArticleId: 'kb-2027-lincoln-nautilus',
      matchedTitle: '2027 Lincoln Nautilus Product Guide & Dealer Locate / Walk-Around Highlights',
      answerPreview: 'Premiere series updated to 100A/101A, redesigned front seats on all trims, Lincoln Rejuvenate, BlueCruise, and new Renew Package.'
    });
  }

  // 6. Official Preston Company Announcements
  onboardingDb.createAnnouncement({
    title: 'PAG 1500 Initiative: Teamwork for Community Impact',
    category: 'Culture & Community',
    locationScope: 'All Preston Locations',
    pinned: true,
    authorName: 'Obi Onyeador & Theresa Whalen',
    body: 'Our group-wide goal is connecting 1,500 Delmarva guests with vehicles while giving back! Daily morning social content drops right after morning huddle—internal competition winnings go directly to local charities supporting veterans, first responders, and youth programs (#PAG1500 #DriveForGood).'
  });
  onboardingDb.createAnnouncement({
    title: 'CDK Modern Retail CRM ("Unify") & CRM Video 6560–6562 Certification',
    category: 'Systems & CRM',
    locationScope: 'All Preston Locations',
    pinned: true,
    authorName: 'Obi Onyeador',
    body: 'All new and returning Sales Consultants: verify your desktop SSO at launch.cdkunify.com in Chrome, sign into the Modern Retail CRM mobile app under "Unify", and complete CDK University courses 6560 & 6561 so you can text personalized 60-second walk-around videos.'
  });
  onboardingDb.createAnnouncement({
    title: 'Compliance Reminder: Mandatory Two-Party Recorded-Line Disclosure & DPDPA',
    category: 'Compliance',
    locationScope: 'MD & DE Dealerships',
    pinned: false,
    authorName: 'PAG Legal & Compliance',
    body: 'Every inbound and outbound phone call must include our recorded-line disclosure within the opening greeting. Practice in the AI Role-Play Simulator before taking live BDC or showroom phone ups, and never enter customer SSNs or driver licenses into external AI tools.'
  });
}
