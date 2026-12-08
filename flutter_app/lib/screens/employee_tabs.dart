import 'package:material_ui/material_ui.dart';
import '../services/onboarding_service.dart';

// =========================================================
// TAB 1: ASK PRESTON NATURAL-LANGUAGE KNOWLEDGE BASE
// =========================================================
class AskPrestonTab extends StatefulWidget {
  const AskPrestonTab({super.key});

  @override
  State<AskPrestonTab> createState() => _AskPrestonTabState();
}

class _AskPrestonTabState extends State<AskPrestonTab> {
  final _svc = OnboardingService.instance;
  final _askCtrl = TextEditingController();
  bool _asking = false;
  Map<String, dynamic>? _qaResult;

  bool _showAddForm = false;
  bool _submittingKb = false;
  final _kbTitleCtrl = TextEditingController();
  final _kbTagsCtrl = TextEditingController();
  final _kbDirectCtrl = TextEditingController();
  final _kbContentCtrl = TextEditingController();
  final Set<String> _selectedKbCategories = {'CRM & Systems'};

  static const List<String> _kbCategories = [
    'CRM & Systems',
    'Sales Process',
    'Compliance & Disclosures',
    'Handbook & Culture',
    'Product & Lot Operations',
    'Sales Consultants',
  ];

  Future<void> _submitQuestion([String? preset]) async {
    final q = (preset ?? _askCtrl.text).trim();
    if (q.isEmpty) return;
    if (preset != null) _askCtrl.text = preset;
    setState(() => _asking = true);
    try {
      final res = await _svc.askQuestion(q);
      setState(() => _qaResult = res);
    } finally {
      if (mounted) setState(() => _asking = false);
    }
  }

