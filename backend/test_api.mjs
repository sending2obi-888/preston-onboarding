import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { OnboardingDatabase } from './db.mjs';
import { seedInitialData } from './seed.mjs';
import { parseAndAnswerQuestion } from './knowledge_base.mjs';
import { processRoleplayTurn } from './ai_roleplay.mjs';

process.env.NODE_ENV = 'test';
process.env.INITIAL_ADMIN_NAME = 'Platform Test Admin';
process.env.INITIAL_ADMIN_EMAIL = 'admin.test@prestonmotor.com';
process.env.INITIAL_ADMIN_EMPLOYEE_NUMBER = '1000';
process.env.INITIAL_ADMIN_PASSWORD = crypto.randomBytes(12).toString('hex');

const tmpDbPath = '/tmp/test_preston_onboarding.sqlite';
try { fs.unlinkSync(tmpDbPath); } catch {}

const testDb = new OnboardingDatabase(tmpDbPath);
seedInitialData(testDb);

// 1. Verify Bootstrap Admin via Environment Variables
const obi = testDb.getUserByEmail('admin.test@prestonmotor.com');
assert.ok(obi, 'Bootstrap admin should exist from INITIAL_ADMIN_* env');
assert.equal(obi.name, 'Platform Test Admin');
assert.equal(obi.employee_number, '1000');
assert.equal(obi.role_type, 'admin');

// 2. Verify New Employee Activation + 2FA OTP + 6-Question Setup Wizard
const preReg = testDb.createPreRegisteredEmployee({
  name: 'Jordan TestHire',
  email: 'jordan.testhire@prestonmotor.com',
  employeeNumber: '9950',
  assignedMentorName: 'Marcus Dorsey',
  location: 'Preston Hyundai of Millsboro',
  jobRole: 'Sales Consultant',
  supervisorName: 'Theresa Whalen'
});
assert.equal(preReg.status, 'pending_claim');

const activated = testDb.activateNewEmployeePassword({
  email: 'jordan.testhire@prestonmotor.com',
  employeeNumber: '9950',
  password: 'NewPassword9950!',
  phone: '(302) 555-9950',
  twoFactorEnabled: true
});
assert.equal(activated.status, 'active');

const otp = testDb.createOtpChallenge(activated.id, activated.phone, 'claim_verify', false);
const otpCheck = testDb.verifyOtpChallenge(otp.challengeId, otp.code);
assert.equal(otpCheck.ok, true);

const onboarded = testDb.completeOnboardingSetup(activated.id, {
  location: 'Boulevard Lincoln',
  startDate: '2026-12-03',
  soldCarsBefore: true,
  soldWhere: 'Preston Ford',
  soldAtPrestonBefore: true,
  jobRole: 'Luxury Specialist',
  supervisorName: 'Marcus Vance'
});
assert.equal(onboarded.onboardingCompleted, true);
assert.equal(onboarded.location, 'Boulevard Lincoln');
assert.equal(onboarded.soldAtPrestonBefore, true);
assert.equal(onboarded.systemAccess.crm.status, 'Provisioned');
assert.ok(testDb.getUserCheckIns(activated.id).length >= 6, 'Milestones Week 1..Day 365 scheduled');

// 3. Verify Natural Language KB Q&A + Search Logging
const qa = await parseAndAnswerQuestion('How do I log into CDK CRM on mobile and add a customer?');
assert.equal(qa.primaryArticle.id, 'kb-cdk-crm-basics');
assert.match(qa.answer, /launch\.cdkunify\.com|Unify/i);
testDb.logSearch({
  user: onboarded,
  query: qa.query,
  intent: qa.intent,
  matchedArticleId: qa.primaryArticle.id,
  matchedTitle: qa.primaryArticle.title,
  answerPreview: qa.answer
});

// 4. Verify AI Role-Play Simulation + Coaching Feedback Persistence
const rp1 = await processRoleplayTurn({
  scenarioId: 'rp-inbound-disclosure-price',
  messages: [{ role: 'prospect', text: 'What is your lowest cash price?' }],
  userMessage: 'Thank you for calling Boulevard Lincoln, this is Jordan speaking on a recorded line! Do you have a trade-in to include, and would 2:30 PM or 5:00 PM work for a test drive?',
  completeNow: true
});
assert.equal(rp1.completed, true);
assert.equal(rp1.evaluation.disclosurePassed, true);
assert.ok(rp1.evaluation.overallScore >= 80);
testDb.saveCoachingSession({
  user: onboarded,
  scenario: rp1.scenario,
  evaluation: rp1.evaluation,
  transcript: rp1.messages
});

// 5. Verify Admin Inspector sees Name, Email, Assigned Mentor, Employee #, Searches & AI Coaching
const inspector = testDb.getUserAdminInspector(onboarded.id);
assert.equal(inspector.user.employeeNumber, '9950');
assert.equal(inspector.user.assignedMentorName, 'Marcus Dorsey');
assert.equal(inspector.searches.length, 1);
assert.equal(inspector.coachingSessions.length, 1);

// 6. Verify Admin Invite Creation & Acceptance
const inv = testDb.createAdminInvite({ email: 'newadmin@prestonmotor.com', invitedByUser: { id: obi.id, name: obi.name } });
const newAdmin = testDb.acceptAdminInvite({
  inviteToken: inv.inviteToken,
  email: 'newadmin@prestonmotor.com',
  name: 'Sarah Executive',
  password: 'AdminPassword123!',
  phone: '(410) 555-1200'
});
assert.equal(newAdmin.roleType, 'admin');

// 7. Verify Manager Hub & Predictive Workforce Analytics
const mgrHub = testDb.getManagerWorkflowHub();
assert.ok(mgrHub.coachingDigest.length >= 1, 'Coaching digest surfaces new hires needing help');
const analytics = testDb.computeWorkforceAnalytics();
assert.ok(analytics.checkpointEscalations.length >= 1, 'GM missing check-in escalation detected');
assert.ok(analytics.rampVelocityAlerts.length >= 1, 'Ramp velocity alert detected');
assert.ok(analytics.absenceDriftAlerts.length >= 1, 'Absence & training drift detected');
assert.ok(analytics.managerRollups.length >= 3, 'Manager-level exit & retention rollups computed');

