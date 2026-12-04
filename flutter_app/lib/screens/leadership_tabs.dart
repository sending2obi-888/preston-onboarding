import 'package:material_ui/material_ui.dart';
import '../services/onboarding_service.dart';

// =========================================================
// TAB 7: MANAGER WORKFLOW AUTOMATION & RETENTION
// =========================================================
class ManagerAutomationTab extends StatelessWidget {
  const ManagerAutomationTab({super.key});

  @override
  Widget build(BuildContext context) {
    final svc = OnboardingService.instance;
    return ListenableBuilder(
      listenable: svc,
      builder: (context, _) {
        final hub = svc.managerHub ?? {};
        final digest =
            List<Map<String, dynamic>>.from(hub['coachingDigest'] ?? []);
        final stayPrompts =
            List<Map<String, dynamic>>.from(hub['stayInterviewPrompts'] ?? []);
        final anniversaries =
            List<Map<String, dynamic>>.from(hub['anniversaryTriggers'] ?? []);
        final checkIns =
            List<Map<String, dynamic>>.from(hub['checkIns'] ?? []);

        return ListView(
          padding: const EdgeInsets.all(18),
          children: [
            const Text(
              'Weekly Coaching Digests',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 4),
            const Text(
              'Surfaces overdue modules, missed call disclosures, weak openers, and attendance drift automatically.',
              style: TextStyle(fontSize: 13, color: Colors.black54),
            ),
            const SizedBox(height: 10),
            ...digest.map((d) {
              final moments =
                  List<Map<String, dynamic>>.from(d['moments'] ?? []);
              return Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '${d['employeeName']} (#${d['employeeNumber']}) • ${d['location']}',
                        style: const TextStyle(
                            fontWeight: FontWeight.w800, fontSize: 15),
                      ),
                      Text(
                        'Day ${d['tenureDays']} • Mentor: ${d['assignedMentorName']}',
                        style: const TextStyle(
                            fontSize: 12, color: Colors.black54),
                      ),
                      const SizedBox(height: 8),
                      ...moments.map((m) => Container(
                            margin: const EdgeInsets.only(bottom: 6),
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                              color: m['severity'] == 'critical'
                                  ? const Color(0xFFFEE2E2)
                                  : const Color(0xFFFEF3C7),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              '${m['headline']}: ${m['detail']}',
                              style: const TextStyle(fontSize: 13),
                            ),
                          )),
                    ],
                  ),
                ),
              );
            }),
            const SizedBox(height: 12),
            const Text(
              'Day 60–90 Stay Interviews & Milestone Anniversaries',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            ...stayPrompts.map((si) => Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    title: Text(
                        'Stay Interview Due: ${si['employeeName']} (Day ${si['tenureDays']})',
                        style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text(
                        '${si['location']} • Uncover scheduling, pay, or role friction early'),
                  ),
                )),
            ...anniversaries.map((an) => Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    leading: const Icon(Icons.workspace_premium_outlined,
                        color: Colors.teal),
                    title: Text('${an['employeeName']} — ${an['milestone']}',
                        style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text(an['location'].toString()),
                  ),
                )),
            const SizedBox(height: 12),
            const Text(
              'Automated Check-In Prompts (Week 1 • Days 30, 60, 90, 180)',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            ...checkIns.take(12).map((ci) => Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    title: Text(
                        '${ci['employeeName'] ?? ''} — ${ci['milestoneLabel']}',
                        style: const TextStyle(
                            fontWeight: FontWeight.w600, fontSize: 14)),
                    subtitle: Text('Due: ${ci['dueDate']}'),
                    trailing: Chip(label: Text(ci['status'].toString())),
                  ),
                )),
          ],
        );
      },
    );
  }
}

// =========================================================
// TAB 8: PREDICTIVE WORKFORCE ANALYTICS
// =========================================================
class WorkforceAnalyticsTab extends StatelessWidget {
  const WorkforceAnalyticsTab({super.key});