  Future<void> _handleAddKb() async {
    final title = _kbTitleCtrl.text.trim();
    final direct = _kbDirectCtrl.text.trim();
    if (title.isEmpty || direct.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please enter both a Title and Quick Direct Answer.'),
        ),
      );
      return;
    }
    if (_selectedKbCategories.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please select at least one category.'),
        ),
      );
      return;
    }
    setState(() => _submittingKb = true);
    try {
      final selectedList = _selectedKbCategories.toList();
      final res = await _svc.submitKbEntry(
        title: title,
        categories: selectedList,
        category: selectedList.join(' • '),
        tags: _kbTagsCtrl.text.trim(),
        directAnswer: direct,
        content: _kbContentCtrl.text.trim().isEmpty
            ? direct
            : _kbContentCtrl.text.trim(),
      );
      final published = res['publishedImmediately'] == true;
      final adminCount =
          res['notifiedAdminCount'] ?? res['notifiedAdminsCount'] ?? 1;
      _kbTitleCtrl.clear();
      _kbTagsCtrl.clear();
      _kbDirectCtrl.clear();
      _kbContentCtrl.clear();
      if (mounted) {
        setState(() {
          _selectedKbCategories
            ..clear()
            ..add('CRM & Systems');
          _showAddForm = false;
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              published
                  ? 'Published to Knowledge Base and visible to all users immediately!'
                  : 'Submitted! Approval request sent to $adminCount Admin(s) on the Manager page.',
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
    } finally {
      if (mounted) setState(() => _submittingKb = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final prompts = [
      'How do I log into CDK CRM on mobile?',
      'What are the required call disclosures?',
      'When do I push to AutoFi & get trade keys?',
      'VinSolutions mobile vs desktop rules?',
      'What if store internet goes down?',
    ];

    return ListenableBuilder(
      listenable: _svc,
      builder: (context, _) {
        final isAdmin = _svc.currentUser?['roleType'] == 'admin';
        final myPending = _svc.myPendingKbSubmissions;

        return ListView(
          padding: const EdgeInsets.all(18),
          children: [
            Card(
              child: Padding(
                padding: const EdgeInsets.all(18),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 12,
                      runSpacing: 10,
                      alignment: WrapAlignment.spaceBetween,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        const Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Ask Any Question in Plain English',
                              style: TextStyle(
                                  fontSize: 18, fontWeight: FontWeight.w800),
                            ),
                            SizedBox(height: 4),
                            Text(
                              'Parsed against Preston SOPs, CDK & VinSolutions guides, 12 Steps to the Sale, and Employee Handbook.',
                              style: TextStyle(
                                  color: Colors.black54, fontSize: 13),
                            ),
                          ],
                        ),
                        FilledButton.tonalIcon(
                          onPressed: () =>
                              setState(() => _showAddForm = !_showAddForm),
                          icon: Icon(_showAddForm
                              ? Icons.close
                              : Icons.post_add_outlined),
                          label: Text(_showAddForm
                              ? 'Close Editor'
                              : '+ Add to Knowledge Base'),
                        ),
                      ],
                    ),
                    if (_showAddForm) ...[
                      const SizedBox(height: 16),
                      Container(
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF8FAFC),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: const Color(0xFFD8E1EC)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(
                              isAdmin
                                  ? 'Add Official Knowledge Base Entry (Immediate Visibility)'
                                  : 'Contribute Knowledge Base Entry (Admin Approval Required)',
                              style: const TextStyle(
                                  fontSize: 15, fontWeight: FontWeight.w800),
                            ),
                            const SizedBox(height: 6),
                            Container(
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(
                                color: isAdmin
                                    ? const Color(0xFFDCFCE7)
                                    : const Color(0xFFFEF3C7),
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Text(
                                isAdmin
                                    ? 'Admin Direct Publish: Because you are signed in as an Admin, this entry will be visible and searchable to all users immediately.'
                                    : 'Approval Notification: Submitting sends an approval notification to all Admins and places your entry at the top of the Manager page (above Weekly Coaching Digests) for review.',
                                style: const TextStyle(
                                    fontSize: 12.5, height: 1.4),
                              ),
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              controller: _kbTitleCtrl,
                              decoration: const InputDecoration(
                                labelText: 'Topic / SOP Title',
                                hintText:
                                    'e.g., Boulevard Lincoln EV Delivery Charging Protocol',
                                border: OutlineInputBorder(),
                              ),
                            ),
                            const SizedBox(height: 10),
                            const Text(
                              'Categories (Choose one or more)',
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: _kbCategories.map((c) {
                                final isSelected =
                                    _selectedKbCategories.contains(c);
                                return FilterChip(
                                  label: Text(c),
                                  selected: isSelected,
                                  onSelected: (selected) {
                                    setState(() {
                                      if (selected) {
                                        _selectedKbCategories.add(c);
                                      } else {
                                        _selectedKbCategories.remove(c);
                                      }
                                    });
                                  },
                                );
                              }).toList(),
                            ),
                            const SizedBox(height: 10),
                            TextField(
                              controller: _kbTagsCtrl,
                              decoration: const InputDecoration(
                                labelText: 'Search Keywords (comma-separated)',
                                hintText:
                                    'e.g., ev, charger, delivery, boulevard',
                                border: OutlineInputBorder(),
                              ),
                            ),
                            const SizedBox(height: 10),
                            TextField(
                              controller: _kbDirectCtrl,
                              maxLines: 2,
                              decoration: const InputDecoration(
                                labelText:
                                    'Quick Direct Answer (spoken/shown immediately in Ask KB)',
                                border: OutlineInputBorder(),
                              ),
                            ),
                            const SizedBox(height: 10),
                            TextField(
                              controller: _kbContentCtrl,
                              maxLines: 4,
                              decoration: const InputDecoration(
                                labelText:
                                    'Full Step-by-Step SOP / Additional Context (optional)',
                                border: OutlineInputBorder(),
                              ),
                            ),
                            const SizedBox(height: 12),
                            FilledButton.icon(
                              onPressed: _submittingKb ? null : _handleAddKb,
                              icon: Icon(isAdmin
                                  ? Icons.publish_outlined
                                  : Icons.send_outlined),
                              label: Text(_submittingKb
                                  ? 'Saving...'
                                  : isAdmin
                                      ? 'Publish Immediately to All Users'
                                      : 'Submit & Notify Admins for Approval'),
                            ),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 14),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _askCtrl,
                            onSubmitted: (_) => _submitQuestion(),
                            decoration: const InputDecoration(
                              hintText:
                                  'e.g., How do I transfer an existing customer in VinSolutions?',
                              border: OutlineInputBorder(),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        FilledButton(
                          onPressed: _asking ? null : () => _submitQuestion(),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            child: Text(_asking ? '...' : 'Ask'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: prompts
                          .map((p) => ActionChip(
                                label: Text(p,
                                    style: const TextStyle(fontSize: 12)),
                                onPressed: () => _submitQuestion(p),
                              ))
                          .toList(),
                    ),
                    if (_qaResult != null) ...[
                      const Divider(height: 28),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Text(
                              _qaResult!['query'].toString(),
                              style: const TextStyle(
                                  fontWeight: FontWeight.w700, fontSize: 15),
                            ),
                          ),
                          IconButton(
                            tooltip: 'Favorite Answer',
                            icon: Icon(
                              _svc.isFavorited(
                                      'qa', _qaResult!['query'].toString())
                                  ? Icons.star
                                  : Icons.star_border,
                              color: Colors.amber.shade800,
                            ),
                            onPressed: () async {
                              await _svc.toggleFavorite(
                                itemType: 'qa',
                                itemId: _qaResult!['query'].toString(),
                                title: 'Q: ${_qaResult!['query']}',
                                category: 'Q&A Answer',
                                summary: _qaResult!['answer'].toString(),
                              );
                              setState(() {});
                            },
                          ),
                        ],
                      ),
                      Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 10, vertical: 4),
                            decoration: BoxDecoration(
                              color: const Color(0xFFDCFCE7),
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(Icons.event_available_outlined,
                                    size: 14, color: Color(0xFF166534)),
                                const SizedBox(width: 5),
                                Text(
                                  'Uploaded / Updated: ${OnboardingService.formatKbDate(_qaResult)}',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w700,
                                    color: Color(0xFF166534),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          if (_qaResult!['primaryArticle'] is Map &&
                              (_qaResult!['primaryArticle']['category'] ?? '')
                                  .toString()
                                  .isNotEmpty)
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 10, vertical: 4),
                              decoration: BoxDecoration(
                                color: const Color(0xFFE0ECFF),
                                borderRadius: BorderRadius.circular(999),
                              ),
                              child: Text(
                                _qaResult!['primaryArticle']['category']
                                    .toString(),
                                style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: Color(0xFF1363C6),
                                ),
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: const Color(0xFFF0F7FF),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Text(
                          _qaResult!['answer'].toString(),
                          style: const TextStyle(height: 1.5),
                        ),
                      ),
                      if ((_qaResult!['citations'] as List? ?? [])
                          .isNotEmpty) ...[
                        const SizedBox(height: 10),
                        const Text(
                          'Matched Sources (Tap to compare upload dates & full guides):',
                          style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: Colors.black54),
                        ),
                        const SizedBox(height: 6),
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: (_qaResult!['citations'] as List)
                              .whereType<Map>()
                              .map((rawCit) {
                            final cit = Map<String, dynamic>.from(rawCit);
                            final citDate =
                                OnboardingService.formatKbDate(cit);
                            return ActionChip(
                              label: Text(
                                '${cit['title']} • Updated $citDate',
                                style: const TextStyle(fontSize: 12),
                              ),
                              onPressed: () {
                                final fullArt = _svc.articles.firstWhere(
                                  (a) =>
                                      a['id'].toString() ==
                                      cit['id'].toString(),
                                  orElse: () => cit,
                                );
                                _showArticleDialog(context, fullArt);
                              },
                            );
                          }).toList(),
                        ),
                      ],
                    ],
                  ],
                ),
              ),
            ),
            if (!isAdmin && myPending.isNotEmpty) ...[
              const SizedBox(height: 12),
              Card(
                color: const Color(0xFFFFFBEB),
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Your Knowledge Base Submissions Awaiting Admin Approval (${myPending.length})',
                        style: const TextStyle(
                            fontWeight: FontWeight.w800, fontSize: 14),
                      ),
                      const SizedBox(height: 6),
                      ...myPending.map((p) => Padding(
                            padding: const EdgeInsets.only(bottom: 6),
                            child: Text(
                              '• ${p['title']} (${p['category']}) • Uploaded ${OnboardingService.formatKbDate(p)} — Sent to Admins for approval',
                              style: const TextStyle(fontSize: 13),
                            ),
                          )),
                    ],
                  ),
                ),
              ),
            ],
            const SizedBox(height: 14),
            const Text(
              'Knowledge Base & SOP Library',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            ..._svc.articles.map((art) {
              final id = art['id'].toString();
              final fav = _svc.isFavorited('kb_article', id);
              final dateLabel = OnboardingService.formatKbDate(art);
              return Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: ListTile(
                  title: Text(
                    art['title'].toString(),
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  subtitle: Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '${art['category']} • Updated: $dateLabel',
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF1363C6),
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          (art['directAnswer'] ?? art['summary'] ?? '')
                              .toString(),
                          maxLines: 3,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ],
                    ),
                  ),
                  trailing: IconButton(
                    icon: Icon(
                      fav ? Icons.star : Icons.star_border,
                      color: fav ? Colors.amber.shade800 : null,
                    ),
                    onPressed: () async {
                      await _svc.toggleFavorite(
                        itemType: 'kb_article',
                        itemId: id,
                        title: art['title'].toString(),
                        category: art['category'].toString(),
                        summary: (art['directAnswer'] ?? '').toString(),
                      );
                      setState(() {});
                    },
                  ),
                  onTap: () => _showArticleDialog(context, art),
                ),
              );
            }),
          ],
        );
      },
    );
  }

  void _showArticleDialog(BuildContext context, Map<String, dynamic> art) {
    final dateLabel = OnboardingService.formatKbDate(art);
    showDialog(
      context: context,
      builder: (_) => AlertDialog(
        title: Text(art['title'].toString()),
        content: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: const Color(0xFFF0F7FF),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Uploaded / Updated: $dateLabel',
                      style: const TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w800,
                        color: Color(0xFF166534),
                      ),
                    ),
                    if ((art['category'] ?? '').toString().isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(
                        'Categories: ${art['category']}',
                        style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF1363C6)),
                      ),
                    ],
                    if ((art['source'] ?? '').toString().isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(
                        'Source: ${art['source']}',
                        style: const TextStyle(
                            fontSize: 11.5, color: Colors.black54),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 12),
              Text(
                '${art['directAnswer'] ?? ''}\n\n${art['content'] ?? ''}',
                style: const TextStyle(height: 1.5),
              ),
            ],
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
}