// 8. Verify Password Recovery (OTP purpose isolation + password hash update + session revocation)
const loginOtp = testDb.createOtpChallenge(activated.id, activated.phone, 'login_2fa', false);
const wrongPurposeCheck = testDb.verifyOtpChallenge(loginOtp.challengeId, loginOtp.code, 'password_reset');
assert.equal(wrongPurposeCheck.ok, false, 'Login 2FA OTP cannot be used for password_reset');

const resetOtp = testDb.createOtpChallenge(activated.id, activated.phone, 'password_reset', false);
const validResetCheck = testDb.verifyOtpChallenge(resetOtp.challengeId, resetOtp.code, 'password_reset');
assert.equal(validResetCheck.ok, true, 'Valid password_reset OTP verified');
const resetUser = testDb.resetUserPassword(validResetCheck.userId, 'RecoveredPass9950!');
assert.equal(resetUser.email, 'jordan.testhire@prestonmotor.com');

// 9. Verify Ask KB Submissions: Admin immediate publish vs. Non-Admin pending approval -> Manager Hub queue -> Admin approval
const adminKb = testDb.createCustomKbArticle({
  title: 'Preston Winter Lot Snow Removal Protocol',
  category: 'Operations & Lot Readiness',
  tags: ['snow', 'winter', 'lot', 'keys'],
  directAnswer: 'Pull front-line inventory back 6 feet before 6:00 PM when 2+ inches of snow is forecast.',
  content: 'Move front-line row back 6 feet and log key fobs in KeyTrak before plow arrival.',
  submittedByUser: {
    id: obi.id,
    name: obi.name,
    email: obi.email,
    roleType: 'admin',
    jobRole: obi.job_role,
    location: obi.location
  }
});
assert.equal(adminKb.status, 'approved', 'Admin KB submission should be approved immediately');
assert.ok(
  testDb.listCustomKbArticles().some((a) => a.id === adminKb.id),
  'Admin KB submission should immediately appear in active custom articles'
);
const qaAdminKb = await parseAndAnswerQuestion('What is the winter lot snow removal protocol?', testDb.listCustomKbArticles());
assert.equal(qaAdminKb.primaryArticle.id, adminKb.id, 'Admin KB entry immediately searchable in Ask KB');

const employeeKb = testDb.createCustomKbArticle({
  title: 'Boulevard Lincoln EV Charger Bay Etiquette',
  categories: ['Sales Consultants', 'Product & Lot Operations'],
  tags: ['ev', 'charger', 'boulevard', 'delivery'],
  directAnswer: 'Plug sold EV deliveries into Bay 2 Level-2 charger at least 3 hours prior to customer arrival.',
  content: 'Ensure 80%+ SOC before customer delivery walkthrough at Boulevard Lincoln.',
  submittedByUser: onboarded
});
assert.equal(employeeKb.status, 'pending_approval', 'Non-admin KB submission should require admin approval');
assert.deepEqual(employeeKb.categories, ['Sales Consultants', 'Product & Lot Operations']);
assert.equal(employeeKb.category, 'Sales Consultants • Product & Lot Operations');
assert.ok(
  !testDb.listCustomKbArticles().some((a) => a.id === employeeKb.id),
  'Pending non-admin KB submission must not be visible to all users before approval'
);
assert.equal(testDb.listUserPendingKbSubmissions(onboarded.id).length, 1, 'Submitter sees their pending submission');

const hubWithPending = testDb.getManagerWorkflowHub();
assert.ok(
  hubWithPending.pendingKbApprovals.some((p) => p.id === employeeKb.id),
  'Pending non-admin KB submission appears at top of Manager Workflow Hub'
);
assert.ok(testDb.listActiveAdmins().length >= 2, 'All active admins listed for notification dispatch');

const reviewed = testDb.reviewKbSubmission(employeeKb.id, {
  action: 'approve',
  adminUser: { id: obi.id, name: obi.name, roleType: 'admin' }
});
assert.equal(reviewed.status, 'approved', 'Admin approval transitions status to approved');
assert.ok(
  testDb.listCustomKbArticles().some((a) => a.id === employeeKb.id),
  'Approved KB entry becomes immediately visible to all users'
);
assert.ok(
  !testDb.getManagerWorkflowHub().pendingKbApprovals.some((p) => p.id === employeeKb.id),
  'Approved KB entry removed from pending Manager queue'
);

// 10. Verify Admin Delete Employee (prevents self-deletion, removes employee + check-ins/searches/coaching)
assert.throws(
  () => testDb.deleteUserByAdmin(obi.id, { id: obi.id }),
  /cannot delete your own/i,
  'Admin cannot delete their own signed-in account'
);
const deletedEmp = testDb.deleteUserByAdmin(onboarded.id, { id: obi.id, roleType: 'admin' });
assert.equal(deletedEmp.email, 'jordan.testhire@prestonmotor.com');
assert.equal(testDb.getUserById(onboarded.id), undefined, 'Deleted employee removed from users table');
assert.equal(testDb.getUserCheckIns(onboarded.id).length, 0, 'Deleted employee check-ins removed');
assert.equal(testDb.getUserCoachingSessions(onboarded.id).length, 0, 'Deleted employee coaching sessions removed');

// 11. Verify Manager Workflow Hub ONLY shows employees present in the User Directory
const directoryIds = new Set(testDb.listAllUsersForAdmin().map((u) => u.id));
const hubAfterDelete = testDb.getManagerWorkflowHub();
for (const item of hubAfterDelete.coachingDigest) {
  assert.ok(directoryIds.has(item.userId), `Coaching digest user ${item.employeeName} must exist in User Directory`);
}
for (const item of hubAfterDelete.stayInterviewPrompts) {
  assert.ok(directoryIds.has(item.userId), `Stay interview user ${item.employeeName} must exist in User Directory`);
}
for (const item of hubAfterDelete.anniversaryTriggers) {
  assert.ok(directoryIds.has(item.userId), `Anniversary user ${item.employeeName} must exist in User Directory`);
}
for (const item of hubAfterDelete.pendingWelcomePrompts) {
  assert.ok(directoryIds.has(item.userId), `Pending welcome user ${item.employeeName} must exist in User Directory`);
}
for (const item of hubAfterDelete.checkIns) {
  assert.ok(directoryIds.has(item.userId), `Check-in user ${item.employeeName} must exist in User Directory`);
}

