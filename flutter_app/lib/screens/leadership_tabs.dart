import 'package:flutter/services.dart';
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
        final isAdmin = svc.currentUser?['roleType'] == 'admin';
        final rawDirUsers = svc.adminOverview?['users'];
        final Set<String>? dirUserIds = rawDirUsers is List
            ? rawDirUsers
                .map((u) => (u as Map)['id']?.toString() ?? '')
                .where((id) => id.isNotEmpty)
                .toSet()
            : null;
        bool inDirectory(dynamic uid) {
          if (dirUserIds == null) return true;
          final s = (uid ?? '').toString();
          return s.isNotEmpty && dirUserIds.contains(s);
        }

        final pendingKb =
            List<Map<String, dynamic>>.from(hub['pendingKbApprovals'] ?? [])
                .where((p) =>
                    (p['submittedByUserId'] ?? '').toString().isEmpty ||
                    inDirectory(p['submittedByUserId']))
                .toList();
        final digest =
            List<Map<String, dynamic>>.from(hub['coachingDigest'] ?? [])
                .where((d) => inDirectory(d['userId']))
                .toList();
        final stayPrompts =
            List<Map<String, dynamic>>.from(hub['stayInterviewPrompts'] ?? [])
                .where((si) => inDirectory(si['userId']))
                .toList();
        final anniversaries =
            List<Map<String, dynamic>>.from(hub['anniversaryTriggers'] ?? [])
                .where((an) => inDirectory(an['userId']))
                .toList();
        final checkIns =
            List<Map<String, dynamic>>.from(hub['checkIns'] ?? [])
                .where((ci) => inDirectory(ci['userId']))
                .toList();

        return ListView(
          padding: const EdgeInsets.all(18),
          children: [
            Card(
              color: pendingKb.isNotEmpty
                  ? const Color(0xFFFFFBEB)
                  : Colors.white,
              margin: const EdgeInsets.only(bottom: 16),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Knowledge Base Approval Requests',
                                style: TextStyle(
                                    fontSize: 17, fontWeight: FontWeight.w800),
                              ),
                              SizedBox(height: 3),
                              Text(
                                'Non-admin Ask KB contributions awaiting Admin approval to publish to all users.',
                                style: TextStyle(
                                    fontSize: 12.5, color: Colors.black54),
                              ),
                            ],
                          ),
                        ),
                        Chip(
                          backgroundColor: pendingKb.isNotEmpty
                              ? const Color(0xFFFEF3C7)
                              : const Color(0xFFDCFCE7),
                          label: Text(
                            '${pendingKb.length} Pending',
                            style: const TextStyle(
                                fontWeight: FontWeight.w700, fontSize: 12),
                          ),
                        ),
                      ],
                    ),
                    if (pendingKb.isNotEmpty) ...[
                      const SizedBox(height: 12),
                      ...pendingKb.map((req) {
                        final id = req['id'].toString();
                        final reqAtts = (req['attachments'] as List? ?? [])
                            .whereType<Map>()
                            .map((a) => Map<String, dynamic>.from(a))
                            .toList();
                        return Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: const Color(0xFFE5C578)),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${req['category']} • Uploaded ${OnboardingService.formatKbDate(req)} • Submitted by ${req['submittedByName'] ?? 'Team Member'} (${req['submittedByRole'] ?? 'Employee'} • ${req['submittedByLocation'] ?? 'PAG'})',
                                style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: Color(0xFF1363C6),
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                req['title'].toString(),
                                style: const TextStyle(
                                    fontSize: 15, fontWeight: FontWeight.w800),
                              ),
                              const SizedBox(height: 6),
                              Text(
                                'Direct Answer: ${req['directAnswer']}',
                                style: const TextStyle(fontSize: 13.5),
                              ),
                              if ((req['content'] ?? '').toString().isNotEmpty &&
                                  req['content'] != req['directAnswer']) ...[
                                const SizedBox(height: 6),
                                Text(
                                  req['content'].toString(),
                                  style: const TextStyle(
                                      fontSize: 12.5, color: Colors.black87),
                                ),
                              ],
                              if (reqAtts.isNotEmpty) ...[
                                const SizedBox(height: 8),
                                Wrap(
                                  spacing: 6,
                                  runSpacing: 6,
                                  children: reqAtts.map((att) {
                                    final fName =
                                        (att['fileName'] ?? 'file').toString();
                                    final sizeLbl =
                                        (att['sizeLabel'] ?? '').toString();
                                    return ActionChip(
                                      avatar: const Icon(Icons.download_rounded,
                                          size: 15, color: Color(0xFF1363C6)),
                                      backgroundColor: const Color(0xFFF0F7FF),
                                      label: Text(
                                        sizeLbl.isNotEmpty
                                            ? 'Download $fName ($sizeLbl)'
                                            : 'Download $fName',
                                        style: const TextStyle(
                                            fontSize: 11.5,
                                            fontWeight: FontWeight.w600),
                                      ),
                                      onPressed: () async {
                                        try {
                                          final saved = await svc
                                              .saveAttachmentToDevice(att);
                                          if (saved && context.mounted) {
                                            ScaffoldMessenger.of(context)
                                                .showSnackBar(
                                              SnackBar(
                                                  content: Text(
                                                      'Downloaded "$fName" to device!')),
                                            );
                                          }
                                        } catch (e) {
                                          if (context.mounted) {
                                            ScaffoldMessenger.of(context)
                                                .showSnackBar(
                                              SnackBar(
                                                  content: Text(e.toString())),
                                            );
                                          }
                                        }
                                      },
                                    );
                                  }).toList(),
                                ),
                              ],
                              const SizedBox(height: 10),
                              Wrap(
                                spacing: 8,
                                runSpacing: 8,
                                alignment: WrapAlignment.end,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  OutlinedButton.icon(
                                    onPressed: () async {
                                      try {
                                        final picked =
                                            await svc.pickFilesFromDevice();
                                        if (picked.isNotEmpty) {
                                          await svc.addAttachmentsToKbRecord(
                                            articleId: id,
                                            attachments: picked,
                                          );
                                          if (context.mounted) {
                                            ScaffoldMessenger.of(context)
                                                .showSnackBar(
                                              SnackBar(
                                                content: Text(
                                                    'Attached ${picked.length} file(s) to "${req['title']}"!'),
                                              ),
                                            );
                                          }
                                        }
                                      } catch (e) {
                                        if (context.mounted) {
                                          ScaffoldMessenger.of(context)
                                              .showSnackBar(
                                            SnackBar(
                                                content: Text(e.toString())),
                                          );
                                        }
                                      }
                                    },
                                    icon:
                                        const Icon(Icons.attach_file, size: 16),
                                    label: const Text('Add Files'),
                                  ),
                                  if (isAdmin) ...[
                                    OutlinedButton(
                                      onPressed: () async {
                                        await svc.reviewKbSubmission(
                                            id, 'reject');
                                        if (context.mounted) {
                                          ScaffoldMessenger.of(context)
                                              .showSnackBar(
                                            const SnackBar(
                                              content: Text(
                                                  'Knowledge Base submission declined.'),
                                            ),
                                          );
                                        }
                                      },
                                      child: const Text('Decline'),
                                    ),
                                    FilledButton.icon(
                                      onPressed: () async {
                                        await svc.reviewKbSubmission(
                                            id, 'approve');
                                        if (context.mounted) {
                                          ScaffoldMessenger.of(context)
                                              .showSnackBar(
                                            const SnackBar(
                                              content: Text(
                                                  'Approved & published to all users immediately!'),
                                            ),
                                          );
                                        }
                                      },
                                      icon: const Icon(
                                          Icons.check_circle_outline,
                                          size: 18),
                                      label: const Text('Approve & Publish'),
                                    ),
                                  ] else
                                    const Chip(
                                      label: Text('Awaiting Admin Approval'),
                                    ),
                                ],
                              ),
                            ],
                          ),
                        );
                      }),
                    ],
                  ],
                ),
              ),
            ),
            const Text(
              'Weekly Coaching Digests',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 4),
            const Text(
              'Surfaces overdue modules, missed call disclosures, weak openers, and attendance drift for active directory employees.',
              style: TextStyle(fontSize: 13, color: Colors.black54),
            ),
            const SizedBox(height: 10),
            if (digest.isEmpty)
              const Card(
                margin: EdgeInsets.only(bottom: 10),
                child: Padding(
                  padding: EdgeInsets.all(16),
                  child: Text(
                    'No active directory employees currently flagged for coaching interventions.',
                    style: TextStyle(color: Colors.black54, fontSize: 13.5),
                  ),
                ),
              ),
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
            if (stayPrompts.isEmpty && anniversaries.isEmpty)
              const Card(
                margin: EdgeInsets.only(bottom: 8),
                child: Padding(
                  padding: EdgeInsets.all(16),
                  child: Text(
                    'All 60–90 day stay interviews and milestone recognitions are up to date.',
                    style: TextStyle(color: Colors.black54, fontSize: 13.5),
                  ),
                ),
              ),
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
            if (checkIns.isEmpty)
              const Card(
                margin: EdgeInsets.only(bottom: 8),
                child: Padding(
                  padding: EdgeInsets.all(16),
                  child: Text(
                    'No active directory employee check-ins scheduled.',
                    style: TextStyle(color: Colors.black54, fontSize: 13.5),
                  ),
                ),
              ),
            ...checkIns.take(12).map((ci) => Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    title: Text(
                        '${ci['employeeName'] ?? ''} — ${ci['milestoneLabel']}',
                        style: const TextStyle(
                            fontWeight: FontWeight.w600, fontSize: 14)),
                    subtitle: Text('${ci['location'] ?? ''} • Due: ${ci['dueDate']}'),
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
  String? _selectedMentorId;
  final _supCtrl = TextEditingController(text: 'Theresa Whalen');
  String _location = OnboardingService.prestonLocations.first;
  final String _role = OnboardingService.prestonRoles.first;

  final _inviteEmailCtrl = TextEditingController();
  final _manualAdminUsernameCtrl = TextEditingController();
  final _manualAdminNameCtrl = TextEditingController();
  final _manualAdminEmailCtrl = TextEditingController();
  final _manualAdminEmpNoCtrl = TextEditingController();
  final _manualAdminPwCtrl = TextEditingController();
  final _manualAdminConfirmPwCtrl = TextEditingController();
  bool _obscureManualAdminPw = true;
  bool _creatingManualAdmin = false;
  Map<String, dynamic>? _lastCreatedManualAdmin;
  final _kbManageSearchCtrl = TextEditingController();
  String _kbManageQuery = '';
  String? _inviteFeedback;
  Map<String, dynamic>? _lastRegistrationEmail;

  Future<void> _registerUser() async {
    if (_nameCtrl.text.trim().isEmpty ||
        _emailCtrl.text.trim().isEmpty ||
        _empNoCtrl.text.trim().isEmpty) {
      return;
    }
    final candidates = _svc.mentorCandidates;
    if (candidates.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('No existing employees available to assign as Mentor.'),
        ),
      );
      return;
    }
    final selectedMentor = candidates.firstWhere(
      (m) => m['id'].toString() == _selectedMentorId,
      orElse: () => candidates.first,
    );

    try {
      final res = await _svc.adminPreRegisterEmployee(
        name: _nameCtrl.text.trim(),
        email: _emailCtrl.text.trim(),
        employeeNumber: _empNoCtrl.text.trim(),
        assignedMentorUserId: selectedMentor['id'].toString(),
        assignedMentorName: selectedMentor['name'].toString(),
        assignedMentorEmail: (selectedMentor['email'] ?? '').toString(),
        location: _location,
        jobRole: _role,
        supervisorName: _supCtrl.text,
      );
      final createdUser = Map<String, dynamic>.from(res['user'] as Map);
      _nameCtrl.clear();
      _empNoCtrl.clear();
      _emailCtrl.clear();
      if (mounted) {
        setState(() {
          _lastRegistrationEmail = {
            'email': createdUser['email'],
            'name': createdUser['name'],
            'employeeNumber': createdUser['employeeNumber'],
            'webAppUrl': res['webAppUrl'] ?? _svc.effectiveWebAppUrl,
            'activationUrl': res['activationUrl'] ?? _svc.effectiveWebAppUrl,
            'subject': res['emailSubject'] ??
                'Welcome to Preston Automotive Group! Your Onboarding Web App Link & Employee #${createdUser['employeeNumber']}',
            'body': res['emailBody'],
          };
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              'Registration email sent to ${createdUser['email']} with Web App link & Employee #${createdUser['employeeNumber']}!',
            ),
          ),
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

  void _showSentRegistrationEmailDialog(Map<String, dynamic> info) {
    final outbox =
        List<Map<String, dynamic>>.from(_svc.adminOverview?['outbox'] ?? []);
    final matchingOutbox = outbox.firstWhere(
      (m) =>
          m['category'] == 'new_employee_registration' &&
          m['recipient'] == info['email'],
      orElse: () => <String, dynamic>{},
    );
    final subject =
        (matchingOutbox['subject'] ?? info['subject'] ?? '').toString();
    final body = (matchingOutbox['body'] ??
            info['body'] ??
            'Web App Link: ${info['activationUrl']}\nEmployee Number: ${info['employeeNumber']}')
        .toString();

    showDialog(
      context: context,
      builder: (_) => AlertDialog(
        title: Text('Email Sent to ${info['email']}'),
        content: SizedBox(
          width: 520,
          child: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Subject: $subject',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                const Divider(height: 20),
                SelectableText(
                  body,
                  style: const TextStyle(fontSize: 13, height: 1.45),
                ),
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

  Future<void> _createManualAdmin() async {
    final username = _manualAdminUsernameCtrl.text.trim();
    final name = _manualAdminNameCtrl.text.trim();
    final email = _manualAdminEmailCtrl.text.trim();
    final empNo = _manualAdminEmpNoCtrl.text.trim();
    final pw = _manualAdminPwCtrl.text;
    final confirmPw = _manualAdminConfirmPwCtrl.text;

    if (username.length < 2) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
              'Please enter a username (at least 2 characters) for the new Administrator.'),
        ),
      );
      return;
    }
    if (pw != confirmPw) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Password and Confirm Password do not match.'),
        ),
      );
      return;
    }
    final pwErr = OnboardingService.validatePasswordRules(pw, label: 'Password');
    if (pwErr != null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(pwErr)),
      );
      return;
    }

    setState(() => _creatingManualAdmin = true);
    try {
      final res = await _svc.adminCreateManualAdmin(
        username: username,
        password: pw,
        name: name.isNotEmpty ? name : username,
        email: email.isNotEmpty ? email : null,
        employeeNumber: empNo.isNotEmpty ? empNo : null,
      );
      final created = Map<String, dynamic>.from(res['user'] as Map);
      setState(() {
        _lastCreatedManualAdmin = {
          'name': created['name'],
          'username': created['username'] ?? username,
          'email': created['email'],
          'employeeNumber': created['employeeNumber'],
          'signInUrl': res['signInUrl'] ?? _svc.effectiveWebAppUrl,
        };
        _manualAdminUsernameCtrl.clear();
        _manualAdminNameCtrl.clear();
        _manualAdminEmailCtrl.clear();
        _manualAdminEmpNoCtrl.clear();
        _manualAdminPwCtrl.clear();
        _manualAdminConfirmPwCtrl.clear();
      });
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
                'Created active Administrator "${created['username'] ?? username}" (#${created['employeeNumber']})!'),
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(e.toString().replaceFirst('Exception: ', '')),
          ),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _creatingManualAdmin = false);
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
                Text(
                    'Location: ${u['location']} • Role: ${u['jobRole']} (${u['roleType'] == 'admin' ? 'Administrator' : (u['roleType'] ?? 'employee')})'),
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
          TextButton.icon(
            onPressed: () {
              Navigator.pop(context);
              _showEditCredentialsDialog(u);
            },
            icon: const Icon(Icons.lock_reset_outlined, size: 18),
            label: const Text('Edit Role / Login'),
          ),
          TextButton.icon(
            onPressed: () {
              Navigator.pop(context);
              _resendWelcomeEmail(u);
            },
            icon: const Icon(Icons.forward_to_inbox_outlined, size: 18),
            label: const Text('Resend Welcome'),
          ),
          if (u['id'] != _svc.currentUser?['id'])
            TextButton.icon(
              style: TextButton.styleFrom(
                foregroundColor: Colors.red.shade700,
              ),
              onPressed: () {
                Navigator.pop(context);
                _confirmDeleteUser(u);
              },
              icon: const Icon(Icons.delete_outline, size: 18),
              label: const Text('Delete Employee'),
            ),
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  Future<void> _showEditCredentialsDialog(Map<String, dynamic> u) async {
    final usernameCtrl =
        TextEditingController(text: (u['username'] ?? '').toString());
    final emailCtrl =
        TextEditingController(text: (u['email'] ?? '').toString());
    final pwCtrl = TextEditingController();
    final confirmPwCtrl = TextEditingController();
    final userId = u['id'].toString();
    final name = (u['name'] ?? 'Employee').toString();
    final empNo = (u['employeeNumber'] ?? '').toString();
    final isActive = u['status'] == 'active';
    final initialRole = u['roleType'] == 'admin'
        ? 'admin'
        : (u['roleType'] == 'manager' ? 'manager' : 'employee');
    var selectedRole = initialRole;
    var obscurePw = true;
    var isSaving = false;
    String? dialogError;

    await showDialog<void>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text('Edit Login & Role: $name (#$empNo)'),
          content: SizedBox(
            width: 460,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(
                        horizontal: 10, vertical: 7),
                    decoration: BoxDecoration(
                      color: isActive
                          ? const Color(0xFFECFDF5)
                          : const Color(0xFFFFFBEB),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      isActive
                          ? 'Status: Active — leave password blank to update only role/username/email.'
                          : 'Status: Pending Claim — setting a password activates login immediately.',
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                        color: isActive
                            ? const Color(0xFF065F46)
                            : const Color(0xFF92400E),
                      ),
                    ),
                  ),
                  if (dialogError != null) ...[
                    const SizedBox(height: 10),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: Colors.red.shade50,
                        border: Border.all(color: Colors.red.shade200),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        dialogError!,
                        style: TextStyle(
                          fontSize: 12.5,
                          color: Colors.red.shade800,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    isExpanded: true,
                    initialValue: selectedRole,
                    decoration: const InputDecoration(
                      labelText: 'Account Access Role *',
                      prefixIcon: Icon(Icons.admin_panel_settings_outlined),
                    ),
                    items: const [
                      DropdownMenuItem(
                        value: 'employee',
                        child: Text(
                          'Employee',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      DropdownMenuItem(
                        value: 'manager',
                        child: Text(
                          'Manager',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      DropdownMenuItem(
                        value: 'admin',
                        child: Text(
                          'Administrator (Full Admin Back-End)',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ],
                    onChanged: (val) {
                      if (val != null) {
                        setDialogState(() => selectedRole = val);
                      }
                    },
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: usernameCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Login Username (Optional)',
                      hintText: 'e.g. sjenkins',
                      prefixIcon: Icon(Icons.badge_outlined),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: emailCtrl,
                    keyboardType: TextInputType.emailAddress,
                    decoration: const InputDecoration(
                      labelText: 'Email Address *',
                      hintText: 'employee@prestonmotor.com',
                      prefixIcon: Icon(Icons.alternate_email),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: pwCtrl,
                    obscureText: obscurePw,
                    decoration: InputDecoration(
                      labelText: 'New Password (Optional)',
                      hintText: 'Leave blank to keep current password',
                      prefixIcon: const Icon(Icons.lock_outline),
                      suffixIcon: IconButton(
                        tooltip:
                            obscurePw ? 'Show password' : 'Hide password',
                        icon: Icon(
                          obscurePw
                              ? Icons.visibility_outlined
                              : Icons.visibility_off_outlined,
                        ),
                        onPressed: () =>
                            setDialogState(() => obscurePw = !obscurePw),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: confirmPwCtrl,
                    obscureText: obscurePw,
                    decoration: const InputDecoration(
                      labelText: 'Confirm New Password',
                      hintText: 'Re-enter new password',
                      prefixIcon: Icon(Icons.verified_user_outlined),
                    ),
                  ),
                  const SizedBox(height: 10),
                  const Text(
                    'Password Rules: At least 8 characters total, 1 capital letter, 1 number, and 1 special character.',
                    style: TextStyle(fontSize: 12, color: Colors.black54),
                  ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: isSaving ? null : () => Navigator.pop(dialogContext),
              child: const Text('Cancel'),
            ),
            FilledButton.icon(
              onPressed: isSaving
                  ? null
                  : () async {
                      final nextUsername = usernameCtrl.text.trim();
                      final nextEmail = emailCtrl.text.trim().toLowerCase();
                      final nextPw = pwCtrl.text;
                      final confirmPw = confirmPwCtrl.text;
                      final emailRegex =
                          RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');

                      if (nextUsername.isNotEmpty && nextUsername.length < 2) {
                        setDialogState(() {
                          dialogError =
                              'Username must be at least 2 characters (or leave blank).';
                        });
                        return;
                      }
                      if (nextEmail.isEmpty ||
                          !emailRegex.hasMatch(nextEmail)) {
                        setDialogState(() {
                          dialogError =
                              'Please enter a valid email address.';
                        });
                        return;
                      }
                      if (nextPw.isNotEmpty || confirmPw.isNotEmpty) {
                        if (nextPw != confirmPw) {
                          setDialogState(() {
                            dialogError =
                                'New password and Confirm New Password do not match.';
                          });
                          return;
                        }
                        final pwErr =
                            OnboardingService.validatePasswordRules(
                          nextPw,
                          label: 'New password',
                        );
                        if (pwErr != null) {
                          setDialogState(() => dialogError = pwErr);
                          return;
                        }
                      }

                      setDialogState(() {
                        dialogError = null;
                        isSaving = true;
                      });
                      try {
                        await _svc.adminUpdateUserCredentials(
                          userId: userId,
                          roleType: selectedRole,
                          username: nextUsername,
                          email: nextEmail,
                          newPassword: nextPw.isNotEmpty ? nextPw : null,
                        );
                        if (!dialogContext.mounted) return;
                        Navigator.pop(dialogContext);
                        if (!mounted) return;
                        final changed = <String>[];
                        if (selectedRole != initialRole) {
                          changed.add('role');
                        }
                        if (nextUsername !=
                            (u['username'] ?? '').toString().trim()) {
                          changed.add('username');
                        }
                        if (nextEmail !=
                            (u['email'] ?? '')
                                .toString()
                                .trim()
                                .toLowerCase()) {
                          changed.add('email');
                        }
                        if (nextPw.isNotEmpty) changed.add('password');
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(
                              changed.isNotEmpty
                                  ? 'Updated ${changed.join(' & ')} for $name!'
                                  : 'Saved credentials for $name!',
                            ),
                          ),
                        );
                      } catch (e) {
                        setDialogState(() {
                          isSaving = false;
                          dialogError =
                              e.toString().replaceFirst('Exception: ', '');
                        });
                      }
                    },
              icon: const Icon(Icons.save_outlined, size: 18),
              label: Text(isSaving ? 'Saving...' : 'Save Changes'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _resendWelcomeEmail(Map<String, dynamic> u) async {
    try {
      final res = await _svc.adminResendWelcomeEmail(u['id'].toString());
      final userMap = res['user'] is Map
          ? Map<String, dynamic>.from(res['user'] as Map)
          : u;
      final previewInfo = <String, dynamic>{
        'email': userMap['email'] ?? u['email'],
        'employeeNumber': userMap['employeeNumber'] ?? u['employeeNumber'],
        'webAppUrl': res['webAppUrl'] ?? _svc.effectiveWebAppUrl,
        'activationUrl': res['activationUrl'] ?? res['webAppUrl'] ?? _svc.effectiveWebAppUrl,
        'emailSubject': res['emailSubject'] ??
            'Welcome to Preston Automotive Group! (#${u['employeeNumber']})',
        'emailBody': res['emailBody'] ?? '',
      };
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
                'Resent Welcome Email to ${previewInfo['email']} (#${previewInfo['employeeNumber']})!'),
            action: SnackBarAction(
              label: 'View Email',
              onPressed: () => _showSentRegistrationEmailDialog(previewInfo),
            ),
          ),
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

  Future<void> _confirmDeleteUser(Map<String, dynamic> u) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Delete ${u['name']}?'),
        content: Text(
          'Are you sure you want to permanently delete ${u['name']} (#${u['employeeNumber']})?\n\n'
          'This immediately revokes their login access and removes their onboarding check-ins, search logs, and coaching records.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Colors.red.shade700,
            ),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Delete Employee'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      await _svc.adminDeleteEmployee(u['id'].toString());
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
                'Deleted employee ${u['name']} (#${u['employeeNumber']}).'),
          ),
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

  Widget _buildAdminAlertsCard(BuildContext context) {
    final rawAlerts = _svc.adminOverview?['adminAlerts'];
    final alerts = rawAlerts is Map
        ? Map<String, dynamic>.from(rawAlerts)
        : <String, dynamic>{};

    final suggestedEdits = List<Map<String, dynamic>>.from(
        alerts['pendingKbEditSuggestions'] ??
            _svc.adminOverview?['kbEditSuggestions'] ??
            []);
    final pendingSubmissions = List<Map<String, dynamic>>.from(
        alerts['pendingKbSubmissions'] ??
            _svc.managerHub?['pendingKbApprovals'] ??
            []);
    final openConcerns = List<Map<String, dynamic>>.from(
        alerts['openConcernReports'] ??
            ((_svc.adminOverview?['concernReports'] as List? ?? [])
                .whereType<Map>()
                .where((c) => c['status'] != 'resolved')
                .map((c) => Map<String, dynamic>.from(c))
                .toList()));
    final gmEscalations = List<Map<String, dynamic>>.from(
        alerts['gmCheckpointEscalations'] ??
            _svc.workforceAnalytics?['checkpointEscalations'] ??
            []);
    final totalAlerts = suggestedEdits.length +
        pendingSubmissions.length +
        openConcerns.length +
        gmEscalations.length;

    return Card(
      color: totalAlerts > 0 ? const Color(0xFFFFFBEB) : Colors.white,
      margin: const EdgeInsets.only(bottom: 14),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Wrap(
              spacing: 10,
              runSpacing: 8,
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      totalAlerts > 0
                          ? Icons.notifications_active_outlined
                          : Icons.verified_outlined,
                      color: totalAlerts > 0
                          ? const Color(0xFFB45309)
                          : const Color(0xFF166534),
                    ),
                    const SizedBox(width: 8),
                    const Text(
                      'Admin Alerts & Suggested KB / SOP Edits',
                      style:
                          TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                    ),
                  ],
                ),
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: totalAlerts > 0
                        ? const Color(0xFFFEE2E2)
                        : const Color(0xFFDCFCE7),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    totalAlerts > 0
                        ? '$totalAlerts Active Alert${totalAlerts == 1 ? '' : 's'}'
                        : 'All Clear (0 Alerts)',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      color: totalAlerts > 0
                          ? const Color(0xFFB91C1C)
                          : const Color(0xFF166534),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            const Text(
              'Consolidated queue for suggested edits to Knowledge Entries & SOPs, pending new KB submissions, confidential workplace concerns, and overdue 30/60-day GM escalations.',
              style: TextStyle(fontSize: 12.5, color: Colors.black54),
            ),
            if (totalAlerts == 0) ...[
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: const Color(0xFFF0FDF4),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: const Text(
                  'No pending KB/SOP edit suggestions, new KB submissions, open concerns, or GM check-in escalations.',
                  style: TextStyle(fontSize: 13, color: Color(0xFF166534)),
                ),
              ),
            ],
            if (suggestedEdits.isNotEmpty) ...[
              const Divider(height: 22),
              Text(
                'Suggested Edits to Knowledge Entries & SOPs (${suggestedEdits.length})',
                style:
                    const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
              ),
              const SizedBox(height: 8),
              ...suggestedEdits.map((s) => Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: const Color(0xFFF59E0B)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Target: ${s['currentTitle'] ?? s['originalTitle']}',
                          style: const TextStyle(
                              fontWeight: FontWeight.w800, fontSize: 14),
                        ),
                        if (s['proposedTitle'] != null &&
                            s['proposedTitle'] !=
                                (s['currentTitle'] ?? s['originalTitle']))
                          Text(
                            'Proposed Title: ${s['proposedTitle']}',
                            style: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w700,
                                color: Color(0xFF1363C6)),
                          ),
                        const SizedBox(height: 2),
                        Text(
                          'Suggested by ${s['submittedByName'] ?? 'Team Member'} (${s['submittedByRole'] ?? 'Employee'}) • ${OnboardingService.formatKbDate(s)} • Categories: ${s['proposedCategory'] ?? ''}',
                          style: const TextStyle(
                              fontSize: 12, color: Colors.black54),
                        ),
                        if ((s['reason'] ?? '').toString().isNotEmpty) ...[
                          const SizedBox(height: 6),
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(8),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFEF3C7),
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: Text(
                              'Reason for Edit: ${s['reason']}',
                              style: const TextStyle(
                                  fontSize: 12.5, fontWeight: FontWeight.w700),
                            ),
                          ),
                        ],
                        if ((s['currentDirectAnswer'] ?? '')
                            .toString()
                            .isNotEmpty) ...[
                          const SizedBox(height: 6),
                          Text(
                            'Current Answer: ${s['currentDirectAnswer']}',
                            style: const TextStyle(
                                fontSize: 12, color: Colors.black54),
                          ),
                        ],
                        const SizedBox(height: 6),
                        Text(
                          'Proposed Answer: ${s['proposedDirectAnswer'] ?? ''}',
                          style: const TextStyle(fontSize: 13, height: 1.4),
                        ),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            FilledButton.icon(
                              onPressed: () async {
                                await _svc.reviewKbEditSuggestion(
                                    s['id'].toString(), 'approve');
                                if (context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(
                                      content: Text(
                                          'Approved & applied edit to "${s['proposedTitle']}" — synced immediately!'),
                                    ),
                                  );
                                }
                              },
                              icon: const Icon(Icons.check_circle_outline,
                                  size: 17),
                              label: const Text('Approve & Apply Edit'),
                            ),
                            OutlinedButton(
                              onPressed: () async {
                                await _svc.reviewKbEditSuggestion(
                                    s['id'].toString(), 'reject');
                                if (context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(
                                      content:
                                          Text('Declined suggested KB/SOP edit.'),
                                    ),
                                  );
                                }
                              },
                              child: const Text('Decline'),
                            ),
                          ],
                        ),
                      ],
                    ),
                  )),
            ],
            if (pendingSubmissions.isNotEmpty) ...[
              const Divider(height: 22),
              Text(
                'Pending New Knowledge Base Entries (${pendingSubmissions.length})',
                style:
                    const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
              ),
              const SizedBox(height: 8),
              ...pendingSubmissions.map((p) {
                final pAtts = (p['attachments'] as List? ?? [])
                    .whereType<Map>()
                    .map((a) => Map<String, dynamic>.from(a))
                    .toList();
                return Container(
                  margin: const EdgeInsets.only(bottom: 10),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: Colors.black12),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '${p['title']} (${p['category']})',
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                      Text(
                        'Submitted by ${p['submittedByName'] ?? 'Team Member'} • ${OnboardingService.formatKbDate(p)}',
                        style: const TextStyle(
                            fontSize: 12, color: Colors.black54),
                      ),
                      const SizedBox(height: 6),
                      Text((p['directAnswer'] ?? '').toString(),
                          style: const TextStyle(fontSize: 13)),
                      if (pAtts.isNotEmpty) ...[
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: pAtts.map((att) {
                            final fName =
                                (att['fileName'] ?? 'file').toString();
                            final sizeLbl =
                                (att['sizeLabel'] ?? '').toString();
                            return ActionChip(
                              avatar: const Icon(Icons.download_rounded,
                                  size: 15, color: Color(0xFF1363C6)),
                              backgroundColor: const Color(0xFFF0F7FF),
                              label: Text(
                                sizeLbl.isNotEmpty
                                    ? 'Download $fName ($sizeLbl)'
                                    : 'Download $fName',
                                style: const TextStyle(
                                    fontSize: 11.5,
                                    fontWeight: FontWeight.w600),
                              ),
                              onPressed: () async {
                                try {
                                  final saved =
                                      await _svc.saveAttachmentToDevice(att);
                                  if (saved && context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(
                                          content: Text(
                                              'Downloaded "$fName" to device!')),
                                    );
                                  }
                                } catch (e) {
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(content: Text(e.toString())),
                                    );
                                  }
                                }
                              },
                            );
                          }).toList(),
                        ),
                      ],
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          FilledButton(
                            onPressed: () => _svc.reviewKbSubmission(
                                p['id'].toString(), 'approve'),
                            child: const Text('Approve & Publish'),
                          ),
                          OutlinedButton.icon(
                            onPressed: () async {
                              try {
                                final picked = await _svc.pickFilesFromDevice();
                                if (picked.isNotEmpty) {
                                  await _svc.addAttachmentsToKbRecord(
                                    articleId: p['id'].toString(),
                                    attachments: picked,
                                  );
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(
                                        content: Text(
                                            'Attached ${picked.length} file(s) to "${p['title']}"!'),
                                      ),
                                    );
                                  }
                                }
                              } catch (e) {
                                if (context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(content: Text(e.toString())),
                                  );
                                }
                              }
                            },
                            icon: const Icon(Icons.attach_file, size: 16),
                            label: const Text('Add Files'),
                          ),
                          OutlinedButton(
                            onPressed: () => _svc.reviewKbSubmission(
                                p['id'].toString(), 'reject'),
                            child: const Text('Decline'),
                          ),
                        ],
                      ),
                    ],
                  ),
                );
              }),
            ],
            if (openConcerns.isNotEmpty) ...[
              const Divider(height: 22),
              Text(
                'Open Confidential Workplace / Compliance Concerns (${openConcerns.length})',
                style:
                    const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
              ),
              const SizedBox(height: 8),
              ...openConcerns.map((c) => Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFFF1F2),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: const Color(0xFFFECDD3)),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${c['ticketCode']} • ${c['category']}',
                                style: const TextStyle(
                                    fontWeight: FontWeight.w800, fontSize: 13.5),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                'Reporter: ${c['reporterName'] ?? 'Anonymous'} • ${c['location'] ?? 'PAG'}',
                                style: const TextStyle(
                                    fontSize: 12, color: Colors.black54),
                              ),
                              const SizedBox(height: 4),
                              Text((c['description'] ?? '').toString(),
                                  style: const TextStyle(fontSize: 13)),
                            ],
                          ),
                        ),
                        const SizedBox(width: 8),
                        OutlinedButton(
                          onPressed: () => _svc.adminResolveConcern(
                              (c['id'] ?? c['ticketCode']).toString()),
                          child: const Text('Mark Resolved'),
                        ),
                      ],
                    ),
                  )),
            ],
            if (gmEscalations.isNotEmpty) ...[
              const Divider(height: 22),
              Text(
                'GM Check-In Escalations: Overdue 30/60-Day Reviews (${gmEscalations.length})',
                style:
                    const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
              ),
              const SizedBox(height: 8),
              ...gmEscalations.map((g) => Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFFF1F2),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      '${g['employeeName']} (#${g['employeeNumber']}) -> Escalated to GM ${g['generalManager']} (${g['location']}) • Missing: ${(g['missingMilestones'] as List? ?? []).join(', ')}',
                      style: const TextStyle(fontSize: 12.5),
                    ),
                  )),
            ],
          ],
        ),
      ),
    );
  }

  Future<void> _confirmDeleteKbEntry(Map<String, dynamic> art) async {
    final title = (art['title'] ?? art['id'] ?? 'Knowledge Entry').toString();
    final id = (art['id'] ?? '').toString();
    if (id.isEmpty) return;

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Knowledge Entry?'),
        content: Text(
          'Permanently delete "$title" from the Knowledge Base & SOP Library?\n\n'
          'This removes the entry and its attached files across all devices and user accounts (logged in or Guest).',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton.icon(
            style: FilledButton.styleFrom(
              backgroundColor: Colors.red.shade700,
            ),
            onPressed: () => Navigator.pop(ctx, true),
            icon: const Icon(Icons.delete_forever_outlined, size: 18),
            label: const Text('Delete Entry'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;

    try {
      await _svc.adminDeleteKbArticle(id);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
                'Deleted "$title" and synced removal across all devices.'),
          ),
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

  Widget _buildManageLiveKbCard(BuildContext context) {
    final allArticles = _svc.articles;
    final q = _kbManageQuery.trim().toLowerCase();
    final filtered = q.isEmpty
        ? allArticles
        : allArticles.where((a) {
            final title = (a['title'] ?? '').toString().toLowerCase();
            final cat = (a['category'] ?? '').toString().toLowerCase();
            final ans = (a['directAnswer'] ?? '').toString().toLowerCase();
            return title.contains(q) || cat.contains(q) || ans.contains(q);
          }).toList();

    return Card(
      margin: const EdgeInsets.only(bottom: 14),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const Icon(Icons.library_books_outlined,
                    size: 20, color: Color(0xFF0F172A)),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Manage & Delete Live Knowledge Base Entries (${allArticles.length})',
                    style: const TextStyle(
                        fontSize: 16.5, fontWeight: FontWeight.w800),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 4),
            const Text(
              'Admins can permanently remove outdated or duplicate Knowledge Base & SOP entries. Deletions sync automatically to all users and devices.',
              style: TextStyle(fontSize: 12.5, color: Colors.black54),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _kbManageSearchCtrl,
              onChanged: (v) => setState(() => _kbManageQuery = v),
              decoration: InputDecoration(
                hintText: 'Filter live KB entries by title or category...',
                prefixIcon: const Icon(Icons.search, size: 19),
                isDense: true,
                border: const OutlineInputBorder(),
                suffixIcon: _kbManageQuery.isNotEmpty
                    ? IconButton(
                        icon: const Icon(Icons.clear, size: 18),
                        onPressed: () {
                          _kbManageSearchCtrl.clear();
                          setState(() => _kbManageQuery = '');
                        },
                      )
                    : null,
              ),
            ),
            const SizedBox(height: 10),
            if (filtered.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 12),
                child: Text(
                  'No Knowledge Base entries match your filter.',
                  style: TextStyle(fontSize: 13, color: Colors.black54),
                ),
              )
            else
              ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 280),
                child: ListView.separated(
                  shrinkWrap: true,
                  itemCount: filtered.length,
                  separatorBuilder: (_, _) => const Divider(height: 1),
                  itemBuilder: (context, idx) {
                    final art = filtered[idx];
                    final uploaded =
                        (art['uploadedDateLabel'] ?? '').toString();
                    final cat = (art['category'] ?? 'General').toString();
                    return ListTile(
                      contentPadding: const EdgeInsets.symmetric(
                          horizontal: 10, vertical: 6),
                      title: Text(
                        (art['title'] ?? '').toString(),
                        style: const TextStyle(
                            fontWeight: FontWeight.w700, fontSize: 15),
                      ),
                      subtitle: Padding(
                        padding: const EdgeInsets.only(top: 3),
                        child: Text(
                          uploaded.isNotEmpty
                              ? '$cat • Updated $uploaded'
                              : cat,
                          style: const TextStyle(fontSize: 13),
                        ),
                      ),
                      trailing: OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          minimumSize: const Size(46, 46),
                          padding: const EdgeInsets.symmetric(
                              horizontal: 14, vertical: 10),
                          foregroundColor: Colors.red.shade700,
                        ),
                        onPressed: () => _confirmDeleteKbEntry(art),
                        icon: const Icon(Icons.delete_outline, size: 19),
                        label: const Text('Delete'),
                      ),
                    );
                  },
                ),
              ),
          ],
        ),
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
        final mentorCandidates = _svc.mentorCandidates;
        final String? effectiveMentorId = mentorCandidates
                .any((m) => m['id'].toString() == _selectedMentorId)
            ? _selectedMentorId
            : (mentorCandidates.isNotEmpty
                ? mentorCandidates.first['id'].toString()
                : null);

        return ListView(
          padding: const EdgeInsets.all(18),
          children: [
            _buildAdminAlertsCard(context),
            _buildManageLiveKbCard(context),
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
                    const SizedBox(height: 4),
                    const Text(
                      'Automatically emails the new employee a link to the Web App along with their Employee Number.',
                      style: TextStyle(fontSize: 12.5, color: Colors.black54),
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
                    DropdownButtonFormField<String>(
                      key: ValueKey(
                          'mentor-$effectiveMentorId-${mentorCandidates.length}'),
                      isExpanded: true,
                      initialValue: effectiveMentorId,
                      decoration: const InputDecoration(
                        labelText: 'Assigned Mentor',
                        border: OutlineInputBorder(),
                      ),
                      items: mentorCandidates
                          .map((m) => DropdownMenuItem<String>(
                                value: m['id'].toString(),
                                child: Text(
                                  '${m['name']} (#${m['employeeNumber']} • ${m['jobRole'] ?? m['location']})',
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ))
                          .toList(),
                      onChanged: (v) => setState(() => _selectedMentorId = v),
                    ),
                    const SizedBox(height: 10),
                    DropdownButtonFormField<String>(
                      isExpanded: true,
                      initialValue: _location,
                      decoration: const InputDecoration(
                          labelText: 'Dealer Location',
                          border: OutlineInputBorder()),
                      items: OnboardingService.prestonLocations
                          .map((l) => DropdownMenuItem(
                              value: l,
                              child: Text(l, overflow: TextOverflow.ellipsis)))
                          .toList(),
                      onChanged: (v) =>
                          setState(() => _location = v ?? _location),
                    ),
                    const SizedBox(height: 12),
                    FilledButton.icon(
                      onPressed:
                          mentorCandidates.isEmpty ? null : _registerUser,
                      icon: const Icon(Icons.mark_email_read_outlined, size: 18),
                      label: const Text('Register & Email Web App Link'),
                    ),
                    if (_lastRegistrationEmail != null) ...[
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xFFDCFCE7),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: const Color(0xFF86EFAC)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Email Sent to ${_lastRegistrationEmail!['email']}',
                              style: const TextStyle(
                                  fontWeight: FontWeight.w800, fontSize: 13.5),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'Employee Number: #${_lastRegistrationEmail!['employeeNumber']}\nWeb App Link: ${_lastRegistrationEmail!['activationUrl']}',
                              style:
                                  const TextStyle(fontSize: 12.5, height: 1.4),
                            ),
                            const SizedBox(height: 8),
                            Align(
                              alignment: Alignment.centerRight,
                              child: OutlinedButton.icon(
                                onPressed: () =>
                                    _showSentRegistrationEmailDialog(
                                        _lastRegistrationEmail!),
                                icon: const Icon(Icons.visibility_outlined,
                                    size: 16),
                                label: const Text('View Sent Email'),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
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
                      'Manually Add Another Administrator',
                      style:
                          TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 4),
                    const Text(
                      'Create an active Administrator account immediately by choosing their login username and password.',
                      style: TextStyle(fontSize: 12.5, color: Colors.black54),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _manualAdminUsernameCtrl,
                      decoration: const InputDecoration(
                        labelText: 'New Admin Username *',
                        hintText: 'e.g. sjenkins or sarah.admin',
                        prefixIcon: Icon(Icons.badge_outlined),
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _manualAdminNameCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Full Name (Optional)',
                              hintText: 'Defaults to Username',
                              border: OutlineInputBorder(),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextField(
                            controller: _manualAdminEmpNoCtrl,
                            decoration: const InputDecoration(
                              labelText: 'Employee # (Optional)',
                              hintText: 'Auto ADM-####',
                              border: OutlineInputBorder(),
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _manualAdminEmailCtrl,
                      keyboardType: TextInputType.emailAddress,
                      decoration: const InputDecoration(
                        labelText: 'Email Address (Optional)',
                        hintText: 'leader@prestonmotor.com',
                        prefixIcon: Icon(Icons.alternate_email),
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _manualAdminPwCtrl,
                      obscureText: _obscureManualAdminPw,
                      decoration: InputDecoration(
                        labelText: 'New Admin Password *',
                        prefixIcon: const Icon(Icons.lock_outline),
                        border: const OutlineInputBorder(),
                        suffixIcon: IconButton(
                          tooltip: _obscureManualAdminPw
                              ? 'Show password'
                              : 'Hide password',
                          icon: Icon(
                            _obscureManualAdminPw
                                ? Icons.visibility_outlined
                                : Icons.visibility_off_outlined,
                          ),
                          onPressed: () => setState(() =>
                              _obscureManualAdminPw = !_obscureManualAdminPw),
                        ),
                      ),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _manualAdminConfirmPwCtrl,
                      obscureText: _obscureManualAdminPw,
                      decoration: const InputDecoration(
                        labelText: 'Confirm Password *',
                        prefixIcon: Icon(Icons.verified_user_outlined),
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      'Password Rules: At least 8 characters total, 1 capital letter, 1 number, and 1 special character.',
                      style: TextStyle(fontSize: 12, color: Colors.black54),
                    ),
                    const SizedBox(height: 12),
                    FilledButton.icon(
                      onPressed:
                          _creatingManualAdmin ? null : _createManualAdmin,
                      icon:
                          const Icon(Icons.admin_panel_settings_outlined, size: 18),
                      label: Text(_creatingManualAdmin
                          ? 'Creating Admin...'
                          : 'Create Admin Account'),
                    ),
                    if (_lastCreatedManualAdmin != null) ...[
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xFFDCFCE7),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: const Color(0xFF86EFAC)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Active Administrator Created: ${_lastCreatedManualAdmin!['name']} (#${_lastCreatedManualAdmin!['employeeNumber']})',
                              style: const TextStyle(
                                  fontWeight: FontWeight.w800, fontSize: 13.5),
                            ),
                            const SizedBox(height: 4),
                            SelectableText(
                              'Login Username: ${_lastCreatedManualAdmin!['username']}\nCross-Device Sign-In Link: ${_lastCreatedManualAdmin!['signInUrl']}',
                              style:
                                  const TextStyle(fontSize: 12.5, height: 1.4),
                            ),
                            const SizedBox(height: 8),
                            Align(
                              alignment: Alignment.centerRight,
                              child: OutlinedButton.icon(
                                onPressed: () async {
                                  final link =
                                      (_lastCreatedManualAdmin!['signInUrl'] ??
                                              '')
                                          .toString();
                                  await Clipboard.setData(
                                      ClipboardData(text: link));
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      const SnackBar(
                                        content: Text(
                                            'Copied Cross-Device Sign-In Link!'),
                                      ),
                                    );
                                  }
                                },
                                icon: const Icon(Icons.copy, size: 16),
                                label: const Text('Copy Sign-In Link'),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF8FAFC),
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: Colors.black12),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'ACTIVE PLATFORM ADMINISTRATORS (${users.where((u) => u['roleType'] == 'admin').length})',
                            style: const TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 0.4,
                              color: Colors.black54,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: users
                                .where((u) => u['roleType'] == 'admin')
                                .map((u) {
                              final uname =
                                  (u['username'] ?? '').toString().trim();
                              return Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 9, vertical: 4),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFEFF6FF),
                                  borderRadius: BorderRadius.circular(999),
                                  border: Border.all(
                                      color: const Color(0xFFBFDBFE)),
                                ),
                                child: Text(
                                  '${u['name']} (#${u['employeeNumber']})${uname.isNotEmpty ? ' • $uname' : ''}',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w700,
                                    color: Color(0xFF1E40AF),
                                  ),
                                ),
                              );
                            }).toList(),
                          ),
                        ],
                      ),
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
                      'Or Invite Administrator by Email Link',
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
              'Employee & Admin Directory — Searches & AI Coaching Feedback',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            ...users.map((u) {
              final isSelf = u['id'] == _svc.currentUser?['id'];
              final isActive = u['status'] == 'active';
              final isAdminRole = u['roleType'] == 'admin';
              final isManagerRole = u['roleType'] == 'manager';
              final roleDisplay = isAdminRole
                  ? 'Administrator'
                  : (isManagerRole ? 'Manager' : 'Employee');
              final uname = (u['username'] ?? '').toString().trim();
              return Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: Padding(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              '${u['name']} (#${u['employeeNumber']})',
                              style:
                                  const TextStyle(fontWeight: FontWeight.w700),
                            ),
                          ),
                          if (isAdminRole) ...[
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 8, vertical: 3),
                              decoration: BoxDecoration(
                                color: const Color(0xFFDBEAFE),
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: const Text(
                                'Administrator',
                                style: TextStyle(
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w700,
                                  color: Color(0xFF1E40AF),
                                ),
                              ),
                            ),
                            const SizedBox(width: 6),
                          ] else if (isManagerRole) ...[
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 8, vertical: 3),
                              decoration: BoxDecoration(
                                color: const Color(0xFFFEF3C7),
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: const Text(
                                'Manager',
                                style: TextStyle(
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w700,
                                  color: Color(0xFF92400E),
                                ),
                              ),
                            ),
                            const SizedBox(width: 6),
                          ],
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(
                              color: isActive
                                  ? const Color(0xFFECFDF5)
                                  : const Color(0xFFFFFBEB),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Text(
                              isActive ? 'Active' : 'Pending Claim',
                              style: TextStyle(
                                fontSize: 11.5,
                                fontWeight: FontWeight.w700,
                                color: isActive
                                    ? const Color(0xFF065F46)
                                    : const Color(0xFF92400E),
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        '${uname.isNotEmpty ? 'Username: $uname • ' : ''}${u['email']}\nRole: ${u['jobRole'] ?? (isAdminRole ? 'Platform Administrator' : 'Sales Consultant')} ($roleDisplay) • Mentor: ${u['assignedMentorName']} • Searches: ${u['searchCount'] ?? 0} • Coaching: ${u['coachingSessionCount'] ?? 0}',
                        style: const TextStyle(
                            fontSize: 13.8,
                            height: 1.45,
                            color: Colors.black87),
                      ),
                      const SizedBox(height: 12),
                      Wrap(
                        spacing: 10,
                        runSpacing: 8,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          OutlinedButton.icon(
                            style: OutlinedButton.styleFrom(
                              minimumSize: const Size(48, 48),
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 15, vertical: 11),
                            ),
                            onPressed: () =>
                                _inspectUser(u['id'].toString()),
                            icon: const Icon(Icons.person_search_outlined,
                                size: 20),
                            label: const Text('Inspect'),
                          ),
                          OutlinedButton.icon(
                            style: OutlinedButton.styleFrom(
                              minimumSize: const Size(48, 48),
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 15, vertical: 11),
                            ),
                            onPressed: () => _showEditCredentialsDialog(u),
                            icon:
                                const Icon(Icons.lock_reset_outlined, size: 20),
                            label: const Text('Edit Login'),
                          ),
                          OutlinedButton.icon(
                            style: OutlinedButton.styleFrom(
                              minimumSize: const Size(48, 48),
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 15, vertical: 11),
                            ),
                            onPressed: () => _resendWelcomeEmail(u),
                            icon: const Icon(
                                Icons.forward_to_inbox_outlined,
                                size: 20),
                            label: const Text('Resend Welcome'),
                          ),
                          if (!isSelf)
                            OutlinedButton.icon(
                              style: OutlinedButton.styleFrom(
                                minimumSize: const Size(48, 48),
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 15, vertical: 11),
                                foregroundColor: Colors.red.shade700,
                              ),
                              onPressed: () => _confirmDeleteUser(u),
                              icon: const Icon(Icons.delete_outline, size: 20),
                              label: const Text('Delete'),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              );
            }),
          ],
        );
      },
    );
  }
}