// =========================================================
// TAB 2: CULTURE & COMPLIANCE HUB
// =========================================================
class CultureComplianceTab extends StatefulWidget {
  const CultureComplianceTab({super.key});

  @override
  State<CultureComplianceTab> createState() => _CultureComplianceTabState();
}

class _CultureComplianceTabState extends State<CultureComplianceTab> {
  final _svc = OnboardingService.instance;
  bool _anon = true;
  String _category = 'Workplace Respect & Conduct';
  final _concernCtrl = TextEditingController();
  String? _ticketCode;

  @override
  Widget build(BuildContext context) {
    final handbook = _svc.articles.firstWhere(
      (a) => a['id'] == 'kb-employee-handbook',
      orElse: () => OnboardingService.embeddedArticles[6],
    );
    final conduct = _svc.articles.firstWhere(
      (a) => a['id'] == 'kb-code-of-conduct',
      orElse: () => OnboardingService.embeddedArticles[7],
    );

    return ListView(
      padding: const EdgeInsets.all(18),
      children: [
        const Text(
          'Company Announcements',
          style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 8),
        ..._svc.announcements.map((a) => Card(
              margin: const EdgeInsets.only(bottom: 10),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${a['category']} • ${a['locationScope']}',
                      style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: Color(0xFF1363C6)),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      a['title'].toString(),
                      style: const TextStyle(
                          fontSize: 16, fontWeight: FontWeight.w700),
                    ),
                    const SizedBox(height: 6),
                    Text(a['body'].toString()),
                  ],
                ),
              ),
            )),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text('Employee Handbook',
                        style: TextStyle(
                            fontSize: 17, fontWeight: FontWeight.w800)),
                    Text(
                      'Updated: ${OnboardingService.formatKbDate(handbook)}',
                      style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: Color(0xFF1363C6)),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(handbook['directAnswer'].toString()),
                const Divider(height: 24),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text('Code of Conduct',
                        style: TextStyle(
                            fontSize: 17, fontWeight: FontWeight.w800)),
                    Text(
                      'Updated: ${OnboardingService.formatKbDate(conduct)}',
                      style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: Color(0xFF1363C6)),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(conduct['directAnswer'].toString()),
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
                  'Confidential Concern Reporting',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 4),
                const Text(
                  'Protected non-retaliation channel for safety, ethics, conduct, or pay concerns.',
                  style: TextStyle(fontSize: 13, color: Colors.black54),
                ),
                if (_ticketCode != null) ...[
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFDCFCE7),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      'Confidential Report Logged • Ticket: $_ticketCode',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                ],
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Submit 100% Anonymously'),
                  value: _anon,
                  onChanged: (v) => setState(() => _anon = v),
                ),
                DropdownButtonFormField<String>(
                  initialValue: _category,
                  decoration: const InputDecoration(
                    labelText: 'Category',
                    border: OutlineInputBorder(),
                  ),
                  items: const [
                    DropdownMenuItem(
                        value: 'Workplace Respect & Conduct',
                        child: Text('Workplace Respect & Conduct')),
                    DropdownMenuItem(
                        value: 'Payroll / Split-Deal Fairness',
                        child: Text('Payroll / Split-Deal Fairness')),
                    DropdownMenuItem(
                        value: 'Shop / Lot Safety Hazard',
                        child: Text('Shop / Lot Safety Hazard')),
                    DropdownMenuItem(
                        value: 'Disclosure / Privacy Compliance',
                        child: Text('Disclosure / Privacy Compliance')),
                  ],
                  onChanged: (v) => setState(() => _category = v ?? _category),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _concernCtrl,
                  maxLines: 3,
                  decoration: const InputDecoration(
                    labelText: 'Concern Details',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: () async {
                    if (_concernCtrl.text.trim().length < 10) return;
                    final code = await _svc.submitConcernReport(
                      isAnonymous: _anon,
                      category: _category,
                      description: _concernCtrl.text,
                    );
                    setState(() {
                      _ticketCode = code;
                      _concernCtrl.clear();
                    });
                  },
                  child: const Text('Submit Confidential Report'),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

// =========================================================
// TAB 3: SALES CONSULTANTS TRAINING MODULES
// =========================================================
class SalesConsultantsTab extends StatelessWidget {
  const SalesConsultantsTab({super.key});

  @override
  Widget build(BuildContext context) {
    final svc = OnboardingService.instance;
    return ListenableBuilder(
      listenable: svc,
      builder: (context, _) {
        return ListView(
          padding: const EdgeInsets.all(18),
          children: [
            const Text(
              'Sales Consultant Readiness Curriculum',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 4),
            const Text(
              'CRM training, product walk-arounds, 12-step deal shadowing, F&I referrals, CSI expectations & required call disclosures.',
              style: TextStyle(color: Colors.black54, fontSize: 13),
            ),
            const SizedBox(height: 14),
            ...OnboardingService.trainingModules.map((mod) {
              final id = mod['id'].toString();
              final done = svc.moduleProgress[id]?['completed'] == true;
              final fav = svc.isFavorited('module', id);
              final checklist = List<String>.from(mod['checklist'] as List);
              return Card(
                margin: const EdgeInsets.only(bottom: 12),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Chip(
                            label: Text(
                              done
                                  ? 'Certified'
                                  : 'Due Day ${mod['dueDay']} • ${mod['pillar']}',
                            ),
                            backgroundColor: done
                                ? const Color(0xFFDCFCE7)
                                : const Color(0xFFE0F2FE),
                          ),
                          IconButton(
                            icon: Icon(fav ? Icons.star : Icons.star_border,
                                color: fav ? Colors.amber.shade800 : null),
                            onPressed: () => svc.toggleFavorite(
                              itemType: 'module',
                              itemId: id,
                              title: mod['title'].toString(),
                              category: mod['pillar'].toString(),
                              summary: mod['summary'].toString(),
                            ),
                          ),
                        ],
                      ),
                      Text(
                        mod['title'].toString(),
                        style: const TextStyle(
                            fontSize: 16, fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 6),
                      Text(mod['summary'].toString(),
                          style: const TextStyle(color: Colors.black87)),
                      const SizedBox(height: 10),
                      ...checklist.map((step) => Padding(
                            padding: const EdgeInsets.only(bottom: 4),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Icon(
                                  done
                                      ? Icons.check_circle
                                      : Icons.radio_button_unchecked,
                                  size: 18,
                                  color: done
                                      ? Colors.teal
                                      : Colors.blueGrey.shade400,
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                    child: Text(step,
                                        style: const TextStyle(fontSize: 13))),
                              ],
                            ),
                          )),
                      const SizedBox(height: 10),
                      Align(
                        alignment: Alignment.centerRight,
                        child: FilledButton.tonal(
                          onPressed: done
                              ? null
                              : () => svc.markModuleCompleted(id),
                          child: Text(
                              done ? 'Module Certified ✓' : 'Complete & Certify'),
                        ),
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

// =========================================================
// TAB 4: AI ROLE-PLAY SIMULATIONS & COACHING
// =========================================================
class RolePlayCoachTab extends StatefulWidget {
  const RolePlayCoachTab({super.key});

  @override
  State<RolePlayCoachTab> createState() => _RolePlayCoachTabState();
}

class _RolePlayCoachTabState extends State<RolePlayCoachTab> {
  final _svc = OnboardingService.instance;
  late Map<String, dynamic> _scenario;
  List<Map<String, dynamic>> _messages = [];
  Map<String, dynamic>? _evaluation;
  bool _completed = false;
  bool _sending = false;
  final _replyCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _selectScenario(OnboardingService.roleplayScenarios.first);
  }

  void _selectScenario(Map<String, dynamic> sc) {
    setState(() {
      _scenario = sc;
      _messages = [
        {'role': 'prospect', 'text': sc['openingProspectLine']},
      ];
      _evaluation = null;
      _completed = false;
    });
  }

  Future<void> _sendTurn({bool finish = false}) async {
    final text = _replyCtrl.text.trim();
    if (text.isEmpty && !finish) return;
    setState(() => _sending = true);
    try {
      final res = await _svc.sendRoleplayTurn(
        scenarioId: _scenario['id'].toString(),
        messages: _messages,
        userMessage: text,
        completeNow: finish,
      );
      _replyCtrl.clear();
      setState(() {
        _messages = List<Map<String, dynamic>>.from(res['messages'] as List);
        _completed = res['completed'] == true;
        _evaluation = res['evaluation'] != null
            ? Map<String, dynamic>.from(res['evaluation'] as Map)
            : null;
      });
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(18),
      children: [
        const Text(
          'AI Prospect Role-Play Simulator',
          style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: OnboardingService.roleplayScenarios.map((sc) {
            final selected = sc['id'] == _scenario['id'];
            return ChoiceChip(
              label: Text(sc['title'].toString().split(':').first),
              selected: selected,
              onSelected: (_) => _selectScenario(sc),
            );
          }).toList(),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  _scenario['title'].toString(),
                  style: const TextStyle(
                      fontWeight: FontWeight.w700, fontSize: 16),
                ),
                const SizedBox(height: 4),
                Text(
                  'Coach Tip: ${_scenario['rubricReminder']}',
                  style: const TextStyle(fontSize: 12, color: Colors.black54),
                ),
                const Divider(height: 22),
                ..._messages.map((m) {
                  final isUser = m['role'] == 'user';
                  return Align(
                    alignment:
                        isUser ? Alignment.centerRight : Alignment.centerLeft,
                    child: Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.all(12),
                      constraints: const BoxConstraints(maxWidth: 420),
                      decoration: BoxDecoration(
                        color: isUser
                            ? const Color(0xFF1363C6)
                            : const Color(0xFFF1F5F9),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(
                        m['text'].toString(),
                        style: TextStyle(
                          color: isUser ? Colors.white : Colors.black87,
                        ),
                      ),
                    ),
                  );
                }),
                if (!_completed) ...[
                  const SizedBox(height: 8),
                  TextField(
                    controller: _replyCtrl,
                    maxLines: 2,
                    decoration: const InputDecoration(
                      hintText:
                          'Type your response (remember recorded-line disclosure!)...',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      OutlinedButton(
                        onPressed:
                            _sending ? null : () => _sendTurn(finish: true),
                        child: const Text('Finish & Score'),
                      ),
                      FilledButton(
                        onPressed: _sending ? null : () => _sendTurn(),
                        child: const Text('Send Response'),
                      ),
                    ],
                  ),
                ],
                if (_evaluation != null) ...[
                  const Divider(height: 24),
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: _evaluation!['disclosurePassed'] == true
                          ? const Color(0xFFDCFCE7)
                          : const Color(0xFFFEF3C7),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Overall Score: ${_evaluation!['overallScore']}/100 • Opener: ${_evaluation!['openerScore']}/100 • ${_evaluation!['disclosurePassed'] == true ? 'Disclosure Compliant ✓' : 'Missed Call Disclosure ✕'}',
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 6),
                        Text(
                            'Manager Coaching Note: ${_evaluation!['managerCoachingNote']}'),
                        const SizedBox(height: 8),
                        TextButton(
                          onPressed: () => _selectScenario(_scenario),
                          child: const Text('Practice Again'),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }
}

// =========================================================
// TAB 5: DEDICATED FAVORITES PAGE
// =========================================================
class FavoritesTab extends StatelessWidget {
  const FavoritesTab({super.key});

  @override
  Widget build(BuildContext context) {
    final svc = OnboardingService.instance;
    return ListenableBuilder(
      listenable: svc,
      builder: (context, _) {
        if (svc.favorites.isEmpty) {
          return const Center(
            child: Padding(
              padding: EdgeInsets.all(28),
              child: Text(
                'No favorites saved yet. Tap the ★ Star icon on any Q&A answer, Knowledge Base SOP, or Sales Consultant module for instant access here.',
                textAlign: TextAlign.center,
              ),
            ),
          );
        }
        return ListView.builder(
          padding: const EdgeInsets.all(18),
          itemCount: svc.favorites.length,
          itemBuilder: (context, i) {
            final f = svc.favorites[i];
            return Card(
              margin: const EdgeInsets.only(bottom: 10),
              child: ListTile(
                title: Text(f['title'].toString(),
                    style: const TextStyle(fontWeight: FontWeight.w700)),
                subtitle: Text(f['summary'].toString(),
                    maxLines: 3, overflow: TextOverflow.ellipsis),
                trailing: IconButton(
                  icon: Icon(Icons.star, color: Colors.amber.shade800),
                  onPressed: () => svc.toggleFavorite(
                    itemType: f['itemType'].toString(),
                    itemId: f['itemId'].toString(),
                    title: f['title'].toString(),
                    category: f['category'].toString(),
                    summary: f['summary'].toString(),
                  ),
                ),
              ),
            );
          },
        );
      },
    );
  }
}

// =========================================================
// TAB 6: ACCOUNT, DEALER LOCATION, EMP # & VISIBLE CAREER PATH
// =========================================================
class AccountCareerTab extends StatefulWidget {
  const AccountCareerTab({super.key});

  @override
  State<AccountCareerTab> createState() => _AccountCareerTabState();
}

class _AccountCareerTabState extends State<AccountCareerTab> {
  final _svc = OnboardingService.instance;
  late TextEditingController _serverCtrl;

  @override
  void initState() {
    super.initState();
    _serverCtrl = TextEditingController(text: _svc.configuredServerUrl);
  }

  @override
  Widget build(BuildContext context) {
    final u = _svc.currentUser ?? {};
    final systems = Map<String, dynamic>.from(u['systemAccess'] as Map? ?? {});
    final stages =
        List<Map<String, dynamic>>.from(_svc.careerPath?['stages'] ?? []);

    return ListView(
      padding: const EdgeInsets.all(18),
      children: [
        Row(
          children: [
            Expanded(
              child: Card(
                color: const Color(0xFF121E2F),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('DEALER LOCATION',
                          style: TextStyle(
                              fontSize: 11,
                              color: Colors.white70,
                              fontWeight: FontWeight.w700)),
                      const SizedBox(height: 4),
                      Text(
                        (u['location'] ?? 'Preston Automotive Group').toString(),
                        style: const TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w800,
                            color: Colors.white),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Card(
                color: const Color(0xFF1363C6),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('EMPLOYEE NUMBER',
                          style: TextStyle(
                              fontSize: 11,
                              color: Colors.white70,
                              fontWeight: FontWeight.w700)),
                      const SizedBox(height: 4),
                      Text(
                        '#${u['employeeNumber'] ?? ''}',
                        style: const TextStyle(
                            fontSize: 20,
                            fontWeight: FontWeight.w800,
                            color: Colors.white),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${u['name']} • ${u['jobRole']}',
                    style: const TextStyle(
                        fontSize: 17, fontWeight: FontWeight.w800)),
                const SizedBox(height: 6),
                Text('Email: ${u['email']} • 2FA Phone: ${u['phone'] ?? 'Enabled'}'),
                Text('Assigned Mentor / Buddy: ${u['assignedMentorName'] ?? 'Assigned'}'),
                Text('Direct Supervisor: ${u['supervisorName'] ?? 'Store Manager'} • Start: ${u['startDate'] ?? ''}'),
                if (u['soldCarsBefore'] == true)
                  Text(
                      'Prior Auto Sales: Yes (${u['soldWhere']}) ${u['soldAtPrestonBefore'] == true ? '• Returning Preston Alumni' : ''}'),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Provisioned Dealership System Logins',
                    style:
                        TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                const SizedBox(height: 8),
                ...systems.entries.map((e) {
                  final val = Map<String, dynamic>.from(e.value as Map);
                  return ListTile(
                    contentPadding: EdgeInsets.zero,
                    dense: true,
                    title: Text(val['label'].toString(),
                        style: const TextStyle(fontWeight: FontWeight.w600)),
                    trailing: Chip(
                      label: Text((val['status'] ?? 'Provisioned').toString()),
                    ),
                  );
                }),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Visible Career Path & Progression Timeline',
                    style:
                        TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                const SizedBox(height: 8),
                ...stages.map((st) => Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          border: Border.all(color: Colors.black12),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Level ${st['level']}: ${st['role']} (${st['timeline']})',
                              style:
                                  const TextStyle(fontWeight: FontWeight.w700),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'Compensation: ${st['compensationNote']}',
                              style: const TextStyle(
                                  fontSize: 12, color: Colors.teal),
                            ),
                          ],
                        ),
                      ),
                    )),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'Sync Server Connection (${_svc.isOnlineBackend ? 'Connected Live' : 'Standalone On-Device Mode'})',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _serverCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Optional Backend Server URL',
                    hintText: 'http://192.168.1.50:8080',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 10),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    OutlinedButton(
                      onPressed: () => _svc.logout(),
                      child: const Text('Sign Out'),
                    ),
                    FilledButton(
                      onPressed: () async {
                        await _svc.setCustomServerUrl(_serverCtrl.text);
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              content: Text(_svc.isOnlineBackend
                                  ? 'Connected to live backend!'
                                  : 'Saved URL (using local fallback while unreachable)'),
                            ),
                          );
                        }
                      },
                      child: const Text('Save Server URL'),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