// 12. Verify Mentor Candidates list only includes non-exited employees in the system & assignedMentorUserId links cleanly
const mentorCandidates = testDb.listMentorCandidates();
assert.ok(mentorCandidates.length >= 4, 'Mentor candidates returned from existing system users');
for (const mc of mentorCandidates) {
  assert.ok(directoryIds.has(mc.id), `Mentor candidate ${mc.name} must exist in User Directory`);
  assert.ok(!mc.metrics?.exited, `Exited employee ${mc.name} must not appear as a Mentor candidate`);
}
const chosenMentor = mentorCandidates.find((m) => m.email === 'kayla.bennett@prestonmotor.com') || mentorCandidates[0];
const mentoredHire = testDb.createPreRegisteredEmployee({
  name: 'Casey Mentored',
  email: 'casey.mentored@prestonmotor.com',
  employeeNumber: '9961',
  assignedMentorUserId: chosenMentor.id,
  location: 'Preston Hyundai of Millsboro',
  jobRole: 'Sales Consultant',
  supervisorName: 'Theresa Whalen'
});
assert.equal(mentoredHire.assignedMentorName, chosenMentor.name);
assert.equal(mentoredHire.assignedMentorEmail, chosenMentor.email);
assert.throws(
  () => testDb.createPreRegisteredEmployee({
    name: 'Invalid Mentor Hire',
    email: 'invalid.mentor@prestonmotor.com',
    employeeNumber: '9962',
    assignedMentorUserId: 'non-existent-user-id'
  }),
  /existing active employee/i,
  'Rejects assignedMentorUserId that is not an existing user in the system'
);

// 13. Verify New Employee Registration Email contains Web App Link & Employee Number
const { buildNewEmployeeRegistrationEmail, dispatchEmail } = await import('./comms.mjs');
const regEmail = buildNewEmployeeRegistrationEmail({
  name: mentoredHire.name,
  email: mentoredHire.email,
  employeeNumber: mentoredHire.employeeNumber,
  location: mentoredHire.location,
  role: mentoredHire.jobRole,
  supervisorName: mentoredHire.supervisorName,
  mentorName: mentoredHire.assignedMentorName,
  webAppUrl: 'https://onboarding.prestonmotor.com'
});
assert.match(regEmail.subject, /9961/, 'Registration email subject contains employee number');
assert.match(regEmail.body, /https:\/\/onboarding\.prestonmotor\.com/, 'Registration email body contains Web App link');
assert.match(regEmail.body, /newEmployee=1&email=casey\.mentored%40prestonmotor\.com&empNo=9961/, 'Registration email body contains prefilled activation link');
assert.match(regEmail.body, /Your Employee Number: 9961/, 'Registration email body explicitly lists Employee Number');
const loggedRegEmail = await dispatchEmail(testDb, {
  toEmail: mentoredHire.email,
  subject: regEmail.subject,
  body: regEmail.body,
  category: 'new_employee_registration'
});
assert.equal(loggedRegEmail.recipient, 'casey.mentored@prestonmotor.com');
assert.equal(loggedRegEmail.category, 'new_employee_registration');

// 14. Verify Upload / Update Date appears on Knowledge Base & SOP Library entries and Natural-Language Q&A responses (e.g., "Lincoln Loaners")
const kbMod = await import('./knowledge_base.mjs');
const lincolnArticle = testDb.createCustomKbArticle({
  title: 'Lincoln Loaners',
  categories: ['Product & Lot Operations', 'Sales Process'],
  tags: ['lincoln', 'loaner', 'loaners', 'service loaner'],
  directAnswer: 'Active Lincoln Loaners units are s196, s415, lm26032, and lm26105. Always verify driver license, insurance card, and signed Lincoln Luxury loaner agreement before releasing keys.',
  submittedByUser: {
    id: obi.id,
    name: obi.name,
    email: obi.email,
    roleType: 'admin',
    jobRole: obi.job_role,
    location: obi.location
  }
});
assert.equal(lincolnArticle.status, 'approved');
const expectedTodayLabel = kbMod.formatKbDateLabel(lincolnArticle.updatedAt);
assert.equal(lincolnArticle.uploadedDateLabel, expectedTodayLabel, 'Custom KB article exposes formatted uploadedDateLabel');

const combinedArticles = [...testDb.listCustomKbArticles(), ...kbMod.KNOWLEDGE_BASE_ARTICLES];
for (const art of combinedArticles) {
  assert.ok(art.uploadedAt, `Article ${art.id} has uploadedAt`);
  assert.ok(art.updatedAt, `Article ${art.id} has updatedAt`);
  assert.ok(art.uploadedDateLabel && /[A-Z][a-z]{2} \d{1,2}, \d{4}/.test(art.uploadedDateLabel), `Article ${art.id} has readable uploadedDateLabel (${art.uploadedDateLabel})`);
}

const loanerQa = await kbMod.parseAndAnswerQuestion('What is the latest policy regarding Lincoln loaners?', combinedArticles);
assert.equal(loanerQa.primaryArticle.title, 'Lincoln Loaners', 'Dedicated Lincoln Loaners entry ranks #1 for loaners query');
assert.equal(loanerQa.uploadedDateLabel, expectedTodayLabel, 'Q&A response exposes uploadedDateLabel');
assert.equal(loanerQa.primaryArticle.uploadedDateLabel, expectedTodayLabel, 'Q&A primaryArticle exposes uploadedDateLabel');
assert.ok(loanerQa.answer.includes(expectedTodayLabel), 'Synthesized Q&A answer text includes upload/update date');
for (const cit of loanerQa.citations) {
  assert.ok(cit.uploadedDateLabel && /[A-Z][a-z]{2} \d{1,2}, \d{4}/.test(cit.uploadedDateLabel), `Citation ${cit.title} includes uploadedDateLabel`);
}
const handbookCit = loanerQa.citations.find((c) => c.id === 'kb-employee-handbook');
if (handbookCit) {
  assert.equal(handbookCit.uploadedDateLabel, 'Jan 15, 2026', 'Older Employee Handbook citation displays Jan 15, 2026 for date comparison');
}

