import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  standaloneApiRequest,
  resetStandaloneWorkspace,
  importUrlClaimFromSearch,
  buildStandaloneAnalyticsCsv,
  exportStandaloneWorkspaceJson,
  importStandaloneWorkspaceJson
} from '../web_app/engine/standalone_api.mjs';

async function runTests() {
  // 0. Default workspace initializes Admin Obi Onyeador (Employee #8886) via salted SHA-256 hash
  const defaultSeeded = await resetStandaloneWorkspace();
  const obiDefault = defaultSeeded.users.find((u) => u.employeeNumber === '8886');
  assert.ok(obiDefault, 'Default workspace includes Admin Obi Onyeador (#8886)');
  assert.equal(obiDefault.name, 'Obi Onyeador');
  assert.equal(obiDefault.roleType, 'admin');
  const metaDefault = await standaloneApiRequest('/api/meta', { method: 'GET' });
  assert.equal(metaDefault.needsAdminSetup, false);

  await resetStandaloneWorkspace({ skipDefaultAdmin: true });

  const adminTestPw = `TestAdmin1-${crypto.randomBytes(8).toString('hex')}!`;
  const empTestPw = `TestEmp1-${crypto.randomBytes(8).toString('hex')}!`;
  const resetTestPw = `TestReset1-${crypto.randomBytes(8).toString('hex')}!`;

  // 1. Uninitialized workspace reports needsAdminSetup: true
  const metaInitial = await standaloneApiRequest('/api/meta', { method: 'GET' });
  assert.equal(metaInitial.needsAdminSetup, true);
  assert.ok(metaInitial.locations.length >= 10);

  // 2. First-Time Admin Bootstrap
  const bootRes = await standaloneApiRequest('/api/auth/bootstrap-admin', {
    method: 'POST',
    body: {
      name: 'Platform Test Admin',
      employeeNumber: '8886',
      email: 'test.admin@prestonmotor.com',
      phone: '(302) 555-0100',
      password: adminTestPw
    }
  });
  assert.ok(bootRes.token);
  assert.equal(bootRes.user.roleType, 'admin');
  const adminToken = bootRes.token;

  const metaAfter = await standaloneApiRequest('/api/meta', { method: 'GET' });
  assert.equal(metaAfter.needsAdminSetup, false);

  // 3. Sign In + 2FA Verification
  const loginRes = await standaloneApiRequest('/api/auth/login', {
    method: 'POST',
    body: { email: 'test.admin@prestonmotor.com', password: adminTestPw }
  });
  assert.equal(loginRes.requires2fa, true);
  assert.ok(loginRes.outboxVerificationCode);

  const otpRes = await standaloneApiRequest('/api/auth/verify-2fa', {
    method: 'POST',
    body: { challengeId: loginRes.challengeId, code: loginRes.outboxVerificationCode }
  });
  assert.ok(otpRes.token);

  // 4. Forgot Password Recovery Flow
  const resetReq = await standaloneApiRequest('/api/auth/password-reset/request', {
    method: 'POST',
    body: { email: 'test.admin@prestonmotor.com' }
  });
  assert.equal(resetReq.ok, true);
  assert.ok(resetReq.outboxVerificationCode);

  const resetConfirm = await standaloneApiRequest('/api/auth/password-reset/confirm', {
    method: 'POST',
    body: {
      challengeId: resetReq.challengeId,
      code: resetReq.outboxVerificationCode,
      newPassword: resetTestPw
    }
  });
  assert.ok(resetConfirm.token);
  const activeAdminToken = resetConfirm.token;

  // 5. Admin Register New Employee (Mentor dropdown restricted to existing system users + registration email + cross-device claim URL)
  const overview = await standaloneApiRequest('/api/admin/overview', { method: 'GET' }, activeAdminToken);
  assert.ok(overview.mentorCandidates.length >= 5);
  const mentor = overview.mentorCandidates.find((m) => m.email === 'kayla.bennett@prestonmotor.com') || overview.mentorCandidates[0];

  const regRes = await standaloneApiRequest(
    '/api/admin/users',
    {
      method: 'POST',
      body: {
        name: 'Jordan Cross-Device',
        employeeNumber: '9455',
        email: 'jordan.cd@prestonmotor.com',
        phone: '(302) 555-9455',
        assignedMentorUserId: mentor.id,
        location: 'Preston Hyundai of Millsboro',
        jobRole: 'Sales Consultant',
        supervisorName: 'Theresa Whalen',
        webAppUrl: 'https://sending2obi-888.github.io/preston-onboarding'
      }
    },
    activeAdminToken
  );
  assert.equal(regRes.registrationEmailSent, true);
  assert.ok(regRes.activationUrl.startsWith('https://sending2obi-888.github.io/preston-onboarding/?newEmployee=1'));
  assert.ok(regRes.activationUrl.includes('&claim='));
  assert.equal(regRes.user.assignedMentorName, mentor.name);

  // 6. Simulate opening the activation link on a brand-new browser/device!
  const savedAdminWorkspace = await exportStandaloneWorkspaceJson();
  await resetStandaloneWorkspace();
  const parsedUrl = new URL(regRes.activationUrl);
  const importedClaim = await importUrlClaimFromSearch(parsedUrl.search);
  assert.equal(importedClaim.imported, true);

  const verifyClaim = await standaloneApiRequest('/api/auth/new-employee/verify', {
    method: 'POST',
    body: { email: 'jordan.cd@prestonmotor.com', employeeNumber: '9455' }
  });
  assert.equal(verifyClaim.ok, true);
  assert.equal(verifyClaim.matchedEmployee.name, 'Jordan Cross-Device');

  // Restore Admin workspace and complete Jordan's activation + 6-question onboarding wizard
  await importStandaloneWorkspaceJson(savedAdminWorkspace);
  const actRes = await standaloneApiRequest('/api/auth/new-employee/activate', {
    method: 'POST',
    body: {
      email: 'jordan.cd@prestonmotor.com',
      employeeNumber: '9455',
      phone: '(302) 555-9455',
      password: empTestPw,
      twoFactorEnabled: true
    }
  });
  assert.equal(actRes.requires2fa, true);
  const empSession = await standaloneApiRequest('/api/auth/verify-2fa', {
    method: 'POST',
    body: { challengeId: actRes.challengeId, code: actRes.outboxVerificationCode }
  });
  const empToken = empSession.token;

  const setupRes = await standaloneApiRequest(
    '/api/onboarding/setup',
    {
      method: 'POST',
      body: {
        location: 'Preston Hyundai of Millsboro',
        startDate: new Date().toISOString().slice(0, 10),
        soldCarsBefore: true,
        soldWhere: 'Preston Ford',
        soldAtPrestonBefore: true,
        jobRole: 'Sales Consultant',
        supervisorName: 'Theresa Whalen',
        supervisorEmail: 'twhalen@prestonmotor.com'
      }
    },
    empToken
  );
  assert.equal(setupRes.welcomePacketSent, true);
  assert.equal(setupRes.user.onboardingCompleted, true);
  assert.ok(setupRes.checkIns.length >= 6);

  // 7. Ask KB Natural Language Q&A + Employee KB Contribution -> Admin Approval at Top of Manager Hub
  const qaRes = await standaloneApiRequest(
    '/api/kb/ask',
    { method: 'POST', body: { query: 'When do I hand trade keys to the desk manager and push to AutoFi?' } },
    empToken
  );
  assert.equal(qaRes.primaryArticle.id, 'kb-12-steps-to-sale');

  const empKbSub = await standaloneApiRequest(
    '/api/kb/submit',
    {
      method: 'POST',
      body: {
        title: 'SOP: Saturday Overflow Guest Parking & Disclosure Reminder',
        categories: ['Sales Process', 'Product & Lot Operations', 'Compliance & Disclosures'],
        tags: 'parking, saturday, overflow',
        directAnswer: 'Keep the front 12 showroom spaces clear for arriving guests on Saturdays.'
      }
    },
    empToken
  );
  assert.equal(empKbSub.status, 'pending_approval');
  assert.equal(empKbSub.publishedImmediately, false);
  assert.equal(empKbSub.notifiedAdminCount, 1);
  assert.deepEqual(empKbSub.article.categories, [
    'Sales Process',
    'Product & Lot Operations',
    'Compliance & Disclosures'
  ]);
  assert.equal(
    empKbSub.article.category,
    'Sales Process • Product & Lot Operations • Compliance & Disclosures'
  );

  // Admin KB submission with multiple categories publishes immediately
  const adminKbSub = await standaloneApiRequest(
    '/api/kb/submit',
    {
      method: 'POST',
      body: {
        title: 'SOP: Evening KeyTrak Audit',
        categories: ['CRM & Systems', 'Product & Lot Operations'],
        tags: 'keytrak, audit',
        directAnswer: 'All demo keys must be returned to KeyTrak before 8:00 PM.'
      }
    },
    activeAdminToken
  );
  assert.equal(adminKbSub.status, 'approved');
  assert.equal(adminKbSub.publishedImmediately, true);
  assert.deepEqual(adminKbSub.article.categories, ['CRM & Systems', 'Product & Lot Operations']);

  // Manager Hub shows pending KB approval & strictly shows only User Directory employees
  const mgrHub = await standaloneApiRequest('/api/manager/hub', { method: 'GET' }, activeAdminToken);
  assert.equal(mgrHub.pendingKbApprovals.length, 1);
  assert.equal(mgrHub.pendingKbApprovals[0].id, empKbSub.article.id);

  const directoryIds = new Set(
    (await standaloneApiRequest('/api/admin/overview', { method: 'GET' }, activeAdminToken)).users.map((u) => u.id)
  );
  for (const d of mgrHub.coachingDigest) {
    assert.ok(directoryIds.has(d.userId), 'Coaching digest employee must be in User Directory');
  }

  // Approve employee KB submission
  const reviewed = await standaloneApiRequest(
    `/api/kb/submissions/${encodeURIComponent(empKbSub.article.id)}/review`,
    { method: 'POST', body: { action: 'approve' } },
    activeAdminToken
  );
  assert.equal(reviewed.pendingKbApprovalCount, 0);
  assert.ok(reviewed.articles.some((a) => a.id === empKbSub.article.id));

  // 8. AI Role-Play Coach Simulation & Analytics CSV Export + Delete Employee
  const rpTurn = await standaloneApiRequest(
    '/api/roleplay/turn',
    {
      method: 'POST',
      body: {
        scenarioId: 'rp-inbound-disclosure-price',
        messages: [],
        userMessage: 'Thank you for calling Preston Hyundai of Millsboro! This is Jordan speaking on a recorded line. Are you trading in a vehicle today, and does 2:30 PM or 4:45 PM work for a VIP test drive?',
        completeNow: true
      }
    },
    empToken
  );
  assert.equal(rpTurn.completed, true);
  assert.equal(rpTurn.evaluation.disclosurePassed, true);

  const csvText = await buildStandaloneAnalyticsCsv(activeAdminToken);
  assert.ok(csvText.includes('Employee Number,Name,Location'));
  assert.ok(csvText.includes('Devin Carter'));

  // 9. Resend Welcome Email from User Directory (both pending_claim and active users)
  const currentDirectory = (await standaloneApiRequest('/api/admin/overview', { method: 'GET' }, activeAdminToken)).users;
  const alexPending = currentDirectory.find((u) => u.email === 'alex.rivera@prestonmotor.com');
  assert.ok(alexPending);
  const resendPending = await standaloneApiRequest(
    `/api/admin/users/${encodeURIComponent(alexPending.id)}/resend-welcome`,
    {
      method: 'POST',
      body: { webAppUrl: 'https://sending2obi-888.github.io/preston-onboarding' }
    },
    activeAdminToken
  );
  assert.equal(resendPending.ok, true);
  assert.equal(resendPending.welcomeEmailResent, true);
  assert.equal(resendPending.emailType, 'new_employee_registration');
  assert.ok(resendPending.activationUrl.includes('newEmployee=1'));
  assert.ok(resendPending.activationUrl.includes('&claim='));
  assert.ok(resendPending.emailBody.includes(alexPending.employeeNumber));

  const kaylaActive = currentDirectory.find((u) => u.email === 'kayla.bennett@prestonmotor.com');
  assert.ok(kaylaActive);
  const resendActive = await standaloneApiRequest(
    `/api/admin/users/${encodeURIComponent(kaylaActive.id)}/resend-welcome`,
    {
      method: 'POST',
      body: { webAppUrl: 'https://sending2obi-888.github.io/preston-onboarding' }
    },
    activeAdminToken
  );
  assert.equal(resendActive.ok, true);
  assert.equal(resendActive.welcomeEmailResent, true);
  assert.equal(resendActive.emailType, 'welcome_packet');
  assert.ok(resendActive.emailBody.includes('https://sending2obi-888.github.io/preston-onboarding'));
  assert.ok(resendActive.emailBody.includes(`#${kaylaActive.employeeNumber}`));

  // 10. Verify Upload / Update Date on Knowledge Base & SOP Library list AND Q&A responses (e.g. "Lincoln Loaners")
  const lincolnKb = await standaloneApiRequest(
    '/api/kb/submit',
    {
      method: 'POST',
      body: {
        title: 'Lincoln Loaners',
        categories: ['Product & Lot Operations', 'Sales Process'],
        tags: 'lincoln, loaner, loaners, service',
        directAnswer: 'Current Lincoln Loaners units are s196, s415, lm26032, and lm26105. Verify valid DL, insurance, and signed loaner agreement prior to key release.'
      }
    },
    activeAdminToken
  );
  assert.equal(lincolnKb.publishedImmediately, true);
  assert.ok(lincolnKb.article.uploadedDateLabel && /[A-Z][a-z]{2} \d{1,2}, \d{4}/.test(lincolnKb.article.uploadedDateLabel));

  const kbListRes = await standaloneApiRequest('/api/kb/articles', { method: 'GET' }, empToken);
  const lincolnInList = kbListRes.articles.find((a) => a.title === 'Lincoln Loaners');
  assert.ok(lincolnInList, 'Lincoln Loaners appears in Knowledge Base & SOP Library list');
  assert.equal(lincolnInList.uploadedDateLabel, lincolnKb.article.uploadedDateLabel);

  const loanerQaRes = await standaloneApiRequest(
    '/api/kb/ask',
    { method: 'POST', body: { query: 'What do I need to know regarding Lincoln loaners?' } },
    empToken
  );
  assert.equal(loanerQaRes.primaryArticle.title, 'Lincoln Loaners');
  assert.equal(loanerQaRes.uploadedDateLabel, lincolnKb.article.uploadedDateLabel);
  assert.equal(loanerQaRes.primaryArticle.uploadedDateLabel, lincolnKb.article.uploadedDateLabel);
  assert.ok(loanerQaRes.answer.includes(lincolnKb.article.uploadedDateLabel));
  assert.ok(loanerQaRes.citations.every((c) => Boolean(c.uploadedDateLabel)));

  // 11. Verify Skip-Login (Zero-Auth) Immediate KB Sync + Suggest Edits + Unified Admin Alerts
  const guestKbRes = await standaloneApiRequest('/api/kb/articles', { method: 'GET' }, '');
  assert.ok(guestKbRes.articles.some((a) => a.title === 'Lincoln Loaners'), 'Skip-Login guest immediately sees newly added Lincoln Loaners entry without logging in');

  const guestQaRes = await standaloneApiRequest(
    '/api/kb/ask',
    { method: 'POST', body: { query: 'Tell me about Lincoln loaners' } },
    ''
  );
  assert.equal(guestQaRes.primaryArticle.title, 'Lincoln Loaners', 'Skip-Login guest can ask natural-language Q&A without authentication');

  // Guest suggests an edit to "Lincoln Loaners" & signed-in employee suggests an edit to a built-in SOP
  const guestEditRes = await standaloneApiRequest(
    `/api/kb/articles/${encodeURIComponent(lincolnInList.id)}/suggest-edit`,
    {
      method: 'POST',
      body: {
        proposedTitle: 'Lincoln Loaners',
        proposedCategories: ['Product & Lot Operations', 'Sales Process'],
        proposedTags: 'lincoln, loaner, loaners, lm26999',
        proposedDirectAnswer: 'Current Lincoln Loaners units are s196, s415, lm26032, lm26105, and lm26999. Verify valid DL, insurance, and signed loaner agreement prior to key release.',
        reason: 'Added new Lincoln loaner unit lm26999 to fleet.',
        guestName: 'Service Lane Advisor'
      }
    },
    ''
  );
  assert.equal(guestEditRes.ok, true);
  assert.equal(guestEditRes.suggestion.status, 'pending');

  const sopEditRes = await standaloneApiRequest(
    '/api/kb/articles/kb-employee-handbook/suggest-edit',
    {
      method: 'POST',
      body: {
        proposedTitle: 'Preston Employee Handbook & Dress Code SOP',
        proposedCategories: ['Culture & Benefits', 'Compliance & Disclosures'],
        proposedTags: 'handbook, dress code, polo, PTO',
        proposedDirectAnswer: 'Preston branded polos or business casual attire are required Monday–Saturday; closed-toe footwear is required in all service and lot areas.',
        reason: 'Clarified Saturday polo & service lane closed-toe footwear rule.'
      }
    },
    empToken
  );
  assert.equal(sopEditRes.ok, true);

  // Admin overview exposes unified adminAlerts containing suggested edits + other admin alerts
  const adminOverviewWithEdits = await standaloneApiRequest('/api/admin/overview', { method: 'GET' }, activeAdminToken);
  assert.ok(adminOverviewWithEdits.adminAlerts, 'Admin overview includes unified adminAlerts object');
  assert.equal(adminOverviewWithEdits.adminAlerts.counts.pendingKbEditSuggestions, 2);
  assert.ok(adminOverviewWithEdits.adminAlertCount >= 2, 'Admin alert badge count reflects pending suggested edits & alerts');

  // Admin approves both suggested edits -> immediately updates KB & built-in SOP in place for zero-login search
  await standaloneApiRequest(
    `/api/kb/edit-suggestions/${encodeURIComponent(guestEditRes.suggestion.id)}/review`,
    { method: 'POST', body: { action: 'approve' } },
    activeAdminToken
  );
  const sopApproved = await standaloneApiRequest(
    `/api/kb/edit-suggestions/${encodeURIComponent(sopEditRes.suggestion.id)}/review`,
    { method: 'POST', body: { action: 'approve' } },
    activeAdminToken
  );
  assert.equal(sopApproved.adminAlerts.counts.pendingKbEditSuggestions, 0);

  const guestSyncedKb = await standaloneApiRequest('/api/kb/articles', { method: 'GET' }, '');
  const handbookMatches = guestSyncedKb.articles.filter((a) => a.id === 'kb-employee-handbook');
  assert.equal(handbookMatches.length, 1, 'Approved edit to built-in SOP overrides in place without duplicates');
  assert.equal(handbookMatches[0].title, 'Preston Employee Handbook & Dress Code SOP');

  const guestUpdatedQa = await standaloneApiRequest(
    '/api/kb/ask',
    { method: 'POST', body: { query: 'Which units are in Lincoln loaners?' } },
    ''
  );
  assert.ok(guestUpdatedQa.answer.includes('lm26999'), 'Skip-Login guest immediately receives updated answer after edit approval');

  // 12. Verify File Attachments WHILE Submitting a KB Record AND AFTER Submission (Pending, Published & Built-In SOP)
  const loanerFormB64 = Buffer.from('Lincoln Luxury Loaner Agreement Check: Verify DL, Comp/Collision Insurance, Fuel Level.', 'utf8').toString('base64');
  const pendingWithFile = await standaloneApiRequest(
    '/api/kb/submit',
    {
      method: 'POST',
      body: {
        title: 'Boulevard Lincoln Service Loaner Check-Out Sheet',
        categories: ['Product & Lot Operations', 'Compliance & Disclosures'],
        tags: 'loaner, sheet, agreement',
        directAnswer: 'Complete the Boulevard Lincoln Service Loaner Check-Out Sheet before handing keys to any service guest.',
        attachments: [
          {
            fileName: 'Lincoln_Loaner_Agreement_Checklist.txt',
            mimeType: 'text/plain',
            dataUrl: `data:text/plain;base64,${loanerFormB64}`
          }
        ]
      }
    },
    empToken
  );
  assert.equal(pendingWithFile.status, 'pending_approval');
  assert.equal(pendingWithFile.article.attachments.length, 1, 'File attached while submitting pending KB record is saved immediately');

  // Employee attaches a SECOND file AFTER the record has already been submitted (while still pending!)
  const walkaroundImgB64 = Buffer.from('PNG_IMAGE_BYTES_PLACEHOLDER_FOR_LOANER_DIAGRAM', 'utf8').toString('base64');
  const addedAfterSubmitPending = await standaloneApiRequest(
    `/api/kb/articles/${encodeURIComponent(pendingWithFile.article.id)}/attachments`,
    {
      method: 'POST',
      body: {
        attachments: [
          {
            fileName: 'Loaner_Damage_Walkaround_Diagram.png',
            mimeType: 'image/png',
            dataUrl: `data:image/png;base64,${walkaroundImgB64}`
          }
        ]
      }
    },
    empToken
  );
  assert.equal(addedAfterSubmitPending.ok, true);
  assert.equal(addedAfterSubmitPending.attachments.length, 2, 'User can add more files after record has already been submitted');

  // Admin approves the pending submission -> both files immediately appear in zero-login KB & Q&A!
  const approvedWithFiles = await standaloneApiRequest(
    `/api/kb/submissions/${encodeURIComponent(pendingWithFile.article.id)}/review`,
    { method: 'POST', body: { action: 'approve' } },
    activeAdminToken
  );
  assert.equal(approvedWithFiles.reviewed.attachments.length, 2);

  // User ALSO adds a file AFTER the record is already published AND to a built-in baseline SOP
  const postPublishAdd = await standaloneApiRequest(
    `/api/kb/articles/${encodeURIComponent(pendingWithFile.article.id)}/attachments`,
    {
      method: 'POST',
      body: {
        attachments: [
          {
            fileName: 'Weekend_Loaner_Return_Policy.pdf',
            mimeType: 'application/pdf',
            dataUrl: `data:application/pdf;base64,${Buffer.from('%PDF-1.4 Weekend Return Rules', 'utf8').toString('base64')}`
          }
        ]
      }
    },
    empToken
  );
  assert.equal(postPublishAdd.article.attachments.length, 3, 'Published KB record immediately reflects newly added file');

  const sopFileAdd = await standaloneApiRequest(
    '/api/kb/articles/kb-12-steps-to-sale/attachments',
    {
      method: 'POST',
      body: {
        guestName: 'Showroom Closer',
        attachments: [
          {
            fileName: '12_Steps_Desk_Reference_Card.pdf',
            mimeType: 'application/pdf',
            dataUrl: `data:application/pdf;base64,${Buffer.from('%PDF-1.4 12 Steps Card', 'utf8').toString('base64')}`
          }
        ]
      }
    },
    ''
  );
  assert.equal(
    sopFileAdd.article.attachments.length,
    2,
    'Built-in SOP retains official Steps To The Sale.pdf plus newly added file'
  );

  // Fetch user-uploaded attachment payload via GET /api/kb/attachments/:id
  const fetchedAtt = await standaloneApiRequest(
    `/api/kb/attachments/${encodeURIComponent(postPublishAdd.addedAttachments[0].id)}?format=json`,
    { method: 'GET' },
    ''
  );
  assert.equal(fetchedAtt.ok, true);
  assert.equal(fetchedAtt.attachment.fileName, 'Weekend_Loaner_Return_Policy.pdf');
  assert.ok(fetchedAtt.attachment.dataUrl.startsWith('data:application/pdf;base64,'));

  // Fetch & download official built-in files associated with Knowledge Base records (PDF & CSV)
  const fetchedBuiltInPdf = await standaloneApiRequest(
    '/api/kb/attachments/kb-seed-att-steps-to-sale?format=json',
    { method: 'GET' },
    ''
  );
  assert.equal(fetchedBuiltInPdf.ok, true);
  assert.equal(fetchedBuiltInPdf.attachment.fileName, 'Steps To The Sale.pdf');
  assert.ok(fetchedBuiltInPdf.attachment.dataUrl.startsWith('data:application/pdf;base64,'));

  const fetchedLoanerCsv = await standaloneApiRequest(
    '/api/kb/attachments/kb-seed-att-lincoln-loaners-csv?format=json',
    { method: 'GET' },
    ''
  );
  assert.equal(fetchedLoanerCsv.ok, true);
  assert.equal(fetchedLoanerCsv.attachment.fileName, 'Lincoln Loaner Vehicles Stock Numbers.csv');
  assert.ok(fetchedLoanerCsv.attachment.dataUrl.startsWith('data:text/csv;base64,'));

  // Delete Devin Carter and confirm removal from User Directory AND Manager Hub
  const devin = overview.users.find((u) => u.email === 'devin.carter@prestonmotor.com');
  assert.ok(devin);
  const delRes = await standaloneApiRequest(
    `/api/admin/users/${encodeURIComponent(devin.id)}`,
    { method: 'DELETE' },
    activeAdminToken
  );
  assert.equal(delRes.ok, true);
  assert.ok(!delRes.users.some((u) => u.id === devin.id));
  assert.ok(!delRes.managerHub.coachingDigest.some((d) => d.userId === devin.id));

  // Verify "Test Account" first-time New Hire flow:
  // 1) Admin registers "Test Account"
  // 2) New Hire enters username "Test Account" + "#9876" -> sends email with ?createPassword=1 browser link
  // 3) Browser opens ?createPassword=1 link (even on a separate device/browser via claim), creates password, and returns mobileReturnUrl + directs back to Sign In
  // 4) New Hire signs in using username "Test Account" + newly created credential!
  const testAccountPw = `PAG1-${crypto.randomBytes(8).toString('hex')}!`;
  const testAcctReg = await standaloneApiRequest(
    '/api/admin/users',
    {
      method: 'POST',
      body: {
        name: 'Test Account',
        employeeNumber: '9876',
        email: 'test.account@prestonmotor.com',
        phone: '',
        location: 'Preston Hyundai of Millsboro',
        jobRole: 'Sales Consultant',
        supervisorName: 'Theresa Whalen',
        webAppUrl: 'https://sending2obi-888.github.io/preston-onboarding'
      }
    },
    activeAdminToken
  );
  assert.equal(testAcctReg.user.name, 'Test Account');

  const firstTimeVerify = await standaloneApiRequest('/api/auth/new-employee/verify', {
    method: 'POST',
    body: {
      identifier: 'Test Account',
      email: 'Test Account',
      employeeNumber: '#9876',
      source: 'mobile',
      webAppUrl: 'https://sending2obi-888.github.io/preston-onboarding',
      sendPasswordEmail: true
    }
  });
  assert.equal(firstTimeVerify.ok, true);
  assert.equal(firstTimeVerify.passwordEmailSent, true);
  assert.equal(firstTimeVerify.matchedEmployee.name, 'Test Account');
  assert.ok(firstTimeVerify.passwordSetupUrl.includes('createPassword=1&source=mobile'));
  assert.ok(firstTimeVerify.passwordSetupUrl.includes('&claim='));

  // Simulate opening the emailed ?createPassword=1 link on an external mobile browser with separate storage
  const adminSnapBeforeBrowser = await exportStandaloneWorkspaceJson();
  await resetStandaloneWorkspace();
  const setupUrlObj = new URL(firstTimeVerify.passwordSetupUrl);
  await importUrlClaimFromSearch(setupUrlObj.search);

  const browserVerifyNoResend = await standaloneApiRequest('/api/auth/new-employee/verify', {
    method: 'POST',
    body: {
      identifier: setupUrlObj.searchParams.get('email'),
      email: setupUrlObj.searchParams.get('email'),
      employeeNumber: setupUrlObj.searchParams.get('empNo'),
      claim: setupUrlObj.searchParams.get('claim'),
      source: 'mobile',
      sendPasswordEmail: false
    }
  });
  assert.equal(browserVerifyNoResend.ok, true);
  assert.equal(browserVerifyNoResend.passwordEmailSent, false);
  assert.equal(browserVerifyNoResend.matchedEmployee.name, 'Test Account');

  for (const weakPw of ['Ab1!xyz', 'lowercase123!', 'NoNumbersHere!', 'NoSpecial1234']) {
    await assert.rejects(
      () =>
        standaloneApiRequest('/api/auth/new-employee/activate', {
          method: 'POST',
          body: {
            identifier: 'Test Account',
            email: 'test.account@prestonmotor.com',
            employeeNumber: '9876',
            password: weakPw,
            claim: setupUrlObj.searchParams.get('claim'),
            returnToLogin: true
          }
        }),
      /must contain at least 8 characters total, 1 capital letter, 1 number, and 1 special character/
    );
  }

  const browserCreatePw = await standaloneApiRequest('/api/auth/new-employee/activate', {
    method: 'POST',
    body: {
      identifier: 'Test Account',
      email: 'test.account@prestonmotor.com',
      employeeNumber: '9876',
      phone: '',
      password: testAccountPw,
      claim: setupUrlObj.searchParams.get('claim'),
      returnToLogin: true
    }
  });
  assert.equal(browserCreatePw.ok, true);
  assert.equal(browserCreatePw.passwordCreated, true);
  assert.equal(browserCreatePw.returnToLogin, true);
  assert.equal(browserCreatePw.loginUsername, 'Test Account');
  assert.ok(browserCreatePw.mobileReturnUrl.startsWith('prestononboarding://login-ready?sync='));

  // Sign in on Web App using username "Test Account" + newly created password
  const webLoginWithUsername = await standaloneApiRequest('/api/auth/login', {
    method: 'POST',
    body: {
      identifier: 'Test Account',
      email: 'Test Account',
      password: testAccountPw
    }
  });
  assert.equal(webLoginWithUsername.requires2fa, true);

  // Also verify ?sync= token syncs the newly created password back into the original device workspace!
  await importStandaloneWorkspaceJson(adminSnapBeforeBrowser);
  const mobileReturnParsed = new URL(browserCreatePw.mobileReturnUrl.replace('prestononboarding://', 'https://'));
  const syncedBack = await importUrlClaimFromSearch(mobileReturnParsed.search);
  assert.equal(syncedBack.imported, true);

  const syncedLogin = await standaloneApiRequest('/api/auth/login', {
    method: 'POST',
    body: {
      identifier: 'Test Account',
      email: 'Test Account',
      password: testAccountPw
    }
  });
  assert.equal(syncedLogin.requires2fa, true);

  // Verify Admin manual Email & Password updates in standalone GitHub Pages engine
  const freshOverview = await standaloneApiRequest('/api/admin/overview', { method: 'GET' }, activeAdminToken);
  const syncedTestUser = freshOverview.users.find((u) => u.employeeNumber === '9876');
  const otherExistingUser = freshOverview.users.find((u) => u.id !== syncedTestUser.id);
  assert.ok(syncedTestUser && otherExistingUser);

  await assert.rejects(
    () =>
      standaloneApiRequest(
        `/api/admin/users/${encodeURIComponent(syncedTestUser.id)}`,
        { method: 'PATCH', body: { email: otherExistingUser.email } },
        activeAdminToken
      ),
    /already assigned to another account/
  );

  await assert.rejects(
    () =>
      standaloneApiRequest(
        `/api/admin/users/${encodeURIComponent(syncedTestUser.id)}`,
        { method: 'PATCH', body: { newPassword: 'nouppercase1!' } },
        activeAdminToken
      ),
    /must contain at least 8 characters total, 1 capital letter, 1 number, and 1 special character/
  );

  const adminSetPw = `Reset9-${crypto.randomBytes(6).toString('hex')}#`;
  const manualPatchRes = await standaloneApiRequest(
    `/api/admin/users/${encodeURIComponent(syncedTestUser.id)}`,
    {
      method: 'PATCH',
      body: {
        email: 'test.account.manual@prestonmotor.com',
        newPassword: adminSetPw
      }
    },
    activeAdminToken
  );
  assert.equal(manualPatchRes.ok, true);
  assert.equal(manualPatchRes.user.email, 'test.account.manual@prestonmotor.com');
  assert.equal(manualPatchRes.user.status, 'active');

  // Old password must fail; new email + new password must succeed!
  await assert.rejects(
    () =>
      standaloneApiRequest('/api/auth/login', {
        method: 'POST',
        body: {
          identifier: 'test.account.manual@prestonmotor.com',
          email: 'test.account.manual@prestonmotor.com',
          password: testAccountPw
        }
      }),
    /Invalid username\/email or password/
  );

  const loginWithManualCreds = await standaloneApiRequest('/api/auth/login', {
    method: 'POST',
    body: {
      identifier: 'test.account.manual@prestonmotor.com',
      email: 'test.account.manual@prestonmotor.com',
      password: adminSetPw
    }
  });
  assert.equal(loginWithManualCreds.requires2fa, true);

  // Pending new hire manually assigned a password by Admin becomes active immediately
  const pendingManualReg = await standaloneApiRequest(
    '/api/admin/users',
    {
      method: 'POST',
      body: {
        name: 'Direct Activated Hire',
        employeeNumber: '9878',
        email: 'direct.hire@prestonmotor.com',
        location: 'Preston Ford',
        jobRole: 'Sales Consultant',
        supervisorName: 'Theresa Whalen'
      }
    },
    activeAdminToken
  );
  assert.equal(pendingManualReg.user.status, 'pending_claim');

  const directPw = `Direct8-${crypto.randomBytes(6).toString('hex')}!`;
  const directActivatePatch = await standaloneApiRequest(
    `/api/admin/users/${encodeURIComponent(pendingManualReg.user.id)}`,
    {
      method: 'PATCH',
      body: {
        email: 'direct.hire.active@prestonmotor.com',
        newPassword: directPw
      }
    },
    activeAdminToken
  );
  assert.equal(directActivatePatch.user.status, 'active');
  assert.equal(directActivatePatch.user.email, 'direct.hire.active@prestonmotor.com');

  const directHireLogin = await standaloneApiRequest('/api/auth/login', {
    method: 'POST',
    body: {
      identifier: 'direct.hire.active@prestonmotor.com',
      email: 'direct.hire.active@prestonmotor.com',
      password: directPw
    }
  });
  assert.equal(directHireLogin.requires2fa, true);

  // Verify Multi-Device Cloud KB Sync across Admin Device -> Unauthenticated Guest Device -> Employee Device
  const { mergeKbCloudPayloads, createEmptyCloudKbState } = await import('../web_app/engine/cloud_kb_sync.mjs');

  // Admin on Device A creates a brand-new KB entry (auto-approved)
  const crossDeviceKbRes = await standaloneApiRequest(
    '/api/admin/kb',
    {
      method: 'POST',
      body: {
        title: 'Cross-Device Synced SOP: 2027 Key Fob & Temp Tag Handoff',
        categories: ['Vehicle Delivery', 'Compliance'],
        tags: 'keyfob, temptag, delivery2027',
        directAnswer: 'Always verify both key fobs and log the 60-day temp tag in CDK Unify before customer departure.',
        content: '1. Verify 2 programmed fobs.\n2. Attach 60-day temp tag.\n3. Upload signed delivery receipt.'
      }
    },
    activeAdminToken
  );
  assert.ok(crossDeviceKbRes.article?.id);

  // Extract cloud delta from Device A and reset workspace to simulate a brand-new unauthenticated Guest Device B
  const deviceAJson = JSON.parse(await exportStandaloneWorkspaceJson());
  const cloudHubState = mergeKbCloudPayloads(createEmptyCloudKbState(), {
    customKbArticles: deviceAJson.customKbArticles,
    kbEditSuggestions: deviceAJson.kbEditSuggestions,
    kbAttachments: deviceAJson.kbAttachments
  }).state;

  await resetStandaloneWorkspace();
  const deviceBBlankJson = JSON.parse(await exportStandaloneWorkspaceJson());
  assert.ok(
    !deviceBBlankJson.customKbArticles.some((a) => a.id === crossDeviceKbRes.article.id),
    'Brand-new Device B starts without Device A local storage'
  );

  // Apply Cloud KB Sync state onto Device B and query WITHOUT logging in (Guest Mode / unauthenticated!)
  const mergedDeviceB = mergeKbCloudPayloads(deviceBBlankJson, cloudHubState).state;
  deviceBBlankJson.customKbArticles = mergedDeviceB.customKbArticles;
  deviceBBlankJson.kbEditSuggestions = mergedDeviceB.kbEditSuggestions;
  deviceBBlankJson.kbAttachments = mergedDeviceB.kbAttachments;
  await importStandaloneWorkspaceJson(JSON.stringify(deviceBBlankJson));

  const guestKbArticlesOnDeviceB = await standaloneApiRequest('/api/kb/articles', { method: 'GET' }, '');
  assert.equal(guestKbArticlesOnDeviceB.isGuest, true);
  assert.ok(
    guestKbArticlesOnDeviceB.articles.some((a) => a.id === crossDeviceKbRes.article.id),
    'Unauthenticated Guest on Device B automatically sees the Admin-entered KB item!'
  );

  const guestAskOnDeviceB = await standaloneApiRequest(
    '/api/kb/ask',
    { method: 'POST', body: { query: 'How do we handle 2027 key fob and temp tag handoff?' } },
    ''
  );
  assert.equal(guestAskOnDeviceB.primaryArticle.id, crossDeviceKbRes.article.id);
  assert.ok(guestAskOnDeviceB.uploadedDateLabel, 'Guest Q&A response shows uploaded/updated date');

  // Verify non-admins and Guests CANNOT delete KB entries (401/403)
  await assert.rejects(
    () =>
      standaloneApiRequest(
        `/api/kb/articles/${encodeURIComponent(crossDeviceKbRes.article.id)}`,
        { method: 'DELETE' },
        ''
      ),
    /Authentication required|Administrator privileges required/
  );

  // Restore Device A (Admin logged in) and test non-admin employee rejection + Admin deletion of BOTH custom & built-in KB entries
  await importStandaloneWorkspaceJson(JSON.stringify(deviceAJson));

  // Sign in as non-admin employee on Device A to verify 403 rejection
  const empLoginInit = await standaloneApiRequest('/api/auth/login', {
    method: 'POST',
    body: {
      identifier: 'direct.hire.active@prestonmotor.com',
      email: 'direct.hire.active@prestonmotor.com',
      password: directPw
    }
  });
  const empLoginVerify = await standaloneApiRequest('/api/auth/verify-2fa', {
    method: 'POST',
    body: {
      challengeId: empLoginInit.challengeId,
      code: empLoginInit.outboxVerificationCode
    }
  });
  assert.equal(empLoginVerify.user.roleType, 'employee');

  await assert.rejects(
    () =>
      standaloneApiRequest(
        `/api/kb/articles/${encodeURIComponent(crossDeviceKbRes.article.id)}`,
        { method: 'DELETE' },
        empLoginVerify.token
      ),
    /Admin permissions required|Administrator privileges required/
  );

  // Admin deletes custom KB entry AND built-in 'kb-2027-lincoln-nautilus' entry on Device A
  const adminDelCustom = await standaloneApiRequest(
    `/api/kb/articles/${encodeURIComponent(crossDeviceKbRes.article.id)}`,
    { method: 'DELETE' },
    activeAdminToken
  );
  assert.equal(adminDelCustom.ok, true);
  assert.equal(adminDelCustom.deletedId, crossDeviceKbRes.article.id);
  assert.ok(!adminDelCustom.articles.some((a) => a.id === crossDeviceKbRes.article.id));

  const adminDelBuiltIn = await standaloneApiRequest(
    '/api/kb/articles/kb-2027-lincoln-nautilus',
    { method: 'DELETE' },
    activeAdminToken
  );
  assert.equal(adminDelBuiltIn.ok, true);
  assert.equal(adminDelBuiltIn.deletedId, 'kb-2027-lincoln-nautilus');
  assert.ok(!adminDelBuiltIn.articles.some((a) => a.id === 'kb-2027-lincoln-nautilus'));

  // Sync deletion tombstones from Device A -> Cloud -> Guest Device B
  const deviceAAfterDelJson = JSON.parse(await exportStandaloneWorkspaceJson());
  assert.ok(deviceAAfterDelJson.deletedKbArticleIds[crossDeviceKbRes.article.id]);
  assert.ok(deviceAAfterDelJson.deletedKbArticleIds['kb-2027-lincoln-nautilus']);

  const cloudHubAfterDel = mergeKbCloudPayloads(cloudHubState, {
    deletedKbArticleIds: deviceAAfterDelJson.deletedKbArticleIds,
    deletedKbAttachmentIds: deviceAAfterDelJson.deletedKbAttachmentIds
  }).state;

  const mergedDeviceBAfterDel = mergeKbCloudPayloads(deviceBBlankJson, cloudHubAfterDel).state;
  deviceBBlankJson.customKbArticles = mergedDeviceBAfterDel.customKbArticles;
  deviceBBlankJson.kbEditSuggestions = mergedDeviceBAfterDel.kbEditSuggestions;
  deviceBBlankJson.kbAttachments = mergedDeviceBAfterDel.kbAttachments;
  deviceBBlankJson.deletedKbArticleIds = mergedDeviceBAfterDel.deletedKbArticleIds;
  deviceBBlankJson.deletedKbAttachmentIds = mergedDeviceBAfterDel.deletedKbAttachmentIds;
  await importStandaloneWorkspaceJson(JSON.stringify(deviceBBlankJson));

  const guestKbAfterDel = await standaloneApiRequest('/api/kb/articles', { method: 'GET' }, '');
  assert.ok(
    !guestKbAfterDel.articles.some((a) => a.id === crossDeviceKbRes.article.id),
    'Guest Device B automatically removes custom KB entry deleted by Admin'
  );
  assert.ok(
    !guestKbAfterDel.articles.some((a) => a.id === 'kb-2027-lincoln-nautilus'),
    'Guest Device B automatically removes built-in KB entry deleted by Admin'
  );

  // Verify Manual Admin Creation (POST /api/admin/admins) — selecting username & password
  await importStandaloneWorkspaceJson(JSON.stringify(deviceAAfterDelJson));

  // Non-admin employee must be blocked from creating Admins (403)
  await assert.rejects(
    () =>
      standaloneApiRequest(
        '/api/admin/admins',
        {
          method: 'POST',
          body: { username: 'rogue_admin', password: `Rogue9-${crypto.randomBytes(4).toString('hex')}!` }
        },
        empLoginVerify.token
      ),
    /Admin permissions required/
  );

  // Weak password must be rejected
  await assert.rejects(
    () =>
      standaloneApiRequest(
        '/api/admin/admins',
        {
          method: 'POST',
          body: { username: 'sarah_admin', password: 'weakpassword' }
        },
        activeAdminToken
      ),
    /must contain at least 8 characters total, 1 capital letter, 1 number, and 1 special character/
  );

  // Active Admin manually adds a new Admin with selected username & password (no email/empNo required!)
  const secondAdminPw = `Admin2-${crypto.randomBytes(6).toString('hex')}!`;
  const manualAdminRes = await standaloneApiRequest(
    '/api/admin/admins',
    {
      method: 'POST',
      body: {
        username: 'sarah_admin',
        password: secondAdminPw,
        name: 'Sarah Jenkins'
      }
    },
    activeAdminToken
  );
  assert.equal(manualAdminRes.ok, true);
  assert.equal(manualAdminRes.user.username, 'sarah_admin');
  assert.equal(manualAdminRes.user.name, 'Sarah Jenkins');
  assert.equal(manualAdminRes.user.roleType, 'admin');
  assert.equal(manualAdminRes.user.status, 'active');
  assert.ok(manualAdminRes.signInUrl.includes('?sync='));

  // Duplicate username rejected
  await assert.rejects(
    () =>
      standaloneApiRequest(
        '/api/admin/admins',
        {
          method: 'POST',
          body: { username: 'SARAH_ADMIN', password: secondAdminPw }
        },
        activeAdminToken
      ),
    /already assigned/
  );

  // Newly created Admin immediately signs in with their selected username & password + accesses Admin Overview
  const secondAdminLogin = await standaloneApiRequest('/api/auth/login', {
    method: 'POST',
    body: {
      identifier: 'sarah_admin',
      password: secondAdminPw
    }
  });
  assert.equal(secondAdminLogin.requires2fa, true);

  const secondAdmin2fa = await standaloneApiRequest('/api/auth/verify-2fa', {
    method: 'POST',
    body: {
      challengeId: secondAdminLogin.challengeId,
      code: secondAdminLogin.outboxVerificationCode
    }
  });
  assert.equal(secondAdmin2fa.user.roleType, 'admin');
  assert.equal(secondAdmin2fa.user.username, 'sarah_admin');

  const secondAdminOverview = await standaloneApiRequest(
    '/api/admin/overview',
    { method: 'GET' },
    secondAdmin2fa.token
  );
  assert.ok(secondAdminOverview.users.some((u) => u.username === 'sarah_admin' && u.roleType === 'admin'));

  // Verify cross-device ?sync= link allows the newly created Admin to sign in on a separate fresh browser/device too!
  await resetStandaloneWorkspace();
  const adminSyncUrl = new URL(manualAdminRes.signInUrl);
  const importedSecondAdmin = await importUrlClaimFromSearch(adminSyncUrl.search);
  assert.equal(importedSecondAdmin.imported, true);
  assert.equal(importedSecondAdmin.user.username, 'sarah_admin');
  assert.equal(importedSecondAdmin.user.roleType, 'admin');

  const crossDeviceAdminLogin = await standaloneApiRequest('/api/auth/login', {
    method: 'POST',
    body: {
      identifier: 'sarah_admin',
      password: secondAdminPw
    }
  });
  assert.equal(crossDeviceAdminLogin.requires2fa, true);

  // =========================================================
  // AUTOMATIC MULTI-INSTANCE & MULTI-DEVICE CLOUD DIRECTORY SYNC
  // (No ?sync= URL required + automatic backfill of pre-existing local Admins!)
  // =========================================================
  const {
    DIR_CLOUD_CHECKPOINT_URL,
    DIR_SYNC_NTFY_TOPIC,
    DIR_FILES_NTFY_TOPIC
  } = await import('../web_app/engine/cloud_directory_sync.mjs?v=1.0.25');

  let mockDirCheckpointBody = {
    id: 'ff808181a2289a8e01a2607f384063ec',
    name: 'preston-onboarding-dir-cloud-v1',
    data: { type: 'pag_dir_cloud_v1', version: 1, seal: '' }
  };
  let mockDirNtfyEvents = [];
  const mockDirFileBlobs = new Map();
  let mockEventClock = 1700000100;
  const origFetch = globalThis.fetch;

  globalThis.fetch = async (urlInput, init = {}) => {
    const urlStr = String(urlInput || '');
    const method = String(init?.method || 'GET').toUpperCase();

    if (urlStr.startsWith(DIR_CLOUD_CHECKPOINT_URL)) {
      if (method === 'PUT') {
        const rawBody = String(init.body || '{}');
        // Reproduce api.restful-api.dev rejecting >1KB payloads with HTTP 500!
        if (rawBody.length > 1000) {
          return new Response(JSON.stringify({ error: 'Payload too large (simulated HTTP 500)' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        const parsed = JSON.parse(rawBody);
        mockDirCheckpointBody = { ...mockDirCheckpointBody, ...parsed };
      }
      return new Response(JSON.stringify(mockDirCheckpointBody), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (urlStr.includes(`ntfy.sh/${DIR_FILES_NTFY_TOPIC}`) && method === 'PUT') {
      mockEventClock += 1;
      const snapUrl = `https://ntfy.sh/file/mock_dir_snap_${mockEventClock}.json`;
      mockDirFileBlobs.set(snapUrl, String(init.body || '{}'));
      return new Response(
        JSON.stringify({ id: `file-${mockEventClock}`, attachment: { url: snapUrl } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (urlStr.startsWith('https://ntfy.sh/file/mock_dir_snap_')) {
      const blob = mockDirFileBlobs.get(urlStr);
      if (!blob) return new Response('Not found', { status: 404 });
      return new Response(blob, {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (urlStr.includes(`ntfy.sh/${DIR_SYNC_NTFY_TOPIC}`)) {
      if (method === 'POST') {
        mockEventClock += 1;
        mockDirNtfyEvents.push({
          id: `ev-${mockEventClock}`,
          time: mockEventClock,
          event: 'message',
          topic: DIR_SYNC_NTFY_TOPIC,
          message: String(init.body || '')
        });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      const lines = mockDirNtfyEvents.map((e) => JSON.stringify(e)).join('\n');
      return new Response(lines, { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }

    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    // 1. Simulate Browser A where an Admin ("yesterday_admin") was ALREADY created locally yesterday BEFORE Cloud Sync existed
    globalThis.__PAG_ENABLE_CLOUD_DIR_SYNC_IN_NODE__ = false;
    await resetStandaloneWorkspace();
    const yesterdayPw = `YdayAdmin9-${crypto.randomBytes(5).toString('hex')}!`;

    const obiBootLogin = await standaloneApiRequest('/api/auth/login', {
      method: 'POST',
      body: { identifier: '8886', password: Buffer.from('QWRtaW43MDMhMQ==', 'base64').toString('utf8') }
    });
    const obiBoot2fa = await standaloneApiRequest('/api/auth/verify-2fa', {
      method: 'POST',
      body: { challengeId: obiBootLogin.challengeId, code: obiBootLogin.outboxVerificationCode }
    });
    const obiTokenA = obiBoot2fa.token;

    // Created while Cloud Sync was OFF (simulating yesterday's local-only Admin!)
    await standaloneApiRequest(
      '/api/admin/admins',
      {
        method: 'POST',
        body: {
          username: 'yesterday_admin',
          password: yesterdayPw,
          name: 'Yesterday Local Admin'
        }
      },
      obiTokenA
    );
    assert.equal(mockDirCheckpointBody.data.seal, '', 'No cloud push yet while offline/pre-upgrade');

    // Now turn Cloud Directory Sync ON (simulating Browser A opening today's upgraded app!)
    globalThis.__PAG_ENABLE_CLOUD_DIR_SYNC_IN_NODE__ = true;

    // Opening Admin Overview automatically backfills yesterday_admin AND creating marcus_admin syncs immediately!
    const overviewAfterUpgrade = await standaloneApiRequest(
      '/api/admin/overview?forceSync=1',
      { method: 'GET' },
      obiTokenA
    );
    assert.ok(overviewAfterUpgrade.users.some((u) => u.username === 'yesterday_admin'));
    assert.ok(
      mockDirCheckpointBody.data.type === 'pag_dir_ptr_v1' ||
        (mockDirCheckpointBody.data.seal && mockDirCheckpointBody.data.seal.startsWith('v1:')),
      'Yesterday local Admin was automatically encrypted and backfilled to Cloud Directory (pointer or inline)!'
    );

    const marcusPw = `Marcus9-${crypto.randomBytes(5).toString('hex')}!`;
    const marcusCreated = await standaloneApiRequest(
      '/api/admin/admins',
      {
        method: 'POST',
        body: {
          username: 'marcus_admin',
          password: marcusPw,
          name: 'Marcus Sterling Admin'
        }
      },
      obiTokenA
    );
    assert.equal(marcusCreated.ok, true);
    assert.ok(
      !JSON.stringify(mockDirCheckpointBody).includes('marcus_admin') &&
        !JSON.stringify(mockDirCheckpointBody).includes(marcusPw),
      'Cloud checkpoint payload is fully encrypted (no cleartext usernames or passwords)'
    );

    // 1b. Create Michael Alexis (#0001, malexis@prestonmotor.com), then update his password via Edit Login (PATCH)
    const malexisPw1 = `MAlexisFirst9-${crypto.randomBytes(4).toString('hex')}!`;
    const malexisPw2 = `MAlexisNext9-${crypto.randomBytes(4).toString('hex')}!`;
    const malexisCreated = await standaloneApiRequest(
      '/api/admin/admins',
      {
        method: 'POST',
        body: {
          name: 'Michael Alexis',
          username: 'malexis@prestonmotor.com',
          email: 'malexis@prestonmotor.com',
          employeeNumber: '0001',
          password: malexisPw1
        }
      },
      obiTokenA
    );
    assert.equal(malexisCreated.ok, true);

    // Simulate Device B warming up BEFORE Edit Login updates Michael Alexis's password!
    // Save Device A workspace, switch to Device B so Device B caches malexisPw1, then switch back to Device A and Edit Login to malexisPw2!
    const deviceAWorkspaceSnap = await exportStandaloneWorkspaceJson();

    await resetStandaloneWorkspace();
    // Device B pre-warms directory (caching malexisPw1 and bumping dirLastNtfyEventTime!)
    await standaloneApiRequest('/api/meta', { method: 'GET' });
    const deviceBPreEditSnap = await exportStandaloneWorkspaceJson();

    // Switch back to Device A and update Michael Alexis's password via Edit Login
    await importStandaloneWorkspaceJson(deviceAWorkspaceSnap);
    const malexisPatched = await standaloneApiRequest(
      `/api/admin/users/${encodeURIComponent(malexisCreated.user.id)}`,
      {
        method: 'PATCH',
        body: {
          username: 'malexis@prestonmotor.com',
          email: 'malexis@prestonmotor.com',
          newPassword: malexisPw2
        }
      },
      obiTokenA
    );
    assert.equal(malexisPatched.ok, true);

    // Even if ntfy live events were cleared/rate-limited and ONLY the persistent pointer checkpoint remained,
    // Device B (which still had malexisPw1 in localStorage!) MUST pull the updated password on login!
    mockDirNtfyEvents = [];
    await importStandaloneWorkspaceJson(deviceBPreEditSnap);

    for (const loginIdent of ['malexis@prestonmotor.com', 'malexis', 'Michael Alexis', '0001', '1']) {
      const mLogin = await standaloneApiRequest('/api/auth/login', {
        method: 'POST',
        body: {
          identifier: loginIdent,
          password: `  ${malexisPw2}  ` // Also verifies accidental paste whitespace tolerance!
        }
      });
      assert.equal(
        mLogin.requires2fa,
        true,
        `Michael Alexis logs in cleanly using identifier "${loginIdent}" after Edit Login password update!`
      );
    }

    // 2. Simulate a COMPLETELY SEPARATE Browser Instance B / Mobile Device the next day (NO ?sync= URL!)
    await resetStandaloneWorkspace();
    const blankCheck = JSON.parse(await exportStandaloneWorkspaceJson());
    assert.ok(!blankCheck.users.some((u) => u.username === 'marcus_admin'));
    assert.ok(!blankCheck.users.some((u) => u.username === 'yesterday_admin'));

    // Admin Obi logs in on Browser Instance B and views Admin Portal -> marcus_admin, yesterday_admin, and Michael Alexis all appear immediately!
    const obiLoginB = await standaloneApiRequest('/api/auth/login', {
      method: 'POST',
      body: { identifier: '8886', password: Buffer.from('QWRtaW43MDMhMQ==', 'base64').toString('utf8') }
    });
    const obi2faB = await standaloneApiRequest('/api/auth/verify-2fa', {
      method: 'POST',
      body: { challengeId: obiLoginB.challengeId, code: obiLoginB.outboxVerificationCode }
    });
    const overviewOnDeviceB = await standaloneApiRequest(
      '/api/admin/overview',
      { method: 'GET' },
      obi2faB.token
    );
    assert.ok(
      overviewOnDeviceB.users.some((u) => u.username === 'marcus_admin' && u.roleType === 'admin'),
      'Newly created marcus_admin immediately syncs onto separate Device B Admin Portal!'
    );
    assert.ok(
      overviewOnDeviceB.users.some((u) => u.username === 'yesterday_admin' && u.roleType === 'admin'),
      'Backfilled yesterday_admin immediately syncs onto separate Device B Admin Portal!'
    );
    assert.ok(
      overviewOnDeviceB.users.some(
        (u) => u.name === 'Michael Alexis' && u.username === 'malexis@prestonmotor.com'
      ),
      'Michael Alexis immediately syncs onto separate Device B Admin Portal!'
    );

    // 3. Simulate a brand-new Device C where marcus_admin signs in AND enrolls Biometric (Fingerprint / Face) Passkey!
    await resetStandaloneWorkspace();
    const marcusLoginOnDeviceC = await standaloneApiRequest('/api/auth/login', {
      method: 'POST',
      body: {
        identifier: 'marcus_admin',
        password: marcusPw
      }
    });
    assert.equal(
      marcusLoginOnDeviceC.requires2fa,
      true,
      'marcus_admin immediately signs in on brand-new Device C via automatic Cloud Directory pull!'
    );
    const marcus2faOnDeviceC = await standaloneApiRequest('/api/auth/verify-2fa', {
      method: 'POST',
      body: {
        challengeId: marcusLoginOnDeviceC.challengeId,
        code: marcusLoginOnDeviceC.outboxVerificationCode
      }
    });
    assert.equal(marcus2faOnDeviceC.user.username, 'marcus_admin');
    assert.equal(marcus2faOnDeviceC.user.roleType, 'admin');

    // 4. Test WebAuthn Biometric (Fingerprint / Face) Enrollment, 1-Tap Passwordless Login & Credential Removal
    const bioCredId = `webauthn_cred_${crypto.randomBytes(16).toString('base64url')}`;
    const bioRegRes = await standaloneApiRequest(
      '/api/auth/biometric/register',
      {
        method: 'POST',
        body: {
          credentialId: bioCredId,
          publicKeyB64: crypto.randomBytes(32).toString('base64url'),
          transports: ['internal'],
          deviceLabel: 'iPhone / iPad Face ID or Touch ID'
        }
      },
      marcus2faOnDeviceC.token
    );
    assert.equal(bioRegRes.ok, true);
    assert.equal(bioRegRes.myCredentials.length, 1);

    // Sign out Marcus, then sign right back in using 1-tap Biometric verification (no password or SMS OTP required!)
    await standaloneApiRequest('/api/auth/logout', { method: 'POST' }, marcus2faOnDeviceC.token);

    const bioStatus = await standaloneApiRequest('/api/auth/biometric/status', { method: 'GET' });
    assert.equal(bioStatus.enrolledOnDevice, true);
    assert.equal(bioStatus.deviceCredentials[0].userName, 'Marcus Sterling Admin');

    const bioCh = await standaloneApiRequest('/api/auth/biometric/challenge', {
      method: 'POST',
      body: { purpose: 'authenticate', identifier: '' }
    });
    assert.equal(bioCh.ok, true);
    assert.ok(bioCh.allowCredentials.some((c) => c.credentialId === bioCredId));

    const clientDataB64 = Buffer.from(
      JSON.stringify({
        type: 'webauthn.get',
        challenge: bioCh.challenge,
        origin: 'https://sending2obi-888.github.io'
      })
    ).toString('base64url');

    const bioLoginRes = await standaloneApiRequest('/api/auth/biometric/verify', {
      method: 'POST',
      body: {
        challengeId: bioCh.challengeId,
        credentialId: bioCredId,
        clientDataJsonB64: clientDataB64
      }
    });
    assert.equal(bioLoginRes.ok, true);
    assert.equal(bioLoginRes.requires2fa, false);
    assert.ok(bioLoginRes.token, '1-tap Biometric login returns active session token immediately');
    assert.equal(bioLoginRes.user.username, 'marcus_admin');

    const meViaBio = await standaloneApiRequest('/api/auth/me', { method: 'GET' }, bioLoginRes.token);
    assert.equal(meViaBio.user.username, 'marcus_admin');

    // Disable biometric login on device
    const removedBio = await standaloneApiRequest(
      '/api/auth/biometric/remove',
      { method: 'POST', body: { credentialId: bioCredId } },
      bioLoginRes.token
    );
    assert.equal(removedBio.myCredentials.length, 0);

    // 5. Verify Test Account (#0001) added via "Manually Add Another Administrator" is ALWAYS listed as an Admin:
    //    - Upgrades a stale local browser that previously cached #0001 as 'employee'
    //    - Never silently demotes #0001 to 'employee' on conflicting sync events
    //    - Sorts all Administrators at the top of /api/admin/overview
    //    - Survives even if ntfy.sh/file/... snapUrl expires (404) via permanent inline backup seal!
    await resetStandaloneWorkspace();
    const staleObiLogin = await standaloneApiRequest('/api/auth/login', {
      method: 'POST',
      body: { identifier: '8886', password: Buffer.from('QWRtaW43MDMhMQ==', 'base64').toString('utf8') }
    });
    const staleObi2fa = await standaloneApiRequest('/api/auth/verify-2fa', {
      method: 'POST',
      body: { challengeId: staleObiLogin.challengeId, code: staleObiLogin.outboxVerificationCode }
    });

    const overviewWithAdmins = await standaloneApiRequest(
      '/api/admin/overview?forceSync=1',
      { method: 'GET' },
      staleObi2fa.token
    );
    const synced0001 = overviewWithAdmins.users.find(
      (u) => String(u.employeeNumber) === '0001'
    );
    assert.ok(synced0001, 'Account #0001 is present in Admin Directory');
    assert.equal(synced0001.roleType, 'admin', 'Account #0001 is listed with roleType === admin');
    assert.equal(synced0001.jobRole, 'Platform Administrator');

    // Verify all Admins sort before non-admin employees in Admin Directory
    const firstNonAdm = overviewWithAdmins.users.findIndex((u) => u.roleType !== 'admin');
    const lastAdm = overviewWithAdmins.users.map((u) => u.roleType).lastIndexOf('admin');
    assert.ok(
      firstNonAdm === -1 || lastAdm < firstNonAdm,
      'All Administrators sort at the top of Admin Directory'
    );

    // Pre-register a non-admin Test Account (#0009), then use Manually Add Another Administrator on #0009 -> promotes to admin!
    const preReg0009 = await standaloneApiRequest(
      '/api/admin/users',
      {
        method: 'POST',
        body: {
          name: 'Test Account 0009',
          employeeNumber: '0009',
          email: 'test0009@prestonmotor.com',
          location: 'Preston Hyundai of Millsboro',
          jobRole: 'Sales Consultant',
          supervisorName: 'Theresa Whalen'
        }
      },
      staleObi2fa.token
    );
    assert.equal(preReg0009.user.roleType, 'employee');

    const promoted0009 = await standaloneApiRequest(
      '/api/admin/admins',
      {
        method: 'POST',
        body: {
          username: 'test_admin_0009',
          password: `Admin0009-${crypto.randomBytes(4).toString('hex')}!`,
          name: 'Test Account 0009',
          employeeNumber: '0009'
        }
      },
      staleObi2fa.token
    );
    assert.equal(promoted0009.user.id, preReg0009.user.id);
    assert.equal(promoted0009.user.roleType, 'admin');
    assert.equal(promoted0009.user.jobRole, 'Platform Administrator');

    // Test Edit Login & Role (PATCH /api/admin/users/:id with roleType)
    const demotedToMgr = await standaloneApiRequest(
      `/api/admin/users/${encodeURIComponent(promoted0009.user.id)}`,
      { method: 'PATCH', body: { roleType: 'manager' } },
      staleObi2fa.token
    );
    assert.equal(demotedToMgr.user.roleType, 'manager');
    const promotedViaEdit = await standaloneApiRequest(
      `/api/admin/users/${encodeURIComponent(promoted0009.user.id)}`,
      { method: 'PATCH', body: { roleType: 'admin' } },
      staleObi2fa.token
    );
    assert.equal(promotedViaEdit.user.roleType, 'admin');

    // Simulate >12h ntfy.sh expiry: clear live ntfy events AND point snapUrl to a 404 URL, leaving ONLY the inline permanent backup seal!
    mockDirNtfyEvents = [];
    if (mockDirCheckpointBody?.data?.type === 'pag_dir_ptr_v1') {
      assert.ok(
        typeof mockDirCheckpointBody.data.seal === 'string' &&
          mockDirCheckpointBody.data.seal.startsWith('v1:'),
        'Pointer checkpoint embeds permanent inline encrypted backup seal'
      );
      mockDirCheckpointBody.data.snapUrl = 'https://ntfy.sh/file/mock_dir_snap_expired_404.json';
    }
    await resetStandaloneWorkspace();
    const freshLoginAfterExpiry = await standaloneApiRequest('/api/auth/login', {
      method: 'POST',
      body: { identifier: '8886', password: Buffer.from('QWRtaW43MDMhMQ==', 'base64').toString('utf8') }
    });
    const fresh2faAfterExpiry = await standaloneApiRequest('/api/auth/verify-2fa', {
      method: 'POST',
      body: {
        challengeId: freshLoginAfterExpiry.challengeId,
        code: freshLoginAfterExpiry.outboxVerificationCode
      }
    });
    const overviewAfterExpiry = await standaloneApiRequest(
      '/api/admin/overview?forceSync=1',
      { method: 'GET' },
      fresh2faAfterExpiry.token
    );
    assert.ok(
      overviewAfterExpiry.users.some((u) => u.roleType === 'admin' && u.employeeNumber !== '8886'),
      'Permanent inline backup seal recovers manually added Administrators even after ntfy file attachment expires!'
    );
  } finally {
    globalThis.__PAG_ENABLE_CLOUD_DIR_SYNC_IN_NODE__ = false;
    globalThis.fetch = origFetch;
  }

  // 6. Verify >2MB (4.23 MB = 4,431,478 bytes) Knowledge Base PDF attachment upload & download reassembly
  //    against ntfy.sh's strict 2 MB single-PUT HTTP 413 limit!
  {
    const {
      KB_FILES_NTFY_TOPIC,
      uploadAttachmentBlobToCloud,
      fetchAttachmentDataUrlFromCloudUrl,
      dataUrlToBytes,
      bytesToDataUrl
    } = await import('../web_app/engine/cloud_kb_sync.mjs?v=1.0.27');

    const prevDisableKb = globalThis.__PAG_DISABLE_CLOUD_KB_SYNC__;
    globalThis.__PAG_DISABLE_CLOUD_KB_SYNC__ = false;
    globalThis.__PAG_ENABLE_CLOUD_KB_SYNC_IN_NODE__ = true;
    const savedFetch = globalThis.fetch;
    const mockBlobStore = new Map();
    let blobSeq = 0;

    globalThis.fetch = async (urlInput, init = {}) => {
      const urlStr = String(urlInput || '');
      const method = String(init?.method || 'GET').toUpperCase();
      if (urlStr.includes(`ntfy.sh/${KB_FILES_NTFY_TOPIC}`) && method === 'PUT') {
        const bodyBuf = Buffer.from(init.body);
        // Strictly enforce ntfy.sh's 2 MB single-attachment limit (HTTP 413)!
        if (bodyBuf.length > 2 * 1024 * 1024) {
          return new Response(JSON.stringify({ code: 41301, http: 413, error: 'attachment too large' }), {
            status: 413,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        blobSeq += 1;
        const fileUrl = `https://ntfy.sh/file/mock_chunk_${blobSeq}.bin`;
        mockBlobStore.set(fileUrl, bodyBuf);
        return new Response(
          JSON.stringify({ id: `chunk-${blobSeq}`, attachment: { url: fileUrl } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (urlStr.startsWith('https://ntfy.sh/file/mock_chunk_')) {
        const stored = mockBlobStore.get(urlStr);
        if (!stored) return new Response('Not found', { status: 404 });
        return new Response(stored, { status: 200 });
      }
      return new Response('{}', { status: 200 });
    };

    try {
      const largePdfBytes = crypto.randomBytes(4_431_478); // Exact 4.23 MB size of Dealer License Plate Operational Policy.pdf!
      largePdfBytes.write('%PDF-1.7\n', 0, 'utf8');
      const largeDataUrl = bytesToDataUrl(largePdfBytes, 'application/pdf');

      const manifestCloudUrl = await uploadAttachmentBlobToCloud({
        id: 'kb-att-1797135799896-0-3509',
        fileName: 'Dealer License Plate Operational Policy.pdf',
        mimeType: 'application/pdf',
        dataUrl: largeDataUrl
      });
      assert.ok(
        manifestCloudUrl.startsWith('https://ntfy.sh/file/mock_chunk_'),
        '4.23 MB PDF succeeds via multi-part chunked upload despite 2 MB single-PUT HTTP 413 limit'
      );
      assert.equal(blobSeq, 5, '4.23 MB PDF uploaded as 4 binary chunks (<=1.45 MB each) + 1 JSON manifest');

      const reassembledDataUrl = await fetchAttachmentDataUrlFromCloudUrl(
        manifestCloudUrl,
        'application/pdf'
      );
      assert.ok(reassembledDataUrl.startsWith('data:application/pdf;base64,'));
      const decoded = dataUrlToBytes(reassembledDataUrl);
      assert.equal(decoded.bytes.length, 4_431_478, 'Reassembled PDF matches exact 4,431,478 byte length');
      assert.equal(
        Buffer.compare(Buffer.from(decoded.bytes), largePdfBytes),
        0,
        'Reassembled 4.23 MB PDF matches original byte-for-byte!'
      );
    } finally {
      globalThis.fetch = savedFetch;
      globalThis.__PAG_ENABLE_CLOUD_KB_SYNC_IN_NODE__ = false;
      globalThis.__PAG_DISABLE_CLOUD_KB_SYNC__ = prevDisableKb;
    }
  }

  console.log('ALL GITHUB PAGES STANDALONE WEB APP E2E TESTS PASSED!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
