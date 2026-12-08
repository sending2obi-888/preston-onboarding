// Preston Automotive Group — AI Role-Play Prospect Simulator & Manager Coaching Feedback Engine

export const ROLEPLAY_SCENARIOS = [
  {
    id: 'rp-inbound-disclosure-price',
    title: 'Inbound Phone Up: Best-Price Shopper & Recorded-Line Disclosure',
    difficulty: 'Essential (Day 1–7)',
    focusSkills: ['Recorded-Line Call Disclosure', 'Warm Store Opener', 'Needs Discovery', 'Two-Option Appointment Close'],
    prospectName: 'Jordan Miller',
    prospectVehicle: '2026 Hyundai Tucson SEL Convenience',
    situation: 'Inbound sales call from a shopper looking at a Tucson online who immediately demands your "rock-bottom out-the-door price" before coming to Millsboro.',
    openingProspectLine: 'Hi, yeah, I\'m looking at a silver Hyundai Tucson on prestonmotor.com right now. Don\'t give me the runaround—what\'s your absolute lowest out-the-door cash price if I buy this week?',
    rubricReminder: 'State your name + Preston store + mandatory recorded-line disclosure right away, validate their question warmly, ask 1–2 quick needs/trade questions, and lock in a two-choice VIP test-drive time.'
  },
  {
    id: 'rp-showroom-think-about-it',
    title: 'Showroom Objection: "We Need to Think About It / Check One Other Store"',
    difficulty: 'Intermediate (Day 7–21)',
    focusSkills: ['Step 7 Trial Close (1–10 Scale)', 'Isolating Real Objection', 'Tying Back to Needs Assessment', 'Transparent AutoFi Desking'],
    prospectName: 'Dana & Chris Reynolds',
    prospectVehicle: '2026 Ford F-150 XLT 302A (6.5 ft Bed)',
    situation: 'You completed the walk-around and test drive at Boulevard Ford. You just presented AutoFi numbers and Dana says they want to leave and "sleep on it."',
    openingProspectLine: 'We really liked how the F-150 drove, and you\'ve been super helpful, but $695 a month is a big commitment. We never buy on the first visit—let us sleep on it and check one more dealer up the road.',
    rubricReminder: 'Stay calm and empathetic, use Step 7 ("On a scale of 1–10, how close are we on the truck itself?"), isolate whether it is vehicle fit vs. monthly payment/down payment, and offer a collaborative term/equity adjustment.'
  },
  {
    id: 'rp-trade-kbb-objection',
    title: 'Trade-In Friction: "KBB Says My Trade Is Worth $3,000 More"',
    difficulty: 'Intermediate (Day 14–30)',
    focusSkills: ['Empathy Without Arguing', 'Step 3 Physical Appraisal Explanation', 'Tax Credit Advantage', 'Holding Gross Integrity'],
    prospectName: 'Marcus Sterling',
    prospectVehicle: '2027 Lincoln Nautilus Reserve Hybrid',
    situation: 'At Boulevard Lincoln, Marcus is upset that our initial market valuation on his 2021 SUV came in at $24,500 when he printed a Kelly Blue Book "Excellent" estimate for $27,500.',
    openingProspectLine: 'Hold on—$24,500 for my trade? Kelly Blue Book online said $27,500 in Excellent condition! Are you guys trying to lowball me to make up for the price of the Nautilus?',
    rubricReminder: 'Agree that his vehicle is desirable, explain Lincoln Luxury transparency (live auction/reconditioning realities vs. generic KBB ranges, fewer than 3% of trades grade KBB Excellent without recon), highlight state trade-in sales tax savings, and invite him to walk the vehicle together with the appraiser.'
  },
  {
    id: 'rp-outbound-fqr-sms-optin',
    title: 'Outbound Lead Call: First Quality Response (<15 Min) & Video/SMS Opt-In',
    difficulty: 'Essential (BDC & Floor)',
    focusSkills: ['Outbound Recorded-Line Disclosure', 'TCPA SMS/Video Opt-In Consent', 'Confirming Availability', 'Setting Showroom Visit'],
    prospectName: 'Taylor Brooks',
    prospectVehicle: '2026 Jeep Grand Cherokee Limited 4x4',
    situation: 'Taylor submitted an internet lead 6 minutes ago asking if the Baltic Gray Grand Cherokee is actually on the lot at Preston CDJR and whether it has a third row.',
    openingProspectLine: 'Hello? Who\'s calling?',
    rubricReminder: 'Deliver a crisp outbound greeting with recorded-line disclosure, answer both questions directly (confirm stock availability + clarify 2-row Grand Cherokee vs. 3-row Grand Cherokee L side-by-side), ask permission to text a 60-second CRM Video (TCPA opt-in), and propose two appointment times.'
  }
];