// 15. Verify Suggest Edits to Knowledge Entries & SOPs + Unified Admin Alerts + Immediate Combined KB Sync
const customEditSuggestion = testDb.createKbEditSuggestion({
  articleId: lincolnArticle.id,
  proposedTitle: 'Lincoln Loaners (Updated Fleet)',
  proposedCategories: ['Product & Lot Operations', 'Sales Process'],
  proposedTags: ['lincoln', 'loaner', 'loaners', 'lm26210'],
  proposedDirectAnswer: 'Active Lincoln Loaners units are s196, s415, lm26032, lm26105, and new unit lm26210. Verify DL, insurance, and signed Lincoln loaner agreement.',
  reason: 'Added newly arrived loaner unit lm26210 to active fleet.',
  submittedByUser: null,
  guestName: 'Showroom Floor Guest'
});
assert.equal(customEditSuggestion.status, 'pending');
assert.equal(customEditSuggestion.articleId, lincolnArticle.id);

const sopEditSuggestion = testDb.createKbEditSuggestion({
  articleId: 'kb-cdk-crm-basics',
  proposedTitle: 'CDK & VinSolutions CRM Quick-Start SOP (2026 Update)',
  proposedCategories: ['CRM & Systems', 'Sales Process'],
  proposedTags: ['cdk', 'crm', 'vinsolutions', 'up', 'lead'],
  proposedDirectAnswer: 'Log every showroom, phone, and internet up in VinSolutions within 10 minutes of greeting and verify mobile opt-in before sending texts.',
  reason: 'Updated SLA from 15 minutes to 10 minutes per Q4 sales desk policy.',
  submittedByUser: {
    id: chosenMentor.id,
    name: chosenMentor.name,
    email: chosenMentor.email,
    roleType: 'employee',
    jobRole: chosenMentor.jobRole,
    location: chosenMentor.location
  }
});
assert.equal(sopEditSuggestion.status, 'pending');

const alertsBefore = testDb.getAdminAlertsSummary();
assert.ok(alertsBefore.counts.pendingKbEditSuggestions >= 2, 'Admin Alerts includes pending KB/SOP edit suggestions');
assert.ok(
  alertsBefore.totalAlertCount ===
    alertsBefore.counts.pendingKbEditSuggestions +
    alertsBefore.counts.pendingKbSubmissions +
    alertsBefore.counts.openConcernReports +
    alertsBefore.counts.gmCheckpointEscalations,
  'totalAlertCount sums all Admin alert categories'
);

// Approve both the custom KB edit and the built-in SOP edit
const approvedCustomEdit = testDb.reviewKbEditSuggestion(customEditSuggestion.id, 'approve', obi.id);
assert.equal(approvedCustomEdit.status, 'approved');
const approvedSopEdit = testDb.reviewKbEditSuggestion(sopEditSuggestion.id, 'approve', obi.id);
assert.equal(approvedSopEdit.status, 'approved');

const syncedCombined = testDb.getCombinedKbArticles();
const cdkMatches = syncedCombined.filter((a) => a.id === 'kb-cdk-crm-basics');
assert.equal(cdkMatches.length, 1, 'Built-in SOP edit overrides in place without creating duplicate IDs');
assert.equal(cdkMatches[0].title, 'CDK & VinSolutions CRM Quick-Start SOP (2026 Update)');
assert.equal(cdkMatches[0].uploadedDateLabel, expectedTodayLabel, 'Overridden built-in SOP refreshes uploadedDateLabel to today');

const updatedLincolnQa = await kbMod.parseAndAnswerQuestion('Which units are in Lincoln loaners?', syncedCombined);
assert.ok(updatedLincolnQa.answer.includes('lm26210'), 'Approved KB edit immediately reflects in Q&A responses');

const alertsAfter = testDb.getAdminAlertsSummary();
assert.equal(alertsAfter.counts.pendingKbEditSuggestions, 0, 'Pending KB edit alerts clear once reviewed');

// 16. Verify File Attachments WHILE Submitting a KB Record AND AFTER Submission (Custom, Pending & Built-In SOP)
const sampleChecklistText = 'EV Delivery Checklist: Verify 80% SOC, include Ford Mobile Power Cord, pair FordPass app.';
const sampleChecklistB64 = Buffer.from(sampleChecklistText, 'utf8').toString('base64');
const evRecordWithFile = testDb.createCustomKbArticle({
  title: 'EV Delivery Charging & Cord SOP',
  categories: ['Product & Lot Operations', 'Sales Process'],
  tags: ['ev', 'charging', 'cord'],
  directAnswer: 'Charge all sold EVs to at least 80% SOC before Celebration Bay delivery.',
  attachments: [
    {
      fileName: 'EV_Delivery_Checklist_2026.txt',
      mimeType: 'text/plain',
      dataUrl: `data:text/plain;base64,${sampleChecklistB64}`
    }
  ],
  submittedByUser: {
    id: obi.id,
    name: obi.name,
    email: obi.email,
    roleType: 'admin',
    jobRole: obi.job_role,
    location: obi.location
  }
});
assert.equal(evRecordWithFile.attachments.length, 1, 'File attached while submitting KB record is persisted immediately');
assert.equal(evRecordWithFile.attachments[0].fileName, 'EV_Delivery_Checklist_2026.txt');

// Add a second file AFTER the KB record has already been submitted
const samplePdfB64 = Buffer.from('%PDF-1.4 Preston EV Charging Map', 'utf8').toString('base64');
const postAttachRes = testDb.addKbAttachments(
  evRecordWithFile.id,
  [
    {
      fileName: 'Autoplex_Level3_Charger_Map.pdf',
      mimeType: 'application/pdf',
      dataUrl: `data:application/pdf;base64,${samplePdfB64}`
    }
  ],
  {
    id: chosenMentor.id,
    name: chosenMentor.name,
    roleType: 'employee',
    jobRole: chosenMentor.jobRole
  }
);
assert.equal(postAttachRes.attachments.length, 2, 'Second file attached after submission appears on KB record');
const fetchedPdf = testDb.getKbAttachmentById(postAttachRes.addedAttachments[0].id, { includeDataUrl: true });
assert.ok(fetchedPdf && fetchedPdf.dataUrl.includes(samplePdfB64), 'Full attachment payload is retrievable by ID');