  @override
  Widget build(BuildContext context) {
    final svc = OnboardingService.instance;
    return ListenableBuilder(
      listenable: svc,
      builder: (context, _) {
        final an = svc.workforceAnalytics ?? {};
        final summary = Map<String, dynamic>.from(an['summary'] ?? {});
        final gmFlags = List<Map<String, dynamic>>.from(
            an['checkpointEscalations'] ?? []);
        final rampAlerts =
            List<Map<String, dynamic>>.from(an['rampVelocityAlerts'] ?? []);
        final mgrRollups =
            List<Map<String, dynamic>>.from(an['managerRollups'] ?? []);

        return ListView(
          padding: const EdgeInsets.all(18),
          children: [
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: [
                _metricCard('PAG 90-Day Retention',
                    '${summary['group90DayRetentionPct'] ?? 86}%', 'vs 72.4% Industry'),
                _metricCard('GM Escalations',
                    '${summary['gmCheckpointEscalationsCount'] ?? 0}', 'Missing 30/60d'),
                _metricCard('Ramp Velocity Alerts',
                    '${summary['rampAlertsCount'] ?? 0}', 'Behind Cohort Pace'),
                _metricCard('Absence/Training Drift',
                    '${summary['driftAlertsCount'] ?? 0}', 'Call-Off Clusters'),
              ],
            ),
            const SizedBox(height: 16),
            const Text(
              '1. GM Escalations: Missing 30- or 60-Day Check-Ins',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            ...gmFlags.map((g) => Card(
                  color: const Color(0xFFFFF1F2),
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    title: Text(
                      '${g['employeeName']} (#${g['employeeNumber']}) -> Escalated to GM ${g['generalManager']}',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                    subtitle: Text(
                      '${g['location']} • Direct Manager: ${g['directManager']} • Missing: ${(g['missingMilestones'] as List? ?? []).join(', ')}',
                    ),
                  ),
                )),
            const SizedBox(height: 14),
            const Text(
              '2. Ramp Velocity vs. Store & Role Cohort',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            ...rampAlerts.map((r) => Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    title: Text(
                      '${r['employeeName']} — ${r['metricLabel']}',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                    subtitle: Text('${r['location']}\n${r['detail']}'),
                  ),
                )),
            const SizedBox(height: 14),
            const Text(
              '3. Manager-Level Exit & Retention Rollups',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            ...mgrRollups.map((m) => Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    title: Text(
                      '${m['managerName']} (${m['primaryLocation']})',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                    subtitle: Text(
                      'Retention: ${m['retentionRatePct']}% • Pre-Day-90 Exits: ${m['exitedBeforeDay90']} • High-Risk Active: ${m['highRiskActiveCount']}',
                    ),
                    trailing: Chip(
                      label: Text(m['coachingPriority'].toString()),
                    ),
                  ),
                )),
          ],
        );
      },
    );
  }

  Widget _metricCard(String label, String value, String sub) {
    return SizedBox(
      width: 168,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label,
                  style: const TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: Colors.black54)),
              const SizedBox(height: 4),
              Text(value,
                  style: const TextStyle(
                      fontSize: 22, fontWeight: FontWeight.w800)),
              Text(sub,
                  style: const TextStyle(fontSize: 11, color: Colors.black45)),
            ],
          ),
        ),
      ),
    );
  }
}

// =========================================================
// TAB 9: ADMIN BACK-END PORTAL
// =========================================================
class AdminPortalTab extends StatefulWidget {
  const AdminPortalTab({super.key});

  @override
  State<AdminPortalTab> createState() => _AdminPortalTabState();
}

class _AdminPortalTabState extends State<AdminPortalTab> {
  final _svc = OnboardingService.instance;
  final _nameCtrl = TextEditingController();
  final _empNoCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _mentorCtrl = TextEditingController(text: 'Marcus Dorsey');
  final _supCtrl = TextEditingController(text: 'Theresa Whalen');
  String _location = OnboardingService.prestonLocations.first;
  final String _role = OnboardingService.prestonRoles.first;

  final _inviteEmailCtrl = TextEditingController();
  String? _inviteFeedback;

  Future<void> _registerUser() async {
    if (_nameCtrl.text.isEmpty ||
        _emailCtrl.text.isEmpty ||
        _empNoCtrl.text.isEmpty) {
      return;
    }
    try {
      await _svc.adminPreRegisterEmployee(
        name: _nameCtrl.text,
        email: _emailCtrl.text,
        employeeNumber: _empNoCtrl.text,
        assignedMentorName: _mentorCtrl.text,
        location: _location,
        jobRole: _role,
        supervisorName: _supCtrl.text,
      );
      _nameCtrl.clear();
      _empNoCtrl.clear();
      _emailCtrl.clear();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
              content: Text('New employee pre-registered for login!')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    }
  }

  Future<void> _sendAdminInvite() async {
    if (_inviteEmailCtrl.text.isEmpty) return;
    try {
      final res = await _svc.adminInviteNewAdmin(_inviteEmailCtrl.text);
      final inv = Map<String, dynamic>.from(res['invite'] as Map);
      setState(() {
        _inviteFeedback =
            'Invite emailed to ${inv['email']} • Code: ${inv['inviteToken']}';
        _inviteEmailCtrl.clear();
      });
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    }
  }