function evaluateTranscriptHeuristically(scenario, messages) {
  const userTurns = messages.filter((m) => m.role === 'user').map((m) => m.text || '');
  const allUserText = userTurns.join(' \n ').toLowerCase();
  const firstTurn = (userTurns[0] || '').toLowerCase();
  const secondTurn = (userTurns[1] || '').toLowerCase();
  const earlyText = `${firstTurn} ${secondTurn}`;

  const needsCallDisclosure = scenario.id === 'rp-inbound-disclosure-price' || scenario.id === 'rp-outbound-fqr-sms-optin';
  const statedRecordedLine = /record(ed|ing)|monitor(ed|ing)|quality assurance/.test(earlyText);
  const statedStoreOrName = /preston|boulevard|lincoln|hyundai|ford|cdjr|my name is|this is /.test(firstTurn);
  const statedSmsOptIn = /permission to text|ok if i text|okay to text|opt.?in|send you a (quick )?(video|text)|mind if i text/.test(allUserText);
  const usedTrialClose = /1\s*(to|-|through)\s*10|scale of 1|aside from (the )?(price|payment)|other than (the )?(payment|price)/.test(allUserText);
  const askedDiscoveryQuestion = (allUserText.match(/\?/g) || []).length >= 2 || /trade|financ|leas|daily|looking for|important to you|what brings/.test(allUserText);
  const offeredAppointmentCta = /today|tomorrow|afternoon|evening|morning|\d{1,2}(:\d{2})?\s*(am|pm)|appointment|stop by|test drive|walk the/.test(allUserText);
  const prematureDiscount = /knock off \$?\d|drop the price by|i can take \$?\d+ off right now|guaranteed apr/.test(allUserText);

  let openerScore = 65;
  if (statedStoreOrName) openerScore += 18;
  if (firstTurn.length >= 45) openerScore += 10;
  if (needsCallDisclosure && statedRecordedLine) openerScore += 7;
  if (needsCallDisclosure && !statedRecordedLine) openerScore -= 18;
  openerScore = Math.max(30, Math.min(98, openerScore));

  let disclosurePassed = true;
  if (needsCallDisclosure && !statedRecordedLine) disclosurePassed = false;
  if (scenario.id === 'rp-outbound-fqr-sms-optin' && !statedSmsOptIn && userTurns.length >= 2) {
    // Soft deduction if forgot SMS opt-in, hard miss if also missed recorded line
    if (!statedRecordedLine) disclosurePassed = false;
  }

  let objectionScore = 68;
  if (askedDiscoveryQuestion) objectionScore += 12;
  if (scenario.id === 'rp-showroom-think-about-it' && usedTrialClose) objectionScore += 15;
  if (scenario.id === 'rp-trade-kbb-objection' && /tax|recondition|apprais|market|walk/.test(allUserText)) objectionScore += 15;
  if (offeredAppointmentCta) objectionScore += 8;
  if (prematureDiscount) objectionScore -= 20;
  objectionScore = Math.max(35, Math.min(98, objectionScore));

  const disclosureScore = disclosurePassed ? (statedSmsOptIn || scenario.id !== 'rp-outbound-fqr-sms-optin' ? 100 : 82) : 35;
  const overallScore = Math.round(openerScore * 0.3 + disclosureScore * 0.3 + objectionScore * 0.4);

  const strengths = [];
  const improvements = [];

  if (statedStoreOrName) strengths.push('Strong professional greeting identifying yourself and your Preston rooftop.');
  else improvements.push('Weak call/showroom opener: always state your name and Preston dealership immediately to build authority and warmth.');

  if (needsCallDisclosure) {
    if (statedRecordedLine) {
      strengths.push('Delivered the mandatory recorded-line disclosure clearly at the start of the call.');
    } else {
      improvements.push('CRITICAL COMPLIANCE MISS: Did not state the required recorded-line disclosure ("speaking on a recorded line") within the opening turns.');
    }
  }

  if (scenario.id === 'rp-outbound-fqr-sms-optin') {
    if (statedSmsOptIn) strengths.push('Properly requested TCPA verbal opt-in before texting a CRM walk-around video.');
    else improvements.push('Ask explicit permission ("Is it okay if I text you a 60-second video?") to satisfy TCPA opt-in rules.');
  }

  if (scenario.id === 'rp-showroom-think-about-it') {
    if (usedTrialClose) strengths.push('Used Preston Step 7 (1–10 Trial Close / isolating vehicle fit before adjusting terms).');
    else improvements.push('Use the Step 7 Trial Close ("On a scale of 1–10, how close are we on the vehicle itself?") before re-working numbers.');
  }

  if (askedDiscoveryQuestion) strengths.push('Used open-ended discovery questions instead of lecturing.');
  else improvements.push('Ask at least 2 discovery/needs questions (trade-in, timeline, key features) to earn leverage before quoting.');

  if (offeredAppointmentCta) strengths.push('Closed with a concrete next-step / two-choice appointment CTA.');
  else improvements.push('End with a specific two-option appointment ask (e.g., "Does 2:15 PM or 5:30 PM work better?").');

  if (prematureDiscount) {
    improvements.push('Avoid giving unauthorized floor discounts or guaranteed APR claims without desk/AutoFi review.');
  }

  const managerSummary = [
    disclosurePassed ? 'Disclosure compliant.' : 'Missed mandatory recorded-line call disclosure.',
    openerScore >= 75 ? `Solid opener (${openerScore}/100).` : `Weak opener (${openerScore}/100)—needs crisper store greeting.`,
    improvements[0] || 'Ready for live showroom/phone ups with routine mentor check-in.'
  ].join(' ');

  return {
    overallScore,
    openerScore,
    disclosurePassed,
    objectionScore,
    strengths: strengths.slice(0, 4),
    improvements: improvements.slice(0, 4),
    managerCoachingNote: managerSummary
  };
}