// Attach a file to a built-in baseline SOP after submission and verify combined KB + Q&A
const baselineAttach = testDb.addKbAttachments(
  'kb-no-internet-sop',
  [
    {
      fileName: 'Hotspot_USB_Tethering_QuickCard.txt',
      mimeType: 'text/plain',
      dataUrl: `data:text/plain;base64,${Buffer.from('Plug iPhone/Android via USB and enable Personal Hotspot.', 'utf8').toString('base64')}`
    }
  ],
  null,
  'Floor Sales Consultant'
);
assert.equal(
  baselineAttach.article.attachments.length,
  2,
  'Built-in baseline SOP retains its official downloadable PDF plus newly added files'
);
assert.ok(
  baselineAttach.article.attachments.some((a) => a.fileName === 'Hotspot_USB_Tethering_QuickCard.txt') &&
    baselineAttach.article.attachments.some((a) => a.id === 'kb-seed-att-no-internet-sop'),
  'Both user-uploaded file and official source PDF remain associated with record'
);

// Verify every baseline KB record has downloadable associated files and built-in attachment lookup works
const builtInCdkPdf = kbMod.getBuiltInKbAttachmentById('kb-seed-att-cdk-training');
assert.ok(builtInCdkPdf && builtInCdkPdf.fileName === 'CDK Training.pdf');
const cdkDiskUrl = new URL(`../web_app/${builtInCdkPdf.staticPath}`, import.meta.url);
assert.ok(fs.existsSync(cdkDiskUrl) && fs.statSync(cdkDiskUrl).size > 1000000, 'Official CDK Training.pdf exists on disk for download');

const qaWithAtt = await kbMod.parseAndAnswerQuestion(
  'Where is the EV_Delivery_Checklist_2026 or EV charging cord guide?',
  testDb.getCombinedKbArticles()
);
assert.equal(qaWithAtt.primaryArticle.id, evRecordWithFile.id);
assert.equal(qaWithAtt.attachments.length, 2, 'Q&A response returns all attached files for matched KB record');

// Verify "Test Account" New-Hire Lookup by Username (Full Name / Compact Name / Email Prefix) + Normalized Employee Number (# prefix)
const testAcct = testDb.createPreRegisteredEmployee({
  name: 'Test Account',
  email: 'test.account@prestonmotor.com',
  employeeNumber: '9876',
  assignedMentorName: 'Theresa Whalen',
  location: 'Preston Hyundai of Millsboro',
  jobRole: 'Sales Consultant',
  supervisorName: 'Theresa Whalen'
});
assert.equal(testAcct.status, 'pending_claim');

const byFullNameHashEmp = testDb.getUserByEmailAndEmpNo('Test Account', '#9876');
assert.ok(byFullNameHashEmp && byFullNameHashEmp.id === testAcct.id, 'Matches "Test Account" with #9876');
const byCompactEmp = testDb.getUserByEmailAndEmpNo('testaccount', 'Emp #09876');
assert.ok(byCompactEmp && byCompactEmp.id === testAcct.id, 'Matches compact "testaccount" with Emp #09876');

// Verify password policy enforcement (1 capital letter, 1 number, 1 special character, >= 8 chars)
for (const weakPw of ['Ab1!xyz', 'lowercase123!', 'NoNumbersHere!', 'NoSpecial1234']) {
  assert.throws(
    () =>
      testDb.activateNewEmployeePassword({
        identifier: 'Test Account',
        employeeNumber: '#9876',
        password: weakPw
      }),
    /must contain at least 8 characters total, 1 capital letter, 1 number, and 1 special character/
  );
}

const testAcctRandomPw = `PAG1-${crypto.randomBytes(8).toString('hex')}!`;
const activatedTestAcct = testDb.activateNewEmployeePassword({
  identifier: 'Test Account',
  employeeNumber: '#9876',
  password: testAcctRandomPw,
  phone: '(302) 555-9876',
  twoFactorEnabled: true
});
assert.equal(activatedTestAcct.status, 'active');

const loginByUsername = testDb.getUserByIdentifier('Test Account');
assert.ok(loginByUsername && loginByUsername.id === testAcct.id, 'Can look up user for Sign In by username "Test Account"');

const commsMod = await import('./comms.mjs');
const pwSetupMail = commsMod.buildNewHirePasswordSetupEmail({
  name: 'Test Account',
  email: 'test.account@prestonmotor.com',
  employeeNumber: '9876',
  location: 'Preston Hyundai of Millsboro',
  role: 'Sales Consultant',
  supervisorName: 'Theresa Whalen',
  mentorName: 'Theresa Whalen',
  webAppUrl: 'https://sending2obi-888.github.io/preston-onboarding',
  source: 'mobile'
});
assert.match(pwSetupMail.passwordSetupUrl, /createPassword=1&source=mobile/);
assert.match(pwSetupMail.body, /Test Account/);

// Verify Admin manual email & password update (updateUserAdminFields)
const allUsersBefore = testDb.listAllUsersForAdmin();
const anotherUser = allUsersBefore.find((u) => u.id !== testAcct.id);
assert.ok(anotherUser);

assert.throws(
  () => testDb.updateUserAdminFields(testAcct.id, { email: 'not-an-email' }),
  /Please enter a valid email address/
);

assert.throws(
  () => testDb.updateUserAdminFields(testAcct.id, { email: anotherUser.email }),
  /already assigned to another account/
);

assert.throws(
  () => testDb.updateUserAdminFields(testAcct.id, { newPassword: 'weakpassword' }),
  /must contain at least 8 characters total, 1 capital letter, 1 number, and 1 special character/
);

const manualNewPw = `Manual9-${crypto.randomBytes(6).toString('hex')}!`;
const updatedCreds = testDb.updateUserAdminFields(testAcct.id, {
  email: 'test.account.updated@prestonmotor.com',
  newPassword: manualNewPw
});
assert.equal(updatedCreds.email, 'test.account.updated@prestonmotor.com');
assert.equal(updatedCreds.status, 'active');

const rawAfterManual = testDb.getUserByEmail('test.account.updated@prestonmotor.com');
assert.ok(rawAfterManual);
const { verifyPassword } = await import('./db.mjs');
assert.equal(verifyPassword(testAcctRandomPw, rawAfterManual.password_hash), false, 'Old password must no longer match');
assert.equal(verifyPassword(manualNewPw, rawAfterManual.password_hash), true, 'New manual password must verify');