  Future<void> _inspectUser(String userId) async {
    final detail = await _svc.fetchAdminUserDetail(userId);
    if (!mounted) return;
    final u = Map<String, dynamic>.from(detail['user'] as Map);
    final searches =
        List<Map<String, dynamic>>.from(detail['searches'] ?? []);
    final coaching =
        List<Map<String, dynamic>>.from(detail['coachingSessions'] ?? []);

    showDialog(
      context: context,
      builder: (_) => AlertDialog(
        title: Text('${u['name']} (#${u['employeeNumber']})'),
        content: SizedBox(
          width: 520,
          child: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Email: ${u['email']}'),
                Text('Assigned Mentor: ${u['assignedMentorName']}'),
                Text('Location: ${u['location']} • Role: ${u['jobRole']}'),
                const Divider(height: 22),
                Text(
                  'Knowledge Base Searches (${searches.length})',
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 6),
                if (searches.isEmpty)
                  const Text('No searches logged yet.',
                      style: TextStyle(color: Colors.black54)),
                ...searches.map((s) => Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: Text(
                          '• "${s['query']}" -> ${s['matchedTitle'] ?? ''}'),
                    )),
                const Divider(height: 22),
                Text(
                  'AI Coaching Sessions (${coaching.length})',
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 6),
                if (coaching.isEmpty)
                  const Text('No AI coaching sessions completed yet.',
                      style: TextStyle(color: Colors.black54)),
                ...coaching.map((c) => Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF8FAFC),
                        border: Border.all(color: Colors.black12),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        '${c['scenarioTitle']} — Score: ${c['overallScore']}/100\nFeedback: ${c['managerCoachingNote']}',
                        style: const TextStyle(fontSize: 13),
                      ),
                    )),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _svc,
      builder: (context, _) {
        final users = List<Map<String, dynamic>>.from(
            _svc.adminOverview?['users'] ?? []);

        return ListView(
          padding: const EdgeInsets.all(18),
          children: [
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text(
                      'Register New Employee for Login',
                      style:
                          TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _nameCtrl,
                      decoration: const InputDecoration(
                          labelText: 'Full Name', border: OutlineInputBorder()),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _emailCtrl,
                            decoration: const InputDecoration(
                                labelText: 'Email Address',
                                border: OutlineInputBorder()),
                          ),
                        ),
                        const SizedBox(width: 10),
                        SizedBox(
                          width: 140,
                          child: TextField(
                            controller: _empNoCtrl,
                            decoration: const InputDecoration(
                                labelText: 'Emp #',
                                border: OutlineInputBorder()),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _mentorCtrl,
                      decoration: const InputDecoration(
                          labelText: 'Assigned Mentor',
                          border: OutlineInputBorder()),
                    ),
                    const SizedBox(height: 10),
                    DropdownButtonFormField<String>(
                      initialValue: _location,
                      decoration: const InputDecoration(
                          labelText: 'Dealer Location',
                          border: OutlineInputBorder()),
                      items: OnboardingService.prestonLocations
                          .map((l) =>
                              DropdownMenuItem(value: l, child: Text(l)))
                          .toList(),
                      onChanged: (v) =>
                          setState(() => _location = v ?? _location),
                    ),
                    const SizedBox(height: 12),
                    FilledButton(
                      onPressed: _registerUser,
                      child: const Text('Save Employee Record'),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text(
                      'Invite New Administrator by Email',
                      style:
                          TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _inviteEmailCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Admin Invite Email',
                              border: OutlineInputBorder(),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        FilledButton(
                          onPressed: _sendAdminInvite,
                          child: const Text('Send Invite'),
                        ),
                      ],
                    ),
                    if (_inviteFeedback != null) ...[
                      const SizedBox(height: 10),
                      Text(_inviteFeedback!,
                          style: const TextStyle(
                              color: Colors.teal, fontWeight: FontWeight.w700)),
                    ],
                  ],
                ),
              ),
            ),
            const SizedBox(height: 14),
            const Text(
              'User Directory — Searches & AI Coaching Feedback',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            ...users.map((u) => Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    title: Text(
                      '${u['name']} (#${u['employeeNumber']})',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                    subtitle: Text(
                      '${u['email']}\nMentor: ${u['assignedMentorName']} • Searches: ${u['searchCount'] ?? 0} • Coaching: ${u['coachingSessionCount'] ?? 0}',
                    ),
                    isThreeLine: true,
                    trailing: OutlinedButton(
                      onPressed: () => _inspectUser(u['id'].toString()),
                      child: const Text('Inspect'),
                    ),
                  ),
                )),
          ],
        );
      },
    );
  }
}
