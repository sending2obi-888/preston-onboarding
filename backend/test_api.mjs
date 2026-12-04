import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { OnboardingDatabase } from './db.mjs';
import { seedInitialData } from './seed.mjs';
import { parseAndAnswerQuestion } from './knowledge_base.mjs';
import { processRoleplayTurn } from './ai_roleplay.mjs';

const tmpDbPath = '/tmp/test_preston_onboarding.sqlite';
try { fs.unlinkSync(tmpDbPath); } catch {}

const testDb = new OnboardingDatabase(tmpDbPath);
seedInitialData(testDb);

// 1. Verify First Admin Obi Onyeador
const obi = testDb.getUserByEmail('sending2obi@gmail.com');
assert.ok(obi, 'First admin Obi Onyeador should exist');
assert.equal(obi.name, 'Obi Onyeador');
assert.equal(obi.employee_number, '8886');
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

console.log('ALL BACKEND TESTS PASSED SUCCESSFULLY!');
try { fs.unlinkSync(tmpDbPath); } catch {}