// Verify Admin manually setting password on a pending_claim user activates them immediately
const pendingHire = testDb.createPreRegisteredEmployee({
  name: 'Manual Pending Hire',
  email: 'pending.manual@prestonmotor.com',
  employeeNumber: '9877',
  assignedMentorName: 'Theresa Whalen',
  location: 'Preston Ford',
  jobRole: 'Sales Consultant',
  supervisorName: 'Theresa Whalen'
});
assert.equal(pendingHire.status, 'pending_claim');
const pendingActivatedPw = `Ready8-${crypto.randomBytes(6).toString('hex')}!`;
const activatedByAdmin = testDb.updateUserAdminFields(pendingHire.id, {
  email: 'pending.ready@prestonmotor.com',
  newPassword: pendingActivatedPw
});
assert.equal(activatedByAdmin.email, 'pending.ready@prestonmotor.com');
assert.equal(activatedByAdmin.status, 'active');
const rawPendingReady = testDb.getUserByEmail('pending.ready@prestonmotor.com');
assert.equal(verifyPassword(pendingActivatedPw, rawPendingReady.password_hash), true);

// Verify Multi-Device Cloud KB Sync (exportKbCloudPayload + mergeKbCloudPayload + mergeKbCloudPayloads)
const { mergeKbCloudPayloads, createEmptyCloudKbState } = await import('../web_app/engine/cloud_kb_sync.mjs');
const tmpDbPath2 = `/tmp/pag-onboarding-test-device2-${Date.now()}.sqlite`;
const { OnboardingDatabase: OnboardingDatabase2 } = await import('./db.mjs');
const device2Db = new OnboardingDatabase2(tmpDbPath2);

// Device 1 exports its approved & pending KB articles + attachments + edit suggestions
const device1Export = testDb.exportKbCloudPayload();
assert.ok(device1Export.customKbArticles.length > 0);
const cloudMerged = mergeKbCloudPayloads(createEmptyCloudKbState(), device1Export);
assert.equal(cloudMerged.changed, true);

// Device 2 (fresh device / unauthenticated guest or different user account) merges Cloud KB payload
const device2Changed = device2Db.mergeKbCloudPayload(cloudMerged.state);
assert.equal(device2Changed, true);
const device2Combined = device2Db.getCombinedKbArticles();
assert.ok(
  device2Combined.some((a) => a.id === evRecordWithFile.id),
  'Fresh Device 2 immediately sees approved custom KB entries from Device 1'
);

// Ensure stale pending_approval copy can NEVER overwrite an Admin-confirmed approved record
const stalePendingAttempt = mergeKbCloudPayloads(cloudMerged.state, {
  customKbArticles: [
    {
      ...device1Export.customKbArticles.find((a) => a.status === 'approved'),
      status: 'pending_approval',
      title: 'STALE PENDING SHOULD NOT WIN'
    }
  ]
});
const checkApprovedStillWins = stalePendingAttempt.state.customKbArticles.find(
  (a) => a.id === device1Export.customKbArticles.find((x) => x.status === 'approved').id
);
assert.equal(checkApprovedStillWins.status, 'approved');
assert.notEqual(checkApprovedStillWins.title, 'STALE PENDING SHOULD NOT WIN');

// Verify Admin KB Deletion (custom + built-in) & Multi-Device Cloud Tombstone Sync
assert.ok(
  testDb.getCombinedKbArticles().some((a) => a.id === evRecordWithFile.id),
  'Custom KB record exists before Admin deletion'
);
assert.ok(
  testDb.getCombinedKbArticles().some((a) => a.id === 'kb-2027-lincoln-nautilus'),
  'Built-in Lincoln Loaners KB record exists before Admin deletion'
);

const delCustomRes = testDb.deleteKbArticleByAdmin(evRecordWithFile.id);
assert.equal(delCustomRes.deletedId, evRecordWithFile.id);
assert.ok(
  !testDb.getCombinedKbArticles().some((a) => a.id === evRecordWithFile.id),
  'Deleted custom KB record is immediately removed from getCombinedKbArticles()'
);

const delBuiltInRes = testDb.deleteKbArticleByAdmin('kb-2027-lincoln-nautilus');
assert.equal(delBuiltInRes.deletedId, 'kb-2027-lincoln-nautilus');
assert.ok(
  !testDb.getCombinedKbArticles().some((a) => a.id === 'kb-2027-lincoln-nautilus'),
  'Deleted built-in KB record is immediately removed from getCombinedKbArticles()'
);

// Export deletion tombstones from Device 1 -> Cloud -> Device 2
const postDeleteExport = testDb.exportKbCloudPayload();
assert.ok(postDeleteExport.deletedKbArticleIds[evRecordWithFile.id]);
assert.ok(postDeleteExport.deletedKbArticleIds['kb-2027-lincoln-nautilus']);

const cloudAfterDelete = mergeKbCloudPayloads(cloudMerged.state, postDeleteExport);
assert.equal(cloudAfterDelete.changed, true);

const device2DeleteSynced = device2Db.mergeKbCloudPayload(cloudAfterDelete.state);
assert.equal(device2DeleteSynced, true);
const device2AfterDelete = device2Db.getCombinedKbArticles();
assert.ok(
  !device2AfterDelete.some((a) => a.id === evRecordWithFile.id),
  'Device 2 automatically removes custom KB entry deleted by Admin on Device 1'
);
assert.ok(
  !device2AfterDelete.some((a) => a.id === 'kb-2027-lincoln-nautilus'),
  'Device 2 automatically removes built-in KB entry deleted by Admin on Device 1'
);

// Verify Manual Admin Creation (createManualAdmin with selected username & password)
assert.throws(
  () => testDb.createManualAdmin({ username: 'a', password: 'Valid9!Password' }),
  /at least 2 characters/
);
assert.throws(
  () => testDb.createManualAdmin({ username: 'co_admin_sarah', password: 'weakpassword' }),
  /must contain at least 8 characters total, 1 capital letter, 1 number, and 1 special character/
);