function generateNextProspectReply(scenario, messages, userMessage) {
  const userTurnsCount = messages.filter((m) => m.role === 'user').length;
  const u = userMessage.toLowerCase();

  if (scenario.id === 'rp-inbound-disclosure-price') {
    if (userTurnsCount === 1) {
      const noticedDisclosure = /record/.test(u);
      return noticedDisclosure
        ? 'Okay, no problem on the recorded line. Yeah, I actually do have a 2019 Honda CR-V with about 68,000 miles I might trade in, and I\'m financing. Can you confirm that silver Tucson SEL is physically there today and give me an idea of how your pricing works?'
        : 'Gotcha. Look, another dealer up north quoted me $1,500 under MSRP online, til I read the fine print and saw $2,900 in surprise add-on fees. I also have a 2019 CR-V to trade. Is that Tucson actually on your lot right now?';
    }
    if (userTurnsCount === 2) {
      return 'That actually sounds way more straightforward than the last place I called. If you can have the Tucson pulled up front and get eyes on my CR-V right away so I\'m not stuck there for four hours, I could swing by after 4:30 PM today.';
    }
    return '4:45 PM works great. Text me the address and your name card so I know who to ask for at the front desk. See you shortly!';
  }

  if (scenario.id === 'rp-showroom-think-about-it') {
    if (userTurnsCount === 1) {
      if (/1.*10|scale/.test(u)) {
        return 'Honestly? On the truck itself, it\'s probably a 9.5 out of 10—the 6.5-foot bed and 302A package are exactly what Chris needs for towing. It\'s really just the $695 monthly payment; we were hoping to stay closer to $625.';
      }
      return 'It\'s not that we don\'t like the F-150—the truck fits everything we asked for. We just had $625 a month in our heads, so seeing $695 at 60 months gave us sticker shock.';
    }
    if (userTurnsCount === 2) {
      return 'Oh, I didn\'t realize that quote was at 60 months with only $1,000 down. We actually planned on putting $3,500 down on our debit card, and 72 months is fine if there\'s no prepayment penalty.';
    }
    return 'If moving to 72 months with our $3,500 down puts us right around $618 a month with our trade already locked in, let\'s do it—no need to drive anywhere else!';
  }

  if (scenario.id === 'rp-trade-kbb-objection') {
    if (userTurnsCount === 1) {
      return 'Fair enough, I do know it needs two rear tires and there\'s a scuff on the rear bumper from a parking garage. Wait—how much does the trade-in tax credit actually save me on the Nautilus?';
    }
    if (userTurnsCount === 2) {
      return 'Okay, factoring in the tax savings and not having to put $1,100 into tires myself puts us a lot closer. Would your appraiser really walk out to my SUV with both of us right now and take one more look if I wrap this up today?';
    }
    return 'I respect that you explained the numbers instead of playing games. Let\'s walk out to my SUV with your manager—if we can split that remaining gap, I\'m ready to take the Nautilus home.';
  }

  // Outbound FQR & SMS opt-in
  if (userTurnsCount === 1) {
    return 'Oh, hey! That was super fast—I literally clicked submit five minutes ago. Yeah, does that Baltic Gray Grand Cherokee Limited have the third-row seat, or is it just two rows?';
  }
  if (userTurnsCount === 2) {
    return 'Ah, good catch—we definitely need the third row for our kids\' lacrosse gear, so the Grand Cherokee L makes way more sense. Sure, you have my permission to text me a quick video of the L you have out front!';
  }
  return 'Awesome, send that video over and put me down for 5:15 PM today so my spouse and I can test drive the Grand Cherokee L. Thanks!';
}