const newAdminPw = `CoAdmin9-${crypto.randomBytes(6).toString('hex')}!`;
const createdManualAdmin = testDb.createManualAdmin({
  username: 'co_admin_sarah',
  password: newAdminPw
});
assert.equal(createdManualAdmin.username, 'co_admin_sarah');
assert.equal(createdManualAdmin.name, 'co_admin_sarah');
assert.equal(createdManualAdmin.roleType, 'admin');
assert.equal(createdManualAdmin.status, 'active');
assert.equal(createdManualAdmin.onboardingCompleted, true);
assert.match(createdManualAdmin.employeeNumber, /^ADM-\d{4}$/);

// Duplicate username must be rejected
assert.throws(
  () => testDb.createManualAdmin({ username: 'CO_ADMIN_SARAH', password: newAdminPw }),
  /already assigned/
);

// New Admin can immediately be looked up by exact username and verified with chosen password
const rawManualAdmin = testDb.getUserByIdentifier('co_admin_sarah');
assert.ok(rawManualAdmin && rawManualAdmin.id === createdManualAdmin.id);
assert.ok(
  rawManualAdmin.password_hash.startsWith('sha256:'),
  'Manual Admin password hash uses portable salted sha256:<salt>:<digest> format'
);
assert.equal(verifyPassword(newAdminPw, rawManualAdmin.password_hash), true);

// =========================================================
// MULTI-INSTANCE ENCRYPTED CLOUD DIRECTORY SYNC E2E TESTS
// =========================================================
const {
  sealDirectoryPayload,
  unsealDirectoryPayload,
  mergeDirectoryCloudPayloads,
  createEmptyCloudDirectoryState,
  isCloudSyncableUser,
  buildUserDeletionTombstones
} = await import('../web_app/engine/cloud_directory_sync.mjs');

// 1. Export directory payload from Instance 1 (testDb), seal -> verify zero plaintext -> unseal
const dirExport1 = testDb.exportDirectoryCloudPayload();
const exportedSarah = dirExport1.users.find((u) => u.username === 'co_admin_sarah');
assert.ok(exportedSarah, 'Manually created Admin is automatically included in Cloud Directory export');
assert.equal(exportedSarah.roleType, 'admin');
assert.equal(exportedSarah.status, 'active');
assert.ok(exportedSarah.passwordHash.startsWith('sha256:'));
assert.equal(isCloudSyncableUser(exportedSarah), true);

const sealedDir = await sealDirectoryPayload(dirExport1);
assert.ok(sealedDir.startsWith('v1:'), 'Directory payload is encrypted with v1:<nonce>:<mac>:<cipher>');
assert.ok(!sealedDir.includes('co_admin_sarah'), 'Encrypted seal hides admin username in transit/at rest');
assert.ok(!sealedDir.includes(newAdminPw), 'Plaintext password never appears anywhere');

// Tampering with 1 hex digit of MAC or ciphertext must fail authentication and return null
const sealParts = sealedDir.split(':');
const flippedMacChar = sealParts[2][0] === 'a' ? 'b' : 'a';
const tamperedSeal = `${sealParts[0]}:${sealParts[1]}:${flippedMacChar}${sealParts[2].slice(1)}:${sealParts[3]}`;
assert.equal(await unsealDirectoryPayload(tamperedSeal), null, 'Tampered MAC is rejected');

const unsealedDir = await unsealDirectoryPayload(sealedDir);
assert.ok(unsealedDir && Array.isArray(unsealedDir.users));
const cloudDirState1 = mergeDirectoryCloudPayloads(createEmptyCloudDirectoryState(), unsealedDir);
assert.equal(cloudDirState1.changed, true);

// 2. Sync encrypted Cloud Directory state onto completely separate Instance 2 (device2Db)
assert.equal(device2Db.getUserByIdentifier('co_admin_sarah'), null, 'Instance 2 does not have Sarah before sync');
const device2DirChanged = device2Db.mergeDirectoryCloudPayload(cloudDirState1.state);
assert.equal(device2DirChanged, true, 'Instance 2 merges newly created Admin from Cloud Directory');

const device2OverviewUsers = device2Db.listAllUsersForAdmin();
assert.ok(
  device2OverviewUsers.some((u) => u.username === 'co_admin_sarah' && u.roleType === 'admin' && u.status === 'active'),
  'Instance 2 Admin Portal overview immediately lists co_admin_sarah'
);
const device2SarahRaw = device2Db.getUserByIdentifier('co_admin_sarah');
assert.ok(device2SarahRaw, 'co_admin_sarah can be looked up by username on Instance 2');
assert.equal(
  verifyPassword(newAdminPw, device2SarahRaw.password_hash),
  true,
  'co_admin_sarah can immediately sign in on Instance 2 with her chosen password'
);

// 3. Delete co_admin_sarah on Instance 1 -> sync deletion tombstones -> removed on Instance 2
const actingObi = testDb.listActiveAdmins().find((u) => u.id !== createdManualAdmin.id);
const deletedSarah = testDb.deleteUserByAdmin(createdManualAdmin.id, actingObi);
const sarahTombstones = buildUserDeletionTombstones(deletedSarah, new Date(Date.now() + 5000).toISOString());
const cloudDirAfterDel = mergeDirectoryCloudPayloads(cloudDirState1.state, {
  deletedUserKeys: sarahTombstones
});
assert.equal(cloudDirAfterDel.changed, true);
assert.equal(device2Db.mergeDirectoryCloudPayload(cloudDirAfterDel.state), true);
assert.equal(
  device2Db.getUserByIdentifier('co_admin_sarah'),
  null,
  'Deleted Admin is removed across synced instances via deletion tombstones'
);

// 4. Verify untouched seeded demo accounts (9045, 8970, 9130, 9012) are excluded from Cloud Directory export
assert.ok(
  !dirExport1.users.some((u) => ['9045', '8970', '9130', '9012'].includes(String(u.employeeNumber))),
  'Untouched demo seed accounts (9045, 8970, 9130, 9012) are never exported to Cloud Directory'
);