export async function processRoleplayTurn({ scenarioId, messages, userMessage, completeNow = false, geminiApiKey = '' }) {
  const scenario = ROLEPLAY_SCENARIOS.find((s) => s.id === scenarioId) || ROLEPLAY_SCENARIOS[0];
  const updatedMessages = [...messages];

  if (userMessage && String(userMessage).trim()) {
    updatedMessages.push({
      role: 'user',
      text: String(userMessage).trim(),
      at: new Date().toISOString()
    });
  }

  const userTurns = updatedMessages.filter((m) => m.role === 'user').length;
  const shouldComplete = completeNow || userTurns >= 3;

  let prospectReply = '';
  const apiKey = geminiApiKey || (typeof process !== 'undefined' ? process.env?.GEMINI_API_KEY : '') || '';

  if (apiKey && userMessage) {
    try {
      const historyText = updatedMessages
        .map((m) => `${m.role === 'user' ? 'Sales Consultant' : `Prospect (${scenario.prospectName})`}: ${m.text}`)
        .join('\n');
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{
                text: `You are role-playing as realistic car buyer "${scenario.prospectName}" shopping for a ${scenario.prospectVehicle} at Preston Automotive Group. Situation: ${scenario.situation}. Respond in 2-3 natural spoken sentences ONLY as the customer. ${shouldComplete ? 'This is the final turn—respond naturally to wrap up the conversation based on how well the consultant handled your concern.' : 'Keep the objection realistic but fair if the consultant uses empathy, disclosures, and discovery.'}`
              }]
            },
            contents: [{ role: 'user', parts: [{ text: historyText }] }],
            generationConfig: { temperature: 0.5, maxOutputTokens: 220 }
          })
        }
      );
      if (resp.ok) {
        const data = await resp.json();
        prospectReply = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || '';
      }
    } catch {
      // Fallback to built-in prospect persona
    }
  }

  if (!prospectReply && userMessage) {
    prospectReply = generateNextProspectReply(scenario, updatedMessages, userMessage);
  }

  if (prospectReply) {
    updatedMessages.push({
      role: 'prospect',
      text: prospectReply,
      at: new Date().toISOString()
    });
  }

  const evaluation = evaluateTranscriptHeuristically(scenario, updatedMessages);

  return {
    scenario,
    messages: updatedMessages,
    completed: shouldComplete,
    turnCount: userTurns,
    evaluation
  };
}