// 5. Verify Michael Alexis multi-identifier login (email, email local-part, full name, zero-padded employee #0001 and #1)
const malexisInitialPw = `MAlexis1-${crypto.randomBytes(4).toString('hex')}!`;
const malexisUpdatedPw = `MAlexis2-${crypto.randomBytes(4).toString('hex')}!`;
const malexisCreated = testDb.createManualAdmin(
  {
    name: 'Michael Alexis',
    username: 'malexis@prestonmotor.com',
    email: 'malexis@prestonmotor.com',
    employeeNumber: '0001',
    password: malexisInitialPw
  },
  actingObi
);
testDb.updateUserAdminFields(
  malexisCreated.id,
  { username: 'malexis@prestonmotor.com', email: 'malexis@prestonmotor.com', newPassword: malexisUpdatedPw },
  actingObi
);
for (const ident of ['malexis@prestonmotor.com', 'malexis', 'Michael Alexis', '0001', '1']) {
  const candidates = testDb.getAllUsersByIdentifier(ident);
  assert.ok(
    candidates.some((c) => c.id === malexisCreated.id && verifyPassword(malexisUpdatedPw, c.password_hash)),
    `Michael Alexis matches login identifier "${ident}" with updated password`
  );
}

// 6. Verify Biometric (Fingerprint / Face WebAuthn) Registration, Challenge, Verification & Removal in SQLite DB
const malexisRaw = testDb.getUserById(malexisCreated.id);
const fakeCredId = `cred_${crypto.randomBytes(16).toString('base64url')}`;
const bioReg = testDb.registerBiometricCredential(malexisRaw, {
  credentialId: fakeCredId,
  publicKeyB64: crypto.randomBytes(32).toString('base64url'),
  transports: ['internal'],
  deviceLabel: 'Mac Touch ID / Passkey'
});
assert.equal(bioReg.ok, true);
assert.equal(bioReg.myCredentials.length, 1);

const bioChallenge = testDb.createBiometricChallenge({
  purpose: 'authenticate',
  identifier: 'malexis@prestonmotor.com'
});
assert.equal(bioChallenge.ok, true);
assert.ok(bioChallenge.allowCredentials.some((c) => c.credentialId === fakeCredId));

const validClientDataB64 = Buffer.from(
  JSON.stringify({
    type: 'webauthn.get',
    challenge: bioChallenge.challenge,
    origin: 'https://sending2obi-888.github.io'
  })
).toString('base64url');
const bioVerified = testDb.verifyBiometricChallenge({
  challengeId: bioChallenge.challengeId,
  credentialId: fakeCredId,
  clientDataJsonB64: validClientDataB64
});
assert.equal(bioVerified.ok, true, 'Biometric challenge & assertion verify cleanly');
assert.equal(bioVerified.credRow.user_id, malexisCreated.id);

// Replay of consumed challenge must fail
const replayAttempt = testDb.verifyBiometricChallenge({
  challengeId: bioChallenge.challengeId,
  credentialId: fakeCredId,
  clientDataJsonB64: validClientDataB64
});
assert.equal(replayAttempt.ok, false, 'Single-use biometric challenge rejects replay');

const afterRemove = testDb.removeBiometricCredential(fakeCredId, malexisRaw);
assert.equal(afterRemove.myCredentials.length, 0, 'Biometric credential removed cleanly');

// 7. Verify Administrator role protection (never silently demoted by conflicting employee delta),
//    Admin-first directory sorting, in-place non-admin promotion via createManualAdmin, and roleType updates
const futureTs = new Date(Date.now() + 60_000).toISOString();
testDb.mergeDirectoryCloudPayload({
  users: [
    {
      id: malexisCreated.id,
      name: 'Test Account',
      username: 'malexis@prestonmotor.com',
      email: 'sendit2obi@gmail.com',
      employeeNumber: '0001',
      passwordHash: malexisRaw.password_hash,
      roleType: 'employee',
      jobRole: 'Sales Consultant',
      status: 'active',
      createdAt: malexisCreated.createdAt,
      updatedAt: futureTs
    }
  ]
});
const afterConflictingEmpMerge = testDb.sanitizeUser(testDb.getUserById(malexisCreated.id));
assert.equal(
  afterConflictingEmpMerge.roleType,
  'admin',
  'Account (#0001) added via Manually Add Another Administrator is never silently demoted to employee'
);
assert.equal(afterConflictingEmpMerge.jobRole, 'Platform Administrator');

const sortedDirUsers = testDb.listAllUsersForAdmin();
const firstNonAdminIdx = sortedDirUsers.findIndex((u) => u.roleType !== 'admin');
const lastAdminIdx = sortedDirUsers.map((u) => u.roleType).lastIndexOf('admin');
assert.ok(
  firstNonAdminIdx === -1 || lastAdminIdx < firstNonAdminIdx,
  'All Administrators sort at the top of listAllUsersForAdmin()'
);

// Pre-register a non-admin employee (#0002), then promote them via createManualAdmin
const preReg0002 = testDb.createPreRegisteredEmployee({
  name: 'Test Promote Account',
  email: 'promote0002@prestonmotor.com',
  employeeNumber: '0002',
  location: 'Preston Hyundai of Millsboro',
  jobRole: 'Sales Consultant',
  supervisorName: 'Theresa Whalen',
  assignedMentorName: 'Obi Onyeador',
  assignedMentorEmail: 'oonyeador@prestonmotor.com'
});
assert.equal(preReg0002.roleType, 'employee');
const promoted0002 = testDb.createManualAdmin({
  username: 'promote_admin_0002',
  password: `Promoted9-${crypto.randomBytes(4).toString('hex')}!`,
  employeeNumber: '0002',
  createdByUser: actingObi
});
assert.equal(promoted0002.id, preReg0002.id, 'Existing non-admin #0002 promoted in-place');
assert.equal(promoted0002.roleType, 'admin');
assert.equal(promoted0002.jobRole, 'Platform Administrator');

// Explicit Admin role edit via updateUserAdminFields
const editedRole0002 = testDb.updateUserAdminFields(
  promoted0002.id,
  { roleType: 'manager' },
  actingObi
);
assert.equal(editedRole0002.roleType, 'manager');
const rePromoted0002 = testDb.updateUserAdminFields(
  promoted0002.id,
  { roleType: 'admin' },
  actingObi
);
assert.equal(rePromoted0002.roleType, 'admin');

try { fs.unlinkSync(tmpDbPath2); } catch {}
console.log('ALL BACKEND TESTS PASSED SUCCESSFULLY!');
try { fs.unlinkSync(tmpDbPath); } catch {}
